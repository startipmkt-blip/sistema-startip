// =============================================================
// publicacao-publicar — publica no Instagram os posts agendados que já chegaram na hora.
// Chamada a cada minuto pelo pg_cron do Supabase (header x-cron-segredo) e, de reserva, pela Action
// "Publicar no Instagram" (header x-publicacao-token).
// O token da Meta fica no segredo META_PUBLICACAO_TOKEN.
//
// Segurança contra post duplicado: o post é "reservado" (agendado → publicando) antes de falar
// com a Meta. Falha antes do media_publish vira "erro" (seguro tentar de novo); falha no
// media_publish pede conferência no Instagram. Post preso em "publicando" nunca é repetido.
// =============================================================

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const GRAPH = 'https://graph.facebook.com/v27.0';
const BUCKET = 'publicacao';
const ATRASO_MAXIMO_MIN = 120;
const POR_RODADA = 3;
const ESPERA_VIDEO_MS = 120_000;

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

class ErroPublicacao extends Error {
  constructor(msg: string, readonly conferir = false) { super(msg); }
}

interface Post {
  id: string;
  cliente_id: string;
  formato: string;
  dia_postagem: string;
  hora_postagem: string;
  legenda: string;
  capa_path: string | null;
  midia: { path: string; tipo: 'imagem' | 'video' }[] | null;
}

let TOKEN = '';

async function meta(caminho: string, params?: Record<string, string | boolean>, metodo = 'POST') {
  const init: RequestInit = { method: metodo, headers: { authorization: `Bearer ${TOKEN}` } };
  if (metodo === 'POST') {
    init.body = new URLSearchParams(Object.entries(params ?? {}).map(([k, v]) => [k, String(v)]));
  }
  const r = await fetch(`${GRAPH}/${caminho}`, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `A Meta respondeu ${r.status}`);
  return j;
}

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Espera o Instagram terminar de processar o arquivo. */
async function esperarPronto(id: string, limiteMs: number) {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const j = await meta(`${id}?fields=status_code,status`, undefined, 'GET');
    if (j.status_code === 'FINISHED') return;
    if (j.status_code === 'ERROR' || j.status_code === 'EXPIRED') {
      throw new ErroPublicacao(`O Instagram recusou o arquivo${j.status ? `: ${j.status}` : '.'}`);
    }
    if (Date.now() > fim) {
      throw new ErroPublicacao('O Instagram ainda estava processando o arquivo. Use "Tentar de novo" em alguns minutos.');
    }
    await dormir(5000);
  }
}

async function publicar(sb: ReturnType<typeof createClient>, post: Post, igUserId: string) {
  const midia = post.midia ?? [];
  if (!midia.length) throw new ErroPublicacao('O arquivo ainda não foi preparado.');
  const url = async (path: string) => {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (error || !data) throw new ErroPublicacao('Não consegui ler o arquivo preparado.');
    return data.signedUrl;
  };
  const legenda = post.legenda ?? '';
  let criacao: string;

  try {
    if (post.formato === 'carrossel') {
      const filhos: string[] = [];
      for (const m of midia) {
        const { id } = await meta(`${igUserId}/media`, { image_url: await url(m.path), is_carousel_item: true });
        filhos.push(id);
      }
      for (const id of filhos) await esperarPronto(id, 60_000);
      ({ id: criacao } = await meta(`${igUserId}/media`, {
        media_type: 'CAROUSEL', children: filhos.join(','), caption: legenda,
      }));
      await esperarPronto(criacao, 60_000);
    } else if (post.formato === 'reels') {
      const params: Record<string, string | boolean> = {
        media_type: 'REELS', video_url: await url(midia[0].path), caption: legenda, share_to_feed: true,
      };
      if (post.capa_path) params.cover_url = await url(post.capa_path);
      ({ id: criacao } = await meta(`${igUserId}/media`, params));
      await esperarPronto(criacao, ESPERA_VIDEO_MS);
    } else {
      ({ id: criacao } = await meta(`${igUserId}/media`, { image_url: await url(midia[0].path), caption: legenda }));
      await esperarPronto(criacao, 60_000);
    }
  } catch (e) {
    if (e instanceof ErroPublicacao) throw e;
    throw new ErroPublicacao((e as Error).message);
  }

  try {
    await meta(`${igUserId}/media_publish`, { creation_id: criacao });
  } catch (e) {
    throw new ErroPublicacao(`${(e as Error).message}. Confira no Instagram se saiu antes de tentar de novo.`, true);
  }
}

/** Pede ao GitHub para preparar os arquivos novos (o preparo usa ffmpeg e não roda aqui). */
async function dispararPreparo(sb: ReturnType<typeof createClient>): Promise<string> {
  const gh = Deno.env.get('GH_DISPATCH_TOKEN') ?? '';
  if (!gh) return 'sem GH_DISPATCH_TOKEN';
  const { count } = await sb.from('conteudo_aprovacao')
    .select('id', { count: 'exact', head: true }).eq('preparo_status', 'pendente');
  if (!count) return 'nada a preparar';
  const { data: c } = await sb.from('publicacao_cron').select('ultimo_disparo').eq('id', 1).maybeSingle();
  if (c?.ultimo_disparo && Date.now() - Date.parse(c.ultimo_disparo) < 3 * 60_000) return 'aguardando';
  await sb.from('publicacao_cron').update({ ultimo_disparo: new Date().toISOString() }).eq('id', 1);
  const r = await fetch(
    'https://api.github.com/repos/startipmkt-blip/sistema-startip/actions/workflows/preparar-publicacao.yml/dispatches',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${gh}`, accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'startip-os',
      },
      body: JSON.stringify({ ref: 'main' }),
    },
  );
  return r.status === 204 ? 'preparo disparado' : `GitHub respondeu ${r.status}`;
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // quem chama: a Action (x-publicacao-token) ou o pg_cron do Supabase (x-cron-segredo, guardado só no banco)
  const segredo = Deno.env.get('PUBLICACAO_TOKEN') ?? '';
  const porToken = !!segredo && req.headers.get('x-publicacao-token') === segredo;
  let porCron = false;
  const cabecalhoCron = req.headers.get('x-cron-segredo') ?? '';
  if (!porToken && cabecalhoCron) {
    const { data } = await sb.from('publicacao_cron').select('segredo').eq('id', 1).maybeSingle();
    porCron = !!data?.segredo && data.segredo === cabecalhoCron;
  }
  if (!porToken && !porCron) return json({ ok: false, error: 'não autorizado' }, 401);

  TOKEN = Deno.env.get('META_PUBLICACAO_TOKEN') ?? '';
  if (!TOKEN) return json({ ok: false, error: 'META_PUBLICACAO_TOKEN não configurado' }, 400);

  const { data: candidatos, error } = await sb.from('conteudo_aprovacao')
    .select('id, cliente_id, formato, dia_postagem, hora_postagem, legenda, capa_path, midia')
    .eq('publicacao_status', 'agendado').eq('preparo_status', 'pronto').eq('categoria', 'organico')
    .not('aprovado_cliente_em', 'is', null)
    .not('dia_postagem', 'is', null).not('hora_postagem', 'is', null)
    .lte('dia_postagem', new Date(Date.now() + 86_400_000).toISOString().slice(0, 10))
    .order('dia_postagem', { ascending: true }).order('hora_postagem', { ascending: true })
    .limit(100);
  if (error) return json({ ok: false, error: error.message }, 500);

  const agora = Date.now();
  // horário de Brasília (sem horário de verão desde 2019)
  const vencidos = ((candidatos ?? []) as Post[])
    .map((p) => ({ p, quando: Date.parse(`${p.dia_postagem}T${p.hora_postagem.slice(0, 8)}-03:00`) }))
    .filter((x) => x.quando <= agora)
    .slice(0, POR_RODADA);

  const resumo = { publicados: 0, erros: 0 };
  const inicio = Date.now();

  for (const { p, quando } of vencidos) {
    if (Date.now() - inicio > 90_000) break;

    // reserva: só segue quem conseguiu mudar de "agendado" para "publicando"
    const { data: reservado } = await sb.from('conteudo_aprovacao')
      .update({ publicacao_status: 'publicando', publicacao_erro: null })
      .eq('id', p.id).eq('publicacao_status', 'agendado').select('id');
    if (!reservado?.length) continue;

    const falhar = async (msg: string) => {
      resumo.erros += 1;
      await sb.from('conteudo_aprovacao').update({ publicacao_status: 'erro', publicacao_erro: msg.slice(0, 500) }).eq('id', p.id);
    };

    try {
      if (agora - quando > ATRASO_MAXIMO_MIN * 60_000) {
        throw new ErroPublicacao('Passou mais de 2 horas do horário marcado, então não publiquei sozinho. Edite o post e escolha uma nova data e hora para publicar.');
      }
      const { data: cliente } = await sb.from('clientes')
        .select('ig_user_id, publicar_instagram').eq('id', p.cliente_id).maybeSingle();
      if (!cliente?.publicar_instagram) throw new ErroPublicacao('A publicação automática está desligada para este cliente.');
      if (!cliente.ig_user_id) throw new ErroPublicacao('Escolha a conta do Instagram deste cliente.');

      await publicar(sb, p, cliente.ig_user_id);
      const { error: eFim } = await sb.from('conteudo_aprovacao').update({
        publicacao_status: 'publicado', publicado_em: new Date().toISOString(),
        publicacao_erro: null, etapa: 'publicado',
      }).eq('id', p.id);
      if (eFim) throw new ErroPublicacao(`Publicou, mas não consegui registrar: ${eFim.message}`, true);
      resumo.publicados += 1;
    } catch (e) {
      await falhar((e as Error).message);
    }
  }

  const preparo = await dispararPreparo(sb).catch((e) => `falhou: ${(e as Error).message}`);
  return json({ ok: true, ...resumo, preparo });
});

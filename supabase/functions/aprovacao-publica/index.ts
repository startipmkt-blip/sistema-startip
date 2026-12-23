// =============================================================
// aprovacao-publica — portal do cliente para aprovar conteúdos
// =============================================================
// GET  /?slug=<central_slug>&mes=YYYY-MM  → cliente + ideias do mês
// POST /  { slug, id, status, justificativa } → registra decisão
// POST /  { slug, mes, acao: 'aprovar_todos' } → aprova todos os pendentes do mês
// POST /  { slug, id, acao: 'desfazer', aprovador_id? } → volta a decisão para pendente (até 24h)
// IDEIAS (tabela ideias_conteudo) — mesmos verbos com tipo 'ideias':
// GET  /?slug&mes&tipo=ideias
// POST /  { tipo:'ideias', slug, id, status:'aprovada'|'reprovada', justificativa }
// POST /  { tipo:'ideias', slug, mes, acao:'aprovar_todos' }
// CRIATIVOS DE TRÁFEGO PAGO (conteudo_aprovacao.categoria = 'criativo') — link próprio
// /aprovar-criativos/:slug, nunca misturado com o orgânico:
// GET  /?slug&mes&tipo=criativos
// POST /  { tipo:'criativos', slug, mes, acao:'aprovar_todos' }
// (aprovar/reprovar um item por id funciona igual nos dois links)
// Sem JWT. A validação é o slug do cliente + o vínculo id→cliente.
// =============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { uazEnviarTexto } from '../_shared/uazapi.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function json(o: unknown, status = 200) {
  return new Response(JSON.stringify(o), {
    status, headers: { ...CORS, 'content-type': 'application/json' },
  });
}

// Aviso interno de reprovação: nunca pode derrubar a decisão do cliente.
async function avisarEquipe(sb: any, texto: string, tipo: 'reprovacao' | 'aprovacao' = 'reprovacao'): Promise<void> {
  try {
    const { data: cfg } = await sb.from('gestao_conteudo_config').select('*').limit(1).maybeSingle();
    const chat = cfg?.whatsapp_equipe?.trim();
    const ligado = tipo === 'aprovacao' ? cfg?.avisar_aprovacao !== false : cfg?.avisar_reprovacao;
    if (!ligado || !chat) return;
    await uazEnviarTexto(chat, texto);
  } catch (_e) { /* best effort */ }
}

const TIPO_DESIGNER: Record<string, string> = { reels: 'reels', carrossel: 'carrossel', estatico: 'post' };

// Reprovação do cliente → vai para "Alteração" no Designer, já com a justificativa.
// Nunca derruba a decisão do cliente.
async function devolverAoDesigner(sb: any, post: any, justificativa: string): Promise<void> {
  try {
    // A alteração sempre cai na semana ATUAL do designer (domingo a sábado, horário de Brasília),
    // mesmo que o conteúdo tenha sido criado em semana/mês anterior; semana_ref vence prazo e criação.
    const br = new Date(Date.now() - 3 * 3600_000);
    br.setUTCDate(br.getUTCDate() - br.getUTCDay());
    const semanaAtual = br.toISOString().slice(0, 10);
    const motivo = {
      reprovado_justificativa: justificativa,
      reprovado_em: new Date().toISOString(),
      semana_ref: semanaAtual,
    };
    if (post.designer_demanda_id) {
      await sb.from('designer_demandas')
        .update({ status: 'alteracao', concluido_em: null, ...motivo } as any)
        .eq('id', post.designer_demanda_id);
      return;
    }
    // Post criado direto na Gestão (sem demanda): abre uma demanda de ajuste para o designer.
    const { data: nova } = await sb.from('designer_demandas')
      .insert({
        cliente_id: post.cliente_id,
        titulo: `Ajuste: ${post.titulo}`,
        descricao: post.link_drive ? `Material reprovado: ${post.link_drive}` : null,
        tipo: TIPO_DESIGNER[post.formato] ?? 'post',
        categoria: post.categoria ?? 'organico',
        status: 'alteracao',
        origem: 'manual',
        post_id: post.id,
        ...motivo,
      } as any)
      .select('id')
      .maybeSingle();
    if (nova?.id) {
      await sb.from('conteudo_aprovacao').update({ designer_demanda_id: nova.id } as any).eq('id', post.id);
    }
  } catch (_e) { /* best effort */ }
}

// Marca como aprovado os posts cujos aprovadores ativos TODOS votaram "aprovado".
// Retorna quantos foram finalizados.
async function finalizarSeTodosAprovaram(sb: any, postIds: string[], aprovadorIds: string[]): Promise<number> {
  if (postIds.length === 0 || aprovadorIds.length === 0) return 0;
  const { data: votos } = await sb
    .from('conteudo_aprovacao_votos')
    .select('post_id, aprovador_id, decisao')
    .in('post_id', postIds);
  const aprovou = new Map<string, Set<string>>();
  for (const v of (votos ?? []) as any[]) {
    if (v.decisao !== 'aprovado') continue;
    const s = aprovou.get(v.post_id) ?? new Set<string>();
    s.add(v.aprovador_id);
    aprovou.set(v.post_id, s);
  }
  const completos = postIds.filter((pid) => {
    const s = aprovou.get(pid);
    return !!s && aprovadorIds.every((a) => s.has(a));
  });
  if (completos.length === 0) return 0;
  const { data: ok } = await sb
    .from('conteudo_aprovacao')
    .update({ status: 'aprovado', justificativa: '' } as any)
    .in('id', completos)
    .eq('status', 'pendente')
    .select('id');
  return (ok ?? []).length;
}

// Prazo para o cliente voltar atrás numa decisão tomada por engano.
const PRAZO_DESFAZER_MS = 24 * 60 * 60 * 1000;

// Desfaz o efeito de devolverAoDesigner: a demanda de ajuste aberta só por
// causa da reprovação some; uma demanda que já existia volta a "concluído".
async function cancelarAjusteDoDesigner(sb: any, post: any): Promise<void> {
  try {
    if (!post.designer_demanda_id) return;
    const { data: dem } = await sb.from('designer_demandas')
      .select('id, titulo, status, post_id, origem').eq('id', post.designer_demanda_id).maybeSingle();
    if (!dem || dem.status !== 'alteracao') return;
    const abertaPelaReprovacao = dem.origem === 'manual' && dem.post_id === post.id
      && String(dem.titulo ?? '').startsWith('Ajuste: ');
    if (abertaPelaReprovacao) {
      await sb.from('conteudo_aprovacao').update({ designer_demanda_id: null } as any).eq('id', post.id);
      await sb.from('designer_demandas').delete().eq('id', dem.id);
    } else {
      await sb.from('designer_demandas').update({
        status: 'concluido', concluido_em: new Date().toISOString(),
        reprovado_justificativa: null, reprovado_em: null,
      } as any).eq('id', dem.id);
    }
  } catch (_e) { /* best effort */ }
}

type Categoria = 'organico' | 'criativo';
const categoriaDoTipo = (tipo?: string | null): Categoria => (tipo === 'criativos' ? 'criativo' : 'organico');
const rotuloDe = (c: Categoria) => (c === 'criativo' ? 'criativo' : 'conteúdo');

// Arroba e foto de perfil para a prévia estilo Instagram. A foto vem da Meta
// (a URL expira, por isso o cache curto); sem conta ligada, a tela usa o logo.
const perfis = new Map<string, { ate: number; instagram: string | null; foto_url: string | null }>();

async function perfilInstagram(sb: any, cli: any) {
  const guardado = perfis.get(cli.id);
  if (guardado && guardado.ate > Date.now()) return { instagram: guardado.instagram, foto_url: guardado.foto_url };

  let instagram: string | null = cli.ig_username ?? null;
  let foto_url: string | null = null;
  const token = Deno.env.get('META_PUBLICACAO_TOKEN') ?? '';
  if (cli.ig_user_id && token) {
    try {
      const r = await fetch(`https://graph.facebook.com/v27.0/${cli.ig_user_id}?fields=username,profile_picture_url`, {
        headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000),
      });
      const j = await r.json();
      instagram = j.username ?? instagram;
      foto_url = j.profile_picture_url ?? null;
    } catch (_e) { /* best effort */ }
  }
  if (!instagram) {
    const { data } = await sb.from('marketplace_perfis').select('instagram').eq('cliente_id', cli.id).maybeSingle();
    instagram = String(data?.instagram ?? '').trim()
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?]/)[0] || null;
  }
  perfis.set(cli.id, { ate: Date.now() + 3600_000, instagram, foto_url });
  return { instagram, foto_url };
}

// Capa do reels fica em bucket privado: o link público recebe uma URL assinada.
async function comCapa(sb: any, posts: any[]): Promise<any[]> {
  return await Promise.all(posts.map(async ({ capa_path, ...p }) => {
    if (!capa_path) return p;
    const { data } = await sb.storage.from('publicacao').createSignedUrl(capa_path, 6 * 3600);
    return { ...p, capa_url: data?.signedUrl ?? null };
  }));
}

function mesAtual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const slug = url.searchParams.get('slug') ?? '';
    const mes = url.searchParams.get('mes') ?? mesAtual();
    if (!slug) return json({ error: 'slug obrigatório' }, 400);

    const { data: cli } = await sb
      .from('clientes')
      .select('id, nome, logo_url, ig_user_id, ig_username')
      .eq('central_slug', slug)
      .maybeSingle();
    if (!cli) return json({ error: 'link inválido' }, 404);
    const cliente = { id: (cli as any).id, nome: (cli as any).nome, logo_url: (cli as any).logo_url };

    // Ideias de conteúdo (etapa anterior à produção) — página /aprovar-ideias/:slug
    if (url.searchParams.get('tipo') === 'ideias') {
      const { data: enviadas } = await sb
        .from('ideias_conteudo')
        .select('mes_referencia')
        .eq('cliente_id', (cli as any).id)
        .neq('status', 'rascunho');
      const mesesIdeias = [...new Set((enviadas ?? []).map((m: any) => m.mes_referencia))]
        .sort((a: string, b: string) => b.localeCompare(a));
      const mesAlvo = url.searchParams.get('mes') ?? (mesesIdeias[0] as string | undefined) ?? mesAtual();

      const { data: lista } = await sb
        .from('ideias_conteudo')
        .select('id, titulo, descricao, formato, semana, dia_postagem, status, justificativa, mes_referencia')
        .eq('cliente_id', (cli as any).id)
        .eq('mes_referencia', mesAlvo)
        .neq('status', 'rascunho') // rascunhos internos nunca aparecem para o cliente
        .order('semana', { ascending: true })
        .order('dia_postagem', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true });

      return json({ cliente, mes: mesAlvo, meses: mesesIdeias, ideias: lista ?? [] });
    }

    const categoria = categoriaDoTipo(url.searchParams.get('tipo'));

    const { data: ideias } = await sb
      .from('conteudo_aprovacao')
      .select('id, titulo, descricao, formato, semana, dia_postagem, status, justificativa, mes_referencia, link_drive, etapa, decidido_em, legenda, hora_postagem, capa_path')
      .eq('cliente_id', (cli as any).id)
      .eq('categoria', categoria)
      .eq('mes_referencia', mes)
      .neq('visivel_cliente', false) // rascunhos internos nunca aparecem para o cliente
      .order('semana', { ascending: true })
      .order('created_at', { ascending: true });

    // meses disponíveis (para o cliente navegar)
    const { data: meses } = await sb
      .from('conteudo_aprovacao')
      .select('mes_referencia')
      .eq('cliente_id', (cli as any).id)
      .eq('categoria', categoria)
      .neq('visivel_cliente', false);
    const mesesUnicos = [...new Set((meses ?? []).map((m: any) => m.mes_referencia))]
      .sort((a: string, b: string) => b.localeCompare(a));

    // Aprovacao em conjunto: aprovadores do cliente e o voto de cada um por conteudo.
    const { data: aprovadores } = await sb
      .from('cliente_aprovadores')
      .select('id, nome')
      .eq('cliente_id', (cli as any).id)
      .eq('ativo', true)
      .order('ordem', { ascending: true });
    const lista = (ideias ?? []) as any[];
    const votosPorPost = new Map<string, any[]>();
    if ((aprovadores ?? []).length >= 2 && lista.length > 0) {
      const { data: votos } = await sb
        .from('conteudo_aprovacao_votos')
        .select('post_id, aprovador_id, decisao, justificativa')
        .in('post_id', lista.map((i) => i.id));
      for (const v of (votos ?? []) as any[]) {
        const arr = votosPorPost.get(v.post_id) ?? [];
        arr.push({ aprovador_id: v.aprovador_id, decisao: v.decisao, justificativa: v.justificativa });
        votosPorPost.set(v.post_id, arr);
      }
    }
    const comVotos = await comCapa(sb, lista.map((i) => ({ ...i, votos: votosPorPost.get(i.id) ?? [] })));

    return json({
      cliente: { ...cliente, ...(await perfilInstagram(sb, cli)) }, mes, meses: mesesUnicos, ideias: comVotos, categoria,
      aprovadores: (aprovadores ?? []).length >= 2 ? aprovadores : [],
    });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const { slug, id, status, justificativa, acao, mes, tipo, aprovador_id } = body as {
      slug?: string; id?: string; status?: string; justificativa?: string;
      acao?: string; mes?: string; tipo?: string; aprovador_id?: string;
    };

    // ---- Ideias de conteúdo: aprovada | reprovada (reprovar exige justificativa) ----
    if (tipo === 'ideias') {
      if (!slug) return json({ error: 'parâmetros faltando' }, 400);
      const { data: cliI } = await sb.from('clientes').select('id, nome').eq('central_slug', slug).maybeSingle();
      if (!cliI) return json({ error: 'link inválido' }, 404);

      if (acao === 'aprovar_todos') {
        if (!mes) return json({ error: 'parâmetros faltando' }, 400);
        const { data: atualizadas, error } = await sb
          .from('ideias_conteudo')
          .update({ status: 'aprovada', justificativa: '' } as any)
          .eq('cliente_id', (cliI as any).id)
          .eq('mes_referencia', mes)
          .eq('status', 'enviada')
          .select('id');
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true, aprovadas: (atualizadas ?? []).length });
      }

      if (!id || !status) return json({ error: 'parâmetros faltando' }, 400);
      if (status !== 'aprovada' && status !== 'reprovada') return json({ error: 'status inválido' }, 400);
      const just = (justificativa ?? '').trim().slice(0, 2000);
      if (status === 'reprovada' && !just) {
        return json({ error: 'justificativa obrigatória para reprovar' }, 400);
      }

      const { data: ideiaI } = await sb
        .from('ideias_conteudo')
        .select('id, cliente_id, status, titulo, mes_referencia')
        .eq('id', id)
        .maybeSingle();
      if (!ideiaI || (ideiaI as any).cliente_id !== (cliI as any).id || (ideiaI as any).status === 'rascunho') {
        return json({ error: 'ideia não pertence a este cliente' }, 403);
      }

      const { error } = await sb
        .from('ideias_conteudo')
        .update({ status, justificativa: status === 'reprovada' ? just : '' } as any)
        .eq('id', id);
      if (error) return json({ error: error.message }, 500);

      if (status === 'reprovada') {
        await avisarEquipe(
          sb,
          `💡❌ ${(cliI as any).nome} não aprovou a ideia "${(ideiaI as any).titulo}" (${(ideiaI as any).mes_referencia}).\n\n` +
          `O que ele pediu: ${just}`,
        );
      }
      return json({ ok: true });
    }

    // Aprovar todos os pendentes de um mês de uma vez
    const categoriaPost = categoriaDoTipo(tipo);
    if (acao === 'aprovar_todos') {
      if (!slug || !mes) return json({ error: 'parâmetros faltando' }, 400);
      const { data: cli } = await sb.from('clientes').select('id, nome').eq('central_slug', slug).maybeSingle();
      if (!cli) return json({ error: 'link inválido' }, 404);
      const { data: aprsT } = await sb
        .from('cliente_aprovadores').select('id, nome')
        .eq('cliente_id', (cli as any).id).eq('ativo', true);
      if ((aprsT ?? []).length >= 2) {
        const apr = (aprsT as any[]).find((a) => a.id === aprovador_id);
        if (!apr) return json({ error: 'informe quem está aprovando' }, 400);
        const { data: pend } = await sb
          .from('conteudo_aprovacao').select('id')
          .eq('cliente_id', (cli as any).id).eq('mes_referencia', mes).eq('categoria', categoriaPost)
          .eq('status', 'pendente').neq('visivel_cliente', false);
        const ids = ((pend ?? []) as any[]).map((p) => p.id);
        if (ids.length === 0) return json({ ok: true, aprovados: 0, finalizados: 0 });
        const { error: eV } = await sb.from('conteudo_aprovacao_votos').upsert(
          ids.map((pid) => ({
            post_id: pid, aprovador_id: apr.id, decisao: 'aprovado', justificativa: '', decidido_em: new Date().toISOString(),
          })),
          { onConflict: 'post_id,aprovador_id' },
        );
        if (eV) return json({ error: eV.message }, 500);
        const finalizados = await finalizarSeTodosAprovaram(sb, ids, (aprsT as any[]).map((a) => a.id));
        if (finalizados > 0) {
          await avisarEquipe(
            sb,
            `✅ ${(cli as any).nome}: ${finalizados} ${rotuloDe(categoriaPost)}(s) de ${mes} aprovado(s) por todos os aprovadores.`,
            'aprovacao',
          );
        }
        return json({ ok: true, aprovados: ids.length, finalizados });
      }

      const { data: atualizados, error } = await sb
        .from('conteudo_aprovacao')
        .update({ status: 'aprovado', justificativa: '' } as any)
        .eq('cliente_id', (cli as any).id)
        .eq('mes_referencia', mes)
        .eq('categoria', categoriaPost)
        .eq('status', 'pendente')
        .neq('visivel_cliente', false)
        .select('id');
      if (error) return json({ error: error.message }, 500);
      const qtd = (atualizados ?? []).length;
      if (qtd > 0) {
        await avisarEquipe(
          sb,
          `✅ ${(cli as any).nome} aprovou ${categoriaPost === 'criativo'
            ? (qtd === 1 ? '1 criativo' : `${qtd} criativos`)
            : (qtd === 1 ? '1 conteúdo' : `${qtd} conteúdos`)} de ${mes}.\n\n` +
          `Já pode programar a publicação.`,
          'aprovacao',
        );
      }
      return json({ ok: true, aprovados: qtd });
    }

    // Voltar atrás numa decisão (aprovação ou reprovação) feita por engano.
    if (acao === 'desfazer') {
      if (!slug || !id) return json({ error: 'parâmetros faltando' }, 400);
      const { data: cliD } = await sb.from('clientes').select('id, nome').eq('central_slug', slug).maybeSingle();
      if (!cliD) return json({ error: 'link inválido' }, 404);
      const { data: post } = await sb
        .from('conteudo_aprovacao')
        .select('id, cliente_id, visivel_cliente, titulo, mes_referencia, status, etapa, decidido_em, designer_demanda_id')
        .eq('id', id)
        .maybeSingle();
      if (!post || (post as any).cliente_id !== (cliD as any).id || (post as any).visivel_cliente === false) {
        return json({ error: 'conteúdo não pertence a este cliente' }, 403);
      }
      const p = post as any;

      const { data: aprsD } = await sb
        .from('cliente_aprovadores').select('id, nome')
        .eq('cliente_id', (cliD as any).id).eq('ativo', true);
      const emConjunto = (aprsD ?? []).length >= 2;
      const apr = emConjunto ? (aprsD as any[]).find((a) => a.id === aprovador_id) : null;
      if (emConjunto && !apr) return json({ error: 'informe quem está desfazendo' }, 400);
      const quem = apr?.nome ?? (cliD as any).nome;

      // Em conjunto, com o conteúdo ainda aguardando: só retira o voto desta pessoa.
      if (emConjunto && p.status === 'pendente') {
        await sb.from('conteudo_aprovacao_votos').delete().eq('post_id', id).eq('aprovador_id', apr.id);
        return json({ ok: true });
      }

      if (p.status === 'pendente') return json({ error: 'este conteúdo ainda não foi decidido' }, 409);
      if (p.etapa !== 'aprovado' && p.etapa !== 'reprovado') {
        return json({ error: 'a equipe já programou este conteúdo; fale com seu gerente para alterar' }, 409);
      }
      if (!p.decidido_em || Date.now() - new Date(p.decidido_em).getTime() > PRAZO_DESFAZER_MS) {
        return json({ error: 'o prazo para voltar atrás (24 horas) já passou; fale com seu gerente' }, 409);
      }

      // Votos de quem não está desfazendo continuam valendo depois que o post volta a "pendente"
      // (o gatilho conteudo_votos_zerar apaga todos ao reabrir).
      let manter: any[] = [];
      if (emConjunto) {
        const { data: votos } = await sb
          .from('conteudo_aprovacao_votos').select('post_id, aprovador_id, decisao, justificativa, decidido_em')
          .eq('post_id', id);
        const meu = (votos ?? []).find((v: any) => v.aprovador_id === apr.id);
        if (p.status === 'reprovado' && meu?.decisao !== 'reprovado') {
          return json({ error: 'só quem não aprovou pode voltar atrás nesta decisão' }, 403);
        }
        manter = (votos ?? []).filter((v: any) => v.aprovador_id !== apr.id && v.decisao === 'aprovado');
      }

      const eraReprovado = p.status === 'reprovado';
      const { error: eUp } = await sb
        .from('conteudo_aprovacao').update({ status: 'pendente', justificativa: '' } as any).eq('id', id);
      if (eUp) return json({ error: eUp.message }, 500);
      if (manter.length > 0) {
        await sb.from('conteudo_aprovacao_votos').upsert(manter, { onConflict: 'post_id,aprovador_id' });
      }
      if (eraReprovado) await cancelarAjusteDoDesigner(sb, p);

      await avisarEquipe(
        sb,
        `↩️ ${quem} (${(cliD as any).nome}) voltou atrás na ${eraReprovado ? 'reprovação' : 'aprovação'} de "${p.titulo}" (${p.mes_referencia}). O conteúdo voltou para aguardando decisão.`,
        eraReprovado ? 'reprovacao' : 'aprovacao',
      );
      return json({ ok: true });
    }

    if (!slug || !id || !status) return json({ error: 'parâmetros faltando' }, 400);
    if (status !== 'aprovado' && status !== 'reprovado') return json({ error: 'status inválido' }, 400);
    if (status === 'reprovado' && !justificativa?.trim()) {
      return json({ error: 'justificativa obrigatória para reprovar' }, 400);
    }

    const { data: cli } = await sb.from('clientes').select('id, nome').eq('central_slug', slug).maybeSingle();
    if (!cli) return json({ error: 'link inválido' }, 404);

    // valida que a ideia pertence ao cliente do slug
    const { data: ideia } = await sb
      .from('conteudo_aprovacao')
      .select('id, cliente_id, visivel_cliente, titulo, mes_referencia, formato, link_drive, designer_demanda_id, status, categoria')
      .eq('id', id)
      .maybeSingle();
    if (!ideia || (ideia as any).cliente_id !== (cli as any).id || (ideia as any).visivel_cliente === false) {
      return json({ error: 'ideia não pertence a este cliente' }, 403);
    }

    // Aprovacao em conjunto (2+ aprovadores): todos precisam aprovar; qualquer reprovacao devolve.
    const { data: aprs } = await sb
      .from('cliente_aprovadores').select('id, nome')
      .eq('cliente_id', (cli as any).id).eq('ativo', true).order('ordem', { ascending: true });
    if ((aprs ?? []).length >= 2) {
      const apr = (aprs as any[]).find((a) => a.id === aprovador_id);
      if (!apr) return json({ error: 'informe quem está aprovando' }, 400);
      if ((ideia as any).status !== 'pendente') {
        return json({ error: 'este conteúdo já foi decidido' }, 409);
      }
      const just = (justificativa ?? '').trim().slice(0, 2000);
      const { error: eVoto } = await sb.from('conteudo_aprovacao_votos').upsert(
        { post_id: id, aprovador_id: apr.id, decisao: status, justificativa: status === 'reprovado' ? just : '', decidido_em: new Date().toISOString() },
        { onConflict: 'post_id,aprovador_id' },
      );
      if (eVoto) return json({ error: eVoto.message }, 500);

      if (status === 'reprovado') {
        const motivo = `${apr.nome}: ${just}`;
        const { error: eUp } = await sb
          .from('conteudo_aprovacao').update({ status: 'reprovado', justificativa: motivo } as any).eq('id', id);
        if (eUp) return json({ error: eUp.message }, 500);
        await devolverAoDesigner(sb, ideia, motivo);
        await avisarEquipe(
          sb,
          `❌ ${apr.nome} (${(cli as any).nome}) não aprovou "${(ideia as any).titulo}" (${(ideia as any).mes_referencia}).\n\n` +
          `Alteração pedida: ${just}`,
        );
        return json({ ok: true, finalizado: false, reprovado: true });
      }

      const finalizados = await finalizarSeTodosAprovaram(sb, [id], (aprs as any[]).map((a) => a.id));
      if (finalizados > 0) {
        await avisarEquipe(
          sb,
          `✅ Todos os aprovadores de ${(cli as any).nome} aprovaram "${(ideia as any).titulo}" (${(ideia as any).mes_referencia}).`,
          'aprovacao',
        );
      }
      return json({ ok: true, finalizado: finalizados > 0 });
    }

    const catItem: Categoria = (ideia as any).categoria === 'criativo' ? 'criativo' : 'organico';
    const emoji = catItem === 'criativo' ? '🎯 ' : '';
    const { error } = await sb
      .from('conteudo_aprovacao')
      .update({ status, justificativa: justificativa ?? '' } as any)
      .eq('id', id);
    if (error) return json({ error: error.message }, 500);

    if (status === 'reprovado') {
      await devolverAoDesigner(sb, ideia, (justificativa ?? '').trim());
      await avisarEquipe(
        sb,
        `${emoji}❌ ${(cli as any).nome} não aprovou ${catItem === 'criativo' ? 'o criativo ' : ''}"${(ideia as any).titulo}" (${(ideia as any).mes_referencia}).\n\n` +
        `Alteração pedida: ${justificativa}`,
      );
    } else {
      const { count } = await sb
        .from('conteudo_aprovacao')
        .select('id', { count: 'exact', head: true })
        .eq('cliente_id', (cli as any).id)
        .eq('mes_referencia', (ideia as any).mes_referencia)
        .eq('categoria', catItem)
        .eq('status', 'pendente')
        .neq('visivel_cliente', false);
      await avisarEquipe(
        sb,
        `${emoji}✅ ${(cli as any).nome} aprovou ${catItem === 'criativo' ? 'o criativo ' : ''}"${(ideia as any).titulo}" (${(ideia as any).mes_referencia}).\n\n` +
        (count
          ? `Ainda aguardando decisão: ${count}.`
          : `Todos os ${catItem === 'criativo' ? 'criativos' : 'conteúdos'} do mês já foram decididos.`),
        'aprovacao',
      );
    }

    return json({ ok: true });
  }

  return new Response('Method Not Allowed', { status: 405, headers: CORS });
});

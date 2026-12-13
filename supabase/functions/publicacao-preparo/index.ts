// =============================================================
// publicacao-preparo — ponte entre o preparador de arquivos (GitHub Action) e o banco.
// A Action só tem o PUBLICACAO_TOKEN; a chave de serviço nunca sai do Supabase.
//
// POST (header x-publicacao-token)
//   { acao: 'listar' }                                  → posts a preparar ou conferir
//   { acao: 'enviar', id, nomes: string[] }             → URLs de upload da cópia
//   { acao: 'resultado', id, versao, status, ... }      → grava pronto | problema | mudou
// =============================================================

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const BUCKET = 'publicacao';

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });

interface Versao { link_drive: string; formato: string; aprovado_cliente_em: string }

serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const token = Deno.env.get('PUBLICACAO_TOKEN') ?? '';
  if (!token || req.headers.get('x-publicacao-token') !== token) return json({ ok: false, error: 'não autorizado' }, 401);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const corpo = await req.json().catch(() => ({}));

  if (corpo.acao === 'listar') {
    const { data, error } = await sb.from('conteudo_aprovacao')
      .select('id, formato, link_drive, aprovado_cliente_em, preparo_status, preparo_assinatura')
      .in('preparo_status', ['pendente', 'pronto', 'problema'])
      .or('publicacao_status.is.null,publicacao_status.in.(falta_informacao,falta_capa,agendado,erro)')
      .order('dia_postagem', { ascending: true })
      .limit(500);
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, posts: data });
  }

  const id = String(corpo.id ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ ok: false, error: 'id inválido' }, 400);
  const pasta = `midia/${id}`;

  if (corpo.acao === 'enviar') {
    const nomes: string[] = Array.isArray(corpo.nomes) ? corpo.nomes : [];
    if (!nomes.length || nomes.length > 20 || nomes.some((n) => !/^\d{2}\.(jpg|mp4)$/.test(n))) {
      return json({ ok: false, error: 'nomes inválidos' }, 400);
    }
    const { data: antigos } = await sb.storage.from(BUCKET).list(pasta);
    if (antigos?.length) await sb.storage.from(BUCKET).remove(antigos.map((a) => `${pasta}/${a.name}`));
    const envios = [];
    for (const nome of nomes) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(`${pasta}/${nome}`);
      if (error) return json({ ok: false, error: error.message }, 500);
      envios.push({ path: data.path, url: data.signedUrl });
    }
    return json({ ok: true, envios });
  }

  if (corpo.acao === 'resultado') {
    const v = corpo.versao as Versao;
    let dados: Record<string, unknown>;
    if (corpo.status === 'pronto') {
      dados = {
        preparo_status: 'pronto', preparo_erro: null, preparo_avisos: corpo.avisos || null,
        preparo_assinatura: corpo.assinatura, midia: corpo.midia,
      };
    } else if (corpo.status === 'problema') {
      dados = {
        preparo_status: 'problema', preparo_erro: String(corpo.erro).slice(0, 500),
        preparo_assinatura: corpo.assinatura ?? null, midia: null,
      };
    } else if (corpo.status === 'mudou') {
      // arquivo trocado no Drive depois de aprovado: volta para a equipe reenviar
      dados = { status: 'pendente', etapa: 'editado', visivel_cliente: false, decidido_em: null, refeito: true };
    } else {
      return json({ ok: false, error: 'status inválido' }, 400);
    }
    // só grava se o post continua o mesmo de quando o preparo começou
    const { data, error } = await sb.from('conteudo_aprovacao').update(dados)
      .eq('id', id).eq('link_drive', v?.link_drive).eq('formato', v?.formato)
      .eq('aprovado_cliente_em', v?.aprovado_cliente_em)
      .select('id');
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, gravado: data.length === 1 });
  }

  return json({ ok: false, error: 'ação inválida' }, 400);
});

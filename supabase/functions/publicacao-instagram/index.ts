// =============================================================
// publicacao-instagram — ligação com a API do Instagram (só a equipe logada).
// O token fica no segredo META_PUBLICACAO_TOKEN e nunca volta para a tela.
//
//   { acao: 'verificar' }                        → confere token, permissões e validade
//   { acao: 'contas' }                           → contas do Instagram que o token alcança
//   { acao: 'vincular', clienteId, igUserId }    → liga (ou desliga, com null) a conta ao cliente
// =============================================================

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const GRAPH = 'https://graph.facebook.com/v27.0';
const NECESSARIAS = ['instagram_basic', 'instagram_content_publish', 'pages_read_engagement', 'pages_show_list'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

async function graph(url: string, token: string) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `A Meta respondeu ${r.status}`);
  return j;
}

interface Conta { id: string; username: string; pagina: string }

async function contas(token: string): Promise<Conta[]> {
  const lista: Conta[] = [];
  let url: string | undefined = `${GRAPH}/me/accounts?fields=name,instagram_business_account{id,username}&limit=100`;
  for (let i = 0; url && i < 10; i++) {
    const j = await graph(url, token);
    for (const p of j.data ?? []) {
      const ig = p.instagram_business_account;
      if (ig) lista.push({ id: ig.id, username: ig.username, pagina: p.name });
    }
    url = j.paging?.next;
  }
  return lista.sort((a, b) => a.username.localeCompare(b.username));
}

async function verificar(token: string) {
  const perm = await graph(`${GRAPH}/me/permissions`, token);
  const dadas = new Set((perm.data ?? [])
    .filter((p: { status: string }) => p.status === 'granted')
    .map((p: { permission: string }) => p.permission));
  const faltando = NECESSARIAS.filter((p) => !dadas.has(p));
  // a validade nem sempre pode ser consultada; sem ela o token segue valendo
  let expira: string | null = null;
  try {
    const d = (await graph(`${GRAPH}/debug_token?input_token=${encodeURIComponent(token)}`, token)).data ?? {};
    const prazos = [d.expires_at, d.data_access_expires_at].filter((n) => Number(n) > 0).map(Number);
    if (prazos.length) expira = new Date(Math.min(...prazos) * 1000).toISOString();
  } catch { /* segue sem a data */ }
  return { ok: faltando.length === 0, faltando, expira_em: expira, erro: null };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
  const { data: { user } } = await sb.auth.getUser(jwt);
  if (!user) return json({ ok: false, error: 'não autorizado' }, 401);
  const { data: perfil } = await sb.from('profiles').select('tipo').eq('id', user.id).maybeSingle();
  if (perfil?.tipo !== 'equipe') return json({ ok: false, error: 'não autorizado' }, 403);

  const corpo = await req.json().catch(() => ({}));
  const token = Deno.env.get('META_PUBLICACAO_TOKEN') ?? '';

  try {
    if (corpo.acao === 'verificar') {
      const situacao = token
        ? await verificar(token).catch((e) => ({ ok: false, faltando: [], expira_em: null, erro: e.message as string }))
        : { ok: false, faltando: [], expira_em: null, erro: 'O token da Meta ainda não foi salvo no Supabase.' };
      const { error } = await sb.from('publicacao_conexao')
        .upsert({ id: 1, ...situacao, verificado_em: new Date().toISOString() });
      if (error) return json({ ok: false, error: error.message }, 500);
      return json({ ok: true });
    }

    if (!token) return json({ ok: false, error: 'O token da Meta ainda não foi salvo no Supabase.' }, 400);
    if (corpo.acao === 'contas') return json({ ok: true, contas: await contas(token) });

    if (corpo.acao === 'vincular') {
      const conta = corpo.igUserId ? (await contas(token)).find((c) => c.id === corpo.igUserId) : null;
      if (corpo.igUserId && !conta) return json({ ok: false, error: 'O token não alcança essa conta.' }, 400);
      const { error } = await sb.from('clientes')
        .update({ ig_user_id: conta?.id ?? null, ig_username: conta?.username ?? null })
        .eq('id', String(corpo.clienteId));
      if (error) {
        return json({ ok: false, error: error.code === '23505' ? 'Essa conta já está ligada a outro cliente.' : error.message }, 400);
      }
      return json({ ok: true });
    }
    return json({ ok: false, error: 'ação inválida' }, 400);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 502);
  }
});

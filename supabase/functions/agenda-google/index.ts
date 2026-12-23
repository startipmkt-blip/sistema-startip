// =============================================================
// agenda-google — conexão da Agenda com o Google Agenda da Startip.
// GET  ?code&state → retorno do login do Google (redirect_uri)
// POST { acao: 'status' | 'sincronizar' }                       (equipe)
// POST { acao: 'conectar', voltar } | { acao: 'desconectar' }   (admin)
// POST { acao: 'configurar', destino, leitura[] }               (admin)
// =============================================================
// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { CLIENT_ID, conexao, ESCOPOS, exportar, google, googleConfigurado, importar, pedirToken, tokenDe } from '../_shared/googleAgenda.ts';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const REDIRECT = `${SUPABASE_URL}/functions/v1/agenda-google`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

async function listarCalendarios(token: string) {
  const r = await google(token, '/users/me/calendarList?maxResults=250');
  if (r.status !== 200) throw new Error(`Google respondeu ${r.status} ao listar as agendas.`);
  return (r.corpo?.items ?? []).map((c: any) => ({
    id: c.id, nome: c.summaryOverride ?? c.summary, principal: c.primary === true, escrita: ['owner', 'writer'].includes(c.accessRole),
  }));
}

async function retornoDoLogin(sb: any, url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? '';
  const { data: s } = await sb.from('visitas_google_state').delete().eq('state', state)
    .gt('created_at', new Date(Date.now() - 15 * 60000).toISOString()).select('voltar').maybeSingle();
  if (!s) return new Response('Esse login expirou. Volte ao Startip OS e clique em Conectar de novo.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const voltar = (r: string) => new Response(null, { status: 302, headers: { Location: `${s.voltar}/agenda?aba=config&google=${r}` } });
  const code = url.searchParams.get('code');
  if (!code) return voltar('negado');
  try {
    const t = await pedirToken({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT });
    // Na tela do Google dá para desmarcar permissões: sem as duas nada funciona.
    if (!t.refresh_token || !ESCOPOS.split(' ').every((e) => String(t.scope).split(' ').includes(e))) return voltar('permissao');
    const principal = (await listarCalendarios(t.access_token)).find((c: any) => c.principal);
    await sb.from('visitas_google').update({
      refresh_token: t.refresh_token, email: principal?.id ?? null, calendario_destino: principal?.id ?? null,
      calendarios_leitura: principal ? [principal.id] : [], sincronizado_em: null, erro: null, updated_at: new Date().toISOString(),
    }).eq('id', true);
    await importar(sb);
    await exportar(sb);
    return voltar('ok');
  } catch (e) {
    console.error('google: login', String(e));
    return voltar('erro');
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  if (req.method === 'GET') return retornoDoLogin(sb, new URL(req.url));
  if (req.method !== 'POST') return json({ error: 'método não permitido' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Não autorizado' }, 401);
  const sbUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sbUser.auth.getUser();
  if (!u?.user) return json({ error: 'Não autorizado' }, 401);
  const { data: equipe } = await sbUser.rpc('is_equipe');
  if (equipe !== true) return json({ error: 'Acesso restrito à equipe' }, 403);

  const b = await req.json().catch(() => ({}));

  if (b?.acao === 'sincronizar') {
    await importar(sb, b.maxIdade ?? 0);
    return json({ ok: true, ...(await exportar(sb)) });
  }

  if (b?.acao === 'status') {
    const c = await conexao(sb);
    if (!c) return json({ configurado: googleConfigurado(), conectado: false, redirect: REDIRECT });
    let calendarios: any[] = [];
    let erro = c.erro;
    try { calendarios = await listarCalendarios(await tokenDe(c)); } catch (e) { erro = String((e as Error)?.message ?? e); }
    return json({
      configurado: true, conectado: true, email: c.email, destino: c.calendario_destino, leitura: c.calendarios_leitura,
      sincronizado_em: c.sincronizado_em, erro, calendarios,
    });
  }

  const { data: admin } = await sbUser.rpc('is_admin');
  if (admin !== true) return json({ error: 'Só os sócios podem mudar a conexão com o Google.' }, 403);

  if (b?.acao === 'conectar') {
    if (!googleConfigurado()) return json({ error: 'Faltam GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET no Supabase.' }, 400);
    let voltar: string;
    try { voltar = new URL(String(b.voltar)).origin; } catch { return json({ error: 'Endereço de retorno inválido.' }, 400); }
    const state = crypto.randomUUID() + crypto.randomUUID();
    const { error } = await sb.from('visitas_google_state').insert({ state, voltar });
    if (error) return json({ error: error.message }, 500);
    const p = new URLSearchParams({
      client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: ESCOPOS,
      access_type: 'offline', prompt: 'consent', state,
    });
    return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` });
  }

  if (b?.acao === 'configurar') {
    const { error } = await sb.from('visitas_google').update({
      calendario_destino: b.destino || null, calendarios_leitura: (b.leitura ?? []).map(String), updated_at: new Date().toISOString(),
    }).eq('id', true);
    if (error) return json({ error: error.message }, 500);
    await importar(sb);
    await exportar(sb);
    return json({ ok: true });
  }

  if (b?.acao === 'desconectar') {
    const c = await conexao(sb);
    if (c) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: c.refresh_token }) }).catch(() => null);
    await sb.from('visitas_google').update({ refresh_token: null, email: null, calendario_destino: null, calendarios_leitura: [], sincronizado_em: null, erro: null }).eq('id', true);
    // Sem conexão a cópia envelheceria e deixaria horário preso.
    await sb.from('visitas_google_eventos').delete().neq('evento_id', '');
    return json({ ok: true });
  }
  return json({ error: 'ação desconhecida' }, 400);
});

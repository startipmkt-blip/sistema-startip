// =============================================================
// alertas-api — ações do painel STARTIP ALERTAS que precisam da uazapiGO.
// =============================================================
// POST { acao: 'sincronizar_grupos' }  → lista os grupos da uazapiGO e cataloga
//                                        (monitorar nasce DESLIGADO).
// POST { acao: 'testar_envio' }        → manda uma mensagem de teste ao grupo
//                                        interno configurado.
// Exige usuário autenticado da equipe.

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { chatLegado, uazChamar, uazConfigurado, uazEnviarTexto } from '../_shared/uazapi.ts';

const SUPABASE_URL      = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY          = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE      = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

// GET /group/list devolve { groups: [...] } (ou a lista direto). O chat_id é guardado
// no formato legado "<id>-group" para continuar casando com o que já está no banco.
async function listarGrupos(): Promise<{ chat_id: string; nome: string | null }[]> {
  const r = await uazChamar('/group/list?force=true&noparticipants=true', undefined, 'GET');
  if (!r.ok) throw new Error(`uazapi respondeu ${r.status}`);
  const j: any = await r.json().catch(() => null);
  const lista: any[] = Array.isArray(j) ? j : (j?.groups ?? j?.data ?? []);
  const achados = new Map<string, string | null>();
  for (const it of lista) {
    const jid = String(it?.JID ?? it?.jid ?? it?.id ?? '');
    if (!jid.endsWith('@g.us')) continue;
    achados.set(chatLegado(jid), it?.Name ?? it?.name ?? it?.subject ?? null);
  }
  return [...achados].map(([chat_id, nome]) => ({ chat_id, nome }));
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: CORS });

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ erro: 'não autenticado' }, 401);
  const sbUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sbUser.auth.getUser();
  if (!u?.user) return json({ erro: 'não autenticado' }, 401);
  const { data: ehEquipe } = await sbUser.rpc('is_equipe');
  if (ehEquipe !== true) return json({ erro: 'acesso restrito à equipe' }, 403);

  let body: any = {};
  try { body = await req.json(); } catch { /* corpo vazio */ }
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  if (body?.acao === 'sincronizar_grupos') {
    if (!uazConfigurado()) return json({ erro: 'credenciais uazapi ausentes (UAZAPI_URL / UAZAPI_TOKEN)' }, 500);
    let grupos: { chat_id: string; nome: string | null }[];
    try { grupos = await listarGrupos(); }
    catch (e) { return json({ erro: String((e as Error)?.message ?? e) }, 502); }
    if (grupos.length === 0) return json({ ok: true, total: 0, aviso: 'Nenhum grupo retornado pela uazapiGO.' });
    const { error } = await sb.from('alertas_grupos').upsert(
      grupos.map((g) => ({ chat_id: g.chat_id, nome_grupo: g.nome })),
      { onConflict: 'chat_id' },
    );
    if (error) return json({ erro: error.message }, 500);
    return json({ ok: true, total: grupos.length });
  }

  if (body?.acao === 'testar_envio') {
    const { data: cfg } = await sb.from('alertas_config').select('grupo_interno_id').eq('id', true).maybeSingle();
    if (!cfg?.grupo_interno_id) return json({ erro: 'Selecione o grupo interno primeiro.' }, 400);
    const r = await uazEnviarTexto(
      cfg.grupo_interno_id,
      '✅ STARTIP ALERTAS: teste de conexão. Os alertas de atendimento chegarão neste grupo.',
    );
    if (!r.ok) return json({ erro: r.erro ?? 'uazapi falhou' }, 502);
    await sb.from('alertas_log').insert({ tipo: 'teste_envio', usuario_id: u.user.id });
    return json({ ok: true });
  }

  return json({ erro: 'ação desconhecida' }, 400);
});

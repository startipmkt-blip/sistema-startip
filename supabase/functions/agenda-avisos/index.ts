// =============================================================
// agenda-avisos — ações da equipe na Agenda que usam a uazapiGO.
// POST { acao: 'enviar', reenviar?: boolean } → manda os avisos em aberto
// POST { acao: 'testar' }                     → mensagem de teste no grupo escolhido
// =============================================================
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { enviarAvisos } from '../_shared/agendaAvisos.ts';
import { uazEnviarTexto } from '../_shared/uazapi.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'método não permitido' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Não autorizado' }, 401);
  const sbUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await sbUser.auth.getUser();
  if (!u?.user) return json({ error: 'Não autorizado' }, 401);
  const { data: equipe } = await sbUser.rpc('is_equipe');
  if (equipe !== true) return json({ error: 'Acesso restrito à equipe' }, 403);

  const b = await req.json().catch(() => ({}));
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  if (b?.acao === 'enviar') return json({ ok: true, ...(await enviarAvisos(sb, { comErro: b.reenviar === true })) });

  if (b?.acao === 'testar') {
    const { data: cfg } = await sb.from('visitas_config').select('grupo_chat_id').eq('id', true).maybeSingle();
    if (!cfg?.grupo_chat_id) return json({ error: 'Escolha e salve o grupo primeiro.' }, 400);
    const r = await uazEnviarTexto(cfg.grupo_chat_id, '✅ Agenda Startip: teste de conexão. Os horários marcados pelos clientes vão chegar aqui.');
    return r.ok ? json({ ok: true }) : json({ error: r.erro ?? 'A uazapi não respondeu.' }, 502);
  }
  return json({ error: 'ação desconhecida' }, 400);
});

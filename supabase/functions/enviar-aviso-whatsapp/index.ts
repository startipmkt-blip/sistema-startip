// =============================================================
// enviar-aviso-whatsapp — POST { cliente_id, texto }
// Envia mensagem via uazapiGO pro número/grupo do cliente
// (coluna clientes.whatsapp_chat_id).
// =============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { uazEnviarTexto } from '../_shared/uazapi.ts';

const SUPABASE_URL      = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY          = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE      = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(o: unknown, s = 200) {
  return new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: CORS });

  // Só a equipe logada pode disparar mensagens: a anon key é pública e,
  // sozinha, passa pelo verify_jwt do gateway.
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Não autorizado' }, 401);
  const sbUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: user } = await sbUser.auth.getUser();
  if (!user?.user) return json({ error: 'Não autorizado' }, 401);
  const { data: eq } = await sbUser.rpc('is_equipe');
  if (!eq) return json({ error: 'Apenas a equipe pode enviar mensagens' }, 403);

  const body = await req.json().catch(() => ({}));
  const { cliente_id, texto } = body as { cliente_id?: string; texto?: string };
  if (!cliente_id || !texto?.trim()) return json({ error: 'cliente_id e texto obrigatórios' }, 400);

  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  const { data: cli } = await sb.from('clientes').select('whatsapp_chat_id, nome').eq('id', cliente_id).maybeSingle();
  const chatId = (cli as any)?.whatsapp_chat_id;
  if (!chatId) return json({ error: 'Cliente sem whatsapp_chat_id cadastrado' }, 400);

  const r = await uazEnviarTexto(chatId, texto);
  if (!r.ok) return json({ error: r.erro ?? 'falha uazapi', raw: r.corpo }, 500);

  return json({ ok: true, id: r.id });
});

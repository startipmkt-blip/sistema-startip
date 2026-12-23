// =============================================================
// agenda-publica — página /marcar/:slug (sem login)
// GET  ?slug=...                                    → horários e marcações do cliente
// POST { slug, acao: 'marcar', data, hora, itens, contato, email, trocar }
// POST { slug, acao: 'cancelar', id }
// As regras ficam no banco (migration 0106). Aqui só repassa e dispara o WhatsApp.
// =============================================================
// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { enviarAvisos } from '../_shared/agendaAvisos.ts';
import { exportar, importar } from '../_shared/googleAgenda.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

function segundoPlano(p: Promise<unknown>) {
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) { rt.waitUntil(p); return Promise.resolve(); }
  return p;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  async function estado(slug: string) {
    const { data, error } = await sb.rpc('visitas_publico', { p_slug: slug });
    if (error) { console.error('visitas_publico', error.message); return json({ error: 'Não foi possível abrir a agenda. Tente de novo.' }, 500); }
    return data ? json(data) : json({ error: 'Link inválido ou desativado.' }, 404);
  }

  if (req.method === 'GET') {
    // Compromissos novos no Google da Startip aparecem aqui sem depender de cron.
    await importar(sb, 120);
    return estado(new URL(req.url).searchParams.get('slug') ?? '');
  }
  if (req.method !== 'POST') return json({ error: 'método não permitido' }, 405);

  let b: any;
  try { b = await req.json(); } catch { return json({ error: 'Pedido inválido.' }, 400); }
  const slug = String(b?.slug ?? '');

  if (b?.acao === 'marcar') await importar(sb, 20);

  const { data: id, error } = b?.acao === 'marcar'
    ? await sb.rpc('visitas_marcar', {
      p_slug: slug, p_data: b.data, p_hora: b.hora,
      p_itens: Array.isArray(b.itens) ? b.itens.map(String) : null,
      p_contato: b.contato ? String(b.contato) : null, p_trocar: b.trocar ?? null,
      p_email: b.email ? String(b.email) : null,
    })
    : b?.acao === 'cancelar'
    ? await sb.rpc('visitas_cancelar', { p_slug: slug, p_id: b.id })
    : { data: null, error: { code: 'P0001', message: 'Ação desconhecida.' } };

  if (error) {
    // P0001 = raise exception das nossas funções: texto pronto para o cliente ler.
    if (error.code === 'P0001') return json({ error: error.message }, 409);
    console.error('agenda-publica', error.code, error.message);
    return json({ error: 'Não foi possível salvar. Tente de novo.' }, 500);
  }
  await segundoPlano(Promise.all([enviarAvisos(sb, { marcacaoId: id as string }), exportar(sb)]));
  return estado(slug);
});

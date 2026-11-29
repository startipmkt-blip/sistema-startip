// =============================================================
// ideias-devolutiva — POST { link }
// Manda UMA mensagem no grupo de ideias, mencionando a responsável,
// com tudo que está em "alteração"/"reprovada" e ainda não foi avisado.
// Só admin (quem revisa).
// =============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL      = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY          = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE      = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ZAPI_INSTANCE_ID  = Deno.env.get('ZAPI_INSTANCE_ID') ?? '';
const ZAPI_TOKEN        = Deno.env.get('ZAPI_TOKEN') ?? '';
const ZAPI_CLIENT_TOKEN = Deno.env.get('ZAPI_CLIENT_TOKEN') ?? '';

const MAX_ITENS = 15;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(o: unknown, s = 200) {
  return new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
}

const dm = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

function bloco(i: any): string {
  const motivo = [...(i.revisao_motivos ?? []), String(i.revisao_obs ?? '').trim()].filter(Boolean).join(' · ');
  const prazo = i.revisao_prazo ? ` _(até ${dm(i.revisao_prazo)})_` : '';
  return `• *${i.clientes?.nome ?? 'Cliente'}* — ${i.titulo}${prazo}\n   ${motivo.slice(0, 300)}`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: CORS });

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Não autorizado' }, 401);
  const sbUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data: user } = await sbUser.auth.getUser();
  if (!user?.user) return json({ error: 'Não autorizado' }, 401);
  const { data: admin } = await sbUser.rpc('is_admin');
  if (!admin) return json({ error: 'Apenas os sócios podem enviar a devolutiva' }, 403);

  const { link } = (await req.json().catch(() => ({}))) as { link?: string };
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const { data: cfg } = await sb.from('gestao_conteudo_config').select('*').limit(1).maybeSingle();
  const grupo = String((cfg as any)?.ideias_grupo_chat_id ?? '').trim();
  const fone = String((cfg as any)?.ideias_mencao_fone ?? '').replace(/\D/g, '');
  if (!grupo) return json({ error: 'Grupo de ideias não configurado' }, 400);

  const { data, error } = await sb
    .from('ideias_conteudo')
    .select('id, titulo, revisao, revisao_obs, revisao_motivos, revisao_prazo, clientes(nome)')
    .in('revisao', ['alteracao', 'reprovada'])
    .is('devolutiva_em', null)
    .order('revisao_em', { ascending: true });
  if (error) return json({ error: error.message }, 500);
  const itens = (data ?? []) as any[];
  if (itens.length === 0) return json({ error: 'Não há devolutiva nova para enviar' }, 400);

  // A mensagem é curta de propósito: o que passar do limite fica para o próximo envio.
  const enviados = itens.slice(0, MAX_ITENS);
  const ajustes = enviados.filter((i) => i.revisao === 'alteracao');
  const reprovadas = enviados.filter((i) => i.revisao === 'reprovada');

  const partes = [`${fone ? `@${fone} ` : ''}Tem devolutiva das suas ideias de conteúdo 📝`];
  if (ajustes.length) partes.push(`✏️ *Para ajustar (${ajustes.length})*\n${ajustes.map(bloco).join('\n')}`);
  if (reprovadas.length) partes.push(`❌ *Reprovadas — criar outra no lugar (${reprovadas.length})*\n${reprovadas.map(bloco).join('\n')}`);
  if (itens.length > enviados.length) partes.push(`…e mais ${itens.length - enviados.length} no sistema.`);
  if (link && /^https:\/\//.test(link)) partes.push(`Abrir no sistema: ${link}`);

  const resp = await fetch(`https://api.z-api.io/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_TOKEN}/send-text`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(ZAPI_CLIENT_TOKEN ? { 'Client-Token': ZAPI_CLIENT_TOKEN } : {}),
    },
    body: JSON.stringify({ phone: grupo, message: partes.join('\n\n'), ...(fone ? { mentioned: [fone] } : {}) }),
  });
  const rBody = await resp.json().catch(() => ({}));
  if (!resp.ok) return json({ error: rBody?.error ?? rBody?.message ?? 'falha z-api' }, 500);

  // Os que ficaram fora da lista também contam como avisados: o total foi informado.
  await sb.from('ideias_conteudo')
    .update({ devolutiva_em: new Date().toISOString() })
    .in('id', itens.map((i) => i.id));

  return json({ ok: true, enviados: itens.length });
});

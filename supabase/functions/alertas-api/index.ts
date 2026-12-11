// =============================================================
// alertas-api — ações do painel STARTIP ALERTAS que precisam da uazapiGO.
// =============================================================
// POST { acao: 'sincronizar_grupos' }  → lista os grupos da uazapiGO e cataloga
//                                        (monitorar nasce DESLIGADO).
// POST { acao: 'status_conexao' }      → instância conectada? webhook apontando pra cá?
// POST { acao: 'conectar_webhook' }    → cria/atualiza o webhook da instância para o uazapi-webhook.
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

// POST /group/list (paginado, recomendado pela uazapiGO) devolve
// { groups: [...], pagination: { hasMore, nextOffset } }. Se a instância for
// antiga e não aceitar o POST, cai no GET legado. O chat_id é guardado no
// formato legado "<id>-group" para continuar casando com o que já está no banco.
async function listarGrupos(): Promise<{ chat_id: string; nome: string | null }[]> {
  const achados = new Map<string, string | null>();
  const guardar = (lista: any[]) => {
    for (const it of lista ?? []) {
      const jid = String(it?.JID ?? it?.jid ?? it?.id ?? '');
      if (!jid.endsWith('@g.us')) continue;
      achados.set(chatLegado(jid), it?.Name ?? it?.name ?? it?.subject ?? null);
    }
  };

  let offset = 0;
  for (let pagina = 0; pagina < 20; pagina++) {
    const r = await uazChamar('/group/list', { limit: 500, offset, force: pagina === 0, noParticipants: true });
    if (!r.ok) {
      if (pagina > 0) break;
      // Fallback: GET legado.
      const g = await uazChamar('/group/list?force=true&noParticipants=true', undefined, 'GET');
      if (!g.ok) throw new Error(`uazapi respondeu ${g.status} ao listar grupos`);
      const j: any = await g.json().catch(() => null);
      guardar(Array.isArray(j) ? j : (j?.groups ?? j?.data ?? []));
      break;
    }
    const j: any = await r.json().catch(() => null);
    guardar(Array.isArray(j) ? j : (j?.groups ?? []));
    const pg = j?.pagination;
    if (!pg?.hasMore) break;
    offset = Number(pg.nextOffset ?? offset + 500);
  }
  return [...achados].map(([chat_id, nome]) => ({ chat_id, nome }));
}

// URL do webhook de entrada (uazapi-webhook) com o segredo ?t=.
const WEBHOOK_TOKEN = Deno.env.get('UAZAPI_WEBHOOK_TOKEN') ?? '';
const WEBHOOK_BASE = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/uazapi-webhook`;
const ehNossoWebhook = (url: unknown) => typeof url === 'string' && url.startsWith(WEBHOOK_BASE);
// Eventos necessários: mensagens (CRM + alertas) e status de entrega.
// NÃO excluímos wasSentByApi: respostas mandadas pelo inbox do sistema contam como resposta da equipe.
const EVENTOS = ['messages', 'messages_update'];

async function lerWebhooks(): Promise<any[]> {
  const r = await uazChamar('/webhook', undefined, 'GET');
  if (!r.ok) throw new Error(`uazapi respondeu ${r.status} ao ler o webhook`);
  const j: any = await r.json().catch(() => null);
  return Array.isArray(j) ? j : (j ? [j] : []);
}

async function statusConexao() {
  let instancia: any = null;
  let conectado = false;
  let erroInstancia: string | null = null;
  try {
    const r = await uazChamar('/instance/status', undefined, 'GET');
    const j: any = await r.json().catch(() => null);
    if (!r.ok) erroInstancia = `uazapi respondeu ${r.status}`;
    instancia = j?.instance ?? null;
    conectado = j?.status?.connected === true || instancia?.status === 'connected';
  } catch (e) { erroInstancia = String((e as Error)?.message ?? e); }

  let webhook: any = null;
  let erroWebhook: string | null = null;
  try {
    const lista = await lerWebhooks();
    const nosso = lista.find((w) => ehNossoWebhook(w?.url));
    webhook = nosso
      ? {
        configurado: true,
        ativo: nosso.enabled !== false,
        eventos: nosso.events ?? [],
        saude: nosso.health?.status ?? null,
        ultimo_erro: nosso.health?.lastError ?? null,
        ultimo_sucesso: nosso.health?.lastSuccessAt ?? null,
      }
      : { configurado: false, outros: lista.length };
  } catch (e) { erroWebhook = String((e as Error)?.message ?? e); }

  return {
    conectado,
    numero: instancia?.owner ?? null,
    nome: instancia?.profileName ?? instancia?.name ?? null,
    status_instancia: instancia?.status ?? null,
    erro_instancia: erroInstancia,
    webhook,
    erro_webhook: erroWebhook,
    webhook_token_ok: Boolean(WEBHOOK_TOKEN),
  };
}

// Cria ou atualiza SÓ o nosso webhook (outros webhooks da instância ficam intactos).
async function conectarWebhook(): Promise<{ ok: boolean; erro?: string }> {
  if (!WEBHOOK_TOKEN) return { ok: false, erro: 'Falta o secret UAZAPI_WEBHOOK_TOKEN no Supabase.' };
  const url = `${WEBHOOK_BASE}?t=${encodeURIComponent(WEBHOOK_TOKEN)}`;
  const lista = await lerWebhooks();
  const nosso = lista.find((w) => ehNossoWebhook(w?.url));
  const corpo: Record<string, unknown> = {
    url, enabled: true, events: EVENTOS, excludeMessages: [], addUrlEvents: false, addUrlTypesMessages: false,
  };
  if (nosso?.id) { corpo.action = 'update'; corpo.id = nosso.id; }
  else if (lista.length > 0) { corpo.action = 'add'; }
  // sem nenhum webhook: modo simples (sem action) cria o único webhook da instância.
  const r = await uazChamar('/webhook', corpo);
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return { ok: false, erro: `uazapi respondeu ${r.status}: ${t.slice(0, 200)}` };
  }
  return { ok: true };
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
      grupos.map((g) => ({ chat_id: g.chat_id, nome_grupo: g.nome, tipo: 'grupo' })),
      { onConflict: 'chat_id' },
    );
    if (error) return json({ erro: error.message }, 500);
    return json({ ok: true, total: grupos.length });
  }

  if (body?.acao === 'status_conexao') {
    if (!uazConfigurado()) return json({ erro: 'credenciais uazapi ausentes (UAZAPI_URL / UAZAPI_TOKEN)' }, 500);
    return json({ ok: true, ...(await statusConexao()) });
  }

  if (body?.acao === 'conectar_webhook') {
    if (!uazConfigurado()) return json({ erro: 'credenciais uazapi ausentes (UAZAPI_URL / UAZAPI_TOKEN)' }, 500);
    try {
      const r = await conectarWebhook();
      if (!r.ok) return json({ erro: r.erro }, 502);
      await sb.from('alertas_log').insert({ tipo: 'webhook_conectado', usuario_id: u.user.id });
      return json({ ok: true, ...(await statusConexao()) });
    } catch (e) { return json({ erro: String((e as Error)?.message ?? e) }, 502); }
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

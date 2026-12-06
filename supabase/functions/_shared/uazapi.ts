// =============================================================
// _shared/uazapi.ts — cliente único da uazapiGO (substitui a Z-API).
// =============================================================
// Secrets (supabase secrets set):
//   UAZAPI_URL    → URL do servidor da instância, ex.: https://startip.uazapi.com
//   UAZAPI_TOKEN  → token da instância (vai no header "token")
//   UAZAPI_WEBHOOK_TOKEN → segredo da URL do webhook de entrada (uazapi-webhook)
//
// Convenção de destino: a uazapi aceita no campo "number" o telefone só com
// dígitos OU o JID do grupo (…@g.us). Os grupos já cadastrados no banco vieram
// da Z-API como "<id>-group" — uazNumero() converte para o JID, então não
// precisa migrar dado nenhum.

// deno-lint-ignore-file no-explicit-any

const BASE = (Deno.env.get('UAZAPI_URL') ?? '').trim().replace(/\/+$/, '');
const TOKEN = (Deno.env.get('UAZAPI_TOKEN') ?? '').trim();

export const uazConfigurado = (): boolean => Boolean(BASE && TOKEN);

/** "5511999@c.us" | "5511 9999-9999" | "<id>-group" | "<id>@g.us" → formato aceito pela uazapi. */
export function uazNumero(chat: string): string {
  const s = String(chat ?? '').trim();
  if (!s) return '';
  if (s.endsWith('@g.us')) return s;
  if (s.endsWith('-group')) return `${s.slice(0, -'-group'.length)}@g.us`;
  if (s.includes('@')) return s.split('@')[0].split(':')[0];
  return s.replace(/\D/g, '');
}

/** Chamada crua. Lança só em erro de rede; status HTTP fica com o chamador. */
export function uazChamar(path: string, body?: unknown, method: 'GET' | 'POST' | 'DELETE' = 'POST'): Promise<Response> {
  return fetch(`${BASE}${path}`, {
    method,
    headers: {
      token: TOKEN,
      Accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export type UazResultado = { ok: boolean; id: string | null; erro: string | null; status: number; corpo: any };

/** POST com leitura do corpo e id da mensagem já extraído. Nunca lança. */
export async function uazEnviar(path: string, body: Record<string, unknown>): Promise<UazResultado> {
  if (!uazConfigurado()) return { ok: false, id: null, erro: 'credenciais uazapi ausentes (UAZAPI_URL / UAZAPI_TOKEN)', status: 0, corpo: null };
  try {
    const r = await uazChamar(path, body);
    const txt = await r.text();
    let j: any = null;
    try { j = JSON.parse(txt); } catch { /* resposta não-JSON */ }
    if (!r.ok) {
      return { ok: false, id: null, erro: `uazapi HTTP ${r.status}: ${(j?.error ?? j?.message ?? txt).toString().slice(0, 200)}`, status: r.status, corpo: j };
    }
    const id = j?.messageid ?? j?.messageId ?? j?.id ?? null;
    return { ok: true, id: id ? String(id) : null, erro: null, status: r.status, corpo: j };
  } catch (err) {
    return { ok: false, id: null, erro: String((err as Error)?.message ?? err).slice(0, 200), status: 0, corpo: null };
  }
}

/** Texto simples para pessoa ou grupo. mentions = telefones (só dígitos) a marcar. */
export function uazEnviarTexto(
  chat: string,
  texto: string,
  opts: { replyId?: string; mentions?: string[] } = {},
): Promise<UazResultado> {
  return uazEnviar('/send/text', {
    number: uazNumero(chat),
    text: texto,
    ...(opts.replyId ? { replyid: opts.replyId } : {}),
    ...(opts.mentions?.length ? { mentions: opts.mentions.map((m) => m.replace(/\D/g, '')).join(',') } : {}),
  });
}

/**
 * Inverso de uazNumero(): JID da uazapi → formato que o banco já guarda (herdado da Z-API).
 * Grupo "<id>@g.us" → "<id>-group"; pessoa → só dígitos. Assim leads, grupos e
 * alertas existentes continuam batendo sem migração de dados.
 */
export function chatLegado(jid: string): string {
  const s = String(jid ?? '').trim();
  if (!s) return '';
  if (s.endsWith('@g.us')) return `${s.slice(0, -'@g.us'.length)}-group`;
  return s.split('@')[0].split(':')[0].replace(/\D/g, '') || s;
}

/** Só os dígitos de um JID/telefone ("5511999@s.whatsapp.net" → "5511999"); null se não houver. */
export function uazDigitos(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const d = v.split('@')[0].split(':')[0].replace(/\D/g, '');
  return d.length >= 5 ? d : null;
}

// =============================================================
// uazapi-webhook — RECEBE eventos da uazapiGO (mensagens, mídia, reply, reação, status).
// =============================================================
// Configurar na instância (uazapiGO → Webhook), URL:
//   https://<projeto>.supabase.co/functions/v1/uazapi-webhook?t=<UAZAPI_WEBHOOK_TOKEN>
//   eventos: messages, messages_update   |   excluir: wasSentByApi NÃO precisa filtrar
// A uazapi não assina o webhook. Autenticação em duas camadas: o segredo ?t= da
// URL e, quando vier, o "token" da instância no corpo (comparado com UAZAPI_TOKEN).
//
// Detecta texto, imagem, áudio, documento, vídeo, sticker e reações. Se for
// mídia, pede o arquivo em /message/download e sobe pro bucket crm-media do
// Supabase para termos posse do arquivo.
//
// IDs de chat são convertidos para o formato legado do banco ("<id>-group" para
// grupos, só dígitos para pessoas) — ver chatLegado() em _shared/uazapi.ts.
// =============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { chatLegado, uazChamar, uazDigitos } from '../_shared/uazapi.ts';

const TOKEN_ESPERADO = Deno.env.get('UAZAPI_WEBHOOK_TOKEN') ?? '';
const TOKEN_INSTANCIA = Deno.env.get('UAZAPI_TOKEN') ?? '';
const SUPABASE_URL   = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE   = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

function tokenIgual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function txt(v: unknown): string | null {
  return typeof v === 'string' ? v.trim() : null;
}

// Parser do nome do grupo WhatsApp: "🌐 Empresa | Pilar" → { empresa, pilar }.
// Espelho de src/shared/lib/pillars.ts — mantém em sync se mudar as chaves.
const MAPA_PILAR: Record<string, 'traffic' | 'social' | 'gmb' | 'cs'> = {
  'trafego pago': 'traffic', 'tráfego pago': 'traffic', 'trafego': 'traffic', 'tráfego': 'traffic',
  'social media': 'social', 'social midia': 'social', 'social mídia': 'social', 'social': 'social',
  'google meu negocio': 'gmb', 'google meu negócio': 'gmb', 'gmn': 'gmb', 'gmb': 'gmb',
  'customer success': 'cs', 'cs': 'cs', 'sucesso do cliente': 'cs',
};
function parseNomeGrupo(nome: string | null): { empresa: string | null; pilar: string | null } {
  if (!nome) return { empresa: null, pilar: null };
  const semGlobo = nome.trim().replace(/^🌐\s*/u, '').trim();
  if (!semGlobo) return { empresa: null, pilar: null };
  const partes = semGlobo.split(/\s*[|\-–]\s+/).map((p) => p.trim()).filter(Boolean);
  if (partes.length < 2) return { empresa: semGlobo, pilar: null };
  let pilar: string | null = null;
  const empresaPartes: string[] = [];
  for (const p of partes) {
    const chave = p.toLowerCase();
    if (chave in MAPA_PILAR) {
      if (!pilar) pilar = MAPA_PILAR[chave];
    } else {
      empresaPartes.push(p);
    }
  }
  return { empresa: empresaPartes.join(' - ').trim() || semGlobo, pilar };
}

interface Extracao {
  chatId: string | null;
  chatName: string | null;
  isGroup: boolean;
  senderName: string | null;
  senderPhone: string | null;
  fotoUrl: string | null;
  fromMe: boolean;
  waMessageId: string | null;
  // Conteúdo
  tipo: 'texto' | 'imagem' | 'audio' | 'documento' | 'video' | 'sticker' | 'reacao' | 'sistema';
  texto: string | null;              // texto ou legenda
  temMidia: boolean;                 // o arquivo é baixado depois, por /message/download
  midiaMime: string | null;
  midiaNome: string | null;
  midiaDuracao: number | null;
  // Reply
  quotedWaId: string | null;
  // Reação
  reacaoEmoji: string | null;
  reacaoAlvoWaId: string | null;
}

// Id "cru" do WhatsApp: a uazapi manda "id" como "<dono>:<messageid>" e "messageid" puro.
function idCru(msg: any): string | null {
  const v = txt(msg?.messageid) ?? txt(msg?.messageId) ?? txt(msg?.id);
  return v ? v.split(':').pop() ?? v : null;
}

const TIPOS: [string, Extracao['tipo']][] = [
  ['reaction', 'reacao'], ['sticker', 'sticker'], ['image', 'imagem'], ['video', 'video'],
  ['ptt', 'audio'], ['audio', 'audio'], ['document', 'documento'],
];

function extrair(payload: any): Extracao {
  const msg: any = payload?.message ?? {};
  const chat: any = payload?.chat ?? {};
  const jid = txt(msg?.chatid) ?? txt(chat?.wa_chatid) ?? '';
  const isGroup = msg?.isGroup === true || jid.endsWith('@g.us');
  const fromMe = msg?.fromMe === true;
  // Conversa privada às vezes chega com JID "@lid" (id interno do WhatsApp, não é telefone).
  // Nesse caso usa o telefone real quando a uazapi manda; senão fica o id mesmo.
  let chatId = jid ? chatLegado(jid) : null;
  if (!isGroup && jid.endsWith('@lid')) {
    const fone = uazDigitos(chat?.phone) ?? (fromMe ? null : (uazDigitos(msg?.sender_pn) ?? uazDigitos(chat?.wa_chatid)));
    if (fone) chatId = fone;
  }

  const senderName = txt(msg?.senderName);
  const senderPhone = isGroup
    ? (uazDigitos(msg?.sender_pn) ?? uazDigitos(msg?.sender))
    : chatId;

  // Em grupos, a foto do chat é a do grupo (não a de quem escreveu).
  const fotoUrl = txt(chat?.imagePreview) ?? txt(chat?.image) ?? null;
  const chatName = isGroup
    ? (txt(chat?.name) ?? txt(msg?.groupName))
    : (txt(chat?.wa_contactName) ?? txt(chat?.name) ?? (fromMe ? null : senderName));

  const content: any = msg?.content && typeof msg.content === 'object' ? msg.content : {};
  const mtype = String(msg?.messageType ?? msg?.mediaType ?? '').toLowerCase();
  const tipo = TIPOS.find(([k]) => mtype.includes(k))?.[1] ?? 'texto';

  const out: Extracao = {
    chatId, chatName, isGroup, senderName, senderPhone, fotoUrl, fromMe,
    waMessageId: idCru(msg),
    tipo,
    texto: null, temMidia: false, midiaMime: null, midiaNome: null, midiaDuracao: null,
    quotedWaId: null, reacaoEmoji: null, reacaoAlvoWaId: null,
  };

  if (tipo === 'reacao') {
    out.reacaoEmoji = txt(msg?.text) ?? (typeof msg?.content === 'string' ? txt(msg.content) : null);
    out.reacaoAlvoWaId = (txt(msg?.reaction) ?? '').split(':').pop() || null;
  } else if (tipo === 'texto') {
    out.texto = txt(msg?.text) ?? (typeof msg?.content === 'string' ? txt(msg.content) : null) ?? null;
  } else {
    out.temMidia = true;
    out.texto = txt(msg?.text) ?? txt(content?.caption);
    out.midiaMime = txt(content?.mimetype) ?? txt(msg?.mimetype) ??
      ({ imagem: 'image/jpeg', audio: 'audio/ogg', video: 'video/mp4', sticker: 'image/webp', documento: 'application/octet-stream' } as any)[tipo] ?? null;
    out.midiaNome = tipo === 'documento'
      ? (txt(content?.fileName) ?? txt(msg?.fileName) ?? txt(content?.title) ?? txt(msg?.title))
      : null;
    const seg = Number(content?.seconds ?? msg?.seconds);
    out.midiaDuracao = Number.isFinite(seg) && seg > 0 ? seg : null;
  }

  // Reply (quote): a uazapi manda o id da mensagem citada em "quoted".
  const q = txt(msg?.quoted);
  out.quotedWaId = q ? (q.split(':').pop() || null) : null;

  return out;
}

// Pede o arquivo à uazapi (/message/download) e sobe pro bucket crm-media.
async function baixarESalvar(
  sb: any,
  dados: Extracao,
  leadId: string,
): Promise<{ path: string | null; nome: string | null }> {
  if (!dados.temMidia || !dados.waMessageId) return { path: null, nome: null };
  try {
    const d = await uazChamar('/message/download', { id: dados.waMessageId });
    if (!d.ok) return { path: null, nome: null };
    const info: any = await d.json().catch(() => ({}));
    const fileUrl = txt(info?.fileURL) ?? txt(info?.fileUrl);
    if (!fileUrl || !/^https:\/\//i.test(fileUrl)) return { path: null, nome: null };
    const resp = await fetch(fileUrl);
    if (!resp.ok) return { path: null, nome: null };
    const buf = new Uint8Array(await resp.arrayBuffer());
    const mime = (txt(info?.mimetype) ?? dados.midiaMime ?? '').split(';')[0] || null;
    if (mime) dados.midiaMime = mime;
    const ext = extPorMime(dados.midiaMime) || 'bin';
    const nome = dados.midiaNome ?? `whatsapp-${dados.tipo}-${Date.now()}.${ext}`;
    const path = `${leadId}/${crypto.randomUUID()}-${nome}`;
    const { error } = await sb.storage
      .from('crm-media')
      .upload(path, buf, { contentType: dados.midiaMime ?? undefined, upsert: false });
    if (error) return { path: null, nome };
    return { path, nome };
  } catch {
    return { path: null, nome: null };
  }
}

function extPorMime(mime: string | null): string | null {
  if (!mime) return null;
  const m: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav',
    'video/mp4': 'mp4', 'video/webm': 'webm',
    'application/pdf': 'pdf', 'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  };
  return m[mime] ?? null;
}

// STARTIP ALERTAS: registra a mensagem de grupo no motor de atendimento.
// Roda ANTES do fluxo do CRM e nunca derruba o webhook (falha só é logada).
// Eventos que não são pedido de atendimento (entrada/saída, edição, reação,
// figurinha, etc.) são descartados no banco pela própria função.
async function registrarAlerta(sb: any, payload: any, dados: Extracao): Promise<void> {
  // Grupos e contatos privados: o banco descarta privados que não foram cadastrados.
  if (!dados.chatId || !dados.waMessageId) return;
  const msg: any = payload?.message ?? {};
  if (msg?.edited === true || String(msg?.chatid ?? '').endsWith('@newsletter')) return;
  if (!['texto', 'imagem', 'audio', 'video', 'documento'].includes(dados.tipo)) return;

  const m = Number(msg?.messageTimestamp);
  let ocorrido = Number.isFinite(m) && m > 0 ? new Date(m < 1e12 ? m * 1000 : m) : new Date();
  if (ocorrido.getTime() > Date.now() + 3600_000) ocorrido = new Date();

  const { error } = await sb.rpc('alertas_registrar_evento', {
    p_instance: txt(payload?.instanceName) ?? txt(payload?.instance?.id) ?? txt(payload?.instance?.name) ?? 'uazapi',
    p_message_id: dados.waMessageId,
    p_chat_id: dados.chatId,
    p_chat_nome: dados.chatName,
    p_remetente_fone: dados.senderPhone,
    p_remetente_nome: dados.senderName,
    p_from_me: dados.fromMe,
    p_from_api: msg?.wasSentByApi === true,
    p_tipo: dados.tipo,
    p_texto: dados.texto,
    p_ocorrido_em: ocorrido.toISOString(),
  });
  if (error) console.log('ALERTAS_ERRO', error.message);
}

serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  const url = new URL(req.url);
  const token = url.searchParams.get('t') ?? url.searchParams.get('token') ?? req.headers.get('x-webhook-token') ?? '';
  if (!tokenIgual(token, TOKEN_ESPERADO)) {
    console.log('AUTH_FAIL', { recebido_len: token.length, esperado_len: TOKEN_ESPERADO.length });
    return new Response('Unauthorized', { status: 401 });
  }

  let payload: any;
  try { payload = await req.json(); }
  catch { return new Response('Bad Request', { status: 400 }); }

  // Segunda camada: a uazapi inclui o token da instância em cada evento.
  if (TOKEN_INSTANCIA && typeof payload?.token === 'string' && !tokenIgual(payload.token, TOKEN_INSTANCIA)) {
    console.log('AUTH_FAIL_INSTANCIA');
    return new Response('Unauthorized', { status: 401 });
  }

  const evento = String(payload?.EventType ?? '');

  // Atualização de status (entregue/lida/…).
  if (evento === 'messages_update') {
    const sbs = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const ev: any = payload?.event ?? {};
    const ids: string[] = (Array.isArray(ev?.MessageIDs) ? ev.MessageIDs : [])
      .map((i: unknown) => (typeof i === 'string' ? i.split(':').pop() ?? i : '')).filter(Boolean);
    const bruto = String(payload?.state ?? ev?.Type ?? '').toUpperCase();
    // Mapa uazapi → nosso enum simples.
    const mapa: Record<string, string> = {
      SENT: 'enviada',
      DELIVERED: 'entregue',
      READ: 'lida',
      PLAYED: 'lida',
      FAILED: 'falhou',
      DELETED: 'apagada',
    };
    const status = mapa[bruto];
    if (ids.length > 0 && status) {
      await sbs.from('crm_mensagens').update({ status }).in('wa_message_id', ids);
    }
    return new Response(JSON.stringify({ ok: true, status }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }

  if (evento !== 'messages') {
    return new Response(JSON.stringify({ ignored: true, reason: `evento ${evento || 'desconhecido'}` }), { status: 200 });
  }

  const dados = extrair(payload);
  if (!dados.chatId) {
    return new Response(JSON.stringify({ ignored: true, reason: 'sem chatId' }), { status: 200 });
  }

  const direcao: 'recebida' | 'enviada' = dados.fromMe ? 'enviada' : 'recebida';

  const sb = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  try { await registrarAlerta(sb, payload, dados); }
  catch (e) { console.log('ALERTAS_EXCECAO', String((e as Error)?.message ?? e)); }

  // Reação a mensagem existente — atualiza o campo reacoes da mensagem alvo,
  // não cria linha nova.
  if (dados.tipo === 'reacao') {
    if (!dados.reacaoAlvoWaId) {
      return new Response(JSON.stringify({ ignored: true, reason: 'reação sem alvo' }), { status: 200 });
    }
    const { data: alvo } = await sb
      .from('crm_mensagens')
      .select('id, reacoes')
      .eq('wa_message_id', dados.reacaoAlvoWaId)
      .maybeSingle();
    if (!alvo?.id) {
      return new Response(JSON.stringify({ ignored: true, reason: 'alvo não encontrado' }), { status: 200 });
    }
    const quem = dados.senderPhone ?? 'anon';
    const reacoes = (alvo.reacoes ?? {}) as Record<string, string[]>;
    for (const k of Object.keys(reacoes)) {
      reacoes[k] = (reacoes[k] ?? []).filter((n) => n !== quem);
      if (reacoes[k].length === 0) delete reacoes[k];
    }
    if (dados.reacaoEmoji) {
      reacoes[dados.reacaoEmoji] = [...(reacoes[dados.reacaoEmoji] ?? []), quem];
    }
    await sb.from('crm_mensagens').update({ reacoes }).eq('id', alvo.id);
    return new Response(JSON.stringify({ ok: true, reacao_em: alvo.id }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }

  // Mensagens de conteúdo (texto ou mídia). Precisa de conteúdo mínimo.
  const nadaPraSalvar = dados.tipo === 'texto' && !dados.texto;
  if (nadaPraSalvar) {
    // Sem conteúdo da conversa no log: só o formato do evento, para diagnóstico.
    console.log('IGNORADO_SEM_TEXTO', { tipo: payload?.message?.messageType, campos: Object.keys(payload?.message ?? {}) });
    return new Response(JSON.stringify({ ignored: true, reason: 'sem texto' }), { status: 200 });
  }

  // Se já existe uma linha com esse wa_message_id (foi criada pelo zapi-enviar
  // OU esta é uma reentrega do próprio webhook), NÃO cria duplicata — apenas
  // marca a original como "entregue" ao servidor e continua.
  if (dados.waMessageId) {
    const { data: existentePorWa } = await sb
      .from('crm_mensagens')
      .select('id')
      .eq('wa_message_id', dados.waMessageId)
      .maybeSingle();
    if (existentePorWa?.id) {
      return new Response(JSON.stringify({ ok: true, dedup: true, id: existentePorWa.id }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
  }

  // Acha ou cria o lead.
  const { data: existente } = await sb
    .from('crm_leads')
    .select('id, nome, is_grupo, foto_url')
    .eq('telefone', dados.chatId)
    .maybeSingle();

  let leadId = existente?.id as string | undefined;
  // Parse "🌐 Empresa | Pilar" — se bater, aproveita o nome da empresa.
  const nomeCanal = dados.chatName ?? dados.senderName ?? dados.chatId!;
  const parseado = dados.isGroup ? parseNomeGrupo(nomeCanal) : { empresa: null, pilar: null };
  const nomeFinal = parseado.empresa ?? nomeCanal;
  if (!leadId) {
    const { data: novo, error: e1 } = await sb
      .from('crm_leads')
      .insert({
        nome: nomeFinal, telefone: dados.chatId, origem: 'WhatsApp', etapa: 'novo',
        is_grupo: dados.isGroup,
        ...(dados.fotoUrl ? { foto_url: dados.fotoUrl } : {}),
        ...(parseado.pilar ? { pilar: parseado.pilar } : {}),
      })
      .select('id')
      .single();
    if (e1) return new Response(e1.message, { status: 500 });
    leadId = novo.id as string;
  } else {
    const patch: Record<string, unknown> = {};
    if (dados.chatName && existente?.nome === dados.chatId) patch.nome = nomeFinal;
    if (dados.isGroup && existente && existente.is_grupo !== true) patch.is_grupo = true;
    if (parseado.pilar) patch.pilar = parseado.pilar;
    // Só atualiza foto se não tinha ainda (evita ficar mudando a foto do grupo
    // por cada mensagem de participante diferente).
    if (dados.fotoUrl && !(existente as any)?.foto_url) patch.foto_url = dados.fotoUrl;
    if (Object.keys(patch).length > 0) {
      await sb.from('crm_leads').update(patch).eq('id', leadId);
    }
  }

  // Baixa/salva a mídia (se houver).
  const salvo = await baixarESalvar(sb, dados, leadId);

  // Descobre respondendo_id se o webhook veio com quote.
  let respondendoId: string | null = null;
  if (dados.quotedWaId) {
    const { data: quote } = await sb
      .from('crm_mensagens')
      .select('id')
      .eq('wa_message_id', dados.quotedWaId)
      .maybeSingle();
    respondendoId = (quote?.id as string) ?? null;
  }

  const { error: e2 } = await sb.from('crm_mensagens').insert({
    lead_id: leadId,
    telefone: dados.senderPhone ?? dados.chatId,
    direcao,
    conteudo: dados.texto,
    nome_remetente: dados.senderName,
    tipo: dados.tipo,
    wa_message_id: dados.waMessageId,
    respondendo_id: respondendoId,
    midia_path: salvo.path,
    midia_mime: dados.midiaMime,
    midia_nome: salvo.nome ?? dados.midiaNome,
    midia_duracao: dados.midiaDuracao,
  });
  if (e2) {
    // 23505 = unique_violation. Segunda entrega do mesmo wa_message_id chegou
    // no mesmo instante que a primeira e ambas passaram no SELECT — o UNIQUE
    // INDEX (migration 0029) barrou a segunda. Isso é sucesso, não erro.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const isDup = (e2 as any).code === '23505' || /duplicate key|unique/i.test(e2.message);
    if (isDup) {
      return new Response(JSON.stringify({ ok: true, dedup: true, race: true }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(e2.message, { status: 500 });
  }

  return new Response(JSON.stringify({ ok: true, lead_id: leadId, tipo: dados.tipo }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
});

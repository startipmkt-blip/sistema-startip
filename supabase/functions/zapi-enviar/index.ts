// =============================================================
// zapi-enviar — Edge Function que ENVIA mensagens do CRM pelo WhatsApp.
// =============================================================
// O nome "zapi-enviar" é histórico e foi mantido de propósito: o front e a
// função formulario-notificar chamam por ele. O motor agora é a uazapiGO
// (ver _shared/uazapi.ts); o contrato do body continua o mesmo.
//
// Suporta os seguintes tipos (parametro "acao" no body):
//   text, image, audio, document, sticker, contact, location, poll, event,
//   buttons, list, typing, reaction, edit, delete, forward
//
// Todas as respostas gravam uma linha em crm_mensagens (direcao=enviada) com
// o tipo correto, para que a inbox espelhe o histórico.
//
// Payload comum:
//   leadId    (uuid)  – lead do CRM em que estamos conversando
//   telefone  (str)   – opcional; se ausente, buscamos do lead
//   acao      (str)   – veja acima
// =============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { uazConfigurado, uazEnviar, uazNumero, type UazResultado } from '../_shared/uazapi.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY     = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ok = (o: unknown) =>
  new Response(JSON.stringify(o), { status: 200, headers: { ...CORS, 'content-type': 'application/json' } });
const erroUaz = (r: UazResultado) =>
  new Response(`uazapi: ${r.erro ?? 'falha'}`, { status: 502, headers: { ...CORS, 'content-type': 'text/plain' } });

// A uazapi aceita URL ou base64 cru no campo "file"; o front pode mandar data URL.
const arquivo = (v: unknown): string => String(v ?? '').replace(/^data:[^;]+;base64,/, '');

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST')    return new Response('Method Not Allowed', { status: 405, headers: CORS });

  // Autentica o chamador usando o JWT do header.
  const auth = req.headers.get('Authorization');
  if (!auth) return new Response('Unauthorized', { status: 401, headers: CORS });

  const sbUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });

  const { data: user } = await sbUser.auth.getUser();
  if (!user?.user) return new Response('Unauthorized', { status: 401, headers: CORS });

  const { data: eq } = await sbUser.rpc('is_equipe');
  if (!eq) return new Response('Forbidden', { status: 403, headers: CORS });

  if (!uazConfigurado()) {
    return new Response('uazapi não configurada (UAZAPI_URL / UAZAPI_TOKEN)', { status: 500, headers: CORS });
  }

  let body: any;
  try { body = await req.json(); }
  catch { return new Response('Bad Request', { status: 400, headers: CORS }); }

  const leadId: string | undefined = body?.leadId;
  const acao: string  = String(body?.acao ?? 'text');
  if (!leadId) return new Response('leadId é obrigatório', { status: 400, headers: CORS });

  // Descobre o telefone do chat pelo lead se não veio no body.
  let telefone: string = String(body?.telefone ?? '');
  if (!telefone) {
    const { data: lead } = await sbUser.from('crm_leads').select('telefone').eq('id', leadId).maybeSingle();
    telefone = String(lead?.telefone ?? '');
  }
  if (!telefone) return new Response('Lead sem telefone', { status: 400, headers: CORS });
  const number = uazNumero(telefone);

  // Grava a mensagem enviada no histórico e responde.
  async function registrar(
    r: UazResultado,
    tipo: string,
    conteudo: string | null,
    extra: Record<string, unknown> = {},
  ): Promise<Response> {
    await sbUser.from('crm_mensagens').insert({
      lead_id: leadId, telefone, direcao: 'enviada',
      conteudo, tipo, wa_message_id: r.id,
      ...(body?.respondendoId ? { respondendo_id: body.respondendoId } : {}),
      ...extra,
    });
    return ok({ ok: true, acao, wa_message_id: r.id });
  }

  switch (acao) {
    case 'text': {
      const texto = String(body?.texto ?? '').trim();
      if (!texto) return new Response('texto obrigatório', { status: 400, headers: CORS });
      const r = await uazEnviar('/send/text', {
        number, text: texto,
        ...(body?.respondendoWaId ? { replyid: String(body.respondendoWaId) } : {}),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', texto);
    }
    case 'image': {
      const url = body?.imagemUrl ?? body?.imagemBase64;
      if (!url) return new Response('imagemUrl ou imagemBase64 obrigatório', { status: 400, headers: CORS });
      const r = await uazEnviar('/send/media', {
        number, type: 'image', file: arquivo(url),
        ...(body?.legenda ? { text: String(body.legenda) } : {}),
        ...(body?.respondendoWaId ? { replyid: String(body.respondendoWaId) } : {}),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'imagem', body?.legenda ? String(body.legenda) : null, {
        midia_path: body?.midiaPath ?? null,
        midia_mime: body?.midiaMime ?? 'image/jpeg',
        midia_nome: body?.midiaNome ?? null,
      });
    }
    case 'audio': {
      const url = body?.audioUrl ?? body?.audioBase64;
      if (!url) return new Response('audioUrl ou audioBase64 obrigatório', { status: 400, headers: CORS });
      // "ptt" = nota de voz (bolinha de áudio), igual ao comportamento anterior.
      const r = await uazEnviar('/send/media', {
        number, type: 'ptt', file: arquivo(url),
        ...(body?.respondendoWaId ? { replyid: String(body.respondendoWaId) } : {}),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'audio', null, {
        midia_path: body?.midiaPath ?? null,
        midia_mime: body?.midiaMime ?? 'audio/ogg',
        midia_duracao: body?.duracao ?? null,
      });
    }
    case 'document': {
      const url = body?.docUrl ?? body?.docBase64;
      if (!url) return new Response('docUrl ou docBase64 obrigatório', { status: 400, headers: CORS });
      const nome = String(body?.docNome ?? 'documento.pdf');
      const r = await uazEnviar('/send/media', {
        number, type: 'document', file: arquivo(url), docName: nome,
        ...(body?.docMime ? { mimetype: String(body.docMime) } : {}),
        ...(body?.respondendoWaId ? { replyid: String(body.respondendoWaId) } : {}),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'documento', null, {
        midia_path: body?.midiaPath ?? null,
        midia_mime: body?.docMime ?? 'application/octet-stream',
        midia_nome: nome,
      });
    }
    case 'poll': {
      const pergunta = String(body?.pergunta ?? '').trim();
      const opcoes: string[] = Array.isArray(body?.opcoes) ? body.opcoes.map((o: unknown) => String(o).trim()).filter(Boolean) : [];
      const multi = Boolean(body?.multi);
      if (!pergunta || opcoes.length < 2) {
        return new Response('pergunta e ao menos 2 opções obrigatórias', { status: 400, headers: CORS });
      }
      const r = await uazEnviar('/send/menu', {
        number, type: 'poll', text: pergunta, choices: opcoes,
        selectableCount: multi ? opcoes.length : 1,
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `📊 ${pergunta}\n${opcoes.map((o, i) => `${i + 1}. ${o}`).join('\n')}`);
    }
    case 'event': {
      // A uazapi não tem "evento" nativo do WhatsApp: vai como texto formatado.
      const titulo = String(body?.titulo ?? '').trim();
      const inicio = String(body?.inicio ?? '').trim();      // ISO
      const fim = String(body?.fim ?? '').trim() || null;    // ISO ou vazio
      const local = String(body?.local ?? '').trim() || null;
      const descricao = String(body?.descricao ?? '').trim() || null;
      if (!titulo || !inicio) {
        return new Response('titulo e inicio obrigatórios', { status: 400, headers: CORS });
      }
      const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
      });
      const linhas = [
        `📅 *${titulo}*`,
        `🕒 ${fmt(inicio)}${fim ? ` até ${fmt(fim)}` : ''}`,
        ...(local ? [`📍 ${local}`] : []),
        ...(descricao ? ['', descricao] : []),
      ];
      const texto = linhas.join('\n');
      const r = await uazEnviar('/send/text', { number, text: texto });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `📅 ${titulo}\n${fmt(inicio)}${local ? ` · ${local}` : ''}`);
    }
    case 'sticker': {
      // Figurinha. Front deve mandar já em webp (512x512).
      const url = String(body?.stickerUrl ?? '').trim();
      if (!url) return new Response('stickerUrl obrigatório', { status: 400, headers: CORS });
      const r = await uazEnviar('/send/media', { number, type: 'sticker', file: url });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'sticker', null, { midia_path: body?.midiaPath ?? null, midia_mime: 'image/webp' });
    }
    case 'contact': {
      const contatoNome = String(body?.contatoNome ?? '').trim();
      const contatoTelefone = String(body?.contatoTelefone ?? '').trim();
      if (!contatoNome || !contatoTelefone) {
        return new Response('contatoNome e contatoTelefone obrigatórios', { status: 400, headers: CORS });
      }
      const r = await uazEnviar('/send/contact', {
        number, fullName: contatoNome, phoneNumber: contatoTelefone.replace(/\D/g, ''),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `👤 ${contatoNome} · ${contatoTelefone}`);
    }
    case 'location': {
      const lat = Number(body?.latitude);
      const lng = Number(body?.longitude);
      if (!isFinite(lat) || !isFinite(lng)) {
        return new Response('latitude e longitude obrigatórios', { status: 400, headers: CORS });
      }
      const nome = String(body?.nome ?? '').trim();
      const endereco = String(body?.endereco ?? '').trim();
      const r = await uazEnviar('/send/location', {
        number, latitude: lat, longitude: lng,
        name: nome || undefined, address: endereco || undefined,
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `📍 ${nome || endereco || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}`);
    }
    case 'buttons': {
      // Até 3 botões de resposta rápida. Formato da uazapi: "texto|id".
      const texto = String(body?.texto ?? '').trim();
      const botoes: { id?: string; label: string }[] = Array.isArray(body?.botoes)
        ? body.botoes.map((b: any) => ({ id: b?.id ? String(b.id) : undefined, label: String(b?.label ?? '').trim() })).filter((b: any) => b.label)
        : [];
      if (!texto || botoes.length === 0 || botoes.length > 3) {
        return new Response('texto e 1-3 botões obrigatórios', { status: 400, headers: CORS });
      }
      const r = await uazEnviar('/send/menu', {
        number, type: 'button', text: texto,
        choices: botoes.map((b, i) => `${b.label}|${b.id ?? String(i + 1)}`),
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `${texto}\n\n${botoes.map((b) => `▸ ${b.label}`).join('\n')}`);
    }
    case 'list': {
      // Lista interativa. Formato da uazapi: "[Seção]" e depois "título|id|descrição".
      const texto = String(body?.texto ?? '').trim();
      const tituloLista = String(body?.tituloLista ?? '').trim() || 'Selecione';
      const rotuloBotao = String(body?.rotuloBotao ?? '').trim() || 'Ver opções';
      const opcoes: { title: string; description?: string; id?: string }[] = Array.isArray(body?.opcoes)
        ? body.opcoes.map((o: any) => ({
            title: String(o?.title ?? '').trim(),
            description: o?.description ? String(o.description) : undefined,
            id: o?.id ? String(o.id) : undefined,
          })).filter((o: any) => o.title)
        : [];
      if (!texto || opcoes.length === 0) {
        return new Response('texto e pelo menos 1 opção obrigatórios', { status: 400, headers: CORS });
      }
      const r = await uazEnviar('/send/menu', {
        number, type: 'list', text: texto, listButton: rotuloBotao,
        choices: [
          `[${tituloLista}]`,
          ...opcoes.map((o, i) => `${o.title}|${o.id ?? String(i + 1)}${o.description ? `|${o.description}` : ''}`),
        ],
      });
      if (!r.ok) return erroUaz(r);
      return registrar(r, 'texto', `📋 ${texto}\n${opcoes.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}`);
    }
    case 'typing': {
      // Indicador "digitando..." — não grava mensagem; best effort.
      const r = await uazEnviar('/message/presence', { number, presence: 'composing', delay: 3000 });
      return ok({ ok: r.ok });
    }
    case 'reaction': {
      const wa = String(body?.waMessageId ?? '');
      if (!wa) return new Response('waMessageId obrigatório', { status: 400, headers: CORS });
      const emoji = String(body?.emoji ?? '');
      // Atualiza a linha original em crm_mensagens (adiciona reação minha):
      const meuNumero = 'agencia';
      const { data: msg } = await sbUser
        .from('crm_mensagens')
        .select('id, reacoes')
        .eq('wa_message_id', wa)
        .maybeSingle();
      if (msg?.id) {
        const reacoesAtuais = (msg.reacoes ?? {}) as Record<string, string[]>;
        // Remove minha reação antiga (só posso ter uma).
        for (const k of Object.keys(reacoesAtuais)) {
          reacoesAtuais[k] = (reacoesAtuais[k] ?? []).filter((n) => n !== meuNumero);
          if (reacoesAtuais[k].length === 0) delete reacoesAtuais[k];
        }
        if (emoji) reacoesAtuais[emoji] = [...(reacoesAtuais[emoji] ?? []), meuNumero];
        await sbUser.from('crm_mensagens').update({ reacoes: reacoesAtuais }).eq('id', msg.id);
      }
      // Emoji vazio remove a reação (mesma convenção da uazapi).
      const r = await uazEnviar('/message/react', { number, text: emoji, id: wa });
      if (!r.ok) return erroUaz(r);
      return ok({ ok: true, acao: 'reaction' });
    }
    case 'delete': {
      // Apaga no WhatsApp (para todos) e marca localmente como apagada.
      const wa = String(body?.waMessageId ?? '');
      const paraTodos: boolean = Boolean(body?.paraTodos);
      if (!wa) return new Response('waMessageId obrigatório', { status: 400, headers: CORS });
      if (paraTodos) {
        const r = await uazEnviar('/message/delete', { id: wa });
        if (!r.ok) return erroUaz(r);
      }
      await sbUser
        .from('crm_mensagens')
        .update({ apagada_em: new Date().toISOString(), apagada_para_todos: paraTodos })
        .eq('wa_message_id', wa);
      return ok({ ok: true, acao: 'delete', paraTodos });
    }
    case 'edit': {
      const wa = String(body?.waMessageId ?? '');
      const novoTexto = String(body?.texto ?? '').trim();
      if (!wa || !novoTexto) {
        return new Response('waMessageId e texto obrigatórios', { status: 400, headers: CORS });
      }
      const r = await uazEnviar('/message/edit', { id: wa, text: novoTexto });
      if (!r.ok) return erroUaz(r);
      await sbUser
        .from('crm_mensagens')
        .update({ conteudo: novoTexto, editada_em: new Date().toISOString() })
        .eq('wa_message_id', wa);
      return ok({ ok: true, acao: 'edit' });
    }
    case 'forward': {
      // A uazapi não tem "encaminhar" por id: reenviamos o conteúdo guardado no CRM.
      const wa = String(body?.waMessageId ?? '');
      const alvos: string[] = Array.isArray(body?.paraTelefone) ? body.paraTelefone : [String(body?.paraTelefone ?? '')];
      if (!wa || alvos.filter(Boolean).length === 0) {
        return new Response('waMessageId e paraTelefone obrigatórios', { status: 400, headers: CORS });
      }
      const { data: orig } = await sbUser
        .from('crm_mensagens')
        .select('conteudo, tipo, midia_path, midia_mime, midia_nome')
        .eq('wa_message_id', wa)
        .maybeSingle();
      if (!orig) return new Response('mensagem original não encontrada', { status: 404, headers: CORS });

      let urlMidia: string | null = null;
      if (orig.midia_path) {
        const { data: s } = await sbUser.storage.from('crm-media').createSignedUrl(orig.midia_path, 600);
        urlMidia = s?.signedUrl ?? null;
      }
      const tipoUaz: Record<string, string> = { imagem: 'image', video: 'video', audio: 'ptt', documento: 'document', sticker: 'sticker' };
      for (const dest of alvos.filter(Boolean)) {
        const r = urlMidia && tipoUaz[orig.tipo]
          ? await uazEnviar('/send/media', {
              number: uazNumero(dest), type: tipoUaz[orig.tipo], file: urlMidia,
              ...(orig.conteudo ? { text: orig.conteudo } : {}),
              ...(orig.tipo === 'documento' ? { docName: orig.midia_nome ?? 'documento' } : {}),
              forward: true,
            })
          : await uazEnviar('/send/text', { number: uazNumero(dest), text: orig.conteudo ?? '', forward: true });
        if (!r.ok) return erroUaz(r);
      }
      return ok({ ok: true, acao: 'forward', encaminhado: alvos.length });
    }
    default:
      return new Response(`ação desconhecida: ${acao}`, { status: 400, headers: CORS });
  }
});

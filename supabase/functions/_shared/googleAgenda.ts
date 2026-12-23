// =============================================================
// _shared/googleAgenda.ts — sincronização da Agenda com o Google Agenda.
// =============================================================
// Secrets: GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET (cliente OAuth
// "Aplicativo da Web" com a API Google Calendar ativada).
//   importar(): compromissos do Google da Startip → fecham horários na nossa agenda
//   exportar(): horários marcados aqui → Google da Startip, com convite ao cliente
// =============================================================
// deno-lint-ignore-file no-explicit-any

const env = (k: string) => ((globalThis as any).Deno?.env.get(k) ?? '').trim();
export const CLIENT_ID = env('GOOGLE_AGENDA_CLIENT_ID');
const CLIENT_SECRET = env('GOOGLE_AGENDA_CLIENT_SECRET');
export const googleConfigurado = () => Boolean(CLIENT_ID && CLIENT_SECRET);

const API = 'https://www.googleapis.com/calendar/v3';
const FUSO = 'America/Sao_Paulo';
export const ESCOPOS = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
].join(' ');

const TITULO: Record<string, string> = { reuniao: 'Reunião de resultados', gravacao: 'Gravação' };
const ITEM: Record<string, string> = {
  relatorio: 'Relatório com resultados', gestao: 'Gestão comercial', conteudo: 'Conteúdo', criativo: 'Criativo',
};

export async function pedirToken(corpo: Record<string, string>): Promise<any> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...corpo }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error(j?.error === 'invalid_grant'
      ? 'O acesso ao Google expirou ou foi removido. Conecte de novo.'
      : `Google recusou o acesso (${j?.error ?? r.status}).`);
  }
  return j;
}

export async function google(token: string, caminho: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; corpo: any }> {
  const r = await fetch(`${API}${caminho}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

export async function conexao(sb: any): Promise<any | null> {
  if (!googleConfigurado()) return null;
  const { data } = await sb.from('visitas_google').select('*').eq('id', true).maybeSingle();
  return data?.refresh_token ? data : null;
}

export async function tokenDe(c: any): Promise<string> {
  return (await pedirToken({ grant_type: 'refresh_token', refresh_token: c.refresh_token })).access_token;
}

const anotarErro = (sb: any, e: unknown) =>
  sb.from('visitas_google').update({ erro: String((e as Error)?.message ?? e).slice(0, 300), updated_at: new Date().toISOString() }).eq('id', true);

/** Evento do Google → linha que fecha horário. null = não ocupa a agenda. */
export function lerEvento(calendario: string, e: any): Record<string, unknown> | null {
  if (!e?.id || e.status === 'cancelled' || e.transparency === 'transparent') return null;
  if (e.eventType === 'birthday' || e.eventType === 'workingLocation') return null;
  if (e.extendedProperties?.private?.startipAgenda) return null; // já é nosso
  if ((e.attendees ?? []).some((a: any) => a.self && a.responseStatus === 'declined')) return null;
  const diaInteiro = Boolean(e.start?.date);
  const inicio = diaInteiro ? `${e.start.date}T00:00:00` : e.start?.dateTime?.slice(0, 19);
  const fim = diaInteiro ? `${e.end.date}T00:00:00` : e.end?.dateTime?.slice(0, 19);
  if (!inicio || !fim) return null;
  return { calendario, evento_id: e.id, titulo: e.summary ?? 'Compromisso', inicio, fim, dia_inteiro: diaInteiro };
}

/** Traz os compromissos se a última leitura tem mais de `maxIdadeSeg`. Nunca lança. */
export async function importar(sb: any, maxIdadeSeg = 0): Promise<void> {
  try {
    const c = await conexao(sb);
    if (!c) return;
    if (maxIdadeSeg && c.sincronizado_em && Date.now() - Date.parse(c.sincronizado_em) < maxIdadeSeg * 1000) return;
    const token = await tokenDe(c);
    const de = new Date(Date.now() - 35 * 864e5).toISOString();
    const ate = new Date(Date.now() + 100 * 864e5).toISOString();
    const eventos: Record<string, unknown>[] = [];
    for (const cal of c.calendarios_leitura as string[]) {
      let pagina = '';
      do {
        const p = new URLSearchParams({ singleEvents: 'true', timeMin: de, timeMax: ate, timeZone: FUSO, maxResults: '2500', ...(pagina ? { pageToken: pagina } : {}) });
        const r = await google(token, `/calendars/${encodeURIComponent(cal)}/events?${p}`);
        // Sai sem trocar a cópia: apagar por falha de leitura reabriria horário ocupado.
        if (r.status !== 200) throw new Error(`Google respondeu ${r.status} ao ler a agenda ${cal}.`);
        for (const e of r.corpo?.items ?? []) { const l = lerEvento(cal, e); if (l) eventos.push(l); }
        pagina = r.corpo?.nextPageToken ?? '';
      } while (pagina);
    }
    const { error } = await sb.rpc('visitas_google_importar', { p_eventos: eventos });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error('google: importar', String(e));
    await anotarErro(sb, e);
  }
}

/** Marcação → evento do Google. O id vem do nosso id, então repetir o envio não duplica. */
export function montarEvento(m: any, horas = 3): Record<string, unknown> {
  const fim = new Date(Date.parse(`${m.data}T${m.hora.slice(0, 5)}:00Z`) + m.duracao_min * 60000).toISOString().slice(0, 19);
  const online = m.modalidade === 'online';
  return {
    summary: `${TITULO[m.tipo]} | ${m.clientes.nome.trim()} e Startip`,
    description: [
      (m.itens ?? []).map((i: string) => ITEM[i] ?? i).join(' + '),
      m.modalidade ? `Formato: ${online ? 'online' : 'presencial'}` : '',
      '',
      `Se não conseguir comparecer, avise com no mínimo ${horas} horas de antecedência. Sem o aviso, a remarcação segue os horários disponíveis na agenda da Startip.`,
    ].filter((l, i) => l || i === 2).join('\n'),
    location: m.local ?? '',
    start: { dateTime: `${m.data}T${m.hora.slice(0, 5)}:00`, timeZone: FUSO },
    end: { dateTime: fim, timeZone: FUSO },
    status: 'confirmed',
    attendees: m.email ? [{ email: m.email }] : [],
    extendedProperties: { private: { startipAgenda: m.id } },
  };
}
export const idEvento = (id: string) => `st${id.replace(/-/g, '')}`;

/** Leva para o Google o que mudou aqui. Nunca lança. */
export async function exportar(sb: any): Promise<{ enviados: number; falhas: number }> {
  const saida = { enviados: 0, falhas: 0 };
  try {
    const c = await conexao(sb);
    if (!c?.calendario_destino) return saida;
    const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
    const { data: lista, error } = await sb.from('visitas_marcacoes').select('*, clientes(nome)')
      .neq('google_sync', 'ok').gte('data', hoje).order('updated_at').limit(50);
    if (error) throw new Error(error.message);
    if (!lista?.length) return saida;
    const { data: cfg } = await sb.from('visitas_config').select('antecedencia_horas').eq('id', true).maybeSingle();
    const token = await tokenDe(c);
    const base = `/calendars/${encodeURIComponent(c.calendario_destino)}/events`;
    for (const m of lista) {
      const id = idEvento(m.id);
      let r: { status: number; corpo: any };
      let ok: boolean;
      if (m.status === 'cancelada') {
        r = await google(token, `${base}/${id}?sendUpdates=all`, { method: 'DELETE' });
        ok = r.status < 300 || r.status === 404 || r.status === 410;
      } else {
        const evento = montarEvento(m, cfg?.antecedencia_horas ?? 3);
        r = await google(token, `${base}/${id}?sendUpdates=all`, { method: 'PATCH', body: evento });
        if (r.status === 404) r = await google(token, `${base}?sendUpdates=all`, { method: 'POST', body: { ...evento, id } });
        ok = r.status < 300;
      }
      // updated_at confere se o horário mudou de novo enquanto enviávamos.
      await sb.from('visitas_marcacoes')
        .update({ google_sync: ok ? 'ok' : 'erro', google_erro: ok ? null : `Google respondeu ${r.status}: ${r.corpo?.error?.message ?? ''}`.slice(0, 300) })
        .eq('id', m.id).eq('updated_at', m.updated_at);
      if (ok) saida.enviados++; else saida.falhas++;
    }
  } catch (e) {
    console.error('google: exportar', String(e));
    await anotarErro(sb, e);
  }
  return saida;
}

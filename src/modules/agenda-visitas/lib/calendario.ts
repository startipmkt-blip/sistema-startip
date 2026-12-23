// Calendário da Agenda. Espelha as regras da migration 0106: o mês começa na
// 1ª segunda-feira e tem sempre 4 semanas (1 reunião · 2 e 3 gravação · 4 interna).
// Datas são texto 'YYYY-MM-DD' em horário de Brasília; a conta é feita em UTC para
// o fuso do aparelho não deslocar o dia.
import type { Bloqueio, ConfigHorarios, Item, Ocupado, Tipo } from '../types';

export const ITENS: { id: Item; label: string; tipo: Tipo }[] = [
  { id: 'relatorio', label: 'Relatório com resultados', tipo: 'reuniao' },
  { id: 'gestao', label: 'Gestão comercial', tipo: 'reuniao' },
  { id: 'conteudo', label: 'Gravação de conteúdo', tipo: 'gravacao' },
  { id: 'criativo', label: 'Gravação de criativo', tipo: 'gravacao' },
];
export const labelItem = (i: Item) => ITENS.find((x) => x.id === i)!.label;
export const TIPO_LABEL: Record<Tipo, string> = { reuniao: 'Reunião de resultados', gravacao: 'Gravação' };

export const SEMANAS: { n: number; tipo: Tipo | null; titulo: string; resumo: string }[] = [
  { n: 1, tipo: 'reuniao', titulo: 'Reuniões', resumo: 'Relatório com resultados e gestão comercial' },
  { n: 2, tipo: 'gravacao', titulo: 'Gravações', resumo: 'Conteúdo e criativo' },
  { n: 3, tipo: 'gravacao', titulo: 'Gravações', resumo: 'Conteúdo e criativo' },
  { n: 4, tipo: null, titulo: 'Roteiros', resumo: 'Semana interna: montar roteiros de tráfego' },
];

const DIA = 864e5;
const utc = (data: string) => Date.parse(`${data}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString();
export const somarDias = (data: string, n: number) => iso(utc(data) + n * DIA).slice(0, 10);

export const hhmm = (h: string) => h.slice(0, 5);
export const instante = (data: string, hora: string) => `${data}T${hhmm(hora)}`;
export const somarMin = (inst: string, min: number) => iso(Date.parse(`${inst.slice(0, 16)}:00Z`) + min * 60000).slice(0, 16);
export const horaFim = (hora: string, min: number) => somarMin(`2000-01-01T${hhmm(hora)}`, min).slice(11);

export function agoraBrasilia(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date()).replace(' ', 'T');
}

/** Mês ('YYYY-MM-01') a que a data pertence: o da segunda-feira da semana dela. */
export function mesDe(data: string): string {
  const dow = (new Date(utc(data)).getUTCDay() + 6) % 7;
  return `${somarDias(data, -dow).slice(0, 7)}-01`;
}
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  return iso(Date.UTC(a, m - 1 + n, 1)).slice(0, 10);
}
/** Segunda a sexta da semana n (1 a 4) do mês. */
export function diasDaSemana(mes: string, n: number): string[] {
  const dow = (new Date(utc(mes)).getUTCDay() + 6) % 7;
  const segunda = somarDias(mes, ((7 - dow) % 7) + (n - 1) * 7);
  return [0, 1, 2, 3, 4].map((d) => somarDias(segunda, d));
}
export function semanaDe(data: string): number {
  const dow = (new Date(utc(data)).getUTCDay() + 6) % 7;
  return Math.floor((Number(somarDias(data, -dow).slice(8)) - 1) / 7) + 1;
}

export const gradeDe = (tipo: Tipo, c: ConfigHorarios) =>
  tipo === 'reuniao'
    ? { horas: c.horarios_reuniao.map(hhmm).sort(), duracao: c.duracao_reuniao }
    : { horas: c.horarios_gravacao.map(hhmm).sort(), duracao: c.duracao_gravacao };

export const cruza = (inicio: string, min: number, o: Ocupado) => inicio < o.fim.slice(0, 16) && somarMin(inicio, min) > o.inicio.slice(0, 16);
export const bloqueado = (data: string, hora: string, bs: Bloqueio[]) =>
  bs.some((b) => b.data === data && (b.hora === null || hhmm(b.hora) === hhmm(hora)));

export function itensDoCliente(c: { itens: Item[] | null; servicos: string[] }): Item[] {
  if (c.itens) return c.itens;
  return [
    'relatorio', 'gestao',
    ...(c.servicos.includes('social_midia') ? ['conteudo' as const] : []),
    ...(c.servicos.includes('trafego_pago') ? ['criativo' as const] : []),
  ];
}

// ---------- Textos ----------
const fmt = (data: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { ...o, timeZone: 'UTC' }).format(utc(data));
export const diaCurto = (data: string) => fmt(data, { weekday: 'short' }).replace('.', '');
export const diaSemana = (data: string) => fmt(data, { weekday: 'long' });
export const diaNumero = (data: string) => String(Number(data.slice(8)));
export const mesCurto = (data: string) => fmt(data, { month: 'short' }).replace('.', '');
export const nomeMes = (mes: string) => { const s = fmt(mes, { month: 'long' }); return s[0].toUpperCase() + s.slice(1); };
export const dataLonga = (data: string) => fmt(data, { weekday: 'long', day: 'numeric', month: 'long' });
export const duracaoTexto = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
export const juntar = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

/** Link que abre o Google Agenda já preenchido (para quem não informou e-mail). */
export function linkGoogle(m: { tipo: Tipo; itens: Item[]; data: string; hora: string; duracao_min: number; local: string | null }): string {
  const z = (s: string) => `${s.replace(/[-:]/g, '')}00`;
  const ini = instante(m.data, m.hora);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: `${TIPO_LABEL[m.tipo]} | Startip`, dates: `${z(ini)}/${z(somarMin(ini, m.duracao_min))}`,
    ctz: 'America/Sao_Paulo', details: m.itens.map(labelItem).join(' + '), location: m.local ?? '',
  })}`;
}
export function linkWhatsapp(numero: string, texto: string): string {
  const d = numero.replace(/\D/g, '');
  return `https://wa.me/${d.length <= 11 ? `55${d}` : d}?text=${encodeURIComponent(texto)}`;
}

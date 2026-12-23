// Modo Demonstração: agenda em memória, com clientes fictícios. A página do
// cliente (/marcar/demo) e o painel usam a mesma memória.
import type { AgendaPublica, Bloqueio, ClienteAgenda, Config, EventoGoogle, Feito, Item, Marcacao, Tipo } from '../types';
import { agoraBrasilia, bloqueado, cruza, diasDaSemana, gradeDe, hhmm, instante, itensDoCliente, mesDe, semanaDe, somarMeses, somarMin } from '../lib/calendario';

const cli = (n: number, nome: string, servicos: string[], x: Partial<ClienteAgenda> = {}): ClienteAgenda => ({
  id: `v${n}`, nome, logo_url: null, servicos, tem_grupo: true, slug: n === 1 ? 'demo' : `demo-${n}`, participa: true, itens: null, gravacoes_mes: 1, email: null, ...x,
});
const ambos = ['social_midia', 'trafego_pago'];

export const demo = {
  config: {
    horarios_reuniao: ['08:30', '10:20', '13:30', '15:20'], duracao_reuniao: 100,
    horarios_gravacao: ['09:00', '14:00'], duracao_gravacao: 180, antecedencia_horas: 3,
    whatsapp_contato: '51900000000', grupo_chat_id: null, grupo_nome: null, avisar_cliente: false,
  } as Config,
  clientes: [
    cli(1, 'Padaria do Bairro', ambos), cli(2, 'Studio Pilates Vida', ['social_midia']), cli(3, 'Moda Fitness BR', ambos, { gravacoes_mes: 2 }),
    cli(4, 'Clínica Sorriso', ['trafego_pago']), cli(5, 'Oficina do Tato', ['google_meu_negocio']), cli(6, 'Café Aurora', ambos),
    cli(7, 'Pet Amigo', ambos), cli(8, 'Ótica Visão', ['trafego_pago']), cli(9, 'Escola Girassol', ['social_midia']), cli(10, 'Barbearia Central', ambos),
  ],
  marcacoes: [] as Marcacao[],
  bloqueios: [{ id: 'natal', data: '2026-12-25', hora: null, motivo: 'Natal' }, { id: 'ano-novo', data: '2027-01-01', hora: null, motivo: 'Ano Novo' }] as Bloqueio[],
  feitos: [] as Feito[],
  google: [] as EventoGoogle[],
};

let seq = 0;
const novoId = () => `demo-${++seq}`;
const inst = (m: { data: string; hora: string }) => instante(m.data, m.hora);
const ativas = () => demo.marcacoes.filter((m) => m.status === 'marcada' || m.status === 'realizada');
const ocupados = () => [
  ...ativas().map((m) => ({ inicio: inst(m), fim: somarMin(inst(m), m.duracao_min) })),
  ...demo.google.map((g) => ({ inicio: g.inicio.slice(0, 16), fim: g.fim.slice(0, 16) })),
];

function nova(cliente_id: string, tipo: Tipo, itens: Item[], data: string, hora: string, x: Partial<Marcacao> = {}): Marcacao {
  return {
    id: novoId(), cliente_id, tipo, itens, mes: mesDe(data), data, hora,
    duracao_min: tipo === 'reuniao' ? demo.config.duracao_reuniao : demo.config.duracao_gravacao,
    status: 'marcada', modalidade: null, local: null, contato: null, email: null, observacao: null, origem: 'cliente', google_sync: 'ok', google_erro: null, ...x,
  };
}

(function semear() {
  const atual = mesDe(agoraBrasilia().slice(0, 10));
  for (const mes of [atual, somarMeses(atual, 1)]) {
    const [s1, s2, s3] = [1, 2, 3].map((n) => diasDaSemana(mes, n));
    const passou = (d: string) => (d < agoraBrasilia().slice(0, 10) ? 'realizada' as const : 'marcada' as const);
    const r = (c: string, d: string, h: string, x: Partial<Marcacao> = {}) => demo.marcacoes.push(nova(c, 'reuniao', ['relatorio', 'gestao'], d, h, { status: passou(d), ...x }));
    const g = (c: string, d: string, h: string, i: Item[]) => demo.marcacoes.push(nova(c, 'gravacao', i, d, h, { status: passou(d), contato: 'Marina' }));
    r('v3', s1[0], '08:30', { modalidade: 'online', contato: 'Renata' }); r('v6', s1[0], '13:30', { modalidade: 'presencial', contato: 'Caio' });
    r('v7', s1[1], '10:20', { contato: 'Lívia' }); r('v10', s1[3], '15:20', { contato: 'Jonas' });
    g('v3', s2[0], '14:00', ['conteudo', 'criativo']); g('v2', s2[2], '09:00', ['conteudo']); g('v7', s3[1], '09:00', ['conteudo', 'criativo']);
    demo.bloqueios.push({ id: novoId(), data: s1[4], hora: null, motivo: 'Folga da equipe' });
    demo.google.push({ calendario: 'startip', evento_id: novoId(), titulo: 'Dentista', inicio: `${s1[2]}T10:00:00`, fim: `${s1[2]}T11:30:00`, dia_inteiro: false });
  }
  demo.feitos = demo.marcacoes.filter((m) => m.status === 'realizada').flatMap((m) => m.itens.map((item) => ({ cliente_id: m.cliente_id, mes: m.mes, item })));
})();

export function demoPublica(slug: string): AgendaPublica | null {
  const c = demo.clientes.find((x) => x.slug === slug && x.participa);
  if (!c) return null;
  return structuredClone({
    agora: agoraBrasilia(), cliente: { nome: c.nome, logo_url: c.logo_url }, itens: itensDoCliente(c), gravacoes_mes: c.gravacoes_mes, email: c.email, google_ativo: true,
    config: demo.config, ocupados: ocupados(), bloqueios: demo.bloqueios,
    minhas: demo.marcacoes.filter((m) => m.cliente_id === c.id && m.status !== 'cancelada').sort((a, b) => (inst(a) < inst(b) ? -1 : 1)),
  });
}

export function demoMarcar(slug: string, p: { data: string; hora: string; itens: Item[]; contato: string; email: string; trocar: string | null }): void {
  const c = demo.clientes.find((x) => x.slug === slug)!;
  const tipo: Tipo = semanaDe(p.data) === 1 ? 'reuniao' : 'gravacao';
  const { duracao } = gradeDe(tipo, demo.config);
  const antiga = demo.marcacoes.find((m) => m.id === p.trocar);
  const outros = ocupados().filter((o) => !antiga || o.inicio !== inst(antiga));
  if (bloqueado(p.data, p.hora, demo.bloqueios) || outros.some((o) => cruza(instante(p.data, p.hora), duracao, o))) throw new Error('Esse horário acabou de ser ocupado. Escolha outro.');
  if (p.email) c.email = p.email;
  const dados = { data: p.data, hora: hhmm(p.hora), mes: mesDe(p.data), itens: p.itens, contato: p.contato || null, email: p.email || null };
  if (antiga) Object.assign(antiga, dados);
  else demo.marcacoes.push(nova(c.id, tipo, p.itens, p.data, p.hora, dados));
}

export const demoCancelar = (id: string) => { const m = demo.marcacoes.find((x) => x.id === id); if (m) m.status = 'cancelada'; };

export function demoSalvarMarcacao(id: string | undefined, d: Partial<Marcacao>): void {
  const alvo = id ? demo.marcacoes.find((m) => m.id === id) : undefined;
  const nv = alvo ? { ...alvo, ...d } : nova(d.cliente_id!, d.tipo!, d.itens!, d.data!, d.hora!, d);
  const conflita = ['marcada', 'realizada'].includes(nv.status) && ativas().some((m) => m.id !== nv.id && cruza(inst(nv), nv.duracao_min, { inicio: inst(m), fim: somarMin(inst(m), m.duracao_min) }));
  if (conflita) throw new Error('visitas_sem_conflito');
  nv.mes = mesDe(nv.data);
  if (nv.status === 'realizada') for (const item of nv.itens) demoFeito(nv.cliente_id, nv.mes, item, true);
  if (alvo) Object.assign(alvo, nv); else demo.marcacoes.push({ ...nv, id: novoId() });
}
export function demoFeito(cliente_id: string, mes: string, item: Item, feito: boolean): void {
  demo.feitos = demo.feitos.filter((f) => !(f.cliente_id === cliente_id && f.mes === mes && f.item === item));
  if (feito) demo.feitos.push({ cliente_id, mes, item });
}
export const demoBloquear = (data: string, hora: string | null, motivo: string | null) => demo.bloqueios.push({ id: novoId(), data, hora, motivo });

import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { toast } from '@/shared/ui/Toast';
import { mensagemErro, useDesbloquear, useBloquear, type DadosMes } from '../api/agendaApi';
import { agoraBrasilia, bloqueado, cruza, diaCurto, diaNumero, diasDaSemana, gradeDe, hhmm, horaFim, instante, mesCurto, SEMANAS, somarMin } from '../lib/calendario';
import type { ClienteAgenda, Config, Marcacao, Tipo } from '../types';
import { DetalheMarcacao } from './DetalheMarcacao';
import { NovaMarcacao, type Inicial } from './NovaMarcacao';

interface Props { mes: string; semana: number; onSemana: (n: number) => void; dados: DadosMes; clientes: ClienteAgenda[]; config: Config }

const STATUS: Record<string, string> = { realizada: 'Realizada', faltou: 'Não compareceu' };

export function QuadroSemana({ mes, semana, onSemana, dados, clientes, config }: Props) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [nova, setNova] = useState<Inicial | null>(null);
  const bloquear = useBloquear();
  const desbloquear = useDesbloquear();
  const agora = agoraBrasilia();
  const hoje = agora.slice(0, 10);
  const dias = diasDaSemana(mes, semana);
  const tipo = SEMANAS.find((s) => s.n === semana)?.tipo ?? null;
  const grade = tipo ? gradeDe(tipo, config) : { horas: [], duracao: 0 };
  const nome = (id: string) => clientes.find((c) => c.id === id)?.nome ?? 'Cliente';
  const marcacao = dados.marcacoes.find((m) => m.id === aberta);
  // A 5ª semana só aparece quando há algo marcado nela.
  const extra = dados.marcacoes.some((m) => m.data >= diasDaSemana(mes, 5)[0]);
  const semanas = extra ? [...SEMANAS, { n: 5, tipo: null, titulo: 'Extra', resumo: 'Semana fora do ciclo do mês' }] : SEMANAS;
  const avisar = { onError: (e: unknown) => toast(mensagemErro(e), 'erro') };

  function vagas(n: number, t: Tipo | null) {
    const total = dados.marcacoes.filter((m) => m.status !== 'faltou' && diasDaSemana(mes, n).includes(m.data)).length;
    const marcados = `${total} ${total === 1 ? 'marcado' : 'marcados'}`;
    if (!t) return total ? marcados : 'Sem horários de cliente';
    const g = gradeDe(t, config);
    const livres = diasDaSemana(mes, n).flatMap((d) => g.horas.map((h) => ({ d, h }))).filter(({ d, h }) => estado(d, h, g.duracao) === 'livre').length;
    return `${marcados}, ${livres} ${livres === 1 ? 'livre' : 'livres'}`;
  }
  function estado(d: string, h: string, dur: number): 'livre' | 'passou' | 'bloqueado' | 'google' | 'marcado' {
    const i = instante(d, h);
    if (dados.marcacoes.some((m) => m.status !== 'faltou' && cruza(i, dur, { inicio: instante(m.data, m.hora), fim: somarMin(instante(m.data, m.hora), m.duracao_min) }))) return 'marcado';
    if (bloqueado(d, h, dados.bloqueios)) return 'bloqueado';
    if (dados.google.some((g) => cruza(i, dur, g))) return 'google';
    return i <= agora ? 'passou' : 'livre';
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
        {semanas.map((s) => {
          const d = diasDaSemana(mes, s.n);
          return (
            <button
              key={s.n} onClick={() => onSemana(s.n)} aria-pressed={s.n === semana}
              className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${s.n === semana ? 'border-brand-400 bg-brand-500/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/10'}`}
            >
              <span className="block text-sm font-semibold text-white">Semana {s.n}: {s.titulo}</span>
              <span className="block text-[13px] text-slate-400">{diaNumero(d[0])} {mesCurto(d[0])} a {diaNumero(d[4])} {mesCurto(d[4])}</span>
              <span className="mt-1 block text-[13px] text-slate-300">{vagas(s.n, s.tipo)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-300">{semanas.find((s) => s.n === semana)?.resumo}</p>
        <Button onClick={() => setNova({ data: dias.find((d) => d >= hoje) ?? dias[0], hora: '', tipo: tipo ?? 'reuniao', livre: true })}>
          <GlassIcon name="plus" className="h-4 w-4" /> Horário personalizado
        </Button>
      </div>

      <div className="grid gap-3 md:grid-cols-5">
        {dias.map((d) => {
          const doDia = dados.marcacoes.filter((m) => m.data === d);
          const google = dados.google.filter((g) => g.inicio < `${d}T23:59` && g.fim > `${d}T00:00:00`);
          const diaBloq = dados.bloqueios.find((b) => b.data === d && b.hora === null);
          const blocos = [
            ...doDia.map((m) => ({ hora: hhmm(m.hora), el: <Post key={m.id} m={m} nome={nome(m.cliente_id)} onClick={() => setAberta(m.id)} /> })),
            ...google.map((g) => {
              const hora = g.dia_inteiro || g.inicio.slice(0, 10) < d ? '' : g.inicio.slice(11, 16);
              return {
                hora,
                el: <div key={`${g.calendario}${g.evento_id}`} className="ag-nota ag-ocupado"><b>{hora || 'Dia todo'}</b><span>{g.titulo}</span><span>Google Agenda</span></div>,
              };
            }),
            ...grade.horas.flatMap((h) => {
              const e = estado(d, h, grade.duracao);
              if (e === 'marcado' || e === 'google') return [];
              if (e === 'livre') {
                return [{ hora: h, el: (
                  <button key={h} className="ag-nota" onClick={() => setNova({ data: d, hora: h, tipo: tipo!, livre: false })} aria-label={`Horário livre, dia ${diaNumero(d)} às ${h}`}>
                    <b>{h}</b><span>Disponível</span>
                  </button>
                ) }];
              }
              const b = dados.bloqueios.find((x) => x.data === d && x.hora !== null && hhmm(x.hora) === h);
              if (e === 'bloqueado') {
                return [{ hora: h, el: (
                  <div key={h} className="ag-nota ag-ocupado ag-riscado">
                    <b>{h}</b><span>{(b ?? diaBloq)?.motivo || 'Bloqueado'}</span>
                    {b?.id && <button className="self-start pt-1 text-[13px] font-bold underline" onClick={() => desbloquear.mutate(b.id!, avisar)}>Liberar</button>}
                  </div>
                ) }];
              }
              return [{ hora: h, el: <div key={h} className="ag-nota ag-encerrado"><b>{h}</b><span>Não usado</span></div> }];
            }),
          ].sort((a, b) => (a.hora < b.hora ? -1 : 1));

          return (
            <section key={d} className={`rounded-xl border p-3 ${d === hoje ? 'border-brand-400' : 'border-white/10'} bg-white/[0.03]`}>
              <header className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm text-slate-300"><strong className="mr-1.5 text-xl text-white">{diaNumero(d)}</strong>{d === hoje ? 'hoje' : diaCurto(d)}</h2>
                {tipo && d >= hoje && (diaBloq
                  ? <button className="min-h-[36px] text-[13px] font-semibold text-slate-300 underline" onClick={() => desbloquear.mutate(diaBloq.id!, avisar)}>Liberar dia</button>
                  : <button className="min-h-[36px] text-[13px] text-slate-400 hover:underline" onClick={() => bloquear.mutate({ data: d, hora: null }, avisar)}>Bloquear dia</button>)}
              </header>
              {blocos.length
                ? <div className="grid grid-cols-2 gap-3 md:grid-cols-1">{blocos.map((b) => b.el)}</div>
                : <p className="py-3 text-sm text-slate-400">Nada marcado</p>}
            </section>
          );
        })}
      </div>

      {marcacao && (
        <DetalheMarcacao
          m={marcacao} cliente={clientes.find((c) => c.id === marcacao.cliente_id)} onFechar={() => setAberta(null)}
        />
      )}
      {nova && <NovaMarcacao inicial={nova} clientes={clientes} dados={dados} config={config} onFechar={() => setNova(null)} />}
    </div>
  );
}

function Post({ m, nome, onClick }: { m: Marcacao; nome: string; onClick: () => void }) {
  const linha = STATUS[m.status] ?? (m.modalidade === 'online' ? 'Online' : m.modalidade === 'presencial' ? 'Presencial' : m.tipo === 'reuniao' ? 'Definir formato' : `até ${horaFim(m.hora, m.duracao_min)}`);
  return (
    <button className={`ag-nota ag-ocupado ${m.status === 'faltou' ? 'ag-riscado' : ''}`} onClick={onClick}>
      <b>{hhmm(m.hora)}</b><span>{nome}</span><span style={{ fontWeight: 500 }}>{linha}</span>
    </button>
  );
}

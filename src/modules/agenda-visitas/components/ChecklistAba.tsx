import { useState } from 'react';
import { Tabs } from '@/shared/ui/Tabs';
import { toast } from '@/shared/ui/Toast';
import { EmptyState } from '@/shared/ui/EmptyState';
import { mensagemErro, useMarcarFeito, type DadosMes } from '../api/agendaApi';
import { diaNumero, hhmm, ITENS, itensDoCliente, mesCurto } from '../lib/calendario';
import type { ClienteAgenda, Item } from '../types';

type Filtro = 'todos' | 'marcar' | 'fazer' | 'completos';
const CURTO: Record<Item, string> = { relatorio: 'Relatório', gestao: 'Gestão comercial', conteudo: 'Conteúdo', criativo: 'Criativo' };

export function ChecklistAba({ mes, dados, clientes }: { mes: string; dados: DadosMes; clientes: ClienteAgenda[] }) {
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const marcar = useMarcarFeito();
  const feitos = new Set(dados.feitos.map((f) => `${f.cliente_id}:${f.item}`));

  const linhas = clientes.filter((c) => c.participa).map((c) => {
    const plano = itensDoCliente(c);
    const minhas = dados.marcacoes.filter((m) => m.cliente_id === c.id && m.status !== 'faltou');
    const itens = ITENS.map(({ id }) => ({
      id, noPlano: plano.includes(id), feito: feitos.has(`${c.id}:${id}`), marcacao: minhas.find((m) => m.status === 'marcada' && m.itens.includes(id)),
    }));
    const temReuniao = plano.some((i) => i === 'relatorio' || i === 'gestao');
    const temGravacao = plano.some((i) => i === 'conteudo' || i === 'criativo');
    const gravacoes = minhas.filter((m) => m.tipo === 'gravacao');
    // Com 2 ou mais gravações no plano, a primeira já marca os itens: aí o que vale é a quantidade.
    const varias = temGravacao && c.gravacoes_mes > 1;
    const devidos = itens.filter((i) => i.noPlano);
    return {
      c, itens,
      visitas: { feitas: minhas.filter((m) => m.status === 'realizada').length, total: Number(temReuniao) + (temGravacao ? c.gravacoes_mes : 0) },
      faltaMarcar: devidos.some((i) => !i.feito && !i.marcacao) || (varias && gravacoes.length < c.gravacoes_mes),
      completo: devidos.every((i) => i.feito) && (!varias || gravacoes.filter((m) => m.status === 'realizada').length >= c.gravacoes_mes),
    };
  }).filter((l) => l.itens.some((i) => i.noPlano));

  const grupos: Record<Filtro, typeof linhas> = {
    todos: linhas, marcar: linhas.filter((l) => l.faltaMarcar), fazer: linhas.filter((l) => !l.completo), completos: linhas.filter((l) => l.completo),
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {ITENS.map(({ id, label }) => {
          const total = linhas.filter((l) => l.itens.find((i) => i.id === id)!.noPlano).length;
          const feito = linhas.filter((l) => { const i = l.itens.find((x) => x.id === id)!; return i.noPlano && i.feito; }).length;
          return (
            <div key={id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-sm text-slate-300">{label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-white">{feito} <span className="text-base font-medium text-slate-400">de {total}</span></p>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-400/30"><div className="h-full rounded-full bg-agenda-livre-fita" style={{ width: `${total ? (feito / total) * 100 : 0}%` }} /></div>
            </div>
          );
        })}
      </div>

      <Tabs<Filtro>
        value={filtro} onChange={setFiltro}
        tabs={[
          { id: 'todos', label: 'Todos', count: grupos.todos.length }, { id: 'marcar', label: 'Falta marcar', count: grupos.marcar.length },
          { id: 'fazer', label: 'Falta fazer', count: grupos.fazer.length }, { id: 'completos', label: 'Completos', count: grupos.completos.length },
        ]}
      />

      {grupos[filtro].length === 0 ? <EmptyState icon="check-circle" message="Nenhum cliente nesta lista." /> : (
        <ul className="divide-y divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
          {grupos[filtro].map(({ c, itens, visitas }) => (
            <li key={c.id} className="grid gap-3 p-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center">
              <div className="flex items-baseline justify-between gap-3 lg:block">
                <p className="font-semibold text-white">{c.nome}</p>
                <p className="text-[13px] text-slate-400">{visitas.feitas} de {visitas.total} {visitas.total === 1 ? 'visita' : 'visitas'}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {itens.map((i) => (i.noPlano ? (
                  <label key={i.id} className={`flex min-h-[52px] cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 ${i.feito ? 'border-emerald-500/40 bg-emerald-500/15' : 'border-white/10 hover:bg-white/10'}`}>
                    <input
                      type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-600" checked={i.feito}
                      onChange={(e) => marcar.mutate({ cliente_id: c.id, mes, item: i.id, feito: e.target.checked }, { onError: (err) => toast(mensagemErro(err), 'erro') })}
                    />
                    <span className="min-w-0 text-sm font-medium leading-tight text-slate-100">
                      {CURTO[i.id]}
                      <span className="block text-[13px] font-normal text-slate-400">
                        {i.feito ? 'Feito' : i.marcacao ? `${diaNumero(i.marcacao.data)} ${mesCurto(i.marcacao.data)}, ${hhmm(i.marcacao.hora)}` : 'Falta marcar'}
                      </span>
                    </span>
                  </label>
                ) : (
                  <div key={i.id} className="flex min-h-[52px] items-center rounded-lg px-3 text-[13px] text-slate-400 max-lg:hidden">{CURTO[i.id]} fora do plano</div>
                )))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

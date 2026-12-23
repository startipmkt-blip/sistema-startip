import { useMemo, useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Spinner } from '@/shared/ui/Spinner';
import { EmptyState } from '@/shared/ui/EmptyState';
import {
  useDemandas, useTempoDesigner, useSessoesDoDia, formatarDuracao, TIPO_LABEL,
  type DesignerDemanda, type DesignerCategoria,
} from '../api/demandasApi';
import { hojeLocal } from '../lib/periodo';
import { GlassIcon, glassify } from '@/shared/ui/GlassIcon';

interface Props {
  clienteId?: string | null;
  responsavelId?: string | null;
  q?: string;
  clienteIds?: string[] | null;
  categoria?: DesignerCategoria | null;
  onEditar: (d: DesignerDemanda) => void;
}

const diaLocal = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('sv-SE') : '');
const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';

interface Item {
  d: DesignerDemanda;
  quando: string | null;
  segundos: number;
  alteracao: boolean;
}

function Lista({ titulo, icone, itens, onEditar }: {
  titulo: string; icone: 'timer' | 'check-circle'; itens: Item[];
  onEditar: (d: DesignerDemanda) => void;
}) {
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
        <GlassIcon name={icone} /> {titulo}
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{itens.length}</span>
      </div>
      {itens.length === 0 ? (
        <EmptyState message="Nenhuma demanda neste dia." />
      ) : (
        <ul className="divide-y divide-white/5">
          {itens.map(({ d, quando, segundos, alteracao }) => (
            <li key={`${d.id}-${alteracao}`}>
              <button
                onClick={() => onEditar(d)}
                className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-white/5"
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    {alteracao && (
                      <span className="shrink-0 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-red-50">Alteração</span>
                    )}
                    <span className="truncate text-slate-100">{d.titulo}</span>
                  </span>
                  <span className="text-xs text-slate-400">
                    {TIPO_LABEL[d.tipo]}{d.cliente_nome ? ` · ${d.cliente_nome}` : ''}
                    {glassify(d.responsavel_nome ? ` · 👤 ${d.responsavel_nome}` : '')}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs text-slate-400">
                  <span className="block">{hora(quando)}</span>
                  {segundos > 0 && <span className="block text-slate-300"><GlassIcon name="timer" /> {formatarDuracao(segundos)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Produção de um dia específico: o que foi tocado (iniciado) e o que foi finalizado.
export function DiaDesigner({ clienteId, responsavelId, q, clienteIds, categoria, onEditar }: Props) {
  const [dia, setDia] = useState(hojeLocal());
  // Sem período: o dia escolhido vale mesmo fora da semana aberta no quadro.
  const { data, isLoading } = useDemandas({ clienteId, responsavelId, q, periodo: null, clienteIds, categoria });
  const { data: tempos } = useTempoDesigner();

  const { data: sessoes, isLoading: carregandoSessoes } = useSessoesDoDia(dia, data);

  const r = useMemo(() => {
    const lista = data ?? [];
    const porHora = (a: Item, b: Item) => (a.quando ?? '').localeCompare(b.quando ?? '');
    const tocadas: Item[] = [];
    for (const d of lista) {
      const s = sessoes?.[d.id];
      // Menos de 30s é clique sem querer no cronômetro, não conta como trabalho.
      for (const [sessao, alteracao] of [[s?.normal, false], [s?.alteracao, true]] as const) {
        if (sessao && sessao.segundos >= 30) tocadas.push({ d, quando: sessao.inicio, segundos: sessao.segundos, alteracao });
      }
      // Iniciada no dia sem registro no cronômetro.
      if (!s && diaLocal(d.iniciado_em) === dia) tocadas.push({ d, quando: d.iniciado_em, segundos: 0, alteracao: false });
    }
    const finalizadas: Item[] = lista
      .filter((d) => d.status === 'concluido' && diaLocal(d.concluido_em) === dia)
      .map((d) => ({ d, quando: d.concluido_em, segundos: tempos?.[d.id]?.segundosFechados ?? 0, alteracao: false }));
    const alteracoes = tocadas.filter((i) => i.alteracao);
    const soma = (itens: Item[]) => itens.reduce((t, i) => t + i.segundos, 0);
    return {
      tocadas: tocadas.sort(porHora),
      finalizadas: finalizadas.sort(porHora),
      alteracoes: alteracoes.length,
      demandas: tocadas.length - alteracoes.length,
      tempoAlteracoes: soma(alteracoes),
      tempoTotal: soma(tocadas),
    };
  }, [data, dia, sessoes, tempos]);

  return (
    <div className="space-y-3">
      <Card className="flex flex-wrap items-center gap-3 p-3">
        <label className="text-xs text-slate-300" htmlFor="dia-designer">Dia</label>
        <Input id="dia-designer" type="date" value={dia} max={hojeLocal()} onChange={(e) => e.target.value && setDia(e.target.value)} className="w-44" />
        <button
          type="button"
          onClick={() => setDia(hojeLocal())}
          className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:bg-white/10"
        >Hoje</button>
        <div className="ml-auto flex gap-2 text-xs">
          <span className="rounded-full bg-blue-500/20 px-3 py-1 font-semibold text-blue-200">{r.demandas} demanda(s)</span>
          <span className="rounded-full bg-red-500/20 px-3 py-1 font-semibold text-red-200">
            {r.alteracoes} alteração(ões){r.tempoAlteracoes > 0 ? ` · ${formatarDuracao(r.tempoAlteracoes)}` : ''}
          </span>
          {r.tempoTotal > 0 && (
            <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-slate-200">{formatarDuracao(r.tempoTotal)} no dia</span>
          )}
          <span className="rounded-full bg-emerald-500/20 px-3 py-1 font-semibold text-emerald-200">{r.finalizadas.length} finalizada(s)</span>
        </div>
      </Card>

      {isLoading || carregandoSessoes ? (
        <Card className="flex justify-center p-10"><Spinner /></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <Lista titulo="Tocadas no dia (demandas e alterações)" icone="timer" itens={r.tocadas} onEditar={onEditar} />
          <Lista titulo="Finalizadas no dia" icone="check-circle" itens={r.finalizadas} onEditar={onEditar} />
        </div>
      )}
    </div>
  );
}

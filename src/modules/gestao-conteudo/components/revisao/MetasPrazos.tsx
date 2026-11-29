import { useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { toast } from '@/shared/ui/Toast';
import { useAuth } from '@/shared/auth/AuthProvider';
import { dataCurta, situacaoMeta, useMetas, useSalvarMeta, useSalvarPrazos } from '@/modules/gestao-conteudo/api/revisaoApi';
import { mesLabel, type Ideia } from '@/modules/gestao-conteudo/types';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';

interface Props {
  clientes: ClienteGestao[];
  mes: string;
  ideias: Ideia[];
  onCliente: (id: string) => void;
}

/** Quantas ideias cada cliente precisa, quanto já foi feito e até quando. */
export function MetasPrazos({ clientes, mes, ideias, onCliente }: Props) {
  const { isAdmin } = useAuth();
  const metasQ = useMetas(mes);
  const salvarMeta = useSalvarMeta();
  const salvarPrazos = useSalvarPrazos();
  const [prazoGeral, setPrazoGeral] = useState('');

  const falhou = (e: unknown) => toast((e as Error).message, 'erro');
  const linhas = clientes.map((c) => ({ cliente: c, s: situacaoMeta(c.id, ideias, metasQ.data) }));
  const comMeta = linhas.filter((l) => l.s.meta > 0);
  const meta = comMeta.reduce((t, l) => t + l.s.meta, 0);
  const feitas = comMeta.reduce((t, l) => t + Math.min(l.s.criadas, l.s.meta), 0);
  const atrasados = comMeta.filter((l) => l.s.atrasada).length;

  async function aplicarATodos() {
    if (!(await confirmar(`Usar ${dataCurta(prazoGeral)} como prazo de ${mesLabel(mes)} para os ${clientes.length} clientes?`))) return;
    salvarPrazos.mutate({ clienteIds: clientes.map((c) => c.id), mes, prazo: prazoGeral },
      { onSuccess: () => toast('Prazo aplicado.', 'sucesso'), onError: falhou });
  }

  return (
    <div className="space-y-3">
      {metasQ.error && <Card className="p-4 text-sm text-red-300">Erro ao carregar as metas: {(metasQ.error as Error).message}</Card>}
      <Card className="flex flex-wrap items-center gap-3 p-3 text-sm">
        <span className="text-slate-200">
          {meta > 0 ? <><strong>{feitas} de {meta}</strong> ideias criadas em {mesLabel(mes)}</> : `Nenhuma meta definida para ${mesLabel(mes)}.`}
        </span>
        {atrasados > 0 && <span className="font-semibold text-red-300">{atrasados} cliente(s) atrasado(s)</span>}
        {isAdmin && (
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-300">
            Prazo do mês
            <input type="date" value={prazoGeral} onChange={(e) => setPrazoGeral(e.target.value)} aria-label="Prazo para todos os clientes" className="glass-field px-2 py-1 text-sm" />
            <Button size="sm" variant="secondary" disabled={!prazoGeral || salvarPrazos.isPending} onClick={() => void aplicarATodos()}>Aplicar a todos</Button>
          </div>
        )}
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-left text-xs text-slate-400">
              <th className="px-3 py-2 font-medium">Cliente</th>
              <th className="px-3 py-2 font-medium" title="Vale para todos os meses">Meta por mês</th>
              <th className="px-3 py-2 font-medium">Criadas</th>
              <th className="px-3 py-2 text-center font-medium">Aprovadas</th>
              <th className="px-3 py-2 font-medium">Entregar até</th>
              <th className="px-3 py-2 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ cliente, s }) => (
              <tr key={cliente.id} className="border-b border-white/5 hover:bg-white/[0.04]">
                <td className="px-3 py-2">
                  <button type="button" onClick={() => onCliente(cliente.id)} className="text-left font-medium text-slate-100 hover:text-brand-300">{cliente.nome}</button>
                </td>
                <td className="px-3 py-2">
                  {isAdmin ? (
                    <input
                      key={`${cliente.id}-${s.meta}`} type="number" min={0} max={200} inputMode="numeric"
                      defaultValue={s.meta || ''} placeholder="—" aria-label={`Meta de ${cliente.nome}`}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      onBlur={(e) => {
                        const n = e.target.value === '' ? null : Math.min(200, Math.max(0, Math.round(Number(e.target.value))));
                        if ((n ?? 0) !== s.meta) salvarMeta.mutate({ clienteId: cliente.id, quantidade: n }, { onError: falhou });
                      }}
                      className="glass-field w-20 px-2 py-1 text-sm"
                    />
                  ) : <span className="text-slate-200">{s.meta || '—'}</span>}
                </td>
                <td className="px-3 py-2">
                  <div className="text-slate-100">{s.criadas}{s.meta > 0 && ` de ${s.meta}`}</div>
                  {s.meta > 0 && (
                    <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-white/10">
                      <div className={`h-full rounded-full ${s.faltam === 0 ? 'bg-emerald-500' : s.atrasada ? 'bg-red-500' : 'bg-brand-400'}`} style={{ width: `${Math.min(100, (s.criadas / s.meta) * 100)}%` }} />
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 text-center text-slate-100">{s.aprovadas}</td>
                <td className="px-3 py-2">
                  {isAdmin ? (
                    <input
                      type="date" value={s.prazo ?? ''} aria-label={`Prazo de ${cliente.nome}`}
                      onChange={(e) => salvarPrazos.mutate({ clienteIds: [cliente.id], mes, prazo: e.target.value || null }, { onError: falhou })}
                      className="glass-field px-2 py-1 text-sm"
                    />
                  ) : <span className="text-slate-200">{s.prazo ? dataCurta(s.prazo) : '—'}</span>}
                </td>
                <td className="px-3 py-2">
                  {s.meta === 0 ? <span className="text-xs text-slate-400">Sem meta</span>
                    : s.faltam === 0 ? <Badge tone="green">Completa</Badge>
                    : s.atrasada ? <Badge tone="red">Atrasada · faltam {s.faltam}</Badge>
                    : <Badge tone="amber">Faltam {s.faltam}</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

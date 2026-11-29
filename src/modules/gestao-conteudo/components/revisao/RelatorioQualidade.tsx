import { Card } from '@/shared/ui/Card';
import { Spinner } from '@/shared/ui/Spinner';
import { useHistorico } from '@/modules/gestao-conteudo/api/revisaoApi';
import { calcularQualidade } from '@/modules/gestao-conteudo/lib/qualidade';
import { mesLabel, type Ideia } from '@/modules/gestao-conteudo/types';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';

interface Props {
  clientes: ClienteGestao[];
  mes: string;
  ideias: Ideia[];
}

function duracao(horas: number | null): string {
  if (horas === null) return '—';
  if (horas < 1) return 'menos de 1 h';
  if (horas < 48) return `${Math.round(horas)} h`;
  return `${Math.round(horas / 24)} dias`;
}

export function RelatorioQualidade({ clientes, mes, ideias }: Props) {
  const historicoQ = useHistorico(ideias.map((i) => i.id));

  if (historicoQ.isLoading) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (historicoQ.error) return <Card className="p-4 text-sm text-red-300">Erro ao carregar o relatório: {(historicoQ.error as Error).message}</Card>;

  const r = calcularQualidade(ideias, historicoQ.data ?? []);
  if (r.revisadas === 0) {
    return (
      <Card className="p-8 text-center text-sm text-slate-400">
        Ainda não há revisões em {mesLabel(mes)}. O relatório começa a contar a partir das decisões feitas nesta tela.
      </Card>
    );
  }

  const cartoes = [
    { titulo: 'Aprovadas de primeira', valor: r.decididas ? `${Math.round((r.dePrimeira / r.decididas) * 100)}%` : '—', detalhe: `${r.dePrimeira} de ${r.decididas} com decisão final` },
    { titulo: 'Pedidos de alteração', valor: String(r.alteracoes), detalhe: `em ${r.revisadas} ideia(s) revisada(s)` },
    { titulo: 'Reprovadas', valor: String(r.reprovadas), detalhe: 'precisaram ser refeitas' },
    { titulo: 'Tempo médio de ajuste', valor: duracao(r.horasAjuste), detalhe: 'do pedido até o reenvio' },
  ];
  const maior = r.motivos[0]?.[1] ?? 1;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cartoes.map((c) => (
          <Card key={c.titulo} className="p-3">
            <div className="text-xs text-slate-400">{c.titulo}</div>
            <div className="mt-1 text-2xl font-semibold text-white">{c.valor}</div>
            <div className="text-xs text-slate-400">{c.detalhe}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="text-sm font-semibold text-slate-100">Motivos que mais se repetem</h3>
          {r.motivos.length === 0 ? <p className="mt-2 text-xs text-slate-400">Nenhum motivo marcado.</p> : (
            <ul className="mt-3 space-y-2">
              {r.motivos.map(([motivo, n]) => (
                <li key={motivo}>
                  <div className="flex justify-between text-xs text-slate-200"><span>{motivo}</span><span>{n}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-brand-400" style={{ width: `${(n / maior) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-x-auto p-4">
          <h3 className="text-sm font-semibold text-slate-100">Por cliente</h3>
          <table className="mt-2 w-full text-xs">
            <thead>
              <tr className="text-left text-slate-400">
                <th className="py-1 font-medium">Cliente</th>
                <th className="py-1 text-center font-medium">Revisadas</th>
                <th className="py-1 text-center font-medium">Alterações</th>
                <th className="py-1 text-center font-medium">Reprovadas</th>
              </tr>
            </thead>
            <tbody>
              {r.porCliente.map((l) => (
                <tr key={l.clienteId} className="border-t border-white/5 text-slate-100">
                  <td className="py-1.5">{clientes.find((c) => c.id === l.clienteId)?.nome ?? 'Cliente'}</td>
                  <td className="py-1.5 text-center">{l.revisadas}</td>
                  <td className="py-1.5 text-center">{l.alteracoes}</td>
                  <td className="py-1.5 text-center">{l.reprovadas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <p className="text-xs text-slate-400">Ideias de {mesLabel(mes)}. Aprovações anteriores a esta função não entram na conta.</p>
    </div>
  );
}

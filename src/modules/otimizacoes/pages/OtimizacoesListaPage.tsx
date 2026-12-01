import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Card } from '@/shared/ui/Card';
import { Badge } from '@/shared/ui/Badge';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Spinner';
import { EmptyState } from '@/shared/ui/EmptyState';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { useClientes } from '@/modules/clientes/api/clientesApi';
import { useContagemMesAtual } from '../api/otimizacoesApi';
import { useContasOtim, useRemoverContaOtim } from '../api/contasApi';
import { AdicionarContaModal } from '../components/AdicionarContaModal';
import { MESES_PT, fmtDia } from '../utils';

export function OtimizacoesListaPage() {
  const { data: contagem } = useContagemMesAtual();
  const { data: contas, isLoading, isError } = useContasOtim();
  const { data: clientes } = useClientes('');
  const remover = useRemoverContaOtim();
  const [adicionando, setAdicionando] = useState(false);
  const hoje = new Date();
  const mesLabel = `${MESES_PT[hoje.getMonth()]} ${hoje.getFullYear()}`;

  // Cliente arquivado na aba Clientes sai daqui também (e volta se for restaurado).
  const arquivados = new Set((clientes ?? []).filter((c) => c.status === 'inativo').map((c) => c.id));
  const visiveis = (contas ?? []).filter((c) => c.ativo && !(c.cliente_id && arquivados.has(c.cliente_id)));

  async function removerConta(slug: string, nome: string) {
    if (!(await confirmar(`Remover "${nome}" das otimizações?\nO histórico fica guardado.`))) return;
    remover.mutate(slug);
  }

  return (
    <div className="space-y-4 sm:p-4">
      <PageHeader
        title="📈 Otimização de Campanhas"
        subtitle={`Registro diário de tudo que foi otimizado em cada conta. Mês atual: ${mesLabel}.`}
      >
        <Button onClick={() => setAdicionando(true)} disabled={!contas}>
          <GlassIcon name="plus" className="h-4 w-4" /> Adicionar cliente
        </Button>
      </PageHeader>

      {adicionando && contas && (
        <AdicionarContaModal contas={contas} onClose={() => setAdicionando(false)} />
      )}

      {remover.isError && (
        <p role="alert" className="text-sm text-red-400">Não foi possível remover: {(remover.error as Error).message}</p>
      )}

      {isLoading ? (
        <Card className="flex justify-center p-10"><Spinner /></Card>
      ) : isError ? (
        <Card className="p-6 text-sm text-red-400">Erro ao carregar as contas.</Card>
      ) : visiveis.length === 0 ? (
        <EmptyState message="Nenhum cliente na lista — clique em “Adicionar cliente”." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visiveis.map((c) => {
            const info = contagem?.[c.slug];
            const total = info?.total ?? 0;
            const ultima = info?.ultima ? fmtDia(info.ultima) : null;
            return (
              <div key={c.slug} className="relative">
                <Link to={`/otimizacoes/${c.slug}`} className="block h-full">
                  <Card className="h-full p-4 transition hover:border-brand-400/40 hover:bg-white/10">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 text-base font-semibold text-white">{c.nome}</h3>
                      {total > 0 ? (
                        <Badge tone="green">{total} no mês</Badge>
                      ) : (
                        <Badge tone="slate">sem registro</Badge>
                      )}
                    </div>
                    <p className="mt-2 pr-16 text-xs text-slate-400">
                      {ultima
                        ? `Última otimização: ${ultima.dia}/${ultima.mesAbrev} (${ultima.diaSemana})`
                        : 'Nenhuma otimização registrada este mês.'}
                    </p>
                  </Card>
                </Link>
                {/* Fora do Link: remover não pode abrir a conta. */}
                <button
                  type="button"
                  onClick={() => removerConta(c.slug, c.nome)}
                  aria-label={`Remover ${c.nome} das otimizações`}
                  className="absolute bottom-3 right-3 rounded px-2 py-1 text-xs text-slate-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  Remover
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

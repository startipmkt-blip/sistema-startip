import { useArquivarCliente } from '@/modules/clientes/api/clientesApi';
import type { Cliente } from '@/modules/clientes/types';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { Button } from '@/shared/ui/Button';

export function BotaoArquivar({ cliente, compacto }: { cliente: Cliente; compacto?: boolean }) {
  const arquivar = useArquivarCliente();
  const arquivado = cliente.status === 'inativo';
  const rotulo = arquivado ? 'Restaurar' : 'Arquivar';

  async function alternar() {
    const msg = arquivado
      ? `Restaurar "${cliente.nome}"? Ele volta como cliente ativo.`
      : `Arquivar "${cliente.nome}"?\nEle sai da lista de clientes. Nada é apagado e dá para restaurar depois.`;
    if (!(await confirmar(msg))) return;
    try {
      await arquivar.mutateAsync({ id: cliente.id, arquivar: !arquivado });
    } catch (e) {
      alert(`Não foi possível ${rotulo.toLowerCase()}: ${(e as Error).message}`);
    }
  }

  if (compacto) {
    return (
      <button type="button" onClick={alternar} disabled={arquivar.isPending}
        className="text-xs font-semibold text-slate-400 hover:text-amber-300 disabled:opacity-50">
        {rotulo}
      </button>
    );
  }
  return <Button variant="secondary" onClick={alternar} disabled={arquivar.isPending}>{rotulo}</Button>;
}

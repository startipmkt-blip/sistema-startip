import { atrasado, dataCurta } from '@/modules/gestao-conteudo/api/revisaoApi';
import type { Ideia } from '@/modules/gestao-conteudo/types';

/** O que foi pedido na revisão. Continua visível na ideia ajustada, para conferir se foi atendido. */
export function PedidoRevisao({ ideia, compacto = false }: { ideia: Ideia; compacto?: boolean }) {
  if (!['alteracao', 'ajustada', 'reprovada'].includes(ideia.revisao)) return null;
  const reprovada = ideia.revisao === 'reprovada';
  const texto = [...(ideia.revisao_motivos ?? []), ideia.revisao_obs].filter(Boolean).join(' · ');
  const cobraPrazo = ideia.revisao !== 'ajustada' && ideia.revisao_prazo;
  return (
    <div className={`rounded-lg p-2 ${compacto ? 'text-xs' : 'text-sm'} ${reprovada ? 'bg-red-500/10 text-red-300' : 'bg-amber-500/10 text-amber-300'}`}>
      <p className={compacto ? 'line-clamp-3' : 'whitespace-pre-line'}>
        <strong>{reprovada ? 'Reprovada:' : ideia.revisao === 'ajustada' ? 'Pedido anterior:' : 'Ajustar:'}</strong> {texto}
      </p>
      {cobraPrazo && (
        <p className="mt-0.5 font-semibold">
          {atrasado(ideia.revisao_prazo) ? 'Atrasado · era até ' : 'Prazo: '}{dataCurta(ideia.revisao_prazo!)}
        </p>
      )}
    </div>
  );
}

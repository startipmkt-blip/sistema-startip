import { useAuth } from '@/shared/auth/AuthProvider';
import { atrasado, usePendencias, useResponsavelIdeias } from '@/modules/gestao-conteudo/api/revisaoApi';

export interface AvisoIdeias {
  /** 'revisar' para os sócios; 'ajustar' para quem cria. */
  papel: 'revisar' | 'ajustar';
  total: number;
  atrasadas: number;
  texto: string;
}

/** O que espera a ação de quem está logado. null = nada, ou a pessoa não participa da revisão. */
export function useAvisosIdeias(): AvisoIdeias | null {
  const { isAdmin, profile, podeAcessar } = useAuth();
  const responsavel = useResponsavelIdeias().data?.trim().toLowerCase();
  // Outras pessoas com acesso ao módulo (ex.: designer) não recebem os avisos.
  const cria = Boolean(responsavel && profile?.nome?.trim().toLowerCase().startsWith(responsavel));
  const ativo = podeAcessar('gestao-conteudo') && (isAdmin || cria);
  const p = usePendencias({ ativo, intervalo: 60_000 }).data;
  if (!ativo || !p) return null;

  const lista = isAdmin ? p.paraRevisar : p.paraAjustar;
  if (lista.length === 0) return null;
  const atrasadas = isAdmin ? 0 : lista.filter((i) => atrasado(i.revisao_prazo)).length;
  const n = lista.length;
  const texto = isAdmin
    ? `${n} ${n === 1 ? 'ideia espera' : 'ideias esperam'} sua revisão`
    : `Você tem ${n} ${n === 1 ? 'ideia' : 'ideias'} para ajustar${atrasadas ? ` (${atrasadas} com prazo vencido)` : ''}`;
  return { papel: isAdmin ? 'revisar' : 'ajustar', total: n, atrasadas, texto };
}

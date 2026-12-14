import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';

export interface ContaInstagram { id: string; username: string; pagina: string }

export interface Conexao {
  ok: boolean;
  expira_em: string | null;
  faltando: string[];
  erro: string | null;
  verificado_em: string;
}

const VALIDADE_DA_CONFERENCIA = 12 * 60 * 60 * 1000;

async function chamar<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('publicacao-instagram', { body });
  if (error) {
    const corpo = await (error as { context?: Response }).context?.json().catch(() => null);
    throw new Error(corpo?.error ?? error.message);
  }
  return data as T;
}

async function lerConexao(): Promise<Conexao | null> {
  const { data, error } = await supabase.from('publicacao_conexao').select('*').maybeSingle();
  if (error) throw error;
  return data as unknown as Conexao | null;
}

/** Situação do token; confere de novo na Meta quando a última conferência tem mais de 12 h. */
export function useConexaoInstagram(ativo: boolean) {
  return useQuery({
    queryKey: ['gestao-conteudo', 'conexao-instagram'] as const,
    enabled: ativo && !IS_DEMO,
    staleTime: 60 * 60_000,
    queryFn: async (): Promise<Conexao | null> => {
      const atual = await lerConexao();
      if (atual?.ok && Date.now() - new Date(atual.verificado_em).getTime() < VALIDADE_DA_CONFERENCIA) return atual;
      await chamar({ acao: 'verificar' });
      return lerConexao();
    },
  });
}

export function useContasInstagram(ativo: boolean) {
  return useQuery({
    queryKey: ['gestao-conteudo', 'contas-instagram'] as const,
    enabled: ativo && !IS_DEMO,
    staleTime: 10 * 60_000,
    queryFn: async () => (await chamar<{ contas: ContaInstagram[] }>({ acao: 'contas' })).contas,
  });
}

export function useVincularInstagram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { clienteId: string; igUserId: string | null }) => {
      if (IS_DEMO) return;
      await chamar({ acao: 'vincular', ...p });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  });
}

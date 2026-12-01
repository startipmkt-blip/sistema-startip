// Contas acompanhadas na Otimização de Campanhas (tabela otimizacoes_clientes).
// O slug é a chave estável do histórico (otimizacoes_diarias.cliente_slug).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';

export interface ContaOtim {
  slug: string;
  nome: string;
  cliente_id: string | null;
  ativo: boolean;
}

const demoContasOtim: ContaOtim[] = [
  { slug: 'padaria-do-bairro', nome: 'Padaria do Bairro', cliente_id: 'c1', ativo: true },
];

const CHAVE = ['otimizacoes', 'contas'] as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tabela = () => (supabase.from as any)('otimizacoes_clientes');

// Traz também as removidas: o histórico delas continua acessível pelo endereço.
export function useContasOtim() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: async (): Promise<ContaOtim[]> => {
      if (IS_DEMO) return demoContasOtim.map((c) => ({ ...c }));
      const { data, error } = await tabela()
        .select('slug, nome, cliente_id, ativo')
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as ContaOtim[];
    },
  });
}

function gerarSlug(nome: string, usados: Set<string>): string {
  const base = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cliente';
  let slug = base;
  for (let i = 2; usados.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

export function useAdicionarContaOtim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { cliente: { id: string; nome: string }; contas: ContaOtim[] }) => {
      // Quem já esteve na lista volta com o mesmo slug, ou seja, com o histórico.
      const antiga = v.contas.find((c) => c.cliente_id === v.cliente.id);
      const nova: ContaOtim = antiga
        ? { ...antiga, ativo: true }
        : {
            slug: gerarSlug(v.cliente.nome, new Set(v.contas.map((c) => c.slug))),
            nome: v.cliente.nome,
            cliente_id: v.cliente.id,
            ativo: true,
          };
      if (IS_DEMO) {
        const i = demoContasOtim.findIndex((c) => c.slug === nova.slug);
        if (i >= 0) demoContasOtim[i] = nova;
        else demoContasOtim.push(nova);
        return;
      }
      const { error } = antiga
        ? await tabela().update({ ativo: true }).eq('slug', antiga.slug)
        : await tabela().insert(nova);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export function useRemoverContaOtim() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (slug: string) => {
      if (IS_DEMO) {
        const c = demoContasOtim.find((x) => x.slug === slug);
        if (c) c.ativo = false;
        return;
      }
      const { error } = await tabela().update({ ativo: false }).eq('slug', slug);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

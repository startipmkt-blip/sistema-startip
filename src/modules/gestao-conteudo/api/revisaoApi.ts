import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { useAuth } from '@/shared/auth/AuthProvider';
import { demoIdeias } from '@/modules/gestao-conteudo/api/ideiasApi';
import { hojeLocal } from '@/modules/designer/lib/periodo';
import type { Ideia, Revisao } from '@/modules/gestao-conteudo/types';

// Tabelas ainda fora do tipo gerado do Supabase.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = (tabela: string) => (supabase as any).from(tabela);

// Mesmo prefixo das ideias: qualquer escrita nelas atualiza fila, contadores e relatório.
const CHAVE = ['gestao-conteudo', 'ideias'] as const;

export interface RegistroRevisao {
  id: string;
  ideia_id: string;
  acao: Revisao;
  motivos: string[];
  obs: string;
  prazo: string | null;
  autor_nome: string;
  created_at: string;
}

const demoHistorico: RegistroRevisao[] = [];
const demoMetas = new Map<string, number>();
const demoPrazos = new Map<string, string>();

/** Hoje + n dias úteis, para sugerir o prazo do ajuste. */
export function diasUteisAFrente(n: number): string {
  const [a, m, d] = hojeLocal().split('-').map(Number);
  const data = new Date(a, m - 1, d);
  for (let faltam = n; faltam > 0;) {
    data.setDate(data.getDate() + 1);
    if (data.getDay() !== 0 && data.getDay() !== 6) faltam -= 1;
  }
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
}

export const dataCurta = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/');

export const atrasado = (prazo: string | null | undefined) => Boolean(prazo && prazo < hojeLocal());

// ---------- Fila (todos os meses) ----------
export interface Pendencias {
  /** Esperando decisão dos sócios (as ajustadas primeiro). */
  paraRevisar: Ideia[];
  /** Esperando quem cria: ajustar, ou repor uma reprovada. */
  paraAjustar: Ideia[];
  substituidas: Set<string>;
}

export function usePendencias(opcoes?: { ativo?: boolean; intervalo?: number }) {
  return useQuery({
    queryKey: [...CHAVE, 'pendencias'] as const,
    enabled: opcoes?.ativo ?? true,
    refetchInterval: opcoes?.intervalo,
    // O aviso do navegador precisa funcionar com a aba em segundo plano.
    refetchIntervalInBackground: Boolean(opcoes?.intervalo),
    queryFn: async (): Promise<Pendencias> => {
      let abertas: Ideia[];
      let substituidas: Set<string>;
      if (IS_DEMO) {
        abertas = demoIdeias.filter((i) => i.revisao !== 'aprovada').map((i) => ({ ...i }));
        substituidas = new Set(demoIdeias.flatMap((i) => (i.substitui_id ? [i.substitui_id] : [])));
      } else {
        const [a, s] = await Promise.all([
          db('ideias_conteudo').select('*').neq('revisao', 'aprovada')
            .order('mes_referencia').order('semana').order('created_at').limit(1000),
          db('ideias_conteudo').select('substitui_id').not('substitui_id', 'is', null),
        ]);
        if (a.error) throw a.error;
        if (s.error) throw s.error;
        abertas = a.data as Ideia[];
        substituidas = new Set((s.data as { substitui_id: string }[]).map((x) => x.substitui_id));
      }
      return {
        substituidas,
        paraRevisar: abertas
          .filter((i) => i.revisao === 'para_revisar' || i.revisao === 'ajustada')
          .sort((x, y) => Number(y.revisao === 'ajustada') - Number(x.revisao === 'ajustada')),
        paraAjustar: abertas
          .filter((i) => i.revisao === 'alteracao' || (i.revisao === 'reprovada' && !substituidas.has(i.id)))
          .sort((x, y) => (x.revisao_prazo ?? '9999').localeCompare(y.revisao_prazo ?? '9999')),
      };
    },
  });
}

export function useIdeia(id: string) {
  return useQuery({
    queryKey: [...CHAVE, 'uma', id] as const,
    queryFn: async (): Promise<Ideia | null> => {
      if (IS_DEMO) { const i = demoIdeias.find((x) => x.id === id); return i ? { ...i } : null; }
      const { data, error } = await db('ideias_conteudo').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      return data as Ideia | null;
    },
  });
}

export function useHistorico(ids: string[]) {
  return useQuery({
    queryKey: [...CHAVE, 'historico', ids] as const,
    enabled: ids.length > 0,
    queryFn: async (): Promise<RegistroRevisao[]> => {
      if (IS_DEMO) return demoHistorico.filter((h) => ids.includes(h.ideia_id));
      const { data, error } = await db('ideia_revisoes').select('*').in('ideia_id', ids).order('created_at');
      if (error) throw error;
      return data as RegistroRevisao[];
    },
  });
}

// ---------- Decisões ----------
export interface Decisao {
  ideia: Ideia;
  revisao: Revisao;
  motivos?: string[];
  obs?: string;
  prazo?: string | null;
}

export function useRevisar() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async ({ ideia, revisao, motivos = [], obs = '', prazo = null }: Decisao) => {
      const devolve = revisao === 'alteracao' || revisao === 'reprovada';
      const mudancas: Partial<Ideia> = {
        revisao,
        // Ao aprovar ou reenviar, o pedido anterior continua na ideia para consulta.
        ...(devolve ? { revisao_motivos: motivos, revisao_obs: obs.trim(), revisao_prazo: prazo || null } : {}),
        // Devolvida sai do portal: o cliente não decide sobre algo que vai mudar.
        ...(devolve && ideia.status === 'enviada' ? { status: 'rascunho' as const } : {}),
      };
      if (IS_DEMO) {
        const alvo = demoIdeias.find((x) => x.id === ideia.id);
        if (alvo) Object.assign(alvo, mudancas, { revisao_em: new Date().toISOString(), devolutiva_em: null });
        demoHistorico.push({
          id: crypto.randomUUID(), ideia_id: ideia.id, acao: revisao, motivos: devolve ? motivos : [],
          obs: devolve ? obs.trim() : '', prazo: devolve ? prazo : null,
          autor_nome: profile?.nome ?? '', created_at: new Date().toISOString(),
        });
        return;
      }
      const { error } = await db('ideias_conteudo').update(mudancas).eq('id', ideia.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

// ---------- Devolutiva no WhatsApp ----------
export function useEnviarDevolutiva() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<number> => {
      if (IS_DEMO) {
        const novas = demoIdeias.filter((i) => (i.revisao === 'alteracao' || i.revisao === 'reprovada') && !i.devolutiva_em);
        for (const i of novas) i.devolutiva_em = new Date().toISOString();
        return novas.length;
      }
      const { data, error } = await supabase.functions.invoke('ideias-devolutiva', {
        body: { link: `${window.location.origin}/gestao-conteudo?aba=ideias` },
      });
      if (error) {
        const corpo = await (error as { context?: Response }).context?.json().catch(() => null);
        throw new Error(corpo?.error ?? error.message);
      }
      return (data as { enviados: number }).enviados;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

/** Nome de quem cria as ideias (recebe os avisos de ajuste). */
export function useResponsavelIdeias() {
  return useQuery({
    queryKey: ['gestao-conteudo', 'responsavel-ideias'] as const,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<string> => {
      if (IS_DEMO) return 'Cheila';
      const { data, error } = await db('gestao_conteudo_config').select('ideias_responsavel').limit(1).maybeSingle();
      if (error) throw error;
      return (data?.ideias_responsavel as string | undefined) ?? '';
    },
  });
}

// ---------- Metas e prazos ----------
export interface MetasDoMes {
  /** cliente_id → ideias por mês */
  metas: Map<string, number>;
  /** cliente_id → data limite das ideias deste mês */
  prazos: Map<string, string>;
}

export function useMetas(mes: string) {
  return useQuery({
    queryKey: ['gestao-conteudo', 'metas', mes] as const,
    queryFn: async (): Promise<MetasDoMes> => {
      if (IS_DEMO) {
        const doMes = [...demoPrazos].filter(([k]) => k.endsWith(`|${mes}`));
        return { metas: new Map(demoMetas), prazos: new Map(doMes.map(([k, v]) => [k.split('|')[0], v])) };
      }
      const [m, p] = await Promise.all([
        db('ideias_metas').select('cliente_id, quantidade'),
        db('ideias_prazos').select('cliente_id, prazo').eq('mes_referencia', mes),
      ]);
      if (m.error) throw m.error;
      if (p.error) throw p.error;
      return {
        metas: new Map((m.data as { cliente_id: string; quantidade: number }[]).map((x) => [x.cliente_id, x.quantidade])),
        prazos: new Map((p.data as { cliente_id: string; prazo: string }[]).map((x) => [x.cliente_id, x.prazo])),
      };
    },
  });
}

export function useSalvarMeta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { clienteId: string; quantidade: number | null }) => {
      if (IS_DEMO) {
        if (v.quantidade === null) demoMetas.delete(v.clienteId); else demoMetas.set(v.clienteId, v.quantidade);
        return;
      }
      const { error } = v.quantidade === null
        ? await db('ideias_metas').delete().eq('cliente_id', v.clienteId)
        : await db('ideias_metas').upsert({ cliente_id: v.clienteId, quantidade: v.quantidade, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gestao-conteudo', 'metas'] }),
  });
}

export function useSalvarPrazos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { clienteIds: string[]; mes: string; prazo: string | null }) => {
      if (IS_DEMO) {
        for (const id of v.clienteIds) {
          if (v.prazo) demoPrazos.set(`${id}|${v.mes}`, v.prazo); else demoPrazos.delete(`${id}|${v.mes}`);
        }
        return;
      }
      const { error } = v.prazo
        ? await db('ideias_prazos').upsert(v.clienteIds.map((id) => ({
          cliente_id: id, mes_referencia: v.mes, prazo: v.prazo, updated_at: new Date().toISOString(),
        })))
        : await db('ideias_prazos').delete().in('cliente_id', v.clienteIds).eq('mes_referencia', v.mes);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gestao-conteudo', 'metas'] }),
  });
}

export interface SituacaoMeta { meta: number; criadas: number; aprovadas: number; faltam: number; prazo: string | null; atrasada: boolean }

/** Reprovada não conta: precisa ser substituída. */
export function situacaoMeta(clienteId: string, ideiasDoMes: Ideia[], m: MetasDoMes | undefined): SituacaoMeta {
  const validas = ideiasDoMes.filter((i) => i.cliente_id === clienteId && i.revisao !== 'reprovada');
  const meta = m?.metas.get(clienteId) ?? 0;
  const prazo = m?.prazos.get(clienteId) ?? null;
  const faltam = Math.max(0, meta - validas.length);
  return {
    meta, prazo, faltam, criadas: validas.length,
    aprovadas: validas.filter((i) => i.revisao === 'aprovada').length,
    atrasada: faltam > 0 && atrasado(prazo),
  };
}

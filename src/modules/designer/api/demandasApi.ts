import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { useAuth } from '@/shared/auth/AuthProvider';
import { posicaoDaDemanda } from '../lib/periodo';
import type { CriativoAnexo } from '@/modules/ideias/criativos/types';
import {
  iniciarTimerDemanda, pararTimerDemanda, TOCADORES, MARCA_ALTERACAO, type Tocador,
} from '@/modules/demandas/api/cronometroApi';
import { proximaData, segundaDaSemana, type Renovacao } from '@/modules/demandas/lib/renovacao';
import { sincronizarGestaoConteudo } from './sincronizarConteudo';

// Quem toca quando o responsável da demanda não é um usuário do cronômetro.
const DESIGNER_PADRAO: Tocador = 'Gabriel';

// O timer segue o status: abre ao entrar em "Em andamento" e fecha ao sair
// (aprovação, concluído ou de volta pra fila). Falha no cronômetro não desfaz a demanda.
export interface ResultadoCronometro { cronometroErro?: string }

async function sincronizarCronometro(opts: {
  id: string; titulo: string; de?: DesignerStatus; para: DesignerStatus; responsavelNome?: string | null;
}): Promise<ResultadoCronometro> {
  try {
    if (opts.para === 'em_andamento' && opts.de !== 'em_andamento') {
      const tocador = (TOCADORES as readonly string[]).includes(opts.responsavelNome ?? '')
        ? (opts.responsavelNome as Tocador)
        : DESIGNER_PADRAO;
      const alteracao = await ehAlteracao(opts.id, opts.de);
      await iniciarTimerDemanda({ id: opts.id, titulo: opts.titulo }, tocador, 'designer_demanda_id', alteracao);
    } else if (opts.para !== 'em_andamento' && (opts.de === 'em_andamento' || opts.de === undefined)) {
      await pararTimerDemanda(opts.id, 'designer_demanda_id');
    }
    return {};
  } catch (e) {
    console.error('Falha ao sincronizar com o cronômetro:', e);
    return { cronometroErro: e instanceof Error ? e.message : String(e) };
  }
}

// Voltar de Alteração/aprovação/concluído, ou ter pedido de alteração pendente, é retrabalho.
async function ehAlteracao(id: string, de?: DesignerStatus): Promise<boolean> {
  if (de === 'alteracao' || de === 'aprovacao' || de === 'concluido') return true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase.from as any)('designer_demandas')
    .select('reprovado_em, alteracao_obs').eq('id', id).maybeSingle();
  return !!(data?.reprovado_em || data?.alteracao_obs?.trim());
}

// Marca início (1ª vez em andamento) e conclusão; reabrir limpa a conclusão.
function carimbos(de: DesignerStatus | undefined, para: DesignerStatus, jaIniciado: string | null | undefined) {
  const agora = new Date().toISOString();
  const patch: { iniciado_em?: string; concluido_em?: string | null } = {};
  if (para === 'em_andamento' && !jaIniciado) patch.iniciado_em = agora;
  if (para === 'concluido' && de !== 'concluido') patch.concluido_em = agora;
  if (para !== 'concluido' && de === 'concluido') patch.concluido_em = null;
  return patch;
}

export type DesignerStatus = 'a_fazer' | 'alteracao' | 'em_andamento' | 'aprovacao' | 'concluido';
export type DesignerOrigem = 'manual' | 'ideia_aprovada' | 'calendario';
export type DesignerTipo = 'post' | 'carrossel' | 'reels' | 'story' | 'web' | 'extra';
/** 'criativo' = criativo de tráfego pago: vai para a aba Criativos da Gestão de Conteúdo. */
export type DesignerCategoria = 'organico' | 'criativo';

/** Nome do tipo quando a demanda é um criativo (post = imagem, reels = vídeo). */
export const TIPO_LABEL_CRIATIVO: Partial<Record<DesignerTipo, string>> = {
  post: 'Imagem', reels: 'Vídeo', carrossel: 'Carrossel',
};
export const TIPOS_CRIATIVO: DesignerTipo[] = ['post', 'reels', 'carrossel'];

export const STATUS_COLUNAS: Array<{ id: DesignerStatus; label: string; cor: string; emoji: string }> = [
  { id: 'a_fazer',      label: 'A fazer',        cor: 'slate',   emoji: '📥' },
  { id: 'em_andamento', label: 'Em andamento',   cor: 'blue',    emoji: '🎨' },
  { id: 'alteracao',    label: 'Alteração',      cor: 'red',     emoji: '🔁' },
  { id: 'aprovacao',    label: 'Aguardando aprovação', cor: 'amber', emoji: '👀' },
  { id: 'concluido',    label: 'Concluído',      cor: 'green',   emoji: '✅' },
];

export type DesignerPrioridade = 'urgente' | 'alta' | 'normal' | 'baixa';

/** Do mais importante para o menos: `peso` ordena as colunas do quadro. */
export const PRIORIDADES: Array<{ id: DesignerPrioridade; label: string; peso: number; cls: string }> = [
  { id: 'urgente', label: 'Urgente', peso: 0, cls: 'bg-red-600 text-red-50' },
  { id: 'alta',    label: 'Alta',    peso: 1, cls: 'bg-orange-500 text-orange-950' },
  { id: 'normal',  label: 'Normal',  peso: 2, cls: 'bg-slate-600 text-slate-50' },
  { id: 'baixa',   label: 'Baixa',   peso: 3, cls: 'bg-sky-700 text-sky-50' },
];
export const pesoPrioridade = (p?: DesignerPrioridade | null) =>
  PRIORIDADES.find((x) => x.id === p)?.peso ?? 2;

export const TIPO_LABEL: Record<DesignerTipo, string> = {
  post: 'Post',
  carrossel: 'Carrossel',
  reels: 'Reels',
  story: 'Story',
  web: 'Web',
  extra: 'Extra',
};

export interface DesignerDemanda {
  id: string;
  cliente_id: string | null;
  cliente_nome?: string | null;
  cliente_logo?: string | null;
  titulo: string;
  descricao: string | null;
  briefing: string | null;
  tipo: DesignerTipo;
  categoria?: DesignerCategoria;
  status: DesignerStatus;
  prioridade?: DesignerPrioridade;
  responsavel_id: string | null;
  responsavel_nome?: string | null;
  prazo: string | null;
  origem: DesignerOrigem;
  ideia_id: string | null;
  anexos: CriativoAnexo[];
  /** Link do conteúdo pronto (Drive etc.); vai como link_drive do post em gestão de conteúdo. */
  link_conteudo?: string | null;
  /** Semana escolhida (data de início); vazio = semana do prazo ou da criação. */
  semana_ref?: string | null;
  /** Ao concluir, cria a próxima cópia para a semana/mês seguinte. */
  renovacao?: Renovacao;
  iniciado_em: string | null;
  concluido_em: string | null;
  /** Cliente reprovou o conteúdo: motivo e quando (vale enquanto a peça não volta para aprovação). */
  reprovado_justificativa?: string | null;
  /** O que alterar, escrito pela equipe ao mandar para Alteração (vale enquanto a peça não volta para aprovação). */
  alteracao_obs?: string | null;
  reprovado_em?: string | null;
  /** Calculados no cliente: vencida, levada de mês anterior, e data que define a semana. */
  atrasada?: boolean;
  carregada?: boolean;
  ref_data?: string;
  criado_por: string | null;
  created_at: string;
  updated_at: string;
}

interface Filtros {
  clienteId?: string | null;
  responsavelId?: string | null;
  tipo?: DesignerTipo | null;
  categoria?: DesignerCategoria | null;
  q?: string;
  periodo?: { ini: string; fim: string } | null;
  /** Restringe a demandas desses clientes (grupo orgânico / só tráfego). */
  clienteIds?: string[] | null;
}

type CliMin = { id: string; nome: string; logo_url: string | null };

async function fetchDemandas(): Promise<DesignerDemanda[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.from as any)('designer_demandas')
    .select('*')
    .order('ordem', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw error;

  const rows = (data ?? []) as DesignerDemanda[];
  // Join nomes de cliente e responsável (dois selects pequenos).
  const cliIds = Array.from(new Set(rows.map((r) => r.cliente_id).filter(Boolean))) as string[];
  const respIds = Array.from(new Set(rows.map((r) => r.responsavel_id).filter(Boolean))) as string[];

  const [clientes, profiles] = await Promise.all([
    cliIds.length
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? (supabase.from as any)('clientes').select('id, nome, logo_url').in('id', cliIds)
      : Promise.resolve({ data: [] as CliMin[] }),
    respIds.length
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? (supabase.from as any)('profiles').select('id, nome').in('id', respIds)
      : Promise.resolve({ data: [] as { id: string; nome: string }[] }),
  ]);

  const mapaCli = new Map<string, string>((clientes.data ?? []).map((c: CliMin) => [c.id, c.nome]));
  const mapaLogo = new Map<string, string | null>((clientes.data ?? []).map((c: CliMin) => [c.id, c.logo_url || null]));
  const mapaProf = new Map<string, string>((profiles.data ?? []).map((p: { id: string; nome: string }) => [p.id, p.nome]));
  return rows.map((r) => {
    const pos = posicaoDaDemanda(r);
    return {
    ...r,
    anexos: Array.isArray(r.anexos) ? r.anexos : [],
    atrasada: pos.atrasada,
    carregada: pos.carregada,
    ref_data: pos.ref,
    cliente_nome: r.cliente_id ? (mapaCli.get(r.cliente_id) ?? null) : null,
    cliente_logo: r.cliente_id ? (mapaLogo.get(r.cliente_id) ?? null) : null,
    responsavel_nome: r.responsavel_id ? (mapaProf.get(r.responsavel_id) ?? null) : null,
    };
  });
}

export function useDemandas(filtros: Filtros = {}) {
  return useQuery({
    queryKey: ['designer', 'demandas', filtros],
    queryFn: async () => {
      const rows = await fetchDemandas();
      return rows.filter((r) => {
        if (filtros.clienteId && r.cliente_id !== filtros.clienteId) return false;
        if (filtros.responsavelId && r.responsavel_id !== filtros.responsavelId) return false;
        if (filtros.tipo && r.tipo !== filtros.tipo) return false;
        if (filtros.categoria && (r.categoria ?? 'organico') !== filtros.categoria) return false;
        if (filtros.clienteIds && (!r.cliente_id || !filtros.clienteIds.includes(r.cliente_id))) return false;
        if (filtros.periodo) {
          const ref = r.ref_data ?? '';
          if (ref < filtros.periodo.ini || ref > filtros.periodo.fim) return false;
        }
        if (filtros.q) {
          const q = filtros.q.toLowerCase();
          const hay = `${r.titulo} ${r.descricao ?? ''} ${r.briefing ?? ''} ${r.cliente_nome ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    },
    staleTime: 30_000,
  });
}

interface UpsertInput {
  id?: string;
  cliente_id: string | null;
  titulo: string;
  descricao?: string | null;
  briefing?: string | null;
  tipo: DesignerTipo;
  categoria?: DesignerCategoria;
  status?: DesignerStatus;
  prioridade?: DesignerPrioridade;
  responsavel_id?: string | null;
  prazo?: string | null;
  anexos?: CriativoAnexo[];
  link_conteudo?: string | null;
  semana_ref?: string | null;
  alteracao_obs?: string | null;
  renovacao?: Renovacao;
  // Contexto pro cronômetro (não vai pro banco).
  de?: DesignerStatus;
  iniciado_em?: string | null;
  responsavel_nome?: string | null;
}

// Concluiu uma demanda que se renova: cria a próxima (A fazer) e desliga a renovação da antiga,
// assim reabrir e concluir de novo não gera cópia duplicada.
async function renovarDemanda(id: string, criadoPor: string | null): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tbl = (supabase.from as any)('designer_demandas');
  const { data, error } = await tbl.select('*').eq('id', id).single();
  if (error) throw error;
  const d = data as DesignerDemanda;
  if (!d.renovacao || d.renovacao === 'nenhuma') return;
  const semana = d.semana_ref?.slice(0, 10) ?? null;
  const { error: errIns } = await tbl.insert({
    cliente_id: d.cliente_id, titulo: d.titulo, descricao: d.descricao, briefing: d.briefing, tipo: d.tipo,
    categoria: d.categoria ?? 'organico',
    status: 'a_fazer', responsavel_id: d.responsavel_id, origem: 'manual', renovacao: d.renovacao,
    prazo: d.prazo ? proximaData(d.prazo, d.renovacao) : null,
    // Sem prazo, a semana define onde a demanda aparece no quadro: empurra a de agora para a próxima.
    semana_ref: d.prazo ? null : proximaData(semana ?? segundaDaSemana(), d.renovacao),
    criado_por: criadoPor,
  });
  if (errIns) throw errIns;
  const { error: errUpd } = await tbl.update({ renovacao: 'nenhuma' }).eq('id', id);
  if (errUpd) throw errUpd;
}

export function useSalvarDemanda() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async (input: UpsertInput): Promise<ResultadoCronometro> => {
      const { de, iniciado_em, responsavel_nome, ...dados } = input;
      const para = dados.status ?? 'a_fazer';
      const payload = {
        ...dados,
        ...(para === 'aprovacao' || para === 'concluido' ? { alteracao_obs: null } : {}),
        ...carimbos(input.id ? de : undefined, para, iniciado_em),
        criado_por: input.id ? undefined : profile?.id ?? null,
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tbl = (supabase.from as any)('designer_demandas');
      let id = input.id;
      if (id) {
        const { id: _omit, ...patch } = payload;
        const { error } = await tbl.update(patch).eq('id', id);
        if (error) throw error;
      } else {
        const { data, error } = await tbl.insert(payload).select('id').single();
        if (error) throw error;
        id = (data as { id: string }).id;
      }
      await sincronizarGestaoConteudo(id!);
      if (para === 'concluido' && de !== 'concluido') await renovarDemanda(id!, profile?.id ?? null);
      return sincronizarCronometro({
        id: id!, titulo: input.titulo, de: input.id ? de : undefined, para, responsavelNome: responsavel_nome,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['designer'] });
      qc.invalidateQueries({ queryKey: ['cronometro'] });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo'] });
    },
  });
}

export interface DemandaLote {
  cliente_id: string;
  titulo: string;
  tipo: DesignerTipo;
  semana_ref: string;
}

/** Cria varias demandas "A fazer" de uma vez (gerar a semana a partir da carteira). */
export function useGerarSemana() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async (lote: DemandaLote[]): Promise<number> => {
      if (lote.length === 0) return 0;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('designer_demandas').insert(
        lote.map((l) => ({
          ...l, status: 'a_fazer', origem: 'manual', criado_por: profile?.id ?? null,
        })),
      );
      if (error) throw error;
      return lote.length;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['designer'] }),
  });
}

export function useMoverStatus() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async (v: {
      id: string; status: DesignerStatus; titulo: string; de: DesignerStatus;
      iniciado_em: string | null; responsavel_nome: string | null;
    }): Promise<ResultadoCronometro> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('designer_demandas')
        .update({
          status: v.status,
          updated_at: new Date().toISOString(),
          ...(v.status === 'aprovacao' || v.status === 'concluido' ? { alteracao_obs: null } : {}),
          ...carimbos(v.de, v.status, v.iniciado_em),
        })
        .eq('id', v.id);
      if (error) throw error;
      await sincronizarGestaoConteudo(v.id);
      if (v.status === 'concluido' && v.de !== 'concluido') await renovarDemanda(v.id, profile?.id ?? null);
      return sincronizarCronometro({
        id: v.id, titulo: v.titulo, de: v.de, para: v.status, responsavelNome: v.responsavel_nome,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['designer'] });
      qc.invalidateQueries({ queryKey: ['cronometro'] });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo'] });
    },
  });
}

export function useExcluirDemanda() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      // Não deixa timer órfão rodando.
      await pararTimerDemanda(id, 'designer_demanda_id').catch((e) => console.error('Falha ao parar o cronômetro:', e));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('designer_demandas').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['designer'] });
      qc.invalidateQueries({ queryKey: ['cronometro'] });
    },
  });
}

// Realtime: atualiza kanban quando trigger da aprovação cria nova demanda.
export function useDemandasRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const canal = (supabase.channel as any)('designer-demandas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'designer_demandas' }, () => {
        qc.invalidateQueries({ queryKey: ['designer'] });
      })
      .subscribe();
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).removeChannel(canal);
    };
  }, [qc]);
}

// ---------- Tempo (cronômetro) por demanda ----------
export interface TempoDemanda {
  segundosFechados: number;
  aberto: { inicio: string; quem: string; pausado: boolean; pausadoSeg: number; inicioPausa: string | null } | null;
}

export function useTempoDesigner() {
  return useQuery({
    queryKey: ['cronometro', 'designer'],
    queryFn: async (): Promise<Record<string, TempoDemanda>> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('registros_tempo')
        .select('designer_demanda_id, inicio, fim, duracao_segundos, pausado, inicio_pausa, tempo_pausado_total, usuarios(nome)')
        .not('designer_demanda_id', 'is', null);
      if (error) throw error;
      const mapa: Record<string, TempoDemanda> = {};
      for (const r of data ?? []) {
        const t = (mapa[r.designer_demanda_id] ??= { segundosFechados: 0, aberto: null });
        if (r.fim) t.segundosFechados += r.duracao_segundos ?? 0;
        else t.aberto = {
          inicio: r.inicio, quem: r.usuarios?.nome ?? '', pausado: !!r.pausado,
          pausadoSeg: r.tempo_pausado_total ?? 0, inicioPausa: r.inicio_pausa ?? null,
        };
      }
      return mapa;
    },
    refetchInterval: 30_000,
    retry: false,
  });
}

// Segundos efetivos do registro aberto (mesma conta do Timer do cronômetro).
export function segundosAberto(a: NonNullable<TempoDemanda['aberto']>, agora = Date.now()): number {
  let pausado = a.pausadoSeg;
  if (a.pausado && a.inicioPausa) pausado += Math.floor((agora - new Date(a.inicioPausa).getTime()) / 1000);
  return Math.max(Math.floor((agora - new Date(a.inicio).getTime()) / 1000) - pausado, 0);
}

export function formatarDuracao(seg: number): string {
  const h = Math.floor(seg / 3600);
  const m = Math.floor((seg % 3600) / 60);
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
  if (m > 0) return `${m}min`;
  return `${seg}s`;
}

// ---------- Sessões de um dia (aba "Por dia") ----------
export interface SessaoDia {
  /** Início da primeira sessão do dia. */
  inicio: string;
  segundos: number;
}

export interface TocadaDia {
  normal: SessaoDia | null;
  alteracao: SessaoDia | null;
}

// Sessões anteriores a esta data não têm a marca de alteração: nelas, voltar em outro dia
// a uma peça que já foi entregue conta como alteração.
const INICIO_DA_MARCA = '2026-12-24T03:00:00Z';

export function useSessoesDoDia(dia: string, demandas: DesignerDemanda[] | undefined) {
  return useQuery({
    queryKey: ['cronometro', 'designer-dia', dia, demandas?.length ?? 0],
    enabled: !!demandas,
    queryFn: async (): Promise<Record<string, TocadaDia>> => {
      const ini = new Date(`${dia}T00:00:00`);
      const fim = new Date(ini);
      fim.setDate(fim.getDate() + 1);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tabela = () => (supabase.from as any)('registros_tempo');
      const { data, error } = await tabela()
        .select('designer_demanda_id, descricao, inicio, fim, duracao_segundos, pausado, inicio_pausa, tempo_pausado_total')
        .not('designer_demanda_id', 'is', null)
        .gte('inicio', ini.toISOString())
        .lt('inicio', fim.toISOString())
        .order('inicio', { ascending: true });
      if (error) throw error;
      const sessoes = data ?? [];
      if (sessoes.length === 0) return {};

      const ids = Array.from(new Set(sessoes.map((r: { designer_demanda_id: string }) => r.designer_demanda_id)));
      const { data: antes, error: errAntes } = await tabela()
        .select('designer_demanda_id')
        .in('designer_demanda_id', ids)
        .lt('inicio', ini.toISOString());
      if (errAntes) throw errAntes;
      const jaTrabalhada = new Set((antes ?? []).map((r: { designer_demanda_id: string }) => r.designer_demanda_id));
      const entregue = new Set(
        (demandas ?? [])
          .filter((d) => d.reprovado_em || d.status === 'alteracao' || d.status === 'aprovacao' || d.status === 'concluido')
          .map((d) => d.id),
      );

      const mapa: Record<string, TocadaDia> = {};
      for (const r of sessoes) {
        const id = r.designer_demanda_id as string;
        const alteracao = !!r.descricao?.startsWith(MARCA_ALTERACAO)
          || (new Date(r.inicio) < new Date(INICIO_DA_MARCA) && jaTrabalhada.has(id) && entregue.has(id));
        const t = (mapa[id] ??= { normal: null, alteracao: null });
        const s = (t[alteracao ? 'alteracao' : 'normal'] ??= { inicio: r.inicio, segundos: 0 });
        s.segundos += r.fim ? (r.duracao_segundos ?? 0) : segundosAberto({
          inicio: r.inicio, quem: '', pausado: !!r.pausado,
          pausadoSeg: r.tempo_pausado_total ?? 0, inicioPausa: r.inicio_pausa ?? null,
        });
      }
      return mapa;
    },
    refetchInterval: 30_000,
    retry: false,
  });
}

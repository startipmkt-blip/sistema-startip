import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/shared/lib/env';
import type { AgendaPublica, AvisoFalho, Bloqueio, ClienteAgenda, Config, EventoGoogle, Feito, GoogleStatus, Item, Marcacao } from '../types';
import { demo, demoBloquear, demoCancelar, demoFeito, demoMarcar, demoPublica, demoSalvarMarcacao } from './demo';

const k = {
  tudo: ['agenda-visitas'] as const,
  publica: (slug: string) => ['agenda-visitas', 'publica', slug] as const,
  mes: (mes: string) => ['agenda-visitas', 'mes', mes] as const,
  clientes: ['agenda-visitas', 'clientes'] as const,
  config: ['agenda-visitas', 'config'] as const,
  avisos: ['agenda-visitas', 'avisos'] as const,
  google: ['agenda-visitas', 'google'] as const,
  grupos: ['agenda-visitas', 'grupos'] as const,
};
const ATUALIZAR_MS = 30_000;

// As tabelas visitas_* ainda não estão no tipo Database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ok<T>({ data, error }: { data: any; error: any }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

/** Erro do banco → frase para a tela. */
export function mensagemErro(e: unknown): string {
  const m = (e as Error)?.message ?? '';
  if (m.includes('visitas_sem_conflito')) return 'Já existe um horário marcado que cruza com esse.';
  if (/failed to fetch|network|load failed/i.test(m)) return 'Sem conexão. Confira a internet e tente de novo.';
  return m || 'Não foi possível concluir. Tente de novo.';
}

// ---------- Página do cliente ----------
async function chamarPublica(slug: string, corpo?: Record<string, unknown>): Promise<AgendaPublica> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/agenda-publica${corpo ? '' : `?slug=${encodeURIComponent(slug)}`}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { apikey: SUPABASE_ANON_KEY, 'content-type': 'application/json' },
    ...(corpo ? { body: JSON.stringify({ slug, ...corpo }) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error ?? 'Não foi possível abrir a agenda.'), { status: r.status });
  return j as AgendaPublica;
}

export function useAgendaPublica(slug: string) {
  return useQuery({
    queryKey: k.publica(slug),
    refetchInterval: ATUALIZAR_MS,
    refetchOnWindowFocus: true,
    retry: (n, e) => (e as { status?: number }).status !== 404 && n < 2,
    queryFn: async () => {
      if (!IS_DEMO) return chamarPublica(slug);
      const d = demoPublica(slug);
      if (!d) throw Object.assign(new Error('Link inválido ou desativado.'), { status: 404 });
      return d;
    },
  });
}

export interface PedidoMarcar { data: string; hora: string; itens: Item[]; contato: string; email: string; trocar: string | null }

export function useMarcar(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PedidoMarcar) => {
      if (!IS_DEMO) return chamarPublica(slug, { acao: 'marcar', ...p });
      demoMarcar(slug, p);
      return demoPublica(slug)!;
    },
    onSuccess: (d) => qc.setQueryData(k.publica(slug), d),
    // Recusa quase sempre é horário recém-ocupado: recarrega para ele ficar rosa.
    onError: () => qc.invalidateQueries({ queryKey: k.publica(slug) }),
  });
}
export function useCancelar(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!IS_DEMO) return chamarPublica(slug, { acao: 'cancelar', id });
      demoCancelar(id);
      return demoPublica(slug)!;
    },
    onSuccess: (d) => qc.setQueryData(k.publica(slug), d),
  });
}

// ---------- Painel da equipe ----------
async function funcao<T>(nome: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(nome, { body });
  if (error) {
    const j = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(j?.error ?? j?.erro ?? error.message);
  }
  return data as T;
}
/** WhatsApp da equipe + Google. A marcação já está salva: falha aqui não desfaz nada. */
async function propagar() {
  if (IS_DEMO) return;
  await Promise.allSettled([funcao('agenda-avisos', { acao: 'enviar' }), funcao('agenda-google', { acao: 'sincronizar', maxIdade: 60 })]);
}

export interface DadosMes { marcacoes: Marcacao[]; bloqueios: Bloqueio[]; google: EventoGoogle[]; feitos: Feito[] }

export function useMes(mes: string, de: string, ate: string) {
  return useQuery({
    queryKey: k.mes(mes),
    refetchInterval: ATUALIZAR_MS,
    placeholderData: (antes: DadosMes | undefined) => antes,
    queryFn: async (): Promise<DadosMes> => {
      if (IS_DEMO) {
        return structuredClone({
          marcacoes: demo.marcacoes.filter((m) => m.mes === mes && m.status !== 'cancelada'), bloqueios: demo.bloqueios,
          google: demo.google.filter((g) => g.inicio.slice(0, 10) <= ate && g.fim.slice(0, 10) >= de), feitos: demo.feitos.filter((f) => f.mes === mes),
        });
      }
      const [m, b, g, f] = await Promise.all([
        db.from('visitas_marcacoes').select('*').eq('mes', mes).neq('status', 'cancelada').order('data').order('hora'),
        db.from('visitas_bloqueios').select('id, data, hora, motivo').gte('data', de).lte('data', ate),
        db.from('visitas_google_eventos').select('*').lte('inicio', `${ate}T23:59:59`).gte('fim', `${de}T00:00:00`),
        db.from('visitas_checklist').select('cliente_id, mes, item').eq('mes', mes),
      ]);
      return { marcacoes: ok(m), bloqueios: ok(b), google: ok(g), feitos: ok(f) };
    },
  });
}

export function useClientesAgenda() {
  return useQuery({
    queryKey: k.clientes,
    queryFn: async (): Promise<ClienteAgenda[]> => {
      if (IS_DEMO) return structuredClone(demo.clientes).sort((a, b) => a.nome.localeCompare(b.nome));
      const linhas = ok<Record<string, never>[]>(await db.from('visitas_clientes')
        .select('slug, participa, itens, gravacoes_mes, email, clientes!inner(id, nome, logo_url, servicos, status, whatsapp_chat_id)').neq('clientes.status', 'inativo'));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return linhas.map(({ clientes: c, ...v }: any) => ({ ...v, id: c.id, nome: c.nome.trim(), logo_url: c.logo_url, servicos: c.servicos ?? [], tem_grupo: !!c.whatsapp_chat_id }))
        .sort((a: ClienteAgenda, b: ClienteAgenda) => a.nome.localeCompare(b.nome));
    },
  });
}

export function useConfig() {
  return useQuery({
    queryKey: k.config,
    queryFn: async (): Promise<Config> => (IS_DEMO ? structuredClone(demo.config) : ok<Config>(await db.from('visitas_config').select('*').eq('id', true).single())),
  });
}

/** Avisos do WhatsApp que não saíram nos últimos 3 dias. */
export function useAvisosFalhos() {
  return useQuery({
    queryKey: k.avisos,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AvisoFalho[]> => (IS_DEMO ? [] : ok(await db.from('visitas_avisos').select('id, status, erro')
      .in('status', ['erro', 'sem_grupo']).gte('created_at', new Date(Date.now() - 3 * 864e5).toISOString()))),
  });
}

function useAcao<P>(fn: (p: P) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries({ queryKey: k.tudo }) });
}

export const useSalvarMarcacao = () => useAcao(async (p: { id?: string; dados: Partial<Marcacao> }) => {
  if (IS_DEMO) return demoSalvarMarcacao(p.id, p.dados);
  const t = db.from('visitas_marcacoes');
  // mes é recalculado pelo gatilho a partir da data; vai preenchido porque a coluna é obrigatória.
  ok(p.id ? await t.update(p.dados).eq('id', p.id) : await t.insert({ ...p.dados, mes: p.dados.data, origem: 'equipe' }));
  void propagar();
});
export const useBloquear = () => useAcao(async (p: { data: string; hora: string | null; motivo?: string | null }) => {
  if (IS_DEMO) return demoBloquear(p.data, p.hora, p.motivo ?? null);
  return ok(await db.from('visitas_bloqueios').insert({ data: p.data, hora: p.hora, motivo: p.motivo ?? null }));
});
export const useDesbloquear = () => useAcao(async (id: string) => {
  if (IS_DEMO) { demo.bloqueios = demo.bloqueios.filter((b) => b.id !== id); return; }
  return ok(await db.from('visitas_bloqueios').delete().eq('id', id));
});
export const useMarcarFeito = () => useAcao(async (p: { cliente_id: string; mes: string; item: Item; feito: boolean }) => {
  if (IS_DEMO) return demoFeito(p.cliente_id, p.mes, p.item, p.feito);
  const t = db.from('visitas_checklist');
  return ok(p.feito
    ? await t.upsert({ cliente_id: p.cliente_id, mes: p.mes, item: p.item }, { onConflict: 'cliente_id,mes,item', ignoreDuplicates: true })
    : await t.delete().eq('cliente_id', p.cliente_id).eq('mes', p.mes).eq('item', p.item));
});
export const useSalvarCliente = () => useAcao(async (p: { id: string; dados: Partial<Pick<ClienteAgenda, 'participa' | 'itens' | 'gravacoes_mes' | 'slug'>> }) => {
  if (IS_DEMO) { Object.assign(demo.clientes.find((c) => c.id === p.id)!, p.dados); return; }
  return ok(await db.from('visitas_clientes').update(p.dados).eq('cliente_id', p.id));
});
export const useSalvarConfig = () => useAcao(async (dados: Partial<Config>) => {
  if (IS_DEMO) { Object.assign(demo.config, dados); return; }
  return ok(await db.from('visitas_config').update({ ...dados, updated_at: new Date().toISOString() }).eq('id', true));
});
export const useReenviarAvisos = () => useAcao<void>(() => funcao<{ enviados: number; falhas: number }>('agenda-avisos', { acao: 'enviar', reenviar: true }));
export const useTestarGrupo = () => useAcao<void>(() => (IS_DEMO ? Promise.resolve() : funcao('agenda-avisos', { acao: 'testar' })));
export const useMandarLink = () => useAcao((p: { cliente_id: string; texto: string }) => (IS_DEMO ? Promise.resolve() : funcao('enviar-aviso-whatsapp', p)));

export function useGrupos() {
  return useQuery({
    queryKey: k.grupos,
    queryFn: async (): Promise<{ chat_id: string; nome_grupo: string | null }[]> => (IS_DEMO
      ? [{ chat_id: 'demo-agenda-group', nome_grupo: 'Startip | Agenda' }]
      : ok(await db.from('alertas_grupos').select('chat_id, nome_grupo').eq('tipo', 'grupo').like('chat_id', '%-group').order('nome_grupo'))),
  });
}
export const useBuscarGrupos = () => useAcao<void>(() => (IS_DEMO ? Promise.resolve() : funcao('alertas-api', { acao: 'sincronizar_grupos' })));

export function useGoogle() {
  return useQuery({
    queryKey: k.google,
    queryFn: async (): Promise<GoogleStatus> => (IS_DEMO ? { configurado: false, conectado: false, redirect: 'https://…/functions/v1/agenda-google' } : funcao('agenda-google', { acao: 'status' })),
  });
}
export const useSincronizar = () => useAcao((p: { maxIdade: number }) => (IS_DEMO ? Promise.resolve() : funcao('agenda-google', { acao: 'sincronizar', ...p })));
export const useConfigurarGoogle = () => useAcao((p: { destino: string; leitura: string[] }) => funcao('agenda-google', { acao: 'configurar', ...p }));
export const useDesconectarGoogle = () => useAcao<void>(() => funcao('agenda-google', { acao: 'desconectar' }));
export const useConectarGoogle = () => useMutation({
  mutationFn: async () => { window.location.href = (await funcao<{ url: string }>('agenda-google', { acao: 'conectar', voltar: window.location.origin })).url; },
});

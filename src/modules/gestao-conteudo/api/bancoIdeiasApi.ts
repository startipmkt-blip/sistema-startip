import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { useAuth } from '@/shared/auth/AuthProvider';
import type { ConteudoTipo } from '@/modules/conteudo/types';
import type { CriativoAnexo } from '@/modules/ideias/criativos/types';
import type { DesignerTipo } from '@/modules/designer/api/demandasApi';
import { demoIdeias, demoInserirIdeia } from '@/modules/gestao-conteudo/api/ideiasApi';
import { briefingDaIdeia } from '@/modules/gestao-conteudo/api/enviarParaDesigner';
import type { Ideia } from '@/modules/gestao-conteudo/types';

export interface IdeiaBanco {
  id: string;
  cliente_id: string;
  titulo: string;
  descricao: string;
  formato: ConteudoTipo;
  anexos: CriativoAnexo[];
  usada_em: string | null;
  usada_semana: string | null;
  created_at: string;
  /** O que a ideia tinha na linha editorial além de título, descrição e formato (migration 0097). */
  dados?: Partial<Pick<Ideia, 'como_aplicar' | 'info_designer' | 'cenas' | 'pilar_id' | 'plataformas' | 'funil' | 'inspiracao_id'>> & { mes_origem?: string };
}

const demoBanco: IdeiaBanco[] = [];

export type IdeiaBancoForm = Pick<IdeiaBanco, 'titulo' | 'descricao' | 'formato' | 'anexos'>;

// A tabela ainda não está no tipo gerado do Supabase (database.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tabela = () => (supabase as any).from('ideias_banco');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tabelaDesigner = () => (supabase as any).from('designer_demandas');

const KEY = ['gestao-conteudo', 'banco'] as const;

export function useBancoIdeias(clienteId: string) {
  return useQuery({
    queryKey: [...KEY, clienteId] as const,
    queryFn: async (): Promise<IdeiaBanco[]> => {
      if (IS_DEMO) return demoBanco.filter((i) => i.cliente_id === clienteId).map((i) => ({ ...i }));
      const { data, error } = await tabela()
        .select('*')
        .eq('cliente_id', clienteId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as IdeiaBanco[];
    },
  });
}

export function useSalvarIdeiaBanco() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id?: string; clienteId: string; dados: IdeiaBancoForm }) => {
      if (IS_DEMO) return;
      if (p.id) {
        const { error } = await tabela().update(p.dados).eq('id', p.id);
        if (error) throw error;
      } else {
        const { error } = await tabela().insert({ ...p.dados, cliente_id: p.clienteId });
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useExcluirIdeiaBanco() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (IS_DEMO) return;
      const { error } = await tabela().delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

const tipoDesigner = (f: ConteudoTipo): DesignerTipo =>
  (f === 'reels' ? 'reels' : f === 'carrossel' ? 'carrossel' : 'post');

/** Copia os anexos no storage: apagar a demanda depois não pode levar embora os arquivos da ideia. */
async function copiarAnexos(anexos: CriativoAnexo[]): Promise<CriativoAnexo[]> {
  if (IS_DEMO) return anexos;
  const copias: CriativoAnexo[] = [];
  for (const a of anexos) {
    const nome = a.path.split('/').pop() ?? a.name;
    const novoPath = `_/${crypto.randomUUID()}-${nome.replace(/^[0-9a-f-]{36}-/, '')}`;
    const { error } = await supabase.storage.from('anexos-internos').copy(a.path, novoPath);
    if (error) throw error;
    copias.push({ ...a, path: novoPath });
  }
  return copias;
}

/**
 * Aplica a ideia numa semana: cria a demanda "A fazer" no Designer (na semana escolhida)
 * e marca a ideia como usada.
 */
export function useAplicarIdeiaBanco() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  return useMutation({
    mutationFn: async (p: { ideia: IdeiaBanco; semanaIni: string }) => {
      if (IS_DEMO) return;
      const anexos = await copiarAnexos(p.ideia.anexos ?? []);
      const { error } = await tabelaDesigner().insert({
        cliente_id: p.ideia.cliente_id,
        titulo: p.ideia.titulo,
        briefing: briefingDaIdeia({
          descricao: p.ideia.descricao, como_aplicar: p.ideia.dados?.como_aplicar ?? '', info_designer: p.ideia.dados?.info_designer ?? '', cenas: p.ideia.dados?.cenas ?? [],
        }) || null,
        tipo: tipoDesigner(p.ideia.formato),
        status: 'a_fazer',
        origem: 'manual',
        semana_ref: p.semanaIni,
        anexos,
        criado_por: profile?.id ?? null,
      });
      if (error) throw error;
      const { error: eUp } = await tabela()
        .update({ usada_em: new Date().toISOString(), usada_semana: p.semanaIni })
        .eq('id', p.ideia.id);
      if (eUp) throw eUp;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY });
      qc.invalidateQueries({ queryKey: ['designer'] });
    },
  });
}

/** Marca como "já usada" (vai para a sub-aba de usadas) ou devolve para o banco. */
export function useMarcarIdeiaUsada() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; usada: boolean }) => {
      if (IS_DEMO) return;
      const { error } = await tabela()
        .update({ usada_em: p.usada ? new Date().toISOString() : null, usada_semana: null })
        .eq('id', p.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** Tira da linha editorial e guarda no banco de ideias do cliente, sem perder o conteúdo. */
export function useGuardarNoBanco() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ideia: Ideia) => {
      if (IS_DEMO) {
        demoBanco.unshift({
          id: crypto.randomUUID(), cliente_id: ideia.cliente_id, titulo: ideia.titulo, descricao: ideia.descricao,
          formato: ideia.formato, anexos: [], usada_em: null, usada_semana: null, created_at: new Date().toISOString(),
          dados: {
            como_aplicar: ideia.como_aplicar, info_designer: ideia.info_designer, cenas: ideia.cenas, pilar_id: ideia.pilar_id,
            plataformas: ideia.plataformas, funil: ideia.funil, inspiracao_id: ideia.inspiracao_id,
            mes_origem: ideia.mes_referencia,
          },
        });
        const k = demoIdeias.findIndex((x) => x.id === ideia.id);
        if (k >= 0) demoIdeias.splice(k, 1);
        return;
      }
      const { error } = await (supabase as any).rpc('guardar_ideia_no_banco', { p_ideia: ideia.id }); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (error) throw error;
    },
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: KEY }),
      qc.invalidateQueries({ queryKey: ['gestao-conteudo', 'ideias'] }),
    ]),
  });
}

/** Texto do aviso antes de guardar: diz o que continua existindo fora da linha editorial. */
export function perguntaGuardar(ideia: Ideia, noDesigner: boolean): string {
  const partes = [`Guardar "${ideia.titulo}" no banco de ideias? Ela sai da linha editorial e pode ser usada depois.`];
  if (ideia.status !== 'rascunho') partes.push('Ela também sai da página de aprovação do cliente.');
  if (noDesigner) partes.push('A demanda que já está com o designer continua lá.');
  return partes.join(' ');
}

/** Aplica a ideia direto nas ideias do mês (rascunho, pronta para enviar à aprovação do cliente). */
export function useAplicarIdeiaNoMes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { ideia: IdeiaBanco; mes: string; semana: number; semanaIni: string }) => {
      const { mes_origem: _origem, ...extras } = p.ideia.dados ?? {};
      const base = { titulo: p.ideia.titulo, descricao: p.ideia.descricao, formato: p.ideia.formato, semana: p.semana };
      if (IS_DEMO) {
        demoInserirIdeia({ clienteId: p.ideia.cliente_id, mes: p.mes, dados: { ...base, ...extras, dia_postagem: null } });
        const guardada = demoBanco.find((x) => x.id === p.ideia.id);
        if (guardada) Object.assign(guardada, { usada_em: new Date().toISOString(), usada_semana: p.semanaIni });
        return;
      }
      const linha = { ...base, ...extras, cliente_id: p.ideia.cliente_id, mes_referencia: p.mes, status: 'rascunho' };
      const inserir = (dados: object) => (supabase as any).from('ideias_conteudo').insert(dados); // eslint-disable-line @typescript-eslint/no-explicit-any
      let { error } = await inserir(linha);
      // Pilar ou inspiração apagados depois de a ideia ser guardada: entra sem o vínculo.
      if (error?.code === '23503') ({ error } = await inserir({ ...linha, pilar_id: null, inspiracao_id: null }));
      if (error) throw error;
      const { error: eUp } = await tabela()
        .update({ usada_em: new Date().toISOString(), usada_semana: p.semanaIni })
        .eq('id', p.ideia.id);
      if (eUp) throw eUp;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo', 'ideias'] });
    },
  });
}

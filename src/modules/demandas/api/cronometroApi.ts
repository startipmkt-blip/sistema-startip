import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import type { TempoDemanda } from '@/modules/designer/api/demandasApi';

// Quem pode tocar uma demanda. Os nomes precisam bater com `usuarios.nome` do cronômetro.
export const TOCADORES = ['Dhomini', 'Iuri', 'Gabriel'] as const;
export type Tocador = (typeof TOCADORES)[number];

// O cronômetro vive no mesmo Supabase, mas as tabelas dele não estão no tipo gerado do banco.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// `demanda_id` = demandas gerais; `designer_demanda_id` = kanban do Designer.
type FiltroRegistro = { demanda_id: string } | { designer_demanda_id: string };

// Mesma conta do Timer do cronômetro: tempo total menos o tempo pausado.
async function fecharRegistrosAbertos(filtro: FiltroRegistro): Promise<void> {
  let q = db
    .from('registros_tempo')
    .select('id, inicio, pausado, inicio_pausa, tempo_pausado_total')
    .is('fim', null);
  const [coluna, valor] = Object.entries(filtro)[0];
  q = q.eq(coluna, valor);
  const { data, error } = await q;
  if (error) throw error;

  const fim = new Date();
  for (const r of data ?? []) {
    let pausado: number = r.tempo_pausado_total ?? 0;
    if (r.pausado && r.inicio_pausa) {
      pausado += Math.floor((fim.getTime() - new Date(r.inicio_pausa).getTime()) / 1000);
    }
    const bruto = Math.floor((fim.getTime() - new Date(r.inicio).getTime()) / 1000);
    const { error: upErr } = await db
      .from('registros_tempo')
      .update({
        fim: fim.toISOString(),
        duracao_segundos: Math.max(bruto - pausado, 0),
        pausado: false,
        inicio_pausa: null,
        tempo_pausado_total: pausado,
      })
      .eq('id', r.id);
    if (upErr) throw upErr;
  }
}

// Marca, na descrição do registro, que aquela sessão foi um retrabalho.
export const MARCA_ALTERACAO = 'Alteração: ';

export type OrigemDemanda = 'demanda_id' | 'designer_demanda_id';

export async function iniciarTimerDemanda(
  demanda: { id: string; titulo: string },
  tocador: Tocador,
  origem: OrigemDemanda = 'demanda_id',
  alteracao = false,
): Promise<void> {
  if (IS_DEMO) return;

  const { data: usuario, error: uErr } = await db
    .from('usuarios')
    .select('id')
    .eq('nome', tocador)
    .maybeSingle();
  if (uErr) throw uErr;
  if (!usuario) throw new Error(`"${tocador}" não está cadastrado no cronômetro.`);

  // Uma pessoa pode tocar várias demandas ao mesmo tempo (ex.: o Claude faz um carrossel
  // enquanto o designer edita um vídeo): só encerra timer aberto DESTA demanda, nunca o das outras.
  await fecharRegistrosAbertos({ [origem]: demanda.id } as FiltroRegistro);

  // Tipo de tarefa = título da demanda (cria se ainda não existir).
  const titulo = demanda.titulo.trim();
  const { data: tipo, error: tErr } = await db
    .from('tipos_tarefa')
    .upsert({ nome: titulo }, { onConflict: 'nome' })
    .select('id')
    .single();
  if (tErr) throw tErr;

  const { error } = await db.from('registros_tempo').insert({
    usuario_id: usuario.id,
    tipo_tarefa_id: tipo.id,
    descricao: alteracao ? `${MARCA_ALTERACAO}${titulo}` : titulo,
    inicio: new Date().toISOString(),
    [origem]: demanda.id,
  });
  if (error) throw error;
}

export async function pararTimerDemanda(
  demandaId: string,
  origem: OrigemDemanda = 'demanda_id',
): Promise<void> {
  if (IS_DEMO) return;
  await fecharRegistrosAbertos({ [origem]: demandaId } as FiltroRegistro);
}

// Mapa demanda_id -> tempo gasto (registros fechados) + registro aberto, se houver.
export function useTempoDemandas() {
  return useQuery({
    queryKey: ['cronometro', 'ativos'],
    queryFn: async (): Promise<Record<string, TempoDemanda>> => {
      if (IS_DEMO) return {};
      const { data, error } = await db
        .from('registros_tempo')
        .select('demanda_id, inicio, fim, duracao_segundos, pausado, inicio_pausa, tempo_pausado_total, usuarios(nome)')
        .not('demanda_id', 'is', null);
      if (error) throw error;
      const mapa: Record<string, TempoDemanda> = {};
      for (const r of data ?? []) {
        const t = (mapa[r.demanda_id] ??= { segundosFechados: 0, aberto: null });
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

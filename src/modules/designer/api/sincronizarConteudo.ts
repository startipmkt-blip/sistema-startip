import { supabase } from '@/shared/lib/supabaseClient';
import { textoPuro } from '@/shared/ui/texto-rico/regras';
import { LEGENDA_MAXIMA } from '@/modules/gestao-conteudo/types';
import { mesDaSemana, posicaoDaDemanda, semanaDe } from '../lib/periodo';
import type { DesignerStatus, DesignerTipo } from './demandasApi';
import type { ConteudoTipo } from '@/modules/conteudo/types';

// Status do designer que espelham a demanda em gestao-conteudo (editado,
// pronto para o gestor enviar ao cliente). Mover para outro status não
// desfaz o post espelho — o gestor pode já ter mexido nele.
const STATUS_ESPELHO: ReadonlySet<DesignerStatus> = new Set(['aprovacao', 'concluido']);

function formatoDaDemanda(tipo: DesignerTipo): ConteudoTipo {
  if (tipo === 'reels') return 'reels';
  if (tipo === 'carrossel') return 'carrossel';
  return 'estatico';
}

/** Legenda que a social media escreveu no item da linha editorial, já em texto puro. */
async function legendaDaIdeia(ideiaId: string | null): Promise<string> {
  if (!ideiaId) return '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (supabase.from as any)('ideias_conteudo')
    .select('como_aplicar').eq('id', ideiaId).maybeSingle();
  return textoPuro(data?.como_aplicar)
    .replace(/^\s*(copy|legenda)\s*:\s*/i, '') // o rótulo digitado no campo não vai para o Instagram
    .trim()
    .slice(0, LEGENDA_MAXIMA);
}

/**
 * Garante que a demanda tenha um post correspondente em conteudo_aprovacao
 * quando ela está em "aguardando aprovação" ou "concluída". Idempotente:
 * usa designer_demanda_id como chave. Falha silenciosamente — a demanda não
 * deve ser desfeita se o espelho não grudar.
 */
export async function sincronizarGestaoConteudo(demandaId: string): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase.from as any)('designer_demandas')
      .select('id, cliente_id, titulo, descricao, briefing, tipo, categoria, status, prazo, concluido_em, created_at, link_conteudo, semana_ref, ideia_id')
      .eq('id', demandaId)
      .maybeSingle();
    if (error || !data) return;
    if (!data.cliente_id) return;
    if (!STATUS_ESPELHO.has(data.status as DesignerStatus)) return;

    const pos = posicaoDaDemanda({
      status: data.status,
      concluido_em: data.concluido_em,
      prazo: data.prazo,
      created_at: data.created_at,
      semana_ref: data.semana_ref,
    });
    const mes = mesDaSemana(pos.ref);
    const semana = semanaDe(mes, pos.ref).numero;
    const formato = formatoDaDemanda(data.tipo as DesignerTipo);
    const link = ((data.link_conteudo ?? '') as string).trim() || null;
    const categoria = data.categoria === 'criativo' ? 'criativo' : 'organico';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tbl = (supabase.from as any)('conteudo_aprovacao');
    const { data: existente, error: eSel } = await tbl
      .select('id, etapa, legenda')
      .eq('designer_demanda_id', demandaId)
      .maybeSingle();
    if (eSel) return;
    const legenda = await legendaDaIdeia(data.ideia_id);

    if (existente) {
      // Repassa só dados editoriais (a descrição/briefing da demanda é interna e NUNCA vai ao cliente); etapa continua a que o gestor escolheu — exceto peça
      // reprovada pelo cliente e refeita: volta a "editado", pronta para reenviar.
      const refeita = existente.etapa === 'reprovado'
        ? { etapa: 'editado', status: 'pendente', visivel_cliente: false, enviado_em: null, decidido_em: null, justificativa: '', refeito: true }
        : {};
      await tbl
        .update({
          titulo: data.titulo,
          formato,
          mes_referencia: mes,
          semana,
          categoria,
          // Só repassa quando há link: nunca apaga o que o gestor já colou no post.
          ...(link ? { link_drive: link } : {}),
          // Só preenche legenda vazia; em peça já aprovada, mudar a legenda exigiria nova aprovação.
          ...(legenda && !existente.legenda?.trim() && !['aprovado', 'programado', 'publicado'].includes(existente.etapa)
            ? { legenda } : {}),
          ...refeita,
        })
        .eq('id', existente.id);
    } else {
      await tbl.insert({
        cliente_id: data.cliente_id,
        mes_referencia: mes,
        semana,
        categoria,
        titulo: data.titulo,
        descricao: '',
        formato,
        link_drive: link,
        legenda,
        visivel_cliente: false,
        etapa: 'editado',
        status: 'pendente',
        designer_demanda_id: demandaId,
      });
    }
  } catch (e) {
    console.error('Falha ao espelhar demanda em gestao-conteudo:', e);
  }
}

// =============================================================
// _shared/agendaAvisos.ts — avisos da Agenda no WhatsApp (uazapiGO).
// Lê a fila visitas_avisos (migration 0106) e manda para o grupo da equipe.
// =============================================================
// deno-lint-ignore-file no-explicit-any
import { uazEnviarTexto } from './uazapi.ts';

const ITEM: Record<string, string> = {
  relatorio: 'Relatório com resultados',
  gestao: 'Gestão comercial',
  conteudo: 'Gravação de conteúdo',
  criativo: 'Gravação de criativo',
};
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

/** ('2027-01-05', '08:30:00') → "terça-feira, 05/01 às 08:30" */
export function quando(data: string, hora: string): string {
  const [a, m, d] = data.split('-').map(Number);
  return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]}, ${data.slice(8, 10)}/${data.slice(5, 7)} às ${hora.slice(0, 5)}`;
}

const TITULO: Record<string, string> = {
  marcou: '🟢 *Novo horário marcado*',
  remarcou: '🔁 *Horário remarcado*',
  cancelou: '🔴 *Horário cancelado*',
};

export function textoEquipe(a: any): string {
  const linhas = [
    TITULO[a.evento],
    '',
    `*Cliente:* ${a.cliente}`,
    `*O quê:* ${(a.itens ?? []).map((i: string) => ITEM[i] ?? i).join(' + ')}`,
    `*Quando:* ${quando(a.data, a.hora)}`,
  ];
  if (a.quando_anterior) {
    const [d, h] = String(a.quando_anterior).split(/[T ]/);
    linhas.push(`*Antes era:* ${quando(d, h)}`);
  }
  if (a.contato) linhas.push(`*Quem marcou:* ${a.contato}`);
  if (a.origem === 'equipe') linhas.push('_Marcado pela equipe_');
  if (a.evento !== 'cancelou' && a.tipo === 'reuniao' && !a.modalidade) linhas.push('', '👉 Definir se vai ser online ou presencial.');
  return linhas.join('\n');
}

export function textoCliente(a: any, horas: number): string {
  if (a.evento === 'cancelou') return `Seu horário de ${quando(a.data, a.hora)} com a Startip foi cancelado.`;
  return [
    `✅ *Seu horário foi ${a.evento === 'remarcou' ? 'remarcado' : 'confirmado'}*`,
    '',
    quando(a.data, a.hora),
    (a.itens ?? []).map((i: string) => ITEM[i] ?? i).join(' + '),
    '',
    `Se não conseguir comparecer, avise com no mínimo ${horas} horas de antecedência. Sem o aviso, a remarcação segue os horários disponíveis na agenda da Startip.`,
  ].join('\n');
}

/** Envia os avisos em aberto. `comErro` também tenta de novo os que falharam. Nunca lança. */
export async function enviarAvisos(sb: any, opts: { marcacaoId?: string | null; comErro?: boolean } = {}): Promise<{ enviados: number; falhas: number }> {
  const saida = { enviados: 0, falhas: 0 };
  try {
    const { data: cfg } = await sb.from('visitas_config').select('grupo_chat_id, avisar_cliente, antecedencia_horas').eq('id', true).maybeSingle();
    const { data: avisos, error } = await sb.rpc('visitas_reivindicar_avisos', { p_marcacao: opts.marcacaoId ?? null, p_com_erro: opts.comErro ?? false });
    if (error) { console.error('agenda: fila de avisos', error.message); return saida; }
    for (const a of avisos ?? []) {
      const r = cfg?.grupo_chat_id
        ? await uazEnviarTexto(cfg.grupo_chat_id, textoEquipe(a))
        : { ok: false, erro: 'Grupo da agenda ainda não escolhido' };
      const status = r.ok ? 'enviado' : cfg?.grupo_chat_id ? 'erro' : 'sem_grupo';
      await sb.from('visitas_avisos').update({ status, erro: r.ok ? null : r.erro, updated_at: new Date().toISOString() }).eq('id', a.aviso_id);
      if (r.ok) saida.enviados++; else saida.falhas++;
      // No reenvio só vai o aviso da equipe: o cliente pode já ter recebido o dele.
      if (cfg?.avisar_cliente && a.chat_cliente && !opts.comErro) {
        const c = await uazEnviarTexto(a.chat_cliente, textoCliente(a, cfg.antecedencia_horas));
        if (!c.ok) console.error('agenda: aviso ao cliente falhou', c.erro);
      }
    }
  } catch (e) {
    console.error('agenda: envio de avisos', String((e as Error)?.message ?? e));
  }
  return saida;
}

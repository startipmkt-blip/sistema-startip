import type { RegistroRevisao } from '@/modules/gestao-conteudo/api/revisaoApi';
import type { Ideia } from '@/modules/gestao-conteudo/types';

export interface LinhaCliente { clienteId: string; revisadas: number; alteracoes: number; reprovadas: number }

export interface Qualidade {
  revisadas: number;
  /** Aprovadas ou reprovadas: base do percentual de primeira. */
  decididas: number;
  dePrimeira: number;
  alteracoes: number;
  reprovadas: number;
  horasAjuste: number | null;
  motivos: [string, number][];
  porCliente: LinhaCliente[];
}

/** Só conta ideia com histórico: as aprovadas antes da revisão existir inflariam o "de primeira". */
export function calcularQualidade(ideias: Ideia[], historico: RegistroRevisao[]): Qualidade {
  const porIdeia = new Map<string, RegistroRevisao[]>();
  for (const h of historico) porIdeia.set(h.ideia_id, [...(porIdeia.get(h.ideia_id) ?? []), h]);

  const motivos = new Map<string, number>();
  const clientes = new Map<string, LinhaCliente>();
  const tempos: number[] = [];
  const r = { revisadas: 0, decididas: 0, dePrimeira: 0, alteracoes: 0, reprovadas: 0 };

  for (const ideia of ideias) {
    const registros = [...(porIdeia.get(ideia.id) ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (registros.length === 0) continue;
    const linha = clientes.get(ideia.cliente_id) ?? { clienteId: ideia.cliente_id, revisadas: 0, alteracoes: 0, reprovadas: 0 };
    clientes.set(ideia.cliente_id, linha);
    r.revisadas += 1;
    linha.revisadas += 1;

    let devolvida = false;
    let pedidaEm: number | null = null;
    for (const h of registros) {
      if (h.acao === 'alteracao' || h.acao === 'reprovada') {
        devolvida = true;
        for (const m of h.motivos) motivos.set(m, (motivos.get(m) ?? 0) + 1);
      }
      if (h.acao === 'alteracao') {
        r.alteracoes += 1;
        linha.alteracoes += 1;
        pedidaEm = Date.parse(h.created_at);
      }
      if (h.acao === 'ajustada' && pedidaEm !== null) {
        tempos.push((Date.parse(h.created_at) - pedidaEm) / 3_600_000);
        pedidaEm = null;
      }
    }
    if (ideia.revisao === 'reprovada') { r.reprovadas += 1; linha.reprovadas += 1; }
    if (ideia.revisao === 'reprovada' || ideia.revisao === 'aprovada') r.decididas += 1;
    if (ideia.revisao === 'aprovada' && !devolvida) r.dePrimeira += 1;
  }

  return {
    ...r,
    horasAjuste: tempos.length ? tempos.reduce((a, b) => a + b, 0) / tempos.length : null,
    motivos: [...motivos].sort((a, b) => b[1] - a[1]),
    porCliente: [...clientes.values()].sort((a, b) => (b.alteracoes + b.reprovadas) - (a.alteracoes + a.reprovadas)),
  };
}

import { useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Spinner } from '@/shared/ui/Spinner';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { toast } from '@/shared/ui/Toast';
import { useAuth } from '@/shared/auth/AuthProvider';
import { useIdeiasDoMes } from '@/modules/gestao-conteudo/api/ideiasApi';
import { useIdeiasNoDesigner } from '@/modules/gestao-conteudo/api/enviarParaDesigner';
import {
  atrasado, dataCurta, situacaoMeta, useEnviarDevolutiva, useMetas, usePendencias, useResponsavelIdeias,
} from '@/modules/gestao-conteudo/api/revisaoApi';
import { REVISAO, SEMANA_EXTRA, mesLabel, type Ideia } from '@/modules/gestao-conteudo/types';
import { TIPO_LABEL } from '@/modules/conteudo/types';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';
import { RevisaoModal } from './RevisaoModal';
import { PedidoRevisao } from './PedidoRevisao';

type Aba = 'ajustar' | 'revisar' | 'criar' | 'aprovadas';

interface Props {
  clientes: ClienteGestao[];
  mes: string;
  onCliente: (id: string) => void;
}

/** Todas as demandas de ideias, de todos os clientes, num lugar só. */
export function FilaDemandas({ clientes, mes, onCliente }: Props) {
  const { isAdmin } = useAuth();
  const pendenciasQ = usePendencias();
  const doMes = useIdeiasDoMes(mes).data ?? [];
  const metas = useMetas(mes).data;
  const responsavel = useResponsavelIdeias().data || 'a responsável';
  const devolutiva = useEnviarDevolutiva();
  const [aba, setAba] = useState<Aba>(isAdmin ? 'revisar' : 'ajustar');
  const [filtro, setFiltro] = useState('');
  const [revisando, setRevisando] = useState<{ fila: string[]; inicio: number } | null>(null);

  const nomes = new Map(clientes.map((c) => [c.id, c.nome]));
  const nomeCliente = (id: string) => nomes.get(id) ?? 'Cliente';

  const p = pendenciasQ.data;
  const aprovadas = doMes.filter((i) => i.revisao === 'aprovada');
  const noDesigner = useIdeiasNoDesigner(aprovadas.map((i) => i.id)).data;
  const aCriar = clientes
    .map((c) => ({ cliente: c, s: situacaoMeta(c.id, doMes, metas) }))
    .filter((x) => x.s.faltam > 0)
    .sort((a, b) => (a.s.prazo ?? '9999').localeCompare(b.s.prazo ?? '9999'));

  const semAviso = (p?.paraAjustar ?? []).filter((i) => !i.devolutiva_em);

  async function enviarDevolutiva() {
    if (!(await confirmar(`Enviar a devolutiva de ${semAviso.length} ideia(s) no grupo de ideias, mencionando ${responsavel}?`))) return;
    devolutiva.mutate(undefined, {
      onSuccess: (n) => toast(`Devolutiva de ${n} ideia(s) enviada no grupo.`, 'sucesso'),
      onError: (e) => toast((e as Error).message, 'erro'),
    });
  }

  const listas: Record<Exclude<Aba, 'criar'>, Ideia[]> = {
    ajustar: p?.paraAjustar ?? [],
    revisar: p?.paraRevisar ?? [],
    aprovadas,
  };
  const lista = aba === 'criar' ? [] : listas[aba].filter((i) => !filtro || i.cliente_id === filtro);
  const atrasadas = (p?.paraAjustar ?? []).filter((i) => atrasado(i.revisao_prazo)).length;

  const abas: { id: Aba; label: string; n: number; alerta?: number }[] = [
    { id: 'ajustar', label: 'Para ajustar', n: listas.ajustar.length, alerta: atrasadas },
    { id: 'revisar', label: 'Para revisar', n: listas.revisar.length },
    { id: 'criar', label: 'A criar', n: aCriar.reduce((t, x) => t + x.s.faltam, 0), alerta: aCriar.filter((x) => x.s.atrasada).length },
    { id: 'aprovadas', label: 'Aprovadas no mês', n: aprovadas.length },
  ];

  if (pendenciasQ.isLoading) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (pendenciasQ.error) return <Card className="p-4 text-sm text-red-300">Erro ao carregar as demandas: {(pendenciasQ.error as Error).message}</Card>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {abas.map((a) => (
          <button
            key={a.id} type="button" aria-pressed={aba === a.id} onClick={() => setAba(a.id)}
            className={`rounded-xl border p-3 text-left transition-colors ${aba === a.id ? 'border-brand-400/70 bg-brand-500/15' : 'border-white/10 bg-white/[0.03] hover:border-white/25'}`}
          >
            <div className="text-xs text-slate-400">{a.label}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-white">{a.n}</span>
              {!!a.alerta && <span className="text-xs font-semibold text-red-300">{a.alerta} atrasado(s)</span>}
            </div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {aba !== 'criar' && (
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar por cliente" className="glass-field px-3 py-1.5 text-sm">
            <option value="">Todos os clientes</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        )}
        <span className="text-xs text-slate-400">
          {aba === 'ajustar' || aba === 'revisar' ? 'De todos os meses.' : `Referente a ${mesLabel(mes)}.`}
        </span>
        <div className="ml-auto flex gap-2">
          {isAdmin && aba !== 'criar' && lista.length > 0 && aba === 'revisar' && (
            <Button size="sm" onClick={() => setRevisando({ fila: lista.map((i) => i.id), inicio: 0 })}>
              <GlassIcon name="eye" className="h-4 w-4" /> Revisar em sequência ({lista.length})
            </Button>
          )}
          {isAdmin && (
            <Button size="sm" variant="secondary" onClick={() => void enviarDevolutiva()} disabled={semAviso.length === 0 || devolutiva.isPending}
              title="Uma única mensagem no grupo Startip - Ideias de Conteúdo">
              <GlassIcon name="send" className="h-4 w-4" /> {devolutiva.isPending ? 'Enviando…' : `Enviar devolutiva para ${responsavel} (${semAviso.length})`}
            </Button>
          )}
        </div>
      </div>

      {aba === 'criar' ? (
        aCriar.length === 0 ? (
          <Card className="p-8 text-center text-sm text-slate-400">
            Nada a criar em {mesLabel(mes)}. As metas por cliente são definidas em <strong>Clientes e metas</strong>.
          </Card>
        ) : (
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {aCriar.map(({ cliente, s }) => (
              <button key={cliente.id} type="button" onClick={() => onCliente(cliente.id)} className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left hover:border-brand-400">
                <div className="text-sm font-semibold text-slate-100">{cliente.nome}</div>
                <div className="text-xs text-slate-300">Faltam {s.faltam} · {s.criadas} de {s.meta} criadas</div>
                {s.prazo && <div className={`text-xs font-semibold ${s.atrasada ? 'text-red-300' : 'text-slate-400'}`}>{s.atrasada ? 'Atrasado · era até ' : 'Entregar até '}{dataCurta(s.prazo)}</div>}
              </button>
            ))}
          </div>
        )
      ) : lista.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-400">
          {aba === 'ajustar' ? 'Nada para ajustar.' : aba === 'revisar' ? 'Nada esperando revisão.' : `Nenhuma ideia aprovada em ${mesLabel(mes)}.`}
        </Card>
      ) : (
        <ul className="space-y-2">
          {lista.map((i, n) => (
            <li key={i.id}>
              <button
                type="button" onClick={() => setRevisando({ fila: lista.map((x) => x.id), inicio: n })}
                className={`w-full rounded-xl border bg-white/[0.03] p-3 text-left hover:border-brand-400 ${aba === 'ajustar' && atrasado(i.revisao_prazo) ? 'border-red-500/50' : 'border-white/10'}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={REVISAO[i.revisao].tone}>{REVISAO[i.revisao].label}</Badge>
                  <span className="text-xs font-semibold text-slate-300">{nomeCliente(i.cliente_id)}</span>
                  <span className="text-xs text-slate-400">
                    {TIPO_LABEL[i.formato]} · {mesLabel(i.mes_referencia)} · {i.semana === SEMANA_EXTRA ? 'extra' : `semana ${i.semana}`}
                  </span>
                  {noDesigner?.has(i.id) && <span className="text-xs font-semibold text-pink-300">No designer</span>}
                  {aba === 'ajustar' && isAdmin && (
                    <span className="ml-auto text-xs text-slate-400">{i.devolutiva_em ? 'Avisada no grupo' : 'Ainda não avisada'}</span>
                  )}
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-100">{i.titulo}</div>
                <div className="mt-1.5 empty:hidden"><PedidoRevisao ideia={i} compacto /></div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {revisando && <RevisaoModal {...revisando} nomeCliente={nomeCliente} onClose={() => setRevisando(null)} />}
    </div>
  );
}

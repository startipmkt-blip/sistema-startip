import { useEffect, useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Spinner } from '@/shared/ui/Spinner';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { toast } from '@/shared/ui/Toast';
import { useAuth } from '@/shared/auth/AuthProvider';
import { textoPuro } from '@/shared/ui/texto-rico/regras';
import { pilaresEditoriais } from '@/modules/gestao-conteudo/api/pilaresApi';
import { useExcluirIdeia } from '@/modules/gestao-conteudo/api/ideiasApi';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { perguntaGuardar, useGuardarNoBanco } from '@/modules/gestao-conteudo/api/bancoIdeiasApi';
import { useEnviarParaDesigner, useIdeiasNoDesigner } from '@/modules/gestao-conteudo/api/enviarParaDesigner';
import {
  atrasado, dataCurta, diasUteisAFrente, useHistorico, useIdeia, usePendencias, useRevisar,
} from '@/modules/gestao-conteudo/api/revisaoApi';
import { MOTIVOS_REVISAO, REVISAO, SEMANA_EXTRA, mesLabel } from '@/modules/gestao-conteudo/types';
import { TIPO_LABEL } from '@/modules/conteudo/types';
import { IdeiaFormModal } from '../IdeiaFormModal';
import { PedidoRevisao } from './PedidoRevisao';

interface Props {
  /** Ids na ordem em que serão revisados. */
  fila: string[];
  inicio?: number;
  nomeCliente: (clienteId: string) => string;
  onClose: () => void;
}

/** Ver a ideia inteira e decidir (sócios) ou ajustar e reenviar (quem criou). */
export function RevisaoModal({ fila, inicio = 0, nomeCliente, onClose }: Props) {
  // Cópia: a fila de origem encolhe a cada decisão e a sequência não pode pular itens.
  const [ids, setIds] = useState(fila);
  const [pos, setPos] = useState(inicio);
  const { isAdmin } = useAuth();
  const ideiaQ = useIdeia(ids[pos]);
  const ideia = ideiaQ.data;
  const historico = useHistorico([ids[pos]]).data ?? [];
  const pendencias = usePendencias().data;
  const pilares = pilaresEditoriais.useLista();
  const revisar = useRevisar();
  const excluir = useExcluirIdeia();
  const guardar = useGuardarNoBanco();
  const paraDesigner = useEnviarParaDesigner();
  const noDesigner = useIdeiasNoDesigner([ids[pos]]).data?.has(ids[pos]) ?? false;

  const [pedindo, setPedindo] = useState<'alteracao' | 'reprovada' | null>(null);
  const [motivos, setMotivos] = useState<string[]>([]);
  const [obs, setObs] = useState('');
  const [prazo, setPrazo] = useState('');
  const [edicao, setEdicao] = useState<'editar' | 'substituir' | null>(null);

  useEffect(() => { setPedindo(null); setMotivos([]); setObs(''); }, [pos, ids]);

  const ocupado = revisar.isPending || paraDesigner.isPending || excluir.isPending || guardar.isPending;
  const falhou = (e: unknown) => toast((e as Error).message, 'erro');
  const proxima = () => (pos + 1 < ids.length ? setPos(pos + 1) : onClose());

  async function aprovar(enviarAoDesigner: boolean) {
    if (!ideia) return;
    try {
      if (ideia.revisao !== 'aprovada') await revisar.mutateAsync({ ideia, revisao: 'aprovada' });
      if (enviarAoDesigner) {
        await paraDesigner.mutateAsync({
          clienteId: ideia.cliente_id, mes: ideia.mes_referencia, itens: [{ ...ideia, revisao: 'aprovada' }],
        });
      }
      toast(enviarAoDesigner ? 'Aprovada e enviada para o designer.' : 'Ideia aprovada.', 'sucesso');
      proxima();
    } catch (e) { falhou(e); }
  }

  async function apagar() {
    if (!ideia) return;
    const aviso = noDesigner ? ' A demanda que já está com o designer continua lá.' : '';
    if (!(await confirmar(`Excluir "${ideia.titulo}"? Não dá para desfazer.${aviso}`))) return;
    excluir.mutate(ideia.id, { onSuccess: () => tirarDaSequencia(ideia.id, 'Ideia excluída.'), onError: falhou });
  }

  function tirarDaSequencia(id: string, aviso: string) {
    toast(aviso, 'sucesso');
    const restantes = ids.filter((x) => x !== id);
    if (restantes.length === 0) { onClose(); return; }
    setPos(Math.min(pos, restantes.length - 1));
    setIds(restantes);
  }

  async function guardarNoBanco() {
    if (!ideia || !(await confirmar(perguntaGuardar(ideia, noDesigner)))) return;
    guardar.mutate(ideia, {
      onSuccess: () => tirarDaSequencia(ideia.id, `Guardada no banco de ideias de ${nomeCliente(ideia.cliente_id)}.`),
      onError: falhou,
    });
  }

  function pedir(tipo: 'alteracao' | 'reprovada') {
    setPedindo(tipo);
    setPrazo(diasUteisAFrente(2));
  }

  function confirmarPedido() {
    if (!ideia || !pedindo) return;
    revisar.mutate(
      { ideia, revisao: pedindo, motivos, obs, prazo },
      {
        onSuccess: () => {
          toast(pedindo === 'alteracao' ? 'Alteração pedida.' : 'Ideia reprovada.', 'sucesso');
          proxima();
        },
        onError: falhou,
      },
    );
  }

  const substituida = Boolean(ideia && pendencias?.substituidas.has(ideia.id));
  const pilar = pilares.data?.find((p) => p.id === ideia?.pilar_id);
  const pedidoCompleto = motivos.length > 0 || obs.trim().length > 0;

  let rodape = null;
  if (ideia && pedindo) {
    rodape = (
      <>
        <Button variant="secondary" onClick={() => setPedindo(null)}>Voltar</Button>
        <Button onClick={confirmarPedido} disabled={!pedidoCompleto || ocupado}>
          {ocupado ? 'Salvando…' : pedindo === 'alteracao' ? 'Pedir alteração' : 'Reprovar ideia'}
        </Button>
      </>
    );
  } else if (ideia) {
    rodape = (
      <>
        {ids.length > 1 && (
          <div className="mr-auto flex items-center gap-2 text-xs text-slate-400">
            <Button variant="ghost" size="sm" onClick={() => setPos(pos - 1)} disabled={pos === 0}>← Anterior</Button>
            {pos + 1} de {ids.length}
            <Button variant="ghost" size="sm" onClick={proxima}>{pos + 1 < ids.length ? 'Pular →' : 'Concluir'}</Button>
          </div>
        )}
        <Button variant="ghost" className={ids.length > 1 ? '' : 'mr-auto'} onClick={() => void apagar()} disabled={ocupado}>
          <GlassIcon name="trash" className="h-4 w-4" /> Excluir
        </Button>
        <Button variant="ghost" onClick={() => void guardarNoBanco()} disabled={ocupado} title="Usar em outro momento">
          <GlassIcon name="archive" className="h-4 w-4" /> Guardar no banco
        </Button>
        <Button variant="secondary" onClick={() => setEdicao('editar')}><GlassIcon name="pencil" className="h-4 w-4" /> Editar</Button>
        {isAdmin ? (
          <>
            {ideia.revisao !== 'reprovada' && (
              <Button variant="secondary" onClick={() => pedir('reprovada')} disabled={ocupado}>
                <GlassIcon name="x-circle" className="h-4 w-4" /> Reprovar
              </Button>
            )}
            <Button variant="secondary" onClick={() => pedir('alteracao')} disabled={ocupado}>
              <GlassIcon name="undo" className="h-4 w-4" /> Pedir alteração
            </Button>
            {ideia.revisao !== 'aprovada' && (
              <Button variant="secondary" onClick={() => void aprovar(false)} disabled={ocupado}>
                <GlassIcon name="check" className="h-4 w-4" /> Aprovar
              </Button>
            )}
            {!noDesigner && (
              <Button onClick={() => void aprovar(true)} disabled={ocupado}>
                <GlassIcon name="palette" className="h-4 w-4" /> {ideia.revisao === 'aprovada' ? 'Enviar p/ designer' : 'Aprovar e enviar p/ designer'}
              </Button>
            )}
          </>
        ) : (
          <>
            {ideia.revisao === 'alteracao' && (
              <Button
                disabled={ocupado}
                onClick={() => revisar.mutate(
                  { ideia, revisao: 'ajustada' },
                  { onSuccess: () => { toast('Reenviada para revisão.', 'sucesso'); proxima(); }, onError: falhou },
                )}
              >
                <GlassIcon name="send" className="h-4 w-4" /> Reenviar para revisão
              </Button>
            )}
            {ideia.revisao === 'reprovada' && !substituida && (
              <Button onClick={() => setEdicao('substituir')}><GlassIcon name="plus" className="h-4 w-4" /> Criar substituta</Button>
            )}
          </>
        )}
      </>
    );
  }

  const bloco = (titulo: string, texto: string) => texto && (
    <section>
      <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{titulo}</h4>
      <p className="mt-1 whitespace-pre-line text-sm text-slate-100">{texto}</p>
    </section>
  );

  return (
    <>
      <Modal open onClose={onClose} title={ideia ? `${nomeCliente(ideia.cliente_id)} · ${ideia.titulo}` : 'Ideia'} footer={rodape}>
        {ideiaQ.isLoading && <div className="flex justify-center py-16"><Spinner /></div>}
        {!ideiaQ.isLoading && !ideia && <p className="py-10 text-center text-sm text-slate-400">Esta ideia não existe mais.</p>}
        {ideia && (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Badge tone={REVISAO[ideia.revisao].tone}>{REVISAO[ideia.revisao].label}</Badge>
              <span>{TIPO_LABEL[ideia.formato]}</span>
              {pilar && <span style={{ color: pilar.cor }}>{pilar.nome}</span>}
              <span>{mesLabel(ideia.mes_referencia)} · {ideia.semana === SEMANA_EXTRA ? 'conteúdo extra' : `semana ${ideia.semana}`}</span>
              {noDesigner && <span className="font-semibold text-pink-300">No designer</span>}
              {substituida && <span>Já tem substituta</span>}
            </div>

            {pedindo ? (
              <div className="space-y-3 rounded-xl border border-white/10 p-4">
                <p className="text-sm text-slate-200">
                  {pedindo === 'alteracao'
                    ? 'A ideia é boa, mas precisa de ajuste. Ela volta para quem criou corrigir.'
                    : 'A ideia é descartada. Quem criou precisa fazer outra no lugar.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {MOTIVOS_REVISAO.map((m) => {
                    const marcado = motivos.includes(m);
                    return (
                      <button
                        key={m} type="button" aria-pressed={marcado}
                        onClick={() => setMotivos((l) => (marcado ? l.filter((x) => x !== m) : [...l, m]))}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold ${marcado ? 'border-brand-400 bg-brand-500/20 text-white' : 'border-white/10 text-slate-300 hover:bg-white/10'}`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  autoFocus rows={4} value={obs} onChange={(e) => setObs(e.target.value)}
                  placeholder="Explique o que precisa mudar"
                  className="glass-field w-full px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-brand-400/50"
                />
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  Prazo para entregar
                  <input type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} className="glass-field px-2 py-1 text-sm" />
                </label>
                {!pedidoCompleto && <p className="text-xs text-amber-300">Marque um motivo ou escreva a explicação.</p>}
              </div>
            ) : (
              <>
                <PedidoRevisao ideia={ideia} />
                {!textoPuro(ideia.descricao).trim() && !textoPuro(ideia.como_aplicar).trim() && !textoPuro(ideia.info_designer).trim() && !ideia.cenas?.length && (
                  <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
                    <p className="text-sm font-semibold text-slate-100">Esta ideia só tem o título</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Nenhuma descrição, orientação ou cena foi preenchida.{' '}
                      {isAdmin ? 'Use "Pedir alteração" para solicitar o conteúdo, ou "Editar" para preencher.' : 'Use "Editar" para preencher.'}
                    </p>
                  </div>
                )}
                {bloco('Descrição / contexto', textoPuro(ideia.descricao).trim())}
                {bloco('Para o designer', textoPuro(ideia.info_designer).trim())}
                {bloco('Legenda', textoPuro(ideia.como_aplicar).trim())}
                {(ideia.cenas?.length ?? 0) > 0 && (
                  <section>
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Cenas</h4>
                    <ol className="mt-1 space-y-2">
                      {ideia.cenas!.map((c, n) => (
                        <li key={n} className="rounded-lg border border-white/10 p-2.5 text-sm text-slate-100">
                          <strong>{n + 1}.</strong> {c.acontece}
                          {c.fala && <div className="text-slate-300">Fala: {c.fala}</div>}
                          {c.audio && <div className="text-slate-300">Áudio: {c.audio}</div>}
                          {c.foto_apoio && <div className="text-xs text-slate-400">Usar foto de apoio</div>}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                {historico.length > 0 && (
                  <section>
                    <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Histórico</h4>
                    <ul className="mt-1 space-y-1.5 border-l border-white/10 pl-3">
                      {historico.map((h) => (
                        <li key={h.id} className="text-xs text-slate-300">
                          <strong className="text-slate-100">{h.acao === 'ajustada' ? 'Ajustada e reenviada' : REVISAO[h.acao].label}</strong>
                          {h.autor_nome && ` por ${h.autor_nome}`} em {new Date(h.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                          {h.prazo && <span className={atrasado(h.prazo) ? '' : 'text-slate-400'}> · prazo {dataCurta(h.prazo)}</span>}
                          {(h.motivos.length > 0 || h.obs) && <div className="text-slate-400">{[...h.motivos, h.obs].filter(Boolean).join(' · ')}</div>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
      {edicao && ideia && (
        <IdeiaFormModal
          open onClose={() => setEdicao(null)} clienteId={ideia.cliente_id} mes={ideia.mes_referencia}
          ideia={edicao === 'editar' ? ideia : undefined}
          semanaInicial={ideia.semana}
          substituiId={edicao === 'substituir' ? ideia.id : undefined}
        />
      )}
    </>
  );
}

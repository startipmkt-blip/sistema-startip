import { useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { toast } from '@/shared/ui/Toast';
import { mensagemErro, useSalvarMarcacao } from '../api/agendaApi';
import { dataLonga, hhmm, horaFim, labelItem } from '../lib/calendario';
import type { ClienteAgenda, Marcacao, Modalidade, StatusMarcacao } from '../types';

const FORMATOS: { id: Modalidade; label: string }[] = [{ id: 'online', label: 'Online' }, { id: 'presencial', label: 'Presencial' }];

export function DetalheMarcacao({ m, cliente, onFechar }: { m: Marcacao; cliente?: ClienteAgenda; onFechar: () => void }) {
  const [modalidade, setModalidade] = useState(m.modalidade);
  const [local, setLocal] = useState(m.local ?? '');
  const [email, setEmail] = useState(m.email ?? '');
  const [observacao, setObservacao] = useState(m.observacao ?? '');
  const [data, setData] = useState(m.data);
  const [hora, setHora] = useState(hhmm(m.hora));
  const salvar = useSalvarMarcacao();
  const aberta = m.status === 'marcada';

  const gravar = (dados: Partial<Marcacao>, msg: string) => salvar.mutate(
    { id: m.id, dados },
    { onSuccess: () => { toast(msg, 'sucesso'); onFechar(); }, onError: (e) => toast(mensagemErro(e), 'erro') },
  );
  const status = (s: StatusMarcacao, msg: string) => gravar({ status: s }, msg);

  async function cancelar() {
    if (await confirmar(`Cancelar o horário de ${cliente?.nome}?\nO post-it volta a ficar verde e o grupo é avisado.`)) status('cancelada', 'Horário cancelado.');
  }

  return (
    <Modal
      open compacto size="lg" onClose={onFechar} title={cliente?.nome ?? 'Horário marcado'}
      footer={aberta
        ? (
          <>
            <Button variant="ghost" onClick={cancelar}>Cancelar horário</Button>
            <Button
              disabled={salvar.isPending || !data || !hora}
              onClick={() => gravar({ modalidade, local: local.trim() || null, email: email.trim().toLowerCase() || null, observacao: observacao.trim() || null, data, hora: hhmm(hora) }, 'Alterações salvas.')}
            >{salvar.isPending ? 'Salvando…' : 'Salvar'}</Button>
          </>
        )
        : <Button variant="secondary" disabled={salvar.isPending} onClick={() => status('marcada', 'Voltou para marcado.')}>Desfazer</Button>}
    >
      <div className="space-y-5">
        <div>
          <p className="text-lg font-semibold text-white first-letter:uppercase">{dataLonga(m.data)}, das {hhmm(m.hora)} às {horaFim(m.hora, m.duracao_min)}</p>
          <p className="text-sm text-slate-300">{m.itens.map(labelItem).join(' + ')}</p>
          <p className="text-sm text-slate-400">{m.origem === 'equipe' ? 'Marcado pela equipe' : 'Marcado pelo cliente'}{m.contato ? `: ${m.contato}` : ''}</p>
          {m.google_sync === 'erro' && <p className="mt-1 text-sm text-amber-400">Não foi para o Google Agenda. {m.google_erro}</p>}
        </div>

        {aberta ? (
          <>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="secondary" className="min-h-[44px]" onClick={() => status('realizada', 'Concluído e marcado no checklist.')}>Foi realizada</Button>
              <Button variant="secondary" className="min-h-[44px]" onClick={() => status('faltou', 'Falta registrada. O cliente pode escolher um horário que sobrou.')}>Cliente não compareceu</Button>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-slate-300">Formato</span>
              <div className="grid grid-cols-2 gap-2">
                {FORMATOS.map((f) => (
                  <button
                    key={f.id} aria-pressed={modalidade === f.id} onClick={() => setModalidade(modalidade === f.id ? null : f.id)}
                    className={`min-h-[44px] rounded-lg border text-sm font-semibold ${modalidade === f.id ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-slate-300 hover:bg-white/10'}`}
                  >{f.label}</button>
                ))}
              </div>
            </div>
            <Input id="dt-local" label={modalidade === 'presencial' ? 'Endereço' : 'Link da chamada'} value={local} onChange={(e) => setLocal(e.target.value)} />
            <Input id="dt-email" label="E-mail do convite do Google Agenda" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Input id="dt-data" label="Remarcar para" type="date" value={data} onChange={(e) => setData(e.target.value)} />
              <Input id="dt-hora" label="Início" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
            </div>
            <Input id="dt-obs" label="Observação interna (o cliente não vê)" value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          </>
        ) : (
          <p className="text-sm text-slate-300">{m.status === 'realizada' ? 'Realizada. Os itens já estão marcados no checklist.' : 'O cliente não compareceu. Ele pode escolher outro horário entre os que sobraram.'}</p>
        )}
      </div>
    </Modal>
  );
}

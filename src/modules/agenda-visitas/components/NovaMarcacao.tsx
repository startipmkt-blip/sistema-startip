import { useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { mensagemErro, useBloquear, useSalvarMarcacao, type DadosMes } from '../api/agendaApi';
import { cruza, dataLonga, gradeDe, hhmm, instante, ITENS, itensDoCliente, TIPO_LABEL } from '../lib/calendario';
import type { ClienteAgenda, Config, Item, Tipo } from '../types';

export interface Inicial { data: string; hora: string; tipo: Tipo; livre: boolean } // livre = data e hora à escolha

export function NovaMarcacao({ inicial, clientes, dados, config, onFechar }: { inicial: Inicial; clientes: ClienteAgenda[]; dados: DadosMes; config: Config; onFechar: () => void }) {
  const [tipo, setTipo] = useState<Tipo>(inicial.tipo);
  const [clienteId, setClienteId] = useState('');
  const [data, setData] = useState(inicial.data);
  const [hora, setHora] = useState(inicial.hora);
  const [duracao, setDuracao] = useState(gradeDe(inicial.tipo, config).duracao);
  const [itens, setItens] = useState<Item[]>(ITENS.filter((i) => i.tipo === inicial.tipo).map((i) => i.id));
  const [contato, setContato] = useState('');
  const [email, setEmail] = useState('');
  const [erro, setErro] = useState('');
  const salvar = useSalvarMarcacao();
  const bloquear = useBloquear();

  // Quem ainda não marcou este tipo no mês vem primeiro na lista.
  const jaTem = new Set(dados.marcacoes.filter((m) => m.tipo === tipo && m.status !== 'faltou').map((m) => m.cliente_id));
  const lista = clientes.filter((c) => c.participa).sort((a, b) => Number(jaTem.has(a.id)) - Number(jaTem.has(b.id)));
  const doGoogle = hora && duracao ? dados.google.find((g) => cruza(instante(data, hora), duracao, g)) : undefined;

  function trocarTipo(t: Tipo) {
    setTipo(t); setDuracao(gradeDe(t, config).duracao); escolherItens(t, clienteId);
  }
  function escolherItens(t: Tipo, id: string) {
    const c = clientes.find((x) => x.id === id);
    const doTipo = ITENS.filter((i) => i.tipo === t).map((i) => i.id);
    const plano = c ? doTipo.filter((i) => itensDoCliente(c).includes(i)) : [];
    setItens(plano.length ? plano : doTipo);
    if (c?.email) setEmail(c.email);
  }
  function enviar() {
    if (!clienteId || !data || !hora || !itens.length || !duracao) { setErro('Preencha cliente, data, horário e o que será feito.'); return; }
    setErro('');
    salvar.mutate(
      { dados: { cliente_id: clienteId, tipo, itens, data, hora: hhmm(hora), duracao_min: duracao, contato: contato.trim() || null, email: email.trim().toLowerCase() || null } },
      { onSuccess: onFechar, onError: (e) => setErro(mensagemErro(e)) },
    );
  }

  return (
    <Modal
      open compacto onClose={onFechar} title={inicial.livre ? 'Horário personalizado' : `${dataLonga(data)}, às ${hora}`}
      footer={(
        <>
          {!inicial.livre && (
            <Button variant="secondary" disabled={bloquear.isPending} onClick={() => bloquear.mutate({ data, hora: hhmm(hora) }, { onSuccess: onFechar, onError: (e) => setErro(mensagemErro(e)) })}>Bloquear horário</Button>
          )}
          <Button disabled={salvar.isPending} onClick={enviar}>{salvar.isPending ? 'Marcando…' : 'Marcar'}</Button>
        </>
      )}
    >
      <div className="space-y-4">
        {inicial.livre && (
          <>
            <Select id="nv-tipo" label="Tipo" value={tipo} onChange={(e) => trocarTipo(e.target.value as Tipo)} options={[{ value: 'reuniao', label: TIPO_LABEL.reuniao }, { value: 'gravacao', label: TIPO_LABEL.gravacao }]} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1"><Input id="nv-data" label="Data" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
              <Input id="nv-hora" label="Início" type="time" value={hora} onChange={(e) => setHora(e.target.value)} />
              <Input id="nv-dur" label="Duração (min)" type="number" min={15} max={600} step={5} value={duracao || ''} onChange={(e) => setDuracao(Number(e.target.value))} />
            </div>
          </>
        )}
        <Select
          id="nv-cliente" label="Cliente" value={clienteId} onChange={(e) => { setClienteId(e.target.value); escolherItens(tipo, e.target.value); }}
          options={[{ value: '', label: 'Escolha o cliente' }, ...lista.map((c) => ({ value: c.id, label: jaTem.has(c.id) ? `${c.nome} (já marcou)` : c.nome }))]}
        />
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
          <legend className="mb-1.5 text-sm font-medium text-slate-300">O que será feito</legend>
          {ITENS.filter((i) => i.tipo === tipo).map((i) => (
            <label key={i.id} className="flex min-h-[40px] items-center gap-2 text-sm text-slate-200">
              <input type="checkbox" className="h-5 w-5 accent-brand-500" checked={itens.includes(i.id)} onChange={(e) => setItens(e.target.checked ? [...itens, i.id] : itens.filter((x) => x !== i.id))} />
              {i.label}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input id="nv-contato" label="Quem participa (opcional)" value={contato} onChange={(e) => setContato(e.target.value)} />
          <Input id="nv-email" label="E-mail do convite (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {doGoogle && <p className="text-sm text-amber-400">Cruza com “{doGoogle.titulo}” do Google Agenda.</p>}
        {erro && <p role="alert" className="text-sm text-red-400">{erro}</p>}
      </div>
    </Modal>
  );
}

import { useState, type ReactNode } from 'react';
import { Button } from '@/shared/ui/Button';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Spinner } from '@/shared/ui/Spinner';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { toast } from '@/shared/ui/Toast';
import { useAuth } from '@/shared/auth/AuthProvider';
import {
  mensagemErro, useBuscarGrupos, useConectarGoogle, useConfigurarGoogle, useDesconectarGoogle, useGoogle, useGrupos, useSalvarConfig, useSincronizar, useTestarGrupo,
} from '../api/agendaApi';
import { hhmm, somarMin } from '../lib/calendario';
import type { Config, GoogleStatus } from '../types';

const erro = (e: unknown) => toast(mensagemErro(e), 'erro');

function Bloco({ titulo, texto, children }: { titulo: string; texto: string; children: ReactNode }) {
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div><h2 className="text-base font-semibold text-white">{titulo}</h2><p className="mt-0.5 max-w-prose text-sm text-slate-400">{texto}</p></div>
      {children}
    </Card>
  );
}

export function ConfigAba({ config }: { config: Config }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className="grid gap-4"><Horarios config={config} /></div>
      <div className="grid gap-4"><Whatsapp config={config} /><Google /></div>
    </div>
  );
}

function ListaHoras({ label, horas, onChange }: { label: string; horas: string[]; onChange: (h: string[]) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-slate-300">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {horas.map((h, i) => (
          <span key={i} className="flex items-center rounded-lg border border-white/10">
            <input type="time" aria-label={`${label}, horário ${i + 1}`} value={h} onChange={(e) => onChange(horas.map((x, j) => (j === i ? e.target.value : x)))} className="min-h-[44px] rounded-lg bg-transparent px-3 text-sm text-slate-100" />
            {horas.length > 1 && <button className="min-h-[44px] min-w-[40px] text-slate-400" aria-label={`Remover ${h}`} onClick={() => onChange(horas.filter((_, j) => j !== i))}><GlassIcon name="x" /></button>}
          </span>
        ))}
        <Button variant="secondary" className="sm:min-h-[44px]" onClick={() => onChange([...horas, ''])}>Adicionar</Button>
      </div>
    </fieldset>
  );
}

/** Início de um antes do fim do anterior: o segundo ficaria preso quando o primeiro fosse marcado. */
const sobrepoe = (horas: string[], dur: number) => [...horas].sort().some((h, i, l) => i > 0 && somarMin(`2000-01-01T${l[i - 1]}`, dur) > `2000-01-01T${h}`);

function Horarios({ config }: { config: Config }) {
  const [r, setR] = useState(config.horarios_reuniao.map(hhmm));
  const [dr, setDr] = useState(config.duracao_reuniao);
  const [g, setG] = useState(config.horarios_gravacao.map(hhmm));
  const [dg, setDg] = useState(config.duracao_gravacao);
  const [ant, setAnt] = useState(config.antecedencia_horas);
  const salvar = useSalvarConfig();
  const invalido = [...r, ...g].some((h) => !h) || dr < 15 || dg < 15;
  const cruzam = !invalido && (sobrepoe(r, dr) || sobrepoe(g, dg));

  return (
    <Bloco titulo="Horários" texto="Valem para todos os dias da semana de cada tipo. O que já foi marcado não muda.">
      <ListaHoras label="Reunião de resultados (semana 1)" horas={r} onChange={setR} />
      <Input id="cf-dr" label="Duração máxima da reunião (minutos)" type="number" min={15} max={480} value={dr || ''} onChange={(e) => setDr(Number(e.target.value))} />
      <ListaHoras label="Gravação (semanas 2 e 3)" horas={g} onChange={setG} />
      <Input id="cf-dg" label="Duração da gravação (minutos)" type="number" min={15} max={600} value={dg || ''} onChange={(e) => setDg(Number(e.target.value))} />
      <Input id="cf-ant" label="Antecedência mínima para marcar, remarcar ou cancelar (horas)" type="number" min={0} max={72} value={ant} onChange={(e) => setAnt(Number(e.target.value))} />
      {cruzam && <p role="alert" className="text-sm text-amber-400">Há horários que se cruzam com essa duração. Ajuste antes de salvar.</p>}
      <Button
        disabled={salvar.isPending || invalido || cruzam}
        onClick={() => salvar.mutate({ horarios_reuniao: [...r].sort(), duracao_reuniao: dr, horarios_gravacao: [...g].sort(), duracao_gravacao: dg, antecedencia_horas: ant }, { onSuccess: () => toast('Horários salvos.', 'sucesso'), onError: erro })}
      >Salvar horários</Button>
    </Bloco>
  );
}

function Whatsapp({ config }: { config: Config }) {
  const grupos = useGrupos();
  const [grupo, setGrupo] = useState(config.grupo_chat_id ?? '');
  const [numero, setNumero] = useState(config.whatsapp_contato ?? '');
  const [avisar, setAvisar] = useState(config.avisar_cliente);
  const salvar = useSalvarConfig();
  const buscar = useBuscarGrupos();
  const testar = useTestarGrupo();
  const digitos = numero.replace(/\D/g, '');
  const numeroRuim = digitos.length > 0 && (digitos.length < 10 || digitos.length > 13);

  return (
    <Bloco titulo="WhatsApp" texto="Cada horário marcado, remarcado ou cancelado avisa o grupo da equipe pela UAZAPI GO.">
      <Select
        id="cf-grupo" label="Grupo da agenda" value={grupo} onChange={(e) => setGrupo(e.target.value)}
        options={[{ value: '', label: 'Escolha o grupo' }, ...(grupos.data ?? []).map((x) => ({ value: x.chat_id, label: x.nome_grupo ?? x.chat_id }))]}
      />
      <Button variant="secondary" disabled={buscar.isPending} onClick={() => buscar.mutate(undefined, { onSuccess: () => toast('Lista de grupos atualizada.', 'sucesso'), onError: erro })}>{buscar.isPending ? 'Buscando…' : 'Buscar grupos novos'}</Button>
      <Input id="cf-zap" label="Número do botão “horário personalizado” (com DDD)" inputMode="tel" value={numero} onChange={(e) => setNumero(e.target.value)} />
      {numeroRuim ? <p className="text-sm text-amber-400">Confira o número: use DDD e número.</p> : !digitos && <p className="text-sm text-amber-400">Sem número, o botão do WhatsApp não aparece para o cliente.</p>}
      <label className="flex min-h-[44px] items-center gap-3 text-sm text-slate-200">
        <input type="checkbox" className="h-5 w-5 accent-brand-500" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
        Confirmar também no grupo de WhatsApp do cliente
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={salvar.isPending || numeroRuim}
          onClick={() => salvar.mutate({ grupo_chat_id: grupo || null, grupo_nome: grupos.data?.find((x) => x.chat_id === grupo)?.nome_grupo ?? null, whatsapp_contato: digitos || null, avisar_cliente: avisar }, { onSuccess: () => toast('WhatsApp salvo.', 'sucesso'), onError: erro })}
        >Salvar WhatsApp</Button>
        <Button variant="secondary" disabled={!config.grupo_chat_id || testar.isPending} onClick={() => testar.mutate(undefined, { onSuccess: () => toast('Mensagem de teste enviada.', 'sucesso'), onError: erro })}>Enviar teste no grupo</Button>
      </div>
    </Bloco>
  );
}

function Google() {
  const { data, isLoading, error } = useGoogle();
  const { isAdmin } = useAuth();
  const conectar = useConectarGoogle();
  return (
    <Bloco titulo="Google Agenda" texto="Compromissos do Google fecham horários aqui. Horários marcados aqui vão para o Google da Startip e viram convite para o cliente que informou o e-mail.">
      {isLoading ? <Spinner /> : error ? <p role="alert" className="text-sm text-red-400">{mensagemErro(error)}</p> : data?.conectado ? (
        <Conectado key={`${data.destino}|${data.leitura?.join()}`} s={data} admin={isAdmin} />
      ) : data?.configurado ? (
        <Button disabled={!isAdmin || conectar.isPending} onClick={() => conectar.mutate(undefined, { onError: erro })}>{conectar.isPending ? 'Abrindo o Google…' : 'Conectar Google Agenda'}</Button>
      ) : (
        <div className="space-y-2 text-sm text-slate-300">
          <p>Falta cadastrar as chaves do Google no Supabase (GOOGLE_AGENDA_CLIENT_ID e GOOGLE_AGENDA_CLIENT_SECRET). No Google Cloud, use este endereço de retorno:</p>
          <code className="block break-all rounded-lg bg-white/10 px-3 py-2 text-[13px]">{data?.redirect}</code>
        </div>
      )}
    </Bloco>
  );
}

function Conectado({ s, admin }: { s: GoogleStatus; admin: boolean }) {
  const [destino, setDestino] = useState(s.destino ?? '');
  const [leitura, setLeitura] = useState(s.leitura ?? []);
  const configurar = useConfigurarGoogle();
  const desconectar = useDesconectarGoogle();
  const sincronizar = useSincronizar();
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-200">
        Conectado em <b>{s.email}</b>.{s.sincronizado_em && ` Última leitura às ${new Date(s.sincronizado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`}
      </p>
      {s.erro && <p role="alert" className="text-sm text-red-400">{s.erro}</p>}
      <Select id="cf-dest" label="Criar nossos horários em" value={destino} disabled={!admin} onChange={(e) => setDestino(e.target.value)} options={(s.calendarios ?? []).filter((c) => c.escrita).map((c) => ({ value: c.id, label: c.nome }))} />
      <fieldset disabled={!admin}>
        <legend className="mb-1 text-sm font-medium text-slate-300">Agendas que fecham horários aqui</legend>
        {(s.calendarios ?? []).map((c) => (
          <label key={c.id} className="flex min-h-[40px] items-center gap-3 text-sm text-slate-200">
            <input type="checkbox" className="h-5 w-5 accent-brand-500" checked={leitura.includes(c.id)} onChange={(e) => setLeitura(e.target.checked ? [...leitura, c.id] : leitura.filter((x) => x !== c.id))} />
            {c.nome}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        {admin && <Button disabled={configurar.isPending} onClick={() => configurar.mutate({ destino, leitura }, { onSuccess: () => toast('Google Agenda salvo.', 'sucesso'), onError: erro })}>Salvar Google</Button>}
        <Button variant="secondary" disabled={sincronizar.isPending} onClick={() => sincronizar.mutate({ maxIdade: 0 }, { onSuccess: () => toast('Agenda sincronizada.', 'sucesso'), onError: erro })}>{sincronizar.isPending ? 'Sincronizando…' : 'Sincronizar agora'}</Button>
        {admin && <Button variant="ghost" onClick={async () => { if (await confirmar('Desconectar o Google Agenda?\nOs eventos já criados continuam lá.')) desconectar.mutate(undefined, { onError: erro }); }}>Desconectar</Button>}
      </div>
    </div>
  );
}

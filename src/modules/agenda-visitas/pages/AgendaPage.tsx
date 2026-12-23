// /agenda — painel da equipe: quadro da semana, checklist, clientes e configurações.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Tabs } from '@/shared/ui/Tabs';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Spinner';
import { toast } from '@/shared/ui/Toast';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { mensagemErro, useAvisosFalhos, useClientesAgenda, useConfig, useMes, useReenviarAvisos, useSincronizar } from '../api/agendaApi';
import { agoraBrasilia, diasDaSemana, mesDe, nomeMes, semanaDe, somarMeses } from '../lib/calendario';
import { QuadroSemana } from '../components/QuadroSemana';
import { ChecklistAba } from '../components/ChecklistAba';
import { ClientesAba } from '../components/ClientesAba';
import { ConfigAba } from '../components/ConfigAba';
import '../agenda.css';

const ABAS = [
  { id: 'agenda', label: 'Agenda' }, { id: 'checklist', label: 'Checklist' },
  { id: 'clientes', label: 'Clientes e links' }, { id: 'config', label: 'Configurações' },
] as const;
type Aba = (typeof ABAS)[number]['id'];

const RETORNO_GOOGLE: Record<string, [string, 'sucesso' | 'erro']> = {
  ok: ['Google Agenda conectado.', 'sucesso'],
  negado: ['A conexão com o Google foi cancelada.', 'erro'],
  permissao: ['Marque todas as permissões na tela do Google e conecte de novo.', 'erro'],
  erro: ['O Google recusou a conexão. Tente de novo.', 'erro'],
};

export function AgendaPage() {
  const [params, setParams] = useSearchParams();
  const aba = (ABAS.find((a) => a.id === params.get('aba'))?.id ?? 'agenda') as Aba;
  const hoje = agoraBrasilia().slice(0, 10);
  const [mes, setMes] = useState(mesDe(hoje));
  const [semana, setSemana] = useState(Math.min(semanaDe(hoje), 4));

  const de = diasDaSemana(mes, 1)[0];
  const ate = diasDaSemana(mes, 5)[4];
  const dados = useMes(mes, de, ate);
  const clientes = useClientesAgenda();
  const config = useConfig();
  const avisos = useAvisosFalhos();
  const reenviar = useReenviarAvisos();
  const { mutate: sincronizar } = useSincronizar();

  useEffect(() => { sincronizar({ maxIdade: 120 }); }, [sincronizar]);

  const google = params.get('google');
  useEffect(() => {
    if (!google) return;
    const r = RETORNO_GOOGLE[google];
    if (r) toast(r[0], r[1]);
    setParams({ aba: 'config' }, { replace: true });
  }, [google, setParams]);

  const erro = dados.error ?? clientes.error ?? config.error;
  const semGrupo = avisos.data?.every((x) => x.status === 'sem_grupo');

  return (
    <div className="space-y-4">
      <PageHeader title="Agenda" subtitle="Reuniões de resultados e gravações, marcadas pelos próprios clientes.">
        {(aba === 'agenda' || aba === 'checklist') && (
          <div className="flex items-center gap-1 rounded-xl border border-white/10 p-1">
            <Button variant="ghost" size="sm" className="min-h-[40px] min-w-[40px]" aria-label="Mês anterior" onClick={() => setMes(somarMeses(mes, -1))}><GlassIcon name="chevron-left" /></Button>
            <span className="min-w-[128px] text-center text-sm font-semibold text-white">{nomeMes(mes)} {mes.slice(0, 4)}</span>
            <Button variant="ghost" size="sm" className="min-h-[40px] min-w-[40px]" aria-label="Próximo mês" onClick={() => setMes(somarMeses(mes, 1))}><GlassIcon name="chevron-right" /></Button>
          </div>
        )}
      </PageHeader>

      <Tabs tabs={ABAS} value={aba} onChange={(id) => setParams(id === 'agenda' ? {} : { aba: id }, { replace: true })} />

      {!!avisos.data?.length && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-sm text-slate-100">
          <span>
            {avisos.data.length === 1 ? '1 aviso não chegou' : `${avisos.data.length} avisos não chegaram`} no WhatsApp.{' '}
            {semGrupo ? 'Escolha o grupo da agenda em Configurações.' : avisos.data.find((x) => x.erro)?.erro}
          </span>
          {semGrupo && !config.data?.grupo_chat_id
            ? <Button size="sm" variant="secondary" onClick={() => setParams({ aba: 'config' })}>Escolher grupo</Button>
            : <Button size="sm" variant="secondary" disabled={reenviar.isPending} onClick={() => reenviar.mutate(undefined, { onSuccess: (r) => { const x = r as { enviados: number; falhas: number }; toast(x.falhas ? 'Ainda não foi possível enviar todos.' : 'Avisos enviados.', x.falhas ? 'erro' : 'sucesso'); }, onError: (e) => toast(mensagemErro(e), 'erro') })}>Reenviar</Button>}
        </div>
      )}

      {erro ? (
        <p role="alert" className="text-sm text-red-400">Não foi possível carregar a agenda: {mensagemErro(erro)}</p>
      ) : !dados.data || !clientes.data || !config.data ? (
        <div className="flex justify-center p-10"><Spinner /></div>
      ) : (
        <>
          {aba === 'agenda' && <QuadroSemana mes={mes} semana={semana} onSemana={setSemana} dados={dados.data} clientes={clientes.data} config={config.data} />}
          {aba === 'checklist' && <ChecklistAba mes={mes} dados={dados.data} clientes={clientes.data} />}
          {aba === 'clientes' && <ClientesAba clientes={clientes.data} />}
          {aba === 'config' && <ConfigAba config={config.data} />}
        </>
      )}
    </div>
  );
}

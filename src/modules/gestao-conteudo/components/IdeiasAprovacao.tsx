import { useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Select } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Spinner';
import { useAuth } from '@/shared/auth/AuthProvider';
import { useIdeiasDoMes } from '@/modules/gestao-conteudo/api/ideiasApi';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';
import { DetalheIdeias } from './DetalheIdeias';
import { FilaDemandas } from './revisao/FilaDemandas';
import { GuiaRevisao } from './revisao/GuiaRevisao';
import { MetasPrazos } from './revisao/MetasPrazos';
import { RelatorioQualidade } from './revisao/RelatorioQualidade';
import { useAvisosIdeias } from './revisao/useAvisosIdeias';
import { GlassIcon } from '@/shared/ui/GlassIcon';

interface Props {
  clientes: ClienteGestao[];
  clienteId: string;
  mes: string;
  onCliente: (id: string | null) => void;
}

const VISOES = [
  { id: 'demandas', label: 'Demandas', icone: 'list-checks' },
  { id: 'clientes', label: 'Clientes e metas', icone: 'target' },
  { id: 'qualidade', label: 'Qualidade', icone: 'bar-chart' },
] as const;

type VisaoIdeias = (typeof VISOES)[number]['id'];

/** Aba "Linha editorial": fila de demandas, metas por cliente, qualidade e o quadro de cada cliente. */
export function IdeiasAprovacao({ clientes, clienteId, mes, onCliente }: Props) {
  const ideiasQ = useIdeiasDoMes(mes);
  const ideias = ideiasQ.data ?? [];
  const cliente = clientes.find((c) => c.id === clienteId) ?? null;
  const [visao, setVisao] = useState<VisaoIdeias>('demandas');
  const aviso = useAvisosIdeias();
  const { isAdmin } = useAuth();
  // Só quem cria precisa pedir a permissão: é quem depende do aviso para agir.
  const [permissao, setPermissao] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));

  const abrirDemandas = () => { setVisao('demandas'); onCliente(null); };

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-sm ${
          aviso.atrasadas ? 'border-red-500/40 bg-red-500/10 text-red-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
          <GlassIcon name="bell" className="h-4 w-4" />
          <strong>{aviso.texto}.</strong>
          <Button size="sm" variant="secondary" onClick={abrirDemandas}>Ver demandas</Button>
          {!isAdmin && permissao === 'default' && (
            <button className="text-xs font-semibold underline" onClick={() => void Notification.requestPermission().then(setPermissao)}>
              Ativar notificações no navegador
            </button>
          )}
        </div>
      )}

      <Card className="flex flex-wrap items-end gap-3 p-3">
        <div className="min-w-[14rem] flex-1 sm:flex-none">
          <Select
            label="Cliente"
            value={clienteId}
            onChange={(e) => onCliente(e.target.value || null)}
            options={[
              { value: '', label: `Todos os clientes (${clientes.length})` },
              ...clientes.map((c) => ({ value: c.id, label: c.nome })),
            ]}
          />
        </div>
        {cliente ? (
          <Button variant="secondary" onClick={() => onCliente(null)}>← Ver todos</Button>
        ) : (
          <div className="flex flex-wrap rounded-lg border border-white/10 p-0.5 text-xs">
            {VISOES.map((v) => (
              <button
                key={v.id} type="button" aria-pressed={visao === v.id} onClick={() => setVisao(v.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${visao === v.id ? 'bg-brand-500/20 text-white' : 'text-slate-400 hover:text-slate-200'}`}
              >
                <GlassIcon name={v.icone} className="h-3.5 w-3.5" /> {v.label}
              </button>
            ))}
          </div>
        )}
      </Card>

      <GuiaRevisao />

      {ideiasQ.isLoading && <div className="flex justify-center py-16"><Spinner /></div>}
      {ideiasQ.error && (
        <Card className="p-4 text-sm text-red-300">
          Erro ao carregar as ideias: {(ideiasQ.error as Error).message}
          <br />
          <span className="text-xs text-red-200/70">
            Se a mensagem citar &quot;ideias_conteudo&quot;, aplique a migration 0055 no Supabase.
          </span>
        </Card>
      )}

      {!ideiasQ.isLoading && cliente && (
        <DetalheIdeias
          key={cliente.id + mes}
          cliente={cliente}
          mes={mes}
          ideias={ideias.filter((i) => i.cliente_id === cliente.id)}
        />
      )}

      {!ideiasQ.isLoading && !cliente && (
        visao === 'demandas' ? <FilaDemandas clientes={clientes} mes={mes} onCliente={onCliente} />
        : visao === 'clientes' ? <MetasPrazos clientes={clientes} mes={mes} ideias={ideias} onCliente={onCliente} />
        : <RelatorioQualidade clientes={clientes} mes={mes} ideias={ideias} />
      )}
    </div>
  );
}

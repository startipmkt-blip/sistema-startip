import { useState } from 'react';
import { useGruposWhatsapp, useVincularGrupo } from '@/modules/cs-clientes/api/csClientesApi';
import { useSincronizarGrupos } from '@/modules/alertas/api/alertasApi';
import { Button } from '@/shared/ui/Button';
import { GlassIcon } from '@/shared/ui/GlassIcon';

/**
 * Cliente sem grupo de WhatsApp: o envio para aprovação fica travado.
 * Deixa vincular o grupo aqui mesmo, sem ir até CS Clientes.
 */
export function VincularGrupoAviso({ clienteId, clienteNome }: { clienteId: string; clienteNome: string }) {
  const gruposQ = useGruposWhatsapp();
  const vincular = useVincularGrupo();
  const buscar = useSincronizarGrupos();
  const [escolhido, setEscolhido] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  async function buscarNoWhatsapp() {
    setMsg(null);
    try {
      const r = await buscar.mutateAsync();
      await gruposQ.refetch();
      setMsg(r.aviso ?? `${r.total} grupo(s) encontrados no WhatsApp.`);
    } catch (e) {
      setMsg(`Não foi possível buscar os grupos: ${(e as Error).message}`);
    }
  }

  async function salvar() {
    if (!escolhido) return;
    setMsg(null);
    try {
      await vincular.mutateAsync({ clienteId, chatId: escolhido });
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
      <p className="text-sm text-amber-200">
        <GlassIcon name="alert" /> {clienteNome} não tem grupo de WhatsApp vinculado, por isso o envio para aprovação está travado.
        Escolha o grupo do cliente:
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={escolhido}
          onChange={(e) => setEscolhido(e.target.value)}
          disabled={gruposQ.isLoading}
          className="min-w-[16rem] flex-1 rounded-md border border-white/10 bg-slate-800 px-2 py-1.5 text-sm text-slate-100 [color-scheme:dark]"
        >
          <option value="">{gruposQ.isLoading ? 'Carregando grupos…' : '— escolha o grupo —'}</option>
          {(gruposQ.data ?? []).map((g) => <option key={g.chatId} value={g.chatId}>{g.nome}</option>)}
        </select>
        <Button onClick={salvar} disabled={!escolhido || vincular.isPending}>
          {vincular.isPending ? 'Salvando…' : 'Vincular grupo'}
        </Button>
        <Button variant="secondary" onClick={buscarNoWhatsapp} disabled={buscar.isPending}>
          {buscar.isPending ? 'Buscando…' : 'Não está na lista? Buscar no WhatsApp'}
        </Button>
      </div>
      {msg && <p className="text-xs text-slate-300">{msg}</p>}
    </div>
  );
}

import { Button } from '@/shared/ui/Button';
import { confirmar } from '@/shared/ui/ConfirmDialog';
import { toast } from '@/shared/ui/Toast';
import { mensagemErro, useMandarLink, useSalvarCliente } from '../api/agendaApi';
import { ITENS, itensDoCliente } from '../lib/calendario';
import type { ClienteAgenda, Item } from '../types';

const CURTO: Record<Item, string> = { relatorio: 'Relatório', gestao: 'Gestão comercial', conteudo: 'Conteúdo', criativo: 'Criativo' };
const linkDe = (slug: string) => (import.meta.env.VITE_PREVIEW_HASH === '1' ? `${window.location.href.split('#')[0]}#/marcar/${slug}` : `${window.location.origin}/marcar/${slug}`);

export function ClientesAba({ clientes }: { clientes: ClienteAgenda[] }) {
  const salvar = useSalvarCliente();
  const mandar = useMandarLink();
  const erro = { onError: (e: unknown) => toast(mensagemErro(e), 'erro') };

  async function copiar(c: ClienteAgenda) {
    try { await navigator.clipboard.writeText(linkDe(c.slug)); toast(`Link de ${c.nome} copiado.`, 'sucesso'); } catch { toast(linkDe(c.slug)); }
  }
  async function enviar(c: ClienteAgenda) {
    const texto = `Olá! A agenda da Startip está aberta. Escolha o seu horário por aqui:\n${linkDe(c.slug)}`;
    if (!(await confirmar(`Enviar no grupo de WhatsApp de ${c.nome}?\n\n${texto}`))) return;
    mandar.mutate({ cliente_id: c.id, texto }, { onSuccess: () => toast('Link enviado no grupo.', 'sucesso'), ...erro });
  }
  function alternar(c: ClienteAgenda, i: Item) {
    const atual = itensDoCliente(c);
    salvar.mutate({ id: c.id, dados: { itens: ITENS.map((x) => x.id).filter((x) => (x === i ? !atual.includes(i) : atual.includes(x))) } }, erro);
  }
  async function trocarLink(c: ClienteAgenda) {
    if (!(await confirmar(`Gerar um link novo para ${c.nome}?\nO link atual para de funcionar.`))) return;
    salvar.mutate({ id: c.id, dados: { slug: crypto.randomUUID().replace(/-/g, '').slice(0, 16) } }, { onSuccess: () => toast('Link novo gerado.', 'sucesso'), ...erro });
  }

  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-slate-300">Cada cliente tem o próprio link: ele entra sem senha, vê só os horários dele e o checklist se atualiza sozinho.</p>
      <ul className="divide-y divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
        {clientes.map((c) => (
          <li key={c.id} className="grid gap-3 p-4 xl:grid-cols-[210px_minmax(0,1fr)_auto] xl:items-center">
            <label className="flex min-h-[40px] items-center gap-3 font-semibold text-white">
              <input type="checkbox" className="h-5 w-5 accent-brand-500" checked={c.participa} onChange={(e) => salvar.mutate({ id: c.id, dados: { participa: e.target.checked } }, erro)} aria-label={`${c.nome} participa da agenda`} />
              {c.nome}
            </label>
            {c.participa ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {ITENS.map(({ id }) => {
                    const on = itensDoCliente(c).includes(id);
                    return (
                      <button key={id} aria-pressed={on} onClick={() => alternar(c, id)} className={`min-h-[40px] rounded-lg border px-3 text-[13px] font-semibold ${on ? 'border-brand-400 bg-brand-500/15 text-white' : 'border-white/10 text-slate-400 hover:bg-white/10'}`}>{CURTO[id]}</button>
                    );
                  })}
                  <label className="flex items-center gap-2 text-[13px] text-slate-300">
                    Gravações por mês
                    <select className="glass-field min-h-[40px] px-2 text-sm" value={c.gravacoes_mes} onChange={(e) => salvar.mutate({ id: c.id, dados: { gravacoes_mes: Number(e.target.value) } }, erro)}>
                      {[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="sm:min-h-[40px]" onClick={() => copiar(c)}>Copiar link</Button>
                  {c.tem_grupo && <Button variant="secondary" className="sm:min-h-[40px]" disabled={mandar.isPending} onClick={() => enviar(c)}>Enviar no grupo</Button>}
                  <a className="inline-flex min-h-[40px] items-center px-2 text-sm font-medium text-slate-300 underline" href={linkDe(c.slug)} target="_blank" rel="noreferrer">Abrir</a>
                  <button className="min-h-[40px] px-2 text-sm text-slate-400 underline" onClick={() => trocarLink(c)}>Trocar link</button>
                </div>
              </>
            ) : <p className="text-sm text-slate-400">Fora da agenda: o link fica desativado.</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

import { useState } from 'react';
import { Badge } from '@/shared/ui/Badge';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { REVISAO, type Revisao } from '@/modules/gestao-conteudo/types';

const PASSOS: { id: Revisao; texto: string }[] = [
  { id: 'para_revisar', texto: 'Ideia criada. Os sócios analisam.' },
  { id: 'alteracao', texto: 'Quem criou ajusta e clica em "Reenviar para revisão".' },
  { id: 'ajustada', texto: 'Voltou corrigida. Os sócios analisam de novo.' },
  { id: 'aprovada', texto: 'Liberada para o designer e para o cliente.' },
  { id: 'reprovada', texto: 'Descartada. Quem criou usa "Criar substituta".' },
];

const CHAVE = 'startip-guia-ideias-fechado';

export function GuiaRevisao() {
  const [aberto, setAberto] = useState(() => {
    try { return localStorage.getItem(CHAVE) !== '1'; } catch { return true; }
  });
  function alternar() {
    try { localStorage.setItem(CHAVE, aberto ? '1' : '0'); } catch { /* sem armazenamento */ }
    setAberto(!aberto);
  }
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <button type="button" onClick={alternar} aria-expanded={aberto} className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
        <GlassIcon name="lightbulb" className="h-4 w-4" /> Como funciona a revisão
        <GlassIcon name={aberto ? 'chevron-down' : 'chevron-right'} className="h-3.5 w-3.5" />
      </button>
      {aberto && (
        <ol className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {PASSOS.map((p) => (
            <li key={p.id} className="rounded-lg border border-white/10 p-2">
              <Badge tone={REVISAO[p.id].tone}>{REVISAO[p.id].label}</Badge>
              <p className="mt-1.5 text-xs text-slate-400">{p.texto}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

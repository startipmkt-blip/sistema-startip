import { useEffect, useState } from 'react';

const ATALHOS: { teclas: string; acao: string }[] = [
  { teclas: 'Ctrl K', acao: 'Busca rápida: módulos, clientes e ações' },
  { teclas: '↑ ↓  ↵', acao: 'Navegar e abrir na busca' },
  { teclas: 'Esc', acao: 'Fechar busca, janelas e menus' },
  { teclas: '?', acao: 'Abrir este guia' },
];

const DICAS = [
  'Na busca, digite "nova demanda" ou "novo cliente" para criar sem navegar.',
  'Digite parte do nome do cliente para ir direto à ficha dele.',
];

export const abrirAtalhos = () => window.dispatchEvent(new Event('atalhos:open'));

export function AtalhosGuia() {
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setAberto(false);
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      e.preventDefault();
      setAberto((v) => !v);
    }
    const onOpen = () => setAberto(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('atalhos:open', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('atalhos:open', onOpen);
    };
  }, []);

  if (!aberto) return null;
  return (
    <div className="anim-fundo fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={() => setAberto(false)}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-xl border border-white/10 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-100">Atalhos do teclado</h2>
          <button onClick={() => setAberto(false)} className="rounded-lg px-2 py-1 text-sm text-brand-300 hover:bg-white/10">Fechar</button>
        </div>
        <ul className="flex flex-col divide-y divide-white/5">
          {ATALHOS.map((a) => (
            <li key={a.teclas} className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="text-slate-300">{a.acao}</span>
              <kbd className="shrink-0 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-xs text-slate-200">{a.teclas}</kbd>
            </li>
          ))}
        </ul>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-slate-400">
          {DICAS.map((d) => <li key={d}>{d}</li>)}
        </ul>
      </div>
    </div>
  );
}

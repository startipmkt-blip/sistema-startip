import { useEffect, useState } from 'react';
import { GlassIcon } from '@/shared/ui/GlassIcon';

type Tema = 'dark' | 'light';
const CHAVE = 'startip-os:tema-v2';
const EVENTO = 'startip-os:tema-mudou';

function inicial(): Tema {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === 'light' || v === 'dark') return v;
  } catch { /* privado */ }
  return 'light';
}

function aplicar(t: Tema) {
  const html = document.documentElement;
  if (t === 'light') html.classList.add('light');
  else html.classList.remove('light');
}

// variant "menu": linha do menu lateral (estilo CRM Fluxo). Padrão: botão de ícone.
export function TemaToggle({ variant = 'icone' }: { variant?: 'icone' | 'menu' }) {
  const [tema, setTema] = useState<Tema>(inicial);

  useEffect(() => {
    aplicar(tema);
    try { localStorage.setItem(CHAVE, tema); } catch { /* privado */ }
  }, [tema]);

  // Várias instâncias (menu fixo + topo) ficam em sincronia.
  useEffect(() => {
    const on = () => setTema(inicial());
    window.addEventListener(EVENTO, on);
    return () => window.removeEventListener(EVENTO, on);
  }, []);

  const alternar = () => {
    const novo: Tema = tema === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(CHAVE, novo); } catch { /* privado */ }
    setTema(novo);
    window.dispatchEvent(new Event(EVENTO));
  };

  if (variant === 'menu') {
    return (
      <button onClick={alternar} className="crm-nav-item" type="button">
        <GlassIcon name={tema === 'dark' ? 'sun' : 'moon'} className="h-[18px] w-[18px]" tone="slate" />
        <span className="truncate">{tema === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
      </button>
    );
  }
  return (
    <button onClick={alternar} className="crm-icon-btn" title={tema === 'dark' ? 'Mudar para claro' : 'Mudar para escuro'} aria-label="Alternar tema" type="button">
      <GlassIcon name={tema === 'dark' ? 'sun' : 'moon'} className="h-[18px] w-[18px]" tone="slate" />
    </button>
  );
}

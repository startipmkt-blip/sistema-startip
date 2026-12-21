import { useLocation } from 'react-router-dom';
import { useAuth } from '@/shared/auth/AuthProvider';
import { DemoUserSwitcher } from '@/shared/layout/DemoUserSwitcher';
import { TemaToggle } from '@/shared/layout/TemaToggle';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { BrandMark } from '@/shared/ui/BrandMark';
import { itemDaRota } from '@/shared/layout/navigation';
import { abrirAtalhos } from '@/shared/layout/AtalhosGuia';

const abrirBusca = () => window.dispatchEvent(new Event('commandpalette:open'));

interface Props {
  onAbrirMenu: () => void;
  ocultarHamburguer?: boolean;
  menuRecolhido?: boolean;
  onReabrir?: () => void;
}

// Topo no estilo do CRM Fluxo: sem barra própria, sobre o fundo cinza. Busca, "ver como" e atalhos.
export function Topbar({ onAbrirMenu, ocultarHamburguer = false, menuRecolhido = false, onReabrir }: Props) {
  const { signOut } = useAuth();
  const { pathname } = useLocation();
  const atual = itemDaRota(pathname);

  return (
    <header className="topbar-clean crm-topbar pt-seguro flex shrink-0 items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
      <div className="flex h-14 min-w-0 flex-1 items-center gap-2">
        {/* Tablet/celular: abre a gaveta. Desktop: só aparece com o menu recolhido. */}
        <button
          type="button"
          onClick={onAbrirMenu}
          className={`crm-icon-btn ${ocultarHamburguer ? 'hidden' : 'hidden md:flex lg:hidden'}`}
          aria-label="Abrir menu"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        {menuRecolhido && (
          <button type="button" onClick={onReabrir} className="crm-icon-btn hidden lg:flex" aria-label="Abrir menu" title="Abrir menu">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        )}

        <div className="flex min-w-0 items-center gap-2 pl-1 md:hidden">
          {atual && atual.to !== '/inicio' ? (
            <span className="crm-topo-titulo truncate text-[17px] font-semibold">{atual.label}</span>
          ) : (
            <BrandMark sub="" />
          )}
        </div>

        <button
          type="button"
          onClick={abrirBusca}
          className="busca-topo hidden h-10 w-64 items-center gap-2 px-3 text-sm md:flex lg:w-80"
          title="Busca universal (Ctrl+K)"
        >
          <GlassIcon name="search" className="h-4 w-4" tone="slate" />
          <span className="flex-1 text-left">Buscar…</span>
          <kbd className="rounded border px-1.5 text-xs">Ctrl K</kbd>
        </button>
        <div className="hidden sm:block">
          <DemoUserSwitcher />
        </div>
      </div>

      <div className="flex h-14 shrink-0 items-center gap-1">
        <button type="button" onClick={abrirBusca} className="crm-icon-btn md:hidden" aria-label="Buscar">
          <GlassIcon name="search" className="h-[18px] w-[18px]" tone="slate" />
        </button>
        <button type="button" onClick={abrirAtalhos} className="crm-icon-btn hidden text-sm font-semibold md:flex" title="Atalhos do teclado (?)" aria-label="Atalhos do teclado">
          ?
        </button>
        <div className="lg:hidden"><TemaToggle /></div>
        <button type="button" onClick={() => void signOut()} className="crm-icon-btn hidden sm:flex lg:hidden" title="Sair" aria-label="Sair">
          <GlassIcon name="logout" className="h-[18px] w-[18px]" tone="slate" />
        </button>
      </div>
    </header>
  );
}

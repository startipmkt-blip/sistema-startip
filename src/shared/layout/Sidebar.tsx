import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { navGrupos, moduloKey, type NavItem } from '@/shared/layout/navigation';
import { useAuth } from '@/shared/auth/AuthProvider';
import { BrandMark } from '@/shared/ui/BrandMark';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { TemaToggle } from '@/shared/layout/TemaToggle';
import { useAvisosIdeias } from '@/modules/gestao-conteudo/components/revisao/useAvisosIdeias';

interface Props {
  aberto: boolean; // gaveta do celular
  onFechar: () => void;
  recolhido: boolean; // menu fixo recolhido (desktop)
  onRecolher: () => void;
}

// Menu no estilo do CRM Fluxo: cartão flutuante branco, cartão do workspace, seções recolhíveis,
// item ativo em azul claro e bloco "Conta" no rodapé.
export function Sidebar({ aberto, onFechar, recolhido, onRecolher }: Props) {
  const { isEquipe, podeAcessar, profile, isAdmin, signOut } = useAuth();
  const avisoIdeias = useAvisosIdeias();
  const [fechados, setFechados] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!aberto) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    const overflowAntes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflowAntes;
      window.removeEventListener('keydown', onKey);
    };
  }, [aberto, onFechar]);

  const visivel = (item: NavItem) =>
    !(item.equipeOnly && !isEquipe) && (item.comingSoon || podeAcessar(moduloKey(item)));

  const nome = profile?.nome ?? 'Equipe Startip';
  const iniciais = nome.replace(/\(.*?\)/g, '').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

  const nav = (
    <nav className="crm-nav" aria-label="Seções">
      {navGrupos.map((grupo) => {
        const itens = grupo.itens.filter(visivel);
        if (itens.length === 0) return null;
        const chave = grupo.titulo ?? 'topo';
        const fechado = !!grupo.titulo && fechados[chave];
        return (
          <div key={chave} className="crm-nav-group">
            {grupo.titulo && (
              <button
                type="button"
                className="crm-nav-head"
                aria-expanded={!fechado}
                onClick={() => setFechados((f) => ({ ...f, [chave]: !f[chave] }))}
              >
                <span>{grupo.titulo}</span>
                <svg viewBox="0 0 20 20" className="h-3 w-3" aria-hidden style={{ transform: fechado ? 'rotate(-90deg)' : undefined }}>
                  <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {!fechado && itens.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onFechar}
                className={({ isActive }) => `crm-nav-item${isActive ? ' crm-ativo' : ''}`}
              >
                {({ isActive }) => (
                  <>
                    <GlassIcon name={item.icon} tone={isActive ? 'brand' : 'slate'} className="h-[18px] w-[18px]" />
                    <span className="truncate">{item.label}</span>
                    {item.to === '/gestao-conteudo' && avisoIdeias && (
                      <span title={avisoIdeias.texto} className="crm-nav-count crm-nav-count-red">
                        {avisoIdeias.total > 99 ? '99+' : avisoIdeias.total}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );

  const conta = (
    <nav className="crm-nav crm-account" aria-label="Conta">
      <TemaToggle variant="menu" />
      <button type="button" className="crm-nav-item" onClick={() => void signOut()}>
        <GlassIcon name="logout" className="h-[18px] w-[18px]" tone="slate" />
        <span className="truncate">Sair</span>
      </button>
    </nav>
  );

  const workspace = (
    <div className="crm-ws">
      <div className="crm-ws-icon" aria-hidden>{iniciais || 'S'}</div>
      <div className="min-w-0">
        <div className="crm-ws-name">{nome}</div>
        <div className="crm-ws-sub">{profile?.cargo ?? (isAdmin ? 'ADMIN' : 'EQUIPE')}</div>
      </div>
    </div>
  );

  const colapsar = (
    <button type="button" className="crm-icon-btn" onClick={onRecolher} aria-label="Recolher menu" title="Recolher menu">
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" aria-hidden>
        <path d="M12 5 7 10l5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );

  return (
    <>
      {/* Desktop: cartão flutuante */}
      <aside className={`crm-sidebar hidden lg:flex${recolhido ? ' crm-recolhido' : ''}`} aria-label="Menu principal">
        <div className="crm-brand-row">
          <BrandMark sub="" />
          {colapsar}
        </div>
        {workspace}
        {nav}
        {conta}
      </aside>

      {/* Mobile: gaveta */}
      {aberto && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="fundo-escuro anim-fundo absolute inset-0 bg-slate-950/60" onClick={onFechar} aria-hidden />
          <aside className="crm-sidebar crm-gaveta anim-gaveta pt-seguro pb-seguro">
            <div className="crm-brand-row">
              <BrandMark sub="" />
              <button type="button" className="crm-icon-btn" onClick={onFechar} aria-label="Fechar menu">
                <GlassIcon name="x" className="h-[18px] w-[18px]" tone="slate" />
              </button>
            </div>
            {workspace}
            {nav}
            {conta}
          </aside>
        </div>
      )}
    </>
  );
}

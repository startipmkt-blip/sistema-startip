import { createBrowserRouter, createHashRouter } from 'react-router-dom';
import { AppShell } from '@/shared/layout/AppShell';
import { ProtectedRoute } from '@/shared/auth/ProtectedRoute';
import { RequireModulo } from '@/shared/auth/RequireModulo';
import { LoginPage } from '@/pages/LoginPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { HomeRedirect } from '@/app/HomeRedirect';
import { InicioPage } from '@/pages/InicioPage';
import { PortalShell } from '@/portal/PortalShell';
import { PortalRelatorios } from '@/portal/pages/PortalRelatorios';
import { PortalAndamento } from '@/portal/pages/PortalAndamento';
import { PortalReunioes } from '@/portal/pages/PortalReunioes';
import { PortalIndicacoes } from '@/portal/pages/PortalIndicacoes';
import { ClientesListPage } from '@/modules/clientes/pages/ClientesListPage';
import { ClienteDetailPage } from '@/modules/clientes/pages/ClienteDetailPage';
import { CrmPage } from '@/modules/crm/pages/CrmPage';
import { FinanceiroPage } from '@/modules/financeiro/pages/FinanceiroPage';
import { AreaClientePage } from '@/modules/area-cliente/pages/AreaClientePage';
import { ProcessosPage } from '@/modules/processos/pages/ProcessosPage';
import { MapasPage } from '@/modules/mapa-mental/pages/MapasPage';
import { MapaEditorPage } from '@/modules/mapa-mental/pages/MapaEditorPage';
import { IndicacaoPage } from '@/modules/indicacao/pages/IndicacaoPage';
import { OnboardingPage } from '@/modules/onboarding/pages/OnboardingPage';
import { DemandasPage } from '@/modules/demandas/pages/DemandasPage';
import { IdeiasPage } from '@/modules/ideias/pages/IdeiasPage';
import { GestaoConteudoPage } from '@/modules/gestao-conteudo/pages/GestaoConteudoPage';
import { UsuariosPage } from '@/modules/usuarios/pages/UsuariosPage';
import { ContratosPage } from '@/modules/contratos/pages/ContratosPage';
import { MetaAdsGestorPage } from '@/modules/meta-ads/pages/MetaAdsGestorPage';
import { TrafegoPage } from '@/modules/trafego/pages/TrafegoPage';
import { PainelGestorPage } from '@/modules/trafego/pages/PainelGestorPage';
import { DesignerPage } from '@/modules/designer/pages/DesignerPage';
import { AgendaPage } from '@/modules/agenda-visitas/pages/AgendaPage';
import { MarcarPage } from '@/modules/agenda-visitas/pages/MarcarPage';
import { Navigate } from 'react-router-dom';
import { MarketplacePublicoPage } from '@/pages/MarketplacePublicoPage';
import { CadastroPublicoPage } from '@/pages/CadastroPublicoPage';
import { FormularioPublicoPage } from '@/modules/formularios/pages/FormularioPublicoPage';
import { CentralClientePage } from '@/pages/CentralClientePage';
import { AprovacaoPublicaPage } from '@/pages/AprovacaoPublicaPage';
import { AprovacaoIdeiasPublicaPage } from '@/pages/AprovacaoIdeiasPublicaPage';
import { PortalStories } from '@/portal/pages/PortalStories';
import { IdeiasPublicaPage } from '@/modules/ideias-vip/pages/IdeiasPublicaPage';
import { PortalIdeias } from '@/portal/pages/PortalIdeias';
import { StoriesPage } from '@/modules/stories/pages/StoriesPage';
import { PortalAprovacao } from '@/portal/pages/PortalAprovacao';
import { CalendarioPublicoPage } from '@/pages/CalendarioPublicoPage';
import { PainelTvPage } from '@/pages/PainelTvPage';
import { PainelTvAdminPage } from '@/modules/painel-tv/pages/PainelTvAdminPage';
import { CsClientesPage } from '@/modules/cs-clientes/pages/CsClientesPage';
import { CsPublicoPage } from '@/pages/CsPublicoPage';
import { AlertasPage } from '@/modules/alertas/pages/AlertasPage';
import { OtimizacoesListaPage } from '@/modules/otimizacoes/pages/OtimizacoesListaPage';
import { OtimizacoesClientePage } from '@/modules/otimizacoes/pages/OtimizacoesClientePage';
import { OtimizacoesPublicaPage } from '@/pages/OtimizacoesPublicaPage';
import { OnboardingPublicoPage } from '@/pages/OnboardingPublicoPage';

// Padrão para módulos futuros: envolva a page em <RequireModulo modulo="chave">
// para respeitar a permissão do cargo.
// Build de prévia (página estática publicada como link) usa rotas por # porque não há servidor para reescrever caminhos.
const criarRouter = import.meta.env.VITE_PREVIEW_HASH === '1' ? createHashRouter : createBrowserRouter;

export const router = criarRouter([
  { path: '/login', element: <LoginPage /> },
  // Rota pública de auto-cadastro do cliente (sem auth).
  { path: '/cadastro/:slug', element: <CadastroPublicoPage /> },
  { path: '/formulario/:slug', element: <FormularioPublicoPage /> },
  { path: '/cs/:slug', element: <CsPublicoPage /> },
  { path: '/central/:slug', element: <CentralClientePage /> },
  { path: '/aprovar/:slug', element: <AprovacaoPublicaPage /> },
  { path: '/aprovar-criativos/:slug', element: <AprovacaoPublicaPage tipo="criativos" /> },
  { path: '/aprovar-ideias/:slug', element: <AprovacaoIdeiasPublicaPage /> },
  { path: '/calendario/:slug', element: <CalendarioPublicoPage /> },
  { path: '/ideias/:slug', element: <IdeiasPublicaPage /> },
  { path: '/tv/:slug', element: <PainelTvPage /> },
  { path: '/otim/:token', element: <OtimizacoesPublicaPage /> },
  { path: '/onb/:token', element: <OnboardingPublicoPage /> },
  { path: '/marcar/:slug', element: <MarcarPage /> },
  { path: '/marketplace', element: <MarketplacePublicoPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      { index: true, element: <HomeRedirect /> },
      // Portal externo do cliente
      {
        path: 'portal',
        element: <PortalShell />,
        children: [
          { index: true, element: <PortalRelatorios /> },
          { path: 'andamento', element: <PortalAndamento /> },
          { path: 'reunioes', element: <PortalReunioes /> },
          { path: 'aprovacao', element: <PortalAprovacao /> },
          { path: 'stories', element: <PortalStories /> },
          { path: 'ideias', element: <PortalIdeias /> },
          { path: 'indicacoes', element: <PortalIndicacoes /> },
        ],
      },
      // Aplicação interna (equipe)
      {
        element: <AppShell />,
        children: [
          { path: 'inicio', element: <InicioPage /> },
          { path: 'clientes', element: <RequireModulo modulo="clientes"><ClientesListPage /></RequireModulo> },
          { path: 'clientes/:id', element: <RequireModulo modulo="clientes"><ClienteDetailPage /></RequireModulo> },
          { path: 'crm', element: <RequireModulo modulo="crm"><CrmPage /></RequireModulo> },
          { path: 'financeiro', element: <RequireModulo modulo="financeiro"><FinanceiroPage /></RequireModulo> },
          { path: 'area-cliente', element: <RequireModulo modulo="area-cliente"><AreaClientePage /></RequireModulo> },
          { path: 'processos', element: <RequireModulo modulo="processos"><ProcessosPage /></RequireModulo> },
          { path: 'mapa-mental', element: <RequireModulo modulo="mapa-mental"><MapasPage /></RequireModulo> },
          { path: 'mapa-mental/:id', element: <RequireModulo modulo="mapa-mental"><MapaEditorPage /></RequireModulo> },
          { path: 'indicacao', element: <RequireModulo modulo="indicacao"><IndicacaoPage /></RequireModulo> },
          { path: 'onboarding', element: <RequireModulo modulo="onboarding"><OnboardingPage /></RequireModulo> },
          { path: 'designer', element: <RequireModulo modulo="conteudo"><DesignerPage /></RequireModulo> },
          { path: 'conteudo', element: <Navigate to="/designer" replace /> },
          { path: 'aprovacao-conteudo', element: <Navigate to="/gestao-conteudo" replace /> },
          { path: 'cs-clientes', element: <RequireModulo modulo="cs-clientes"><CsClientesPage /></RequireModulo> },
          { path: 'painel-tv', element: <RequireModulo modulo="painel-tv"><PainelTvAdminPage /></RequireModulo> },
          { path: 'datas-comemorativas', element: <Navigate to="/gestao-conteudo?aba=datas" replace /> },
          { path: 'demandas', element: <RequireModulo modulo="demandas"><DemandasPage /></RequireModulo> },
          { path: 'ideias', element: <RequireModulo modulo="ideias"><IdeiasPage /></RequireModulo> },
          { path: 'stories', element: <RequireModulo modulo="stories"><StoriesPage /></RequireModulo> },
          { path: 'gestao-conteudo', element: <RequireModulo modulo="gestao-conteudo"><GestaoConteudoPage /></RequireModulo> },
          { path: 'anotacoes', element: <Navigate to="/ideias?aba=anotacoes" replace /> },
          { path: 'usuarios', element: <RequireModulo modulo="usuarios"><UsuariosPage /></RequireModulo> },
          { path: 'contratos', element: <RequireModulo modulo="contratos"><ContratosPage /></RequireModulo> },
          { path: 'meta-ads',   element: <RequireModulo modulo="diretoria"><MetaAdsGestorPage /></RequireModulo> },
          { path: 'painel-cliente', element: <Navigate to="/area-cliente" replace /> },
          { path: 'trafego',    element: <RequireModulo modulo="diretoria"><TrafegoPage /></RequireModulo> },
          { path: 'painel-gestor', element: <RequireModulo modulo="diretoria"><PainelGestorPage /></RequireModulo> },
          { path: 'agenda', element: <RequireModulo modulo="agenda"><AgendaPage /></RequireModulo> },
          { path: 'alertas', element: <RequireModulo modulo="alertas"><AlertasPage /></RequireModulo> },
          { path: 'otimizacoes', element: <RequireModulo modulo="otimizacoes"><OtimizacoesListaPage /></RequireModulo> },
          { path: 'otimizacoes/:slug', element: <RequireModulo modulo="otimizacoes"><OtimizacoesClientePage /></RequireModulo> },
          { path: 'social-media', element: <Navigate to="/designer" replace /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);

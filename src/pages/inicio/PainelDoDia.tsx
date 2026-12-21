import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { useAuth } from '@/shared/auth/AuthProvider';
import { podeAcessarModulo } from '@/shared/auth/permissions';
import type { Profile } from '@/shared/types/database';

type Visao = 'socio' | 'designer' | 'social';

// O cargo é texto livre ("Designer/social media"), então detectamos por palavra.
// Sócio (admin) sempre vê a visão de gestão; quem acumula funções vê cada uma.
function visoesDe(p: Profile | null): Visao[] {
  if (!p) return [];
  const v: Visao[] = [];
  const cargo = (p.cargo ?? '').toLowerCase();
  if (p.papel === 'admin') v.push('socio');
  if (cargo.includes('design')) v.push('designer');
  if (cargo.includes('social')) v.push('social');
  return v;
}

const hojeISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const diasDesde = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const dataCurta = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${iso.slice(0, 10)}T12:00:00`));

interface Linha { id: string; titulo: string; detalhe: string; alerta?: boolean; to: string }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase.from as any;

async function aprovacoesPendentes(): Promise<Linha[]> {
  const { data, error } = await db()('conteudo_aprovacao')
    .select('id, titulo, enviado_em, created_at, clientes(nome)')
    .eq('status', 'pendente').eq('visivel_cliente', true).not('enviado_em', 'is', null)
    .order('enviado_em', { ascending: true }).limit(200);
  if (error) throw error;
  return (data ?? []).map((r: { id: string; titulo: string; enviado_em: string; clientes?: { nome: string } | null }) => {
    const d = diasDesde(r.enviado_em);
    return { id: r.id, titulo: r.titulo, detalhe: `${r.clientes?.nome ?? 'Cliente'} · aguardando há ${d}d`, alerta: d >= 7, to: '/gestao-conteudo' };
  });
}

async function postsProximos(): Promise<Linha[]> {
  const hoje = hojeISO();
  const fim = new Date(); fim.setDate(fim.getDate() + 7);
  const fimISO = `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, '0')}-${String(fim.getDate()).padStart(2, '0')}`;
  const { data, error } = await db()('conteudo_aprovacao')
    .select('id, titulo, dia_postagem, status, producao_status, clientes(nome)')
    .gte('dia_postagem', hoje).lte('dia_postagem', fimISO).is('publicado_em', null)
    .order('dia_postagem', { ascending: true }).limit(100);
  if (error) throw error;
  return (data ?? []).map((r: { id: string; titulo: string; dia_postagem: string; status: string; clientes?: { nome: string } | null }) => ({
    id: r.id, titulo: r.titulo,
    detalhe: `${r.clientes?.nome ?? 'Cliente'} · posta ${dataCurta(r.dia_postagem)}${r.status === 'pendente' ? ' · sem aprovação ainda' : ''}`,
    alerta: r.dia_postagem === hoje || r.status === 'pendente', to: '/gestao-conteudo',
  }));
}

async function filaDesigner(meuId: string | null): Promise<{ fila: Linha[]; aprovacao: number; minha: boolean }> {
  const { data, error } = await db()('designer_demandas')
    .select('id, titulo, status, prazo, responsavel_id, clientes(nome)')
    .in('status', ['a_fazer', 'em_andamento', 'alteracao']).order('prazo', { ascending: true, nullsFirst: false }).limit(300);
  if (error) throw error;
  type R = { id: string; titulo: string; status: string; prazo: string | null; responsavel_id: string | null; clientes?: { nome: string } | null };
  const todas = (data ?? []) as R[];
  const minhas = meuId ? todas.filter((r) => r.responsavel_id === meuId) : [];
  const base = minhas.length > 0 ? minhas : todas;
  const hoje = hojeISO();
  const rotulo: Record<string, string> = { a_fazer: 'a fazer', em_andamento: 'em andamento', alteracao: 'pediu alteração' };
  const fila = base.slice(0, 12).map((r) => ({
    id: r.id, titulo: r.titulo,
    detalhe: `${r.clientes?.nome ?? 'Cliente'} · ${rotulo[r.status] ?? r.status}${r.prazo ? ` · prazo ${dataCurta(r.prazo)}` : ''}`,
    alerta: r.status === 'alteracao' || (!!r.prazo && r.prazo <= hoje), to: '/designer',
  }));
  const { count } = await db()('designer_demandas').select('id', { count: 'exact', head: true }).eq('status', 'aprovacao');
  return { fila, aprovacao: count ?? 0, minha: minhas.length > 0 };
}

async function paradosDoSocio() {
  const hoje = hojeISO();
  const sete = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [aprov, design, vencemD, vencemDes] = await Promise.all([
    db()('conteudo_aprovacao').select('id', { count: 'exact', head: true }).eq('status', 'pendente').eq('visivel_cliente', true).not('enviado_em', 'is', null).lt('enviado_em', sete),
    db()('designer_demandas').select('id', { count: 'exact', head: true }).eq('status', 'aprovacao').lt('updated_at', sete),
    db()('demandas').select('id, titulo, prazo, clientes(nome)').neq('status', 'concluida').not('prazo', 'is', null).lte('prazo', hoje).order('prazo', { ascending: true }).limit(15),
    db()('designer_demandas').select('id, titulo, prazo, clientes(nome)').neq('status', 'concluido').not('prazo', 'is', null).lte('prazo', hoje).order('prazo', { ascending: true }).limit(15),
  ]);
  type V = { id: string; titulo: string; prazo: string; clientes?: { nome: string } | null };
  const linha = (r: V, to: string): Linha => ({
    id: `${to}${r.id}`, titulo: r.titulo,
    detalhe: `${r.clientes?.nome ?? 'Interna'} · ${r.prazo === hoje ? 'vence hoje' : `atrasada desde ${dataCurta(r.prazo)}`}`,
    alerta: r.prazo < hoje, to,
  });
  const vencem = [...((vencemD.data ?? []) as V[]).map((r) => linha(r, '/demandas')), ...((vencemDes.data ?? []) as V[]).map((r) => linha(r, '/designer'))]
    .sort((a, b) => Number(b.alerta) - Number(a.alerta));
  return { aprovParadas: aprov.count ?? 0, designParadas: design.count ?? 0, vencem };
}

function Caixa({ titulo, vazio, linhas, to, resumo }: { titulo: string; vazio: string; linhas: Linha[]; to: string; resumo?: string }) {
  return (
    <section className="glass flex flex-col p-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">{titulo}</h3>
        <Link to={to} className="text-xs text-brand-300 hover:underline">Abrir →</Link>
      </div>
      {resumo && <p className="mb-2 text-xs text-slate-400">{resumo}</p>}
      {linhas.length === 0 ? (
        <p className="py-3 text-xs text-slate-400">{vazio}</p>
      ) : (
        <ul className="flex max-h-72 flex-col divide-y divide-white/5 overflow-y-auto">
          {linhas.map((l) => (
            <li key={l.id}>
              <Link to={l.to} className="flex items-start gap-2 py-2 hover:bg-white/5">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${l.alerta ? 'bg-red-400' : 'bg-brand-400'}`} aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-sm text-slate-100">{l.titulo}</span>
                  <span className="block truncate text-xs text-slate-400">{l.detalhe}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PainelSocial() {
  const aprov = useQuery({ queryKey: ['inicio', 'social', 'aprovacoes'], queryFn: aprovacoesPendentes, retry: false });
  const prox = useQuery({ queryKey: ['inicio', 'social', 'prazos'], queryFn: postsProximos, retry: false });
  const a = aprov.data ?? [];
  return (
    <>
      <Caixa titulo="Minhas aprovações" to="/gestao-conteudo" linhas={a.slice(0, 15)}
        resumo={a.length ? `${a.length} aguardando o cliente · ${a.filter((x) => x.alerta).length} há 7 dias ou mais` : undefined}
        vazio={aprov.isLoading ? 'Carregando…' : 'Nenhuma aprovação pendente.'} />
      <Caixa titulo="Prazos: posts dos próximos 7 dias" to="/gestao-conteudo" linhas={prox.data ?? []}
        vazio={prox.isLoading ? 'Carregando…' : 'Nenhum post agendado para os próximos 7 dias.'} />
    </>
  );
}

function PainelDesigner({ meuId }: { meuId: string | null }) {
  const q = useQuery({ queryKey: ['inicio', 'designer', meuId], queryFn: () => filaDesigner(meuId), retry: false });
  const d = q.data;
  return (
    <Caixa titulo={d?.minha ? 'Minha fila' : 'Fila do designer'} to="/designer" linhas={d?.fila ?? []}
      resumo={d ? `${d.aprovacao} peça(s) aguardando aprovação${d.minha ? '' : ' · nenhuma atribuída a você, mostrando a fila toda'}` : undefined}
      vazio={q.isLoading ? 'Carregando…' : 'Fila vazia.'} />
  );
}

function PainelSocio() {
  const q = useQuery({ queryKey: ['inicio', 'socio'], queryFn: paradosDoSocio, retry: false });
  const d = q.data;
  const resumo = d ? `${d.aprovParadas} aprovações de cliente paradas há 7+ dias · ${d.designParadas} peças do designer em aprovação há 7+ dias` : undefined;
  return (
    <Caixa titulo="Parado e vencendo hoje" to="/demandas" linhas={d?.vencem ?? []} resumo={resumo}
      vazio={q.isLoading ? 'Carregando…' : 'Nada vencido ou vencendo hoje.'} />
  );
}

export function PainelDoDia() {
  const { profile } = useAuth();
  if (IS_DEMO || !profile) return null;
  const visoes = visoesDe(profile);
  if (visoes.length === 0) return null;
  const veSocial = visoes.includes('social') && podeAcessarModulo(profile, 'gestao-conteudo');
  const veDesigner = visoes.includes('designer') && podeAcessarModulo(profile, 'conteudo');
  return (
    <section>
      <h2 className="mb-3 text-[17px] font-semibold text-slate-100">Seu dia</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {visoes.includes('socio') && <PainelSocio />}
        {veDesigner && <PainelDesigner meuId={profile.id} />}
        {veSocial && <PainelSocial />}
      </div>
    </section>
  );
}

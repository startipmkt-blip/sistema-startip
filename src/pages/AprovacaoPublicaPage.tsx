import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { driveInfo } from '@/modules/gestao-conteudo/types';
import { rotuloSemana, semanasRotuladas } from '@/modules/gestao-conteudo/lib/semanas';
import { PreviaInstagram } from '@/modules/gestao-conteudo/components/PreviaInstagram';
import { GradeInstagram } from '@/modules/gestao-conteudo/components/GradeInstagram';
import { Card } from '@/shared/ui/Card';
import { Badge } from '@/shared/ui/Badge';
import { Spinner } from '@/shared/ui/Spinner';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { BrandMark } from '@/shared/ui/BrandMark';
import { GlassIcon, glassify } from '@/shared/ui/GlassIcon';
import { Linkify } from '@/shared/ui/Linkify';
import { LogoCliente } from '@/shared/ui/LogoCliente';
import { confirmar } from '@/shared/ui/ConfirmDialog';

interface Ideia {
  id: string;
  titulo: string;
  descricao: string;
  formato: string;
  semana: number;
  dia_postagem: string | null;
  status: 'pendente' | 'aprovado' | 'reprovado';
  justificativa: string;
  mes_referencia: string;
  link_drive?: string | null;
  etapa?: string;
  decidido_em?: string | null;
  legenda?: string;
  hora_postagem?: string | null;
  capa_url?: string | null;
  votos?:{ aprovador_id: string; decisao: 'aprovado' | 'reprovado'; justificativa: string }[];
}

interface Dados {
  cliente: { id: string; nome: string; logo_url: string | null; instagram?: string | null; foto_url?: string | null };
  mes: string;
  meses: string[];
  ideias: Ideia[];
  /** 2+ => aprovação em conjunto: todos precisam aprovar. */
  aprovadores?: { id: string; nome: string }[];
}

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/aprovacao-publica`;

const FORMATO_LABEL: Record<string, string> = {
  reels: 'Reels', carrossel: 'Carrossel', estatico: 'Estático', story: 'Story', video: 'Vídeo',
};

const FORMATO_CRIATIVO_LABEL: Record<string, string> = { estatico: 'Imagem', reels: 'Vídeo', carrossel: 'Carrossel' };

function formatMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

/**
 * Semana que o link abre: a que tem algo esperando decisão (da atual em diante; senão a
 * mais recente). Sem pendência, a semana de hoje ou a última com conteúdo.
 */
function semanaInicial(mes: string, ideias: Ideia[], pendente: (i: Ideia) => boolean): number {
  const d = new Date();
  const hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const semanas = semanasRotuladas(mes);
  const atual = hoje > (semanas.at(-1)?.fim ?? '') ? 99 : semanas.find((s) => hoje >= s.ini && hoje <= s.fim)?.numero ?? 0;
  const numeros = (lista: Ideia[]) => [...new Set(lista.map((i) => i.semana))].sort((a, b) => a - b);
  const comPendencia = numeros(ideias.filter(pendente));
  const todas = numeros(ideias);
  return comPendencia.find((n) => n >= atual) ?? comPendencia.at(-1) ?? todas.find((n) => n >= atual) ?? todas.at(-1) ?? 1;
}

/** `tipo="criativos"`: link próprio de aprovação dos criativos de tráfego pago (/aprovar-criativos/:slug). */
export function AprovacaoPublicaPage({ tipo }: { tipo?: 'criativos' } = {}) {
  const criativos = tipo === 'criativos';
  const rotulo = criativos ? 'criativo' : 'conteúdo';
  const { slug = '' } = useParams<{ slug: string }>();
  const [query] = useSearchParams();
  const mesDoLink = query.get('mes') ?? undefined;
  const [previa, setPrevia] = useState<Ideia | null>(null);
  const [grade, setGrade] = useState(false);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mes, setMes] = useState<string | null>(null);
  const [reprovar, setReprovar] = useState<Ideia | null>(null);
  const [justificativa, setJustificativa] = useState('');
  const [salvando, setSalvando] = useState(false);
  const chaveAprovador = `aprovador-${slug}${criativos ? '-criativos' : ''}`;
  const [aprovadorId, setAprovadorId] = useState<string>(() => {
    try { return localStorage.getItem(chaveAprovador) ?? ''; } catch { return ''; }
  });
  function escolherAprovador(id: string) {
    setAprovadorId(id);
    try { localStorage.setItem(chaveAprovador, id); } catch { /* sem storage */ }
  }

  // Escolhida uma vez por mês: aprovar não pode trocar a semana que o cliente está vendo.
  const [escolha, setEscolha] = useState<{ mes: string; semana: number | 'todas' } | null>(null);
  useEffect(() => {
    if (!dados || escolha?.mes === dados.mes) return;
    const pendente = (i: Ideia) => i.status === 'pendente' && !i.votos?.some((v) => v.aprovador_id === aprovadorId);
    setEscolha({ mes: dados.mes, semana: semanaInicial(dados.mes, dados.ideias, pendente) });
  }, [dados, escolha, aprovadorId]);

  // Mesmo tema claro do sistema (vale também para os modais), só enquanto o link está aberto.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const jaEra = html.classList.contains('light');
    html.classList.add('light');
    return () => { if (!jaEra) html.classList.remove('light'); };
  }, []);

  async function carregar(mesAlvo?: string) {
    try {
      const u = new URL(FN_URL);
      u.searchParams.set('slug', slug);
      if (criativos) u.searchParams.set('tipo', 'criativos');
      if (mesAlvo) u.searchParams.set('mes', mesAlvo);
      const r = await fetch(u.toString(), { cache: 'no-store' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error ?? 'erro');
      setDados(body as Dados);
      setMes((body as Dados).mes);
      // modal aberto acompanha o dado novo (link/status trocados pela equipe)
      setPrevia((atual) => (atual ? (body as Dados).ideias.find((i) => i.id === atual.id) ?? atual : atual));
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  useEffect(() => { void carregar(mesDoLink); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [slug]);

  // aba aberta há tempo: busca de novo ao voltar o foco e a cada 60s
  const mesRef = useRef<string | null>(null);
  mesRef.current = mes;
  useEffect(() => {
    const recarregar = async () => {
      if (document.visibilityState === 'visible') void carregar(mesRef.current ?? mesDoLink);
    };
    const t = window.setInterval(recarregar, 60_000);
    document.addEventListener('visibilitychange', recarregar);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', recarregar); };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  async function postsDoMes(m: string): Promise<Ideia[]> {
    const u = new URL(FN_URL);
    u.searchParams.set('slug', slug);
    u.searchParams.set('mes', m);
    const r = await fetch(u.toString(), { cache: 'no-store' });
    if (!r.ok) throw new Error('erro');
    return ((await r.json()) as Dados).ideias;
  }

  async function decidir(id: string, status: 'aprovado' | 'reprovado', just = '') {
    setSalvando(true);
    try {
      const r = await fetch(FN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, id, status, justificativa: just, aprovador_id: aprovadorId || undefined }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error ?? 'erro');
      await carregar(mes ?? undefined);
      setReprovar(null); setJustificativa('');
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function desfazer(i: Ideia) {
    const oQue = i.status === 'pendente' ? 'o seu voto' : i.status === 'aprovado' ? 'a aprovação' : 'a reprovação';
    if (!(await confirmar(`Voltar atrás ${oQue} de "${i.titulo}"?\n\nEle volta para "Aguardando" e você pode decidir de novo.`))) return;
    setSalvando(true);
    try {
      const r = await fetch(FN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, id: i.id, acao: 'desfazer', aprovador_id: aprovadorId || undefined }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error ?? 'erro');
      await carregar(mes ?? undefined);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function aprovarTodos() {
    const alvo = mes ?? dados?.mes;
    if (!alvo) return;
    const n = dados?.ideias.filter((i) => i.status === 'pendente').length ?? 0;
    if (!confirm(`Aprovar todos os ${n} ${rotulo}s pendentes deste mês?

Se algum precisar de ajuste, use "Não aprovado" nele antes.`)) return;
    setSalvando(true);
    try {
      const r = await fetch(FN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug, mes: alvo, acao: 'aprovar_todos', aprovador_id: aprovadorId || undefined,
          ...(criativos ? { tipo: 'criativos' } : {}),
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error ?? 'erro');
      await carregar(alvo);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  if (erro) return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-md p-6 text-center">
        <div className="mb-3 text-3xl"><GlassIcon name="alert" /></div>
        <div className="text-slate-100">{erro}</div>
      </Card>
    </div>
  );
  if (!dados) return <div className="flex min-h-screen items-center justify-center bg-slate-50"><Spinner /></div>;

  const c = dados.cliente;
  const aprovadores = dados.aprovadores ?? [];
  const emConjunto = aprovadores.length >= 2;
  const eu = aprovadores.find((a) => a.id === aprovadorId);
  const meuVoto = (i: Ideia) => i.votos?.find((v) => v.aprovador_id === aprovadorId);
  // Em conjunto: "pendente para mim" = ainda não decidido e eu ainda não votei.
  const pendentes = dados.ideias.filter(
    (i) => i.status === 'pendente' && (!emConjunto || (eu && !meuVoto(i))),
  ).length;
  const podeDecidir = !emConjunto || !!eu;
  const semanas = [...new Set(dados.ideias.map((i) => i.semana))].sort((a, b) => a - b);
  const semanaSel = escolha?.mes === dados.mes ? escolha.semana : 'todas';
  const pendentesDa = (n: number) => dados.ideias.filter(
    (i) => i.semana === n && i.status === 'pendente' && (!emConjunto || (eu && !meuVoto(i))),
  ).length;
  // "Aprovar todos" vale para o mês: só aparece se nada pendente estiver fora da tela.
  const tudoNaTela = criativos || grade || semanaSel === 'todas' || pendentesDa(semanaSel) === pendentes;
  // Mesmas regras do servidor (ação 'desfazer'): até 24h e antes de a equipe programar.
  const podeVoltarAtras = (i: Ideia) => {
    if (i.status === 'pendente' || (i.etapa !== 'aprovado' && i.etapa !== 'reprovado')) return false;
    if (!i.decidido_em || Date.now() - new Date(i.decidido_em).getTime() > 24 * 60 * 60 * 1000) return false;
    if (!emConjunto) return true;
    if (!eu) return false;
    return i.status === 'aprovado' || meuVoto(i)?.decisao === 'reprovado';
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex justify-center"><BrandMark sub="" /></div>
        <header className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-glass sm:p-5">
          {c.logo_url && <LogoCliente src={c.logo_url} alt="" className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 object-contain p-1" />}
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-500">
              {criativos ? 'Aprovação de criativos · Tráfego pago' : 'Aprovação de conteúdo'}
            </p>
            <h1 className="mt-0.5 truncate font-display text-2xl font-bold tracking-tight text-slate-900">{c.nome}</h1>
          </div>
        </header>

        {emConjunto && (
          <div className="rounded-2xl border border-brand-400/30 bg-brand-500/10 p-4 text-center">
            <p className="text-sm font-semibold text-slate-900">Este {rotulo} é aprovado em conjunto.</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Cada pessoa aprova por si e o {rotulo} só fica aprovado quando todos aprovarem. Quem está aprovando agora?
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {aprovadores.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => escolherAprovador(a.id)}
                  className={`rounded-full border px-4 py-1.5 text-sm font-medium ${
                    a.id === aprovadorId
                      ? 'border-brand-500 bg-brand-500 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {a.nome}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Seletor de mês */}
        <div className="flex flex-wrap justify-center gap-2">
          {(dados.meses.length ? dados.meses : [dados.mes]).map((m) => (
            <button
              key={m}
              onClick={() => void carregar(m)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                m === mes ? 'border-brand-200 bg-brand-50 text-brand-600' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {formatMes(m)}
            </button>
          ))}
        </div>

        <div className="text-center text-sm text-slate-500">
          {glassify(dados.ideias.length === 0 ? `Nenhum ${rotulo} publicado neste mês ainda.` :
            pendentes === 0 ? `✅ Todos os ${rotulo}s deste mês já foram decididos.` :
              emConjunto && !eu ? 'Escolha seu nome acima para aprovar.' :
                pendentes === 0 && dados.ideias.some((i) => i.status === 'pendente')
                  ? 'Você já decidiu tudo o que era seu. Aguardando os demais aprovadores.'
                  : `${pendentes} ${rotulo}(s) aguardando sua decisão.`)}
        </div>

        {pendentes >= 2 && tudoNaTela && (
          <div className="flex justify-center">
            <Button onClick={() => void aprovarTodos()} disabled={salvando}>
              <GlassIcon name="check-circle" /> Aprovar todos os {pendentes} pendentes
            </Button>
          </div>
        )}

        {!criativos && (
          <div className="mx-auto flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-glass">
            {[false, true].map((g) => (
              <button
                key={String(g)}
                type="button"
                onClick={() => setGrade(g)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  g === grade ? 'bg-brand-50 text-brand-600' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {g ? 'Grade do Instagram' : 'Lista'}
              </button>
            ))}
          </div>
        )}

        {!criativos && !grade && semanas.length > 1 && (
          <div className="flex flex-wrap justify-center gap-2">
            {[...semanas, 'todas' as const].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setEscolha({ mes: dados.mes, semana: n })}
                aria-pressed={n === semanaSel}
                className={`rounded-full border px-4 py-2 text-sm font-medium ${
                  n === semanaSel ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {n === 'todas' ? 'Mês todo' : `Semana ${n}`}
                {n !== 'todas' && pendentesDa(n) > 0 && (
                  <span className="ml-2 rounded-full bg-amber-400 px-1.5 text-xs font-bold text-black">{pendentesDa(n)}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {grade && (
          <GradeInstagram
            perfil={c}
            posts={dados.ideias}
            mesesAnteriores={dados.meses.filter((m) => m < dados.mes).slice(0, 3)}
            carregarMes={postsDoMes}
            abrir={setPrevia}
          />
        )}

        {/* Conteúdos agrupados por semana; criativos de tráfego não têm semana: lista única */}
        <div className={grade ? 'hidden' : 'space-y-6'}>
          {/* Semanas vindas dos próprios posts: meses com 5 sábados têm semana 5, e
              uma lista fixa escondia esses posts (que o "Aprovar todos" ainda aprovava). */}
          {(criativos ? [0] : semanas.filter((n) => semanaSel === 'todas' || n === semanaSel)).map((semana) => {
            const daSemana = criativos ? dados.ideias : dados.ideias.filter((i) => i.semana === semana);
            if (daSemana.length === 0) return null;
            return (
              <section key={semana}>
                {!criativos && (
                  <div className="mb-3 flex items-center gap-3">
                    <span className="text-sm font-semibold text-slate-900">
                      {rotuloSemana(dados.mes, semana)}
                    </span>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>
                )}
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  {daSemana.map((i) => (
                    <div key={i.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-glass sm:p-5">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge tone="slate">{(criativos ? FORMATO_CRIATIVO_LABEL[i.formato] : undefined) ?? FORMATO_LABEL[i.formato] ?? i.formato}</Badge>
                        <Badge tone={i.status === 'aprovado' ? 'green' : i.status === 'reprovado' ? 'red' : 'amber'}>
                          {i.status === 'pendente' ? 'Aguardando' : i.status === 'aprovado'
                            ? (i.etapa === 'programado' ? 'Aprovado · programado' : 'Aprovado')
                            : 'Reprovado'}
                        </Badge>
                        {i.dia_postagem && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                            <GlassIcon name="calendar" /> postar em {new Date(`${i.dia_postagem}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })}
                            {i.hora_postagem && ` às ${i.hora_postagem.slice(0, 5)}`}
                          </span>
                        )}
                      </div>
                      {driveInfo(i.link_drive).previewUrl ? (
                        <div className="mb-3">
                          <PreviaInstagram post={i} perfil={c} patrocinado={criativos} compacta />
                          <a
                            href={driveInfo(i.link_drive).abrirUrl}
                            target="_blank" rel="noreferrer noopener"
                            className="mt-1.5 block text-center text-xs text-brand-300 hover:underline"
                          >
                            Ver o arquivo original no Drive ↗
                          </a>
                        </div>
                      ) : driveInfo(i.link_drive).abrirUrl ? (
                        <a
                          href={driveInfo(i.link_drive).abrirUrl}
                          target="_blank" rel="noreferrer noopener"
                          className="mb-3 block rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-center text-sm text-brand-300 hover:bg-white/10"
                        >
                          Abrir material no Drive ↗
                        </a>
                      ) : null}
                      <h3 className="mb-1.5 text-base font-semibold text-slate-900">{i.titulo}</h3>
                      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600"><Linkify texto={i.descricao} /></p>
                      {i.legenda && !driveInfo(i.link_drive).previewUrl && (
                        <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3">
                          <p className="mb-1 text-xs font-semibold text-slate-400">Legenda do Instagram</p>
                          <p className="whitespace-pre-line break-words text-sm text-slate-200">{i.legenda}</p>
                        </div>
                      )}
                      {emConjunto && i.status !== 'reprovado' && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {aprovadores.map((a) => {
                            const v = i.votos?.find((x) => x.aprovador_id === a.id);
                            const aprovou = v?.decisao === 'aprovado' || (!v && i.status === 'aprovado');
                            return (
                              <span
                                key={a.id}
                                className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                                  aprovou ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-300 ring-amber-500/30'}`}
                              >
                                {aprovou ? '✓' : '…'} {a.nome}
                              </span>
                            );
                          })}
                        </div>
                      )}
                      {i.status === 'reprovado' && i.justificativa && (
                        <div className="mt-3 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-300">
                          <strong>Alteração pedida:</strong> {i.justificativa}
                        </div>
                      )}
                      {i.status === 'pendente' && emConjunto && eu && meuVoto(i) && (
                        <p className="mt-4 rounded-lg bg-emerald-500/10 p-2 text-center text-xs text-emerald-300">
                          Você ({eu.nome}) já aprovou. Aguardando: {
                            aprovadores.filter((a) => !i.votos?.some((v) => v.aprovador_id === a.id && v.decisao === 'aprovado'))
                              .map((a) => a.nome).join(', ') || '—'}.{' '}
                          <button onClick={() => void desfazer(i)} disabled={salvando} className="underline hover:text-emerald-200">
                            Voltar atrás
                          </button>
                        </p>
                      )}
                      {podeVoltarAtras(i) && (
                        <div className="mt-3 text-right">
                          <button
                            onClick={() => void desfazer(i)}
                            disabled={salvando}
                            className="text-xs text-slate-400 underline hover:text-slate-200 disabled:opacity-50"
                          >
                            Errei, voltar atrás
                          </button>
                        </div>
                      )}
                      {i.status === 'pendente' && !(emConjunto && eu && meuVoto(i)) && (
                        <div className="mt-4 flex gap-2">
                          <Button onClick={() => void decidir(i.id, 'aprovado')} disabled={salvando || !podeDecidir} className="flex-1">
                            <GlassIcon name="check-circle" /> Aprovado
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() => { setReprovar(i); setJustificativa(''); }}
                            disabled={salvando || !podeDecidir}
                            className="flex-1"
                          >
                            <GlassIcon name="x-circle" /> Não aprovado
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <footer className="pt-6 text-center text-xs text-slate-500">
          Suas decisões são registradas na nossa plataforma. Dúvidas? Fale com seu gerente.
        </footer>
      </div>

      <Modal
        open={reprovar !== null}
        onClose={() => setReprovar(null)}
        title={reprovar ? `Por que não aprovou "${reprovar.titulo}"?` : ''}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            Conte o motivo e <strong>qual alteração você quer</strong> — a equipe vai refazer com base no que você escrever.
          </p>
          <textarea
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            rows={5}
            placeholder="Ex: trocar a música, deixar o logo maior e cortar os 3 primeiros segundos…"
            className="w-full rounded-md border border-white/10 bg-white/5 p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-brand-400 focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReprovar(null)}>Cancelar</Button>
            <Button
              onClick={() => reprovar && void decidir(reprovar.id, 'reprovado', justificativa)}
              disabled={salvando || justificativa.trim().length < 5}
            >
              Enviar pedido de alteração
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={previa !== null}
        onClose={() => setPrevia(null)}
        size="md"
        semBlur
        title={previa?.titulo ?? ''}
      >
        {previa && driveInfo(previa.link_drive).previewUrl && (
          <div className="space-y-3">
            <PreviaInstagram key={previa.id} post={previa} perfil={c} patrocinado={criativos} />
            <a
              href={driveInfo(previa.link_drive).abrirUrl}
              target="_blank" rel="noreferrer noopener"
              className="block text-center text-xs text-brand-300 hover:underline"
            >
              Ver o arquivo original no Drive ↗
            </a>
            {previa.status === 'pendente' && (
              <div className="flex gap-2">
                <Button className="flex-1" disabled={salvando || !podeDecidir}
                  onClick={() => { const i = previa; setPrevia(null); void decidir(i.id, 'aprovado'); }}>
                  <GlassIcon name="check-circle" /> Aprovado
                </Button>
                <Button variant="secondary" className="flex-1" disabled={salvando || !podeDecidir}
                  onClick={() => { const i = previa; setPrevia(null); setReprovar(i); setJustificativa(''); }}>
                  <GlassIcon name="x-circle" /> Não aprovado
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

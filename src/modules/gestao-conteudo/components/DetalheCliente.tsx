import { useMemo, useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Input } from '@/shared/ui/Input';
import { Modal } from '@/shared/ui/Modal';
import { Select } from '@/shared/ui/Select';
import { Textarea } from '@/shared/ui/Textarea';
import {
  linkAprovacao, useCopiarMesAnterior, useEnviarParaAprovacao, useExcluirPost,
  useLembrarCliente, useMoverPosts, useMudarEtapa, useReenviarAlterados, useSalvarMeta,
} from '@/modules/gestao-conteudo/api/gestaoApi';
import {
  ETAPAS, deslocarMes, driveInfo, mensagemAprovacao, mesLabel, pendenciaPublicacao, type Etapa, type Post,
} from '@/modules/gestao-conteudo/types';
import { useLigarPublicacao } from '@/modules/gestao-conteudo/api/publicacaoApi';
import { ContaInstagram } from './ContaInstagram';
import { alertasDoCliente, contar, etapaExibida, textoTempoMedio, type ClienteGestao } from '@/modules/gestao-conteudo/utils';
import { semanasRotuladas } from '@/modules/gestao-conteudo/lib/semanas';
import { videoDriveUrl } from './VideoDrive';
import { PostCard } from './PostCard';
import { AprovadoresModal } from './AprovadoresModal';
import { useAprovadores, useVotosDoCliente } from '@/modules/gestao-conteudo/api/aprovadoresApi';
import { PostFormModal } from './PostFormModal';
import { PreviaDrive } from './PreviaDrive';
import { VincularGrupoAviso } from './VincularGrupoAviso';
import { GlassIcon, glassify } from '@/shared/ui/GlassIcon';
import { confirmar } from '@/shared/ui/ConfirmDialog';

type Agrupar = 'semanas' | 'etapas';

interface Props {
  cliente: ClienteGestao;
  mes: string;
  mesAtual: boolean;
  posts: Post[];
  etapaFiltro: Etapa | '';
}

export function DetalheCliente({ cliente, mes, mesAtual, posts, etapaFiltro }: Props) {
  const mudarEtapa = useMudarEtapa();
  const excluir = useExcluirPost();
  const enviar = useEnviarParaAprovacao();
  const lembrar = useLembrarCliente();
  const reenviar = useReenviarAlterados();
  const copiar = useCopiarMesAnterior();
  const mover = useMoverPosts();
  const salvarMeta = useSalvarMeta();
  const ligarPublicacao = useLigarPublicacao();
  const automatico = !!cliente.publicar_instagram;

  const [agrupar, setAgrupar] = useState<Agrupar>('semanas');
  const [aprovadoresAberto, setAprovadoresAberto] = useState(false);
  const aprovadoresQ = useAprovadores(cliente.id);
  const aprovadoresAtivos = (aprovadoresQ.data ?? []).filter((a) => a.ativo);
  const votosQ = useVotosDoCliente(
    cliente.id,
    aprovadoresAtivos.length >= 2 ? posts.filter((p) => p.etapa === 'enviado').map((p) => p.id) : [],
  );
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Post | undefined>();
  const [semanaNova, setSemanaNova] = useState(1);
  const [previa, setPrevia] = useState<Post | null>(null);
  const [porSemana, setPorSemana] = useState(String(cliente.conteudos_por_semana ?? 0));
  const [porMes, setPorMes] = useState(String(cliente.posts_por_mes ?? 0));
  const [mensagemEnvio, setMensagemEnvio] = useState<string | null>(null);
  const [moverAberto, setMoverAberto] = useState(false);
  const [mesDestino, setMesDestino] = useState(() => deslocarMes(mes, 1));
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const semanasMes = useMemo(() => semanasRotuladas(mes), [mes]);
  const visiveis = etapaFiltro ? posts.filter((p) => etapaExibida(p) === etapaFiltro) : posts;
  const n = contar(posts);
  const alertas = alertasDoCliente(
    { ...cliente, conteudos_por_semana: Number(porSemana) || 0, posts_por_mes: Number(porMes) || 0 },
    posts, mesAtual, mes,
  );
  const tempo = textoTempoMedio(posts);
  const link = cliente.central_slug ? linkAprovacao(cliente.central_slug, mes) : null;
  const aguardando = posts.filter((p) => p.etapa === 'enviado');
  const alterados = posts.filter((p) => p.refeito && (p.etapa === 'editado' || p.etapa === 'em_edicao'));
  const metaMes = Number(porMes) > 0 ? Number(porMes) : 0;

  const ok = (texto: string) => setAviso({ tipo: 'ok', texto });
  const erro = (e: unknown) => setAviso({ tipo: 'erro', texto: (e as Error).message });

  function alternar(id: string) {
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  function enviarSelecionados() {
    const escolhidos = posts.filter((p) => selecionados.includes(p.id));
    const semArquivo = escolhidos.filter((p) => driveInfo(p.link_drive).tipo === 'invalido').length;
    if (semArquivo && !confirm(`⚠ ${semArquivo} conteúdo(s) sem link do Drive válido (o cliente não verá a prévia). Continuar?`)) return;
    // legenda preenchida depois da aprovação obriga o cliente a aprovar de novo
    const incompletos = automatico ? escolhidos.filter((p) => pendenciaPublicacao(p).length > 0).length : 0;
    if (incompletos && !confirm(`⚠ ${incompletos} conteúdo(s) sem data, hora, legenda ou arquivo para publicar no Instagram. A legenda precisa estar pronta antes da aprovação. Enviar mesmo assim?`)) return;
    setAviso(null);
    setMensagemEnvio(mensagemAprovacao({ link: link ?? '(link do cliente)' }));
  }

  async function alternarPublicacao() {
    const pergunta = automatico
      ? `Desligar a publicação automática no Instagram de ${cliente.nome}?`
      : `Ligar a publicação automática no Instagram de ${cliente.nome}? Os posts aprovados pelo cliente passam a ser agendados.`;
    if (!(await confirmar(pergunta))) return;
    setAviso(null);
    ligarPublicacao.mutate(
      { clienteId: cliente.id, ligar: !automatico },
      { onSuccess: () => ok(automatico ? 'Publicação automática desligada.' : 'Publicação automática ligada.'), onError: erro },
    );
  }

  function confirmarEnvio() {
    if (mensagemEnvio === null) return;
    const texto = mensagemEnvio;
    setAviso(null);
    // Aquece o cache dos vídeos: o cliente abre o link já com o Reels pronto para tocar.
    for (const p of posts.filter((x) => selecionados.includes(x.id) && x.formato === 'reels')) {
      const id = driveInfo(p.link_drive).id;
      if (id) void fetch(videoDriveUrl(id), { headers: { Range: 'bytes=0-0' } }).catch(() => {});
    }
    enviar.mutate(
      { clienteId: cliente.id, clienteNome: cliente.nome, slug: cliente.central_slug, mes, ids: selecionados, texto },
      {
        onSuccess: () => { setMensagemEnvio(null); setSelecionados([]); ok('Enviado! O cliente recebeu o link de aprovação no WhatsApp.'); },
        onError: (e) => { setMensagemEnvio(null); erro(e); },
      },
    );
  }

  async function lembrarAgora() {
    if (!(await confirmar(`Reenviar o link de aprovação para ${cliente.nome} (${aguardando.length} aguardando)?`))) return;
    setAviso(null);
    lembrar.mutate(
      { clienteId: cliente.id, clienteNome: cliente.nome, slug: cliente.central_slug, mes, ids: aguardando.map((p) => p.id) },
      { onSuccess: () => ok('Lembrete enviado ao cliente.'), onError: erro },
    );
  }

  function reenviarAlterados() {
    const semArquivo = alterados.filter((p) => driveInfo(p.link_drive).tipo === 'invalido').length;
    if (semArquivo && !confirm(`⚠ ${semArquivo} conteúdo(s) sem link do Drive válido (o cliente não verá a prévia). Reenviar mesmo assim?`)) return;
    setAviso(null);
    reenviar.mutate(
      { clienteId: cliente.id, slug: cliente.central_slug, mes, ids: alterados.map((p) => p.id) },
      {
        onSuccess: () => ok('Reenviado! O grupo do cliente foi avisado de que o material foi alterado.'),
        onError: erro,
      },
    );
  }

  async function copiarMesAnterior() {
    const origem = deslocarMes(mes, -1);
    if (!confirm(
      `Copiar o planejamento de ${mesLabel(origem)} para ${mesLabel(mes)}?\n\n` +
      'Os conteúdos entram como "Em edição", sem arquivos do Drive. Itens com mesmo título e semana são ignorados.',
    )) return;
    setAviso(null);
    copiar.mutate(
      { clienteId: cliente.id, mesOrigem: origem, mesDestino: mes },
      {
        onSuccess: (qtd) => ok(qtd > 0 ? `${qtd} conteúdo(s) copiado(s) de ${mesLabel(origem)}.` : 'Nada novo para copiar.'),
        onError: erro,
      },
    );
  }

  function abrirMover() {
    setMesDestino(deslocarMes(mes, 1));
    setMoverAberto(true);
  }

  function confirmarMover() {
    const escolhidos = posts.filter((p) => selecionados.includes(p.id));
    setAviso(null);
    mover.mutate(
      { posts: escolhidos, mesDestino },
      {
        onSuccess: (qtd) => {
          setMoverAberto(false);
          setSelecionados([]);
          ok(`${qtd} conteúdo(s) movido(s) para ${mesLabel(mesDestino)}.`);
        },
        onError: (e) => { setMoverAberto(false); erro(e); },
      },
    );
  }

  function abrirNovo(semana: number) {
    setEditando(undefined); setSemanaNova(semana); setFormAberto(true);
  }

  const renderCard = (p: Post) => (
    <PostCard
      key={p.id} post={p}
      automatico={automatico}
      selecionado={selecionados.includes(p.id)}
      onSelecionar={() => alternar(p.id)}
      onEtapa={(etapa) => mudarEtapa.mutate({ id: p.id, etapa, anterior: p.etapa })}
      onPrevia={() => setPrevia(p)}
      onEditar={() => { setEditando(p); setFormAberto(true); }}
      onExcluir={async () => { if (await confirmar(`Excluir "${p.titulo}"?`)) excluir.mutate(p.id); }}
      aprovacoes={aprovadoresAtivos.length >= 2 ? {
        total: aprovadoresAtivos.length,
        feitos: aprovadoresAtivos.filter((a) => (votosQ.data ?? []).some(
          (v) => v.post_id === p.id && v.aprovador_id === a.id && v.decisao === 'aprovado')).length,
        faltam: aprovadoresAtivos.filter((a) => !(votosQ.data ?? []).some(
          (v) => v.post_id === p.id && v.aprovador_id === a.id && v.decisao === 'aprovado')).map((a) => a.nome),
      } : undefined}
    />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-white">{cliente.nome}</h2>
        {alertas.length === 0 && posts.length > 0 && <Badge tone="green">Em dia</Badge>}
        {automatico && <Badge tone="blue">Instagram automático</Badge>}
        {tempo && <span className="text-xs text-slate-400"><GlassIcon name="timer" /> responde em média em {tempo}</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" onClick={copiarMesAnterior} disabled={copiar.isPending}>
            {glassify(copiar.isPending ? 'Copiando…' : '📋 Copiar mês anterior')}
          </Button>
          <Button variant="secondary" onClick={() => { if (link) { void navigator.clipboard.writeText(link); ok('Link de aprovação copiado.'); } }} disabled={!link}>
            <GlassIcon name="link" /> Copiar link
          </Button>
          <Button
            variant="secondary"
            onClick={lembrarAgora}
            disabled={aguardando.length === 0 || lembrar.isPending || !cliente.whatsapp_chat_id}
            title={aguardando.length === 0 ? 'Nada aguardando o cliente' : undefined}
          >
            {glassify(lembrar.isPending ? 'Enviando…' : `⏰ Lembrar cliente (${aguardando.length})`)}
          </Button>
          {alterados.length > 0 && (
            <Button
              onClick={reenviarAlterados}
              disabled={reenviar.isPending || !cliente.whatsapp_chat_id}
              title={!cliente.whatsapp_chat_id
                ? 'Cliente sem WhatsApp cadastrado'
                : 'Avisa o grupo do cliente que o material foi alterado e libera para nova aprovação'}
            >
              {glassify(reenviar.isPending ? 'Enviando…' : `🔁 Reenviar alterados (${alterados.length})`)}
            </Button>
          )}
          <Button
            onClick={enviarSelecionados}
            disabled={selecionados.length === 0 || enviar.isPending || !cliente.whatsapp_chat_id}
            title={!cliente.whatsapp_chat_id ? 'Cliente sem WhatsApp cadastrado' : undefined}
          >
            {glassify(enviar.isPending ? 'Enviando…' : `📤 Enviar para aprovação (${selecionados.length})`)}
          </Button>
          <Button variant="secondary" onClick={abrirMover} disabled={selecionados.length === 0 || mover.isPending}>
            Mover para outro mês ({selecionados.length})
          </Button>
          <Button variant="secondary" onClick={() => setAprovadoresAberto(true)}>
            <GlassIcon name="users" /> Aprovadores{aprovadoresAtivos.length >= 2 ? ` (${aprovadoresAtivos.length})` : ''}
          </Button>
          <Button variant="secondary" onClick={alternarPublicacao} disabled={ligarPublicacao.isPending}>
            {automatico ? 'Desligar Instagram automático' : 'Ligar Instagram automático'}
          </Button>
          <Button onClick={() => abrirNovo(1)}>+ Novo conteúdo</Button>
        </div>
      </div>

      {!cliente.whatsapp_chat_id && <VincularGrupoAviso clienteId={cliente.id} clienteNome={cliente.nome} />}

      {aviso && (
        <p className={`rounded-lg border px-3 py-2 text-sm ${
          aviso.tipo === 'ok'
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            : 'border-red-500/40 bg-red-500/10 text-red-300'}`}
        >
          {aviso.texto}
        </p>
      )}
      {alertas.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {alertas.map((a) => (
            <li key={a.texto} className={a.gravidade === 'alta' ? 'text-red-300' : 'text-amber-300'}><GlassIcon name="alert" /> {a.texto}</li>
          ))}
        </ul>
      )}

      {automatico && <ContaInstagram cliente={cliente} />}

      {/* Metas */}
      <Card className="flex flex-wrap items-end gap-3 p-3">
        <div className="w-36">
          <Input label="Posts por semana" type="number" min={0} value={porSemana} onChange={(e) => setPorSemana(e.target.value)} />
        </div>
        <div className="w-36">
          <Input label="Posts por mês" type="number" min={0} value={porMes} onChange={(e) => setPorMes(e.target.value)} />
        </div>
        <Button
          variant="secondary"
          disabled={salvarMeta.isPending}
          onClick={() => salvarMeta.mutate(
            { clienteId: cliente.id, porSemana: Math.max(0, Number(porSemana) || 0), porMes: Math.max(0, Number(porMes) || 0) },
            { onSuccess: () => ok('Metas salvas.'), onError: erro },
          )}
        >
          {salvarMeta.isPending ? 'Salvando…' : 'Salvar metas'}
        </Button>
        <span className="ml-auto text-xs text-slate-400">
          {posts.length}{metaMes ? ` / ${metaMes}` : ''} posts planejados em {mesLabel(mes)}
        </span>
      </Card>

      <div className="flex flex-wrap items-center gap-1.5">
        {ETAPAS.map((e) => <Badge key={e.id} tone={e.tone}><GlassIcon emoji={e.emoji} /> {n[e.id]} {e.label}</Badge>)}
        {posts.some((p) => p.etapa === 'editado') && (
          <button
            className="text-xs text-brand-300 hover:underline"
            onClick={() => setSelecionados(posts.filter((p) => p.etapa === 'editado').map((p) => p.id))}
          >
            Selecionar todos os editados
          </button>
        )}
        <div className="ml-auto flex rounded-lg border border-white/10 p-0.5 text-xs">
          {(['semanas', 'etapas'] as Agrupar[]).map((a) => (
            <button
              key={a}
              onClick={() => setAgrupar(a)}
              className={`rounded-md px-3 py-1 ${agrupar === a ? 'bg-brand-500/20 text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {a === 'semanas' ? 'Por semana' : 'Por etapa'}
            </button>
          ))}
        </div>
      </div>

      {agrupar === 'semanas' ? (
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {semanasMes.map((sem) => {
            const semana = sem.numero;
            const daSemana = visiveis.filter((p) => p.semana === semana);
            const total = posts.filter((p) => p.semana === semana).length;
            const meta = Number(porSemana) || 0;
            return (
              <section key={semana} className="rounded-xl border border-white/10 bg-white/[0.02] p-2">
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-sm font-semibold text-slate-100">
                    Semana {semana} <span className="text-xs font-normal text-slate-400">· {sem.ini.slice(8)}/{sem.ini.slice(5, 7)} a {sem.fim.slice(8)}/{sem.fim.slice(5, 7)}</span>
                  </span>
                  <span className={`text-xs ${meta && total < meta ? 'text-amber-300' : 'text-slate-400'}`}>
                    {total}{meta ? `/${meta}` : ''}
                  </span>
                </div>
                <div className="space-y-2">
                  {daSemana.map(renderCard)}
                  <button
                    className="w-full rounded-lg border border-dashed border-white/15 py-1.5 text-xs text-slate-400 hover:border-brand-400/50 hover:text-slate-200"
                    onClick={() => abrirNovo(semana)}
                  >
                    + adicionar
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {ETAPAS.filter((e) => !etapaFiltro || e.id === etapaFiltro).map((e) => {
            const coluna = visiveis.filter((p) => etapaExibida(p) === e.id);
            return (
              <section key={e.id} className="w-64 shrink-0 rounded-xl border border-white/10 bg-white/[0.02] p-2">
                <div className="mb-2 flex items-center justify-between px-1 text-sm font-semibold text-slate-100">
                  <span><GlassIcon emoji={e.emoji} /> {e.label}</span>
                  <span className="text-xs text-slate-400">{coluna.length}</span>
                </div>
                <div className="space-y-2">
                  {coluna.map(renderCard)}
                  {coluna.length === 0 && <p className="px-1 py-3 text-xs text-slate-400">Nenhum conteúdo.</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal
        open={mensagemEnvio !== null}
        onClose={() => !enviar.isPending && setMensagemEnvio(null)}
        title={`Enviar para aprovação · ${selecionados.length} conteúdo(s)`}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setMensagemEnvio(null)} disabled={enviar.isPending}>Cancelar</Button>
            <Button onClick={confirmarEnvio} disabled={enviar.isPending || !(mensagemEnvio ?? '').trim()}>
              {enviar.isPending ? 'Enviando…' : 'Enviar no WhatsApp'}
            </Button>
          </>
        )}
      >
        <div className="space-y-2">
          <Textarea
            label={`Mensagem para ${cliente.nome}`}
            rows={8}
            value={mensagemEnvio ?? ''}
            onChange={(e) => setMensagemEnvio(e.target.value)}
          />
          <p className="text-xs text-slate-400">
            Edite à vontade. Mantenha o link — é por ele que o cliente aprova.
            <button
              type="button"
              className="ml-2 text-brand-300 hover:underline"
              onClick={() => setMensagemEnvio(mensagemAprovacao({ link: link ?? '(link do cliente)' }))}
            >
              Restaurar padrão
            </button>
          </p>
        </div>
      </Modal>
      <Modal
        open={moverAberto}
        onClose={() => !mover.isPending && setMoverAberto(false)}
        title={`Mover ${selecionados.length} conteúdo(s) de mês`}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setMoverAberto(false)} disabled={mover.isPending}>Cancelar</Button>
            <Button onClick={confirmarMover} disabled={mover.isPending || mesDestino === mes}>
              {mover.isPending ? 'Movendo…' : 'Mover'}
            </Button>
          </>
        )}
      >
        <div className="space-y-2">
          <Select
            label="Mês de destino"
            value={mesDestino}
            onChange={(e) => setMesDestino(e.target.value)}
            options={Array.from({ length: 10 }, (_, i) => deslocarMes(mes, i - 3))
              .map((m) => ({ value: m, label: mesLabel(m) }))}
          />
          <p className="text-xs text-slate-400">
            Mantém link do Drive, etapa e status. O dia de postagem vai para o mesmo dia do novo mês e a semana é recalculada.
          </p>
        </div>
      </Modal>
      <AprovadoresModal
        open={aprovadoresAberto}
        onClose={() => setAprovadoresAberto(false)}
        clienteId={cliente.id}
        clienteNome={cliente.nome}
      />
      <PostFormModal
        open={formAberto} onClose={() => setFormAberto(false)}
        clienteId={cliente.id} mes={mes} post={editando} semanaInicial={semanaNova}
      />
      <PreviaDrive
        open={previa !== null} onClose={() => setPrevia(null)}
        titulo={previa?.titulo ?? ''} link={previa?.link_drive ?? null} formato={previa?.formato}
      />
    </div>
  );
}

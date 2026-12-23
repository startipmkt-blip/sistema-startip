import { useEffect, useState } from 'react';
import { Badge } from '@/shared/ui/Badge';
import { ETAPAS, ETAPA_INFO, driveInfo, type Etapa, type Post } from '@/modules/gestao-conteudo/types';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { miniaturaDrive, useArquivosPasta } from './CarrosselPasta';
import { PublicacaoInfo } from './PublicacaoInfo';
import { etapaExibida } from '@/modules/gestao-conteudo/utils';

interface Props {
  post: Post;
  /** Mostra o nome do cliente (agenda da semana). */
  clienteNome?: string;
  selecionado?: boolean;
  onSelecionar?: () => void;
  onEtapa: (e: Etapa) => void;
  onPrevia: () => void;
  onEditar?: () => void;
  onExcluir?: () => void;
  /** Aprovação em conjunto: quantos já aprovaram e quem falta. */
  aprovacoes?: { feitos: number; total: number; faltam: string[] };
  /** Cliente com publicação automática no Instagram ligada. */
  automatico?: boolean;
}

export function PostCard({
  post, clienteNome, selecionado = false, onSelecionar, onEtapa, onPrevia, onEditar, onExcluir, aprovacoes,
  automatico = false,
}: Props) {
  const info = driveInfo(post.link_drive);
  const pasta = useArquivosPasta(info.tipo === 'pasta' ? info.id : undefined);
  const capa = info.tipo === 'pasta' ? pasta.data?.[0] : undefined;
  const etapa = ETAPA_INFO[etapaExibida(post)];
  const [thumbOk, setThumbOk] = useState(true);
  // link novo = nova chance para a miniatura (antes ficava presa após uma falha)
  useEffect(() => { setThumbOk(true); }, [post.link_drive]);

  return (
    <div className={`rounded-lg border p-2 text-xs ${
      selecionado ? 'border-brand-400/60 bg-brand-500/10' : 'border-white/10 bg-white/[0.03]'}`}
    >
      <div className="flex items-start gap-2">
        {onSelecionar && (
          <input type="checkbox" checked={selecionado} onChange={onSelecionar} className="mt-0.5" aria-label="Selecionar" />
        )}
        <div className="min-w-0 flex-1">
          {clienteNome && <p className="truncate text-xs font-semibold uppercase tracking-wide text-brand-300">{clienteNome}</p>}
          <p className="font-medium text-slate-100">{post.titulo}</p>
          <p className="text-xs text-slate-400">
            {post.formato}
            {post.dia_postagem && ` · ${new Date(post.dia_postagem + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`}
            {post.hora_postagem && ` ${post.hora_postagem.slice(0, 5)}`}
            {post.lembretes_enviados > 0 && ` · lembrete ${post.lembretes_enviados}x`}
          </p>
        </div>
        {capa && (
          <button onClick={onPrevia} className="relative shrink-0" title="Ver carrossel">
            <img src={miniaturaDrive(capa.id, 200)} alt="" className="h-12 w-12 rounded-md object-cover" loading="lazy" />
            <span className="absolute -bottom-1 -right-1 rounded bg-black/70 px-1 text-xs text-white">{pasta.data?.length}</span>
          </button>
        )}
        {info.tipo === 'arquivo' && thumbOk && info.thumbUrl && (
          <button onClick={onPrevia} className="shrink-0" title="Ver prévia">
            <img src={info.thumbUrl} alt="" onError={() => setThumbOk(false)}
              className="h-12 w-12 rounded-md object-cover" loading="lazy" />
          </button>
        )}
      </div>

      {post.etapa === 'reprovado' && post.justificativa && (
        <p className="mt-1.5 rounded bg-red-500/10 p-1.5 text-xs text-red-300">
          <strong>Alteração pedida:</strong> {post.justificativa}
        </p>
      )}

      <div className="mt-2 flex items-center gap-1.5">
        <select
          value={post.etapa}
          onChange={(e) => onEtapa(e.target.value as Etapa)}
          aria-label="Etapa"
          className="glass-field min-w-0 flex-1 px-1.5 py-1 text-xs [&>option]:bg-slate-900 [&>option]:text-slate-100"
        >
          {ETAPAS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
        </select>
        {post.link_drive && (
          <button onClick={onPrevia} className="rounded px-1.5 py-1 text-slate-300 hover:bg-white/10" title="Prévia"><GlassIcon name="eye" /></button>
        )}
        {onEditar && (
          <button onClick={onEditar} className="rounded px-1.5 py-1 text-slate-300 hover:bg-white/10" title="Editar"><GlassIcon name="pencil" /></button>
        )}
        {onExcluir && (
          <button onClick={onExcluir} className="rounded px-1.5 py-1 text-slate-400 hover:bg-red-500/10 hover:text-red-300" title="Excluir"><GlassIcon name="trash" /></button>
        )}
      </div>
      {aprovacoes && aprovacoes.total >= 2 && post.etapa === 'enviado' && (
        <p
          className="mt-1.5 rounded bg-amber-500/10 p-1.5 text-xs text-amber-200"
          title={aprovacoes.faltam.length ? `Faltam: ${aprovacoes.faltam.join(', ')}` : undefined}
        >
          Aprovações: <strong>{aprovacoes.feitos}/{aprovacoes.total}</strong>
          {aprovacoes.faltam.length > 0 && ` · faltam ${aprovacoes.faltam.join(', ')}`}
        </p>
      )}
      <PublicacaoInfo post={post} automatico={automatico} />
      {(post.etapa === 'aprovado' || post.etapa === 'programado') && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`Marcar "${post.titulo}" como publicado?\n\nUse depois de postar no Instagram. A publicação automática deixa de cuidar deste post.`)) {
              onEtapa('publicado');
            }
          }}
          className="mt-1.5 w-full rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
          title="Já postei este conteúdo manualmente"
        >
          <GlassIcon emoji="🚀" /> Marcar como publicado
        </button>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <Badge tone={etapa.tone}><GlassIcon emoji={etapa.emoji} /> {etapa.label}</Badge>
        {post.refeito && post.etapa !== 'enviado' && <Badge tone="amber">Refeito · reenviar</Badge>}
      </div>
    </div>
  );
}

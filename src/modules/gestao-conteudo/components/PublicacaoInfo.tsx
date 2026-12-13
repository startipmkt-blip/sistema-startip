import { useRef } from 'react';
import { Badge } from '@/shared/ui/Badge';
import { useEnviarCapa, useTentarDeNovo, passouSemAprovacao } from '@/modules/gestao-conteudo/api/publicacaoApi';
import { PUBLICACAO_INFO, pendenciaPublicacao, type Post } from '@/modules/gestao-conteudo/types';

/** Situação da publicação automática dentro do cartão do post. */
export function PublicacaoInfo({ post, automatico }: { post: Post; automatico: boolean }) {
  const capa = useEnviarCapa();
  const repetir = useTentarDeNovo();
  const arquivo = useRef<HTMLInputElement>(null);
  const status = post.publicacao_status;
  const comProblema = post.preparo_status === 'problema';
  const info = comProblema
    ? { label: 'Arquivo com problema', tone: 'red' as const }
    : status ? PUBLICACAO_INFO[status] : null;
  const atrasado = automatico && passouSemAprovacao(post);
  const soEquipe = automatico && post.etapa === 'aprovado' && !post.aprovado_cliente_em;
  const pedeCapa = post.formato === 'reels' && (status === 'falta_capa' || status === 'agendado');
  const erro = (capa.error ?? repetir.error) as Error | null;

  if (!info && !atrasado && !soEquipe) return null;

  return (
    <div className="mt-1.5 space-y-1">
      {info && (
        <div className="flex flex-wrap items-center gap-1">
          <Badge tone={info.tone}>Instagram: {info.label}</Badge>
          {pedeCapa && (
            <button
              className="text-xs text-brand-300 hover:underline"
              disabled={capa.isPending}
              onClick={() => arquivo.current?.click()}
            >
              {capa.isPending ? 'Enviando…' : post.capa_path ? 'Trocar capa' : 'Enviar capa'}
            </button>
          )}
          {(status === 'erro' || comProblema) && (
            <button
              className="text-xs text-brand-300 hover:underline"
              disabled={repetir.isPending}
              onClick={() => repetir.mutate({ id: post.id, campo: comProblema ? 'preparo_status' : 'publicacao_status' })}
            >
              Tentar de novo
            </button>
          )}
        </div>
      )}
      {status === 'agendado' && post.preparo_status === 'pendente' && (
        <p className="text-xs text-slate-400">Preparando o arquivo…</p>
      )}
      {post.preparo_avisos && <p className="text-xs text-amber-200">{post.preparo_avisos}</p>}
      {status === 'falta_informacao' && !post.publicacao_erro && (
        <p className="text-xs text-amber-200">Falta: {pendenciaPublicacao(post).join(', ')}</p>
      )}
      {post.publicacao_erro && <p className="text-xs text-red-300">{post.publicacao_erro}</p>}
      {atrasado && <p className="text-xs text-red-300">A data passou sem aprovação do cliente. Não será publicado.</p>}
      {soEquipe && !atrasado && (
        <p className="text-xs text-amber-200">Aprovado pela equipe. Só publica sozinho com a aprovação do cliente.</p>
      )}
      {erro && <p className="text-xs text-red-300">{erro.message}</p>}
      <input
        ref={arquivo} type="file" accept="image/*" className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) capa.mutate({ post, file });
          e.target.value = '';
        }}
      />
    </div>
  );
}

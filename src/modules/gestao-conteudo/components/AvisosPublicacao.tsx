import { Card } from '@/shared/ui/Card';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { passouSemAprovacao, useAvisosPublicacao } from '@/modules/gestao-conteudo/api/publicacaoApi';
import { PUBLICACAO_INFO, type Post } from '@/modules/gestao-conteudo/types';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';

interface Props {
  clientes: ClienteGestao[];
  onAbrir: (clienteId: string, mes: string) => void;
}

function motivo(p: Post): string {
  if (passouSemAprovacao(p)) return 'data passou sem aprovação';
  if (p.preparo_status === 'problema') return 'arquivo com problema';
  return p.publicacao_status ? PUBLICACAO_INFO[p.publicacao_status].label.toLowerCase() : '';
}

export function AvisosPublicacao({ clientes, onAbrir }: Props) {
  const ids = clientes.filter((c) => c.publicar_instagram).map((c) => c.id);
  const avisos = useAvisosPublicacao(ids).data ?? [];
  if (avisos.length === 0) return null;
  const nome = new Map(clientes.map((c) => [c.id, c.nome]));

  return (
    <Card className="border-amber-500/40 bg-amber-500/10 p-3">
      <p className="text-sm font-semibold text-amber-200">
        <GlassIcon name="alert" /> Publicação no Instagram: {avisos.length} post(s) precisam de você
      </p>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
        {avisos.map((p) => (
          <li key={p.id}>
            <button className="text-left text-slate-200 hover:underline" onClick={() => onAbrir(p.cliente_id, p.mes_referencia)}>
              <strong>{nome.get(p.cliente_id)}</strong> · {p.titulo}
              {p.dia_postagem && ` · ${p.dia_postagem.slice(8)}/${p.dia_postagem.slice(5, 7)}`}
              <span className="text-amber-200"> — {motivo(p)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

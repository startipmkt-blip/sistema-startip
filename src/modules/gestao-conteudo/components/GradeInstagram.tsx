import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { driveInfo } from '@/modules/gestao-conteudo/types';
import { useArquivosPasta, miniaturaDrive } from '@/modules/gestao-conteudo/components/CarrosselPasta';
import { Avatar, Icone, type PerfilInstagram, type PostPrevia } from '@/modules/gestao-conteudo/components/PreviaInstagram';

export interface PostGrade extends PostPrevia {
  id: string;
  semana: number;
  mes_referencia: string;
  status: 'pendente' | 'aprovado' | 'reprovado';
}

function Quadro<T extends PostGrade>({ post, abrir }: { post: T; abrir: (p: T) => void }) {
  const drive = driveInfo(post.link_drive);
  const pasta = useArquivosPasta(drive.tipo === 'pasta' ? drive.id : undefined);
  const primeiro = drive.tipo === 'pasta' ? pasta.data?.[0]?.id : drive.id;
  const src = post.capa_url || (primeiro ? miniaturaDrive(primeiro, 600) : null);
  return (
    <button type="button" onClick={() => abrir(post)} aria-label={post.titulo} className="relative aspect-[3/4] overflow-hidden bg-neutral-200">
      {src ? (
        <img referrerPolicy="no-referrer" src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span className="block px-2 text-xs text-neutral-600">{post.titulo}</span>
      )}
      {(drive.tipo === 'pasta' || post.formato === 'reels' || post.formato === 'video') && (
        <span className="absolute right-1.5 top-1.5 text-neutral-50 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
          <Icone nome={drive.tipo === 'pasta' ? 'carrossel' : 'reels'} className="h-4 w-4" />
        </span>
      )}
      {post.status === 'pendente' && (
        <span className="absolute inset-x-0 bottom-0 bg-amber-500/90 py-0.5 text-[10px] font-semibold text-black">Aguardando</span>
      )}
    </button>
  );
}

/**
 * Simula a grade do perfil: os posts do mês escolhido por cima dos meses anteriores,
 * do mais novo para o mais antigo. Story não entra na grade; reprovado também não.
 */
export function GradeInstagram<T extends PostGrade>({
  perfil, posts, mesesAnteriores, carregarMes, abrir,
}: {
  perfil: PerfilInstagram;
  posts: T[];
  mesesAnteriores: string[];
  carregarMes: (mes: string) => Promise<T[]>;
  abrir: (p: T) => void;
}) {
  const [soReels, setSoReels] = useState(false);
  const antigos = useQueries({
    queries: mesesAnteriores.map((m) => ({
      queryKey: ['gestao-conteudo', 'grade', perfil.nome, m],
      queryFn: () => carregarMes(m),
      staleTime: 5 * 60_000,
    })),
  });
  const chave = (p: T) => `${p.mes_referencia} ${p.semana}`;
  const ordem = (p: T) => `${chave(p)} ${p.dia_postagem ?? ''}`;
  const grade = [...posts, ...antigos.flatMap((q) => q.data ?? [])]
    .filter((p) => p.status !== 'reprovado' && p.formato !== 'story' && driveInfo(p.link_drive).previewUrl)
    .filter((p) => !soReels || p.formato === 'reels' || p.formato === 'video')
    .sort((a, b) => ordem(b).localeCompare(ordem(a)));
  const semanas = [...new Set(grade.map(chave))].map((k) => grade.filter((p) => chave(p) === k));
  const rotulo = (p: T) => {
    const [ano, mes] = p.mes_referencia.split('-').map(Number);
    return `Semana ${p.semana} · ${new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })}`;
  };

  return (
    <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/10 bg-white font-sans text-neutral-900">
      <div className="flex items-center gap-6 px-3 py-2.5">
        <Icone nome="voltar" />
        <span className="min-w-0 truncate text-base font-bold">{perfil.instagram || perfil.nome}</span>
      </div>
      <div className="flex items-center gap-4 px-4 pb-4 pt-1">
        <Avatar perfil={perfil} className="h-20 w-20" />
        <span className="min-w-0 text-sm font-semibold">{perfil.nome}</span>
      </div>
      <div className="grid grid-cols-2 border-t border-neutral-200">
        {[false, true].map((reels) => (
          <button
            key={String(reels)} type="button" onClick={() => setSoReels(reels)} aria-label={reels ? 'Só reels' : 'Todas as publicações'}
            className={`flex justify-center border-b-2 py-2.5 ${soReels === reels ? 'border-neutral-900' : 'border-transparent text-neutral-400'}`}
          >
            <Icone nome={reels ? 'reels' : 'grade'} />
          </button>
        ))}
      </div>
      {semanas.map((posts) => (
        <section key={chave(posts[0])}>
          <h3 className="px-3 pb-1.5 pt-3 text-xs font-semibold text-neutral-500 first-letter:uppercase">{rotulo(posts[0])}</h3>
          <div className="grid grid-cols-3 gap-0.5">
            {posts.map((p) => <Quadro key={p.id} post={p} abrir={abrir} />)}
          </div>
        </section>
      ))}
      {antigos.some((q) => q.isLoading) && <p className="py-3 text-center text-xs text-neutral-500">Carregando meses anteriores…</p>}
      {grade.length === 0 && !antigos.some((q) => q.isLoading) && (
        <p className="py-10 text-center text-sm text-neutral-500">Nenhuma publicação para mostrar.</p>
      )}
    </div>
  );
}

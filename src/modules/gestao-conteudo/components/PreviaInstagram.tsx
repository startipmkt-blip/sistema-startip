import { useRef, useState, type ReactNode } from 'react';
import { driveInfo } from '@/modules/gestao-conteudo/types';
import { useArquivosPasta, miniaturaDrive } from '@/modules/gestao-conteudo/components/CarrosselPasta';
import { videoDriveUrl } from '@/modules/gestao-conteudo/components/VideoDrive';

export interface PerfilInstagram {
  nome: string;
  logo_url: string | null;
  instagram?: string | null;
  foto_url?: string | null;
}

export interface PostPrevia {
  titulo: string;
  formato: string;
  link_drive?: string | null;
  legenda?: string;
  dia_postagem: string | null;
  capa_url?: string | null;
}

// Ícones de traço no desenho do Instagram: o GlassIcon (vidro colorido) quebraria a simulação.
const ICONES = {
  coracao: 'M12 20.5S3.5 15.4 3.5 9.2A4.7 4.7 0 0 1 12 6.4a4.7 4.7 0 0 1 8.5 2.8c0 6.200-8.500 11.3-8.500 11.3z',
  comentario: 'M20.7 17a9.5 9.5 0 1 0-3.7 3.6L21.5 22z',
  enviar: 'M22 3 9.5 10.2M22 3l-7.8 18-4.7-10.8L2 4.5z',
  salvar: 'M19 21l-7-6-7 6V3h14z',
  casa: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z',
  busca: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM17 17l4 4',
  mais: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8v8M8 12h8',
  reels: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM3 8h18M8 3l3 5M14 3l3 5M10 12l5 3-5 3z',
  voltar: 'M15 4l-8 8 8 8',
  avancar: 'M9 4l8 8-8 8',
  fechar: 'M5 5l14 14M19 5 5 19',
  som: 'M4 9v6h4l5 4V5L8 9zM17 8.5a5 5 0 0 1 0 7',
  mudo: 'M4 9v6h4l5 4V5L8 9zM16.500 9.500l5 5M21.500 9.500l-5 5',
  play: 'M7 4l13 8-13 8z',
  grade: 'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
  carrossel: 'M4 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM8 4h11a1 1 0 0 1 1 1v11',
} as const;

export function Icone({ nome, className = 'h-6 w-6', cheio = false }: { nome: keyof typeof ICONES; className?: string; cheio?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24" className={className} aria-hidden
      fill={cheio ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d={ICONES[nome]} />
    </svg>
  );
}

const Pontos = () => <span className="text-lg font-bold leading-none tracking-wider" aria-hidden>•••</span>;

export function Avatar({ perfil, className = 'h-8 w-8', anel = true }: { perfil: PerfilInstagram; className?: string; anel?: boolean }) {
  const [falhou, setFalhou] = useState(false);
  const src = (!falhou && perfil.foto_url) || perfil.logo_url;
  return (
    <span className={`inline-block shrink-0 rounded-full ${anel ? 'bg-gradient-to-tr from-amber-400 via-rose-500 to-purple-600 p-[2px]' : ''}`}>
      <span className={`flex items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white ${className}`}>
        {src ? (
          <img referrerPolicy="no-referrer"
            src={src} alt="" onError={() => setFalhou(true)}
            className={`h-full w-full ${src === perfil.foto_url ? 'object-cover' : 'object-contain'}`}
          />
        ) : (
          <span className="text-xs font-semibold text-neutral-700">{perfil.nome.slice(0, 1).toUpperCase()}</span>
        )}
      </span>
    </span>
  );
}

function Legenda({ usuario, texto, clara = false }: { usuario: string; texto: string; clara?: boolean }) {
  const [aberta, setAberta] = useState(false);
  const longa = texto.length > 90 || texto.includes('\n');
  return (
    <div className={`text-sm leading-snug ${aberta && clara ? 'max-h-48 overflow-y-auto' : ''}`}>
      <p className={`break-words ${aberta ? 'whitespace-pre-line' : clara ? 'line-clamp-1' : 'line-clamp-2'}`}>
        <span className="mr-1 font-semibold">{usuario}</span>
        {texto.split(/([#@][\p{L}\p{N}_.]+)/u).map((parte, n) =>
          n % 2 ? <span key={n} className={clara ? 'font-medium' : 'text-blue-900'}>{parte}</span> : parte,
        )}
      </p>
      {longa && (
        <button type="button" onClick={() => setAberta(!aberta)} className={clara ? 'text-neutral-50/70' : 'text-neutral-500'}>
          {aberta ? 'menos' : '... mais'}
        </button>
      )}
    </div>
  );
}

// No Reels o vídeo que não é 9:16 aparece inteiro, com faixas pretas, sem cortar as laterais.
/** Vídeo em tela cheia do quadro: toque pausa, botão liga o som — como no Instagram. */
function Video({ id, capa, abrirUrl, encaixe = 'object-cover' }: { id: string; capa: string; abrirUrl: string; encaixe?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [tocando, setTocando] = useState(false);
  const [mudo, setMudo] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [falhou, setFalhou] = useState(false);

  if (falhou) {
    return (
      <>
        <img referrerPolicy="no-referrer" src={capa} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
        <a
          href={abrirUrl} target="_blank" rel="noreferrer noopener"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-black/70 px-4 py-2 text-sm font-medium text-neutral-50"
        >
          Abrir vídeo no Drive ↗
        </a>
      </>
    );
  }

  return (
    <>
      <video
        ref={ref} src={videoDriveUrl(id)} poster={capa} playsInline loop muted={mudo} preload="metadata"
        onClick={() => (ref.current?.paused ? void ref.current.play() : ref.current?.pause())}
        onPlay={() => setTocando(true)}
        onPause={() => setTocando(false)}
        onTimeUpdate={(e) => setProgresso(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
        onError={() => setFalhou(true)}
        className={`absolute inset-0 h-full w-full cursor-pointer ${encaixe}`}
      />
      {!tocando && (
        <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 p-4 text-neutral-50">
          <Icone nome="play" className="h-8 w-8" cheio />
        </span>
      )}
      <button
        type="button" onClick={() => setMudo(!mudo)} aria-label={mudo ? 'Ligar o som' : 'Desligar o som'}
        className="absolute right-3 top-12 z-10 rounded-full bg-black/50 p-2 text-neutral-50"
      >
        <Icone nome={mudo ? 'mudo' : 'som'} className="h-4 w-4" />
      </button>
      <span className="absolute inset-x-0 bottom-0 z-10 h-0.5 bg-white/30">
        <span className="block h-full bg-white" style={{ width: `${progresso * 100}%` }} />
      </span>
    </>
  );
}

interface Slide { id: string; video: boolean }

/** Carrossel do feed: arrasta para o lado, com contador, setas e bolinhas. */
function useCarrossel(total: number) {
  const trilho = useRef<HTMLDivElement>(null);
  const [atual, setAtual] = useState(0);
  return {
    trilho,
    atual: Math.min(atual, Math.max(total - 1, 0)),
    aoRolar: () => {
      const el = trilho.current;
      if (el) setAtual(Math.round(el.scrollLeft / el.clientWidth));
    },
    ir: (n: number) => trilho.current?.scrollTo({ left: n * trilho.current.clientWidth, behavior: 'smooth' }),
  };
}

function BarraInferior({ perfil, escura = false }: { perfil: PerfilInstagram; escura?: boolean }) {
  return (
    <div className={`flex items-center justify-around py-2.5 ${escura ? 'bg-black text-neutral-50' : 'border-t border-neutral-200 bg-white text-neutral-900'}`} aria-hidden>
      <Icone nome="casa" />
      <Icone nome="busca" />
      <Icone nome="mais" />
      <Icone nome="reels" />
      <Avatar perfil={perfil} className="h-6 w-6" anel={false} />
    </div>
  );
}

const Aparelho = ({ children, escuro = false }: { children: ReactNode; escuro?: boolean }) => (
  <div className={`mx-auto w-full max-w-[400px] overflow-hidden rounded-2xl border border-white/10 font-sans ${escuro ? 'bg-black text-neutral-50' : 'bg-white text-neutral-900'}`}>
    {children}
  </div>
);

/** Mostra o conteúdo como ele vai aparecer publicado no perfil do cliente. */
export function PreviaInstagram({
  post, perfil, patrocinado = false, compacta = false,
}: {
  post: PostPrevia;
  perfil: PerfilInstagram;
  patrocinado?: boolean;
  /** Dentro da lista: só o post, sem as barras do aplicativo. */
  compacta?: boolean;
}) {
  const drive = driveInfo(post.link_drive);
  const pasta = useArquivosPasta(drive.tipo === 'pasta' ? drive.id : undefined);
  const slides: Slide[] = drive.tipo === 'pasta'
    ? (pasta.data ?? []).map((a) => ({ id: a.id, video: /\.(mp4|mov|m4v|webm)$/i.test(a.nome) }))
    : [{ id: drive.id ?? '', video: false }];
  const carrossel = useCarrossel(slides.length);
  // proporção da primeira arte, presa aos limites do feed (4:5 a 1,91:1) para o corte ficar igual
  const [proporcao, setProporcao] = useState(4 / 5);

  const usuario = perfil.instagram || perfil.nome;
  const legenda = post.legenda?.trim() ?? '';
  const data = post.dia_postagem
    ? new Date(`${post.dia_postagem}T00:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })
    : null;
  const selo = patrocinado ? <span className="block text-xs opacity-80">Patrocinado</span> : null;

  if (drive.tipo === 'pasta' && slides.length === 0) {
    if (pasta.isLoading) return <p className="py-10 text-center text-sm text-slate-400">Carregando imagens…</p>;
    return (
      <iframe
        src={drive.previewUrl} title={post.titulo}
        className="h-[65vh] w-full rounded-xl border border-white/10 bg-black"
      />
    );
  }

  const vertical = drive.tipo === 'arquivo' && ['reels', 'video', 'story'].includes(post.formato);

  if (vertical) {
    const story = post.formato === 'story';
    const capa = post.capa_url || miniaturaDrive(drive.id as string);
    return (
      <Aparelho escuro>
        <div className="relative aspect-[9/16] w-full">
          {/* story pode ser só imagem: o player cai para a arte quando não há vídeo */}
          {story ? (
            <img referrerPolicy="no-referrer" src={capa} alt={post.titulo} className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <Video id={drive.id as string} capa={capa} abrirUrl={drive.abrirUrl} encaixe="object-contain" />
          )}
          {story ? (
            <>
              <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/60 to-transparent p-3 pb-8">
                <span className="mb-2 block h-0.5 rounded bg-white/40"><span className="block h-full w-1/3 rounded bg-white" /></span>
                <div className="flex items-center gap-2">
                  <Avatar perfil={perfil} anel={false} />
                  <span className="min-w-0 truncate text-sm font-semibold">{usuario}{selo}</span>
                  <span className="ml-auto"><Icone nome="fechar" className="h-5 w-5" /></span>
                </div>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 p-3">
                <span className="flex-1 rounded-full border border-white/60 px-4 py-2 text-sm">Enviar mensagem</span>
                <Icone nome="coracao" /><Icone nome="enviar" />
              </div>
            </>
          ) : (
            <>
              <span className="pointer-events-none absolute left-3 top-3 text-lg font-semibold drop-shadow">Reels</span>
              <div className="pointer-events-none absolute bottom-4 right-3 flex flex-col items-center gap-5 drop-shadow">
                <Icone nome="coracao" className="h-7 w-7" />
                <Icone nome="comentario" className="h-7 w-7" />
                <Icone nome="enviar" className="h-7 w-7" />
                <Icone nome="salvar" className="h-7 w-7" />
                <Pontos />
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent py-3 pl-3 pr-14 pt-10">
                <div className="mb-2 flex items-center gap-2">
                  <Avatar perfil={perfil} anel={false} />
                  <span className="min-w-0 truncate text-sm font-semibold">{usuario}{selo}</span>
                  <span className="rounded-lg border border-white/60 px-2.5 py-1 text-xs font-semibold">Seguir</span>
                </div>
                {legenda && <Legenda usuario="" texto={legenda} clara />}
                <p className="mt-2 truncate text-xs">♫ {usuario} · Áudio original</p>
              </div>
            </>
          )}
        </div>
        {!story && !compacta && <BarraInferior perfil={perfil} escura />}
      </Aparelho>
    );
  }

  const varios = slides.length > 1;
  return (
    <Aparelho>
      {!compacta && (
        <div className="flex items-center gap-6 border-b border-neutral-200 px-3 py-2.5">
          <Icone nome="voltar" />
          <span className="text-base font-bold">Publicações</span>
        </div>
      )}
      <div className="flex items-center gap-2.5 px-3 py-2">
        <Avatar perfil={perfil} />
        <span className="min-w-0 truncate text-sm font-semibold">{usuario}{selo}</span>
        <span className="ml-auto"><Pontos /></span>
      </div>
      <div className="relative bg-neutral-100">
        <div
          ref={carrossel.trilho} onScroll={carrossel.aoRolar}
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ aspectRatio: proporcao }}
        >
          {slides.map((s, n) => (
            <div key={s.id} className="relative h-full w-full shrink-0 snap-center overflow-hidden">
              {s.video ? (
                <Video id={s.id} capa={miniaturaDrive(s.id)} abrirUrl={drive.abrirUrl} />
              ) : (
                <img referrerPolicy="no-referrer"
                  src={miniaturaDrive(s.id)} loading="lazy" alt={`${post.titulo}${varios ? ` — ${n + 1} de ${slides.length}` : ''}`}
                  onLoad={n === 0 ? (e) => {
                    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                    if (w && h) setProporcao(Math.min(1.91, Math.max(4 / 5, w / h)));
                  } : undefined}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
          ))}
        </div>
        {varios && (
          <>
            <span className="absolute right-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-xs text-neutral-50">
              {carrossel.atual + 1}/{slides.length}
            </span>
            {carrossel.atual > 0 && (
              <button type="button" aria-label="Imagem anterior" onClick={() => carrossel.ir(carrossel.atual - 1)}
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 text-neutral-800 shadow">
                <Icone nome="voltar" className="h-4 w-4" />
              </button>
            )}
            {carrossel.atual < slides.length - 1 && (
              <button type="button" aria-label="Próxima imagem" onClick={() => carrossel.ir(carrossel.atual + 1)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/85 p-1.5 text-neutral-800 shadow">
                <Icone nome="avancar" className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>
      <div className="relative flex items-center gap-4 px-3 py-2.5">
        <Icone nome="coracao" /><Icone nome="comentario" /><Icone nome="enviar" />
        {varios && (
          <span className="absolute left-1/2 flex -translate-x-1/2 gap-1" aria-hidden>
            {slides.map((s, n) => (
              <span key={s.id} className={`h-1.5 w-1.5 rounded-full ${n === carrossel.atual ? 'bg-blue-500' : 'bg-neutral-300'}`} />
            ))}
          </span>
        )}
        <span className="ml-auto"><Icone nome="salvar" /></span>
      </div>
      <div className="space-y-1 px-3 pb-3">
        {legenda && <Legenda usuario={usuario} texto={legenda} />}
        {data && <p className="text-xs text-neutral-500">{data}</p>}
      </div>
      {!compacta && <BarraInferior perfil={perfil} />}
    </Aparelho>
  );
}

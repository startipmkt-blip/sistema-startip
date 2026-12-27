import type { ConteudoTipo } from '@/modules/conteudo/types';

export type Etapa =
  | 'em_edicao' | 'editado' | 'enviado' | 'aprovado' | 'reprovado' | 'programado' | 'publicado';

export interface EtapaInfo {
  id: Etapa;
  label: string;
  emoji: string;
  tone: 'slate' | 'blue' | 'amber' | 'green' | 'red' | 'violet';
}

/** Ordem do fluxo de trabalho de um post. */
export const ETAPAS: EtapaInfo[] = [
  { id: 'em_edicao',  label: 'Em edição',           emoji: '✂️', tone: 'slate' },
  { id: 'editado',    label: 'Editado',             emoji: '🎬', tone: 'blue'  },
  { id: 'enviado',    label: 'Enviado p/ aprovação', emoji: '📤', tone: 'amber' },
  { id: 'reprovado',  label: 'Reprovado',           emoji: '↩️', tone: 'red'   },
  { id: 'aprovado',   label: 'Aprovado',            emoji: '✅', tone: 'violet' },
  { id: 'programado', label: 'Programado',          emoji: '🗓️', tone: 'blue'  },
  { id: 'publicado',  label: 'Publicado',           emoji: '🚀', tone: 'green' },
];

export const ETAPA_INFO: Record<Etapa, EtapaInfo> = Object.fromEntries(
  ETAPAS.map((e) => [e.id, e]),
) as Record<Etapa, EtapaInfo>;

export type Categoria = 'organico' | 'criativo';

export interface Post {
  id: string;
  cliente_id: string;
  mes_referencia: string;
  semana: number;
  titulo: string;
  descricao: string;
  formato: ConteudoTipo;
  dia_postagem: string | null;
  link_drive: string | null;
  etapa: Etapa;
  status: 'pendente' | 'aprovado' | 'reprovado';
  justificativa: string;
  visivel_cliente: boolean;
  /** Reprovada pelo cliente e refeita pela equipe, ainda sem reenvio. */
  refeito: boolean;
  /** 'criativo' = criativo de tráfego pago (sem meta, link de aprovação próprio). */
  categoria?: Categoria;
  enviado_em: string | null;
  decidido_em: string | null;
  lembrete_em: string | null;
  lembretes_enviados: number;
  created_at: string;
  // Publicação automática no Instagram (migration 0101).
  hora_postagem: string | null;
  legenda: string;
  capa_path: string | null;
  aprovado_cliente_em: string | null;
  /** Agendado pela equipe, sem a aprovação do cliente no sistema (migration 0104). */
  aprovacao_manual?: boolean;
  publicacao_status: PublicacaoStatus | null;
  publicacao_erro: string | null;
  publicado_em: string | null;
  // Cópia do arquivo para publicar (migration 0102).
  preparo_status: 'pendente' | 'pronto' | 'problema' | null;
  preparo_avisos: string | null;
}

export type PublicacaoStatus =
  | 'falta_informacao' | 'falta_capa' | 'agendado' | 'publicando' | 'publicado' | 'erro';

export const PUBLICACAO_INFO: Record<PublicacaoStatus, { label: string; tone: 'blue' | 'amber' | 'green' | 'red' }> = {
  falta_informacao: { label: 'Falta informação', tone: 'amber' },
  falta_capa:       { label: 'Falta capa',       tone: 'amber' },
  agendado:         { label: 'Agendado',         tone: 'blue'  },
  publicando:       { label: 'Publicando',       tone: 'blue'  },
  publicado:        { label: 'Publicado',        tone: 'green' },
  erro:             { label: 'Erro',             tone: 'red'   },
};

/** Limite de legenda do Instagram. */
export const LEGENDA_MAXIMA = 2200;

/** O que falta preencher para o post poder ser agendado. */
export function pendenciaPublicacao(p: Pick<Post, 'dia_postagem' | 'hora_postagem' | 'legenda' | 'link_drive'>): string[] {
  return [
    !p.dia_postagem && 'data',
    !p.hora_postagem && 'hora',
    !p.legenda?.trim() && 'legenda',
    !p.link_drive?.trim() && 'arquivo do Drive',
  ].filter((x): x is string => !!x);
}

export interface ConfigGestao {
  whatsapp_equipe: string | null;
  avisar_reprovacao: boolean;
  /** Avisa o grupo da equipe quando o cliente aprova. */
  avisar_aprovacao: boolean;
  lembrete_ativo: boolean;
  lembrete_horas: number;
  lembrete_maximo: number;
}

export const CONFIG_PADRAO: ConfigGestao = {
  whatsapp_equipe: null, avisar_reprovacao: false, avisar_aprovacao: true,
  lembrete_ativo: true, lembrete_horas: 24, lembrete_maximo: 0,
};

export type Visao = 'carteira' | 'tabela' | 'semana';

export type AbaGestao = 'conteudos' | 'semana' | 'inspiracoes' | 'ideias' | 'roteiros' | 'datas' | 'criativos';

// ---------- Ideias de conteúdo (aprovação antes da produção) ----------
export type StatusIdeia = 'rascunho' | 'enviada' | 'aprovada' | 'reprovada';

export interface Ideia {
  id: string;
  cliente_id: string;
  mes_referencia: string;
  semana: number;
  titulo: string;
  descricao: string;
  formato: ConteudoTipo;
  dia_postagem: string | null;
  status: StatusIdeia;
  justificativa: string;
  enviado_em: string | null;
  decidido_em: string | null;
  lembrete_em: string | null;
  lembretes_enviados: number;
  created_at: string;
  // Linha editorial (migration 0091).
  pilar_id?: string | null;
  plataformas?: string[];
  funil?: string | null;
  como_aplicar?: string;
  /** Orientações internas (migration 0107). Só o designer vê. */
  info_designer?: string;
  cenas?: CenaIdeia[];
  inspiracao_id?: string | null;
  // Revisão interna (migration 0096). O cliente nunca vê.
  revisao: Revisao;
  revisao_obs: string;
  revisao_motivos: string[];
  revisao_prazo: string | null;
  revisao_em: string | null;
  devolutiva_em: string | null;
  substitui_id?: string | null;
}

export type Revisao = 'para_revisar' | 'alteracao' | 'ajustada' | 'aprovada' | 'reprovada';

export const REVISAO: Record<Revisao, { label: string; tone: 'slate' | 'amber' | 'green' | 'red' | 'blue' }> = {
  para_revisar: { label: 'Para revisar',      tone: 'blue'  },
  alteracao:    { label: 'Alteração pedida',  tone: 'amber' },
  ajustada:     { label: 'Ajustada · revisar', tone: 'blue' },
  aprovada:     { label: 'Aprovada',          tone: 'green' },
  reprovada:    { label: 'Reprovada',         tone: 'red'   },
};

export const MOTIVOS_REVISAO = [
  'Fora do tom da marca', 'Ideia repetida', 'Falta referência', 'Detalhar as cenas',
  'Texto ou ortografia', 'Não combina com o cliente', 'Formato inadequado',
];

export interface CenaIdeia {
  acontece: string;
  fala: string;
  audio: string;
  foto_apoio: boolean;
}

/** Semana reservada para o quadro "Conteúdo extra" da linha editorial. */
export const SEMANA_EXTRA = 6;

export type IdeiaForm = Pick<Ideia, 'titulo' | 'descricao' | 'formato' | 'semana' | 'dia_postagem'>
  & Partial<Pick<Ideia, 'pilar_id' | 'plataformas' | 'funil' | 'como_aplicar' | 'info_designer' | 'cenas' | 'inspiracao_id' | 'substitui_id'>>;

export const STATUS_IDEIA: Record<StatusIdeia, { label: string; emoji: string; tone: 'slate' | 'amber' | 'green' | 'red' }> = {
  rascunho:  { label: 'Rascunho',            emoji: '📝', tone: 'slate' },
  enviada:   { label: 'Aguardando cliente',  emoji: '📤', tone: 'amber' },
  aprovada:  { label: 'Cliente aprovou',     emoji: '✅', tone: 'green' },
  reprovada: { label: 'Cliente reprovou',    emoji: '↩️', tone: 'red'   },
};

/** Texto enviado ao cliente com o link para aprovar as ideias do mês. */
export function mensagemIdeias(p: { clienteNome: string; mes: string; qtd: number; link: string }): string {
  return (
    `Olá, ${p.clienteNome}! 👋\n\n` +
    `Separamos ${p.qtd === 1 ? '1 ideia' : `${p.qtd} ideias`} de conteúdo para ${mesLabel(p.mes)} ` +
    `e precisamos da sua aprovação antes de começar a produzir.\n\n` +
    `Veja as ideias e aprove, ou conte o que quer mudar:\n${p.link}\n\n` +
    `Se não gostar de alguma, é só explicar o motivo ou pedir outra ideia. Obrigado!`
  );
}

export function mensagemLembreteIdeias(p: { qtd: number; link: string }): string {
  return (
    `Olá pessoal, tudo bem?\n\n` +
    `Passando pra lembrar que ${p.qtd === 1 ? 'há 1 ideia' : `há ${p.qtd} ideias`} de conteúdo ` +
    `que vocês ainda não aprovaram.\n\n` +
    `Segue o link para aprovar:\n${p.link}\n\nObrigado!`
  );
}

// ---------- datas ----------
export const DIAS_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export function isoData(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Segunda-feira da semana de `d`, deslocada em `semanas`. */
export function segundaDaSemana(d: Date, semanas = 0): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (r.getDay() + 6) % 7; // segunda = 0
  r.setDate(r.getDate() - dow + semanas * 7);
  return r;
}

/** Leva um dia 'YYYY-MM-DD' para o mesmo dia do mês `destino` ('YYYY-MM'), limitando ao fim do mês. */
export function mesmoDiaEmOutroMes(dia: string | null, destino: string): string | null {
  if (!dia) return null;
  const d = Number(dia.slice(8, 10));
  const [y, m] = destino.split('-').map(Number);
  const ultimo = new Date(y, m, 0).getDate();
  return `${destino}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

export function formatarDuracao(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 60) return `${Math.max(min, 1)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const dias = Math.floor(h / 24);
  const resto = h % 24;
  return resto ? `${dias}d ${resto}h` : `${dias}d`;
}

export type PostForm = Pick<
  Post,
  'titulo' | 'descricao' | 'formato' | 'semana' | 'dia_postagem' | 'link_drive' | 'hora_postagem' | 'legenda'
>;

export const FORMATO_OPCOES: { value: ConteudoTipo; label: string }[] = [
  { value: 'reels', label: 'Reels / Vídeo' },
  { value: 'carrossel', label: 'Carrossel' },
  { value: 'estatico', label: 'Estático' },
];

export const FORMATO_CRIATIVO_OPCOES: { value: ConteudoTipo; label: string }[] = [
  { value: 'estatico', label: 'Imagem' },
  { value: 'reels', label: 'Vídeo' },
  { value: 'carrossel', label: 'Carrossel' },
];

export const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export function mesRef(ano: number, mesIdx: number): string {
  return `${ano}-${String(mesIdx + 1).padStart(2, '0')}`;
}

export function mesAtualRef(): string {
  const d = new Date();
  return mesRef(d.getFullYear(), d.getMonth());
}

export function mesLabel(ref: string): string {
  const [y, m] = ref.split('-').map(Number);
  return `${MESES[m - 1]} de ${y}`;
}

export function deslocarMes(ref: string, delta: number): string {
  const [y, m] = ref.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return mesRef(d.getFullYear(), d.getMonth());
}

// ---------- Google Drive ----------
export interface DriveInfo {
  tipo: 'arquivo' | 'pasta' | 'invalido';
  id?: string;
  /** URL para embutir em iframe (vídeo ou imagem). */
  previewUrl?: string;
  /** Miniatura estática, boa para listas. */
  thumbUrl?: string;
  /** Link para abrir no próprio Drive. */
  abrirUrl: string;
}

/** Muda a cada carregamento do app: o Drive/navegador cacheiam miniatura e player pelo ID,
 *  e uma nova versão do arquivo mantém o mesmo ID. */
const VERSAO_SESSAO = Date.now();

export function driveInfo(url: string | null | undefined): DriveInfo {
  const bruto = (url ?? '').trim();
  if (!bruto) return { tipo: 'invalido', abrirUrl: '' };
  const pasta = bruto.match(/\/folders\/([\w-]{10,})/);
  if (pasta) return {
    tipo: 'pasta', id: pasta[1], abrirUrl: bruto,
    // Grade com todas as imagens da pasta (carrossel); exige pasta compartilhada por link.
    previewUrl: `https://drive.google.com/embeddedfolderview?id=${pasta[1]}#grid`,
  };
  const arquivo =
    bruto.match(/\/file\/d\/([\w-]{10,})/) ??
    bruto.match(/[?&]id=([\w-]{10,})/);
  if (arquivo && /drive\.google\.com|docs\.google\.com/.test(bruto)) {
    const id = arquivo[1];
    return {
      tipo: 'arquivo',
      id,
      previewUrl: `https://drive.google.com/file/d/${id}/preview?v=${VERSAO_SESSAO}`,
      thumbUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w640&v=${VERSAO_SESSAO}`,
      abrirUrl: `https://drive.google.com/file/d/${id}/view`,
    };
  }
  return { tipo: 'invalido', abrirUrl: bruto };
}

/** Texto do lembrete manual enviado ao cliente. */
export function mensagemLembrete(p: { clienteNome: string; qtd: number; link: string }): string {
  return (
    `Olá pessoal, tudo bem?\n\n` +
    `Passando pra lembrar que ${p.qtd === 1 ? 'há 1 conteúdo' : `há ${p.qtd} conteúdos`} ` +
    `que vocês ainda não aprovaram.\n\n` +
    `Segue o link do material para aprovação:\n${p.link}\n\n` +
    `Obrigado!`
  );
}

/** Aviso de reenvio: o material reprovado foi refeito e volta para aprovação. */
export function mensagemReenvio(p: { link: string }): string {
  return (
    `Pessoal, o material foi alterado, segue para aprovação novamente.\n\n` +
    `Segue o link dos materiais abaixo:\n${p.link}`
  );
}

/** Texto padrão enviado ao cliente no WhatsApp. */
export function mensagemAprovacao(p: { link: string }): string {
  return (
    `Olá pessoal, tudo bem?

` +
    `Passando para enviar os conteúdos da semana para aprovação.

` +
    `Segue o link dos materiais abaixo:
${p.link}`
  );
}

/** Texto padrão enviado ao cliente com o link de aprovação dos criativos de tráfego pago. */
export function mensagemCriativos(p: { link: string }): string {
  return (
    `Olá pessoal, tudo bem?

` +
    `Passando para enviar os criativos das campanhas (tráfego pago) para aprovação.

` +
    `Segue o link para ver e aprovar:
${p.link}

` +
    `Se algum precisar de ajuste, é só reprovar e explicar o que mudar. Obrigado!`
  );
}

export function mensagemLembreteCriativos(p: { qtd: number; link: string }): string {
  return (
    `Olá pessoal, tudo bem?

` +
    `Passando pra lembrar que ${p.qtd === 1 ? 'há 1 criativo' : `há ${p.qtd} criativos`} ` +
    `que vocês ainda não aprovaram.

` +
    `Segue o link para aprovar:
${p.link}

Obrigado!`
  );
}

export function mensagemReenvioCriativos(p: { link: string }): string {
  return (
    `Pessoal, os criativos foram alterados, seguem para aprovação novamente.

` +
    `Segue o link dos criativos abaixo:
${p.link}`
  );
}

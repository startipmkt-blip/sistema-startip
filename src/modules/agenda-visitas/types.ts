export type Item = 'relatorio' | 'gestao' | 'conteudo' | 'criativo';
export type Tipo = 'reuniao' | 'gravacao';
export type StatusMarcacao = 'marcada' | 'realizada' | 'faltou' | 'cancelada';
export type Modalidade = 'online' | 'presencial';

export interface ConfigHorarios {
  horarios_reuniao: string[];
  duracao_reuniao: number;
  horarios_gravacao: string[];
  duracao_gravacao: number;
  antecedencia_horas: number;
  whatsapp_contato: string | null;
}
export interface Config extends ConfigHorarios {
  grupo_chat_id: string | null;
  grupo_nome: string | null;
  avisar_cliente: boolean;
}

export interface Ocupado { inicio: string; fim: string } // 'YYYY-MM-DDTHH:MM', horário de Brasília
export interface Bloqueio { id?: string; data: string; hora: string | null; motivo?: string | null }

export interface MinhaMarcacao {
  id: string;
  tipo: Tipo;
  itens: Item[];
  mes: string;
  data: string;
  hora: string;
  duracao_min: number;
  status: StatusMarcacao;
  modalidade: Modalidade | null;
  local: string | null;
}
export interface Marcacao extends MinhaMarcacao {
  cliente_id: string;
  contato: string | null;
  email: string | null;
  observacao: string | null;
  origem: 'cliente' | 'equipe';
  google_sync: 'pendente' | 'ok' | 'erro';
  google_erro: string | null;
}

export interface AgendaPublica {
  agora: string;
  cliente: { nome: string; logo_url: string | null };
  itens: Item[];
  gravacoes_mes: number;
  email: string | null;
  google_ativo: boolean;
  config: ConfigHorarios;
  ocupados: Ocupado[];
  bloqueios: Bloqueio[];
  minhas: MinhaMarcacao[];
}

export interface ClienteAgenda {
  id: string;
  nome: string;
  logo_url: string | null;
  servicos: string[];
  tem_grupo: boolean;
  slug: string;
  participa: boolean;
  itens: Item[] | null;
  gravacoes_mes: number;
  email: string | null;
}
export interface Feito { cliente_id: string; mes: string; item: Item }
export interface EventoGoogle { calendario: string; evento_id: string; titulo: string | null; inicio: string; fim: string; dia_inteiro: boolean }
export interface AvisoFalho { id: string; status: string; erro: string | null }
export interface GoogleStatus {
  configurado: boolean;
  conectado: boolean;
  redirect?: string;
  email?: string | null;
  destino?: string | null;
  leitura?: string[];
  sincronizado_em?: string | null;
  erro?: string | null;
  calendarios?: { id: string; nome: string; principal: boolean; escrita: boolean }[];
}

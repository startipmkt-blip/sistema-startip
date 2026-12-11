import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { demoClientes } from '@/shared/lib/demoData';

export interface GrupoWhatsapp {
  /** Identificador do grupo na Z-API (o mesmo valor gravado em clientes.whatsapp_chat_id). */
  chatId: string;
  nome: string;
}

const demoGrupos: GrupoWhatsapp[] = [
  { chatId: '120363000000000001-group', nome: 'Marketing - Padaria do Bairro' },
  { chatId: '120363000000000002-group', nome: 'Tráfego Pago - Loja XYZ' },
  { chatId: '120363000000000003-group', nome: 'Startip - Diretoria' },
];

const keys = {
  grupos: ['cs-clientes', 'grupos'] as const,
};

// Junta os grupos que já conversaram no CRM com os buscados na uazapiGO (aba Alertas),
// para um grupo novo poder ser vinculado antes de mandar a primeira mensagem.
async function fetchGrupos(): Promise<GrupoWhatsapp[]> {
  if (IS_DEMO) return demoGrupos;
  const [crm, alertas] = await Promise.all([
    supabase.from('crm_leads').select('nome, telefone').eq('is_grupo', true),
    supabase.from('alertas_grupos').select('nome_grupo, chat_id').like('chat_id', '%-group'),
  ]);
  if (crm.error) throw crm.error;
  const mapa = new Map<string, string>();
  for (const g of (alertas.data ?? []) as Array<{ nome_grupo: string | null; chat_id: string }>) {
    mapa.set(g.chat_id, g.nome_grupo?.trim() || g.chat_id);
  }
  for (const g of (crm.data ?? []) as Array<{ nome: string | null; telefone: string | null }>) {
    if (g.telefone && !mapa.has(g.telefone)) mapa.set(g.telefone, g.nome?.trim() || g.telefone);
  }
  return [...mapa]
    .map(([chatId, nome]) => ({ chatId, nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function vincularGrupo(clienteId: string, chatId: string | null): Promise<void> {
  if (IS_DEMO) {
    const i = demoClientes.findIndex((x) => x.id === clienteId);
    if (i >= 0) demoClientes[i] = { ...demoClientes[i], whatsapp_chat_id: chatId };
    return;
  }
  const { error } = await supabase
    .from('clientes')
    .update({ whatsapp_chat_id: chatId } as never)
    .eq('id', clienteId);
  if (error) throw error;
}

async function enviarMensagem(clienteId: string, texto: string): Promise<void> {
  if (IS_DEMO) return;
  const { error } = await supabase.functions.invoke('enviar-aviso-whatsapp', {
    body: { cliente_id: clienteId, texto },
  });
  if (!error) return;
  const e = error as { message?: string; context?: Response };
  let detalhe: string | undefined;
  try { detalhe = (await e.context?.json())?.error; } catch { /* usa a mensagem genérica */ }
  throw new Error(detalhe ?? e.message ?? 'Falha ao enviar o WhatsApp.');
}

export function useGruposWhatsapp(enabled = true) {
  return useQuery({ queryKey: keys.grupos, queryFn: fetchGrupos, enabled });
}

export function useVincularGrupo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { clienteId: string; chatId: string | null }) => vincularGrupo(p.clienteId, p.chatId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clientes'] });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo'] });
    },
  });
}

export function useVincularVarios() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pares: Array<{ clienteId: string; chatId: string }>) => {
      for (const p of pares) await vincularGrupo(p.clienteId, p.chatId);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  });
}

export function useEnviarMensagemCliente() {
  return useMutation({
    mutationFn: (p: { clienteId: string; texto: string }) => enviarMensagem(p.clienteId, p.texto),
  });
}

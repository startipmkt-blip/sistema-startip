import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { isoData, type Post } from '@/modules/gestao-conteudo/types';

/** Liga/desliga a publicação automática de um cliente (o banco recalcula os posts dele). */
export function useLigarPublicacao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { clienteId: string; ligar: boolean }) => {
      if (IS_DEMO) return;
      const { error } = await supabase
        .from('clientes').update({ publicar_instagram: p.ligar } as never).eq('id', p.clienteId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clientes'] });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo'] });
    },
  });
}

const LARGURA_MAXIMA = 1080;
const TAMANHO_MAXIMO = 8 * 1024 * 1024;

/** O Instagram só aceita capa em JPEG; converte no navegador antes de enviar. */
async function paraJpeg(file: File): Promise<Blob> {
  const imagem = await createImageBitmap(file).catch(() => {
    throw new Error('Não consegui abrir essa imagem. Envie um arquivo JPG ou PNG.');
  });
  const escala = Math.min(1, LARGURA_MAXIMA / imagem.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(imagem.width * escala);
  canvas.height = Math.round(imagem.height * escala);
  canvas.getContext('2d')?.drawImage(imagem, 0, 0, canvas.width, canvas.height);
  const jpeg = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
  if (!jpeg) throw new Error('Não foi possível converter a capa para JPEG.');
  if (jpeg.size > TAMANHO_MAXIMO) throw new Error('A capa passou de 8 MB. Envie uma imagem menor.');
  return jpeg;
}

export function useEnviarCapa() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { post: Post; file: File }) => {
      if (IS_DEMO) return;
      const jpeg = await paraJpeg(p.file);
      const path = `capas/${p.post.cliente_id}/${crypto.randomUUID()}.jpg`;
      const { error: eUp } = await supabase.storage
        .from('publicacao').upload(path, jpeg, { contentType: 'image/jpeg' });
      if (eUp) throw eUp;
      const { error } = await supabase
        .from('conteudo_aprovacao').update({ capa_path: path } as never).eq('id', p.post.id);
      if (error) {
        await supabase.storage.from('publicacao').remove([path]);
        throw error;
      }
      if (p.post.capa_path) await supabase.storage.from('publicacao').remove([p.post.capa_path]);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gestao-conteudo'] }),
  });
}

export function useTentarDeNovo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; campo: 'publicacao_status' | 'preparo_status' }) => {
      if (IS_DEMO) return;
      const { error } = await supabase
        .from('conteudo_aprovacao').update({ [p.campo]: null } as never).eq('id', p.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gestao-conteudo'] }),
  });
}

/** Equipe agenda (ou desfaz) a publicação sem esperar a aprovação do cliente no sistema. */
export function useAgendarEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; agendar: boolean }) => {
      if (IS_DEMO) return;
      const { error } = await supabase.rpc(
        'agendar_publicacao_equipe' as never, { p_id: p.id, p_agendar: p.agendar } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gestao-conteudo'] }),
  });
}

/** Data passou sem a aprovação do cliente: não publica, só avisa. */
export function passouSemAprovacao(p: Post): boolean {
  if (!p.dia_postagem || p.aprovado_cliente_em) return false;
  if ((p.categoria ?? 'organico') !== 'organico' || p.etapa === 'programado' || p.etapa === 'publicado') return false;
  const agora = new Date();
  const hoje = isoData(agora);
  if (p.dia_postagem !== hoje) return p.dia_postagem < hoje;
  return !!p.hora_postagem && p.hora_postagem.slice(0, 5) <= agora.toTimeString().slice(0, 5);
}

/** Tudo que precisa de ação nos clientes com publicação automática, de qualquer mês. */
export function useAvisosPublicacao(clienteIds: string[]) {
  return useQuery({
    queryKey: ['gestao-conteudo', 'avisos-publicacao', clienteIds] as const,
    enabled: clienteIds.length > 0,
    refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<Post[]> => {
      if (IS_DEMO) return [];
      const { data, error } = await supabase
        .from('conteudo_aprovacao')
        .select('*')
        .eq('categoria', 'organico')
        .in('cliente_id', clienteIds)
        .or(`publicacao_status.in.(falta_informacao,falta_capa,erro),and(aprovado_cliente_em.is.null,dia_postagem.lte.${isoData(new Date())})`)
        .order('dia_postagem', { ascending: true });
      if (error) throw error;
      return ((data ?? []) as unknown as Post[])
        .filter((p) => (p.publicacao_status && p.publicacao_status !== 'agendado') || passouSemAprovacao(p));
    },
  });
}

import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Textarea } from '@/shared/ui/Textarea';
import { useSalvarPost } from '@/modules/gestao-conteudo/api/gestaoApi';
import { useEnviarCapa } from '@/modules/gestao-conteudo/api/publicacaoApi';
import {
  FORMATO_CRIATIVO_OPCOES, FORMATO_OPCOES, LEGENDA_MAXIMA, deslocarMes, driveInfo, mesLabel, mesmoDiaEmOutroMes, type Categoria, type Post, type PostForm,
} from '@/modules/gestao-conteudo/types';
import type { ConteudoTipo } from '@/modules/conteudo/types';
import { semanaParaDia, semanasRotuladas } from '@/modules/gestao-conteudo/lib/semanas';
import { GlassIcon } from '@/shared/ui/GlassIcon';

interface Props {
  open: boolean;
  onClose: () => void;
  clienteId: string;
  mes: string;
  post?: Post;
  semanaInicial?: number;
  /** Criativo de tráfego: sem semana nem dia de postagem. */
  categoria?: Categoria;
}

const VAZIO: PostForm = {
  titulo: '', descricao: '', formato: 'reels', semana: 1, dia_postagem: null, link_drive: '',
  hora_postagem: null, legenda: '',
};

export function PostFormModal({ open, onClose, clienteId, mes, post, semanaInicial, categoria = 'organico' }: Props) {
  const criativo = categoria === 'criativo';
  const salvar = useSalvarPost();
  const enviarCapa = useEnviarCapa();
  const [capa, setCapa] = useState<File | null>(null);
  const capaInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<PostForm>(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [mesForm, setMesForm] = useState(mes);

  useEffect(() => {
    if (!open) return;
    setErro(null);
    setCapa(null);
    setMesForm(mes);
    setForm(post
      ? {
        titulo: post.titulo, descricao: post.descricao, formato: post.formato,
        semana: post.semana, dia_postagem: post.dia_postagem, link_drive: post.link_drive ?? '',
        hora_postagem: post.hora_postagem?.slice(0, 5) ?? null, legenda: post.legenda ?? '',
      }
      : { ...VAZIO, semana: semanaInicial ?? 1 });
  }, [open, post, semanaInicial, mes]);

  const set = <K extends keyof PostForm>(k: K, v: PostForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const info = driveInfo(form.link_drive);
  const opcoesMes = Array.from({ length: 10 }, (_, i) => deslocarMes(mes, i - 3))
    .map((m) => ({ value: m, label: mesLabel(m) }));

  // o dia acompanha o mês escolhido e a semana é recalculada para o novo mês
  function trocarMes(novo: string) {
    setMesForm(novo);
    const dia = mesmoDiaEmOutroMes(form.dia_postagem, novo);
    setForm((f) => ({ ...f, dia_postagem: dia, semana: semanaParaDia(novo, dia, f.semana) }));
  }

  function handleSalvar() {
    if (!form.titulo.trim()) { setErro(`Informe o título do ${criativo ? 'criativo' : 'conteúdo'}.`); return; }
    if (form.link_drive?.trim() && info.tipo === 'invalido') {
      setErro('Link inválido. Cole o link de compartilhamento do Google Drive.');
      return;
    }
    setErro(null);
    salvar.mutate(
      { id: post?.id, clienteId, mes: mesForm, categoria, dados: { ...form, titulo: form.titulo.trim() } },
      {
        onSuccess: async (id) => {
          // a capa é do Instagram e vai separada do link do Drive (não afeta a prévia do cliente)
          if (capa && id) {
            try {
              await enviarCapa.mutateAsync({
                post: { id, cliente_id: clienteId, capa_path: post?.capa_path ?? null } as Post, file: capa,
              });
            } catch (e) {
              setErro(`O post foi salvo, mas a capa não subiu: ${(e as Error).message}`);
              return;
            }
          }
          onClose();
        },
        onError: (e) => setErro(`Não foi possível salvar: ${(e as Error).message}`),
      },
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${post ? 'Editar' : 'Novo'} ${criativo ? 'criativo' : 'conteúdo'}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={handleSalvar} disabled={salvar.isPending || enviarCapa.isPending}>
            {salvar.isPending || enviarCapa.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {erro && (
          <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">{erro}</p>
        )}
        <Input label="Título *" value={form.titulo} onChange={(e) => set('titulo', e.target.value)}
          placeholder={criativo ? 'Ex: Criativo 01 — oferta de outubro' : 'Ex: Reels — bastidores da produção'} autoFocus />
        <Textarea label={criativo ? 'Copy / descrição' : 'Descrição / briefing'} rows={3} value={form.descricao}
          onChange={(e) => set('descricao', e.target.value)} />
        {criativo ? (
          <Select label="Formato" value={form.formato}
            onChange={(e) => set('formato', e.target.value as ConteudoTipo)}
            options={FORMATO_CRIATIVO_OPCOES} />
        ) : (
          <>
            {post && (
              <Select label="Mês" value={mesForm} onChange={(e) => trocarMes(e.target.value)} options={opcoesMes} />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Select label="Formato" value={form.formato}
                onChange={(e) => set('formato', e.target.value as ConteudoTipo)}
                options={FORMATO_OPCOES} />
              <Select label="Semana do mês" value={String(form.semana)}
                onChange={(e) => set('semana', Number(e.target.value))}
                options={semanasRotuladas(mesForm).map((s) => ({ value: String(s.numero), label: s.label }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Dia da postagem" type="date" value={form.dia_postagem ?? ''}
                onChange={(e) => set('dia_postagem', e.target.value || null)} />
              <Input label="Hora (Brasília)" type="time" value={form.hora_postagem ?? ''}
                onChange={(e) => set('hora_postagem', e.target.value || null)} />
            </div>
            <div className="space-y-1">
              <Textarea label="Legenda do Instagram" rows={4} maxLength={LEGENDA_MAXIMA} value={form.legenda}
                onChange={(e) => set('legenda', e.target.value)} />
              <p className="text-xs text-slate-400">
                É o texto que vai para o Instagram, e o cliente vê na aprovação. {form.legenda.length}/{LEGENDA_MAXIMA}
              </p>
              {post?.publicacao_status && post.publicacao_status !== 'publicado' && (
                <p className="text-xs text-amber-200">
                  Este post já foi aprovado: se mudar o arquivo, a legenda ou o formato, o cliente precisa aprovar de novo.
                </p>
              )}
            </div>
          </>
        )}
        <div className="space-y-1">
          <Input label="Link do arquivo no Drive" type="url" inputMode="url"
            placeholder="https://drive.google.com/file/d/…"
            value={form.link_drive ?? ''} onChange={(e) => set('link_drive', e.target.value)} />
          {info.tipo === 'arquivo' && <p className="text-xs text-emerald-400"><GlassIcon name="check" /> Arquivo reconhecido — a prévia aparece para você e para o cliente.</p>}
          {info.tipo === 'pasta' && <p className="text-xs text-amber-300">Pasta reconhecida (carrossel): a prévia mostra todas as imagens. Compartilhe a pasta como "Qualquer pessoa com o link".</p>}
          <p className="text-xs text-slate-400">
            No Drive: Compartilhar → "Qualquer pessoa com o link" → Copiar link.
          </p>
        </div>
        {!criativo && form.formato === 'reels' && (
          <div className="space-y-1">
            <p className="text-sm font-medium text-slate-200">Capa do Reels (Instagram)</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => capaInput.current?.click()}>
                {capa || post?.capa_path ? 'Trocar capa' : 'Escolher capa'}
              </Button>
              <span className="text-xs text-slate-300">
                {capa ? capa.name : post?.capa_path ? 'Capa já enviada' : 'Nenhuma capa'}
              </span>
              <input
                ref={capaInput} type="file" accept="image/*" className="hidden"
                onChange={(e) => { setCapa(e.target.files?.[0] ?? null); e.target.value = ''; }}
              />
            </div>
            <p className="text-xs text-slate-400">
              Imagem JPG ou PNG, enviada junto ao salvar. Vai só para o Instagram: não use o link do Drive para a capa,
              senão o vídeo não abre na aprovação do cliente.
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}

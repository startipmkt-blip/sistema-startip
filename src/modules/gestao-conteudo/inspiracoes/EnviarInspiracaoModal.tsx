import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { supabase } from '@/shared/lib/supabaseClient';
import { IS_DEMO } from '@/shared/lib/env';
import { useAuth } from '@/shared/auth/AuthProvider';
import { textoPuro } from '@/shared/ui/texto-rico/regras';
import { TIPO_LABEL, type DesignerTipo } from '@/modules/designer/api/demandasApi';
import { hojeLocal, labelMes, mesAnteriorProximo, mesDaSemana, semanasDoMes } from '@/modules/designer/lib/periodo';
import { copiarAnexo, descartarAnexo } from '@/modules/ideias/criativos/criativosApi';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';
import { inspiracoes, type FormatoInspiracao, type Inspiracao } from './inspiracoesApi';

const DESIGNER_NOME = 'Gabriel';

const TIPO_DO_FORMATO: Record<FormatoInspiracao, DesignerTipo> = {
  video: 'reels', carrossel: 'carrossel', imagem: 'post', stories: 'story', texto: 'post', outro: 'post',
};

interface Props {
  inspiracao: Inspiracao;
  clientes: ClienteGestao[];
  clienteInicial: string;
  onClose: () => void;
}

export function EnviarInspiracaoModal({ inspiracao: i, clientes, clienteInicial, onClose }: Props) {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const [clienteId, setClienteId] = useState(i.cliente_id ?? clienteInicial);
  const [mes, setMes] = useState(() => mesDaSemana(hojeLocal()));
  const [semana, setSemana] = useState(() => {
    const hoje = hojeLocal();
    const semanasDoAtual = semanasDoMes(mesDaSemana(hoje));
    return (semanasDoAtual.find((s) => hoje >= s.ini && hoje <= s.fim) ?? semanasDoAtual[0])?.ini ?? '';
  });
  const [tipo, setTipo] = useState<DesignerTipo>(TIPO_DO_FORMATO[i.formato]);
  const [erro, setErro] = useState<string | null>(null);

  const meses = useMemo(() => {
    const base = mesDaSemana(hojeLocal());
    return Array.from({ length: 6 }, (_, n) => mesAnteriorProximo(base, n)).map((m) => ({ value: m, label: labelMes(m) }));
  }, []);
  const semanas = useMemo(
    () => semanasDoMes(mes).map((s) => ({ value: s.ini, label: `Semana ${s.numero} (${s.label})` })),
    [mes],
  );

  function trocarMes(novo: string) {
    setMes(novo);
    setSemana(semanasDoMes(novo)[0]?.ini ?? '');
  }

  const enviar = useMutation({
    mutationFn: async () => {
      const agora = new Date().toISOString();
      if (IS_DEMO) {
        await inspiracoes.salvar(i.id, { designer_demanda_id: crypto.randomUUID(), usada_em: i.usada_em ?? agora });
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = (tabela: string) => (supabase.from as any)(tabela);
      const { data: gab } = await db('profiles').select('id').ilike('nome', `${DESIGNER_NOME}%`).limit(1);

      const insights = textoPuro(i.insights).trim();
      const briefing = [textoPuro(i.descricao).trim(), insights && `Como aplicar: ${insights}`, i.link && `Referência: ${i.link}`]
        .filter(Boolean).join('\n\n');
      // Cópia do arquivo: excluir a demanda ou a inspiração não pode apagar a imagem da outra.
      const capa = i.capa ? await copiarAnexo(i.capa) : null;

      const { data: demanda, error } = await db('designer_demandas').insert({
        cliente_id: clienteId,
        titulo: i.titulo,
        briefing: briefing || null,
        tipo,
        categoria: 'organico',
        status: 'a_fazer',
        origem: 'manual',
        anexos: capa ? [capa] : [],
        responsavel_id: gab?.[0]?.id ?? null,
        semana_ref: semana,
        criado_por: profile?.id ?? null,
      }).select('id').single();
      if (error) {
        if (capa) void descartarAnexo(capa.path);
        throw error;
      }
      await inspiracoes.salvar(i.id, { designer_demanda_id: demanda.id, usada_em: i.usada_em ?? agora });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['designer'] });
      qc.invalidateQueries({ queryKey: ['gestao-conteudo', 'inspiracoes'] });
      onClose();
    },
    onError: (e) => setErro((e as Error).message),
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={`Enviar ao designer — ${i.titulo}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => enviar.mutate()} disabled={enviar.isPending || !clienteId || !semana}>
            {enviar.isPending ? 'Enviando…' : i.designer_demanda_id ? 'Criar mesmo assim' : 'Criar demanda'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-slate-400">
          Cria a demanda em &quot;A fazer&quot; no Designer, com a capa, o link e o contexto desta inspiração.
        </p>
        {i.designer_demanda_id && (
          <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Esta inspiração já foi enviada ao designer. Criar de novo vai duplicar a demanda.
          </p>
        )}
        <Select
          label="Cliente"
          value={clienteId}
          onChange={(e) => setClienteId(e.target.value)}
          options={[{ value: '', label: 'Escolha o cliente' }, ...clientes.map((c) => ({ value: c.id, label: c.nome }))]}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <Select label="Mês" value={mes} onChange={(e) => trocarMes(e.target.value)} options={meses} />
          <Select label="Semana" value={semana} onChange={(e) => setSemana(e.target.value)} options={semanas} />
        </div>
        <Select
          label="Tipo da peça"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as DesignerTipo)}
          options={(Object.keys(TIPO_LABEL) as DesignerTipo[]).map((t) => ({ value: t, label: TIPO_LABEL[t] }))}
        />
        {erro && <p role="alert" className="text-sm text-red-400">{erro}</p>}
      </div>
    </Modal>
  );
}

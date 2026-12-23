import { useState } from 'react';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { useContasInstagram, useVincularInstagram } from '@/modules/gestao-conteudo/api/instagramApi';
import type { ClienteGestao } from '@/modules/gestao-conteudo/utils';

/** Perfil do Instagram do cliente: usado na prévia da aprovação e, se ligada, na publicação. */
export function ContaInstagram({ cliente }: { cliente: ClienteGestao }) {
  const [trocando, setTrocando] = useState(false);
  const escolher = !cliente.ig_user_id || trocando;
  const contas = useContasInstagram(escolher);
  const vincular = useVincularInstagram();
  const erro = (contas.error ?? vincular.error) as Error | null;

  function ligar(igUserId: string) {
    vincular.mutate({ clienteId: cliente.id, igUserId: igUserId || null }, { onSuccess: () => setTrocando(false) });
  }

  return (
    <Card className="flex flex-wrap items-end gap-3 p-3 text-sm">
      {escolher ? (
        <div className="min-w-[16rem]">
          <Select
            label="Conta do Instagram deste cliente"
            value={cliente.ig_user_id ?? ''}
            disabled={contas.isLoading || vincular.isPending}
            onChange={(e) => ligar(e.target.value)}
            options={[
              { value: '', label: contas.isLoading ? 'Carregando contas…' : 'Escolha a conta' },
              ...(contas.data ?? []).map((c) => ({ value: c.id, label: `@${c.username} (${c.pagina})` })),
            ]}
          />
        </div>
      ) : (
        <>
          <span className="text-slate-200">{cliente.publicar_instagram ? 'Publica em' : 'Perfil na prévia:'} <strong>@{cliente.ig_username}</strong></span>
          <Button variant="secondary" onClick={() => setTrocando(true)}>Trocar conta</Button>
        </>
      )}
      {!cliente.ig_user_id && contas.data?.length === 0 && (
        <p className="text-xs text-amber-200">O token não alcança nenhuma conta. Atribua a página e o Instagram ao usuário do sistema.</p>
      )}
      {erro && <p className="text-xs text-red-300">{erro.message}</p>}
    </Card>
  );
}

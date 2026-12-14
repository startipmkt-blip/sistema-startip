import { Card } from '@/shared/ui/Card';
import { GlassIcon } from '@/shared/ui/GlassIcon';
import { useConexaoInstagram, type Conexao } from '@/modules/gestao-conteudo/api/instagramApi';

const DIAS_DE_ANTECEDENCIA = 15;

export function problemaDoToken(c: Conexao): string | null {
  if (c.erro) return `A ligação com o Instagram falhou: ${c.erro}`;
  if (c.faltando.length) return `O token da Meta está sem a permissão ${c.faltando.join(', ')}.`;
  if (!c.expira_em) return null;
  const dias = Math.ceil((new Date(c.expira_em).getTime() - Date.now()) / 86_400_000);
  if (dias > DIAS_DE_ANTECEDENCIA) return null;
  return dias <= 0
    ? 'O token da Meta venceu. Gere um novo e salve no Supabase.'
    : `O token da Meta vence em ${dias} dia(s). Gere um novo e salve no Supabase.`;
}

/** Aparece só quando há algo a fazer no token; `ativo` = há cliente com publicação automática. */
export function AvisoToken({ ativo }: { ativo: boolean }) {
  const { data, error } = useConexaoInstagram(ativo);
  const texto = error ? `Não consegui conferir o token do Instagram: ${(error as Error).message}` : data && problemaDoToken(data);
  if (!ativo || !texto) return null;
  return (
    <Card className="border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
      <GlassIcon name="alert" /> {texto}
    </Card>
  );
}

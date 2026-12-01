import { useState } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { Spinner } from '@/shared/ui/Spinner';
import { useClientes } from '@/modules/clientes/api/clientesApi';
import { useAdicionarContaOtim, type ContaOtim } from '../api/contasApi';

export function AdicionarContaModal({ contas, onClose }: { contas: ContaOtim[]; onClose: () => void }) {
  const { data: clientes, isLoading } = useClientes('');
  const adicionar = useAdicionarContaOtim();
  const [busca, setBusca] = useState('');

  const naLista = new Set(contas.filter((c) => c.ativo).map((c) => c.cliente_id));
  const termo = busca.trim().toLowerCase();
  const disponiveis = (clientes ?? [])
    .filter((c) => c.status !== 'inativo' && !naLista.has(c.id) && c.nome.toLowerCase().includes(termo));

  return (
    <Modal open onClose={onClose} title="Adicionar cliente"
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
      <div className="space-y-3 text-sm">
        <input
          type="search"
          autoFocus
          placeholder="Buscar por nome…"
          aria-label="Buscar cliente"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="glass-field w-full px-3 py-2 text-sm focus:border-brand-400 focus:outline-none"
        />
        {adicionar.isError && (
          <p role="alert" className="text-xs text-red-400">Não foi possível adicionar: {(adicionar.error as Error).message}</p>
        )}
        {isLoading ? (
          <div className="flex justify-center p-6"><Spinner /></div>
        ) : disponiveis.length === 0 ? (
          <p className="py-4 text-center text-slate-400">
            Nenhum cliente disponível. Cadastre na aba Clientes (arquivados não aparecem aqui).
          </p>
        ) : (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto">
            {disponiveis.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-md border border-white/10 px-3 py-2">
                <span className="min-w-0 truncate text-slate-100">{c.nome}</span>
                <Button variant="secondary" disabled={adicionar.isPending}
                  onClick={() => adicionar.mutate({ cliente: c, contas })}>
                  Adicionar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

-- Inspirações: marca o envio ao designer e o uso da referência.
-- Só adiciona colunas; nada existente é apagado.
alter table public.inspiracoes
  add column if not exists designer_demanda_id uuid references public.designer_demandas(id) on delete set null,
  add column if not exists usada_em timestamptz;

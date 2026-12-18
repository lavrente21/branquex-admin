-- BRANQUEX · Data de confirmação das encomendas
-- Execute UMA vez no Supabase: SQL Editor > New query > colar > Run.
-- Cria orders.confirmed_at e um gatilho que a preenche sozinho quando o estado
-- passa de "Aguardando confirmação" para Confirmada (ou para um estado seguinte).
-- Se a encomenda voltar a "Aguardando confirmação", a data é limpa.
-- Não altera estado, stock nem pagamentos. Funciona com qualquer função que mude o estado.

alter table public.orders add column if not exists confirmed_at timestamptz;

create or replace function public.orders_set_confirmed_at()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'Aguardando confirmação' then
      new.confirmed_at := null;
    elsif new.status in ('Confirmada', 'Em preparação', 'Em distribuição', 'Entregue', 'Levantada')
          and new.confirmed_at is null then
      new.confirmed_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_confirmed_at on public.orders;
create trigger trg_orders_confirmed_at
  before update of status on public.orders
  for each row execute function public.orders_set_confirmed_at();

-- OPCIONAL: dar uma data às encomendas já confirmadas antes de hoje
-- (aproxima pela data de criação; só execute se aceitar essa aproximação).
-- update public.orders set confirmed_at = created_at
--   where confirmed_at is null and status in ('Confirmada','Em preparação','Em distribuição','Entregue','Levantada');

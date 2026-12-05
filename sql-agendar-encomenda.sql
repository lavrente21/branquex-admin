-- BRANQUEX · Data marcada / adiada da entrega
-- Execute UMA vez no Supabase: SQL Editor > New query > colar > Run.
-- Cria a coluna orders.scheduled_date (pode ficar vazia) e uma função para o painel a guardar.
-- Não altera estado, stock nem pagamentos. Só funciona com sessão iniciada (admin).
-- Nota: assume que o id da encomenda é uuid.

alter table public.orders add column if not exists scheduled_date date;

create or replace function public.set_order_schedule(p_order_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sem permissão.' using errcode = 'P0001';
  end if;
  select status into v_status from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Encomenda não encontrada.' using errcode = 'P0001';
  end if;
  if v_status in ('Cancelada', 'Entregue', 'Levantada') then
    raise exception 'Esta encomenda já não pode ser reagendada.' using errcode = 'P0001';
  end if;
  update public.orders set scheduled_date = p_date where id = p_order_id;
end;
$$;

revoke all on function public.set_order_schedule(uuid, date) from public, anon;
grant execute on function public.set_order_schedule(uuid, date) to authenticated;

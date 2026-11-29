-- BRANQUEX · Municípios e distritos de Luanda
-- Execute UMA vez no Supabase: SQL Editor > New query > colar > Run. Pode correr outra vez sem duplicar nada.
--
-- 1) Cria a tabela de distritos (cada distrito pertence a um município; o mesmo nome pode existir em municípios diferentes).
-- 2) Acrescenta os municípios que ainda não existem. Os que já existem (Viana, Maianga, Belas...) mantêm a taxa atual.
--    Os municípios NOVOS entram com taxa 0 e INATIVOS, para não aparecerem na loja com entrega grátis por engano:
--    depois, em Entregas, edite a taxa e clique em Ativar.
-- 3) Preenche os distritos.

create table if not exists public.districts (
  id uuid primary key default gen_random_uuid(),
  municipality_id uuid not null references public.municipalities(id) on delete cascade,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (municipality_id, name)
);

alter table public.districts enable row level security;

drop policy if exists districts_select on public.districts;
create policy districts_select on public.districts for select to anon, authenticated using (true);

drop policy if exists districts_write on public.districts;
create policy districts_write on public.districts for all to authenticated using (true) with check (true);

insert into public.municipalities (name, province, fee, active)
select v.name, 'Luanda', 0, false
from (values
  ('Ingombota'),
  ('Maianga'),
  ('Kilamba Kiaxi'),
  ('Cazenga'),
  ('Viana'),
  ('Belas'),
  ('Talatona'),
  ('Cacuaco'),
  ('Samba'),
  ('Rangel'),
  ('Sambizanga'),
  ('Camama'),
  ('Kilamba'),
  ('São Paulo')
) as v(name)
where not exists (select 1 from public.municipalities m where lower(m.name) = lower(v.name));

insert into public.districts (municipality_id, name)
select m.id, v.district
from (values
  ('Ingombota', 'Maculusso'),
  ('Ingombota', 'Alvalade'),
  ('Ingombota', 'Bairro Azul'),
  ('Ingombota', 'Kinaxixi'),
  ('Ingombota', 'Mutamba'),
  ('Ingombota', 'Ilha de Luanda'),
  ('Ingombota', 'Cidade Alta'),
  ('Ingombota', 'Marginal'),
  ('Maianga', 'Maianga'),
  ('Maianga', 'Alvalade'),
  ('Maianga', 'Prenda'),
  ('Maianga', 'Cassenda'),
  ('Maianga', 'Mártires'),
  ('Maianga', 'Cassequel'),
  ('Maianga', 'Catinton'),
  ('Maianga', 'Rocha Pinto'),
  ('Maianga', 'Bairro Popular'),
  ('Maianga', 'Gamek'),
  ('Maianga', 'Vila Estoril'),
  ('Kilamba Kiaxi', 'Golf 1'),
  ('Kilamba Kiaxi', 'Golf 2'),
  ('Kilamba Kiaxi', 'Palanca'),
  ('Kilamba Kiaxi', 'Nova Vida'),
  ('Kilamba Kiaxi', 'Sapú'),
  ('Cazenga', 'Hoji-ya-Henda'),
  ('Cazenga', 'Tala Hady'),
  ('Cazenga', 'Kalawenda'),
  ('Cazenga', 'Kikolo'),
  ('Cazenga', 'Cuca'),
  ('Viana', 'Viana Sede'),
  ('Viana', 'Zango 0'),
  ('Viana', 'Zango 1'),
  ('Viana', 'Zango 2'),
  ('Viana', 'Zango 3'),
  ('Viana', 'Zango 4'),
  ('Viana', 'Zango 5'),
  ('Viana', 'Estalagem'),
  ('Viana', 'Vila Flor'),
  ('Viana', 'Kikuxi'),
  ('Viana', 'Capalanca'),
  ('Viana', 'Calemba 2'),
  ('Viana', 'Grafanil'),
  ('Viana', 'Km 12'),
  ('Viana', 'Km 14'),
  ('Viana', 'Km 25'),
  ('Viana', 'Vila Pacífica'),
  ('Belas', 'Benfica'),
  ('Belas', 'Vila Verde'),
  ('Belas', 'Ramiros'),
  ('Belas', 'Tamiris'),
  ('Talatona', 'Talatona'),
  ('Talatona', 'Lar do Patriota'),
  ('Talatona', 'Futungo de Belas'),
  ('Talatona', 'Cidade Universitária'),
  ('Talatona', 'Morro Bento'),
  ('Cacuaco', 'Cacuaco Sede'),
  ('Cacuaco', 'Kikolo'),
  ('Cacuaco', 'Sequele'),
  ('Cacuaco', 'Panguila'),
  ('Cacuaco', 'Bairro dos Pescadores'),
  ('Samba', 'Samba'),
  ('Samba', 'Corimba'),
  ('Samba', 'Gamek'),
  ('Rangel', 'Marçal'),
  ('Rangel', 'Rangel'),
  ('Rangel', 'Vila Alice'),
  ('Rangel', 'Terra Nova'),
  ('Rangel', 'Nelito Soares'),
  ('Rangel', 'Precol'),
  ('Camama', 'Camama'),
  ('Kilamba', 'Centralidade do Kilamba'),
  ('Kilamba', 'KK 5000')
) as v(municipality, district)
join public.municipalities m on lower(m.name) = lower(v.municipality)
on conflict (municipality_id, name) do nothing;

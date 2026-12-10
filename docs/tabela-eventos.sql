-- Rode este SQL no SQL Editor do Supabase (projeto vdumgwsfvpmeatukbqkx).
-- A tabela guarda os eventos lidos pela extensão: entradas, saídas e os
-- marcos de abertura/despacho de cada ciclo.

create table if not exists public.eventos (
  id uuid primary key,
  tipo text not null,
  processo text not null,
  assunto text,
  lista text,
  origem_sigla text,
  destino_sigla text,
  vista_em timestamptz not null,
  ultima_visao timestamptz,
  entrada_id uuid,
  estimado boolean default true,
  despacho text,
  autor text,
  abertura_em timestamptz,
  abertura_por text,
  visualizacoes jsonb,
  url text,
  atualizado_em timestamptz default now()
);

create index if not exists eventos_vista_em_idx on public.eventos (vista_em);
create index if not exists eventos_processo_idx on public.eventos (processo);

-- Privilégios no nível do Postgres (RLS por si só não basta).
grant usage on schema public to anon;
grant select, insert, update, delete on public.eventos to anon;

alter table public.eventos enable row level security;

-- A chave publishable é pública: liberamos leitura e escrita para anon.
-- Se você quiser restringir depois, troque estas políticas por autenticação.
drop policy if exists "eventos_leitura" on public.eventos;
create policy "eventos_leitura" on public.eventos
  for select to anon using (true);

drop policy if exists "eventos_insercao" on public.eventos;
create policy "eventos_insercao" on public.eventos
  for insert to anon with check (true);

drop policy if exists "eventos_atualizacao" on public.eventos;
create policy "eventos_atualizacao" on public.eventos
  for update to anon using (true) with check (true);

drop policy if exists "eventos_exclusao" on public.eventos;
create policy "eventos_exclusao" on public.eventos
  for delete to anon using (true);

-- =============================================================================
-- 0022_unique_visits.sql — a room's visit counter counts people, not openings.
--
-- Before: room_add_visit(cell) added 1 every time anyone opened the room, so
-- one person opening it ten times counted ten.
--
--   * room_visit_log(cell_id, visitor, created_at, pk(cell_id, visitor)):
--     one row per visitor per room. `visitor` is a 64-hex hash made by the
--     room-warmth function from the browser's random visitor id (or, for a
--     page without one, from the IP hash). Never a raw id or IP.
--   * room_add_visit(p_cell_id, p_visitor): counts the visit only the first
--     time this visitor opens this room; again -> same count, nothing added.
--       { "ok": true, "visits": n, "already": bool } / NOT_LIT / INVALID_ARGS
--   * room_stats_prepare also clears the visit log when a plot changes owner
--     (the new owner starts from 0, as for warmth).
--   * room_add_visit(integer) from 0011 stays until the new room-warmth
--     function is deployed (the old one calls it); nothing else uses it.
--   * Counts already in room_stats are kept as they are.
-- Service_role only, like 0011.
-- =============================================================================

create table public.room_visit_log (
  cell_id    integer     not null references public.map_cells(id) on delete restrict,
  visitor    text        not null,
  created_at timestamptz not null default now(),
  primary key (cell_id, visitor),
  constraint room_visit_log_visitor_format check (visitor ~ '^[0-9a-f]{64}$')
);

alter table public.room_visit_log enable row level security;
revoke all on table public.room_visit_log from public, anon, authenticated;
grant select, insert, update, delete on table public.room_visit_log to service_role;

-- 0011's room_stats_prepare, plus: clear the visit log on a new owner.
create or replace function public.room_stats_prepare(p_cell_id integer)
returns bigint
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_order       bigint;
  v_stats_order bigint;
begin
  if p_cell_id is null then
    return null;
  end if;

  select o.id into v_order
    from public.cell_holds h
    join public.orders o on o.id = h.order_id
   where h.cell_id = p_cell_id and h.expires_at = 'infinity' and o.status = 'paid';
  if v_order is null then
    return null;
  end if;

  insert into public.room_stats (cell_id, order_id) values (p_cell_id, v_order)
  on conflict (cell_id) do nothing;

  select s.order_id into v_stats_order from public.room_stats s where s.cell_id = p_cell_id for update;

  if v_stats_order is distinct from v_order then
    update public.room_stats
       set order_id = v_order, warmth = 0, visits = 0, updated_at = now()
     where cell_id = p_cell_id;
    delete from public.room_warmth_log where cell_id = p_cell_id;
    delete from public.room_visit_log  where cell_id = p_cell_id;
  end if;

  return v_order;
end;
$$;

create function public.room_add_visit(p_cell_id integer, p_visitor text)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_order    bigint;
  v_inserted integer;
  v_visits   integer;
begin
  if p_visitor is null or p_visitor !~ '^[0-9a-f]{64}$' then
    return json_build_object('ok', false, 'error', 'INVALID_ARGS');
  end if;

  v_order := public.room_stats_prepare(p_cell_id);
  if v_order is null then
    return json_build_object('ok', false, 'error', 'NOT_LIT');
  end if;

  insert into public.room_visit_log (cell_id, visitor) values (p_cell_id, p_visitor)
  on conflict (cell_id, visitor) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    update public.room_stats
       set visits = visits + 1, updated_at = now()
     where cell_id = p_cell_id
    returning visits into v_visits;
  else
    select visits into v_visits from public.room_stats where cell_id = p_cell_id;
  end if;

  return json_build_object('ok', true, 'visits', v_visits, 'already', v_inserted = 0);
end;
$$;

revoke all on function public.room_stats_prepare(integer)       from public, anon, authenticated;
revoke all on function public.room_add_visit(integer, text)      from public, anon, authenticated;
grant execute on function public.room_stats_prepare(integer)     to service_role;
grant execute on function public.room_add_visit(integer, text)   to service_role;

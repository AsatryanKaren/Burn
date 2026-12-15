-- =============================================================================
-- 0023_room_gifts.sql — gifts between homes.
--
-- Contract: docs/ARCHITECTURE.md "Gifts between homes (migration 0023)".
-- Requires 0011_room_warmth (latest get_cell). Apply before deploying the
-- room-gift function. Apply once.
--
-- The owner of a paid home leaves a wrapped gift (one of ten New Year items)
-- in another lit home, once per giver home per room. The owner of that home
-- opens it; the item then joins their room (orders.room) like other decor.
--
--   * room_gifts(id, cell_id, order_id = the receiving light, sender_order_id
--     = the giver's light, item, created_at, opened_at null until opened).
--     One gift per (order_id, sender_order_id). A gift belongs to the light,
--     not the plot: if the plot changes owner, the old gifts stay with the old
--     order and are no longer shown.
--   * room_give_gift(p_cell_id, p_sender_order, p_item)
--       -> { ok: true, id, already } | { ok: false, error: NOT_LIT | OWN_HOME | GIFTS_FULL | INVALID_ARGS }
--     At most 40 wrapped gifts wait in one room (GIFTS_FULL).
--   * room_open_gift(p_order_id, p_gift_id)
--       -> { ok: true, item, already, opened: { item: n } } | { ok: false, error: NOT_FOUND }
--   * room_gift_counts(p_order_id) -> { item: n } of the opened gifts.
--   * orders_room_shape accepts room version 2 (the wall wreath is an item).
--   * get_cell gains `gifts`: [[id, item, sender_cell_id, sender_signature], ...],
--     the wrapped gifts of the lit plot (oldest first, at most 40). The
--     giver's signature only once approved (same rule as `signature`).
--     Everything it returned in 0011 is unchanged.
-- Table: RLS on, no policies, service_role only (like 0011).
-- =============================================================================

create table public.room_gifts (
  id              bigint      generated always as identity primary key,
  cell_id         integer     not null references public.map_cells(id) on delete restrict,
  order_id        bigint      not null references public.orders(id) on delete cascade,
  sender_order_id bigint      not null references public.orders(id) on delete cascade,
  item            text        not null,
  created_at      timestamptz not null default now(),
  opened_at       timestamptz,
  constraint room_gifts_once unique (order_id, sender_order_id),
  constraint room_gifts_not_self check (order_id <> sender_order_id),
  constraint room_gifts_item check (item in (
    'g_mandarins', 'g_gata', 'g_champagne', 'g_globe', 'g_santa',
    'g_snowmaiden', 'g_sign2027', 'g_sparklers', 'g_sled', 'g_wreath'))
);

-- wrapped gifts of a light (get_cell, the GIFTS_FULL count)
create index room_gifts_waiting_idx on public.room_gifts (order_id, created_at) where opened_at is null;
create index room_gifts_sender_idx on public.room_gifts (sender_order_id);

alter table public.room_gifts enable row level security;
revoke all on table public.room_gifts from public, anon, authenticated;
grant select, insert, update, delete on table public.room_gifts to service_role;

-- -----------------------------------------------------------------------------
-- room_give_gift: the giver's checks (a paid home) are done by the function;
-- here: the receiving plot is lit, it is not the giver's own light, and the
-- room has room for another wrapped gift.
-- -----------------------------------------------------------------------------
create function public.room_give_gift(p_cell_id integer, p_sender_order bigint, p_item text)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_order    bigint;
  v_id       bigint;
  v_waiting  integer;
begin
  if p_cell_id is null or p_sender_order is null or p_item is null or p_item not in (
    'g_mandarins', 'g_gata', 'g_champagne', 'g_globe', 'g_santa',
    'g_snowmaiden', 'g_sign2027', 'g_sparklers', 'g_sled', 'g_wreath') then
    return json_build_object('ok', false, 'error', 'INVALID_ARGS');
  end if;

  -- the plot's current paid light, locked so two gifts can't both pass the count
  select o.id into v_order
    from public.cell_holds h
    join public.orders o on o.id = h.order_id
   where h.cell_id = p_cell_id and h.expires_at = 'infinity' and o.status = 'paid'
     for update of o;
  if v_order is null then
    return json_build_object('ok', false, 'error', 'NOT_LIT');
  end if;
  if v_order = p_sender_order then
    return json_build_object('ok', false, 'error', 'OWN_HOME');
  end if;

  select g.id into v_id from public.room_gifts g where g.order_id = v_order and g.sender_order_id = p_sender_order;
  if v_id is not null then
    return json_build_object('ok', true, 'id', v_id, 'already', true);
  end if;

  select count(*) into v_waiting from public.room_gifts g where g.order_id = v_order and g.opened_at is null;
  if v_waiting >= 40 then
    return json_build_object('ok', false, 'error', 'GIFTS_FULL');
  end if;

  insert into public.room_gifts (cell_id, order_id, sender_order_id, item)
  values (p_cell_id, v_order, p_sender_order, p_item)
  returning id into v_id;

  return json_build_object('ok', true, 'id', v_id, 'already', false);
end;
$$;

-- -----------------------------------------------------------------------------
-- room_open_gift: marks a gift of the light p_order_id as opened (again: no
-- change, already = true) and answers the opened counts of that light.
-- -----------------------------------------------------------------------------
create function public.room_open_gift(p_order_id bigint, p_gift_id bigint)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_item   text;
  v_opened timestamptz;
begin
  select g.item, g.opened_at into v_item, v_opened
    from public.room_gifts g
   where g.id = p_gift_id and g.order_id = p_order_id
     for update;
  if v_item is null then
    return json_build_object('ok', false, 'error', 'NOT_FOUND');
  end if;

  if v_opened is null then
    update public.room_gifts set opened_at = now() where id = p_gift_id;
  end if;

  return json_build_object('ok', true, 'item', v_item, 'already', v_opened is not null,
    'opened', public.room_gift_counts(p_order_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- room_gift_counts: { item: n } of the opened gifts of a light ({} when none).
-- -----------------------------------------------------------------------------
create function public.room_gift_counts(p_order_id bigint)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(json_object_agg(item, n), '{}'::json)
    from (select g.item, count(*) as n
            from public.room_gifts g
           where g.order_id = p_order_id and g.opened_at is not null
           group by g.item) x;
$$;

revoke all on function public.room_give_gift(integer, bigint, text) from public, anon, authenticated;
revoke all on function public.room_open_gift(bigint, bigint)        from public, anon, authenticated;
revoke all on function public.room_gift_counts(bigint)              from public, anon, authenticated;
grant execute on function public.room_give_gift(integer, bigint, text) to service_role;
grant execute on function public.room_open_gift(bigint, bigint)        to service_role;
grant execute on function public.room_gift_counts(bigint)              to service_role;

-- -----------------------------------------------------------------------------
-- get_cell — as in 0011, plus `gifts` (wrapped gifts of the lit plot).
-- { cell_id, province, town_index, status: free|held|lit, icon, color, big,
--   message, signature, lit_at, room, warmth, visits, gifts }
-- -----------------------------------------------------------------------------
create or replace function public.get_cell(p_cell_id integer)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'cell_id',    c.id,
    'province',   c.province,
    'town_index', c.town_index,
    'status',     case when o.id is not null then 'lit'
                       when h.expires_at > now() then 'held'
                       else 'free' end,
    'icon',       o.light_icon,
    'color',      o.light_color,
    'big',        coalesce(o.product = 'light_big', false),
    'message',    case when o.moderation = 'approved' then o.text end,
    'signature',  case when o.moderation = 'approved' then o.light_signature end,
    'lit_at',     o.paid_at,
    'room',       o.room,
    'warmth',     coalesce(s.warmth, 0),
    'visits',     coalesce(s.visits, 0),
    'gifts',      coalesce((
                    select json_agg(json_build_array(g.id, g.item, so.cell_id,
                                    case when so.moderation = 'approved' then so.light_signature end)
                                    order by g.created_at, g.id)
                      from (select * from public.room_gifts g0
                             where g0.order_id = o.id and g0.opened_at is null
                             order by g0.created_at, g0.id
                             limit 40) g
                      join public.orders so on so.id = g.sender_order_id
                  ), '[]'::json)
  )
    from public.map_cells c
    left join public.cell_holds h on h.cell_id = c.id
    left join public.orders o     on o.id = h.order_id and h.expires_at = 'infinity' and o.status = 'paid'
    left join public.room_stats s on s.cell_id = c.id and s.order_id = o.id
   where c.id = p_cell_id;
$$;

revoke all on function public.get_cell(integer) from public;
grant execute on function public.get_cell(integer) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Room version 2: the wall wreath became an item ("wreath") the owner can move
-- or remove. The shape backstop of 0010 accepted only v = 1; now 1 or 2.
-- -----------------------------------------------------------------------------
alter table public.orders drop constraint orders_room_shape;
alter table public.orders
  add constraint orders_room_shape check (
    room is null or (
      jsonb_typeof(room) = 'object'
      and room -> 'v' in ('1'::jsonb, '2'::jsonb)
      and jsonb_typeof(room -> 'items') = 'array'
      and jsonb_array_length(room -> 'items') <= 40
      and octet_length(room::text) <= 8192
      and pg_column_size(room) <= 8192
    )
  );

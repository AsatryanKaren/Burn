-- =============================================================================
-- 0021_warm_names.sql — the "Ամենաջերմ սենյակները" list shows whose room it is.
--
--   * get_map().warm entries grow from [cell_id, warmth] to
--     [cell_id, warmth, signature]. signature = the name the owner typed
--     ("Քո անունը"), only when the order's moderation is 'approved' (the same
--     rule get_cell already applies when anyone opens the room); otherwise
--     null and the site shows the place instead.
--   * Everything else is 0012 unchanged. create or replace keeps the grants;
--     restated.
-- =============================================================================

create or replace function public.get_map()
returns json
language sql
stable
security definer
set search_path = public
set work_mem = '32MB'
as $$
  with lit as (
    select h.cell_id,
           o.id as order_id,
           -- the 4 packed bytes as one integer: id << 8 | icon << 4 | color << 1 | big
           (h.cell_id << 8)
             | (coalesce(array_position(array['tree', 'home', 'candle', 'star', 'gift', 'pomegranate'], o.light_icon) - 1, 0) << 4)
             | (coalesce(array_position(array['amber', 'red', 'green', 'white', 'blue', 'violet'], o.light_color) - 1, 0) << 1)
             | (case when o.product = 'light_big' then 1 else 0 end) as word
      from public.cell_holds h
      join public.orders o on o.id = h.order_id
     where h.expires_at = 'infinity' and o.status = 'paid'
  ), provinces(code, sort) as (
    values ('yer', 1), ('ara', 2), ('arm', 3), ('ag', 4), ('kt', 5), ('gr', 6),
           ('sh', 7), ('lo', 8), ('tv', 9), ('vd', 10), ('su', 11)
  ), warm as (
    select s.cell_id, s.warmth,
           -- the owner's name, only once approved (the same rule as get_cell)
           case when o.moderation = 'approved' then o.light_signature end as signature
      from public.room_stats s
      join lit on lit.cell_id = s.cell_id and lit.order_id = s.order_id
      join public.orders o on o.id = lit.order_id
     where s.warmth > 0
     order by s.warmth desc, s.cell_id
     limit 50
  )
  select json_build_object(
    'lit_packed',  replace(encode(coalesce(
                     (select string_agg(int4send(word), ''::bytea order by word)
                        from lit),
                     ''::bytea), 'base64'), E'\n', ''),
    'held_packed', replace(encode(coalesce(
                     (select string_agg(substring(int4send(h.cell_id) from 2), ''::bytea order by h.cell_id)
                        from public.cell_holds h
                       where h.expires_at <> 'infinity' and h.expires_at > now()),
                     ''::bytea), 'base64'), E'\n', ''),
    'total',       (select count(*) from public.map_cells),
    'lit_count',   (select count(*) from lit),
    -- one pass over lit (0011 scanned it once per province)
    'by_province', (select json_object_agg(p.code, coalesce(n.cnt, 0) order by p.sort)
                      from provinces p
                      left join (select c.province, count(*) as cnt
                                   from lit join public.map_cells c on c.id = lit.cell_id
                                  group by c.province) n on n.province = p.code),
    'warm',        coalesce((select json_agg(json_build_array(cell_id, warmth, signature) order by warmth desc, cell_id) from warm),
                            '[]'::json),
    'updated_at',  now()
  );
$$;

revoke all on function public.get_map() from public;
grant execute on function public.get_map() to anon, authenticated, service_role;

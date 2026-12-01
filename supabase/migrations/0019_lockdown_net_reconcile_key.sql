-- =============================================================================
-- 0019_lockdown_net_reconcile_key.sql — two hardening fixes.
--
--   * pg_net: same revoke as 0007. On Supabase it changes nothing: schema
--     net and its functions belong to supabase_admin, whose own grants to
--     anon / PUBLIC `postgres` cannot revoke (checked live 2026-12-01). They
--     are unreachable anyway: the API only exposes `public`, and no public
--     function calls net.*. Kept for self-hosted setups.
--   * ameria-reconcile now needs a key, so nobody else can use up its global
--     rate limit. The key is generated here and kept only in Vault: the cron
--     job reads it at every run and sends it as `x-reconcile-key`; the
--     function checks it with ameria_reconcile_key_ok() (service_role only).
--     Nobody ever sees or copies the key. Re-running keeps the existing key.
-- =============================================================================

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'net') then
    revoke all on all functions in schema net from anon, authenticated, public;
    revoke usage on schema net from anon, authenticated;
  end if;
end
$$;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ameria_reconcile_key') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
      'ameria_reconcile_key',
      'Header key pg_cron sends to the ameria-reconcile function (0019)'
    );
  end if;
end
$$;

create or replace function public.ameria_reconcile_key_ok(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(length(p_key) = 64 and exists (
    select 1 from vault.decrypted_secrets
     where name = 'ameria_reconcile_key' and decrypted_secret = p_key
  ), false);
$$;

revoke all on function public.ameria_reconcile_key_ok(text) from public, anon, authenticated;
grant execute on function public.ameria_reconcile_key_ok(text) to service_role;

-- The schedule, now with the key (replaces the 0018 job).
select cron.unschedule(jobid) from cron.job where jobname = 'ameria-reconcile';
select cron.schedule(
  'ameria-reconcile',
  '*/3 * * * *',
  $job$
    select net.http_post(
      url := 'https://maqcaowpfhmqcavboszy.supabase.co/functions/v1/ameria-reconcile',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-reconcile-key', (select decrypted_secret from vault.decrypted_secrets where name = 'ameria_reconcile_key')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  $job$
);

-- =============================================================================
-- 0020_keep_warm.sql — keep the two functions a buyer meets right after paying
-- awake, so the return from the bank and the result page don't wait ~2 s for
-- a cold start.
--
--   * pg_cron job `keep-warm`: every minute, a DELETE to pay-return-ameria and
--     to order-status. Both answer an unsupported method with 405 straight
--     away: no database work, no logging, no rate-limit rows. About 86 000
--     invocations a month.
-- =============================================================================

select cron.unschedule(jobid) from cron.job where jobname = 'keep-warm';
select cron.schedule(
  'keep-warm',
  '* * * * *',
  $job$
    select net.http_delete(url := 'https://maqcaowpfhmqcavboszy.supabase.co/functions/v1/pay-return-ameria', timeout_milliseconds := 10000);
    select net.http_delete(url := 'https://maqcaowpfhmqcavboszy.supabase.co/functions/v1/order-status', timeout_milliseconds := 10000);
  $job$
);

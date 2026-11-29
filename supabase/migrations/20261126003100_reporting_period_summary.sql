-- Phase 4 corrective migration: support month and year financial summaries.
create or replace function public.get_admin_reporting_period_summary(p_period_start timestamptz, p_period_end timestamptz)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.user_can_view_reporting() then raise exception 'Forbidden'; end if;
  if p_period_start is null or p_period_end is null or p_period_end <= p_period_start or p_period_end - p_period_start > interval '366 days' then raise exception 'Invalid reporting period'; end if;
  return jsonb_build_object(
    'verified_amount_paise', coalesce((select sum(x.amount_paise) from (select distinct on (me.order_id) me.order_id, me.amount_paise from public.monetary_events me where me.event_type = 'PAYMENT_VERIFIED' and me.created_at >= p_period_start and me.created_at < p_period_end order by me.order_id, me.created_at, me.id) x), 0),
    'units_sold', coalesce((select sum(oi.quantity) from public.order_items oi where exists (select 1 from public.monetary_events me where me.order_id = oi.order_id and me.event_type = 'PAYMENT_VERIFIED' and me.created_at >= p_period_start and me.created_at < p_period_end)), 0),
    'verified_order_count', (select count(distinct me.order_id) from public.monetary_events me where me.event_type = 'PAYMENT_VERIFIED' and me.created_at >= p_period_start and me.created_at < p_period_end)
  );
end;
$$;
revoke all on function public.get_admin_reporting_period_summary(timestamptz, timestamptz) from public;
grant execute on function public.get_admin_reporting_period_summary(timestamptz, timestamptz) to authenticated;

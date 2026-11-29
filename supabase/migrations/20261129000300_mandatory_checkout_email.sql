-- Require a valid email snapshot for every new checkout. Existing rows were
-- checked before this migration; no customer records are fabricated or changed.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.checkouts'::regclass
      and conname = 'checkouts_customer_snapshot_email_check'
  ) then
    alter table public.checkouts
      add constraint checkouts_customer_snapshot_email_check
      check ((customer_snapshot->>'email') ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$');
  end if;
end;
$$;

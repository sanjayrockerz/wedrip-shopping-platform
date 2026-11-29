-- Merchant configuration and approved QR lifecycle.
-- Live payment remains unavailable until an administrator explicitly approves a QR/VPA pair.
create table if not exists public.business_settings (
  id integer primary key default 1 check (id = 1),
  display_name text not null default 'WeDrip' check (char_length(trim(display_name)) between 2 and 120),
  support_email text check (support_email is null or char_length(trim(support_email)) <= 254),
  support_phone text check (support_phone is null or char_length(trim(support_phone)) <= 32),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

create table if not exists public.merchant_payment_configs (
  id uuid primary key default gen_random_uuid(),
  merchant_display_name text not null check (char_length(trim(merchant_display_name)) between 2 and 120),
  approved_vpa text check (approved_vpa is null or char_length(trim(approved_vpa)) between 3 and 254),
  receiving_account_ref text,
  qr_storage_key text,
  qr_public_url text,
  qr_sha256 text,
  status text not null default 'DRAFT' check (status in ('DRAFT','PENDING_VERIFICATION','APPROVED','REJECTED')),
  verification_note text,
  verified_at timestamptz,
  verified_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
create index if not exists merchant_payment_configs_status_idx on public.merchant_payment_configs(status, updated_at desc);

alter table public.business_settings enable row level security;
alter table public.merchant_payment_configs enable row level security;
drop policy if exists "Admins manage business settings" on public.business_settings;
create policy "Admins manage business settings" on public.business_settings for all to authenticated using (public.user_can_manage_settings()) with check (public.user_can_manage_settings());
drop policy if exists "Admins manage merchant payment config" on public.merchant_payment_configs;
create policy "Admins manage merchant payment config" on public.merchant_payment_configs for all to authenticated using (public.user_can_manage_settings()) with check (public.user_can_manage_settings());
revoke all on public.business_settings, public.merchant_payment_configs from anon, authenticated;
grant select, insert, update on public.business_settings, public.merchant_payment_configs to authenticated;

insert into storage.buckets (id, name, public) values ('merchant-qr', 'merchant-qr', true)
on conflict (id) do update set public = true;
drop policy if exists "Public can read approved merchant QR" on storage.objects;
create policy "Public can read approved merchant QR" on storage.objects for select to anon, authenticated using (bucket_id = 'merchant-qr');
drop policy if exists "Settings admins upload merchant QR" on storage.objects;
create policy "Settings admins upload merchant QR" on storage.objects for insert to authenticated with check (bucket_id = 'merchant-qr' and public.user_can_manage_settings());
drop policy if exists "Settings admins update merchant QR" on storage.objects;
create policy "Settings admins update merchant QR" on storage.objects for update to authenticated using (bucket_id = 'merchant-qr' and public.user_can_manage_settings()) with check (bucket_id = 'merchant-qr' and public.user_can_manage_settings());
drop policy if exists "Settings admins delete merchant QR" on storage.objects;
create policy "Settings admins delete merchant QR" on storage.objects for delete to authenticated using (bucket_id = 'merchant-qr' and public.user_can_manage_settings());

-- Phase 5 corrective migration: allow catalog staff to persist product edits.
-- Public/anonymous users retain read-only access to active products.
drop policy if exists "Catalog staff manage products" on public.products;
create policy "Catalog staff manage products"
  on public.products
  for all
  to authenticated
  using (public.user_can_manage_catalog())
  with check (public.user_can_manage_catalog());


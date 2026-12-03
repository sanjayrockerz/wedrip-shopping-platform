-- Product reviews: authenticated, verified-purchase ratings with moderation.
create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  moderation_status text not null default 'PENDING' check (moderation_status in ('PENDING','APPROVED','HIDDEN','REPORTED')),
  verified_order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(product_id, user_id)
);

create index if not exists product_reviews_product_status_idx
  on public.product_reviews(product_id, moderation_status, created_at desc, id desc);
create index if not exists product_reviews_status_idx
  on public.product_reviews(moderation_status, created_at desc);

alter table public.product_reviews enable row level security;

drop policy if exists "Public can read approved product reviews" on public.product_reviews;
create policy "Public can read approved product reviews"
  on public.product_reviews for select
  to anon, authenticated
  using (moderation_status = 'APPROVED');

drop policy if exists "Customers read their own product review" on public.product_reviews;
create policy "Customers read their own product review"
  on public.product_reviews for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Admins manage product reviews" on public.product_reviews;
create policy "Admins manage product reviews"
  on public.product_reviews for all
  to authenticated
  using (public.user_is_admin())
  with check (public.user_is_admin());

create or replace function public.submit_product_review(
  p_product_id uuid,
  p_rating integer,
  p_comment text default null
)
returns public.product_reviews
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_order_id uuid;
  v_review public.product_reviews;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  if v_user is null then raise exception 'Authentication is required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Rating must be between 1 and 5'; end if;
  if v_comment is not null and char_length(v_comment) > 1000 then raise exception 'Comment must be 1000 characters or fewer'; end if;

  select o.id into v_order_id
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.user_id = v_user
    and oi.product_id = p_product_id
    and o.payment_status = 'PAID'
    and o.status not in ('CANCELLED', 'REFUNDED')
  order by o.confirmed_at desc nulls last, o.created_at desc
  limit 1;

  if v_order_id is null then raise exception 'A confirmed purchase is required to review this product'; end if;

  insert into public.product_reviews(product_id, user_id, rating, comment, moderation_status, verified_order_id)
  values (p_product_id, v_user, p_rating, v_comment, 'PENDING', v_order_id)
  on conflict (product_id, user_id) do update set
    rating = excluded.rating,
    comment = excluded.comment,
    moderation_status = 'PENDING',
    verified_order_id = excluded.verified_order_id,
    updated_at = now()
  returning * into v_review;

  return v_review;
end;
$$;

revoke all on function public.submit_product_review(uuid, integer, text) from public;
grant execute on function public.submit_product_review(uuid, integer, text) to authenticated;

create or replace function public.product_review_summary(p_product_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'average_rating', coalesce(round(avg(rating)::numeric, 1), 0),
    'review_count', count(*)::integer,
    'distribution', jsonb_build_object(
      '1', count(*) filter (where rating = 1),
      '2', count(*) filter (where rating = 2),
      '3', count(*) filter (where rating = 3),
      '4', count(*) filter (where rating = 4),
      '5', count(*) filter (where rating = 5)
    )
  )
  from public.product_reviews
  where product_id = p_product_id and moderation_status = 'APPROVED';
$$;

revoke all on function public.product_review_summary(uuid) from public;
grant execute on function public.product_review_summary(uuid) to anon, authenticated;

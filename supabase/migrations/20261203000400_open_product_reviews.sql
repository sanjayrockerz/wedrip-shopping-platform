-- Allow any authenticated customer to publish one review per product.
-- Existing verified_order_id values are preserved; new reviews remain unverified
-- unless an independently verified order was already attached.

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
  v_review public.product_reviews;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  if v_user is null then raise exception 'Authentication is required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Rating must be between 1 and 5'; end if;
  if v_comment is not null and char_length(v_comment) > 1000 then raise exception 'Comment must be 1000 characters or fewer'; end if;

  insert into public.product_reviews(product_id, user_id, rating, comment, moderation_status)
  values (p_product_id, v_user, p_rating, v_comment, 'APPROVED')
  on conflict (product_id, user_id) do update set
    rating = excluded.rating,
    comment = excluded.comment,
    moderation_status = 'APPROVED',
    updated_at = now()
  returning * into v_review;

  return v_review;
end;
$$;

revoke all on function public.submit_product_review(uuid, integer, text) from public;
grant execute on function public.submit_product_review(uuid, integer, text) to authenticated;

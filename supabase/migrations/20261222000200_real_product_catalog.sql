-- Deactivate legacy AI placeholder products (preserving historical orders/checkouts)
-- and seed the 7 real WeDrip graphic tee products and their 13 colour variants.

update public.products
set is_active = false,
    is_featured = false,
    updated_at = now()
where slug in ('scene-01-heavy-tee', 'after-hours-box-hoodie', 'studio-02-heavy-tee', 'no-fixed-address-hoodie');

update public.product_variants pv
set active = false,
    updated_at = now()
from public.products p
where pv.product_id = p.id
  and p.slug in ('scene-01-heavy-tee', 'after-hours-box-hoodie', 'studio-02-heavy-tee', 'no-fixed-address-hoodie');

insert into public.products (
  slug, name, product_type, short_description, description, price_paise,
  primary_image_url, image_alt, visual_tone, material, gsm,
  is_featured, display_order, is_active
) values
  (
    'govt',
    'Govt / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Govt graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Govt graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/govt/black/front.png',
    'WeDrip Govt Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    1,
    true
  ),
  (
    'peace',
    'Peace / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Peace graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Peace graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/peace/black/front.png',
    'WeDrip Peace Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    2,
    true
  ),
  (
    'movie-poster',
    'Movie Poster / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Movie Poster graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Movie Poster graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/movie-poster/black/front.png',
    'WeDrip Movie Poster Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    3,
    true
  ),
  (
    'ring',
    'Ring / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Ring graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Ring graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/ring/black/front.png',
    'WeDrip Ring Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    4,
    true
  ),
  (
    'mehandi',
    'Mehandi / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Mehandi graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Mehandi graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/mehandi/white/front.png',
    'WeDrip Mehandi Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    5,
    true
  ),
  (
    'nimbu-atlas',
    'Nimbu Atlas / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Nimbu Atlas graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Nimbu Atlas graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/nimbu-atlas/white/front.png',
    'WeDrip Nimbu Atlas Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    6,
    true
  ),
  (
    'vitruvian-natiyam',
    'Vitruvian Natiyam / Heavy Tee',
    'Heavy Tee',
    'Oversized 240 GSM cotton tee with Vitruvian Natiyam graphic print.',
    'Heavyweight 240 GSM combed cotton tee featuring the Vitruvian Natiyam graphic print, dropped shoulders, and ribbed collar.',
    199000,
    '/product-media/vitruvian-natiyam/black/front.png',
    'WeDrip Vitruvian Natiyam Heavy Tee front view',
    'cream',
    '100% Combed Heavyweight Cotton',
    240,
    true,
    7,
    true
  )
on conflict (slug) do update set
  name = excluded.name,
  product_type = excluded.product_type,
  short_description = excluded.short_description,
  description = excluded.description,
  price_paise = excluded.price_paise,
  primary_image_url = excluded.primary_image_url,
  image_alt = excluded.image_alt,
  visual_tone = excluded.visual_tone,
  material = excluded.material,
  gsm = excluded.gsm,
  is_featured = excluded.is_featured,
  display_order = excluded.display_order,
  is_active = true,
  updated_at = now();

insert into public.product_variants (product_id, size, color, sku, price_paise, stock_quantity, active)
select
  p.id,
  s.size,
  v.color,
  upper(replace(p.slug, '-', '_')) || '_' || upper(replace(v.color, ' ', '_')) || '_' || s.size,
  p.price_paise,
  25,
  true
from (
  values
    ('govt', 'Black'),
    ('govt', 'Royale Blue'),
    ('govt', 'Sand Beige'),
    ('mehandi', 'White'),
    ('movie-poster', 'Black'),
    ('movie-poster', 'Bottle Green'),
    ('nimbu-atlas', 'White'),
    ('peace', 'Black'),
    ('peace', 'Espresso Brown'),
    ('peace', 'Maroon'),
    ('ring', 'Black'),
    ('ring', 'Royale Blue'),
    ('vitruvian-natiyam', 'Black')
) as v(slug, color)
join public.products p on p.slug = v.slug
cross join (values ('S'), ('M'), ('L'), ('XL')) as s(size)
where not exists (
  select 1 from public.product_variants pv
  where pv.product_id = p.id
    and pv.size = s.size
    and lower(coalesce(pv.color, '')) = lower(v.color)
);

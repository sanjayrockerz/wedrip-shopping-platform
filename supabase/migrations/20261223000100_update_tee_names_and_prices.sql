-- Update the 7 real tee names, categories, and prices:
-- Category 1 (INR 849): Vitruvian Natiyam, Movie Poster
-- Category 2 (INR 799): Nimbu Atlas, Peace Tee, Mehantee
-- Category 3 (INR 699): Govt, Ring

update public.products
set name = 'Vitruvian Natiyam',
    product_type = 'Category 1',
    price_paise = 84900,
    updated_at = now()
where slug = 'vitruvian-natiyam';

update public.products
set name = 'Movie Poster',
    product_type = 'Category 1',
    price_paise = 84900,
    updated_at = now()
where slug = 'movie-poster';

update public.products
set name = 'Nimbu Atlas',
    product_type = 'Category 2',
    price_paise = 79900,
    updated_at = now()
where slug = 'nimbu-atlas';

update public.products
set name = 'Peace Tee',
    product_type = 'Category 2',
    price_paise = 79900,
    updated_at = now()
where slug = 'peace';

update public.products
set name = 'Mehantee',
    product_type = 'Category 2',
    price_paise = 79900,
    updated_at = now()
where slug = 'mehandi';

update public.products
set name = 'Govt',
    product_type = 'Category 3',
    price_paise = 69900,
    updated_at = now()
where slug = 'govt';

update public.products
set name = 'Ring',
    product_type = 'Category 3',
    price_paise = 69900,
    updated_at = now()
where slug = 'ring';

update public.product_variants pv
set price_paise = p.price_paise,
    updated_at = now()
from public.products p
where pv.product_id = p.id
  and p.slug in ('vitruvian-natiyam', 'movie-poster', 'nimbu-atlas', 'peace', 'mehandi', 'govt', 'ring');

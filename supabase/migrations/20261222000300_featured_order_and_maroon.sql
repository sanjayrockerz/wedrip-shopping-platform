-- Order featured products so the first 4 cards are:
-- 1 White (nimbu-atlas), 2 Black (govt, movie-poster), 1 Maroon (peace).

update public.products set display_order = 1, updated_at = now() where slug = 'nimbu-atlas';
update public.products set display_order = 2, updated_at = now() where slug = 'govt';
update public.products set display_order = 3, updated_at = now() where slug = 'movie-poster';
update public.products
set display_order = 4,
    primary_image_url = '/product-media/peace/maroon/front.png',
    updated_at = now()
where slug = 'peace';
update public.products set display_order = 5, updated_at = now() where slug = 'ring';
update public.products set display_order = 6, updated_at = now() where slug = 'mehandi';
update public.products set display_order = 7, updated_at = now() where slug = 'vitruvian-natiyam';

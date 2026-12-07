-- Keep the existing product imagery while switching the public catalogue to
-- the visually equivalent compressed WebP assets.
update public.products
set primary_image_url = replace(primary_image_url, '/images/wedrip-tee.png', '/images/wedrip-tee.webp')
where primary_image_url = '/images/wedrip-tee.png';

update public.products
set primary_image_url = replace(primary_image_url, '/images/wedrip-hoodie.png', '/images/wedrip-hoodie.webp')
where primary_image_url = '/images/wedrip-hoodie.png';

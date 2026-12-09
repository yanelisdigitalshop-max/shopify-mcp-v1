-- Paso 3 del plan de TikTok: antes de descargar, ella dice si el producto del video se ve igual
-- que el real (color, forma, etiqueta, tamaño). Se guarda la respuesta para saber cuántos videos
-- salen mal y mejorar los prompts. Si dice que se ve distinto, no se descarga y se le devuelve
-- lo que pagó (una sola vez por video).
alter table videos add column if not exists producto_revision text;          -- 'igual' | 'distinto' | null (sin responder)
alter table videos add column if not exists producto_revisado_en timestamptz;

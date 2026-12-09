-- Paso 2 del plan de TikTok: antes de la primera descarga de cada video de IA, ella marca
-- las dos casillas (etiqueta «Contenido generado por IA» y aviso de contenido comercial).
-- Se guarda cuándo las marcó; sin esto, el servidor no entrega el archivo.
alter table videos add column if not exists etiquetas_aceptadas_en timestamptz;

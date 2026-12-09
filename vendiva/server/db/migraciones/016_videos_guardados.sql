-- Los videos se guardan en el almacén propio (bucket) en cuanto Runway los termina,
-- para que no se pierdan cuando Runway borra los suyos.
alter table videos add column if not exists archivo_clave text;      -- dónde quedó en el bucket
alter table videos add column if not exists archivo_bytes bigint;
alter table videos add column if not exists archivado_en timestamptz;
alter table videos add column if not exists archivo_intentos integer not null default 0;
alter table videos add column if not exists archivo_falla text;      -- si ya no se pudo (Runway lo borró antes)
create index if not exists videos_por_guardar on videos (actualizado_en) where estado = 'listo' and archivo_clave is null;

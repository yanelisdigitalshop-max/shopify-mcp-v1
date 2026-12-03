-- Videos de 20 segundos del plan Gratis: 2 clips de 10 s de Runway unidos en un solo video.
-- clips = [{ tareaId, prompt, estado: 'procesando' | 'listo', url, urlObtenidaEn }, ...]
-- Los videos de 1 clip siguen usando tarea_id y video_url como siempre (clips queda vacío).
alter table videos add column if not exists clips jsonb;

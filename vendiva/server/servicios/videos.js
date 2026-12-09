// Parte 4: videos con IA (Runway Gen-4 Turbo) desde la foto del producto.
//
// Por producto: 3 videos cortos y 3 videos desde la foto, verticales.
//   - De 10 segundos (1 clip de Runway) y 20 créditos de VIDEO cada uno.
//   - Plan Gratis, videos cortos: 20 segundos, hechos con 2 clips de 10 s (cada uno con su
//     prompt, guion y gancho) que se unen en un solo video. 40 créditos de video; el video
//     gratis del mes es uno de estos. Ver videoDelPlan en shared/datos.js.
//   - Antes de crear, ella confirma el costo en el aviso (costoAceptado; 0 si es el gratis).
//   - Runway tarda de 1 a 5 minutos: se pide, se guarda la tarea y un revisor en segundo
//     plano lo recoge cuando está listo. Ella puede salir y volver.
//   - Si algo falla (la IA, Runway, o tarda demasiado) se devuelven los créditos o el
//     video gratis.
//   - En cuanto el video está listo se GUARDA en el almacén propio (bucket de Railway, ver
//     server/fuentes/almacen.js) y desde entonces se ve y se descarga desde ahí: Runway borra
//     los suyos al poco tiempo. Mientras no esté guardado (o sin almacén conectado), se usa el
//     enlace de Runway como antes (vence en 24 a 48 horas; se pide uno nuevo si hace falta).

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DURACION_VIDEO_SEGUNDOS, LIMITES_GRATIS, MAX_DEVOLUCIONES_DISTINTO_MES, planFrenaEnCero, videoDelPlan } from '../../shared/datos.js';
import { unirClips } from './mezcla.js';
import { ErrorApp, noEncontrado, sinSesion } from '../errores.js';
import { ErrorRunway } from '../fuentes/runway.js';
import { ErrorIA } from '../ia/claude.js';
import { generarPlanVideo } from '../ia/guionista.js';
import { traducirErrorIA, unaALaVez } from './creaciones.js';
import { cobrar, devolverPorReferencia, periodoDe, renovarSiToca } from './creditos.js';
import { GUARDAR_INTENTOS, anotarHistorial, videoPublico } from './estado.js';

const ESPERA_MAXIMA_MIN = 30; // si Runway no termina en 30 minutos, se da por fallido y se devuelve
const PREPARANDO_MAXIMO_MIN = 10;
const RENOVAR_ENLACE_HORAS = 20; // los enlaces de Runway vencen entre 24 y 48 horas

/** ¿Este video corto entra en el video gratis del mes? Solo plan Gratis, solo videos cortos. */
function esGratis(usuaria, tipo) {
  return planFrenaEnCero(usuaria.plan) && tipo === 'corto' && LIMITES_GRATIS.videoGratisMes > 0 && !usuaria.video_gratis_usado;
}

/** Deshace el cobro (o el video gratis) y deja el video como fallido. Seguro de repetir. */
async function anular(db, video, falla) {
  await db.tx(async (t) => {
    const fila = (await t.query('select * from videos where id = $1 for update', [video.id])).rows[0];
    if (!fila || fila.estado === 'fallido' || fila.estado === 'listo') return;
    await t.query('select 1 from usuarias where id = $1 for update', [fila.usuaria_id]);
    await devolverPorReferencia(t, fila.usuaria_id, fila.id);
    if (fila.gratis) await t.query('update usuarias set video_gratis_usado = false where id = $1', [fila.usuaria_id]);
    await t.query("update videos set estado = 'fallido', falla = $2, creditos_cobrados = 0, actualizado_en = now() where id = $1", [fila.id, falla]);
  });
}

const sinCargo = (gratis) => (gratis ? 'Tu video gratis del mes sigue disponible.' : 'No se gastó ningún crédito.');

// ── Crear ──────────────────────────────────────────────────────────────────────

export async function crearVideo({ db, ia, runway, reloj, usuariaId, productoId, tipo, indice, costoAceptado }) {
  if (!runway.lista()) {
    throw new ErrorApp(503, 'VIDEO_NO_DISPONIBLE', 'Los videos todavía no están conectados. Ya quedó anotado para revisarlo.');
  }
  if (!ia.lista()) throw traducirErrorIA(new ErrorIA('SIN_LLAVE', 'Falta la llave'), false);

  return unaALaVez(usuariaId, async () => {
    const id = crypto.randomUUID();

    // 1. Revisar, confirmar el costo y apartarlo (o usar el video gratis).
    const pedido = await db.tx(async (t) => {
      const fila = (await t.query('select * from usuarias where id = $1 for update', [usuariaId])).rows[0];
      if (!fila) throw sinSesion();
      const usuaria = await renovarSiToca(t, fila, reloj());

      const producto = (await t.query('select * from productos where id = $1 and usuaria_id = $2 and not oculto', [productoId, usuariaId])).rows[0];
      if (!producto) throw noEncontrado('Ese producto');
      if (!producto.imagen_url) {
        throw new ErrorApp(422, 'SIN_FOTO', 'Este producto no tiene foto. Los videos salen de la foto que trae TikTok Shop: guárdalo desde el buscador.');
      }
      const enCurso = await t.query(
        "select 1 from videos where producto_id = $1 and tipo = $2 and indice = $3 and estado in ('preparando', 'procesando')",
        [productoId, tipo, indice],
      );
      if (enCurso.rows.length) throw new ErrorApp(409, 'VIDEO_EN_PROCESO', 'Este video ya se está creando. Te avisamos cuando esté listo.');

      const gratis = esGratis(usuaria, tipo);
      const forma = videoDelPlan(usuaria.plan, tipo); // { segundos, clips, costo }
      const costo = gratis ? 0 : forma.costo;
      if (costoAceptado !== costo) {
        throw new ErrorApp(409, 'FALTA_CONFIRMAR', gratis ? 'Antes de crear hay que confirmar el video gratis.' : `Antes de crear hay que confirmar el costo: ${costo} créditos de video.`, {
          datos: { costo, gratis },
        });
      }

      let cobrado = 0;
      if (gratis) {
        await t.query('update usuarias set video_gratis_usado = true where id = $1', [usuariaId]);
      } else {
        cobrado = (await cobrar(t, usuaria, { costo, motivo: `video_${tipo}`, referencia: id, tipo: 'video' })).total;
      }
      await t.query(
        `insert into videos (id, usuaria_id, producto_id, tipo, indice, estado, duracion, gratis, creditos_cobrados, imagen_url)
         values ($1, $2, $3, $4, $5, 'preparando', $6, $7, $8, $9)`,
        [id, usuariaId, productoId, tipo, indice, forma.segundos, gratis, cobrado, producto.imagen_url],
      );
      const perfil = (await t.query('select * from perfiles where usuaria_id = $1', [usuariaId])).rows[0];
      return { producto, perfil, gratis, forma };
    });

    // 2. Se baja la foto del producto (Runway no acepta el enlace de FastMoss tal cual);
    // 3. Claude escribe el prompt y el guion (uno por clip); 4. se le pide a Runway (una vez por clip).
    const tareasCreadas = [];
    try {
      const foto = await runway.fotoParaVideo(pedido.producto.imagen_url);
      const base = { perfil: pedido.perfil, producto: pedido.producto, tipo, indice, segundos: DURACION_VIDEO_SEGUNDOS, ahora: reloj() };
      if (pedido.forma.clips === 1) {
        const plan = await generarPlanVideo(ia, base);
        await db.query('update videos set prompt = $2, guion = $3::jsonb, actualizado_en = now() where id = $1', [
          id,
          plan.contenido.prompt,
          JSON.stringify({ titulo: plan.contenido.titulo, conCamara: plan.contenido.conCamara, sinCamara: plan.contenido.sinCamara, textoEnPantalla: plan.contenido.textoEnPantalla }),
        ]);
        const { tareaId } = await runway.crearVideo({ imagen: foto, prompt: plan.contenido.prompt, segundos: DURACION_VIDEO_SEGUNDOS });
        tareasCreadas.push(tareaId);
        await db.query("update videos set estado = 'procesando', tarea_id = $2, actualizado_en = now() where id = $1", [id, tareaId]);
      } else {
        // Video de 20 s: 2 clips, cada uno con su propio prompt, guion y gancho.
        const planes = [];
        for (let n = 1; n <= pedido.forma.clips; n++) {
          const plan = await generarPlanVideo(ia, { ...base, parte: { numero: n, anterior: planes.at(-1) ?? null } });
          planes.push(plan.contenido);
        }
        const guion = unirGuiones(planes, DURACION_VIDEO_SEGUNDOS);
        await db.query('update videos set prompt = $2, guion = $3::jsonb, actualizado_en = now() where id = $1', [id, guion.promptTodo, JSON.stringify(guion.guion)]);
        const clips = [];
        for (const plan of planes) {
          const { tareaId } = await pedirClip(runway, { imagen: foto, prompt: plan.prompt, segundos: DURACION_VIDEO_SEGUNDOS }, tareasCreadas.length > 0);
          tareasCreadas.push(tareaId);
          clips.push({ tareaId, prompt: plan.prompt, estado: 'procesando', url: null, urlObtenidaEn: null });
        }
        await db.query("update videos set estado = 'procesando', tarea_id = $2, clips = $3::jsonb, actualizado_en = now() where id = $1", [id, clips[0].tareaId, JSON.stringify(clips)]);
      }
    } catch (err) {
      console.error(`[video] crear falló: ${err.codigo ?? err.name}${err.detalle ? ` — ${err.detalle}` : ''}`);
      // Si un clip ya se había pedido y el otro falló, se cancela el que quedó (no se cobra a ella).
      for (const t of tareasCreadas) runway.cancelarVideo(t).catch(() => {});
      await anular(db, { id }, err.message ?? 'falló');
      if (err instanceof ErrorRunway) {
        const deLaFoto = err.codigo === 'RUNWAY_PETICION' || (err.codigo === 'RUNWAY_FOTO' && !err.reintentable);
        throw new ErrorApp(deLaFoto ? 422 : 503, err.codigo, `${err.message} ${sinCargo(pedido.gratis)}`);
      }
      const e = traducirErrorIA(err, false);
      throw new ErrorApp(e.estado, e.codigo, `${e.message} ${sinCargo(pedido.gratis)}`);
    }

    await db.tx((t) => anotarHistorial(t, usuariaId, 'video', { tipo, indice, productoId, nombre: pedido.producto.nombre, gratis: pedido.gratis }));
    const fila = (await db.query('select * from videos where id = $1', [id])).rows[0];
    return videoPublico(fila);
  });
}

/**
 * Pide un clip a Runway. Si es el 2.º clip y Runway responde "ocupado" (429: la cuenta tiene un
 * límite de clips a la vez y el 1.º acaba de empezar), espera un momento y lo pide UNA vez más.
 * Un 429 quiere decir que no se creó nada, así que reintentar no cobra doble.
 */
async function pedirClip(runway, pedido, esSegundo) {
  try {
    return await runway.crearVideo(pedido);
  } catch (err) {
    if (!esSegundo || !(err instanceof ErrorRunway) || err.codigo !== 'RUNWAY_OCUPADO') throw err;
    await new Promise((ok) => setTimeout(ok, runway.esperaReintentoMs ?? 8000));
    return runway.crearVideo(pedido);
  }
}

/**
 * El guion de un video de 2 clips, en uno solo: los tiempos del clip 2 se corren 10 s
 * ("0-4 s" pasa a "10-14 s"). Guarda también cada parte con su gancho y su prompt.
 */
export function unirGuiones(planes, segundosClip) {
  const correr = (tiempo, n) => {
    if (n === 0) return tiempo;
    const m = /^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*s\s*$/.exec(tiempo);
    if (!m) return `${segundosClip * n} s + ${tiempo}`;
    const num = (x) => Number(x.replace(',', '.')) + segundosClip * n;
    return `${num(m[1])}-${num(m[2])} s`;
  };
  return {
    promptTodo: planes.map((p, n) => `Clip ${n + 1} (${segundosClip * n}-${segundosClip * (n + 1)} s): ${p.prompt}`).join('\n\n'),
    guion: {
      titulo: planes[0].titulo,
      conCamara: planes.flatMap((p, n) => p.conCamara.map((x) => ({ ...x, tiempo: correr(x.tiempo, n) }))),
      sinCamara: planes.flatMap((p, n) => p.sinCamara.map((x) => ({ ...x, tiempo: correr(x.tiempo, n) }))),
      textoEnPantalla: planes[0].textoEnPantalla || planes.find((p) => p.textoEnPantalla)?.textoEnPantalla || '',
      partes: planes.map((p, n) => ({ numero: n + 1, titulo: p.titulo, gancho: p.gancho ?? '', textoEnPantalla: p.textoEnPantalla ?? '' })),
    },
  };
}

// ── Revisor en segundo plano ───────────────────────────────────────────────────

/** Revisa los videos que Runway está haciendo. Se llama cada pocos segundos desde el servidor. */
export async function revisarVideos({ db, runway, reloj = () => new Date() }) {
  const ahora = reloj().getTime();
  // Por turnos: primero los que llevan más tiempo sin revisarse, para que ninguno se quede esperando.
  const { rows } = await db.query(
    "select * from videos where estado in ('preparando', 'procesando') order by coalesce(revisado_en, creado_en) limit 25",
  );
  for (const v of rows) {
    await db.query('update videos set revisado_en = $2 where id = $1', [v.id, new Date(ahora)]);
    const minutos = (ahora - new Date(v.creado_en).getTime()) / 60000;
    if (v.estado === 'preparando') {
      // Quedó a medias (por ejemplo, el servidor se reinició mientras se creaba).
      if (minutos > PREPARANDO_MAXIMO_MIN) await anular(db, v, 'No se pudo terminar de pedir el video.');
      continue;
    }
    if (Array.isArray(v.clips) && v.clips.length) {
      await revisarClips({ db, runway, v, ahora, minutos });
      continue;
    }
    let r;
    try {
      r = await runway.consultarVideo(v.tarea_id);
    } catch (err) {
      console.error(`[video] consultar ${v.id} falló: ${err.codigo ?? err.name}${err.detalle ? ` — ${err.detalle}` : ''}`);
      if (minutos > ESPERA_MAXIMA_MIN) await anular(db, v, 'El video tardó demasiado.');
      continue;
    }
    if (r.estado === 'listo') {
      await db.query("update videos set estado = 'listo', video_url = $2, url_obtenida_en = $3, actualizado_en = now() where id = $1 and estado = 'procesando'", [
        v.id,
        r.url,
        new Date(ahora),
      ]);
    } else if (r.estado === 'fallido') {
      console.error(`[video] Runway falló ${v.id}: ${r.codigo ?? ''} ${r.falla ?? ''}`);
      await anular(db, v, 'Runway no pudo crear este video con la foto del producto.');
    } else if (minutos > ESPERA_MAXIMA_MIN) {
      runway.cancelarVideo(v.tarea_id).catch(() => {});
      await anular(db, v, 'El video tardó demasiado.');
    }
  }
}

/** Un video de varios clips queda listo cuando TODOS sus clips están listos; si uno falla, se anula. */
async function revisarClips({ db, runway, v, ahora, minutos }) {
  const clips = v.clips.map((c) => ({ ...c }));
  let fallo = null;
  for (const c of clips) {
    if (c.estado === 'listo') continue;
    let r;
    try {
      r = await runway.consultarVideo(c.tareaId);
    } catch (err) {
      console.error(`[video] consultar ${v.id} (clip ${c.tareaId}) falló: ${err.codigo ?? err.name}${err.detalle ? ` — ${err.detalle}` : ''}`);
      continue;
    }
    if (r.estado === 'listo') Object.assign(c, { estado: 'listo', url: r.url, urlObtenidaEn: new Date(ahora).toISOString() });
    else if (r.estado === 'fallido') {
      console.error(`[video] Runway falló ${v.id} (clip ${c.tareaId}): ${r.codigo ?? ''} ${r.falla ?? ''}`);
      fallo = 'Runway no pudo crear este video con la foto del producto.';
      break;
    }
  }
  const pendientes = clips.filter((c) => c.estado !== 'listo');
  if (fallo || (pendientes.length && minutos > ESPERA_MAXIMA_MIN)) {
    for (const c of pendientes) runway.cancelarVideo(c.tareaId).catch(() => {});
    await anular(db, v, fallo ?? 'El video tardó demasiado.');
    return;
  }
  if (!pendientes.length) {
    await db.query(
      "update videos set estado = 'listo', clips = $2::jsonb, url_obtenida_en = $3, actualizado_en = now() where id = $1 and estado = 'procesando'",
      [v.id, JSON.stringify(clips), new Date(ahora)],
    );
  } else {
    await db.query("update videos set clips = $2::jsonb where id = $1 and estado = 'procesando'", [v.id, JSON.stringify(clips)]);
  }
}

export function iniciarRevisorVideos(contexto, cadaMs = 10000) {
  let ocupado = false;
  const reloj = setInterval(async () => {
    if (ocupado || !contexto.runway.lista()) return;
    ocupado = true;
    try {
      await revisarVideos(contexto);
      // Guarda en el almacén los videos listos (también los que ya existían antes de esto).
      await guardarVideos(contexto);
    } catch (err) {
      console.error('[video] revisor:', err.message);
    } finally {
      ocupado = false;
    }
  }, cadaMs);
  reloj.unref();
  return () => clearInterval(reloj);
}

// ── Ver ────────────────────────────────────────────────────────────────────────

const videoVencido = () =>
  new ErrorApp(410, 'VIDEO_VENCIDO', 'Este video ya no está disponible en el servicio de video. Puedes crearlo de nuevo.');

/**
 * El enlace para ver o descargar el video. Si el de Runway ya está viejo (o `forzar`),
 * pide uno nuevo con el id de la tarea.
 */
export async function enlaceVideo({ db, runway, reloj, usuariaId, videoId, forzar = false }) {
  const v = (await db.query("select * from videos where id = $1 and usuaria_id = $2 and estado = 'listo'", [videoId, usuariaId])).rows[0];
  if (!v) throw noEncontrado('Ese video');
  const horas = (reloj().getTime() - new Date(v.url_obtenida_en).getTime()) / 3600000;
  if (!forzar && horas < RENOVAR_ENLACE_HORAS) return v.video_url;

  try {
    const r = await runway.consultarVideo(v.tarea_id);
    if (r.estado !== 'listo') throw new Error('sin video');
    await db.query('update videos set video_url = $2, url_obtenida_en = $3, actualizado_en = now() where id = $1', [v.id, r.url, reloj()]);
    return r.url;
  } catch {
    throw videoVencido();
  }
}

// ── Guardar los videos en el almacén propio ──────────────────────────────────────

export const claveDeVideo = (v) => `videos/${v.usuaria_id}/${v.id}.mp4`;

/**
 * Guarda en el almacén los videos listos que todavía no están guardados (unos pocos por vuelta).
 * Los de 2 clips se guardan ya unidos. Si Runway ya borró el video, se anota y no se insiste.
 */
export async function guardarVideos({ db, runway, almacen, reloj = () => new Date(), limite = 3 }) {
  if (!almacen?.lista()) return 0;
  const { rows } = await db.query(
    `select * from videos where estado = 'listo' and archivo_clave is null and archivo_falla is null and archivo_intentos < $1
        and producto_revision is distinct from 'distinto'
      order by actualizado_en limit $2`,
    [GUARDAR_INTENTOS, limite],
  );
  let guardados = 0;
  for (const v of rows) {
    try {
      const d = await abrirDescargaDeRunway({ db, runway, reloj, usuariaId: v.usuaria_id, videoId: v.id });
      const bytes = d.unido ? await fs.readFile(d.unido.ruta) : Buffer.from(await d.archivo.arrayBuffer());
      if (!bytes.length) throw new Error('el video llegó vacío');
      const clave = claveDeVideo(v);
      await almacen.subir(clave, bytes, 'video/mp4');
      await db.query('update videos set archivo_clave = $2, archivo_bytes = $3, archivado_en = $4 where id = $1', [v.id, clave, bytes.length, reloj()]);
      guardados++;
    } catch (err) {
      if (err?.codigo === 'VIDEO_VENCIDO') {
        console.error(`[video] no se pudo guardar ${v.id}: Runway ya lo había borrado`);
        await db.query("update videos set archivo_falla = 'Runway ya lo había borrado' where id = $1", [v.id]);
      } else {
        console.error(`[video] guardar ${v.id} falló: ${err.codigo ?? err.name}${err.detalle ? ` — ${err.detalle}` : ` — ${err.message}`}`);
        await db.query('update videos set archivo_intentos = archivo_intentos + 1 where id = $1', [v.id]);
      }
    }
  }
  return guardados;
}

/**
 * El video guardado en el almacén, completo o un pedazo (rango del navegador), o null si no está
 * guardado todavía (o el almacén falla: entonces se sigue con Runway).
 */
export async function abrirGuardado({ db, almacen, usuariaId, videoId, rango = null }) {
  if (!almacen?.lista()) return null;
  const v = (await db.query("select * from videos where id = $1 and usuaria_id = $2 and estado = 'listo'", [videoId, usuariaId])).rows[0];
  if (!v) throw noEncontrado('Ese video');
  if (v.producto_revision === 'distinto') throw productoDistinto();
  if (!v.archivo_clave) return null;
  try {
    return await almacen.abrir(v.archivo_clave, rango);
  } catch (err) {
    if (err?.codigo === 'RANGO') throw new ErrorApp(416, 'RANGO_INVALIDO', 'Ese pedazo del video no existe.');
    console.error(`[video] abrir guardado ${v.id} falló: ${err.codigo ?? err.name}${err.detalle ? ` — ${err.detalle}` : ''}`);
    return null;
  }
}

// ── Videos de 2 clips: se unen al verlos o descargarlos ─────────────────────────
//
// Runway da un enlace por clip. Para que ella vea y descargue UN solo video, el servidor baja
// los clips y los une con ffmpeg. El video unido queda en una carpeta temporal 15 minutos (para
// que el teléfono no tenga que esperar a que se una cada vez que lo reproduce) y luego se borra.

const CARPETA_UNIDOS = path.join(os.tmpdir(), 'vendiva-videos-unidos');
const UNIDO_VIVE_MIN = 15;
const uniendo = new Map(); // clave -> promesa (dos pedidos a la vez unen una sola vez)

async function borrarUnidosViejos(ahora) {
  let nombres = [];
  try {
    nombres = await fs.readdir(CARPETA_UNIDOS);
  } catch {
    return;
  }
  for (const n of nombres) {
    const ruta = path.join(CARPETA_UNIDOS, n);
    try {
      const { mtimeMs } = await fs.stat(ruta);
      // En Windows no se puede borrar un archivo que se está reproduciendo: si falla, se intenta la próxima vez.
      if (ahora - mtimeMs > UNIDO_VIVE_MIN * 60000) await fs.rm(ruta, { force: true });
    } catch {
      // ya no está
    }
  }
}

/** El video unido más reciente de esta clave que todavía no venció, o null. */
async function unidoVigente(clave) {
  let nombres = [];
  try {
    nombres = (await fs.readdir(CARPETA_UNIDOS)).filter((n) => n.startsWith(`${clave}-`) && n.endsWith('.mp4'));
  } catch {
    return null;
  }
  let mejor = null;
  for (const n of nombres) {
    const ruta = path.join(CARPETA_UNIDOS, n);
    try {
      const { size, mtimeMs } = await fs.stat(ruta);
      if (Date.now() - mtimeMs < UNIDO_VIVE_MIN * 60000 && (!mejor || mtimeMs > mejor.mtimeMs)) mejor = { ruta, tamano: size, mtimeMs };
    } catch {
      // se borró justo ahora
    }
  }
  return mejor ? { ruta: mejor.ruta, tamano: mejor.tamano } : null;
}

/** Baja un clip; con `forzar` (o si el enlace es viejo) pide antes un enlace nuevo a Runway. */
async function bajarClip({ runway, reloj, c, forzar }) {
  try {
    const horas = c.urlObtenidaEn ? (reloj().getTime() - new Date(c.urlObtenidaEn).getTime()) / 3600000 : Infinity;
    if (forzar || horas >= RENOVAR_ENLACE_HORAS || !c.url) {
      const r = await runway.consultarVideo(c.tareaId);
      if (r.estado !== 'listo') return null;
      Object.assign(c, { url: r.url, urlObtenidaEn: reloj().toISOString(), cambio: true });
    }
    const r = await runway.bajarArchivo(c.url);
    const largo = Number(r.headers.get('content-length'));
    if (r.ok && r.body && !(largo > MAXIMO_BYTES)) return r;
    r.body?.cancel?.().catch?.(() => {});
  } catch {
    // sin conexión o enlace vencido
  }
  return null;
}

/**
 * El archivo del video ya unido (solo videos de varios clips). null si el video es de 1 clip.
 * Devuelve { ruta, tamano }.
 */
export async function archivoUnido({ db, runway, reloj, usuariaId, videoId }) {
  const v = (await db.query("select * from videos where id = $1 and usuaria_id = $2 and estado = 'listo'", [videoId, usuariaId])).rows[0];
  if (!v) throw noEncontrado('Ese video');
  if (!Array.isArray(v.clips) || !v.clips.length) return null;

  const clave = `${v.id}-${crypto.createHash('sha1').update(v.clips.map((c) => c.tareaId).join(',')).digest('hex').slice(0, 12)}`;
  await fs.mkdir(CARPETA_UNIDOS, { recursive: true });
  await borrarUnidosViejos(Date.now());
  // Cada armado va a un archivo con nombre nuevo (clave-hora.mp4): nunca se escribe encima de uno que
  // se puede estar reproduciendo (en Windows eso falla). Se usa el más reciente que siga vigente.
  const vigente = await unidoVigente(clave);
  if (vigente) return vigente;
  if (uniendo.has(clave)) return uniendo.get(clave);
  const ruta = path.join(CARPETA_UNIDOS, `${clave}-${Date.now()}.mp4`);

  const trabajo = (async () => {
    const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'vendiva-clips-'));
    try {
      const clips = v.clips.map((c) => ({ ...c }));
      const rutas = [];
      for (const [i, c] of clips.entries()) {
        const archivo = (await bajarClip({ runway, reloj, c, forzar: false })) ?? (await bajarClip({ runway, reloj, c, forzar: true }));
        if (!archivo) throw videoVencido();
        const r = path.join(carpeta, `clip-${i + 1}.mp4`);
        await pipeline(Readable.fromWeb(archivo.body), createWriteStream(r));
        rutas.push(r);
      }
      if (clips.some((c) => c.cambio)) {
        await db.query('update videos set clips = $2::jsonb, actualizado_en = now() where id = $1', [v.id, JSON.stringify(clips.map(({ cambio, ...c }) => c))]);
      }
      const salida = path.join(carpeta, 'unido.mp4');
      await unirClips(rutas, salida);
      await fs.copyFile(salida, ruta);
      return { ruta, tamano: (await fs.stat(ruta)).size };
    } finally {
      await fs.rm(carpeta, { recursive: true, force: true }).catch(() => {});
      uniendo.delete(clave);
    }
  })();
  uniendo.set(clave, trabajo);
  return trabajo;
}

// ── Descargar ──────────────────────────────────────────────────────────────────

const MAXIMO_BYTES = 200 * 1024 * 1024;
const sinAcentos = (t) =>
  String(t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/**
 * Abre el archivo del video en Runway para pasarlo directo al teléfono de ella.
 * El archivo NO se guarda en el servidor de Vendiva: solo pasa.
 * Si el enlace guardado ya no sirve, pide uno nuevo una vez; si Runway ya borró la tarea, VIDEO_VENCIDO.
 */
export async function abrirDescarga({ db, runway, reloj, usuariaId, videoId, almacen = null }) {
  const guardado = await abrirGuardado({ db, almacen, usuariaId, videoId });
  const base = await abrirDescargaDeRunway({ db, runway, reloj, usuariaId, videoId, soloNombre: Boolean(guardado) });
  return guardado ? { ...base, archivo: null, unido: null, guardado } : { ...base, guardado: null };
}

async function abrirDescargaDeRunway({ db, runway, reloj, usuariaId, videoId, soloNombre = false }) {
  const fila = (
    await db.query(
      "select v.tipo, v.indice, v.clips, p.nombre from videos v join productos p on p.id = v.producto_id where v.id = $1 and v.usuaria_id = $2 and v.estado = 'listo'",
      [videoId, usuariaId],
    )
  ).rows[0];
  if (!fila) throw noEncontrado('Ese video');
  const tipoArchivo = fila.tipo === 'corto' ? 'video-corto' : 'video-desde-foto';
  const nombreArchivo = `vendiva-${sinAcentos(fila.nombre) || 'producto'}-${tipoArchivo}-${fila.indice}.mp4`;
  if (soloNombre) return { archivo: null, unido: null, nombreArchivo };

  // Video de 2 clips: se entrega ya unido, como un solo archivo.
  if (Array.isArray(fila.clips) && fila.clips.length) {
    return { archivo: null, unido: await archivoUnido({ db, runway, reloj, usuariaId, videoId }), nombreArchivo };
  }

  const intentar = async (url) => {
    try {
      const r = await runway.bajarArchivo(url);
      const largo = Number(r.headers.get('content-length'));
      if (r.ok && r.body && !(largo > MAXIMO_BYTES)) return r;
      r.body?.cancel?.().catch?.(() => {});
    } catch {
      // sin conexión con Runway: se prueba con un enlace nuevo
    }
    return null;
  };

  let archivo = await intentar(await enlaceVideo({ db, runway, reloj, usuariaId, videoId }));
  if (!archivo) archivo = await intentar(await enlaceVideo({ db, runway, reloj, usuariaId, videoId, forzar: true }));
  if (!archivo) throw videoVencido();

  return { archivo, unido: null, nombreArchivo };
}

// ── Etiqueta de IA antes de descargar (plan de TikTok, paso 2) ─────────────────
// Según las reglas de TikTok, un video hecho con IA se sube con «Contenido generado por IA»
// encendido, y uno de afiliada con el aviso de contenido comercial. Revisado el 9 dic 2026 con
// fuentes de terceros: HAY QUE CONFIRMARLO en el Seller Center de TikTok.

/** Ella marcó las dos casillas para este video. Se guarda la primera vez; repetirlo no cambia nada. */
export async function aceptarEtiquetasIA(db, { usuariaId, videoId, ahora }) {
  const r = await db.query(
    "update videos set etiquetas_aceptadas_en = coalesce(etiquetas_aceptadas_en, $3), actualizado_en = now() where id = $1 and usuaria_id = $2 and estado = 'listo' returning id",
    [videoId, usuariaId, ahora],
  );
  if (!r.rows.length) throw noEncontrado('Ese video');
}

// ── ¿El producto se ve igual que el real? (plan de TikTok, paso 3) ─────────────
// Según las reglas de TikTok, la IA no puede cambiar el color, la forma, el tamaño ni la etiqueta
// del producto (confirmarlo en el Seller Center de TikTok). Antes de descargar, ella mira el video
// y responde. Si se ve distinto fue un error de la IA: no se descarga y se le devuelve lo que pagó.

/** Un video que ella dijo que se ve distinto ya no se ve, ni se descarga, ni se guarda. */
function productoDistinto() {
  return new ErrorApp(409, 'PRODUCTO_DISTINTO', 'Dijiste que el producto se ve distinto en este video, así que ya no se puede ver ni descargar. Puedes rehacerlo.');
}

/**
 * Cuántas devoluciones por "producto distinto" lleva este mes (videos pagados con créditos
 * más videos gratis devueltos). Hay un tope (MAX_DEVOLUCIONES_DISTINTO_MES) para que no se abuse.
 */
async function devolucionesDistintoDelMes(t, usuariaId, ahora) {
  const periodo = periodoDe(ahora);
  const desde = new Date(ahora.getTime() - 40 * 86400000); // basta para cubrir el mes; se filtra abajo
  const conCreditos = (
    await t.query(
      "select referencia, min(creado_en) as creado_en from movimientos_creditos where usuaria_id = $1 and motivo = 'devolucion_producto_distinto' and creado_en >= $2 group by referencia",
      [usuariaId, desde],
    )
  ).rows;
  const gratis = (
    await t.query("select creado_en from historial where usuaria_id = $1 and tipo = 'video_producto_distinto' and detalle->>'gratis' = 'true' and creado_en >= $2", [
      usuariaId,
      desde,
    ])
  ).rows;
  return [...conCreditos, ...gratis].filter((r) => periodoDe(new Date(r.creado_en)) === periodo).length;
}

/**
 * Guarda su respuesta (una vez por video). Con "distinto", devuelve los créditos de video (o el
 * video gratis del mes) una sola vez, anotado en movimientos como 'devolucion_producto_distinto',
 * hasta MAX_DEVOLUCIONES_DISTINTO_MES al mes. Después de ese tope se guarda la respuesta y el video
 * no se descarga, pero no se devuelve nada (limiteAlcanzado). Con "distinto" se borra también la
 * copia guardada en el almacén (si se puede; si no, igual ya no se entrega).
 * @returns {{ revision: 'igual'|'distinto', creditosDevueltos: number, gratisDevuelto: boolean, limiteAlcanzado: boolean }}
 */
export async function revisarProducto(db, { usuariaId, videoId, igual, ahora, almacen = null }) {
  const revision = igual ? 'igual' : 'distinto';
  const nada = { revision, creditosDevueltos: 0, gratisDevuelto: false, limiteAlcanzado: false };
  const resultado = await db.tx(async (t) => {
    const v = (await t.query("select * from videos where id = $1 and usuaria_id = $2 and estado = 'listo' for update", [videoId, usuariaId])).rows[0];
    if (!v) throw noEncontrado('Ese video');
    if (v.producto_revision) {
      // Repetir la misma respuesta (por ejemplo, un toque doble) no cambia nada.
      if (v.producto_revision === revision) return { ...nada, archivoClave: null };
      throw new ErrorApp(409, 'YA_REVISADO', 'Ya respondiste cómo se ve el producto en este video.');
    }
    await t.query('update videos set producto_revision = $2, producto_revisado_en = $3, actualizado_en = now() where id = $1', [v.id, revision, ahora]);
    if (igual) return { ...nada, archivoClave: null };

    // Distinto: error de la IA. Se devuelve solo si todavía no lo había descargado y no pasó el tope del mes.
    const usuaria = (await t.query('select * from usuarias where id = $1 for update', [usuariaId])).rows[0];
    let creditosDevueltos = 0;
    let gratisDevuelto = false;
    let limiteAlcanzado = false;
    if (!v.descargado_en) {
      const gratisDeEsteMes = v.gratis && usuaria.video_gratis_usado && periodoDe(v.creado_en) === usuaria.periodo_creditos;
      const habiaQueDevolver = gratisDeEsteMes || v.creditos_cobrados > 0;
      if (habiaQueDevolver && (await devolucionesDistintoDelMes(t, usuariaId, ahora)) >= MAX_DEVOLUCIONES_DISTINTO_MES) {
        limiteAlcanzado = true;
      } else {
        creditosDevueltos = await devolverPorReferencia(t, usuariaId, v.id, { motivo: 'devolucion_producto_distinto' });
        // El video gratis vuelve solo si es el de este mes (si no, sería un video gratis de más).
        if (gratisDeEsteMes) {
          await t.query('update usuarias set video_gratis_usado = false, actualizada_en = now() where id = $1', [usuariaId]);
          gratisDevuelto = true;
        }
        if (creditosDevueltos) await t.query('update videos set creditos_cobrados = 0 where id = $1', [v.id]);
      }
    }
    await anotarHistorial(t, usuariaId, 'video_producto_distinto', { videoId: v.id, creditos: creditosDevueltos, gratis: gratisDevuelto, limiteAlcanzado });
    return { revision, creditosDevueltos, gratisDevuelto, limiteAlcanzado, archivoClave: v.archivo_clave };
  });

  const { archivoClave, ...respuesta } = resultado;
  if (archivoClave && almacen?.lista()) {
    try {
      await almacen.borrar(archivoClave);
      await db.query('update videos set archivo_clave = null, archivo_bytes = null where id = $1 and archivo_clave = $2', [videoId, archivoClave]);
    } catch (err) {
      // No se pudo borrar: queda en el almacén, pero ya no se entrega (abrirGuardado lo frena).
      console.error(`[video] no se pudo borrar la copia de ${videoId}: ${err.codigo ?? err.name}`);
    }
  }
  return respuesta;
}

/** Antes de mostrarlo (GET /ver): si dijo que se ve distinto, ya no se entrega. */
export async function exigirVisible(db, { usuariaId, videoId }) {
  const fila = (await db.query("select producto_revision from videos where id = $1 and usuaria_id = $2 and estado = 'listo'", [videoId, usuariaId])).rows[0];
  if (!fila) throw noEncontrado('Ese video');
  if (fila.producto_revision === 'distinto') throw productoDistinto();
}

/** Antes de entregar el archivo: el producto se ve igual (paso 3) y las dos casillas marcadas (paso 2). */
export async function exigirAntesDeDescargar(db, { usuariaId, videoId }) {
  const fila = (
    await db.query("select producto_revision, etiquetas_aceptadas_en from videos where id = $1 and usuaria_id = $2 and estado = 'listo'", [videoId, usuariaId])
  ).rows[0];
  if (!fila) throw noEncontrado('Ese video');
  if (fila.producto_revision === 'distinto') throw productoDistinto();
  if (fila.producto_revision !== 'igual') {
    throw new ErrorApp(409, 'FALTA_REVISAR_PRODUCTO', 'Antes de descargarlo, mira el video completo y dinos si el producto se ve igual que el real.');
  }
  if (!fila.etiquetas_aceptadas_en) {
    throw new ErrorApp(
      409,
      'FALTA_ETIQUETA_IA',
      'Antes de descargarlo, marca las dos casillas: al subirlo a TikTok vas a encender «Contenido generado por IA» y el aviso de contenido comercial.',
    );
  }
}

/** Ya lo descargó completo: deja de mostrarse la advertencia. */
export async function marcarDescargado(db, { usuariaId, videoId, ahora }) {
  await db.query('update videos set descargado_en = coalesce(descargado_en, $3), actualizado_en = now() where id = $1 and usuaria_id = $2', [
    videoId,
    usuariaId,
    ahora,
  ]);
}

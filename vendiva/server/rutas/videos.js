// Videos con IA.
//   POST /api/productos/:id/videos   { tipo: 'corto'|'desde_foto', indice: 1..3, costoAceptado }
//   GET  /api/videos/:id/ver         -> lleva al video (con un enlace fresco de Runway)
//   GET  /api/videos/:id/descargar   -> el archivo, directo de Runway al teléfono (no se guarda aquí);
//                                       si tiene voz, se le une al momento. Solo si dijo que el
//                                       producto se ve igual (si no, 409 FALTA_REVISAR_PRODUCTO o
//                                       PRODUCTO_DISTINTO) y marcó las dos casillas (409 FALTA_ETIQUETA_IA)
//   POST /api/videos/:id/revision     { igual: true|false } ¿el producto se ve igual que el real? Con
//                                       false se devuelve lo que pagó (una vez por video, hasta
//                                       MAX_DEVOLUCIONES_DISTINTO_MES al mes) y el video ya no se ve
//                                       (GET /ver responde 409 PRODUCTO_DISTINTO)
//   POST /api/videos/:id/etiquetas-ia { ia: true, comercial: true } las dos casillas, una vez por video
//   POST /api/videos/:id/voz-real     el audio que ella grabó (cuerpo binario, tipo audio/*). Gratis.
//   POST /api/videos/:id/voz-ia       { costoAceptado } voz de IA de ElevenLabs (2 créditos de texto)
//   GET  /api/videos/:id/voz          el audio de la voz, para escucharla con el video
//   DELETE /api/videos/:id/voz        quitar la voz

import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createReadStream } from 'node:fs';
import express, { Router } from 'express';
import { z } from 'zod';
import { noEncontrado } from '../errores.js';
import { validar, esquemaUuid } from '../validacion.js';
import { exigirSesion } from '../auth/sesiones.js';
import {
  abrirDescarga,
  abrirGuardado,
  aceptarEtiquetasIA,
  archivoUnido,
  crearVideo,
  enlaceVideo,
  exigirAntesDeDescargar,
  exigirVisible,
  marcarDescargado,
  revisarProducto,
} from '../servicios/videos.js';
import { construirEstado } from '../servicios/estado.js';
import { mezclarVozConVideo } from '../servicios/mezcla.js';
import { AUDIO_MAXIMO_BYTES, audioDeVoz, crearVozIA, guardarVozReal, quitarVoz, vozOpcional } from '../servicios/voces.js';

const esquemaVideo = z
  .object({
    tipo: z.enum(['corto', 'desde_foto']),
    indice: z.number().int().min(1).max(3),
    costoAceptado: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

const esquemaVozIA = z.object({ costoAceptado: z.number().int().min(0).max(1000).optional() }).strict();

// Las dos casillas, marcadas: si falta una, no se acepta.
const esquemaEtiquetasIA = z
  .object({
    ia: z.literal(true, { error: 'Marca la casilla de «Contenido generado por IA».' }),
    comercial: z.literal(true, { error: 'Marca la casilla del aviso de contenido comercial.' }),
  })
  .strict();

// ¿El producto se ve igual que el real? (paso 3)
const esquemaRevision = z.object({ igual: z.boolean({ error: 'Dinos si el producto se ve igual o distinto.' }) }).strict();

export function rutasVideos({ db, reloj, ia, runway, voz, almacen }) {
  const r = Router();
  const idDeVideo = (req) => {
    const id = esquemaUuid.safeParse(req.params.id);
    if (!id.success) throw noEncontrado('Ese video');
    return id.data;
  };
  const responderEstado = async (req, res) => res.json({ estado: await construirEstado(db, req.usuariaId, reloj(), { almacen }) });

  // ── Voz ──
  r.post(
    '/videos/:id/voz-real',
    exigirSesion,
    express.raw({ type: () => true, limit: AUDIO_MAXIMO_BYTES }),
    async (req, res) => {
      const videoId = idDeVideo(req);
      await guardarVozReal({ db, usuariaId: req.usuariaId, videoId, audio: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), mime: req.get('content-type') });
      res.status(201);
      await responderEstado(req, res);
    },
  );

  r.post('/videos/:id/voz-ia', exigirSesion, async (req, res) => {
    const videoId = idDeVideo(req);
    const { costoAceptado } = validar(esquemaVozIA, req.body);
    await crearVozIA({ db, voz, reloj, usuariaId: req.usuariaId, videoId, costoAceptado });
    res.status(201);
    await responderEstado(req, res);
  });

  r.get('/videos/:id/voz', exigirSesion, async (req, res) => {
    const { audio, mime } = await audioDeVoz(db, { usuariaId: req.usuariaId, videoId: idDeVideo(req) });
    const bytes = Buffer.from(audio);
    // Por partes (Range): sin esto el navegador no puede saltar a otro punto de la voz
    // y, al adelantar el video, la voz se desalinea.
    res.set({ 'Content-Type': mime, 'Accept-Ranges': 'bytes' });
    const rango = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') ?? '');
    if (rango && (rango[1] || rango[2])) {
      let inicio = rango[1] ? Number(rango[1]) : bytes.length - Number(rango[2]);
      let fin = rango[1] && rango[2] ? Number(rango[2]) : bytes.length - 1;
      inicio = Math.max(0, inicio);
      fin = Math.min(fin, bytes.length - 1);
      if (inicio > fin) {
        res.status(416).set('Content-Range', `bytes */${bytes.length}`).end();
        return;
      }
      res.status(206).set({ 'Content-Range': `bytes ${inicio}-${fin}/${bytes.length}`, 'Content-Length': String(fin - inicio + 1) });
      res.end(bytes.subarray(inicio, fin + 1));
      return;
    }
    res.set('Content-Length', String(bytes.length));
    res.end(bytes);
  });

  r.delete('/videos/:id/voz', exigirSesion, async (req, res) => {
    await quitarVoz(db, { usuariaId: req.usuariaId, videoId: idDeVideo(req) });
    await responderEstado(req, res);
  });

  r.post('/productos/:id/videos', exigirSesion, async (req, res) => {
    const id = esquemaUuid.safeParse(req.params.id);
    if (!id.success) throw noEncontrado('Ese producto');
    const { tipo, indice, costoAceptado } = validar(esquemaVideo, req.body);
    const video = await crearVideo({ db, ia, runway, reloj, usuariaId: req.usuariaId, productoId: id.data, tipo, indice, costoAceptado });
    res.status(201).json({ video, estado: await construirEstado(db, req.usuariaId, reloj()) });
  });

  r.get('/videos/:id/ver', exigirSesion, async (req, res) => {
    const id = esquemaUuid.safeParse(req.params.id);
    if (!id.success) throw noEncontrado('Ese video');
    // Paso 3: si dijo que el producto se ve distinto, ya no se muestra (409 PRODUCTO_DISTINTO).
    await exigirVisible(db, { usuariaId: req.usuariaId, videoId: id.data });
    // 1. Guardado en el almacén propio: se sirve desde ahí (por partes, para poder adelantar).
    const rango = /^bytes=\d*-\d*$/.test(req.get('range') ?? '') ? req.get('range') : null;
    const guardado = await abrirGuardado({ db, almacen, usuariaId: req.usuariaId, videoId: id.data, rango });
    if (guardado) {
      res.status(guardado.rango ? 206 : 200).set({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(guardado.tamano) });
      if (guardado.rango) res.set('Content-Range', guardado.rango);
      try {
        await pipeline(guardado.cuerpo, res);
      } catch {
        // el navegador cortó (por ejemplo, saltó a otra parte del video)
      }
      return;
    }
    // 2. Todavía no guardado. Video de 2 clips: se sirve ya unido (con soporte de rangos, para que se pueda adelantar).
    const unido = await archivoUnido({ db, runway, reloj, usuariaId: req.usuariaId, videoId: id.data });
    if (unido) return res.sendFile(unido.ruta, { headers: { 'Content-Type': 'video/mp4' } });
    const url = await enlaceVideo({ db, runway, reloj, usuariaId: req.usuariaId, videoId: id.data });
    res.redirect(302, url);
  });

  // Paso 3 del plan de TikTok: ¿el producto se ve igual que el real? Con "no", se devuelve lo pagado.
  r.post('/videos/:id/revision', exigirSesion, async (req, res) => {
    const videoId = idDeVideo(req);
    const { igual } = validar(esquemaRevision, req.body);
    const resultado = await revisarProducto(db, { usuariaId: req.usuariaId, videoId, igual, ahora: reloj(), almacen });
    res.json({ ...resultado, estado: await construirEstado(db, req.usuariaId, reloj(), { almacen }) });
  });

  // Paso 2 del plan de TikTok: las dos casillas, una vez por video, antes de la primera descarga.
  r.post('/videos/:id/etiquetas-ia', exigirSesion, async (req, res) => {
    const videoId = idDeVideo(req);
    validar(esquemaEtiquetasIA, req.body);
    await aceptarEtiquetasIA(db, { usuariaId: req.usuariaId, videoId, ahora: reloj() });
    await responderEstado(req, res);
  });

  r.get('/videos/:id/descargar', exigirSesion, async (req, res) => {
    const id = esquemaUuid.safeParse(req.params.id);
    if (!id.success) throw noEncontrado('Ese video');
    // Sin decir que el producto se ve igual (paso 3) y sin las dos casillas (paso 2), no se entrega.
    await exigirAntesDeDescargar(db, { usuariaId: req.usuariaId, videoId: id.data });
    const { archivo, unido, guardado, nombreArchivo } = await abrirDescarga({ db, runway, reloj, almacen, usuariaId: req.usuariaId, videoId: id.data });
    // El guardado en el almacén llega como stream de Node; Runway, como stream web.
    const webDelGuardado = guardado ? Readable.toWeb(guardado.cuerpo) : null;
    const conVoz = await vozOpcional(db, { usuariaId: req.usuariaId, videoId: id.data });

    // Con voz: se une al video en una carpeta temporal que se borra al terminar.
    // Sin voz y de 1 clip, el archivo va tal cual llega de Runway: así conserva su C2PA (paso 4).
    let mezcla = null;
    if (conVoz) mezcla = await mezclarVozConVideo({ video: webDelGuardado ?? archivo?.body, rutaVideo: unido?.ruta ?? null, audio: Buffer.from(conVoz.audio), mime: conVoz.mime, vozIA: conVoz.tipo === 'ia' });

    res.status(200);
    res.set({
      'Content-Type': 'video/mp4',
      'Content-Disposition': `attachment; filename="${mezcla ? nombreArchivo.replace(/\.mp4$/, '-con-voz.mp4') : nombreArchivo}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    const largo = mezcla ? String(mezcla.tamano) : guardado ? String(guardado.tamano) : unido ? String(unido.tamano) : archivo.headers.get('content-length');
    if (largo) res.set('Content-Length', largo);

    try {
      await pipeline(mezcla ? createReadStream(mezcla.ruta) : guardado ? Readable.fromWeb(webDelGuardado) : unido ? createReadStream(unido.ruta) : Readable.fromWeb(archivo.body), res);
    } catch (err) {
      console.error(`[video] descarga cortada: ${err.code ?? err.message}`);
      return; // no se marca: tendrá que descargarlo otra vez
    } finally {
      await mezcla?.limpiar();
    }
    // Solo cuando el archivo pasó completo se marca como descargado.
    await marcarDescargado(db, { usuariaId: req.usuariaId, videoId: id.data, ahora: reloj() }).catch((err) =>
      console.error('[video] no se pudo marcar la descarga:', err.message),
    );
  });

  return r;
}

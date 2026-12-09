// Une la voz (de ella o de IA) con el video de Runway, que llega sin sonido.
//
// Se hace al momento de descargar, con ffmpeg, en una carpeta temporal que se borra
// en cuanto termina: el video NO se guarda en el servidor.
// - La imagen no se vuelve a procesar (-c:v copy): es rápido y no pierde calidad.
// - La voz se pasa a AAC. Si dura menos que el video, el final queda en silencio;
//   si dura más, se habla un poco más rápido (hasta 1,2 veces) para que termine junto con
//   el video, y si aun así no cabe, se apaga suave al final. El video NUNCA se alarga con
//   la imagen congelada (prueba real del 9 dic 2026: el video "terminaba" y la voz seguía).
//
// La "marca de IA" (paso 4 del plan de TikTok, revisado el 9 dic 2026 con 8 clips reales):
// - Cada clip de Runway trae Content Credentials (C2PA): una caja 'uuid' firmada por Runway que dice
//   "trainedAlgorithmicMedia" (hecho con IA). Según las reglas de TikTok, TikTok la lee para poner la
//   etiqueta de IA sola (confirmarlo en el Seller Center de TikTok).
// - La firma va atada a los bytes del archivo (c2pa.hash.bmff): al unir clips o ponerle la voz con ffmpeg
//   la caja se pierde, y copiarla al archivo nuevo la dejaría inválida (solo Runway puede firmarla).
// - Por eso: un video de 1 clip y sin voz se entrega tal cual llega de Runway (con su C2PA). Cuando ffmpeg
//   hace un archivo nuevo, se le pone una nota normal de metadatos (notaIA). NO es C2PA y no se presenta
//   como C2PA. La etiqueta de IA del paso 2 (al subirlo a TikTok) sigue siendo la protección principal.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ErrorApp } from '../errores.js';
import { MOTOR_VIDEO, MOTOR_VOZ } from '../../shared/datos.js';

const BINARIO = process.env.VENDIVA_FFMPEG || 'ffmpeg';
const ESPERA_MS = 60000;
const SONDA = process.env.VENDIVA_FFPROBE || 'ffprobe';
// Si la voz dura más que el video, se acelera hasta este tope (más rápido ya no suena natural).
export const VELOCIDAD_MAXIMA_VOZ = 1.2;
// La voz termina un poco antes que la imagen, para que no se corte en la última palabra.
const MARGEN_FINAL_S = 0.3;
const APAGADO_S = 0.6;

/**
 * La nota que va en los metadatos ("comment") de todo MP4 que arma ffmpeg. Es solo texto: no es C2PA.
 * @param {{ vozIA?: boolean }} opciones  vozIA: la voz es de IA (ElevenLabs), no la de ella.
 */
export function notaIA({ vozIA = false } = {}) {
  return `Hecho con IA: video de ${MOTOR_VIDEO.nombre} (${MOTOR_VIDEO.modelo})${vozIA ? `, voz de IA de ${MOTOR_VOZ.nombre}` : ''}.`;
}

/** Cuánto dura un archivo de audio o video, en segundos (null si no se puede saber). */
export function duracionDe(ruta) {
  return new Promise((ok) => {
    execFile(SONDA, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', ruta], { timeout: 20000 }, (err, salida) => {
      const n = Number(String(salida ?? '').trim());
      ok(err || !Number.isFinite(n) || n <= 0 ? null : n);
    });
  });
}

const EXTENSIONES = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};
export const TIPOS_AUDIO = Object.keys(EXTENSIONES);

function correr(args) {
  return new Promise((ok, mal) => {
    let errores = '';
    let hijo;
    try {
      hijo = spawn(BINARIO, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      mal(err);
      return;
    }
    const reloj = setTimeout(() => hijo.kill('SIGKILL'), ESPERA_MS);
    hijo.stderr.on('data', (d) => {
      errores = (errores + d).slice(-600);
    });
    hijo.on('error', (err) => {
      clearTimeout(reloj);
      mal(err);
    });
    hijo.on('close', (codigo) => {
      clearTimeout(reloj);
      if (codigo === 0) ok();
      else mal(new Error(`ffmpeg salió con ${codigo}: ${errores.trim()}`));
    });
  });
}

/**
 * El filtro de audio para que una voz de `segVoz` segundos quepa en un video de `segVideo`:
 * un poco más rápida (sin cambiar el tono) y, si aun así sobra, se apaga suave al final.
 * null si ya cabe.
 */
export function filtroParaCaber(segVoz, segVideo) {
  const cabe = Math.max(segVideo - MARGEN_FINAL_S, 1);
  if (segVoz <= cabe) return null;
  const velocidad = Math.min(segVoz / cabe, VELOCIDAD_MAXIMA_VOZ);
  const partes = [`atempo=${velocidad.toFixed(3)}`];
  if (segVoz / velocidad > cabe + 0.05) {
    partes.push(`afade=t=out:st=${Math.max(cabe - APAGADO_S, 0).toFixed(2)}:d=${APAGADO_S}`, `atrim=end=${cabe.toFixed(2)}`);
  }
  return partes.join(',');
}

/**
 * Ajusta una voz (bytes) para que quepa en un video de `segundos`. Devuelve { audio, mime }:
 * la misma voz si ya cabe o si no se pudo ajustar (nunca falla por esto).
 */
export async function ajustarVozAlVideo({ audio, mime, segundos }) {
  if (!segundos) return { audio, mime };
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'vendiva-ajuste-'));
  try {
    const entrada = path.join(carpeta, `voz.${EXTENSIONES[mime] ?? 'bin'}`);
    await fs.writeFile(entrada, audio);
    const seg = await duracionDe(entrada);
    const filtro = seg ? filtroParaCaber(seg, segundos) : null;
    if (!filtro) return { audio, mime };
    const salida = path.join(carpeta, 'ajustada.mp3');
    await correr(['-v', 'error', '-y', '-i', entrada, '-af', filtro, '-c:a', 'libmp3lame', '-b:a', '128k', salida]);
    return { audio: await fs.readFile(salida), mime: 'audio/mpeg' };
  } catch (err) {
    console.error(`[voz] no se pudo ajustar la voz al video: ${err.code === 'ENOENT' ? 'ffmpeg no está instalado' : err.message.slice(0, 200)}`);
    return { audio, mime };
  } finally {
    await fs.rm(carpeta, { recursive: true, force: true }).catch(() => {});
  }
}

// ── La foto del producto, en vertical ─────────────────────────────────────────
// Las fotos de los productos suelen ser cuadradas (800x800). Runway hace el video vertical
// (720x1280) LLENANDO el cuadro: recortaba los lados y el producto salía demasiado cerca y
// cortado (prueba real del 9 dic 2026). Por eso la foto va entera, a todo el ancho, en el
// centro de un cuadro vertical. Arriba y abajo se continúa el fondo de la misma foto (sus
// bordes estirados y difuminados), con la unión suavizada: así Runway lo ve como UNA sola
// escena. (Un fondo hecho con la foto entera difuminada no sirve: Runway dejaba la foto
// quieta como una estampa encima, prueba real del 9 dic 2026.)
export const FOTO_VERTICAL = { ancho: 720, alto: 1280 };
const UNION_SUAVE_PX = 50;

/** Ancho y alto de una imagen (null si no se puede saber). */
function medidasDe(ruta) {
  return new Promise((ok) => {
    execFile(SONDA, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', ruta], { timeout: 20000 }, (err, salida) => {
      const [w, h] = String(salida ?? '').trim().split(',').map(Number);
      ok(err || !(w > 0) || !(h > 0) ? null : { w, h });
    });
  });
}

const par = (n) => Math.max(2, Math.floor(n / 2) * 2);

/** Devuelve la foto encuadrada en vertical (JPG), o null si no se pudo (se usa la original). */
export async function fotoVertical(bytes) {
  const { ancho, alto } = FOTO_VERTICAL;
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'vendiva-foto-'));
  try {
    const entrada = path.join(carpeta, 'foto');
    const salida = path.join(carpeta, 'vertical.jpg');
    await fs.writeFile(entrada, bytes);
    const medidas = await medidasDe(entrada);
    if (!medidas) return null;
    const escala = Math.min(ancho / medidas.w, alto / medidas.h);
    const w = Math.min(par(medidas.w * escala), ancho);
    const h = Math.min(par(medidas.h * escala), alto);
    const x = Math.floor((ancho - w) / 2);
    const y = Math.floor((alto - h) / 2);
    const fx = x > 0 ? UNION_SUAVE_PX : 1;
    const fy = y > 0 ? UNION_SUAVE_PX : 1;
    await correr([
      '-v', 'error', '-y',
      '-i', entrada,
      '-filter_complex',
      `[0:v]scale=${w}:${h},setsar=1,split[a][b];` +
        `[a]pad=${ancho}:${alto}:${x}:${y},fillborders=left=${x}:right=${ancho - w - x}:top=${y}:bottom=${alto - h - y}:mode=smear,gblur=sigma=25[fondo];` +
        `[b]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*min(1,min(min(Y,H-1-Y)/${fy},min(X,W-1-X)/${fx}))'[foto];` +
        `[fondo][foto]overlay=${x}:${y},format=yuvj420p`,
      '-frames:v', '1', '-q:v', '3',
      salida,
    ]);
    return await fs.readFile(salida);
  } catch (err) {
    console.error(`[video] no se pudo encuadrar la foto en vertical: ${err.code === 'ENOENT' ? 'ffmpeg no está instalado' : err.message.slice(0, 200)}`);
    return null;
  } finally {
    await fs.rm(carpeta, { recursive: true, force: true }).catch(() => {});
  }
}

const noSePudo = () =>
  new ErrorApp(503, 'MEZCLA_FALLO', 'No pudimos poner la voz en el video. Intenta de nuevo en un momento; tu video y tu voz siguen guardados.', {
    datos: { reintentable: true },
  });

/**
 * Mezcla el video (un stream web de Runway) con el audio.
 * Devuelve { ruta, tamano, limpiar } del MP4 listo; hay que llamar a limpiar() al terminar de mandarlo.
 */
export async function mezclarVozConVideo({ video, rutaVideo = null, audio, mime, vozIA = false }) {
  const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'vendiva-voz-'));
  const limpiar = () => fs.rm(carpeta, { recursive: true, force: true }).catch(() => {});
  try {
    // El video llega como stream de Runway, o ya en un archivo (los de 2 clips ya unidos).
    const entradaVideo = rutaVideo ?? path.join(carpeta, 'video.mp4');
    const entradaVoz = path.join(carpeta, `voz.${EXTENSIONES[mime] ?? 'bin'}`);
    const salida = path.join(carpeta, 'final.mp4');
    if (!rutaVideo) await pipeline(Readable.fromWeb(video), createWriteStream(entradaVideo));
    await fs.writeFile(entradaVoz, audio);
    const [segVideo, segVoz] = await Promise.all([duracionDe(entradaVideo), duracionDe(entradaVoz)]);
    const filtro = segVideo && segVoz ? filtroParaCaber(segVoz, segVideo) : null;
    await correr([
      '-v', 'error', '-y',
      '-i', entradaVideo,
      '-i', entradaVoz,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy',
      '-af', filtro ? `${filtro},apad` : 'apad',
      '-c:a', 'aac', '-b:a', '128k',
      '-shortest', // el archivo dura lo que dura el video, nunca más
      '-metadata', `comment=${notaIA({ vozIA })}`, // paso 4: el C2PA de Runway no sobrevive; queda esta nota
      '-movflags', '+faststart',
      salida,
    ]);
    const { size } = await fs.stat(salida);
    return { ruta: salida, tamano: size, limpiar };
  } catch (err) {
    console.error(`[voz] mezcla falló: ${err.code === 'ENOENT' ? 'ffmpeg no está instalado' : err.message}`);
    await limpiar();
    throw noSePudo();
  }
}

/**
 * Une varios clips de Runway (mismo modelo, mismo tamaño) en un solo MP4, uno detrás del otro.
 * Primero sin volver a procesar la imagen (rápido); si no se puede, la procesa de nuevo.
 * El C2PA de cada clip se pierde al unir (ver arriba): el archivo unido lleva la nota de notaIA().
 */
export async function unirClips(rutas, salida) {
  const lista = `${salida}.lista.txt`;
  await fs.writeFile(lista, rutas.map((r) => `file '${r.replace(/'/g, "'\\''")}'`).join('\n'));
  try {
    await correr(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-metadata', `comment=${notaIA()}`, '-movflags', '+faststart', salida]);
  } catch (err) {
    console.error(`[video] unir sin procesar falló, se procesa de nuevo: ${err.message.slice(0, 200)}`);
    const entradas = rutas.flatMap((r) => ['-i', r]);
    const filtro = `${rutas.map((_, i) => `[${i}:v]`).join('')}concat=n=${rutas.length}:v=1:a=0[v]`;
    try {
      await correr(['-v', 'error', '-y', ...entradas, '-filter_complex', filtro, '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-metadata', `comment=${notaIA()}`, '-movflags', '+faststart', salida]);
    } catch (err2) {
      console.error(`[video] unir clips falló: ${err2.code === 'ENOENT' ? 'ffmpeg no está instalado' : err2.message}`);
      throw new ErrorApp(503, 'UNIR_FALLO', 'No pudimos preparar tu video. Intenta de nuevo en un momento; tu video sigue guardado.');
    }
  } finally {
    await fs.rm(lista, { force: true });
  }
}

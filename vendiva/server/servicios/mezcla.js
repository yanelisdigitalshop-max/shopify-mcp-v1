// Une la voz (de ella o de IA) con el video de Runway, que llega sin sonido.
//
// Se hace al momento de descargar, con ffmpeg, en una carpeta temporal que se borra
// en cuanto termina: el video NO se guarda en el servidor.
// - La imagen no se vuelve a procesar (-c:v copy): es rápido y no pierde calidad.
// - La voz se pasa a AAC. Si dura menos que el video, el final queda en silencio;
//   si dura más, el video se alarga con su última imagen (hasta 10 s) para que la voz
//   termine completa (en ese caso la imagen sí se vuelve a procesar).

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ErrorApp } from '../errores.js';

const BINARIO = process.env.VENDIVA_FFMPEG || 'ffmpeg';
const ESPERA_MS = 60000;
const SONDA = process.env.VENDIVA_FFPROBE || 'ffprobe';
// Si la voz dura más que el video, el video se alarga con su última imagen hasta que la voz
// termine (como mucho estos segundos), para que la voz no quede cortada.
const ALARGAR_MAXIMO_S = 10;

/** Cuánto dura un archivo de audio o video, en segundos (null si no se puede saber). */
function duracionDe(ruta) {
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

const noSePudo = () =>
  new ErrorApp(503, 'MEZCLA_FALLO', 'No pudimos poner la voz en el video. Intenta de nuevo en un momento; tu video y tu voz siguen guardados.', {
    datos: { reintentable: true },
  });

/**
 * Mezcla el video (un stream web de Runway) con el audio.
 * Devuelve { ruta, tamano, limpiar } del MP4 listo; hay que llamar a limpiar() al terminar de mandarlo.
 */
export async function mezclarVozConVideo({ video, rutaVideo = null, audio, mime }) {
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
    const extra = segVideo && segVoz && segVoz > segVideo + 0.05 ? Math.min(segVoz - segVideo + 0.3, ALARGAR_MAXIMO_S) : 0;
    if (extra > 0) {
      // La voz es más larga: la última imagen se queda quieta hasta que termine de hablar.
      await correr([
        '-v', 'error', '-y',
        '-i', entradaVideo,
        '-i', entradaVoz,
        '-filter_complex', `[0:v]tpad=stop_mode=clone:stop_duration=${extra.toFixed(2)}[v]`,
        '-map', '[v]', '-map', '1:a:0',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest', // tope: si la voz pasa de los 10 s extra, se corta ahí
        '-movflags', '+faststart',
        salida,
      ]);
      const { size } = await fs.stat(salida);
      return { ruta: salida, tamano: size, limpiar };
    }
    await correr([
      '-v', 'error', '-y',
      '-i', entradaVideo,
      '-i', entradaVoz,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy',
      '-af', 'apad',
      '-c:a', 'aac', '-b:a', '128k',
      '-shortest',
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
 */
export async function unirClips(rutas, salida) {
  const lista = `${salida}.lista.txt`;
  await fs.writeFile(lista, rutas.map((r) => `file '${r.replace(/'/g, "'\\''")}'`).join('\n'));
  try {
    await correr(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', salida]);
  } catch (err) {
    console.error(`[video] unir sin procesar falló, se procesa de nuevo: ${err.message.slice(0, 200)}`);
    const entradas = rutas.flatMap((r) => ['-i', r]);
    const filtro = `${rutas.map((_, i) => `[${i}:v]`).join('')}concat=n=${rutas.length}:v=1:a=0[v]`;
    try {
      await correr(['-v', 'error', '-y', ...entradas, '-filter_complex', filtro, '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-movflags', '+faststart', salida]);
    } catch (err2) {
      console.error(`[video] unir clips falló: ${err2.code === 'ENOENT' ? 'ffmpeg no está instalado' : err2.message}`);
      throw new ErrorApp(503, 'UNIR_FALLO', 'No pudimos preparar tu video. Intenta de nuevo en un momento; tu video sigue guardado.');
    }
  } finally {
    await fs.rm(lista, { force: true });
  }
}

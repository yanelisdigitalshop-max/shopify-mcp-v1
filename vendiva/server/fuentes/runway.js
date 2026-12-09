// Conexión con la API de Runway (videos con IA, modelo Gen-4 Turbo).
//
// Verificado en el SDK oficial de Runway (github.com/runwayml/sdk-node, 25 nov 2026;
// la página docs.dev.runwayml.com no se pudo abrir desde aquí):
//   - Dirección: https://api.dev.runwayml.com
//   - Cabeceras: "Authorization: Bearer <llave>" y "X-Runway-Version: 2024-11-06".
//   - Crear: POST /v1/image_to_video { model: 'gen4_turbo', promptImage (URL https, hasta 5 MB),
//     promptText (hasta 1.000 caracteres), ratio ('720:1280' = vertical), duration } -> { id }.
//   - Consultar: GET /v1/tasks/{id} -> status PENDING | THROTTLED | RUNNING | SUCCEEDED | FAILED | CANCELLED.
//     SUCCEEDED trae output: [url]. FAILED trae failure y failureCode.
//     "No esperar cambios más seguido que cada 5 segundos."
//   - Los enlaces de salida VENCEN en 24 a 48 horas; consultar la tarea otra vez da enlaces nuevos.
//   - Cancelar: DELETE /v1/tasks/{id} (si ya estaba RUNNING, Runway no devuelve el gasto).
// Precio (docs de Runway, vía búsqueda): gen4_turbo = 5 créditos de Runway por segundo,
// 0,01 USD por crédito = 0,05 USD por segundo. Un video de 10 s = 0,50 USD.
//
// La llave es de la dueña y vive SOLO en la variable de entorno VENDIVA_RUNWAY_API_KEY.
// Nunca se reintenta solo: cada video cuesta dinero real.

import { fotoVertical } from '../servicios/mezcla.js';

const BASE = 'https://api.dev.runwayml.com';
const VERSION = '2024-11-06';
const ESPERA_MS = 30000;
export const MODELO = 'gen4_turbo';
export const PROPORCION_VERTICAL = '720:1280';

export class ErrorRunway extends Error {
  constructor(codigo, mensaje, { reintentable = false, detalle } = {}) {
    super(mensaje);
    this.name = 'ErrorRunway';
    this.codigo = codigo;
    this.reintentable = reintentable;
    this.detalle = detalle; // para el registro del servidor (nunca la llave)
  }
}

const leerLlave = (env = process.env) => env.VENDIVA_RUNWAY_API_KEY?.trim() || null;
export const runwayConfigurado = (env = process.env) => Boolean(leerLlave(env));

function traducir(estadoHttp, cuerpo) {
  // Para el registro del servidor: el error de Runway y, si vienen, los campos que rechazó (issues),
  // por ejemplo [promptImage] cuando no acepta la foto.
  const issues = Array.isArray(cuerpo?.issues)
    ? ` [${cuerpo.issues.map((i) => `${(i.path ?? []).join('.')}: ${i.message ?? ''}`).join('; ')}]`
    : '';
  const detalle = `HTTP ${estadoHttp}${cuerpo ? `, ${String(cuerpo.error ?? cuerpo.message ?? JSON.stringify(cuerpo)).slice(0, 160)}${issues.slice(0, 400)}` : ''}`;
  if (estadoHttp === 401 || estadoHttp === 403) {
    return new ErrorRunway('RUNWAY_SIN_PERMISO', 'Los videos no están disponibles en este momento. Ya quedó anotado para revisarlo.', { detalle });
  }
  if (estadoHttp === 429) {
    return new ErrorRunway('RUNWAY_OCUPADO', 'El servicio de video está muy ocupado. Intenta de nuevo en unos minutos.', { reintentable: true, detalle });
  }
  if (estadoHttp === 400 || estadoHttp === 422) {
    return new ErrorRunway('RUNWAY_PETICION', 'No pudimos crear este video con la foto del producto. Ya quedó anotado para revisarlo.', { detalle });
  }
  return new ErrorRunway('RUNWAY_FALLO', 'El servicio de video tuvo un problema. Intenta de nuevo en un momento.', { reintentable: true, detalle });
}

async function pedirRunway(metodo, ruta, cuerpo, { env = process.env, pedir = fetch } = {}) {
  const llave = leerLlave(env);
  if (!llave) {
    throw new ErrorRunway('RUNWAY_SIN_LLAVE', 'Los videos todavía no están conectados. Falta poner la llave de Runway en la configuración del servidor.');
  }
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ESPERA_MS);
  let r;
  try {
    r = await pedir(`${BASE}${ruta}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${llave}`,
        'X-Runway-Version': VERSION,
        Accept: 'application/json',
        ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: control.signal,
    });
  } catch (err) {
    throw new ErrorRunway('RUNWAY_SIN_CONEXION', 'No pudimos conectar con el servicio de video. Intenta de nuevo.', {
      reintentable: true,
      detalle: err?.name === 'AbortError' ? 'tiempo de espera agotado' : String(err?.cause?.code ?? err?.message ?? err).slice(0, 120),
    });
  } finally {
    clearTimeout(reloj);
  }
  let json = null;
  try {
    json = r.status === 204 ? {} : await r.json();
  } catch {
    // sin JSON
  }
  if (r.status < 200 || r.status >= 300) throw traducir(r.status, json);
  return json ?? {};
}

/** Pide un video desde la foto. Devuelve el id de la tarea en Runway. UNA llamada. */
export async function crearVideo({ imagen, prompt, segundos }, opciones) {
  const r = await pedirRunway(
    'POST',
    '/v1/image_to_video',
    { model: MODELO, promptImage: imagen, promptText: String(prompt).slice(0, 1000), ratio: PROPORCION_VERTICAL, duration: segundos },
    opciones,
  );
  if (!r.id) throw new ErrorRunway('RUNWAY_FALLO', 'El servicio de video no respondió como esperábamos. Intenta de nuevo.', { detalle: 'respuesta sin id' });
  return { tareaId: String(r.id) };
}

/**
 * Cómo va una tarea. estado: 'procesando' | 'listo' | 'fallido'.
 * Si está lista trae la URL del video (vence en 24 a 48 horas).
 */
export async function consultarVideo(tareaId, opciones) {
  const r = await pedirRunway('GET', `/v1/tasks/${encodeURIComponent(tareaId)}`, null, opciones);
  switch (r.status) {
    case 'SUCCEEDED': {
      const url = Array.isArray(r.output) ? r.output.find((u) => typeof u === 'string' && u.startsWith('https://')) : null;
      return url ? { estado: 'listo', url } : { estado: 'fallido', falla: 'Runway terminó sin video', codigo: 'SIN_SALIDA' };
    }
    case 'FAILED':
      return { estado: 'fallido', falla: String(r.failure ?? 'falló').slice(0, 300), codigo: r.failureCode ? String(r.failureCode).slice(0, 80) : null };
    case 'CANCELLED':
      return { estado: 'fallido', falla: 'cancelado', codigo: 'CANCELLED' };
    default: // PENDING, THROTTLED, RUNNING
      return { estado: 'procesando', progreso: typeof r.progress === 'number' ? r.progress : null };
  }
}

export async function cancelarVideo(tareaId, opciones) {
  await pedirRunway('DELETE', `/v1/tasks/${encodeURIComponent(tareaId)}`, null, opciones);
}

/**
 * Abre el archivo de un video ya listo (el enlace de salida de Runway, sin llave).
 * Devuelve la respuesta tal cual, para pasarla al teléfono sin guardarla.
 */
export async function bajarArchivo(url, { pedir = fetch } = {}) {
  if (!/^https:\/\//.test(url)) throw new ErrorRunway('RUNWAY_PETICION', 'Enlace de video inválido.');
  return pedir(url, { signal: AbortSignal.timeout(120000) });
}

// ── La foto del producto ──────────────────────────────────────────────────────
//
// Runway solo acepta una URL de imagen si el servidor de la foto cumple sus reglas: responde a
// HEAD, manda Content-Type y Content-Length exactos y no redirige (si no, rechaza promptImage con
// un 400). Las fotos que da FastMoss (s.500fd.com/...~tplv-...-resize-jpeg:800:800.jpeg) se
// generan al momento y no las cumplen siempre. Por eso Vendiva baja la foto y se la manda a
// Runway como data URI (base64), que Runway acepta hasta 5 MB. No se guarda en ningún lado.

export const FOTO_MAXIMO_BYTES = 3_500_000; // en base64 crece 4/3: queda por debajo de los 5 MB de Runway
const FOTO_ESPERA_MS = 20000;

/** JPG, PNG o WebP según los primeros bytes (no se confía en la extensión ni en la cabecera). */
export function tipoDeFoto(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const fotoNoSirve = (mensaje, detalle, reintentable = false) => new ErrorRunway('RUNWAY_FOTO', mensaje, { reintentable, detalle });

/**
 * Baja la foto del producto y la devuelve como data URI para Runway.
 * `encuadrar(bytes)` puede devolver otra foto (JPG) ya encuadrada en vertical, o null para usar la original.
 */
export async function fotoComoDataUri(url, { pedir = fetch, encuadrar = null } = {}) {
  if (typeof url !== 'string' || !/^https:\/\//.test(url)) {
    throw fotoNoSirve('Este producto no tiene una foto que se pueda usar para el video.', 'la foto no es https');
  }
  let r;
  try {
    r = await pedir(url, { redirect: 'follow', headers: { Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8' }, signal: AbortSignal.timeout(FOTO_ESPERA_MS) });
  } catch (err) {
    throw fotoNoSirve('No pudimos descargar la foto del producto. Intenta de nuevo en un momento.', `bajar la foto: ${String(err?.cause?.code ?? err?.name ?? err).slice(0, 80)}`, true);
  }
  if (!r.ok) {
    throw fotoNoSirve('No pudimos descargar la foto del producto. Intenta de nuevo en un momento.', `bajar la foto: HTTP ${r.status}`, r.status >= 500 || r.status === 429);
  }
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > FOTO_MAXIMO_BYTES) {
    throw fotoNoSirve('La foto del producto es demasiado grande para crear el video.', `foto de ${bytes.length} bytes`);
  }
  const tipo = tipoDeFoto(bytes);
  if (!tipo) {
    throw fotoNoSirve('La foto del producto no está en un formato que acepte el servicio de video (JPG, PNG o WebP).', `foto de tipo ${r.headers.get('content-type') ?? 'desconocido'}`);
  }
  const vertical = encuadrar ? await encuadrar(bytes).catch(() => null) : null;
  if (vertical && vertical.length > 0 && vertical.length <= FOTO_MAXIMO_BYTES && tipoDeFoto(vertical) === 'image/jpeg') {
    return `data:image/jpeg;base64,${vertical.toString('base64')}`;
  }
  return `data:${tipo};base64,${bytes.toString('base64')}`;
}

/** La fuente real. Las pruebas pasan otra con la misma forma, que no llama a nadie. */
export const runwayReal = {
  lista: () => runwayConfigurado(),
  crearVideo: (p) => crearVideo(p),
  consultarVideo: (id) => consultarVideo(id),
  cancelarVideo: (id) => cancelarVideo(id),
  bajarArchivo: (url) => bajarArchivo(url),
  // La foto va entera y en vertical, para que el producto no salga recortado ni demasiado cerca.
  fotoParaVideo: (url) => fotoComoDataUri(url, { encuadrar: fotoVertical }),
};

// El cliente de Runway contra respuestas falsas de la API (no llama a internet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearVideo, consultarVideo, cancelarVideo, ErrorRunway, runwayConfigurado, fotoComoDataUri, tipoDeFoto, FOTO_MAXIMO_BYTES } from '../server/fuentes/runway.js';

const env = { VENDIVA_RUNWAY_API_KEY: 'llave-runway-de-mentira' };
function pedirFalso(respuestas) {
  const llamadas = [];
  const pedir = async (url, o) => {
    llamadas.push({ url, metodo: o.method, cabeceras: o.headers, cuerpo: o.body ? JSON.parse(o.body) : null });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return { status: r.status ?? 200, json: async () => r.json };
  };
  return { pedir, llamadas };
}

test('crear: una llamada POST a /v1/image_to_video con gen4_turbo, vertical, 10 s', async () => {
  const { pedir, llamadas } = pedirFalso([{ json: { id: 'abc-123' } }]);
  const r = await crearVideo({ imagen: 'https://img.example/foto.jpg', prompt: 'x'.repeat(1200), segundos: 10 }, { env, pedir });
  assert.deepEqual(r, { tareaId: 'abc-123' });
  assert.equal(llamadas.length, 1);
  const [l] = llamadas;
  assert.equal(l.url, 'https://api.dev.runwayml.com/v1/image_to_video');
  assert.equal(l.metodo, 'POST');
  assert.equal(l.cabeceras.Authorization, 'Bearer llave-runway-de-mentira');
  assert.equal(l.cabeceras['X-Runway-Version'], '2024-11-06');
  assert.deepEqual({ ...l.cuerpo, promptText: l.cuerpo.promptText.length }, {
    model: 'gen4_turbo',
    promptImage: 'https://img.example/foto.jpg',
    promptText: 1000,
    ratio: '720:1280',
    duration: 10,
  });
});

test('consultar: GET /v1/tasks/{id}; listo, fallido, cancelado y en proceso', async () => {
  const casos = [
    [{ status: 'SUCCEEDED', output: ['https://cdn.runway/v.mp4'] }, { estado: 'listo', url: 'https://cdn.runway/v.mp4' }],
    [{ status: 'FAILED', failure: 'imagen rechazada', failureCode: 'SAFETY.INPUT' }, { estado: 'fallido', falla: 'imagen rechazada', codigo: 'SAFETY.INPUT' }],
    [{ status: 'CANCELLED' }, { estado: 'fallido', falla: 'cancelado', codigo: 'CANCELLED' }],
    [{ status: 'RUNNING', progress: 0.4 }, { estado: 'procesando', progreso: 0.4 }],
    [{ status: 'THROTTLED' }, { estado: 'procesando', progreso: null }],
    [{ status: 'PENDING' }, { estado: 'procesando', progreso: null }],
  ];
  for (const [json, esperado] of casos) {
    const { pedir, llamadas } = pedirFalso([{ json }]);
    assert.deepEqual(await consultarVideo('t-1', { env, pedir }), esperado, json.status);
    assert.equal(llamadas[0].url, 'https://api.dev.runwayml.com/v1/tasks/t-1');
    assert.equal(llamadas[0].metodo, 'GET');
  }
});

test('cancelar: DELETE /v1/tasks/{id}', async () => {
  const { pedir, llamadas } = pedirFalso([{ status: 204, json: null }]);
  await cancelarVideo('t-9', { env, pedir });
  assert.equal(llamadas[0].metodo, 'DELETE');
  assert.equal(llamadas[0].url, 'https://api.dev.runwayml.com/v1/tasks/t-9');
});

test('errores: mensajes amables, una sola llamada, sin la llave en el mensaje', async () => {
  const casos = [
    [{ status: 401, json: { error: 'bad key' } }, 'RUNWAY_SIN_PERMISO', false],
    [{ status: 403, json: {} }, 'RUNWAY_SIN_PERMISO', false],
    [{ status: 400, json: { error: 'promptImage invalid' } }, 'RUNWAY_PETICION', false],
    [{ status: 429, json: {} }, 'RUNWAY_OCUPADO', true],
    [{ status: 500, json: null }, 'RUNWAY_FALLO', true],
    [new TypeError('fetch failed'), 'RUNWAY_SIN_CONEXION', true],
  ];
  for (const [r, codigo, reintentable] of casos) {
    const { pedir, llamadas } = pedirFalso([r]);
    await assert.rejects(crearVideo({ imagen: 'https://a/b.jpg', prompt: 'p', segundos: 10 }, { env, pedir }), (e) => e instanceof ErrorRunway && e.codigo === codigo && e.reintentable === reintentable && !e.message.includes('llave-runway'), codigo);
    assert.equal(llamadas.length, 1);
  }
});

test('sin llave: no llama a nadie', async () => {
  const { pedir, llamadas } = pedirFalso([]);
  await assert.rejects(crearVideo({ imagen: 'https://a/b.jpg', prompt: 'p', segundos: 10 }, { env: {}, pedir }), (e) => e.codigo === 'RUNWAY_SIN_LLAVE');
  assert.equal(llamadas.length, 0);
  assert.equal(runwayConfigurado({}), false);
  assert.equal(runwayConfigurado(env), true);
});

// ── La foto del producto: se baja y va a Runway como data URI ────────────────────
// Runway rechaza promptImage (400) si el servidor de la foto no manda Content-Length,
// redirige o no responde a HEAD. Por eso la foto se baja aquí y se manda como data URI.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Carpeta temporal que sirve en Windows, Mac y Linux (mktemp no existe en Windows).
const carpetaTemporal = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vendiva-foto-'));

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(200, 1)]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.alloc(100, 2)]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(100, 3)]);
const gif = Buffer.from('GIF89a' + 'x'.repeat(100));

test('foto: un JPG sin Content-Length (como el de FastMoss) se baja y queda como data URI', async () => {
  let visto;
  // Respuesta en partes, sin Content-Length: justo lo que Runway no acepta como URL.
  const pedir = async (url, op) => {
    visto = { url, op };
    return new Response(new ReadableStream({ start(c) { c.enqueue(jpeg.subarray(0, 50)); c.enqueue(jpeg.subarray(50)); c.close(); } }), { status: 200 });
  };
  const url = 'https://s.500fd.com/tt_product/16e26aec~tplv-dx0w9n1ysr-resize-jpeg:800:800.jpeg';
  const uri = await fotoComoDataUri(url, { pedir });
  assert.equal(visto.url, url);
  assert.equal(visto.op.redirect, 'follow', 'sigue redirecciones (Runway no)');
  assert.equal(uri, `data:image/jpeg;base64,${jpeg.toString('base64')}`);
});

test('foto: PNG y WebP también; el tipo sale de los bytes, no de la extensión ni de la cabecera', async () => {
  const conBytes = (b, tipo = 'application/octet-stream') => async () => new Response(b, { status: 200, headers: { 'content-type': tipo } });
  assert.match(await fotoComoDataUri('https://a.b/foto.jpeg', { pedir: conBytes(png) }), /^data:image\/png;base64,/);
  assert.match(await fotoComoDataUri('https://a.b/foto.jpg', { pedir: conBytes(webp, 'image/jpeg') }), /^data:image\/webp;base64,/);
  assert.equal(tipoDeFoto(jpeg), 'image/jpeg');
  assert.equal(tipoDeFoto(gif), null);
});

test('foto: GIF, enlace roto, muy grande, sin conexión o sin https: error claro de la foto', async () => {
  const caso = async (opciones, url = 'https://a.b/f.jpg') => {
    try {
      await fotoComoDataUri(url, opciones);
      return null;
    } catch (e) {
      assert.ok(e instanceof ErrorRunway);
      return [e.codigo, e.reintentable, e.message];
    }
  };
  assert.deepEqual(await caso({ pedir: async () => new Response(gif, { status: 200, headers: { 'content-type': 'image/gif' } }) }), [
    'RUNWAY_FOTO', false, 'La foto del producto no está en un formato que acepte el servicio de video (JPG, PNG o WebP).',
  ]);
  assert.deepEqual(await caso({ pedir: async () => new Response('no', { status: 404 }) }), ['RUNWAY_FOTO', false, 'No pudimos descargar la foto del producto. Intenta de nuevo en un momento.']);
  assert.deepEqual(await caso({ pedir: async () => new Response('x', { status: 503 }) }), ['RUNWAY_FOTO', true, 'No pudimos descargar la foto del producto. Intenta de nuevo en un momento.']);
  assert.deepEqual(await caso({ pedir: async () => { throw new TypeError('fetch failed'); } }), ['RUNWAY_FOTO', true, 'No pudimos descargar la foto del producto. Intenta de nuevo en un momento.']);
  const enorme = Buffer.concat([jpeg, Buffer.alloc(FOTO_MAXIMO_BYTES)]);
  assert.deepEqual(await caso({ pedir: async () => new Response(enorme, { status: 200 }) }), ['RUNWAY_FOTO', false, 'La foto del producto es demasiado grande para crear el video.']);
  let llamo = false;
  assert.deepEqual(await caso({ pedir: async () => { llamo = true; } }, 'http://a.b/f.jpg'), ['RUNWAY_FOTO', false, 'Este producto no tiene una foto que se pueda usar para el video.']);
  assert.equal(llamo, false);
});

test('foto: una foto real de 800 x 800 (como las de FastMoss) entra de sobra en el límite de Runway', async () => {
  const carpeta = carpetaTemporal();
  const archivo = path.join(carpeta, 'foto.jpg');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=800x800', '-frames:v', '1', '-q:v', '2', archivo]);
  const bytes = fs.readFileSync(archivo);
  const uri = await fotoComoDataUri('https://s.500fd.com/x.jpeg', { pedir: async () => new Response(bytes, { status: 200 }) });
  assert.match(uri, /^data:image\/jpeg;base64,/);
  assert.ok(uri.length < 5 * 1024 * 1024, `data URI de ${uri.length} caracteres`);
});

test('si Runway rechaza la foto, el registro del servidor dice qué campo rechazó (issues)', async () => {
  const pedir = async () =>
    new Response(JSON.stringify({ error: 'Validation of body failed', issues: [{ path: ['promptImage'], message: 'Invalid asset: missing Content-Length header' }] }), { status: 400 });
  await assert.rejects(crearVideo({ imagen: 'https://a/b.jpg', prompt: 'p', segundos: 10 }, { env: { VENDIVA_RUNWAY_API_KEY: 'k' }, pedir }), (e) => {
    assert.equal(e.codigo, 'RUNWAY_PETICION');
    assert.match(e.detalle, /HTTP 400, Validation of body failed \[promptImage: Invalid asset: missing Content-Length header\]/);
    return true;
  });
});

test('foto: una foto cuadrada se pone ENTERA en un cuadro vertical, para que el producto no salga recortado ni demasiado cerca', async () => {
  const { fotoVertical, FOTO_VERTICAL } = await import('../server/servicios/mezcla.js');
  const carpeta = carpetaTemporal();
  const medidas = (b) => {
    fs.writeFileSync(path.join(carpeta, 'revisar.jpg'), b);
    return execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(carpeta, 'revisar.jpg')]).toString().trim();
  };
  for (const [tam, formato] of [['800x800', 'jpg'], ['1200x600', 'png'], ['600x900', 'webp']]) {
    const archivo = path.join(carpeta, `foto.${formato}`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${tam}`, '-frames:v', '1', archivo]);
    const vertical = await fotoVertical(fs.readFileSync(archivo));
    assert.equal(tipoDeFoto(vertical), 'image/jpeg', tam);
    assert.equal(medidas(vertical), `${FOTO_VERTICAL.ancho},${FOTO_VERTICAL.alto}`, `${tam} queda en 720 x 1280`);
  }
  assert.equal(await fotoVertical(Buffer.from('no es una foto')), null, 'si no se puede, null (se usa la original)');

  // fotoComoDataUri usa la foto encuadrada; si el encuadre falla, la original.
  const bytes = fs.readFileSync(path.join(carpeta, 'foto.jpg'));
  const pedir = async () => new Response(bytes, { status: 200 });
  const uri = await fotoComoDataUri('https://s.500fd.com/x.jpeg', { pedir, encuadrar: fotoVertical });
  assert.equal(medidas(Buffer.from(uri.split(',')[1], 'base64')), '720,1280');
  assert.equal(await fotoComoDataUri('https://a.b/f.jpg', { pedir, encuadrar: async () => { throw new Error('x'); } }), `data:image/jpeg;base64,${bytes.toString('base64')}`);
});

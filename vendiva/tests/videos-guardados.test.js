// Los videos se guardan en el almacén propio (bucket) en cuanto Runway los termina: así no se
// pierden cuando Runway borra los suyos (24 a 48 h).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso } from './runway-falso.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { crearAlmacenFalso } from './almacen-falso.js';
import { revisarVideos, guardarVideos } from '../server/servicios/videos.js';
import { audio, revisarMp4, videoSinSonido } from './medios.js';

let s;
let rw;
let al;
before(async () => {
  rw = crearRunwayFalso();
  al = crearAlmacenFalso();
  s = await levantar({ ia: crearIaFalsa(), runway: rw, fastmoss: crearFastmossFalso(), almacen: al });
});
after(async () => { await s.cerrar(); });
beforeEach(() => {
  rw.llamadas.length = 0;
  Object.assign(rw.control, { lista: true, fallarFoto: null, fallarCrear: null, fallarCrearEn: null, fallarCrearDesde: null, archivo: null, resultado: 'listo', demoraMs: 0 });
  Object.assign(al.control, { lista: true, fallarSubir: null, fallarBorrar: null });
});

async function conProducto({ plan = 'esencial' } = {}) {
  const c = s.cliente();
  const datos = cuentaNueva();
  const usuariaId = (await c.post('/api/cuenta/registro', datos)).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Cuidado del cabello', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  if (plan !== 'gratis') await s.db.query("update usuarias set plan = $2, periodo_creditos = '2000-01' where id = $1", [usuariaId, plan]);
  const b = (await c.post('/api/buscador', { consulta: 'hair brush' })).json.busqueda;
  const g = await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 });
  return { c, usuariaId, productoId: g.json.productoId, datos };
}
const estado = async (c) => (await c.get('/api/estado')).json.estado;
const contexto = () => ({ db: s.db, runway: rw, almacen: al });

async function videoListo(opciones) {
  const x = await conProducto(opciones);
  const gratis = opciones?.plan === 'gratis';
  await x.c.post(`/api/productos/${x.productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: gratis ? 0 : 20 });
  rw.terminarProcesando('listo');
  await revisarVideos(contexto());
  const v = (await estado(x.c)).videos[x.productoId].corto[0];
  assert.equal(v.estado, 'listo');
  return { ...x, id: v.id };
}
const fila = async (id) => (await s.db.query('select archivo_clave, archivo_bytes, archivado_en, archivo_intentos, archivo_falla from videos where id = $1', [id])).rows[0];

test('al quedar listo, el video se guarda en el almacén y la app lo sabe (guardado)', async () => {
  const { c, usuariaId, productoId, id } = await videoListo();
  const antes = (await estado(c)).videos[productoId].corto[0];
  assert.equal(antes.guardado, false, 'todavía no se guardó');
  assert.equal(antes.guardando, true, 'la app sigue revisando hasta que quede guardado');

  assert.equal(await guardarVideos(contexto()), 1);
  const f = await fila(id);
  assert.equal(f.archivo_clave, `videos/${usuariaId}/${id}.mp4`);
  assert.equal(Number(f.archivo_bytes), 10 * 1024);
  assert.ok(f.archivado_en);
  assert.equal(al.archivos.get(f.archivo_clave).tipo, 'video/mp4');
  const despues = (await estado(c)).videos[productoId].corto[0];
  assert.equal(despues.guardado, true);
  assert.equal(despues.guardando, false);

  // Ya guardado: no se vuelve a subir.
  assert.equal(await guardarVideos(contexto()), 0);
});

test('guardado: se ve y se descarga desde el almacén aunque Runway ya lo haya borrado', async () => {
  const { c, productoId, id } = await videoListo();
  const tarea = (await s.db.query('select tarea_id from videos where id = $1', [id])).rows[0].tarea_id;
  await guardarVideos(contexto());
  rw.borrarTarea(tarea);
  rw.llamadas.length = 0;

  const ver = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
  assert.equal(ver.status, 200);
  assert.equal(ver.headers.get('content-type'), 'video/mp4');
  assert.equal(ver.headers.get('accept-ranges'), 'bytes');
  assert.equal((await ver.arrayBuffer()).byteLength, 10 * 1024);

  const parte = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie, range: 'bytes=100-199' } });
  assert.equal(parte.status, 206);
  assert.equal(parte.headers.get('content-range'), `bytes 100-199/${10 * 1024}`);
  assert.equal((await parte.arrayBuffer()).byteLength, 100);

  const fuera = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie, range: 'bytes=999999-' } });
  assert.equal(fuera.status, 416);
  await fuera.arrayBuffer();

  await c.post(`/api/videos/${id}/revision`, { igual: true }); // paso 3: el producto se ve igual
  await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true }); // paso 2: las dos casillas
  const d = await fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
  assert.equal(d.status, 200);
  assert.match(d.headers.get('content-disposition'), /-video-corto-1\.mp4"$/);
  assert.equal((await d.arrayBuffer()).byteLength, 10 * 1024);
  assert.deepEqual(rw.llamadas, [], 'no se le pidió nada a Runway');

  let descargado = false;
  for (let i = 0; i < 20 && !descargado; i++) {
    descargado = (await estado(c)).videos[productoId].corto[0].descargado;
    if (!descargado) await new Promise((ok) => setTimeout(ok, 25));
  }
  assert.equal(descargado, true);
});

test('Gratis (2 clips): se guarda UN solo archivo ya unido', async () => {
  rw.control.archivo = videoSinSonido(2);
  try {
    const { c, usuariaId, id } = await videoListo({ plan: 'gratis' });
    assert.equal(await guardarVideos(contexto()), 1);
    const guardado = al.archivos.get(`videos/${usuariaId}/${id}.mp4`);
    const visto = revisarMp4(guardado.bytes);
    assert.ok(Math.abs(visto.duracion - 4) < 0.3, `los 2 clips unidos: ${visto.duracion} s`);

    rw.vencerEnlaces();
    rw.llamadas.length = 0;
    const ver = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
    assert.equal(ver.status, 200);
    assert.equal(Buffer.compare(Buffer.from(await ver.arrayBuffer()), guardado.bytes), 0);
    assert.deepEqual(rw.llamadas, []);
  } finally {
    rw.control.archivo = null;
  }
});

test('guardado y con voz: la descarga junta la voz con el video guardado (sin pedir nada a Runway)', async () => {
  rw.control.archivo = videoSinSonido(2);
  try {
    const { c, id } = await videoListo({ plan: 'gratis' });
    await guardarVideos(contexto());
    const grabar = await fetch(`${s.base}/api/videos/${id}/voz-real`, {
      method: 'POST',
      headers: { cookie: c.cookie, 'x-vendiva': '1', 'content-type': 'audio/webm;codecs=opus' },
      body: audio(1, 'webm'),
    });
    assert.equal(grabar.status, 201);
    await grabar.arrayBuffer();
    await c.post(`/api/videos/${id}/revision`, { igual: true }); // paso 3: el producto se ve igual
    await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true }); // paso 2: las dos casillas
    rw.vencerEnlaces();
    rw.llamadas.length = 0;
    const d = await fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
    assert.equal(d.status, 200);
    assert.match(d.headers.get('content-disposition'), /-con-voz\.mp4"$/);
    const final = revisarMp4(Buffer.from(await d.arrayBuffer()));
    assert.deepEqual(final.tiposDeStream.sort(), ['audio', 'video']);
    assert.ok(Math.abs(final.duracion - 4) < 0.3, `dura lo mismo que el video: ${final.duracion}`);
    assert.deepEqual(rw.llamadas, []);
  } finally {
    rw.control.archivo = null;
  }
});

test('si subir falla, se reintenta (hasta 5 veces); si Runway ya lo borró, se anota y no se insiste', async () => {
  const a = await videoListo();
  al.control.fallarSubir = new Error('bucket caído');
  assert.equal(await guardarVideos(contexto()), 0);
  assert.equal((await fila(a.id)).archivo_intentos, 1);
  assert.equal((await fila(a.id)).archivo_clave, null);
  // Mientras tanto se sigue viendo desde Runway.
  const ver = await fetch(`${s.base}/api/videos/${a.id}/ver`, { headers: { cookie: a.c.cookie }, redirect: 'manual' });
  assert.equal(ver.status, 302);

  al.control.fallarSubir = null;
  assert.equal(await guardarVideos(contexto()), 1);
  assert.ok((await fila(a.id)).archivo_clave);

  const b = await videoListo();
  const tarea = (await s.db.query('select tarea_id from videos where id = $1', [b.id])).rows[0].tarea_id;
  rw.borrarTarea(tarea);
  assert.equal(await guardarVideos(contexto()), 0);
  assert.equal((await fila(b.id)).archivo_falla, 'Runway ya lo había borrado');
  assert.equal(await guardarVideos(contexto()), 0, 'no se vuelve a intentar');
});

test('sin almacén conectado no se guarda nada y todo sigue como antes (Runway)', async () => {
  const { c, id } = await videoListo();
  al.control.lista = false;
  assert.equal((await estado(c)).videos[Object.keys((await estado(c)).videos)[0]].corto[0].guardando, false, 'sin almacén no hay nada que esperar');
  assert.equal(await guardarVideos(contexto()), 0);
  assert.equal((await fila(id)).archivo_clave, null);
  const ver = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
  assert.equal(ver.status, 302);
});

test('otra cuenta no puede ver ni descargar un video guardado', async () => {
  const { id } = await videoListo();
  await guardarVideos(contexto());
  const otra = (await conProducto()).c;
  const ver = await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: otra.cookie }, redirect: 'manual' });
  assert.equal(ver.status, 404);
  const d = await fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: otra.cookie } });
  assert.equal(d.status, 404);
});

test('al borrar la cuenta se borran sus videos del almacén (y los de otras cuentas no)', async () => {
  const una = await videoListo();
  const otra = await videoListo();
  await guardarVideos(contexto());
  assert.ok(al.archivos.has(`videos/${una.usuariaId}/${una.id}.mp4`));

  const r = await una.c.post('/api/cuenta/borrar', { contrasena: una.datos.contrasena });
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.equal([...al.archivos.keys()].filter((k) => k.startsWith(`videos/${una.usuariaId}/`)).length, 0);
  assert.ok(al.archivos.has(`videos/${otra.usuariaId}/${otra.id}.mp4`));
});

test('si el almacén falla al borrar la cuenta, la cuenta se borra igual', async () => {
  const una = await videoListo();
  await guardarVideos(contexto());
  const original = al.borrarPrefijo;
  al.borrarPrefijo = async () => { throw new Error('bucket caído'); };
  try {
    const r = await una.c.post('/api/cuenta/borrar', { contrasena: una.datos.contrasena });
    assert.equal(r.estado, 200);
    assert.equal((await s.db.query('select count(*)::int as n from usuarias where id = $1', [una.usuariaId])).rows[0].n, 0);
  } finally {
    al.borrarPrefijo = original;
  }
});

test('después de 5 fallas al guardar, la app deja de esperar (y el video se sigue viendo desde Runway)', async () => {
  const { c, productoId, id } = await videoListo();
  al.control.fallarSubir = new Error('bucket caído');
  for (let i = 0; i < 6; i++) await guardarVideos(contexto());
  al.control.fallarSubir = null;
  assert.equal((await fila(id)).archivo_intentos, 5);
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.guardado, false);
  assert.equal(v.guardando, false);
  assert.equal(await guardarVideos(contexto()), 0, 'no se insiste más');
});

// Paso 3 del plan de TikTok: si dijo que el producto se ve distinto, el video ya no se ve ni se
// guarda, y la copia del almacén se borra.
const verVideo = (c, id) => fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });

test('producto distinto: /ver ya no lo entrega y se borra la copia guardada', async () => {
  const { c, productoId, id } = await videoListo();
  await guardarVideos(contexto());
  const clave = (await fila(id)).archivo_clave;
  assert.ok(clave && al.archivos.has(clave), 'estaba guardado');
  assert.equal((await c.post(`/api/videos/${id}/revision`, { igual: false })).estado, 200);
  assert.equal(al.archivos.has(clave), false, 'se borró del almacén');
  assert.equal((await fila(id)).archivo_clave, null);
  assert.equal((await estado(c)).videos[productoId].corto[0].guardado, false);
  const ver = await verVideo(c, id);
  assert.equal(ver.status, 409);
  assert.equal((await ver.json()).error.codigo, 'PRODUCTO_DISTINTO');
  // Tampoco se vuelve a guardar.
  assert.equal(await guardarVideos(contexto()), 0);
  assert.equal((await fila(id)).archivo_clave, null);
});

test('producto distinto: si el almacén no deja borrar, la respuesta igual se guarda y el video no se entrega', async () => {
  const { c, id } = await videoListo();
  await guardarVideos(contexto());
  const clave = (await fila(id)).archivo_clave;
  al.control.fallarBorrar = new Error('almacén caído');
  const r = await c.post(`/api/videos/${id}/revision`, { igual: false });
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.equal(r.json.creditosDevueltos, 20);
  assert.ok(al.archivos.has(clave), 'la copia quedó en el almacén...');
  assert.equal((await verVideo(c, id)).status, 409, '...pero no se entrega');
  assert.equal((await fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } })).status, 409);
});

test('producto distinto sin almacén conectado: se guarda la respuesta sin fallar y no se ve', async () => {
  const { c, id } = await videoListo();
  al.control.lista = false;
  const r = await c.post(`/api/videos/${id}/revision`, { igual: false });
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.equal((await verVideo(c, id)).status, 409);
});

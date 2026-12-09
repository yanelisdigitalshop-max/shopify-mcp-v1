import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso, errorRunwayOcupado } from './runway-falso.js';
import { ErrorRunway } from '../server/fuentes/runway.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { revisarVideos } from '../server/servicios/videos.js';
import { ErrorIA } from '../server/ia/claude.js';
import { revisarMp4, videoSinSonido } from './medios.js';

let s;
let ia;
let rw;
let fm;
let iaRespuesta = null;
before(async () => {
  ia = crearIaFalsa({ responder: (n, pedido) => iaRespuesta?.(n, pedido) });
  rw = crearRunwayFalso();
  fm = crearFastmossFalso();
  s = await levantar({ ia, runway: rw, fastmoss: fm });
});
after(async () => { await s.cerrar(); });
beforeEach(() => {
  ia.llamadas.length = 0;
  rw.llamadas.length = 0;
  iaRespuesta = null;
  rw.fotos.length = 0;
  Object.assign(rw.control, { lista: true, fallarFoto: null, fallarCrear: null, fallarCrearEn: null, fallarCrearDesde: null, archivo: null, resultado: 'listo', demoraMs: 0 });
});

/** Cuenta con un producto guardado desde el buscador (trae la foto de FastMoss). */
async function conProducto({ plan = 'gratis' } = {}) {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Cuidado del cabello', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  if (plan !== 'gratis') await s.db.query("update usuarias set plan = $2, periodo_creditos = '2000-01' where id = $1", [usuariaId, plan]);
  const b = (await c.post('/api/buscador', { consulta: 'hair brush' })).json.busqueda;
  const g = await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 });
  return { c, usuariaId, productoId: g.json.productoId };
}
const estado = async (c) => (await c.get('/api/estado')).json.estado;
const crear = (c, productoId, cuerpo) => c.post(`/api/productos/${productoId}/videos`, cuerpo);
const movimientos = async (usuariaId) =>
  (await s.db.query("select bolsa, cantidad, motivo from movimientos_creditos where usuaria_id = $1 and motivo not in ('alta', 'renovacion') order by creado_en, bolsa", [usuariaId])).rows;

test('el producto guardado desde el buscador trae su foto (la de FastMoss)', async () => {
  const { c, productoId } = await conProducto();
  const p = (await estado(c)).productos.find((x) => x.id === productoId);
  assert.equal(p.imagen, 'https://s.500fd.com/tt_product/foto0.jpeg');
});

test('Gratis: el video gratis es de 20 s (2 clips de 10 s), con aviso confirmado; no gasta créditos', async () => {
  const { c, usuariaId, productoId } = await conProducto();
  let e = await estado(c);
  assert.deepEqual(e.creditos.videoGratis, { incluido: true, disponible: true, segundos: 20 });
  assert.equal(e.creditos.video.total, 0);

  // Sin confirmar no se crea (aunque sea gratis).
  const sin = await crear(c, productoId, { tipo: 'corto', indice: 1 });
  assert.equal(sin.estado, 409);
  assert.deepEqual(sin.json.error.datos, { costo: 0, gratis: true });
  assert.equal(rw.llamadas.length, 0);

  const llamadasIA = ia.llamadas.length;
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  assert.equal(r.json.video.gratis, true);
  assert.equal(r.json.video.estado, 'procesando');
  assert.equal(r.json.video.duracion, 20);
  assert.equal(r.json.video.clips, 2);
  assert.equal(r.json.video.motor, 'Runway');
  assert.equal(r.json.estado.creditos.total, 30, 'los 30 de texto intactos');
  assert.equal(r.json.estado.creditos.videoGratis.disponible, false);
  assert.deepEqual(await movimientos(usuariaId), [], 'ningún crédito se movió');

  // Dos clips de 10 s en Runway, desde la foto (bajada una vez y mandada como data URI).
  const crearLl = rw.llamadas.filter((l) => l.tipo === 'crear');
  assert.equal(crearLl.length, 2);
  assert.deepEqual(rw.fotos, ['https://s.500fd.com/tt_product/foto0.jpeg'], 'la foto se baja una sola vez');
  for (const l of crearLl) {
    assert.equal(l.segundos, 10);
    assert.equal(l.imagen, `data:image/jpeg;base64,${Buffer.from('foto de https://s.500fd.com/tt_product/foto0.jpeg').toString('base64')}`);
    assert.match(l.prompt, /the whole product stands alone and perfectly still/, 'cada clip lleva el cierre fijo');
    assert.ok(l.prompt.length <= 1000);
  }

  // Claude escribió un plan por clip: cada uno con su papel, su prompt, su guion y su gancho.
  const pedidos = ia.llamadas.slice(llamadasIA).map((x) => x.pedido);
  assert.equal(pedidos.length, 2);
  assert.match(pedidos[0], /Este video de 20 segundos se hace con 2 clips de 10 segundos/);
  assert.match(pedidos[0], /Es el CLIP 1 de 2 \(segundos 0 a 10 del video\)/);
  assert.match(pedidos[1], /Es el CLIP 2 de 2 \(segundos 10 a 20 del video\)/);
  assert.match(pedidos[1], /Así es el clip 1/, 'el clip 2 conoce al clip 1 para seguir la historia');
  for (const p of pedidos) {
    assert.match(p, /SOLO EL PRODUCTO en pantalla: sin manos, sin personas, sin caras, sin avatar/);
    assert.match(p, /NADA de abrir el frasco/);
    assert.match(p, /"gancho"/);
  }

  // Un solo guion de 20 s: los tiempos del clip 2 van de 10 a 20 s; un gancho por parte.
  const fila = (await s.db.query('select guion, clips, prompt from videos where id = $1', [r.json.video.id])).rows[0];
  assert.deepEqual(fila.guion.sinCamara.map((x) => x.tiempo), ['0-5 s', '5-10 s', '10-15 s', '15-20 s']);
  assert.deepEqual(fila.guion.partes.map((x) => [x.numero, x.gancho]), [[1, '¿Sigues usando la plancha?'], [2, '¿Sigues usando la plancha?']]);
  assert.equal(fila.clips.length, 2);
  assert.match(fila.prompt, /^Clip 1 \(0-10 s\): .*\n\nClip 2 \(10-20 s\): /s);
});

test('Gratis: el video de 20 s queda listo cuando terminan los 2 clips, y se ve y se descarga como UNO solo', async () => {
  const { c, productoId } = await conProducto();
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  const { clips } = (await s.db.query('select clips from videos where id = $1', [r.json.video.id])).rows[0];

  rw.terminar(clips[0].tareaId, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  assert.equal((await estado(c)).videos[productoId].corto[0].estado, 'procesando', 'falta el clip 2');

  rw.terminar(clips[1].tareaId, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.estado, 'listo');
  assert.equal(v.duracion, 20);
  assert.equal(v.clips, 2);
  assert.deepEqual(v.guion.partes.map((x) => x.numero), [1, 2]);

  // Clips reales de 2 s (en vez de 10, para ir rápido): unidos dan un solo video del doble.
  rw.control.archivo = videoSinSonido(2);
  try {
    const ver = await fetch(`${s.base}/api/videos/${v.id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
    assert.equal(ver.status, 200, 'no redirige a Runway: se sirve ya unido');
    assert.equal(ver.headers.get('content-type'), 'video/mp4');
    const visto = revisarMp4(Buffer.from(await ver.arrayBuffer()));
    assert.deepEqual(visto.tiposDeStream, ['video']);
    assert.ok(Math.abs(visto.duracion - 4) < 0.3, `un solo video con los 2 clips: ${visto.duracion} s`);

    // Se puede adelantar (pedidos por partes).
    const parte = await fetch(`${s.base}/api/videos/${v.id}/ver`, { headers: { cookie: c.cookie, range: 'bytes=0-99' } });
    assert.equal(parte.status, 206);

    await c.post(`/api/videos/${v.id}/revision`, { igual: true }); // paso 3: el producto se ve igual
    await c.post(`/api/videos/${v.id}/etiquetas-ia`, { ia: true, comercial: true }); // paso 2: las dos casillas
    const d = await fetch(`${s.base}/api/videos/${v.id}/descargar`, { headers: { cookie: c.cookie } });
    assert.equal(d.status, 200);
    assert.match(d.headers.get('content-disposition'), /-video-corto-1\.mp4"$/);
    const bajado = revisarMp4(Buffer.from(await d.arrayBuffer()));
    assert.ok(Math.abs(bajado.duracion - 4) < 0.3, `descarga de un solo archivo: ${bajado.duracion} s`);
  } finally {
    rw.control.archivo = null;
  }
});

test('Gratis: si uno de los 2 clips falla, se cancela el otro y el video gratis vuelve', async () => {
  const { c, productoId } = await conProducto();
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  const { clips } = (await s.db.query('select clips from videos where id = $1', [r.json.video.id])).rows[0];
  rw.llamadas.length = 0;
  rw.terminar(clips[0].tareaId, 'fallido');
  await revisarVideos({ db: s.db, runway: rw });
  const e = await estado(c);
  assert.equal(e.videos[productoId].corto[0].estado, 'fallido');
  assert.equal(e.creditos.videoGratis.disponible, true);
  assert.ok(rw.llamadas.some((l) => l.tipo === 'cancelar' && l.id === clips[1].tareaId), 'se canceló el clip 2');
});

test('Gratis: si Runway está ocupado al pedir el clip 2, espera y lo pide una vez más (y el video sale)', async () => {
  const { c, productoId } = await conProducto();
  rw.control.fallarCrear = errorRunwayOcupado();
  rw.control.fallarCrearEn = 2; // solo la 2.ª llamada falla
  try {
    const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
    assert.equal(r.estado, 201, JSON.stringify(r.json));
    assert.equal(r.json.video.clips, 2);
  } finally {
    rw.control.fallarCrearEn = null;
  }
  assert.equal(rw.llamadas.filter((l) => l.tipo === 'crear').length, 3, 'clip 1, clip 2 (ocupado) y clip 2 otra vez');
  assert.equal(rw.llamadas.filter((l) => l.tipo === 'cancelar').length, 0);
});

test('Gratis: si Runway acepta el clip 1 y el clip 2 sigue fallando, se cancela el 1 y no se cobra', async () => {
  const { c, usuariaId, productoId } = await conProducto();
  await s.db.query('update usuarias set video_gratis_usado = true, creditos_paquete = 40 where id = $1', [usuariaId]);
  rw.control.fallarCrear = errorRunwayOcupado();
  rw.control.fallarCrearDesde = 2; // la 2.ª y el reintento fallan
  try {
    const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 40 });
    assert.equal(r.estado, 503);
    assert.match(r.json.error.mensaje, /No se gastó ningún crédito/);
  } finally {
    rw.control.fallarCrearDesde = null;
  }
  assert.equal(rw.llamadas.filter((l) => l.tipo === 'crear').length, 3, 'un solo reintento');
  const primera = rw.llamadas.find((l) => l.tipo === 'crear');
  assert.ok(primera);
  assert.ok(rw.llamadas.some((l) => l.tipo === 'cancelar'), 'se canceló el clip que sí se pidió');
  const e = await estado(c);
  assert.equal(e.creditos.video.total, 40, 'se devolvieron los 40');
  assert.equal(e.videos[productoId].corto[0].estado, 'fallido');
});

test('el video se termina en segundo plano: ella puede salir y lo encuentra listo', async () => {
  // Plan de pago: video de 10 s, 1 clip.
  const { c, productoId } = await conProducto({ plan: 'esencial' });
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal(r.json.video.duracion, 10);
  assert.equal(r.json.video.clips, 1);
  const tarea = [...rw.tareas.keys()].at(-1);

  await revisarVideos({ db: s.db, runway: rw });
  assert.equal((await estado(c)).videos[productoId].corto[0].estado, 'procesando', 'Runway todavía no termina');

  rw.terminar(tarea, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.id, r.json.video.id);
  assert.equal(v.estado, 'listo');
  assert.ok(v.guion.conCamara.length && v.guion.sinCamara.length, 'trae el guion en los dos modos');
  assert.equal(v.titulo, 'El cepillo en uso');
  assert.ok(!('url' in v) && !('video_url' in v), 'el enlace de Runway no se manda: se pide fresco al ver');

  // Ver: lleva al enlace de Runway.
  const ver = await fetch(`${s.base}/api/videos/${v.id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
  assert.equal(ver.status, 302);
  assert.match(ver.headers.get('location'), /^https:\/\/dnznrvs05pmza\.cloudfront\.net\/video-\d+\.mp4/);
});

test('el enlace vence en 24 a 48 h: al verlo después de 20 h se pide uno nuevo a Runway', async () => {
  s.ponerFecha(new Date('2026-11-25T15:00:00Z'));
  try {
    const { c, productoId } = await conProducto({ plan: 'esencial' });
    await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
    const tarea = [...rw.tareas.keys()].at(-1);
    rw.terminar(tarea);
    await revisarVideos({ db: s.db, runway: rw, reloj: () => new Date('2026-11-25T15:02:00Z') });
    const id = (await estado(c)).videos[productoId].corto[0].id;
    const ver = async () => (await fetch(`${s.base}/api/videos/${id}/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' })).headers.get('location');

    const primero = await ver();
    rw.llamadas.length = 0;
    assert.equal(await ver(), primero, 'recién hecho: el mismo enlace, sin llamar a Runway');
    assert.equal(rw.llamadas.length, 0);

    s.ponerFecha(new Date('2026-11-26T12:00:00Z'));
    const nuevo = await ver();
    assert.notEqual(nuevo, primero, 'pasadas 20 h: enlace nuevo');
    assert.deepEqual(rw.llamadas.map((l) => l.tipo), ['consultar']);
  } finally {
    s.ponerFecha(null);
  }
});

test('Gratis: después del video gratis, crear videos gasta créditos de video; sin ellos, frena', async () => {
  const { c, usuariaId, productoId } = await conProducto();
  await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });

  rw.llamadas.length = 0;
  const otraGratis = await crear(c, productoId, { tipo: 'corto', indice: 2, costoAceptado: 0 });
  assert.equal(otraGratis.estado, 409, 'el gratis ya se usó: ahora cuesta 40 (20 s, el doble que uno de 10 s)');
  assert.deepEqual(otraGratis.json.error.datos, { costo: 40, gratis: false });
  assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 2, costoAceptado: 20 })).estado, 409, 'el precio de 10 s ya no vale en Gratis');

  const sinCreditos = await crear(c, productoId, { tipo: 'corto', indice: 2, costoAceptado: 40 });
  assert.equal(sinCreditos.estado, 402);
  assert.equal(sinCreditos.json.error.codigo, 'CREDITOS_INSUFICIENTES');
  assert.match(sinCreditos.json.error.mensaje, /No te alcanzan los créditos de video/);
  assert.equal(rw.llamadas.length, 0, 'Runway no se llamó');
  assert.equal((await estado(c)).creditos.total, 30, 'los créditos de texto no pagan video');

  // Con un paquete (de video) sí.
  await s.db.query('update usuarias set creditos_paquete = 45 where id = $1', [usuariaId]);
  const conPaquete = await crear(c, productoId, { tipo: 'corto', indice: 2, costoAceptado: 40 });
  assert.equal(conPaquete.estado, 201);
  assert.equal(conPaquete.json.video.duracion, 20);
  assert.equal(conPaquete.json.video.clips, 2);
  assert.equal(conPaquete.json.estado.creditos.video.total, 5);
  assert.equal(conPaquete.json.estado.creditos.total, 30);
  assert.deepEqual(await movimientos(usuariaId), [{ bolsa: 'paquete', cantidad: -40, motivo: 'video_corto' }]);

  // El video desde la foto sigue siendo de 10 s (1 clip) y 20 créditos, también en Gratis.
  await s.db.query('update usuarias set creditos_paquete = 20 where id = $1', [usuariaId]);
  const foto = await crear(c, productoId, { tipo: 'desde_foto', indice: 1, costoAceptado: 20 });
  assert.equal(foto.estado, 201);
  assert.equal(foto.json.video.duracion, 10);
  assert.equal(foto.json.video.clips, 1);
});

test('el video gratis es solo uno al mes y solo video corto; vuelve el día 1', async () => {
  s.ponerFecha(new Date('2026-11-20T15:00:00Z'));
  try {
    const { c, productoId } = await conProducto();
    const desdeFoto = await crear(c, productoId, { tipo: 'desde_foto', indice: 1, costoAceptado: 0 });
    assert.equal(desdeFoto.estado, 409, 'el video desde foto no entra en el gratis');
    assert.deepEqual(desdeFoto.json.error.datos, { costo: 20, gratis: false });
    assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 })).estado, 201);
    assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 3, costoAceptado: 0 })).estado, 409);

    s.ponerFecha(new Date('2026-12-01T14:00:00Z'));
    assert.equal((await estado(c)).creditos.videoGratis.disponible, true);
    assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 3, costoAceptado: 0 })).estado, 201);
  } finally {
    s.ponerFecha(null);
  }
});

test('planes de pago: 20 créditos de video cada uno; sin video gratis; frena en cero', async () => {
  const { c, usuariaId, productoId } = await conProducto({ plan: 'esencial' });
  let e = await estado(c);
  assert.equal(e.creditos.video.total, 100);
  assert.equal(e.creditos.total, 100);
  assert.equal(e.creditos.videoGratis.incluido, false);

  assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 })).estado, 409, 'en pago no hay video gratis');
  for (const [tipo, indice] of [['corto', 1], ['corto', 2], ['corto', 3], ['desde_foto', 1], ['desde_foto', 2]]) {
    const r = await crear(c, productoId, { tipo, indice, costoAceptado: 20 });
    assert.equal(r.estado, 201, `${tipo} ${indice}`);
  }
  e = await estado(c);
  assert.equal(e.creditos.video.total, 0);
  assert.equal(e.creditos.total, 100, 'el texto no se tocó');
  const sexto = await crear(c, productoId, { tipo: 'desde_foto', indice: 3, costoAceptado: 20 });
  assert.equal(sexto.estado, 402, 'video frena en cero también en pago');
  assert.equal(rw.llamadas.filter((l) => l.tipo === 'crear').length, 5);
  assert.equal((await movimientos(usuariaId)).reduce((n, m) => n + m.cantidad, 0), -100);
});

test('si no se puede bajar la foto del producto, no se llama a Claude ni a Runway y el video gratis sigue disponible', async () => {
  const { c, usuariaId, productoId } = await conProducto();
  rw.control.fallarFoto = new ErrorRunway('RUNWAY_FOTO', 'La foto del producto no está en un formato que acepte el servicio de video (JPG, PNG o WebP).', { detalle: 'foto de tipo image/gif' });
  const llamadasIA = ia.llamadas.length;
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  assert.equal(r.estado, 422);
  assert.equal(r.json.error.codigo, 'RUNWAY_FOTO');
  assert.equal(r.json.error.mensaje, 'La foto del producto no está en un formato que acepte el servicio de video (JPG, PNG o WebP). Tu video gratis del mes sigue disponible.');
  assert.equal(ia.llamadas.length, llamadasIA, 'no se gastó en Claude');
  assert.equal(rw.llamadas.filter((x) => x.tipo === 'crear').length, 0, 'ni en Runway');
  const e = await estado(c);
  assert.equal(e.creditos.videoGratis.disponible, true);
  assert.deepEqual(await movimientos(usuariaId), []);

  // Si fue un corte de red al bajarla, se puede reintentar (503).
  rw.control.fallarFoto = new ErrorRunway('RUNWAY_FOTO', 'No pudimos descargar la foto del producto. Intenta de nuevo en un momento.', { reintentable: true });
  const r2 = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  assert.equal(r2.estado, 503);
  assert.equal((await estado(c)).creditos.videoGratis.disponible, true);
});

test('si Runway falla al crear, no se cobra: vuelve el crédito o el video gratis', async () => {
  const { c, usuariaId, productoId } = await conProducto({ plan: 'pro' });
  rw.control.fallarCrear = errorRunwayOcupado();
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal(r.estado, 503);
  assert.match(r.json.error.mensaje, /No se gastó ningún crédito/);
  const e = await estado(c);
  assert.equal(e.creditos.video.total, 1000);
  assert.equal(e.videos[productoId].corto[0].estado, 'fallido');
  assert.equal(e.videos[productoId].corto[0].creditosCobrados, 0);
  assert.equal((await movimientos(usuariaId)).reduce((n, m) => n + m.cantidad, 0), 0);

  const gratis = await conProducto();
  const g = await crear(gratis.c, gratis.productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  assert.equal(g.estado, 503);
  assert.match(g.json.error.mensaje, /Tu video gratis del mes sigue disponible/);
  assert.equal((await estado(gratis.c)).creditos.videoGratis.disponible, true);
});

test('si la IA no puede escribir el plan del video, tampoco se cobra ni se llama a Runway', async () => {
  const { c, productoId } = await conProducto({ plan: 'pro' });
  iaRespuesta = () => new ErrorIA('IA_OCUPADA', 'Ocupada.', { reintentable: true });
  const r = await crear(c, productoId, { tipo: 'desde_foto', indice: 2, costoAceptado: 20 });
  assert.equal(r.estado, 503);
  assert.equal(rw.llamadas.length, 0);
  assert.equal((await estado(c)).creditos.video.total, 1000);
});

test('si Runway falla después (al procesar), se devuelve todo una sola vez', async () => {
  const { c, usuariaId, productoId } = await conProducto({ plan: 'crecimiento' });
  await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal((await estado(c)).creditos.video.total, 280);
  rw.terminar([...rw.tareas.keys()].at(-1), 'fallido');
  await revisarVideos({ db: s.db, runway: rw });
  await revisarVideos({ db: s.db, runway: rw });
  const e = await estado(c);
  assert.equal(e.creditos.video.total, 300, 'se devolvieron los 20');
  assert.equal(e.videos[productoId].corto[0].estado, 'fallido');
  assert.match(e.videos[productoId].corto[0].falla, /Runway no pudo crear/);
  const devoluciones = (await movimientos(usuariaId)).filter((m) => m.motivo === 'devolucion');
  assert.equal(devoluciones.length, 1, 'no se devuelve dos veces');

  // Y puede volver a crearlo.
  assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 })).estado, 201);
});

test('si Runway tarda más de 30 minutos, se cancela y se devuelve', async () => {
  const { c, productoId } = await conProducto();
  await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  const tarea = [...rw.tareas.keys()].at(-1);
  await revisarVideos({ db: s.db, runway: rw, reloj: () => new Date(Date.now() + 31 * 60000) });
  const e = await estado(c);
  assert.equal(e.videos[productoId].corto[0].estado, 'fallido');
  assert.equal(e.creditos.videoGratis.disponible, true, 'el video gratis vuelve');
  assert.ok(rw.llamadas.some((l) => l.tipo === 'cancelar' && l.id === tarea));
});

test('mientras un video se hace, ese lugar no se puede pedir otra vez; y una creación a la vez', async () => {
  const { c, productoId } = await conProducto({ plan: 'pro' });
  assert.equal((await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 })).estado, 201);
  const otra = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal(otra.estado, 409);
  assert.equal(otra.json.error.codigo, 'VIDEO_EN_PROCESO');

  rw.control.demoraMs = 150;
  const rs = await Promise.all([2, 3].map((indice) => crear(c, productoId, { tipo: 'corto', indice, costoAceptado: 20 })));
  assert.deepEqual(rs.map((r) => r.estado).sort(), [201, 409]);
  assert.equal((await estado(c)).creditos.video.total, 960, 'cobró solo los dos que se crearon');
});

test('sin foto, sin llave, de otra cuenta o datos inválidos: no se crea ni se cobra', async () => {
  const { c, productoId } = await conProducto({ plan: 'pro' });
  const manual = (await c.post('/api/productos', { nombre: 'Producto sin foto' })).json.productoId;
  const sinFoto = await crear(c, manual, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal(sinFoto.estado, 422);
  assert.equal(sinFoto.json.error.codigo, 'SIN_FOTO');

  rw.control.lista = false;
  const sinLlave = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  assert.equal(sinLlave.estado, 503);
  assert.equal(sinLlave.json.error.codigo, 'VIDEO_NO_DISPONIBLE');
  rw.control.lista = true;

  const otra = await conProducto({ plan: 'pro' });
  assert.equal((await crear(otra.c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 })).estado, 404);
  for (const cuerpo of [{ tipo: 'largo', indice: 1 }, { tipo: 'corto', indice: 4 }, { tipo: 'corto', indice: 0 }, { tipo: 'corto', indice: 1, extra: 1 }]) {
    assert.equal((await crear(c, productoId, cuerpo)).estado, 400, JSON.stringify(cuerpo));
  }
  assert.equal(rw.llamadas.length, 0);
  assert.equal((await estado(c)).creditos.video.total, 1000);
  assert.equal((await s.cliente().post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1 })).estado, 401);
  const ajeno = await fetch(`${s.base}/api/videos/00000000-0000-4000-8000-000000000000/ver`, { headers: { cookie: c.cookie }, redirect: 'manual' });
  assert.equal(ajeno.status, 404);
});

// ── GIFs (créditos de texto) ───────────────────────────────────────────────────

test('3 GIFs: 9 créditos de TEXTO, con aviso confirmado', async () => {
  const { c, usuariaId, productoId } = await conProducto();
  const sin = await c.post(`/api/productos/${productoId}/gifs`, {});
  assert.equal(sin.estado, 409);
  assert.equal(sin.json.error.datos.costo, 9);

  const r = await c.post(`/api/productos/${productoId}/gifs`, { costoAceptado: 9 });
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  assert.equal(r.json.creacion.contenido.gifs.length, 3);
  for (const g of r.json.creacion.contenido.gifs) assert.ok(g.nombre && g.duracion && g.queSeVe && g.dondeUsarlo);
  assert.equal(r.json.estado.creditos.total, 21);
  assert.equal(r.json.estado.creditos.videoGratis.disponible, true, 'no toca el video gratis');
  assert.deepEqual(await movimientos(usuariaId), [{ bolsa: 'plan', cantidad: -9, motivo: 'gifs' }]);
  assert.match(ia.llamadas.at(-1).pedido, /3 GIFs cortos/);
});

// ── Descargar (advertencia: el enlace de Runway vence) ──────────────────────────

/** Un video gratis ya listo; devuelve su id y su tarea en Runway. */
async function videoListo() {
  // Video de 10 s (1 clip): plan de pago. El de 20 s (2 clips) tiene su propia prueba de descarga.
  const { c, usuariaId, productoId } = await conProducto({ plan: 'esencial' });
  await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  const tarea = (await s.db.query('select tarea_id from videos where usuaria_id = $1', [usuariaId])).rows[0].tarea_id;
  rw.terminar(tarea, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.estado, 'listo');
  return { c, usuariaId, productoId, id: v.id, tarea };
}
// Como la app: primero "el producto se ve igual" (paso 3) y las dos casillas (paso 2), luego la descarga.
const bajar = async (c, id) => {
  await c.post(`/api/videos/${id}/revision`, { igual: true }); // paso 3: el producto se ve igual
  await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true });
  return fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
};

test('descargar: el archivo pasa directo al teléfono y solo entonces queda como descargado', async () => {
  const { c, productoId, id, usuariaId } = await videoListo();
  assert.equal((await estado(c)).videos[productoId].corto[0].descargado, false, 'recién hecho: todavía sin descargar');

  const r = await bajar(c, id);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="vendiva-[a-z0-9-]+-video-corto-1\.mp4"$/);
  assert.equal((await r.arrayBuffer()).byteLength, 10 * 1024);
  // El servidor lo marca al terminar de mandarlo.
  let descargado = false;
  for (let i = 0; i < 20 && !descargado; i++) {
    descargado = (await estado(c)).videos[productoId].corto[0].descargado;
    if (!descargado) await new Promise((ok) => setTimeout(ok, 25));
  }
  assert.equal(descargado, true);
  // No se cobró nada por descargar: solo el video (20 créditos).
  assert.deepEqual(await movimientos(usuariaId), [{ bolsa: 'video_plan', cantidad: -20, motivo: 'video_corto' }]);
});

test('descargar con el enlace vencido: pide uno nuevo a Runway y descarga igual', async () => {
  const { c, id } = await videoListo();
  rw.vencerEnlaces();
  rw.llamadas.length = 0;
  const r = await bajar(c, id);
  assert.equal(r.status, 200);
  await r.arrayBuffer();
  assert.deepEqual(rw.llamadas.map((l) => l.tipo), ['bajar', 'consultar', 'bajar']);
});

test('si Runway ya borró la tarea, el video se perdió: VIDEO_VENCIDO y sigue sin descargar', async () => {
  const { c, productoId, id, tarea } = await videoListo();
  rw.borrarTarea(tarea);
  const r = await bajar(c, id);
  assert.equal(r.status, 410);
  assert.equal((await r.json()).error.codigo, 'VIDEO_VENCIDO');
  assert.equal((await estado(c)).videos[productoId].corto[0].descargado, false);
});

test('descargar: solo sus propios videos y solo con sesión', async () => {
  const { id } = await videoListo();
  const otra = s.cliente();
  await otra.post('/api/cuenta/registro', cuentaNueva());
  assert.equal((await bajar(otra, id)).status, 404);
  assert.equal((await fetch(`${s.base}/api/videos/${id}/descargar`)).status, 401);
  assert.equal((await bajar(otra, 'no-es-un-id')).status, 404);
});

test('unir guiones: corre los tiempos del clip 2; si un tiempo no se entiende, lo marca con +10 s', async () => {
  const { unirGuiones } = await import('../server/servicios/videos.js');
  const plan = (tiempos, gancho) => ({
    titulo: 't', prompt: 'p', textoEnPantalla: '', gancho,
    conCamara: tiempos.map((tiempo) => ({ tiempo, dices: 'd', haces: 'h' })),
    sinCamara: tiempos.map((tiempo) => ({ tiempo, seVe: 'v', seEscucha: 'e' })),
  });
  const { guion } = unirGuiones([plan(['0-3 s', '3–10 s'], 'Uno'), plan(['0-2,5 s', 'al final'], 'Dos')], 10);
  assert.deepEqual(guion.sinCamara.map((x) => x.tiempo), ['0-3 s', '3–10 s', '10-12.5 s', '10 s + al final']);
  assert.deepEqual(guion.partes.map((x) => x.gancho), ['Uno', 'Dos']);
});

test('el video unido se vuelve a armar en un archivo NUEVO (no escribe encima del que se reproduce)', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { c, productoId } = await conProducto();
  const r = await crear(c, productoId, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  rw.terminarProcesando('listo');
  await revisarVideos({ db: s.db, runway: rw });
  rw.control.archivo = videoSinSonido(1);
  try {
    const carpeta = path.join(os.tmpdir(), 'vendiva-videos-unidos');
    const delVideo = () => fs.readdirSync(carpeta).filter((n) => n.startsWith(r.json.video.id));
    assert.equal((await fetch(`${s.base}/api/videos/${r.json.video.id}/ver`, { headers: { cookie: c.cookie } })).status, 200);
    const [primero] = delVideo();
    // Pasan 16 minutos: el armado vencido no se pisa; se crea otro con nombre nuevo.
    const viejo = new Date(Date.now() - 16 * 60000);
    fs.utimesSync(path.join(carpeta, primero), viejo, viejo);
    const ver = await fetch(`${s.base}/api/videos/${r.json.video.id}/ver`, { headers: { cookie: c.cookie } });
    assert.equal(ver.status, 200);
    await ver.arrayBuffer();
    const ahora = delVideo();
    assert.ok(ahora.some((n) => n !== primero), `hay un armado nuevo: ${ahora}`);
  } finally {
    rw.control.archivo = null;
  }
});

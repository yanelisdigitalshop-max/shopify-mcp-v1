// Paso 3 del plan de TikTok (docs/plan-seguridad-tiktok.md): antes de descargar, ella dice si el
// producto se ve igual que el real. "Sí" deja seguir; "No" no descarga y devuelve lo pagado una sola vez.
import crypto from 'node:crypto';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso } from './runway-falso.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { revisarVideos } from '../server/servicios/videos.js';
import { MAX_DEVOLUCIONES_DISTINTO_MES, REVISION_PRODUCTO } from '../shared/datos.js';

let s;
let rw;
before(async () => {
  rw = crearRunwayFalso();
  s = await levantar({ ia: crearIaFalsa(), runway: rw, fastmoss: crearFastmossFalso() });
});
after(async () => {
  await s.cerrar();
});

const estado = async (c) => (await c.get('/api/estado')).json.estado;
const movimientos = async (usuariaId) =>
  (await s.db.query("select bolsa, cantidad, motivo from movimientos_creditos where usuaria_id = $1 and motivo not in ('alta', 'renovacion') order by creado_en, cantidad", [usuariaId])).rows;
const revisar = (c, id, igual) => c.post(`/api/videos/${id}/revision`, { igual });
const bajar = (c, id) => fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
const fila = async (id) => (await s.db.query('select producto_revision, producto_revisado_en, creditos_cobrados from videos where id = $1', [id])).rows[0];

/** Un video listo. plan 'esencial': 10 s y 20 créditos de video; plan 'gratis': el video gratis del mes (20 s). */
async function videoListo({ plan = 'esencial' } = {}) {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  if (plan !== 'gratis') await s.db.query("update usuarias set plan = $2, periodo_creditos = '2000-01' where id = $1", [usuariaId, plan]);
  const b = (await c.post('/api/buscador', { consulta: 'serum' })).json.busqueda;
  const productoId = (await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 })).json.productoId;
  const pedido = await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: plan === 'gratis' ? 0 : 20 });
  assert.equal(pedido.estado, 201, JSON.stringify(pedido.json));
  const tareas = (await s.db.query('select tarea_id, clips from videos where usuaria_id = $1', [usuariaId])).rows[0];
  for (const t of tareas.clips?.length ? tareas.clips.map((x) => x.tareaId) : [tareas.tarea_id]) rw.terminar(t, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.estado, 'listo');
  return { c, usuariaId, productoId, id: v.id };
}

test('la pregunta y los dos botones dicen lo que pide el plan', () => {
  assert.equal(REVISION_PRODUCTO.pregunta, 'Mira el video completo. ¿El producto se ve igual que el real (color, forma, etiqueta, tamaño)?');
  assert.equal(REVISION_PRODUCTO.si, 'Sí, se ve igual');
  assert.equal(REVISION_PRODUCTO.no, 'No, se ve distinto');
  assert.match(REVISION_PRODUCTO.porQue, /según las reglas de TikTok/i);
});

test('sin responder, no se descarga', async () => {
  const { c, productoId, id } = await videoListo();
  assert.equal((await estado(c)).videos[productoId].corto[0].productoRevision, null);
  const r = await bajar(c, id);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error.codigo, 'FALTA_REVISAR_PRODUCTO');
});

test('"Sí, se ve igual" deja seguir: se guarda la respuesta y, con las casillas, se descarga', async () => {
  const { c, usuariaId, productoId, id } = await videoListo();
  const r = await revisar(c, id, true);
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.deepEqual({ revision: r.json.revision, creditos: r.json.creditosDevueltos, gratis: r.json.gratisDevuelto }, { revision: 'igual', creditos: 0, gratis: false });
  assert.equal(r.json.estado.videos[productoId].corto[0].productoRevision, 'igual');
  assert.equal((await fila(id)).producto_revision, 'igual');
  assert.ok((await fila(id)).producto_revisado_en);
  // Falta el paso 2 (las casillas).
  const sinCasillas = await bajar(c, id);
  assert.equal(sinCasillas.status, 409);
  assert.equal((await sinCasillas.json()).error.codigo, 'FALTA_ETIQUETA_IA');
  await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true });
  const d = await bajar(c, id);
  assert.equal(d.status, 200);
  await d.arrayBuffer();
  // Decir que sí no devuelve nada: sigue el cobro de 20.
  assert.deepEqual(await movimientos(usuariaId), [{ bolsa: 'video_plan', cantidad: -20, motivo: 'video_corto' }]);
});

test('"No, se ve distinto": no se descarga y se devuelven los créditos UNA sola vez', async () => {
  const { c, usuariaId, productoId, id } = await videoListo();
  const antes = (await estado(c)).creditos.video.total;
  const r = await revisar(c, id, false);
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.equal(r.json.revision, 'distinto');
  assert.equal(r.json.creditosDevueltos, 20);
  assert.equal(r.json.estado.creditos.video.total, antes + 20);
  assert.equal(r.json.estado.videos[productoId].corto[0].productoRevision, 'distinto');
  assert.deepEqual(await movimientos(usuariaId), [
    { bolsa: 'video_plan', cantidad: -20, motivo: 'video_corto' },
    { bolsa: 'video_plan', cantidad: 20, motivo: 'devolucion_producto_distinto' },
  ]);

  // No se descarga, ni marcando las casillas.
  await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true });
  const d = await bajar(c, id);
  assert.equal(d.status, 409);
  assert.equal((await d.json()).error.codigo, 'PRODUCTO_DISTINTO');

  // Repetir "No" (toque doble) no devuelve otra vez; cambiar a "Sí" no se puede.
  const otraVez = await revisar(c, id, false);
  assert.equal(otraVez.estado, 200);
  assert.equal(otraVez.json.creditosDevueltos, 0);
  const cambiar = await revisar(c, id, true);
  assert.equal(cambiar.estado, 409);
  assert.equal(cambiar.json.error.codigo, 'YA_REVISADO');
  assert.equal((await movimientos(usuariaId)).length, 2, 'una sola devolución');
  assert.equal((await estado(c)).creditos.video.total, antes + 20);
});

test('"No" en el video gratis del mes: vuelve el video gratis (una sola vez) y se puede rehacer gratis', async () => {
  const { c, productoId, id } = await videoListo({ plan: 'gratis' });
  assert.equal((await estado(c)).creditos.videoGratis.disponible, false, 'ya lo usó');
  const r = await revisar(c, id, false);
  assert.equal(r.json.gratisDevuelto, true);
  assert.equal(r.json.creditosDevueltos, 0);
  assert.equal(r.json.estado.creditos.videoGratis.disponible, true);
  assert.equal((await revisar(c, id, false)).json.gratisDevuelto, false, 'la segunda vez no devuelve nada');
  // Rehacer: un video nuevo en el mismo lugar, otra vez con el video gratis.
  const nuevo = await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: 0 });
  assert.equal(nuevo.estado, 201, JSON.stringify(nuevo.json));
  assert.equal(nuevo.json.video.gratis, true);
});

test('si ya lo había descargado antes, decir "No" guarda la respuesta pero no devuelve', async () => {
  const { c, usuariaId, id } = await videoListo();
  await s.db.query('update videos set descargado_en = now() where id = $1', [id]);
  const r = await revisar(c, id, false);
  assert.equal(r.json.creditosDevueltos, 0);
  assert.equal((await fila(id)).producto_revision, 'distinto');
  assert.deepEqual((await movimientos(usuariaId)).map((m) => m.motivo), ['video_corto']);
});

test('solo en sus propios videos, con sesión, y con una respuesta clara', async () => {
  const { c, id } = await videoListo();
  const otra = s.cliente();
  await otra.post('/api/cuenta/registro', cuentaNueva());
  assert.equal((await revisar(otra, id, false)).estado, 404);
  assert.equal((await fila(id)).producto_revision, null, 'otra cuenta no puede responder por ella');
  assert.equal((await c.post(`/api/videos/${id}/revision`, {})).estado, 400);
  assert.equal((await c.post(`/api/videos/${id}/revision`, { igual: 'no' })).estado, 400);
  const sinSesion = await fetch(`${s.base}/api/videos/${id}/revision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-vendiva': '1' },
    body: JSON.stringify({ igual: true }),
  });
  assert.equal(sinSesion.status, 401);
});

// ── Tope: MAX_DEVOLUCIONES_DISTINTO_MES devoluciones por "producto distinto" al mes ──────────

/** Una cuenta (plan esencial, con créditos de sobra) con `n` videos listos del mismo producto. */
async function variosVideos(n) {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  await s.db.query("update usuarias set plan = 'esencial', periodo_creditos = '2000-01' where id = $1", [usuariaId]);
  await estado(c); // se renueva el mes
  await s.db.query('update usuarias set creditos_video_plan = 500 where id = $1', [usuariaId]);
  const b = (await c.post('/api/buscador', { consulta: 'serum' })).json.busqueda;
  const productoId = (await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 })).json.productoId;
  for (let i = 1; i <= n; i++) {
    const p = await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: i, costoAceptado: 20 });
    assert.equal(p.estado, 201, JSON.stringify(p.json));
  }
  rw.terminarProcesando('listo');
  await revisarVideos({ db: s.db, runway: rw });
  const ids = (await estado(c)).videos[productoId].corto.filter(Boolean).map((v) => v.id); // los lugares vacíos vienen en null
  assert.equal(ids.length, n);
  return { c, usuariaId, ids };
}

test(`el tope es ${MAX_DEVOLUCIONES_DISTINTO_MES} al mes: después se guarda la respuesta y no se descarga, pero no se devuelve`, async () => {
  assert.equal(MAX_DEVOLUCIONES_DISTINTO_MES, 2);
  const { c, usuariaId, ids } = await variosVideos(3);
  const [uno, dos, tres] = ids;
  assert.equal((await revisar(c, uno, false)).json.creditosDevueltos, 20);
  assert.equal((await revisar(c, dos, false)).json.creditosDevueltos, 20);
  const antes = (await estado(c)).creditos.video.total;
  const r = await revisar(c, tres, false);
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.deepEqual({ creditos: r.json.creditosDevueltos, gratis: r.json.gratisDevuelto, limite: r.json.limiteAlcanzado }, { creditos: 0, gratis: false, limite: true });
  assert.equal(r.json.estado.creditos.video.total, antes, 'no se devolvió nada');
  assert.equal((await fila(tres)).producto_revision, 'distinto', 'la respuesta sí se guardó');
  const d = await bajar(c, tres);
  assert.equal(d.status, 409);
  assert.equal((await d.json()).error.codigo, 'PRODUCTO_DISTINTO');
  const devueltos = (await movimientos(usuariaId)).filter((m) => m.motivo === 'devolucion_producto_distinto');
  assert.equal(devueltos.length, 2);
  // El mensaje para ella lo explica en palabras simples.
  assert.match(REVISION_PRODUCTO.sinDevolucionLimite, /Este mes ya te devolvimos 2 videos/);
});

test('el tope cuenta también los videos gratis devueltos', async () => {
  const { c, usuariaId, ids } = await variosVideos(2);
  // Este mes ya se le devolvieron: un video gratis y un video pagado (de otra vez).
  await s.db.query(
    "insert into historial (id, usuaria_id, tipo, detalle) values ($1, $2, 'video_producto_distinto', '{\"gratis\": true, \"creditos\": 0}'::jsonb)",
    [crypto.randomUUID(), usuariaId],
  );
  assert.equal((await revisar(c, ids[0], false)).json.creditosDevueltos, 20, 'la segunda devolución del mes sí');
  const r = await revisar(c, ids[1], false);
  assert.equal(r.json.limiteAlcanzado, true);
  assert.equal(r.json.creditosDevueltos, 0);
});

test('el tope también frena el video gratis: no vuelve, y el mes que viene sí cuenta de cero', async () => {
  const { c, usuariaId, id } = await videoListo({ plan: 'gratis' });
  for (let i = 0; i < 2; i++) {
    await s.db.query("insert into movimientos_creditos (id, usuaria_id, bolsa, cantidad, motivo, referencia) values ($1, $2, 'video_plan', 20, 'devolucion_producto_distinto', $3)", [
      crypto.randomUUID(),
      usuariaId,
      crypto.randomUUID(),
    ]);
  }
  const r = await revisar(c, id, false);
  assert.equal(r.json.limiteAlcanzado, true);
  assert.equal(r.json.gratisDevuelto, false);
  assert.equal(r.json.estado.creditos.videoGratis.disponible, false, 'el video gratis no vuelve');

  // Devoluciones del mes pasado no cuentan.
  const otra = await variosVideos(1);
  for (let i = 0; i < 2; i++) {
    await s.db.query(
      "insert into movimientos_creditos (id, usuaria_id, bolsa, cantidad, motivo, referencia, creado_en) values ($1, $2, 'video_plan', 20, 'devolucion_producto_distinto', $3, now() - interval '40 days')",
      [crypto.randomUUID(), otra.usuariaId, crypto.randomUUID()],
    );
  }
  assert.equal((await revisar(otra.c, otra.ids[0], false)).json.creditosDevueltos, 20);
});

test('"Sí, se ve igual" no cuenta para el tope ni lo necesita', async () => {
  const { c, ids } = await variosVideos(3);
  for (const id of ids) assert.equal((await revisar(c, id, true)).json.limiteAlcanzado, false);
});

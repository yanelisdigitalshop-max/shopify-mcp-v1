// Paso 2 del plan de TikTok (docs/plan-seguridad-tiktok.md): ningún video de IA se descarga sin
// marcar una vez las dos casillas (etiqueta «Contenido generado por IA» y aviso de contenido comercial).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso } from './runway-falso.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { revisarVideos } from '../server/servicios/videos.js';
import { CASILLAS_ETIQUETA_IA } from '../shared/datos.js';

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

/** Una cuenta de pago con un video corto de 10 s ya listo. */
async function videoListo() {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  await s.db.query("update usuarias set plan = 'esencial', periodo_creditos = '2000-01' where id = $1", [usuariaId]);
  const b = (await c.post('/api/buscador', { consulta: 'serum' })).json.busqueda;
  const productoId = (await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 })).json.productoId;
  await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: 20 });
  const tarea = (await s.db.query('select tarea_id from videos where usuaria_id = $1', [usuariaId])).rows[0].tarea_id;
  rw.terminar(tarea, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.estado, 'listo');
  // Paso 3 (tiene sus propias pruebas): aquí ya dijo que el producto se ve igual.
  await c.post(`/api/videos/${v.id}/revision`, { igual: true });
  return { c, usuariaId, productoId, id: v.id };
}
const bajar = (c, id) => fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
const aceptar = (c, id, cuerpo = { ia: true, comercial: true }) => c.post(`/api/videos/${id}/etiquetas-ia`, cuerpo);
const aceptadaEn = async (id) => (await s.db.query('select etiquetas_aceptadas_en from videos where id = $1', [id])).rows[0].etiquetas_aceptadas_en;

test('las dos casillas dicen lo que pide el plan', () => {
  assert.deepEqual(
    CASILLAS_ETIQUETA_IA.casillas.map((c) => c.texto),
    ['Al subirlo a TikTok voy a encender «Contenido generado por IA».', 'Voy a encender el aviso de contenido comercial (gano comisión).'],
  );
  assert.match(CASILLAS_ETIQUETA_IA.intro, /según las reglas de TikTok/i);
});

test('sin marcar las casillas, no se descarga (y no queda como descargado)', async () => {
  const { c, productoId, id } = await videoListo();
  assert.equal((await estado(c)).videos[productoId].corto[0].etiquetasAceptadas, false);
  rw.llamadas.length = 0;
  const r = await bajar(c, id);
  assert.equal(r.status, 409);
  const { error } = await r.json();
  assert.equal(error.codigo, 'FALTA_ETIQUETA_IA');
  assert.match(error.mensaje, /marca las dos casillas/);
  assert.deepEqual(rw.llamadas, [], 'ni se le pidió el archivo a Runway');
  assert.equal((await estado(c)).videos[productoId].corto[0].descargado, false);
});

test('con una sola casilla, o sin ninguna, no se acepta', async () => {
  const { c, id } = await videoListo();
  for (const cuerpo of [{ ia: true }, { comercial: true }, { ia: true, comercial: false }, { ia: false, comercial: true }, {}]) {
    const r = await aceptar(c, id, cuerpo);
    assert.equal(r.estado, 400, JSON.stringify(cuerpo));
  }
  assert.equal(await aceptadaEn(id), null);
  assert.equal((await bajar(c, id)).status, 409);
});

test('después de marcar las dos casillas, se descarga', async () => {
  const { c, productoId, id } = await videoListo();
  const a = await aceptar(c, id);
  assert.equal(a.estado, 200);
  assert.equal(a.json.estado.videos[productoId].corto[0].etiquetasAceptadas, true);
  const r = await bajar(c, id);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  await r.arrayBuffer();
});

test('la segunda vez no pregunta: se descarga sin volver a marcar, y la fecha de la primera se queda', async () => {
  const { c, productoId, id } = await videoListo();
  await aceptar(c, id);
  const primera = await aceptadaEn(id);
  assert.ok(primera);
  await (await bajar(c, id)).arrayBuffer();
  const otraVez = await bajar(c, id);
  assert.equal(otraVez.status, 200, 'la segunda descarga no pide las casillas');
  await otraVez.arrayBuffer();
  assert.equal((await estado(c)).videos[productoId].corto[0].etiquetasAceptadas, true);
  // Volver a marcarlas (por ejemplo, desde otro teléfono) no cambia la fecha.
  await aceptar(c, id);
  assert.equal((await aceptadaEn(id)).getTime(), primera.getTime());
});

test('solo en sus propios videos y con sesión', async () => {
  const { id } = await videoListo();
  const otra = s.cliente();
  await otra.post('/api/cuenta/registro', cuentaNueva());
  assert.equal((await aceptar(otra, id)).estado, 404);
  assert.equal(await aceptadaEn(id), null, 'otra cuenta no puede aceptar por ella');
  assert.equal((await bajar(otra, id)).status, 404);
  assert.equal((await aceptar(otra, 'no-es-un-id')).estado, 404);
  const sinSesion = await fetch(`${s.base}/api/videos/${id}/etiquetas-ia`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-vendiva': '1' },
    body: JSON.stringify({ ia: true, comercial: true }),
  });
  assert.equal(sinSesion.status, 401);
});

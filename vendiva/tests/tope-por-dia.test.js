// Paso 5 del plan de TikTok (docs/plan-seguridad-tiktok.md): a lo más MAX_PUBLICACIONES_POR_DIA
// publicaciones programadas el mismo día, contado en la hora de la app (ZONA_HORARIA).
import crypto from 'node:crypto';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { MAX_PUBLICACIONES_POR_DIA, ZONA_HORARIA } from '../shared/datos.js';
import { diaEnZona, mismaHoraEnDias } from '../server/servicios/publicaciones.js';

let s;
before(async () => {
  s = await levantar({ ia: crearIaFalsa(), fastmoss: crearFastmossFalso() });
});
after(async () => {
  await s.cerrar();
});
// Reloj fijo: miércoles 9 dic 2026, 12:00 en Nueva York (17:00 UTC).
beforeEach(() => s.ponerFecha(new Date('2026-12-09T17:00:00Z')));

const MENSAJE = 'Ya tienes 3 publicaciones ese día. Para que TikTok no lo vea como spam, elige otro día.';

/** Cuenta con 3 guiones; `ocupar` llena días con publicaciones (directo en la base). */
async function conGuiones() {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Cuidado del cabello', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  const p = await c.post('/api/productos', { nombre: 'Cepillo alisador', descripcion: 'Alisa sin calor.' });
  const g = await c.post(`/api/productos/${p.json.productoId}/guiones`);
  assert.equal(g.estado, 201);
  const productoId = p.json.productoId;
  const contenido = (await s.db.query('select contenido from creaciones where id = $1', [g.json.creacion.id])).rows[0].contenido;
  /** Publicaciones de otros guiones (de mentira) a esas horas. */
  const ocupar = async (horas, { publicada = false } = {}) => {
    for (const h of horas) {
      const creacion = crypto.randomUUID();
      await s.db.query("insert into creaciones (id, usuaria_id, producto_id, tipo, contenido) values ($1, $2, $3, 'guiones', $4)", [creacion, usuariaId, productoId, contenido]);
      await s.db.query(
        "insert into publicaciones (id, usuaria_id, producto_id, tipo, creacion_id, numero, titulo, programada_para, publicada_en) values ($1, $2, $3, 'guion', $4, 1, 'x', $5, $6)",
        [crypto.randomUUID(), usuariaId, productoId, creacion, h, publicada ? h : null],
      );
    }
  };
  const programar = (numero, para) => c.post('/api/publicaciones', { tipo: 'guion', creacionId: g.json.creacion.id, numero, programadaPara: para });
  return { c, ocupar, programar };
}

test('la constante es 3 y el día se cuenta en la hora de la app', () => {
  assert.equal(MAX_PUBLICACIONES_POR_DIA, 3);
  assert.equal(ZONA_HORARIA, 'America/New_York');
  // 11 dic, 9:00 p. m. en Nueva York ya es 12 dic en UTC: cuenta como 11 dic.
  assert.equal(diaEnZona(new Date('2026-12-12T02:00:00Z')), '2026-12-11');
});

test('la 4.ª del mismo día se rechaza con un mensaje simple y sugiere el siguiente día libre', async () => {
  const { ocupar, programar } = await conGuiones();
  // Viernes 11 dic (Nueva York): 3 ya programadas.
  await ocupar(['2026-12-11T14:00:00Z', '2026-12-11T19:00:00Z', '2026-12-12T01:00:00Z']);
  const r = await programar(1, '2026-12-11T23:30:00Z'); // 11 dic, 6:30 p. m.
  assert.equal(r.estado, 409, JSON.stringify(r.json));
  assert.equal(r.json.error.codigo, 'DIA_LLENO');
  assert.equal(r.json.error.mensaje, MENSAJE);
  assert.equal(r.json.error.datos.dia, '2026-12-11');
  assert.equal(r.json.error.datos.sugerencia, '2026-12-12T23:30:00.000Z', 'el sábado 12, a la misma hora');
  assert.equal((await s.db.query("select count(*)::int as n from publicaciones where programada_para = '2026-12-11T23:30:00Z'")).rows[0].n, 0);

  // Con la sugerencia sí se puede.
  const otra = await programar(1, r.json.error.datos.sugerencia);
  assert.equal(otra.estado, 201, JSON.stringify(otra.json));
});

test('en otro día sí se puede, y la 3.ª del día también', async () => {
  const { ocupar, programar } = await conGuiones();
  await ocupar(['2026-12-11T14:00:00Z', '2026-12-11T19:00:00Z']);
  assert.equal((await programar(1, '2026-12-11T22:00:00Z')).estado, 201, 'la 3.ª del 11 dic');
  assert.equal((await programar(2, '2026-12-11T23:00:00Z')).estado, 409, 'la 4.ª no');
  assert.equal((await programar(2, '2026-12-13T15:00:00Z')).estado, 201, 'el 13 dic sí');
});

test('el tope respeta la zona horaria (Nueva York), no la hora UTC', async () => {
  const { ocupar, programar } = await conGuiones();
  // 3 el viernes 11 dic por la noche en Nueva York (en UTC ya es 12 dic).
  await ocupar(['2026-12-12T01:00:00Z', '2026-12-12T02:00:00Z', '2026-12-12T03:00:00Z']);
  // Sábado 12 dic a las 10:00 a. m. en Nueva York: mismo día UTC, pero otro día para la app. Se puede.
  assert.equal((await programar(1, '2026-12-12T15:00:00Z')).estado, 201);
  // Viernes 11 dic a las 10:00 a. m. en Nueva York: otro día UTC, pero el mismo día para la app. No.
  const r = await programar(2, '2026-12-11T15:00:00Z');
  assert.equal(r.estado, 409);
  assert.equal(r.json.error.datos.dia, '2026-12-11');
});

test('la sugerencia se salta los días que también están llenos', async () => {
  const { ocupar, programar } = await conGuiones();
  await ocupar(['2026-12-11T14:00:00Z', '2026-12-11T15:00:00Z', '2026-12-11T16:00:00Z']);
  await ocupar(['2026-12-12T14:00:00Z', '2026-12-12T15:00:00Z', '2026-12-12T16:00:00Z']);
  const r = await programar(1, '2026-12-11T20:00:00Z');
  assert.equal(r.json.error.datos.sugerencia, '2026-12-13T20:00:00.000Z');
});

test('las ya publicadas de ese día también cuentan', async () => {
  const { ocupar, programar } = await conGuiones();
  s.ponerFecha(new Date('2026-12-11T22:00:00Z'));
  await ocupar(['2026-12-11T14:00:00Z', '2026-12-11T16:00:00Z', '2026-12-11T18:00:00Z'], { publicada: true });
  const r = await programar(1, '2026-12-11T23:00:00Z');
  assert.equal(r.estado, 409);
  assert.equal(r.json.error.codigo, 'DIA_LLENO');
});

test('cambiar la hora: no a un día lleno; dentro del mismo día sí (no se cuenta a sí misma)', async () => {
  const { c, ocupar, programar } = await conGuiones();
  await ocupar(['2026-12-11T14:00:00Z', '2026-12-11T15:00:00Z']);
  const p = await programar(1, '2026-12-11T16:00:00Z');
  assert.equal(p.estado, 201);
  const id = p.json.estado.agenda.pendientes.find((x) => x.numero === 1).id;
  // Otra hora del mismo día: sigue siendo 3.
  assert.equal((await c.patch(`/api/publicaciones/${id}`, { programadaPara: '2026-12-11T22:00:00Z' })).estado, 200);
  // Programar otra vez el mismo guion, en el mismo día: solo cambia la hora.
  assert.equal((await programar(1, '2026-12-11T21:00:00Z')).estado, 200);
  // Mover una del sábado a ese viernes lleno: no.
  const q = await programar(2, '2026-12-12T16:00:00Z');
  const id2 = q.json.estado.agenda.pendientes.find((x) => x.numero === 2).id;
  const mover = await c.patch(`/api/publicaciones/${id2}`, { programadaPara: '2026-12-11T23:00:00Z' });
  assert.equal(mover.estado, 409);
  assert.equal(mover.json.error.codigo, 'DIA_LLENO');
});

test('la misma hora del reloj al día siguiente, aunque cambie el horario de verano', () => {
  // Sábado 31 oct 2026, 7:00 p. m. (horario de verano) → domingo 1 nov, 7:00 p. m. (horario normal).
  assert.equal(mismaHoraEnDias(new Date('2026-10-31T23:00:00Z'), 1).toISOString(), '2026-11-02T00:00:00.000Z');
  assert.equal(mismaHoraEnDias(new Date('2026-12-11T23:30:00Z'), 2).toISOString(), '2026-12-13T23:30:00.000Z');
});

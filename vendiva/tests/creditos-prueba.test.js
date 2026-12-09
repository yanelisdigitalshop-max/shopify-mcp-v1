// Créditos de prueba para la computadora de la dueña: nunca en producción ni en una base lejana.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { leerConfig } from '../server/config.js';
import { CREDITOS_PRUEBA, darCreditosPrueba, motivoParaNegarse } from '../server/scripts/creditos-prueba.js';

let s;
before(async () => { s = await levantar(); });
after(async () => { await s.cerrar(); });

test('se niega en producción y con una base que no está en esta computadora', () => {
  assert.match(motivoParaNegarse(leerConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x@localhost/y' }), { NODE_ENV: 'production' }), /producción/);
  assert.match(motivoParaNegarse(leerConfig({ DATABASE_URL: 'postgres://u:p@db.railway.internal:5432/railway' }), {}), /no está en esta computadora/);
  assert.match(motivoParaNegarse(leerConfig({ DATABASE_URL: 'no-es-una-direccion' }), {}), /no está en esta computadora/);
  assert.equal(motivoParaNegarse(leerConfig({}), {}), null, 'base local en carpeta: sí');
  assert.equal(motivoParaNegarse(leerConfig({ DATABASE_URL: 'postgres://u:p@localhost:5432/vendiva' }), {}), null);
  assert.equal(motivoParaNegarse(leerConfig({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/vendiva' }), {}), null);
});

test('pone 100 de video (de paquete) y 100 de texto, devuelve el video gratis y las voces, y lo anota', async () => {
  const datos = cuentaNueva();
  const c = s.cliente();
  const id = (await c.post('/api/cuenta/registro', datos)).json.estado.usuaria.id;
  await s.db.query('update usuarias set video_gratis_usado = true, voces_ia_mes = 3, creditos_plan = 4 where id = $1', [id]);

  const u = await darCreditosPrueba(s.db, { correo: datos.correo.toUpperCase() });
  assert.equal(u.creditos_plan, 4 + CREDITOS_PRUEBA.texto);
  assert.equal(u.creditos_paquete, CREDITOS_PRUEBA.video);

  const e = (await c.get('/api/estado')).json.estado;
  assert.equal(e.creditos.video.paquete, 100);
  assert.equal(e.creditos.videoGratis.disponible, true);
  assert.equal(e.creditos.vozIA.usadasMes, 0);
  const mov = (await s.db.query("select bolsa, cantidad from movimientos_creditos where usuaria_id = $1 and motivo = 'prueba_local' order by bolsa", [id])).rows;
  assert.deepEqual(mov, [{ bolsa: 'paquete', cantidad: 100 }, { bolsa: 'plan', cantidad: 100 }]);
});

test('sin correo: con una sola cuenta usa esa; con varias pide el correo; con un correo que no existe, lo dice', async () => {
  const u = await darCreditosPrueba(s.db);
  assert.ok(u.correo, 'había una sola cuenta: se usó esa');
  await s.cliente().post('/api/cuenta/registro', cuentaNueva());
  await assert.rejects(darCreditosPrueba(s.db), /Escribe el correo/);
  await assert.rejects(darCreditosPrueba(s.db, { correo: 'nadie@ejemplo.com' }), /No hay ninguna cuenta/);
});

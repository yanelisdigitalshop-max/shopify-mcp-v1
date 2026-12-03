// Parte 8: la cuenta para los revisores de las tiendas.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { levantar } from './ayuda.js';
import { prepararCuentaRevisores } from '../server/scripts/cuenta-revisores.js';
import { OBJETIVOS, objetivoDisponible } from '../shared/datos.js';

let s;
before(async () => { s = await levantar(); });
after(async () => { await s.cerrar(); });

test('cuenta de revisores: plan Pro sin cobro, registro completo y productos de ejemplo; se puede repetir', async () => {
  await assert.rejects(prepararCuentaRevisores(s.db, { correo: 'revision@vendiva.app', contrasena: 'corta', config: s.config }), /al menos 12/);
  await prepararCuentaRevisores(s.db, { correo: 'revision@vendiva.app', contrasena: 'clave-de-revision-1', config: s.config });
  await prepararCuentaRevisores(s.db, { correo: 'revision@vendiva.app', contrasena: 'clave-de-revision-2', config: s.config });

  const c = s.cliente();
  assert.equal((await c.post('/api/cuenta/entrar', { correo: 'revision@vendiva.app', contrasena: 'clave-de-revision-1' })).estado, 401, 'vale la última contraseña');
  const r = await c.post('/api/cuenta/entrar', { correo: 'revision@vendiva.app', contrasena: 'clave-de-revision-2' });
  assert.equal(r.estado, 200);
  const e = r.json.estado;
  assert.equal(e.plan.id, 'pro');
  assert.equal(e.creditos.total, 1000);
  assert.equal(e.creditos.video.total, 1000);
  assert.equal(e.perfil.onboardingCompleto, true);
  assert.equal(e.productos.length, 2, 'no se duplican al repetir');
  assert.ok(e.productos.every((p) => p.nombre.includes('(ejemplo)')));
  assert.equal(e.vitrina.disponible, true);
  assert.equal(e.pagos.suscripcion, null, 'sin suscripción: no hay cobro');

  // Su meta cumple la regla de metas y el revisor ve las 4 disponibles.
  assert.equal(e.perfil.seguidores, 1200);
  assert.equal(e.perfil.objetivo, 'vender_mas');
  for (const o of OBJETIVOS) assert.equal(objetivoDisponible(o.id, e.perfil.seguidores).disponible, true, o.id);
  // Y si el revisor toca algo en Mi cuenta, el servidor acepta guardar su meta tal como está.
  const g = await c.patch('/api/perfil', { objetivo: e.perfil.objetivo });
  assert.equal(g.estado, 200, JSON.stringify(g.json));
});

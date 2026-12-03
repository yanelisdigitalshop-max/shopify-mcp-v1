import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';

let s;
before(async () => { s = await levantar(); });
after(async () => { await s.cerrar(); });

async function conCuenta() {
  const c = s.cliente();
  const datos = cuentaNueva();
  const alta = await c.post('/api/cuenta/registro', datos);
  return { c, datos, estado: alta.json.estado };
}

test('el registro guarda paso a paso y se puede retomar', async () => {
  const { c, datos, estado } = await conCuenta();
  assert.equal(estado.perfil.onboardingPaso, 2);
  assert.equal(estado.perfil.onboardingCompleto, false);

  let r = await c.patch('/api/perfil', { nicho: 'Belleza y cuidado de la piel', seguidores: 340, onboardingPaso: 3 });
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  assert.equal(r.json.estado.perfil.onboardingPaso, 3);

  // Cierra la app a la mitad y vuelve otro día: sigue donde iba.
  await c.post('/api/cuenta/salir');
  r = await c.post('/api/cuenta/entrar', { correo: datos.correo, contrasena: datos.contrasena });
  assert.equal(r.json.estado.perfil.onboardingPaso, 3);
  assert.equal(r.json.estado.perfil.nicho, 'Belleza y cuidado de la piel');
  assert.equal(r.json.estado.perfil.seguidores, 340);
  assert.equal(r.json.estado.perfil.onboardingCompleto, false);

  await c.patch('/api/perfil', { modoGrabacion: 'sin_camara', onboardingPaso: 4 });
  await c.patch('/api/perfil', { objetivo: 'primeros_1000', onboardingPaso: 5 });
  r = await c.patch('/api/perfil', { usuarioTiktok: '@maria.vende', redes: ['instagram', 'tiktok', 'tiktok'], onboardingCompleto: true });
  assert.equal(r.estado, 200, JSON.stringify(r.json));
  const p = r.json.estado.perfil;
  assert.equal(p.onboardingCompleto, true);
  assert.equal(p.modoGrabacion, 'sin_camara');
  assert.equal(p.objetivo, 'primeros_1000');
  assert.equal(p.usuarioTiktok, 'maria.vende', 'se guarda sin @');
  assert.deepEqual(p.redes, ['tiktok', 'instagram'], 'sin repetidos');
});

test('no se puede dar por terminado el registro si faltan datos del negocio', async () => {
  const { c } = await conCuenta();
  const r = await c.patch('/api/perfil', { onboardingCompleto: true });
  assert.equal(r.estado, 400);
  assert.equal(r.json.error.codigo, 'REGISTRO_INCOMPLETO');
  assert.equal((await c.get('/api/estado')).json.estado.perfil.onboardingCompleto, false);
});

test('el nivel cambia según los seguidores que ella escribe', async () => {
  const { c } = await conCuenta();
  const casos = [
    [0, 1, 'Desde cero'], [1, 2, 'Arranque'], [99, 2, 'Arranque'], [100, 3, 'Impulso'], [499, 3, 'Impulso'],
    [500, 4, 'Recta final'], [999, 4, 'Recta final'], [1000, 5, 'Afiliada en el programa piloto'],
    [4999, 5, 'Afiliada en el programa piloto'], [5000, 6, 'Afiliada libre'], [9999, 6, 'Afiliada libre'],
    [10000, 7, 'Creadora en subida'], [49999, 7, 'Creadora en subida'], [50000, 8, 'Creadora destacada'],
    [99999, 8, 'Creadora destacada'], [100000, 9, 'Creadora estrella'], [3200000, 9, 'Creadora estrella'],
  ];
  for (const [seguidores, numero, nombre] of casos) {
    const r = await c.patch('/api/perfil', { seguidores });
    assert.equal(r.estado, 200, `${seguidores}: ${JSON.stringify(r.json)}`);
    assert.equal(r.json.estado.nivel.numero, numero, `${seguidores} seguidores`);
    assert.equal(r.json.estado.nivel.nombre, nombre);
  }
  const techo = (await c.get('/api/estado')).json.estado.nivel;
  assert.equal(techo.siguiente, null, 'Creadora estrella no tiene techo');

  const r = await c.patch('/api/perfil', { seguidores: 940 });
  assert.equal(r.json.estado.nivel.siguiente.nombre, 'Afiliada en el programa piloto');
  assert.equal(r.json.estado.nivel.siguiente.faltan, 60);

  const cambios = r.json.estado.historial.filter((h) => h.tipo === 'seguidores_actualizados');
  assert.ok(cambios.length >= 1, 'cada cambio de seguidores queda en el historial');
  assert.equal(cambios[0].detalle.ahora, 940);
});

test('seguidores y otros datos inválidos se rechazan sin guardar nada', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { seguidores: 120 });
  for (const malo of [-1, 12.5, '300', null, 3_000_000_000]) {
    const r = await c.patch('/api/perfil', { seguidores: malo });
    assert.equal(r.estado, 400, `seguidores=${malo}`);
  }
  assert.equal((await c.patch('/api/perfil', { modoGrabacion: 'avatar' })).estado, 400, 'no existe modo avatar');
  assert.equal((await c.patch('/api/perfil', { objetivo: 'hacerme_rica' })).estado, 400);
  assert.equal((await c.patch('/api/perfil', { redes: ['tiktok', 'snapchat'] })).estado, 400);
  assert.equal((await c.patch('/api/perfil', { usuarioTiktok: 'con espacios' })).estado, 400);
  assert.equal((await c.patch('/api/perfil', { plan: 'pro' })).estado, 400, 'el plan no se cambia desde el perfil');
  assert.equal((await c.patch('/api/perfil', { creditos: 9999 })).estado, 400);

  const e = (await c.get('/api/estado')).json.estado;
  assert.equal(e.perfil.seguidores, 120);
  assert.equal(e.plan.id, 'gratis');
  assert.equal(e.creditos.total, 30);
});

test('puede corregir su nombre, su teléfono y dejar vacío su usuario de TikTok', async () => {
  const { c } = await conCuenta();
  let r = await c.patch('/api/perfil', { nombre: 'María E. Pérez', telefono: '786 555 0199', usuarioTiktok: 'maria' });
  assert.equal(r.json.estado.usuaria.nombre, 'María E. Pérez');
  assert.equal(r.json.estado.usuaria.telefono, '786 555 0199');
  r = await c.patch('/api/perfil', { usuarioTiktok: '' });
  assert.equal(r.json.estado.perfil.usuarioTiktok, null);
});

// ── Regla de metas en el servidor ───────────────────────────────────────────────
// Con menos de 1.000 seguidores solo se guarda "Llegar a mis primeros 1.000 seguidores".

test('metas: con menos de 1.000 seguidores el servidor rechaza las 3 bloqueadas y no guarda nada', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, onboardingPaso: 3 });
  for (const [objetivo, nombre, motivo] of [
    ['vender_mas', 'Vender más', 'Para vender necesitas estar en TikTok Shop.'],
    ['programa_piloto', 'Entrar al programa piloto de afiliadas', 'Pide 1.000 seguidores y estar en TikTok Shop.'],
    ['subir_vitrina', 'Subir la calificación de mi vitrina', 'Pide 1.000 seguidores y estar en TikTok Shop.'],
  ]) {
    const r = await c.patch('/api/perfil', { objetivo, onboardingPaso: 5 });
    assert.equal(r.estado, 422, objetivo);
    assert.equal(r.json.error.codigo, 'OBJETIVO_NO_DISPONIBLE');
    assert.equal(r.json.error.mensaje, `Con 340 seguidores todavía no puedes elegir «${nombre}». ${motivo} Por ahora elige «Llegar a mis primeros 1.000 seguidores».`);
  }
  const e = (await c.get('/api/estado')).json.estado;
  assert.equal(e.perfil.objetivo, null, 'no se guardó ninguna');
  assert.equal(e.perfil.onboardingPaso, 3, 'ni avanzó el paso');
  const ok = await c.patch('/api/perfil', { objetivo: 'primeros_1000', onboardingPaso: 5 });
  assert.equal(ok.estado, 200);
  assert.equal(ok.json.estado.perfil.objetivo, 'primeros_1000');
});

test('metas: tampoco pasa bajando los seguidores y eligiendo la meta en la misma petición', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 1500, modoGrabacion: 'sin_camara', objetivo: 'subir_vitrina', onboardingCompleto: true });
  const r = await c.patch('/api/perfil', { seguidores: 999, objetivo: 'programa_piloto' });
  assert.equal(r.estado, 422);
  const p = (await c.get('/api/estado')).json.estado.perfil;
  assert.equal(p.seguidores, 1500, 'nada cambió');
  assert.equal(p.objetivo, 'subir_vitrina');
});

test('metas: con 1.000 o más se guardan las 4', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 1000, onboardingPaso: 3 });
  for (const objetivo of ['vender_mas', 'primeros_1000', 'programa_piloto', 'subir_vitrina']) {
    const r = await c.patch('/api/perfil', { objetivo });
    assert.equal(r.estado, 200, objetivo);
    assert.equal(r.json.estado.perfil.objetivo, objetivo);
  }
});

test('metas: al bajar de 1.000 seguidores la meta que ya no es posible se quita en ese momento', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 1500, modoGrabacion: 'sin_camara', objetivo: 'vender_mas', onboardingCompleto: true });
  // Bajar sin cruzar los 1.000: la meta se queda.
  let r = await c.patch('/api/perfil', { seguidores: 1000 });
  assert.equal(r.json.estado.perfil.objetivo, 'vender_mas');
  // Bajar de 1.000 (como desde Hoy): se quita.
  r = await c.patch('/api/perfil', { seguidores: 340 });
  assert.equal(r.estado, 200);
  assert.equal(r.json.estado.perfil.seguidores, 340);
  assert.equal(r.json.estado.perfil.objetivo, null);
  assert.equal(r.json.estado.perfil.onboardingCompleto, true, 'sigue con su registro terminado');
  // Volver a subir no la recupera sola: ella elige.
  r = await c.patch('/api/perfil', { seguidores: 1200 });
  assert.equal(r.json.estado.perfil.objetivo, null);
});

test('metas: "primeros 1.000" no se quita al bajar los seguidores', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 1500, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  const r = await c.patch('/api/perfil', { seguidores: 10 });
  assert.equal(r.json.estado.perfil.objetivo, 'primeros_1000');
});

test('metas: una cuenta de antes de la regla con meta bloqueada la pierde al cargar, y se dice cuál era', async () => {
  const { c, estado } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 294, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  // Como quedó guardada antes de que existiera la regla:
  await s.db.query("update perfiles set objetivo = 'programa_piloto' where usuaria_id = $1", [estado.usuaria.id]);

  const primera = (await c.get('/api/estado')).json.estado.perfil;
  assert.equal(primera.objetivo, null, 'se quitó al cargar, sin actualizar seguidores');
  assert.equal(primera.metaQuitada, 'programa_piloto', 'dice cuál era para el aviso');
  assert.equal(primera.seguidores, 294, 'sus seguidores no cambian');
  const enBase = (await s.db.query('select objetivo from perfiles where usuaria_id = $1', [estado.usuaria.id])).rows[0];
  assert.equal(enBase.objetivo, null, 'quedó quitada en la base');

  const segunda = (await c.get('/api/estado')).json.estado.perfil;
  assert.equal(segunda.objetivo, null);
  assert.equal(segunda.metaQuitada, null, 'solo se avisa cuál era una vez');
});

test('metas: al cargar no se toca una meta válida', async () => {
  const { c } = await conCuenta();
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 294, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  const p = (await c.get('/api/estado')).json.estado.perfil;
  assert.equal(p.objetivo, 'primeros_1000');
  assert.equal(p.metaQuitada, null);
});

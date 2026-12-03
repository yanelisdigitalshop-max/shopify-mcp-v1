// Las metas del registro según los seguidores que ella escribió en "Tu negocio".
import test from 'node:test';
import assert from 'node:assert/strict';
import { OBJETIVOS, objetivoDisponible } from '../shared/datos.js';

const disponibles = (seguidores) => OBJETIVOS.filter((o) => objetivoDisponible(o.id, seguidores).disponible).map((o) => o.id);

test('con menos de 1.000 seguidores solo se puede "Llegar a mis primeros 1.000 seguidores"', () => {
  for (const n of [0, 1, 340, 999]) assert.deepEqual(disponibles(n), ['primeros_1000'], `${n} seguidores`);
  assert.deepEqual(disponibles(null), ['primeros_1000'], 'sin número todavía cuenta como 0');
});

test('con 1.000 o más seguidores están las 4 metas', () => {
  for (const n of [1000, 1001, 25000]) assert.deepEqual(disponibles(n), ['vender_mas', 'primeros_1000', 'programa_piloto', 'subir_vitrina'], `${n} seguidores`);
});

test('cada meta bloqueada dice por qué', () => {
  assert.deepEqual(objetivoDisponible('vender_mas', 340), { disponible: false, motivo: 'Para vender necesitas estar en TikTok Shop.' });
  assert.deepEqual(objetivoDisponible('programa_piloto', 340), { disponible: false, motivo: 'Pide 1.000 seguidores y estar en TikTok Shop.' });
  assert.deepEqual(objetivoDisponible('subir_vitrina', 340), { disponible: false, motivo: 'Pide 1.000 seguidores y estar en TikTok Shop.' });
  assert.deepEqual(objetivoDisponible('primeros_1000', 340), { disponible: true, motivo: null });
  assert.deepEqual(objetivoDisponible('subir_vitrina', 1000), { disponible: true, motivo: null });
});

// ── Avance hacia los 1.000 seguidores del programa piloto ─────────────────────
import { avancePiloto, nivelPara } from '../shared/datos.js';

test('con 294 seguidores le faltan 706 para los 1.000 del programa piloto (no 206 para "Recta final")', () => {
  assert.deepEqual(avancePiloto(294), { meta: 1000, llego: false, faltan: 706, progreso: 0.294 });
  // El nivel no cambia (dato fijo): sigue en "Impulso"; lo que cambia es contra qué se mide el avance en Hoy.
  assert.equal(nivelPara(294).nombre, 'Impulso');
});

test('avance al piloto: 0, 999, 1.000 y más', () => {
  assert.deepEqual(avancePiloto(0), { meta: 1000, llego: false, faltan: 1000, progreso: 0 });
  assert.deepEqual(avancePiloto(999), { meta: 1000, llego: false, faltan: 1, progreso: 0.999 });
  assert.deepEqual(avancePiloto(1000), { meta: 1000, llego: true, faltan: 0, progreso: 1 });
  assert.deepEqual(avancePiloto(25000), { meta: 1000, llego: true, faltan: 0, progreso: 1 });
  assert.deepEqual(avancePiloto(null), { meta: 1000, llego: false, faltan: 1000, progreso: 0 });
});

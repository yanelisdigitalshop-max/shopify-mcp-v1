// Las instrucciones que Vendiva manda para los videos de Runway (prueba real del 9 dic 2026:
// las manos se fundían, la etiqueta se torcía y la bomba del frasco desaparecía).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CIERRE_PROMPT_VIDEO, IDEAS_VIDEO, LARGO_PROMPT_RUNWAY, generarPlanVideo } from '../server/ia/guionista.js';

const perfil = { nicho: 'Belleza', seguidores: 294, modo_grabacion: 'sin_camara' };
const producto = { nombre: 'Lightweight Sheer Melody & Berry Glossy Facial Serum' };
const plan = (prompt) => ({
  titulo: 'Sérum',
  prompt,
  conCamara: [{ tiempo: '0-5 s', dices: 'a', haces: 'b' }, { tiempo: '5-10 s', dices: 'a', haces: 'b' }],
  sinCamara: [{ tiempo: '0-5 s', seVe: 'a', seEscucha: 'b' }, { tiempo: '5-10 s', seVe: 'a', seEscucha: 'b' }],
  textoEnPantalla: '',
  gancho: 'Mira esto',
});
function iaQueResponde(prompt) {
  const pedidos = [];
  return {
    pedidos,
    lista: () => true,
    generar: async (p) => {
      pedidos.push(JSON.stringify(p));
      return { texto: JSON.stringify(plan(prompt)), modelo: 'x', uso: {} };
    },
  };
}
const pedir = (ia, extra = {}) =>
  generarPlanVideo(ia, { perfil, producto, tipo: 'corto', indice: 1, segundos: 10, ahora: new Date('2026-12-09T15:00:00Z'), ...extra });

test('las reglas del prompt: solo el producto, cámara simple, etiqueta de frente y el frasco cerrado', async () => {
  for (const parte of [null, { numero: 1 }, { numero: 2, anterior: plan('clip uno') }]) {
    const ia = iaQueResponde('The serum bottle stands on a marble counter. The camera pushes in slowly.');
    await pedir(ia, { parte });
    const pedido = ia.pedidos[0];
    assert.match(pedido, /SOLO EL PRODUCTO en pantalla: sin manos, sin personas, sin caras, sin avatar\. Nadie lo toca, lo sostiene ni lo aplica en la piel/);
    assert.match(pedido, /UN SOLO movimiento de cámara, simple y lento: acercamiento lento \(slow push-in\), giro suave alrededor del producto \(slow orbit\) o paneo despacio \(slow pan\)/);
    assert.match(pedido, /La etiqueta DE FRENTE a la cámara y entera en el cuadro\. Sin primer plano extremo sobre las letras/);
    assert.match(pedido, /NADA de abrir el frasco: la tapa puesta, la bomba o el gotero sin tocar/);
    assert.match(pedido, /No escribas palabras como hands, fingers, person, skin, face, open, pump o cap, ni siquiera para negarlas/);
    assert.match(pedido, /Lo que se DICE tiene que caber en 10 segundos hablando con calma: sumando todos los momentos, como máximo 22 palabras en .{1,3}seEscucha.{1,3} y como máximo 22 palabras en .{1,3}dices/);
    assert.doesNotMatch(pedido, /como mucho se ven manos/);
    assert.doesNotMatch(pedido, /unas manos lo usan/);
  }
});

test('el clip 2 del video de 20 s cambia el movimiento de cámara, no la acción, y no muestra el resultado en la piel', async () => {
  const ia = iaQueResponde('The serum bottle stands on a marble counter. The camera orbits slowly.');
  await pedir(ia, { parte: { numero: 2, anterior: plan('clip uno') } });
  assert.match(ia.pedidos[0], /El beneficio lo cuenta su voz en el guion, no la imagen/);
  assert.match(ia.pedidos[0], /OTRO movimiento de cámara simple/);
  assert.doesNotMatch(ia.pedidos[0], /otro ángulo u otra acción/);
  assert.doesNotMatch(ia.pedidos[0], /muestra el resultado/);
});

test('las ideas de los videos cortos son solo el producto con un movimiento de cámara', () => {
  for (const idea of [...IDEAS_VIDEO.corto, ...IDEAS_VIDEO.desde_foto]) {
    assert.doesNotMatch(idea, /manos|piel|aplica|abre|tapa|bomba|molestia/i, idea);
  }
  assert.ok(IDEAS_VIDEO.corto.every((i) => /cámara/.test(i)));
});

test('todo prompt que va a Runway termina con el cierre fijo y no pasa de 1.000 caracteres', async () => {
  assert.doesNotMatch(CIERRE_PROMPT_VIDEO, /\b(hands?|fingers?|person|people|skin|face|open|pump|cap)\b/i, 'el cierre no nombra lo que no debe salir');
  // Prompt normal.
  let r = await pedir(iaQueResponde('The serum bottle stands on a marble counter. The camera pushes in slowly.'));
  assert.equal(r.contenido.prompt, `The serum bottle stands on a marble counter. The camera pushes in slowly. ${CIERRE_PROMPT_VIDEO}`);
  // Prompt largo (950, el máximo que se acepta de Claude): se recorta lo de Claude, nunca el cierre.
  r = await pedir(iaQueResponde('x'.repeat(950)));
  assert.ok(r.contenido.prompt.length <= LARGO_PROMPT_RUNWAY, `${r.contenido.prompt.length}`);
  assert.ok(r.contenido.prompt.endsWith(CIERRE_PROMPT_VIDEO));
});

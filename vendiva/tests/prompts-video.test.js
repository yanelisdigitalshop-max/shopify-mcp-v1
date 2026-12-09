// Las instrucciones que Vendiva manda para los videos de Runway (prueba real del 9 dic 2026:
// las manos se fundían, la etiqueta se torcía y la bomba del frasco desaparecía).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CIERRE_PROMPT_VIDEO,
  IDEAS_VIDEO,
  LARGO_PROMPT_RUNWAY,
  MOVIMIENTOS_CAMARA,
  armarPromptVideo,
  generarPlanVideo,
  movimientoDelClip,
  prepararPromptPropio,
  sinAcercamientos,
} from '../server/ia/guionista.js';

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
    assert.match(pedido, /La CÁMARA y el ENCUADRE ya están decididos y los agregamos nosotros al final: plano medio, el producto entero ocupando más o menos la mitad del alto, la etiqueta de frente, la cámara a la misma distancia/);
    assert.match(pedido, /Tú NO escribas nada de cámara, encuadre ni distancia/);
    assert.match(pedido, /TODO EN POSITIVO/);
    assert.match(pedido, /de 200 a 450 caracteres/);
    assert.doesNotMatch(pedido, /Sin texto agregado en la imagen, sin subtítulos, sin marcas de agua/, 'esa regla hacía que Claude escribiera "no text, no subtitles"');
    assert.doesNotMatch(pedido, /push-in|se acerca despacio|Acercamiento lento/, 'sin acercamientos: el producto salía demasiado cerca');
    assert.match(pedido, /NADA de abrir el frasco: la tapa puesta, la bomba o el gotero sin tocar/);
    assert.match(pedido, /no escribas palabras como hands, fingers, person, skin, face, open, pump, cap, text, subtitles, watermark o logo, ni siquiera para negarlas/);
    assert.match(pedido, /Lo que se DICE tiene que llenar los 10 segundos hablando con calma, sin quedar en silencio ni pasarse: sumando todos los momentos, entre 15 y 18 palabras en .{1,3}seEscucha.{1,3} y entre 15 y 18 palabras en .{1,3}dices/);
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
  // Prompt normal (video corto 1 = paneo).
  let r = await pedir(iaQueResponde('The serum bottle stands on a marble counter. The camera pushes in slowly.'));
  assert.equal(r.contenido.prompt, `The serum bottle stands on a marble counter. ${CIERRE_PROMPT_VIDEO} ${MOVIMIENTOS_CAMARA.paneo}`, 'sin la frase de acercamiento');
  // Prompt largo (950, el máximo que se acepta de Claude): se recorta lo de Claude, nunca el cierre.
  r = await pedir(iaQueResponde('Soft daylight on a marble counter. '.repeat(27)));
  assert.ok(r.contenido.prompt.length <= LARGO_PROMPT_RUNWAY, `${r.contenido.prompt.length}`);
  assert.ok(r.contenido.prompt.endsWith(`${CIERRE_PROMPT_VIDEO} ${MOVIMIENTOS_CAMARA.paneo}`));
});

test('el recorte es por frases completas: nunca a media palabra (prueba real: "around the p")', () => {
  const largo = Array.from({ length: 20 }, (_, i) => `The bottle ${i} rests on a light marble counter in soft daylight.`).join(' ');
  for (const mov of ['paneo', 'giro']) {
    const p = armarPromptVideo(largo, mov);
    assert.ok(p.length <= LARGO_PROMPT_RUNWAY, `${p.length}`);
    const propio = p.slice(0, p.indexOf(CIERRE_PROMPT_VIDEO)).trim();
    assert.match(propio, /daylight\.$/, 'lo de Claude termina en una frase completa');
  }
  // Una sola frase que no cabe: se queda solo el cierre, sin pedazos.
  assert.equal(armarPromptVideo('a'.repeat(900) + '.', 'giro'), `${CIERRE_PROMPT_VIDEO} ${MOVIMIENTOS_CAMARA.giro}`);
});

test('se quitan las negaciones y lo de cámara o encuadre que escribe Claude (lo pone el cierre)', () => {
  assert.equal(
    prepararPromptPropio(
      'A serum on a light counter. Clean background, no added text, no subtitles. Everything stays still, nothing moves. Medium shot: the bottle fits in frame. The camera orbits slowly. Soft warm daylight.',
      1000,
    ),
    'A serum on a light counter. Soft warm daylight.',
  );
  assert.doesNotMatch(CIERRE_PROMPT_VIDEO, /\b(no|not|without|never|nothing)\b/i);
  assert.doesNotMatch(CIERRE_PROMPT_VIDEO, /one simple motion/, 'el movimiento va escrito, no vago');
});

test('cada clip dice su movimiento de cámara; en el video de 20 s el clip 2 hace el otro', async () => {
  assert.equal(movimientoDelClip('corto', 1), 'paneo');
  assert.equal(movimientoDelClip('corto', 2), 'giro');
  assert.equal(movimientoDelClip('corto', 1, { numero: 1 }), 'paneo');
  assert.equal(movimientoDelClip('corto', 1, { numero: 2 }), 'giro');
  assert.equal(movimientoDelClip('corto', 2, { numero: 2 }), 'paneo');
  const ia = iaQueResponde('A serum on a light counter.');
  const r = await pedir(ia, { parte: { numero: 2, anterior: plan('clip uno') } });
  assert.match(ia.pedidos[0], /un arco corto y suave frente al producto \(gentle arc\), con las etiquetas siempre de frente/);
  assert.match(ia.pedidos[0], /los dos describen exactamente el mismo fondo y la misma luz/);
  assert.ok(r.contenido.prompt.endsWith(MOVIMIENTOS_CAMARA.giro));
});

test('las frases que acercan la cámara se quitan del prompt (el producto salía demasiado cerca)', () => {
  assert.equal(
    sinAcercamientos('A serum on a counter. The camera pushes in slowly toward the label. Soft light. Slow zoom on the bottle! The camera slowly orbits the bottle.'),
    'A serum on a counter. Soft light. The camera slowly orbits the bottle.',
  );
  assert.equal(sinAcercamientos('Close-up of the label. The camera moves slowly closer. A slow dolly-in. Macro detail.'), '');
  assert.equal(sinAcercamientos('The camera pans slowly from left to right across the product.'), 'The camera pans slowly from left to right across the product.');
  assert.doesNotMatch(CIERRE_PROMPT_VIDEO, /push|zoom|close-?up/i);
});

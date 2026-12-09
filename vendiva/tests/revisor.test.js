// Revisor de guiones (docs/plan-seguridad-tiktok.md, paso 1): que ningún guion nuevo traiga
// promesas médicas ni testimonios en los videos con voz de IA.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NOTA_TESTIMONIO, notaTestimonio, quitarProblemas, revisarTexto } from '../server/ia/revisor.js';
import { MODOS_CAMPOS, generarGuiones, generarPlanVideo, generarTextosRedes, revisarYCorregir } from '../server/ia/guionista.js';
import { crearIaFalsa, EN_VIVO, GUION, PLAN_VIDEO } from './ia-falsa.js';
import { levantar, cuentaNueva } from './ayuda.js';

const categorias = (t, opciones) => revisarTexto(t, opciones).problemas.map((p) => p.categoria);
const frases = (t, opciones) => revisarTexto(t, opciones).problemas.map((p) => p.frase);

// ── revisarTexto: cada categoría, con y sin tildes ─────────────────────────────

test('promesas médicas o garantizadas, con y sin tildes', () => {
  const casos = [
    ['Este sérum cura el acné.', 'cura'],
    ['Elimina el acné en una semana.', 'Elimina el acné'],
    ['Elimina el acne en una semana.', 'Elimina el acne'],
    ['Adiós a las arrugas.', 'Adiós a las arrugas'],
    ['Te deja la piel suave para siempre.', 'para siempre'],
    ['Resultados garantizados.', 'garantizados'],
    ['Es 100% efectivo.', '100%'],
    ['Es cien por ciento efectivo.', 'cien por ciento'],
    ['Está clínicamente probado.', 'clínicamente probado'],
    ['Esta clinicamente probado.', 'clinicamente probado'],
    ['No tiene efectos secundarios: es sin efectos secundarios.', 'sin efectos secundarios'],
    ['Un sérum milagroso.', 'milagroso'],
    ['Te ayuda a bajar de peso.', 'bajar de peso'],
  ];
  for (const [texto, frase] of casos) {
    const r = revisarTexto(texto);
    assert.ok(r.problemas.some((p) => p.frase === frase && p.categoria === 'promesa'), `${texto} -> ${JSON.stringify(r.problemas)}`);
    for (const p of r.problemas) {
      assert.ok(p.motivo.length > 10 && p.sugerencia.length > 5, 'cada problema dice por qué y qué hacer');
    }
  }
});

test('"100%" y "clínicamente probado" se permiten si vienen en la ficha del producto', () => {
  assert.deepEqual(frases('Es 100% algodón.', { ficha: 'Toalla de 100% algodón' }), []);
  assert.deepEqual(frases('Está clinicamente probado.', { ficha: 'Sérum clínicamente probado por dermatólogos.' }), []);
  assert.deepEqual(frases('Es 100% natural.', { ficha: 'Toalla de 100% algodón' }), [], 'el número es el mismo: lo que se compara es la frase "100%"');
  assert.deepEqual(frases('Está clínicamente probado.', { ficha: 'Sérum con vitamina C.' }), ['clínicamente probado']);
});

test('testimonio en primera persona: problema con voz de IA, nota cuando lo dice ella', () => {
  const testimonios = [
    ['Yo lo uso todos los días.', 'Yo lo uso'],
    ['Me cambió la piel.', 'Me cambió'],
    ['Me cambio la piel.', 'Me cambio'],
    ['Lo llevo usando un mes.', 'Lo llevo usando'],
    ['Mi piel quedó suavecita.', 'Mi piel'],
    ['Mi piel quedo suavecita.', 'Mi piel'],
    ['Llevo dos semanas usándolo.', 'Llevo dos semanas usándolo'],
  ];
  for (const [texto, frase] of testimonios) {
    const ia = revisarTexto(texto, { modo: 'sin_camara' });
    assert.deepEqual(ia.problemas.map((p) => [p.categoria, p.frase]), [['testimonio', frase]], texto);
    const ella = revisarTexto(texto, { modo: 'con_camara' });
    assert.deepEqual(ella.problemas, [], `${texto}: si lo dice ella, se permite`);
    assert.deepEqual(ella.notas, [notaTestimonio(frase)], texto);
    assert.match(ella.notas[0], /dilo solo si de verdad lo usaste/);
  }
  assert.equal(NOTA_TESTIMONIO, 'Dilo solo si de verdad lo usaste.');
});

test('antes y después, prisa falsa, precios y descuentos', () => {
  assert.deepEqual(categorias('Mira el antes y después.'), ['antes_despues']);
  assert.deepEqual(categorias('Mira el antes y despues.'), ['antes_despues']);
  assert.deepEqual(categorias('¡Últimas unidades!'), ['prisa']);
  assert.deepEqual(categorias('Ultimas unidades.'), ['prisa']);
  assert.deepEqual(categorias('Solo hoy.'), ['prisa']);
  assert.deepEqual(categorias('Se agota rápido.'), ['prisa']);
  assert.deepEqual(frases('Cuesta $12.99.'), ['$12.99']);
  assert.deepEqual(categorias('Tiene 20% de descuento.'), ['precio']);
  assert.deepEqual(categorias('Usa el cupón.'), ['precio']);
  assert.deepEqual(categorias('Usa el cupon.'), ['precio']);
});

test('un texto limpio no tiene problemas ni notas, y quitarProblemas lo deja igual', () => {
  const limpios = [
    'Su textura es ligera y se absorbe rápido.',
    'Es un cepillo de cerdas suaves para cabello con frizz.',
    'Mira cómo se usa: dos gotas en la palma y listo.',
    'El precio lo ves en el carrito.',
    '¿Alisar sin plancha? Mira esto.',
  ];
  for (const t of limpios) {
    for (const modo of ['con_camara', 'sin_camara']) {
      assert.deepEqual(revisarTexto(t, { modo }), { problemas: [], notas: [] }, t);
      assert.equal(quitarProblemas(t, { modo }), t);
    }
  }
});

test('quitarProblemas quita la oración riesgosa, o solo las palabras cuando basta', () => {
  assert.equal(quitarProblemas('Este sérum cura el acné. Su textura es ligera.'), 'Su textura es ligera.');
  assert.equal(quitarProblemas('Te deja la piel suave para siempre.'), 'Te deja la piel suave.');
  assert.equal(quitarProblemas('Es 100% suave.'), 'Es suave.');
  assert.equal(quitarProblemas('Huele rico. Cuesta $12.99 hoy. Se usa fácil.'), 'Huele rico. Se usa fácil.', 'el punto del precio no corta la oración');
  assert.equal(quitarProblemas('Yo lo uso cada noche. Su textura es ligera.', { modo: 'sin_camara' }), 'Su textura es ligera.');
  assert.equal(quitarProblemas('Yo lo uso cada noche.', { modo: 'con_camara' }), 'Yo lo uso cada noche.', 'si lo dice ella, se queda (con nota)');
  assert.equal(quitarProblemas('¡Elimina las arrugas!'), '');
});

// ── revisarYCorregir: una corrección de Claude y, si no basta, el último recurso ──

const perfil = { nicho: 'Belleza', seguidores: 294, modo_grabacion: 'sin_camara' };
const producto = { nombre: 'Sérum facial de vitamina C', descripcion: 'Sérum ligero con vitamina C para el día.' };
const ahora = new Date('2026-12-09T15:00:00Z');

/** Una IA que contesta en orden lo que se le da (y anota lo que se le pidió). */
function iaEnOrden(...respuestas) {
  let i = 0;
  return crearIaFalsa({ responder: () => (i < respuestas.length ? JSON.stringify(respuestas[i++]) : undefined) });
}

const guionRiesgoso = {
  ...GUION,
  gancho: '¡Este cepillo cura el frizz para siempre!',
  conCamara: [{ ...GUION.conCamara[0], dices: 'Yo lo uso cada mañana.' }, ...GUION.conCamara.slice(1)],
  sinCamara: [{ ...GUION.sinCamara[0], seEscucha: 'Mi cabello quedó liso.' }, ...GUION.sinCamara.slice(1)],
  caption: 'Últimas unidades: cuesta $14.99.',
};

test('un guion limpio queda igual y no se pide ninguna corrección', async () => {
  const ia = crearIaFalsa();
  const r = await generarGuiones(ia, { perfil, producto, ahora });
  assert.equal(ia.llamadas.length, 3, 'una llamada por guion, ninguna de corrección');
  for (const g of r.contenido.guiones) {
    assert.equal(g.gancho, GUION.gancho);
    assert.deepEqual(g.conCamara, GUION.conCamara);
    assert.deepEqual(g.sinCamara, GUION.sinCamara);
    assert.equal(g.caption, GUION.caption);
    assert.equal(g.notas, undefined);
  }
});

test('las instrucciones de los 4 generadores llevan las reglas en positivo', async () => {
  const ia = crearIaFalsa();
  await generarGuiones(ia, { perfil, producto, ahora });
  const { generarEnVivo } = await import('../server/ia/guionista.js');
  await generarEnVivo(ia, { perfil, producto, ahora });
  await generarPlanVideo(ia, { perfil, producto, tipo: 'corto', indice: 1, segundos: 10, ahora });
  await generarTextosRedes(ia, { perfil, producto, guion: GUION, redes: ['instagram'], ahora });
  assert.equal(ia.llamadas.length, 6);
  for (const { pedido } of ia.llamadas) {
    assert.match(pedido, /describe lo que el producto ES y HACE según su ficha/);
    assert.match(pedido, /habla de lo que hace, no de lo que cura o garantiza/);
  }
  const video = ia.llamadas[4].pedido;
  assert.match(video, /La voz de este video puede ser una voz de IA y en la imagen sale solo el producto/);
  assert.match(video, /nunca como experiencia propia/);
});

test('si hay problemas, se pide UNA corrección a Claude y se usa la corregida', async () => {
  const ia = iaEnOrden(GUION); // la corrección llega limpia
  const r = await revisarYCorregir(ia, { contenido: guionRiesgoso, modelo: 'x', uso: { entrada: 1, salida: 1 } }, {
    esquema: (await import('zod')).z.any(),
    modoDe: MODOS_CAMPOS.guion,
    ficha: 'Cepillo',
    maxTokens: 6000,
  });
  assert.equal(ia.llamadas.length, 1, 'una sola corrección');
  const pedido = ia.llamadas[0].pedido;
  assert.match(pedido, /Revisamos este JSON/);
  assert.match(pedido, /«cura»/);
  assert.match(pedido, /«para siempre»/);
  assert.match(pedido, /«Últimas unidades»/);
  assert.match(pedido, /«\$14\.99»/);
  assert.doesNotMatch(pedido, /«Yo lo uso»|«Mi cabello»/, 'en los guiones lo dice ella con su voz: no es problema, lleva nota');
  assert.equal(r.contenido.gancho, GUION.gancho);
  assert.equal(r.contenido.caption, GUION.caption);
  assert.deepEqual(r.uso, { entrada: 101, salida: 201 }, 'se suman los tokens de la corrección');
});

test('guiones: si la corrección no basta, se quita aquí; nunca se pide más de una corrección', async () => {
  // Claude contesta riesgoso las dos veces.
  const ia = crearIaFalsa({ responder: () => JSON.stringify(guionRiesgoso) });
  const r = await generarGuiones(ia, { perfil, producto, ahora });
  assert.equal(ia.llamadas.length, 6, '3 guiones + 1 corrección por guion');
  for (const g of r.contenido.guiones) {
    for (const t of [g.gancho, g.caption, ...g.conCamara.map((p) => p.dices), ...g.sinCamara.map((p) => p.seEscucha)]) {
      assert.deepEqual(revisarTexto(t, { modo: 'con_camara', ficha: `${producto.nombre}\n${producto.descripcion}` }).problemas, [], t);
    }
    // Lo dice ella: se queda, con la nota junto a "haces" o en las notas del guion.
    assert.equal(g.conCamara[0].dices, 'Yo lo uso cada mañana.');
    assert.match(g.conCamara[0].haces, /Dilo solo si de verdad lo usaste\./);
    assert.equal(g.sinCamara[0].seEscucha, 'Mi cabello quedó liso.');
    assert.deepEqual(g.notas, [notaTestimonio('Mi cabello')], 'sin cámara no hay "haces": la nota va en las notas del guion');
    assert.equal(g.caption, 'Mira este producto.', 'el texto quedó vacío al quitar prisa y precio: algo neutro');
  }
});

test('video con voz de IA: los testimonios se quitan de lo que se escucha; en "con cámara" quedan con nota', async () => {
  const planRiesgoso = {
    ...PLAN_VIDEO,
    gancho: 'Yo lo uso cada noche.',
    conCamara: [{ tiempo: '0-5 s', dices: 'Me encanta este cepillo.', haces: 'Lo muestras.' }, PLAN_VIDEO.conCamara[1]],
    sinCamara: [{ tiempo: '0-5 s', seVe: 'El cepillo.', seEscucha: 'Mi cabello quedó liso. Sus cerdas son suaves.' }, PLAN_VIDEO.sinCamara[1]],
  };
  const ia = crearIaFalsa({ responder: () => JSON.stringify(planRiesgoso) });
  const r = await generarPlanVideo(ia, { perfil, producto, tipo: 'corto', indice: 1, segundos: 10, ahora });
  assert.equal(ia.llamadas.length, 2, 'el plan + una corrección');
  assert.equal(r.contenido.sinCamara[0].seEscucha, 'Sus cerdas son suaves.');
  assert.doesNotMatch(r.contenido.gancho, /yo lo uso/i);
  assert.equal(r.contenido.conCamara[0].dices, 'Me encanta este cepillo.');
  assert.equal(r.contenido.conCamara[0].haces, 'Lo muestras. (Dilo solo si de verdad lo usaste.)');
});

test('si la corrección falla (error de la IA), se sigue y se limpia aquí', async () => {
  const { ErrorIA } = await import('../server/ia/claude.js');
  let n = 0;
  const ia = crearIaFalsa({
    responder: () => {
      n += 1;
      return n === 1 ? JSON.stringify({ ...EN_VIVO, cierre: 'Gracias. Es clínicamente probado.' }) : new ErrorIA('SOBRECARGA', 'Ocupada', { reintentable: true });
    },
  });
  const { generarEnVivo } = await import('../server/ia/guionista.js');
  const r = await generarEnVivo(ia, { perfil, producto, ahora });
  assert.equal(ia.llamadas.length, 2);
  assert.equal(r.contenido.cierre, 'Gracias.');
});

test('textos para redes: la nota va dentro de cada red', async () => {
  const ia = crearIaFalsa();
  const r = await generarTextosRedes(ia, { perfil, producto, guion: GUION, redes: ['instagram', 'pinterest'], ahora });
  assert.deepEqual(Object.keys(r.contenido), ['instagram', 'pinterest']);
  assert.deepEqual(r.contenido.instagram.notas, [notaTestimonio('mi cabello')]);
  assert.equal(r.contenido.pinterest.notas, undefined);
});

// ── Nunca cobrar de más por la corrección ──────────────────────────────────────

let s;
let respuestas = [];
before(async () => {
  s = await levantar({ ia: crearIaFalsa({ responder: () => (respuestas.length ? respuestas.shift() : undefined) }) });
});
after(async () => {
  await s.cerrar();
});

test('guion de en vivo con corrección: se cobran los mismos 10 créditos, ni uno más', async () => {
  const c = s.cliente();
  const alta = await c.post('/api/cuenta/registro', cuentaNueva());
  const usuariaId = alta.json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, modoGrabacion: 'con_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  const p = await c.post('/api/productos', { nombre: 'Sérum facial', descripcion: 'Sérum ligero.', precio: 14.99, comisionPct: 15 });
  respuestas = [JSON.stringify({ ...EN_VIVO, cierre: 'Gracias. Cura el acné para siempre.' }), JSON.stringify({ ...EN_VIVO, cierre: 'Gracias. Te espero en el próximo.' })];
  const r = await c.post(`/api/productos/${p.json.productoId}/guion-en-vivo`, { costoAceptado: 10 });
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  assert.equal(r.json.creacion.contenido.cierre, 'Gracias. Te espero en el próximo.');
  assert.equal(r.json.creacion.creditosCobrados, 10);
  const movs = (await s.db.query("select cantidad, motivo from movimientos_creditos where usuaria_id = $1 and motivo <> 'alta'", [usuariaId])).rows;
  assert.deepEqual(movs, [{ cantidad: -10, motivo: 'guion_en_vivo' }]);
});

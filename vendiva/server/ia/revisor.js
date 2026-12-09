// Revisor de guiones: encuentra frases que en TikTok Shop pueden bajar o cerrar la cuenta.
//
// Según las reglas de TikTok, lo que más sanciona (sobre todo en belleza y salud) son las
// promesas médicas o garantizadas, los testimonios inventados, los "antes y después"
// inventados, la prisa falsa y los precios o descuentos que no son de ella.
// Revisado el 9 dic 2026 con fuentes de terceros. HAY QUE CONFIRMARLO en el Seller Center de
// TikTok (las reglas cambian): no se citan números de artículo a propósito.
//
// Función pura: no llama a nadie ni gasta nada. Lee el texto sin importar mayúsculas ni tildes
// ("clínicamente" y "clinicamente" son lo mismo) y devuelve la frase tal como estaba escrita.

/** Quién dice el texto: `con_camara` = ella, con su voz; `sin_camara` = la voz de IA o solo el producto. */
export const MODOS_REVISOR = ['con_camara', 'sin_camara'];

export const NOTA_TESTIMONIO = 'Dilo solo si de verdad lo usaste.';
/** La nota para ella, con la frase: «yo lo uso»: dilo solo si de verdad lo usaste. */
export const notaTestimonio = (frase) => `«${frase}»: dilo solo si de verdad lo usaste.`;

// Cada regla: patrón sobre el texto en minúsculas y sin tildes.
//   quitar: 'oracion' = se quita la oración entera; 'palabras' = solo esas palabras.
//   permitidaSiFicha: si esas mismas palabras vienen en la ficha del producto, no es problema.
const REGLAS = [
  // ── Promesas médicas o garantizadas ──
  {
    categoria: 'promesa',
    patron: /\b(cura|curan|curar|curara|curaras|curativ[oa]s?)\b/,
    motivo: 'Promesa médica: según las reglas de TikTok, un producto no puede decir que cura.',
    sugerencia: 'Describe lo que el producto es y hace según su ficha, sin prometer curas.',
    quitar: 'oracion',
  },
  {
    categoria: 'promesa',
    patron: /\b(elimina|eliminan|eliminar|eliminara|acaba con|adios a(l| las| los| la)?)\s+(el |la |las |los |tu |tus )?(acne|arrugas?|manchas?|celulitis|estrias?|ojeras?|cicatrices|cicatriz|granos?|espinillas?|caida|canas|flacidez|grasa)\b/,
    motivo: 'Promesa de resultado: según las reglas de TikTok, no se puede prometer que quita un problema de la piel o del cuerpo.',
    sugerencia: 'Di para qué está pensado según su ficha, por ejemplo "está pensado para piel con tendencia al acné".',
    quitar: 'oracion',
  },
  {
    categoria: 'promesa',
    patron: /\b(baja(r|s)? de peso|adelgaza(r|s|n)?|quema(r|n|s)? grasa)\b/,
    motivo: 'Promesa de salud: según las reglas de TikTok, no se puede prometer bajar de peso.',
    sugerencia: 'Describe el producto según su ficha, sin hablar de bajar de peso.',
    quitar: 'oracion',
  },
  {
    categoria: 'promesa',
    patron: /\bpara siempre\b/,
    motivo: 'Resultado garantizado: "para siempre" es una promesa que nadie puede cumplir.',
    sugerencia: 'Quita "para siempre".',
    quitar: 'palabras',
  },
  {
    categoria: 'promesa',
    patron: /\b(garantizad[oa]s?|garantiza(n|mos)?|te lo garantizo|garantia de resultados?)\b/,
    motivo: 'Resultado garantizado: según las reglas de TikTok, no se pueden garantizar resultados.',
    sugerencia: 'Cuenta lo que hace el producto sin garantizar el resultado.',
    quitar: 'oracion',
  },
  {
    categoria: 'promesa',
    patron: /\b(100 ?%|cien por ciento)/,
    motivo: 'Promesa absoluta: un "100%" que no viene en la ficha del producto parece garantizado.',
    sugerencia: 'Quita el "100%" o usa solo lo que dice la ficha del producto.',
    quitar: 'palabras',
    permitidaSiFicha: true,
  },
  {
    categoria: 'promesa',
    patron: /\b((clinica|cientifica|dermatologica|medica)mente (probad|comprobad|testead|demostrad|aprobad)[oa]s?|(probad|comprobad|demostrad)[oa]s? (clinica|cientifica|dermatologica|medica)mente)\b/,
    motivo: 'Dato que hay que poder demostrar: solo se puede decir si viene en la ficha del producto.',
    sugerencia: 'Quítalo, o dilo solo si viene escrito así en la ficha del producto.',
    quitar: 'oracion',
    permitidaSiFicha: true,
  },
  {
    categoria: 'promesa',
    patron: /\bsin (ningun )?(efectos? (secundarios?|adversos?)|riesgos?|contraindicaciones)\b/,
    motivo: 'Promesa médica: nadie puede prometer que un producto no tiene efectos secundarios.',
    sugerencia: 'Quita esa promesa.',
    quitar: 'oracion',
  },
  {
    categoria: 'promesa',
    patron: /\bmilagros[oa]s?\b|\bes un milagro\b/,
    motivo: 'Promesa exagerada: según las reglas de TikTok, "milagroso" se ve como engaño.',
    sugerencia: 'Describe lo que hace el producto, sin exagerar.',
    quitar: 'oracion',
  },

  // ── Testimonio en primera persona (solo cuenta si lo dice la IA o es solo el producto) ──
  {
    categoria: 'testimonio',
    patron:
      /\b(yo (lo |la |los |las )?uso|(lo|la|los|las) (uso|use|he usado|estoy usando|llevo usando|vengo usando|probe|he probado)|llevo .{0,25}usandol[oa]s?|desde que (lo|la|los|las) (uso|use|empece a usar)|me (cambio|ha cambiado|dejo|ha dejado|funciono|ha funcionado|sirvio|ha servido|ayudo|ha ayudado|encanta|encanto)|mi (piel|cara|cabello|pelo|rostro|cutis|rutina))\b/,
    motivo: 'Testimonio inventado: según las reglas de TikTok, solo se puede decir "yo lo uso" si es verdad y lo dice ella; una voz de IA no puede contarlo como experiencia propia.',
    sugerencia: 'Cuéntalo describiendo el producto, no como experiencia propia (por ejemplo "su textura es ligera").',
    quitar: 'oracion',
    soloSinCamara: true,
  },

  // ── Antes y después, prisa falsa, precios y descuentos ──
  {
    categoria: 'antes_despues',
    patron: /\b(antes y (el )?despues|el antes y el despues)\b/,
    motivo: 'Antes y después inventado: según las reglas de TikTok, no se puede mostrar un resultado que no es real.',
    sugerencia: 'Muestra el producto y cómo se usa, sin antes y después.',
    quitar: 'oracion',
  },
  {
    categoria: 'prisa',
    patron: /\b(ultimas? (unidades|piezas|disponibles)|solo (por )?hoy|se (agota|agotan|acaba|acaban|esta agotando|estan agotando)|quedan pocas?|antes de que se (agote|acabe)|por tiempo limitado|no te quedes sin)\b/,
    motivo: 'Prisa falsa: según las reglas de TikTok, no se puede inventar urgencia.',
    sugerencia: 'Invita a verlo con calma, sin decir que se acaba.',
    quitar: 'oracion',
  },
  {
    categoria: 'precio',
    patron: /(\$ ?\d+([.,]\d+)?|\b\d+([.,]\d+)? ?(dolares|pesos|usd|mxn)\b|\b\d+ ?% (de )?(descuento|off)\b|\b(descuento|rebaja|cupon|codigo promocional|2x1|dos por uno|mitad de precio)\b|\ben oferta\b)/,
    motivo: 'Precio o descuento: los pone la tienda y cambian; según las reglas de TikTok, un precio equivocado se ve como engaño.',
    sugerencia: 'Di que el precio lo ve en el carrito o en la tienda.',
    quitar: 'oracion',
  },
];

/** El texto en minúsculas y sin tildes, del MISMO largo que el original (para recuperar la frase escrita). */
function normalizar(texto) {
  let salida = '';
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    const base = c.normalize('NFD')[0] ?? c;
    const minuscula = base.toLowerCase();
    salida += minuscula.length === 1 ? minuscula : base;
  }
  return salida;
}

/** Para comparar con la ficha: sin tildes, minúsculas, espacios simples. */
const plano = (t) => normalizar(String(t ?? '').normalize('NFC')).replace(/\s+/g, ' ');

/** La oración (o línea) que contiene la posición `i`. */
function oracionEn(texto, i) {
  // Un punto termina la oración solo si le sigue un espacio o el final ("$12.99" no se corta).
  const terminaEn = (k) => /[!?\n]/.test(texto[k]) || (texto[k] === '.' && (k + 1 >= texto.length || /\s/.test(texto[k + 1])));
  let a = i;
  while (a > 0 && !terminaEn(a - 1)) a -= 1;
  let b = i;
  while (b < texto.length && !terminaEn(b)) b += 1;
  while (b < texto.length && /[.!?]/.test(texto[b])) b += 1;
  return [a, b];
}

/**
 * Revisa un texto. Devuelve los problemas (lo que hay que cambiar) y las notas para ella
 * (lo que se permite solo si es verdad).
 *
 * @param {string} texto
 * @param {{ modo?: 'con_camara'|'sin_camara', ficha?: string }} [opciones]
 *   modo: quién lo dice. ficha: nombre y descripción del producto (lo que sí se puede repetir).
 * @returns {{ problemas: { frase: string, motivo: string, sugerencia: string, categoria: string }[], notas: string[] }}
 */
export function revisarTexto(texto, opciones = {}) {
  const { problemas, notas } = buscar(texto, opciones);
  return { problemas: problemas.map(({ quitar, inicio, ...p }) => p), notas };
}

/** Lo mismo que revisarTexto, con dónde está cada frase y cómo quitarla (uso interno). */
function buscar(texto, { modo = 'con_camara', ficha = '' } = {}) {
  const original = String(texto ?? '').normalize('NFC');
  const norm = normalizar(original);
  const fichaPlana = plano(ficha);
  const problemas = [];
  const notas = [];

  for (const regla of REGLAS) {
    const global = new RegExp(regla.patron.source, 'g');
    for (const m of norm.matchAll(global)) {
      const frase = original.slice(m.index, m.index + m[0].length);
      if (regla.permitidaSiFicha && fichaPlana.includes(plano(frase))) continue;
      if (regla.soloSinCamara && modo !== 'sin_camara') {
        const nota = notaTestimonio(frase);
        if (!notas.includes(nota)) notas.push(nota);
        continue;
      }
      if (problemas.some((p) => p.frase === frase && p.categoria === regla.categoria)) continue;
      problemas.push({ frase, motivo: regla.motivo, sugerencia: regla.sugerencia, categoria: regla.categoria, quitar: regla.quitar, inicio: m.index });
    }
  }
  return { problemas, notas };
}

/**
 * Arreglo de último recurso (si Claude no lo corrigió): quita las oraciones con problemas,
 * o solo las palabras cuando basta ("para siempre", "100%"). Devuelve el texto limpio.
 */
export function quitarProblemas(texto, { modo = 'con_camara', ficha = '' } = {}) {
  let actual = String(texto ?? '').normalize('NFC');
  // Se repite porque al quitar algo cambian las posiciones; como mucho una vuelta por problema.
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    const { problemas } = buscar(actual, { modo, ficha });
    if (!problemas.length) break;
    const p = problemas[0];
    if (p.quitar === 'palabras') {
      actual = actual.slice(0, p.inicio) + actual.slice(p.inicio + p.frase.length);
    } else {
      const [a, b] = oracionEn(actual, p.inicio);
      actual = actual.slice(0, a) + actual.slice(b);
    }
    actual = actual
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .replace(/([.!?])\1+/g, '$1')
      .replace(/^[\s,;:.]+/, '')
      .trim();
  }
  return actual;
}

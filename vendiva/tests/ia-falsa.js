// Una IA de mentira para las pruebas: no llama a nadie y no gasta.
// Responde según lo que se le pide y anota cada llamada para poder revisarla.

export const GUION = {
  titulo: 'Así se usa, paso a paso',
  gancho: '¿Alisar sin plancha? Mira esto.',
  conCamara: [
    { tiempo: '0-3 s', dices: '¿Alisar sin plancha? Mira esto.', haces: 'Levantas el cepillo.', textoEnPantalla: 'Sin calor' },
    { tiempo: '3-12 s', dices: 'Es un cepillo de cerdas suaves.', haces: 'Muestras las cerdas.', textoEnPantalla: '' },
    { tiempo: '12-25 s', dices: 'Lo paso despacito.', haces: 'Te cepillas un mechón.', textoEnPantalla: 'Despacito' },
    { tiempo: '25-30 s', dices: 'Sígueme para más.', haces: 'Saludas.', textoEnPantalla: 'Sígueme' },
  ],
  sinCamara: [
    { tiempo: '0-3 s', seVe: 'Tus manos toman el cepillo.', seEscucha: '¿Alisar sin plancha? Mira esto.', textoEnPantalla: 'Sin calor' },
    { tiempo: '3-12 s', seVe: 'Primer plano de las cerdas.', seEscucha: 'Es un cepillo de cerdas suaves.', textoEnPantalla: '' },
    { tiempo: '12-25 s', seVe: 'Tu mano cepilla un mechón.', seEscucha: 'Lo paso despacito.', textoEnPantalla: 'Despacito' },
    { tiempo: '25-30 s', seVe: 'Dejas el cepillo en la mesa.', seEscucha: 'Sígueme para más.', textoEnPantalla: 'Sígueme' },
  ],
  caption: 'Probé este cepillo y así se ve.',
  hashtags: ['#frizz', 'cabello rizado', '#frizz', '#de4a6', 'de 4 a 6 hashtags reales sobre este producto y su nicho, cada uno empezando con #'],
  mejorHora: { hora: '7:30 p. m.', motivo: 'De noche mucha gente revisa el teléfono.' },
};

export const EN_VIVO = {
  titulo: 'Conoce el cepillo en vivo',
  duracion: '20 a 30 minutos',
  antesDeEmpezar: ['Ten el cepillo a la mano.', 'Buena luz.'],
  bloques: [
    { tiempo: '0-2 min', nombre: 'Bienvenida', dices: 'Hola, bienvenidas.', haces: 'Saludas.' },
    { tiempo: '2-8 min', nombre: 'El producto', dices: 'Este es el cepillo.', haces: 'Lo muestras.' },
    { tiempo: '8-18 min', nombre: 'Demostración', dices: 'Miren cómo lo paso.', haces: 'Cepillas un mechón.' },
    { tiempo: '18-25 min', nombre: 'Preguntas', dices: 'Las leo.', haces: 'Lees los comentarios.' },
  ],
  preguntasFrecuentes: [
    { pregunta: '¿Cuánto cuesta?', respuesta: 'El precio sale en la página del producto.' },
    { pregunta: '¿Sirve para rizos?', respuesta: 'Es para cabello rizado o con frizz.' },
  ],
  cierre: 'Gracias por acompañarme.',
};

export const RESPUESTAS = {
  respuestas: [
    { comentario: '¿Cuánto cuesta?', respuesta: 'Hola. Está en [escribe el precio].' },
    { comentario: '¿Hacen envíos?', respuesta: 'El envío lo hace la tienda; el tiempo sale antes de pagar.' },
    { comentario: '¿Me servirá?', respuesta: 'Es para cabello rizado o con frizz.' },
  ],
};

export const GIFS = {
  gifs: [
    { nombre: 'El gesto', duracion: '4 s', queSeVe: 'Tu mano pasa el cepillo.', textoCorto: 'Sin calor', dondeUsarlo: 'En los comentarios.' },
    { nombre: 'Antes y después', duracion: '5 s', queSeVe: 'Un mechón antes y después.', textoCorto: 'Mira', dondeUsarlo: 'En historias.' },
    { nombre: 'De cerca', duracion: '3 s', queSeVe: 'Las cerdas de cerca.', textoCorto: '', dondeUsarlo: 'Portada del video.' },
  ],
};

export const PLAN_VIDEO = {
  titulo: 'El cepillo en uso',
  prompt: 'Vertical shot of the hair brush from the photo standing on a clean bathroom counter, front label facing the camera, soft daylight. The camera pushes in slowly and gently toward the brush.',
  conCamara: [
    { tiempo: '0-3 s', dices: 'Mira cómo se usa.', haces: 'Sostienes el cepillo.' },
    { tiempo: '3-10 s', dices: 'Así de fácil.', haces: 'Pones el clip.' },
  ],
  sinCamara: [
    { tiempo: '0-5 s', seVe: 'El clip del cepillo.', seEscucha: 'Mira cómo se usa.' },
    { tiempo: '5-10 s', seVe: 'La cámara se acerca al cepillo.', seEscucha: 'Así de fácil.' },
  ],
  textoEnPantalla: 'Sin calor',
  gancho: '¿Sigues usando la plancha?',
};

export const TEXTOS_REDES = {
  instagram: { texto: 'Así alisé mi cabello sin plancha. ¿Lo probarías? Cuéntame abajo.', hashtags: ['#cabello', '#frizz', '#sinplancha', '#rizos', '#cepillo'] },
  facebook: { texto: 'Les cuento: probé este cepillo y así me fue. ¿Alguien más lo usa?', hashtags: ['#cabello'] },
  pinterest: { titulo: 'Cepillo alisador sin calor para cabello con frizz', descripcion: 'Cómo alisar el cabello rizado sin plancha con un cepillo de cerdas suaves.' },
};

export const PLAN_VITRINA = {
  resumen: 'Tu vitrina está en 3,8. Enfócate en que tus videos muestren el producto tal como es.',
  prioridades: [
    { titulo: 'Muestra la medida real', porque: 'Se quejan de que no es como se ve.', pasos: ['Pon el producto junto a algo conocido.', 'Di el tamaño en voz alta.'] },
    { titulo: 'Responde las dudas', porque: 'Las preguntas sin respuesta bajan la confianza.', pasos: ['Revisa tus comentarios cada día.'] },
  ],
  respuestaResena: { cuando: 'Si alguien dice que no era como en el video', texto: 'Gracias por contarme. Voy a mostrarlo mejor en mis próximos videos.' },
  queEvitar: ['Prometer resultados.', 'Usar fotos que no son del producto.'],
  proximaRevision: 'Vuelve a escribir tu calificación en una semana.',
};

/**
 * @param {object} [comportamiento]
 * @param {(n: number, pedido: string) => string | Error | undefined} [comportamiento.responder]
 *        devuelve el texto a contestar, un Error para fallar, o nada para la respuesta buena
 * @param {number} [comportamiento.demoraMs]
 */
export function crearIaFalsa({ responder, demoraMs = 0 } = {}) {
  const llamadas = [];
  return {
    llamadas,
    lista: () => true,
    async generar(messages, opciones) {
      const pedido = messages[0].content;
      llamadas.push({ pedido, opciones });
      if (demoraMs) await new Promise((ok) => setTimeout(ok, demoraMs));

      const propio = responder?.(llamadas.length, pedido);
      if (propio instanceof Error) throw propio;
      let texto = propio;
      if (texto === undefined) {
        if (pedido.includes('Escribe un guion para un video')) texto = JSON.stringify(GUION);
        else if (pedido.includes('guion completo de un en vivo')) texto = JSON.stringify(EN_VIVO);
        else if (pedido.includes('Diseña 3 GIFs')) texto = JSON.stringify(GIFS);
        else if (pedido.includes('con una IA de video (Runway)')) texto = JSON.stringify(PLAN_VIDEO);
        else if (pedido.includes('Escribe el texto para publicar en cada una')) {
          const redes = /solo con estas redes \(([^)]+)\)/.exec(pedido)[1].split(', ');
          texto = JSON.stringify(Object.fromEntries(redes.map((r) => [r, TEXTOS_REDES[r]])));
        } else if (pedido.includes('calificación de su vitrina')) texto = JSON.stringify(PLAN_VITRINA);
        else texto = JSON.stringify(RESPUESTAS);
      }
      return { texto, modelo: 'ia-de-prueba', uso: { entrada: 100, salida: 200 } };
    },
  };
}

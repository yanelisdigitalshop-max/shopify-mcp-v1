// Datos fijos de Vendiva.
//
// Estos valores los decidió la dueña y están copiados del "Resumen de Vendiva
// para Claude" (9 de noviembre de 2026), que manda sobre cualquier texto viejo.
// NO se cambian sin su aprobación por escrito. tests/datos-fijos.test.js falla
// si alguien toca un número.
//
// Este archivo lo usan el servidor y el cliente: una sola fuente para ambos.

export const NOMBRE_APP = 'Vendiva';

// El negocio está en Florida: el "día 1" de cada mes se calcula con su hora.
export const ZONA_HORARIA = 'America/New_York';

// Los créditos del mes se reparten en dos bolsas (decisión de la dueña, 25 nov 2026):
//   - de texto: guion de en vivo, respuestas, GIFs y guiones extra.
//   - de video: videos con IA (Runway).
// Gratis: los 30 son solo de texto (para video tiene 1 video gratis al mes).
// Planes de pago: mitad y mitad.
export const PLANES = {
  gratis: { id: 'gratis', nombre: 'Gratis', precioMes: 0, creditosMes: 30, creditosTextoMes: 30, creditosVideoMes: 0, maxProductos: 6 },
  esencial: { id: 'esencial', nombre: 'Esencial', precioMes: 19, creditosMes: 200, creditosTextoMes: 100, creditosVideoMes: 100, maxProductos: null },
  crecimiento: { id: 'crecimiento', nombre: 'Crecimiento', precioMes: 39, creditosMes: 600, creditosTextoMes: 300, creditosVideoMes: 300, maxProductos: null },
  pro: { id: 'pro', nombre: 'Pro', precioMes: 59, creditosMes: 2000, creditosTextoMes: 1000, creditosVideoMes: 1000, maxProductos: null },
};
export const ORDEN_PLANES = ['gratis', 'esencial', 'crecimiento', 'pro'];
export const PLAN_INICIAL = 'gratis';

// Costos en créditos. Los guiones y ganchos son ilimitados y gratis en todos los planes.
export const COSTOS_CREDITOS = {
  guiones: 0,
  guionesExtraGratis: 1, // plan Gratis, después de sus 100 guiones gratis del mes: cada vez extra
  videoCorto: 20, // 1 video corto con IA (créditos de video); decisión de la dueña, 25 nov 2026
  videoDesdeFoto: 20, // 1 video desde la foto del producto (créditos de video)
  gifs: 9, // 3 GIFs (créditos de texto)
  guionEnVivo: 10, // 1 guion de en vivo
  respuestasComentarios: 3, // 3 respuestas para comentarios
  vozIA: 2, // 1 narración con voz de IA (ElevenLabs), créditos de texto; decisión de la dueña, 25 nov 2026
  textoRed: 1, // Parte 6: 1 texto para una red (Instagram, Facebook o Pinterest), créditos de texto; decisión de la dueña, 27 nov 2026
};

// Lo que la IA escribe en la Parte 2 y lo que cuesta cada cosa.
export const CREACIONES = {
  guiones: { id: 'guiones', nombre: 'Tus 3 guiones', costo: COSTOS_CREDITOS.guiones },
  guion_en_vivo: { id: 'guion_en_vivo', nombre: 'Guion completo para un en vivo', costo: COSTOS_CREDITOS.guionEnVivo },
  respuestas_comentarios: { id: 'respuestas_comentarios', nombre: '3 respuestas para comentarios', costo: COSTOS_CREDITOS.respuestasComentarios },
  gifs: { id: 'gifs', nombre: '3 GIFs', costo: COSTOS_CREDITOS.gifs },
};

// Parte 4: videos con IA (Runway Gen-4 Turbo, desde la foto del producto). Gastan créditos de video.
export const MOTOR_VIDEO = { id: 'runway', nombre: 'Runway', modelo: 'Gen-4 Turbo' };
export const DURACION_VIDEO_SEGUNDOS = 10; // lo que dura un clip de Runway
export const VIDEOS_POR_TIPO = 3;
export const TIPOS_VIDEO = {
  corto: { id: 'corto', nombre: 'Video corto', plural: '3 videos cortos', costo: COSTOS_CREDITOS.videoCorto },
  desde_foto: { id: 'desde_foto', nombre: 'Video desde la foto', plural: '3 videos desde una foto', costo: COSTOS_CREDITOS.videoDesdeFoto },
};

/**
 * Los videos frenan cuando no alcanzan los créditos de video, en TODOS los planes:
 * cada video le cuesta dinero real a la dueña en Runway. (Los créditos de texto
 * siguen la regla de siempre: solo Gratis frena.)
 */
export const videoFrenaEnCero = () => true;

/**
 * Cómo es un video según el plan (decisión de la dueña, 3 dic 2026):
 *   - Plan Gratis, videos cortos (el gratis del mes y los adicionales): 20 segundos, hechos con
 *     2 clips de 10 s de Runway unidos en un solo video. Cada clip lleva su prompt, guion y gancho.
 *     Cuesta el doble de créditos de video que uno de 10 s (y 100 créditos de Runway, 1 USD).
 *   - Todo lo demás (planes de pago, videos desde la foto): 10 segundos, 1 clip.
 */
export function videoDelPlan(planId, tipo) {
  const base = TIPOS_VIDEO[tipo];
  if (planFrenaEnCero(planId) && tipo === 'corto') {
    return { segundos: DURACION_VIDEO_SEGUNDOS * 2, clips: 2, costo: base.costo * 2 };
  }
  return { segundos: DURACION_VIDEO_SEGUNDOS, clips: 1, costo: base.costo };
}
export const DURACION_VIDEO_GRATIS_SEGUNDOS = DURACION_VIDEO_SEGUNDOS * 2;

// Voz de los videos (Parte 4). Voz real: ella graba su voz en la app, gratis y sin límite.
// Voz de IA: ElevenLabs narra el guion con una voz femenina en español (2 créditos de texto).
export const MOTOR_VOZ = { id: 'elevenlabs', nombre: 'ElevenLabs' };
// Hablando con calma caben unas 18 palabras en 10 segundos: el guion que se dice no pasa de ahí,
// para que la voz termine junto con el video (pruebas reales del 9 dic 2026: con 22 palabras la
// voz de IA duraba casi 4 s más que el video de 20 s).
export const PALABRAS_VOZ_POR_10_S = 18;
// Y no menos de 15: con guiones muy cortos la voz terminaba a la mitad y el resto del video
// quedaba en silencio (prueba real del 9 dic 2026: voz de 12 s en un video de 20 s).
export const PALABRAS_VOZ_MIN_POR_10_S = 15;
export const VOZ_REAL_MAX_SEGUNDOS = DURACION_VIDEO_SEGUNDOS; // lo que dura un video de 1 clip (con 2 clips, lo que dure el video)

/** Esencial, Crecimiento y Pro. Tendencias, buscador sin límite y productos sin tope son solo de pago. */
export const esPlanDePago = (planId) => planId !== 'gratis';

// Parte 6: textos para las otras redes (TikTok ya tiene su texto en cada guion).
// Solo para las redes que ella marcó. 1 crédito de texto por cada red (decisión de la dueña, 27 nov 2026).
export const REDES_CON_TEXTO = ['instagram', 'facebook', 'pinterest'];

// Parte 6: Vitrina. Solo plan Pro, sin créditos extra (decisión de la dueña, 27 nov 2026).
// Ella escribe sus estrellas, cuántas reseñas tiene y de qué se quejan; Claude le escribe un plan.
export const VITRINA = { minimoEstrellas: 4 };
export const QUEJAS_VITRINA = [
  { id: 'envio_lento', nombre: 'El envío tarda' },
  { id: 'no_es_como_se_ve', nombre: 'El producto no es como se ve en el video' },
  { id: 'calidad', nombre: 'La calidad no es buena' },
  { id: 'llego_danado', nombre: 'Llegó dañado o incompleto' },
  { id: 'talla_medida', nombre: 'La talla o la medida no era la esperada' },
  { id: 'no_funciona', nombre: 'No funcionó como esperaban' },
  { id: 'atencion', nombre: 'No respondieron sus preguntas' },
];

/** La Vitrina es solo del plan Pro. */
export const esPlanPro = (planId) => planId === 'pro';

/** El plan Gratis frena cuando el saldo no alcanza. Los planes de pago no frenan: es decisión de la dueña. */
export const planFrenaEnCero = (planId) => planId === 'gratis';

// TikTok pide 1.000 seguidores para el programa de afiliadas (el carrito) y para los en vivo.
export const SEGUIDORES_PARA_AFILIADA = 1000;

// Paquetes de créditos sueltos: no vencen. Son créditos de VIDEO (decisión de la dueña, 25 nov 2026).
export const PAQUETES_CREDITOS = [
  { id: 'chico', nombre: 'Chico', creditos: 100, precio: 9 },
  { id: 'mediano', nombre: 'Mediano', creditos: 300, precio: 24 },
  { id: 'grande', nombre: 'Grande', creditos: 750, precio: 49 },
  { id: 'tienda', nombre: 'Tienda', creditos: 2000, precio: 99 },
];

// Topes del plan Gratis (además de maxProductos).
export const LIMITES_GRATIS = {
  videoGratisMes: 1, // 1 video corto de 20 segundos (2 clips) al mes, sin créditos: el gancho para pasarse a pago
  busquedasMes: 60, // buscador de productos (FastMoss); decisión de la dueña, 13 nov 2026
  guionesMes: 100, // veces que puede tocar "Crear mis 3 guiones" en el mes
  vocesIAMes: 3, // narraciones con voz de IA al mes; para más, créditos de paquete o subir de plan
};

// Los 9 niveles por seguidores. `max: null` = sin techo.
export const NIVELES = [
  { numero: 1, nombre: 'Desde cero', min: 0, max: 0 },
  { numero: 2, nombre: 'Arranque', min: 1, max: 99 },
  { numero: 3, nombre: 'Impulso', min: 100, max: 499 },
  { numero: 4, nombre: 'Recta final', min: 500, max: 999 },
  { numero: 5, nombre: 'Afiliada en el programa piloto', min: 1000, max: 4999 },
  { numero: 6, nombre: 'Afiliada libre', min: 5000, max: 9999 },
  { numero: 7, nombre: 'Creadora en subida', min: 10000, max: 49999 },
  { numero: 8, nombre: 'Creadora destacada', min: 50000, max: 99999 },
  { numero: 9, nombre: 'Creadora estrella', min: 100000, max: null },
];

export const SEGUIDORES_MAXIMO = 2_000_000_000;

/**
 * Ubica una cantidad de seguidores (la que la usuaria escribe) en su nivel.
 * Devuelve el nivel, el siguiente (si hay) y el avance dentro del nivel (0 a 1).
 */
export function nivelPara(seguidores) {
  const n = Math.max(0, Math.floor(Number(seguidores) || 0));
  const nivel = [...NIVELES].reverse().find((x) => n >= x.min) ?? NIVELES[0];
  const siguiente = NIVELES.find((x) => x.numero === nivel.numero + 1) ?? null;
  const progreso = siguiente ? Math.min(1, (n - nivel.min) / (siguiente.min - nivel.min)) : 1;
  return {
    numero: nivel.numero,
    nombre: nivel.nombre,
    min: nivel.min,
    max: nivel.max,
    progreso,
    siguiente: siguiente
      ? { numero: siguiente.numero, nombre: siguiente.nombre, min: siguiente.min, faltan: siguiente.min - n }
      : null,
  };
}

/**
 * Avance hacia los 1.000 seguidores que pide TikTok Shop para el programa piloto de afiliadas.
 * Con menos de 1.000, en Hoy el progreso se mide contra esta meta (no contra el siguiente nivel).
 */
export function avancePiloto(seguidores) {
  const n = Math.max(0, Math.floor(Number(seguidores) || 0));
  const meta = SEGUIDORES_PARA_AFILIADA;
  return { meta, llego: n >= meta, faltan: Math.max(0, meta - n), progreso: Math.min(1, n / meta) };
}

// Opciones del registro paso a paso.
export const MODOS_GRABACION = [
  {
    id: 'con_camara',
    nombre: 'Con cámara',
    detalle: 'Tú hablas a la cámara, con el guion que te da Vendiva.',
  },
  {
    id: 'sin_camara',
    nombre: 'Sin cámara',
    detalle: 'Solo se ven tus manos y el producto, con tu voz encima. Tu cara no sale.',
  },
];

export const OBJETIVOS = [
  { id: 'vender_mas', nombre: 'Vender más' },
  { id: 'primeros_1000', nombre: 'Llegar a mis primeros 1.000 seguidores' },
  { id: 'programa_piloto', nombre: 'Entrar al programa piloto de afiliadas' },
  { id: 'subir_vitrina', nombre: 'Subir la calificación de mi vitrina' },
];

// Con menos de 1.000 seguidores solo "Llegar a mis primeros 1.000 seguidores" es posible:
// vender exige estar en TikTok Shop, y el programa piloto y la vitrina exigen además
// 1.000 seguidores. Con 1.000 o más, todas las metas están disponibles.
const POR_QUE_NO_OBJETIVO = {
  vender_mas: 'Para vender necesitas estar en TikTok Shop.',
  programa_piloto: 'Pide 1.000 seguidores y estar en TikTok Shop.',
  subir_vitrina: 'Pide 1.000 seguidores y estar en TikTok Shop.',
};

/** ¿Puede elegir esta meta con estos seguidores? -> { disponible, motivo } */
export function objetivoDisponible(objetivoId, seguidores) {
  if ((seguidores ?? 0) >= SEGUIDORES_PARA_AFILIADA || !POR_QUE_NO_OBJETIVO[objetivoId]) return { disponible: true, motivo: null };
  return { disponible: false, motivo: POR_QUE_NO_OBJETIVO[objetivoId] };
}

export const REDES = [
  { id: 'tiktok', nombre: 'TikTok' },
  { id: 'instagram', nombre: 'Instagram' },
  { id: 'facebook', nombre: 'Facebook' },
  { id: 'pinterest', nombre: 'Pinterest' },
];

// Solo son sugerencias para escribir más rápido: ella puede poner el nicho que quiera.
export const NICHOS_SUGERIDOS = [
  'Belleza y cuidado de la piel',
  'Hogar y cocina',
  'Moda y accesorios',
  'Salud y bienestar',
  'Bebés y niños',
  'Mascotas',
];

export const PASOS_REGISTRO = 5;

// Datos oficiales del negocio. Se copian tal cual.
export const NEGOCIO = {
  nombreApp: 'Vendiva',
  duena: 'Yanelis Vazquez Barrera',
  participacion: [
    { nombre: 'Yanelis Vazquez Barrera', porcentaje: 70 },
    { nombre: 'Carlos Manuel Machado de los Ángeles', porcentaje: 30 },
  ],
  direccion: '420 Opa Locka Blvd, North Miami, FL 33168',
  correoSoporte: 'machadodelosangele@gmail.com',
  pagosAceptados: ['PayPal', 'Stripe', 'Klarna', 'Tarjeta de crédito y débito', 'Apple Pay', 'Bitcoin'],
  leyAplicable: 'Ley de Florida, Estados Unidos',
  sociedad:
    'Hoy figura como Machado Luxury Estates Corp.; el cambio a Vendiva LLC está planeado y todavía no presentado.',
};

/** 1000 -> "1.000". Mismo formato en toda la app. */
export function formatoNumero(n) {
  return String(Math.trunc(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// Paso 3 del plan de TikTok: antes de las casillas, ella confirma que el producto se ve como el real.
// Según las reglas de TikTok, la IA no puede cambiar el color, la forma, el tamaño ni la etiqueta del
// producto (revisado el 9 dic 2026 con fuentes de terceros; confirmarlo en el Seller Center de TikTok).
// Paso 5 del plan de TikTok: subir muchos videos de golpe se ve como spam y TikTok baja el alcance.
// Tope de publicaciones programadas por día (el día se cuenta en ZONA_HORARIA). La dueña puede cambiarlo.
export const MAX_PUBLICACIONES_POR_DIA = 3;

// Paso 6 del plan de TikTok: la pantalla «Reglas de TikTok para no tener problemas» (#reglas). Se llega
// desde Cuenta y desde el recuadro morado de cada video. Se lee en menos de un minuto.
// Reglas revisadas el 9 dic 2026 con fuentes de terceros: confirmarlas en el Seller Center de TikTok
// (y cambiar `revisado` cuando se vuelvan a revisar). Sin números de artículo.
export const REGLAS_TIKTOK = {
  titulo: 'Reglas de TikTok para no tener problemas',
  revisado: 'Revisado: 9 dic 2026',
  intro: 'Tú decides qué publicas. Esto es lo más importante según las reglas de TikTok, en palabras simples:',
  reglas: [
    'Enciende «Contenido generado por IA» en todo video o voz hecho con IA.',
    'Enciende el aviso de contenido comercial en los videos de afiliada.',
    'Solo di "yo lo uso" si es verdad y lo dices tú, con tu voz y tu cara.',
    'Nada de promesas médicas ni resultados garantizados.',
    'El producto tiene que verse como es.',
    'No subas el mismo video en varias cuentas; mezcla tus manos o tu voz con el video de IA.',
    `No más de ${MAX_PUBLICACIONES_POR_DIA} publicaciones al día.`,
    'Las reglas cambian: revisa el Seller Center de TikTok.',
  ],
  enlace: 'Ver las reglas de TikTok',
};

// Tope de devoluciones por "producto distinto" al mes (créditos de video o video gratis), para que no se abuse.
export const MAX_DEVOLUCIONES_DISTINTO_MES = 2;

export const REVISION_PRODUCTO = {
  pregunta: 'Mira el video completo. ¿El producto se ve igual que el real (color, forma, etiqueta, tamaño)?',
  si: 'Sí, se ve igual',
  no: 'No, se ve distinto',
  porQue: 'Según las reglas de TikTok, la IA no puede cambiar cómo se ve el producto. Si se ve distinto, no lo descargues: te devolvemos lo que pagaste y puedes rehacerlo.',
  distinto: 'Dijiste que el producto se ve distinto, así que este video no se descarga.',
  devueltoGratis: 'Te devolvimos tu video gratis del mes.',
  devueltoCreditos: (n) => `Te devolvimos ${n} ${n === 1 ? 'crédito' : 'créditos'} de video.`,
  sinDevolucion: 'Este video ya lo habías descargado, así que no hay devolución.',
  sinDevolucionLimite: `Este mes ya te devolvimos ${MAX_DEVOLUCIONES_DISTINTO_MES} videos que salieron distintos. Por eso esta vez no hay devolución. El mes que viene vuelve a haber.`,
};

// Paso 2 del plan de TikTok: las dos casillas antes de la primera descarga de cada video de IA.
// Según las reglas de TikTok (revisadas el 9 dic 2026 con fuentes de terceros; hay que
// confirmarlas en el Seller Center de TikTok).
export const CASILLAS_ETIQUETA_IA = {
  titulo: 'Antes de descargarlo',
  intro: 'Según las reglas de TikTok, este video necesita dos avisos al subirlo. Márcalos para descargar.',
  casillas: [
    { id: 'ia', texto: 'Al subirlo a TikTok voy a encender «Contenido generado por IA».' },
    { id: 'comercial', texto: 'Voy a encender el aviso de contenido comercial (gano comisión).' },
  ],
  porQue: 'Si no los enciendes, TikTok puede bajarle el alcance o borrar el video. Solo te lo preguntamos una vez por video.',
};

// Reglas de TikTok (revisadas el 9 dic 2026): los videos y las voces hechos con IA se etiquetan
// al subirlos, y los videos de afiliada llevan además el aviso de contenido comercial. Vendiva no
// publica sola: se lo recuerda a ella en cada video listo. (Confirmar en el Seller Center de TikTok.)
export const AVISO_ETIQUETA_IA = {
  titulo: 'Antes de subirlo a TikTok',
  pasos: [
    'Enciende «Contenido generado por IA» (AI-generated content): este video está hecho con IA.',
    'Enciende el aviso de contenido comercial, porque ganas comisión con el producto.',
  ],
  vozIA: 'La voz de IA también cuenta como contenido de IA.',
  porQue: 'Si no los enciendes, TikTok puede bajarle el alcance o borrar el video.',
};

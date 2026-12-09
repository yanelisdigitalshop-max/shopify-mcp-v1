// Parte 4: la voz de los videos. Voz real (gratis, sin límite) y voz de IA de ElevenLabs
// (2 créditos de texto; Gratis: 3 al mes, después solo con créditos de paquete).
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso } from './runway-falso.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { crearVozFalsa, errorVozOcupada } from './voz-falsa.js';
import { audio, revisarMp4, videoSinSonido } from './medios.js';
import { revisarVideos } from '../server/servicios/videos.js';
import { narracionDe } from '../server/servicios/voces.js';
import { ajustarVozAlVideo, filtroParaCaber } from '../server/servicios/mezcla.js';
import { PLAN_VIDEO } from './ia-falsa.js';

let s;
let rw;
let voz;
before(async () => {
  rw = crearRunwayFalso();
  voz = crearVozFalsa();
  s = await levantar({ ia: crearIaFalsa(), runway: rw, fastmoss: crearFastmossFalso(), voz });
});
after(async () => {
  await s.cerrar();
});
beforeEach(() => {
  voz.llamadas.length = 0;
  Object.assign(voz.control, { lista: true, fallar: null });
  rw.control.archivo = null;
});

/** Cuenta con un video listo (el gratis del mes, o pagado en un plan de pago). */
async function videoListo({ plan = 'gratis', textoPlan, paquete } = {}) {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Cuidado del cabello', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  if (plan !== 'gratis') await s.db.query("update usuarias set plan = $2, periodo_creditos = '2000-01' where id = $1", [usuariaId, plan]);
  const b = (await c.post('/api/buscador', { consulta: 'hair brush' })).json.busqueda;
  const productoId = (await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 })).json.productoId;
  const r = await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: plan === 'gratis' ? 0 : 20 });
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  // El video gratis de 20 s son 2 clips; el de pago, 1.
  const fila = (await s.db.query('select tarea_id, clips from videos where id = $1', [r.json.video.id])).rows[0];
  for (const t of fila.clips?.length ? fila.clips.map((x) => x.tareaId) : [fila.tarea_id]) rw.terminar(t, 'listo');
  await revisarVideos({ db: s.db, runway: rw });
  if (textoPlan != null) await s.db.query('update usuarias set creditos_plan = $2 where id = $1', [usuariaId, textoPlan]);
  if (paquete != null) await s.db.query('update usuarias set creditos_paquete = $2 where id = $1', [usuariaId, paquete]);
  return { c, usuariaId, productoId, videoId: r.json.video.id };
}

const estado = async (c) => (await c.get('/api/estado')).json.estado;
const videoDe = async (c, productoId) => (await estado(c)).videos[productoId].corto[0];
const vozIA = (c, videoId, costoAceptado) => c.post(`/api/videos/${videoId}/voz-ia`, costoAceptado == null ? {} : { costoAceptado });
const movimientos = async (usuariaId) =>
  (await s.db.query("select bolsa, cantidad, motivo from movimientos_creditos where usuaria_id = $1 and motivo not in ('alta', 'renovacion') order by creado_en, bolsa", [usuariaId])).rows;
const usadas = async (usuariaId) => (await s.db.query('select voces_ia_mes from usuarias where id = $1', [usuariaId])).rows[0].voces_ia_mes;

async function subirGrabacion(c, videoId, bytes, tipo = 'audio/webm;codecs=opus') {
  const r = await fetch(`${s.base}/api/videos/${videoId}/voz-real`, {
    method: 'POST',
    headers: { cookie: c.cookie, 'x-vendiva': '1', 'content-type': tipo },
    body: bytes,
  });
  return { estado: r.status, json: await r.json() };
}
// Como la app: primero "el producto se ve igual" (paso 3) y las dos casillas (paso 2), luego la descarga.
const bajar = async (c, id) => {
  await c.post(`/api/videos/${id}/revision`, { igual: true }); // paso 3: el producto se ve igual
  await c.post(`/api/videos/${id}/etiquetas-ia`, { ia: true, comercial: true });
  return fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
};

// ── Voz real ──────────────────────────────────────────────────────────────────

test('voz real: ella graba su voz; es gratis, no mueve ningún crédito y no tiene límite', async () => {
  const { c, usuariaId, productoId, videoId } = await videoListo();
  const antes = await estado(c);
  for (let i = 0; i < 5; i++) {
    const r = await subirGrabacion(c, videoId, audio(1, 'webm'));
    assert.equal(r.estado, 201, JSON.stringify(r.json));
  }
  const v = await videoDe(c, productoId);
  assert.equal(v.voz.tipo, 'real');
  assert.equal(v.voz.creditosCobrados, 0);
  const despues = await estado(c);
  assert.equal(despues.creditos.total, antes.creditos.total);
  assert.equal(despues.creditos.video.total, antes.creditos.video.total);
  assert.deepEqual(await movimientos(usuariaId), []);
  assert.equal(await usadas(usuariaId), 0, 'la voz real no cuenta en el límite de la voz de IA');

  // Una sola voz por video: la nueva reemplaza a la anterior.
  assert.equal((await s.db.query('select count(*)::int as n from voces where video_id = $1', [videoId])).rows[0].n, 1);
  // Se puede escuchar.
  const oir = await fetch(`${s.base}/api/videos/${videoId}/voz`, { headers: { cookie: c.cookie } });
  assert.equal(oir.status, 200);
  assert.equal(oir.headers.get('content-type'), 'audio/webm');
});

test('voz real: grabaciones de Safari (mp4) también; vacías o de otro tipo, no', async () => {
  const { c, videoId } = await videoListo();
  assert.equal((await subirGrabacion(c, videoId, audio(1, 'm4a'), 'audio/mp4')).estado, 201);
  const vacia = await subirGrabacion(c, videoId, new Uint8Array(10));
  assert.equal(vacia.estado, 422);
  assert.equal(vacia.json.error.codigo, 'AUDIO_VACIO');
  const otra = await subirGrabacion(c, videoId, audio(1, 'webm'), 'text/plain');
  assert.equal(otra.estado, 415);
  assert.equal(otra.json.error.codigo, 'AUDIO_INVALIDO');
});

test('al descargar con voz, el archivo trae el video y la voz juntos (con sonido)', async () => {
  const { c, productoId, videoId } = await videoListo();
  await subirGrabacion(c, videoId, audio(1, 'webm'));
  rw.control.archivo = videoSinSonido(2);
  const original = revisarMp4(rw.control.archivo);
  assert.deepEqual(original.tiposDeStream, ['video'], 'el de Runway viene sin sonido');

  const r = await bajar(c, videoId);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /-video-corto-1-con-voz\.mp4"$/);
  const final = revisarMp4(Buffer.from(await r.arrayBuffer()));
  assert.deepEqual(final.tiposDeStream.sort(), ['audio', 'video']);
  // El video gratis son 2 clips (aquí de 2 s cada uno): la voz va sobre los 2 ya unidos.
  assert.ok(Math.abs(final.duracion - 4) < 0.3, `dura lo mismo que el video unido: ${final.duracion}`);
  let descargado = false;
  for (let i = 0; i < 20 && !descargado; i++) {
    descargado = (await videoDe(c, productoId)).descargado;
    if (!descargado) await new Promise((ok) => setTimeout(ok, 25));
  }
  assert.ok(descargado);

  // Si cambia la voz, el archivo que bajó ya no es el último: vuelve a pedir que lo descargue.
  await subirGrabacion(c, videoId, audio(1, 'webm'));
  assert.equal((await videoDe(c, productoId)).descargado, false);
});

test('la voz se pone solo en videos listos y propios', async () => {
  const { videoId } = await videoListo();
  const otra = s.cliente();
  await otra.post('/api/cuenta/registro', cuentaNueva());
  assert.equal((await subirGrabacion(otra, videoId, audio(1, 'webm'))).estado, 404);
  assert.equal((await vozIA(otra, videoId, 2)).estado, 404);
  assert.equal((await fetch(`${s.base}/api/videos/${videoId}/voz`, { headers: { cookie: otra.cookie } })).status, 404);
  assert.equal(voz.llamadas.length, 0);

  const { c, usuariaId, videoId: listo } = await videoListo({ plan: 'esencial' });
  await s.db.query("update videos set estado = 'procesando' where id = $1", [listo]);
  const r = await vozIA(c, listo, 2);
  assert.equal(r.estado, 409);
  assert.equal(r.json.error.codigo, 'VIDEO_NO_LISTO');
  assert.deepEqual((await movimientos(usuariaId)).filter((m) => m.motivo === 'voz_ia'), []);
});

// ── Voz de IA ─────────────────────────────────────────────────────────────────

test('voz de IA: narra el guion sin cámara (lo que se escucha), sin [marcas]', () => {
  assert.equal(
    narracionDe({ sinCamara: [{ seEscucha: 'Mira este cepillo.' }, { seEscucha: ' Alisa en [tu tiempo] minutos. ' }, { seEscucha: '' }] }),
    'Mira este cepillo. Alisa en minutos.',
  );
});

test('voz de IA en Gratis: sin confirmar el costo no se crea; con «Sí, crear» cuesta 2 créditos de texto y cuenta 1 de 3', async () => {
  const { c, usuariaId, productoId, videoId } = await videoListo();
  let e = await estado(c);
  assert.deepEqual(e.creditos.vozIA, { costo: 2, bolsa: 'texto', saldo: 30, frena: true, usadasMes: 0, maxMes: 3, agotadas: false });

  const sin = await vozIA(c, videoId);
  assert.equal(sin.estado, 409);
  assert.equal(sin.json.error.codigo, 'FALTA_CONFIRMAR');
  assert.equal(voz.llamadas.length, 0, 'no se llamó a ElevenLabs');
  const mal = await vozIA(c, videoId, 1);
  assert.equal(mal.estado, 409);

  const r = await vozIA(c, videoId, 2);
  assert.equal(r.estado, 201, JSON.stringify(r.json));
  assert.equal(voz.llamadas.length, 1);
  // El video gratis es de 20 s: la voz narra las 2 partes (cada clip trae lo suyo).
  const narrado = narracionDe({ sinCamara: [...PLAN_VIDEO.sinCamara, ...PLAN_VIDEO.sinCamara] });
  assert.equal(voz.llamadas[0].texto, narrado);
  e = r.json.estado;
  assert.equal(e.creditos.total, 28, 'de 30 a 28 créditos de texto');
  assert.equal(e.creditos.video.total, 0);
  assert.equal(e.creditos.vozIA.usadasMes, 1);
  const v = e.videos[productoId].corto[0];
  assert.equal(v.voz.tipo, 'ia');
  assert.equal(v.voz.creditosCobrados, 2);
  assert.deepEqual(await movimientos(usuariaId), [{ bolsa: 'plan', cantidad: -2, motivo: 'voz_ia' }]);
  const guardada = (await s.db.query('select texto, proveedor, modelo from voces where video_id = $1', [videoId])).rows[0];
  assert.deepEqual(guardada, { texto: narrado, proveedor: 'elevenlabs', modelo: 'eleven_multilingual_v2' });
});

test('voz de IA en Gratis: 3 al mes; la 4.ª frena hasta el mes siguiente (los paquetes no pagan la voz)', async () => {
  const { c, usuariaId, videoId } = await videoListo();
  for (let i = 0; i < 3; i++) assert.equal((await vozIA(c, videoId, 2)).estado, 201);
  let e = await estado(c);
  assert.equal(e.creditos.total, 24);
  assert.deepEqual(e.creditos.vozIA, { costo: 2, bolsa: 'texto', saldo: 24, frena: true, usadasMes: 3, maxMes: 3, agotadas: true });

  voz.llamadas.length = 0;
  const cuarta = await vozIA(c, videoId, 2);
  assert.equal(cuarta.estado, 402);
  assert.equal(cuarta.json.error.codigo, 'LIMITE_VOCES_IA');
  assert.match(cuarta.json.error.mensaje, /sube de plan/);
  assert.equal(voz.llamadas.length, 0);
  assert.equal(await usadas(usuariaId), 3);

  // Ni con créditos de paquete: esos son solo de video.
  await s.db.query('update usuarias set creditos_paquete = 10 where id = $1', [usuariaId]);
  const conPaquete = await vozIA(c, videoId, 2);
  assert.equal(conPaquete.json.error.codigo, 'LIMITE_VOCES_IA');
  e = await estado(c);
  assert.equal(e.creditos.video.paquete, 10, 'los del paquete no se tocan');
  assert.equal(voz.llamadas.length, 0);

  // El mes siguiente vuelven las 3.
  await s.db.query("update usuarias set periodo_creditos = '2000-01' where id = $1", [usuariaId]);
  assert.equal((await vozIA(c, videoId, 2)).estado, 201);
});

test('voz de IA en Gratis: si no alcanzan los créditos de texto, frena aunque le queden usos', async () => {
  const { c, videoId } = await videoListo({ textoPlan: 1 });
  const r = await vozIA(c, videoId, 2);
  assert.equal(r.estado, 402);
  assert.equal(voz.llamadas.length, 0);
});

test('voz de IA: si ElevenLabs falla no se cobra nada y el uso no cuenta', async () => {
  const { c, usuariaId, productoId, videoId } = await videoListo();
  voz.control.fallar = errorVozOcupada();
  const r = await vozIA(c, videoId, 2);
  assert.equal(r.estado, 503);
  assert.equal(r.json.error.codigo, 'VOZ_OCUPADA');
  assert.match(r.json.error.mensaje, /No se gastó ningún crédito/);
  const e = await estado(c);
  assert.equal(e.creditos.total, 30);
  assert.equal(e.creditos.vozIA.usadasMes, 0);
  assert.equal(await usadas(usuariaId), 0);
  assert.equal(e.videos[productoId].corto[0].voz, null);
  const suma = (await movimientos(usuariaId)).reduce((n, m) => n + m.cantidad, 0);
  assert.equal(suma, 0, 'se cobró y se devolvió');
});

test('voz de IA sin la llave de ElevenLabs: avisa, no cobra y ofrece grabar su voz', async () => {
  const { c, usuariaId, videoId } = await videoListo();
  voz.control.lista = false;
  const r = await vozIA(c, videoId, 2);
  assert.equal(r.estado, 503);
  assert.equal(r.json.error.codigo, 'VOZ_NO_DISPONIBLE');
  assert.match(r.json.error.mensaje, /grabar tu propia voz/);
  assert.deepEqual(await movimientos(usuariaId), []);
});

test('voz de IA en planes de pago: sin límite, con créditos de texto, y no frena en cero', async () => {
  const { c, usuariaId, videoId } = await videoListo({ plan: 'esencial' });
  let e = await estado(c);
  assert.deepEqual(e.creditos.vozIA, { costo: 2, bolsa: 'texto', saldo: 100, frena: false, usadasMes: 0, maxMes: null, agotadas: false });
  for (let i = 0; i < 5; i++) assert.equal((await vozIA(c, videoId, 2)).estado, 201);
  e = await estado(c);
  assert.equal(e.creditos.total, 90);
  assert.equal(e.creditos.video.total, 80, 'solo el video gastó créditos de video');
  await s.db.query('update usuarias set creditos_plan = 1 where id = $1', [usuariaId]);
  const r = await vozIA(c, videoId, 2);
  assert.equal(r.estado, 201);
  assert.equal(r.json.estado.creditos.total, 0);
});

test('el día 1 vuelven las 3 voces de IA del plan Gratis', async () => {
  s.ponerFecha(new Date('2026-11-25T15:00:00Z'));
  try {
    const { c, usuariaId, videoId } = await videoListo();
    for (let i = 0; i < 3; i++) await vozIA(c, videoId, 2);
    assert.equal(await usadas(usuariaId), 3);
    s.ponerFecha(new Date('2026-12-01T15:00:00Z'));
    const e = await estado(c);
    assert.equal(e.creditos.vozIA.usadasMes, 0);
    assert.equal(e.creditos.vozIA.bolsa, 'texto');
    assert.equal(e.creditos.total, 30);
  } finally {
    s.ponerFecha(null);
  }
});

test('quitar la voz: el video vuelve a quedar sin sonido', async () => {
  const { c, productoId, videoId } = await videoListo();
  await subirGrabacion(c, videoId, audio(1, 'webm'));
  const r = await c.del(`/api/videos/${videoId}/voz`);
  assert.equal(r.estado, 200);
  assert.equal(r.json.estado.videos[productoId].corto[0].voz, null);
});

// ── Que la voz no quede cortada (prueba real del 9 dic 2026) ─────────────────────

test('narración de la voz de IA: no pasa de lo que cabe en el video y corta en una frase completa', () => {
  const corta = { sinCamara: [{ seEscucha: 'Mira este sérum.' }, { seEscucha: 'Deja la piel brillante.' }] };
  assert.equal(narracionDe(corta, { segundos: 20 }), 'Mira este sérum. Deja la piel brillante.', 'si cabe, queda igual');

  const frase = (n) => `${Array.from({ length: 9 }, (_, i) => `palabra${n}${i}`).join(' ')}.`; // 9 palabras
  const larga = { sinCamara: Array.from({ length: 8 }, (_, i) => ({ seEscucha: frase(i) })) }; // 72 palabras
  const en20 = narracionDe(larga, { segundos: 20 });
  assert.equal(en20.split(/\s+/).length, 36, '20 s caben 36 palabras: 4 frases completas de 9');
  assert.ok(en20.endsWith('.'));
  assert.equal(narracionDe(larga, { segundos: 10 }).split(/\s+/).length, 18, '10 s caben 18 palabras: 2 frases completas');

  const unaSola = { sinCamara: [{ seEscucha: `${Array.from({ length: 60 }, (_, i) => `p${i}`).join(' ')}.` }] };
  const cortada = narracionDe(unaSola, { segundos: 10 });
  assert.equal(cortada.split(/\s+/).length, 18, 'si ni una frase cabe, se cortan las palabras de más');
  assert.ok(cortada.endsWith('.'));
});

test('al descargar con una voz más larga que el video, el video NO se alarga: la voz va un poco más rápida y termina con él', async () => {
  const { c, videoId } = await videoListo();
  rw.control.archivo = videoSinSonido(2); // 2 clips de 2 s = video de 4 s
  try {
    for (const segundos of [4.5, 7, 20]) {
      await subirGrabacion(c, videoId, audio(segundos, 'm4a'), 'audio/mp4');
      const final = revisarMp4(Buffer.from(await (await bajar(c, videoId)).arrayBuffer()));
      assert.deepEqual(final.tiposDeStream.sort(), ['audio', 'video']);
      assert.ok(final.duracion > 3.8 && final.duracion < 4.3, `voz de ${segundos} s: el archivo dura lo que el video (${final.duracion} s)`);
    }
  } finally {
    rw.control.archivo = null;
  }
});

test('el filtro para que la voz quepa: más rápida hasta 1,2 veces y, si no alcanza, se apaga suave al final', () => {
  assert.equal(filtroParaCaber(9, 20), null, 'si cabe, no se toca');
  assert.equal(filtroParaCaber(19.7, 20), null, 'justo cabe con el margen final');
  assert.equal(filtroParaCaber(22, 20), 'atempo=1.117', 'un poco larga: solo más rápida');
  assert.equal(filtroParaCaber(23.78, 20), 'atempo=1.200,afade=t=out:st=19.10:d=0.6,atrim=end=19.70', 'la del video real: rápida y se apaga al final');
});

test('ajustar la voz de IA al video: queda dentro del video y la que ya cabe no se toca', async () => {
  const larga = audio(12, 'mp3');
  const ajustada = await ajustarVozAlVideo({ audio: larga, mime: 'audio/mpeg', segundos: 10 });
  assert.equal(ajustada.mime, 'audio/mpeg');
  const durar = (bytes) => revisarMp4(bytes).duracion;
  assert.ok(durar(ajustada.audio) <= 9.8, `la voz de 12 s queda en ${durar(ajustada.audio)} s`);
  assert.ok(durar(ajustada.audio) >= 9.5, 'aprovecha casi todo el video');

  const corta = audio(5, 'mp3');
  assert.equal((await ajustarVozAlVideo({ audio: corta, mime: 'audio/mpeg', segundos: 10 })).audio, corta);
  const rara = Buffer.from('no es audio');
  assert.equal((await ajustarVozAlVideo({ audio: rara, mime: 'audio/mpeg', segundos: 10 })).audio, rara, 'si no se puede leer, queda igual');
});

test('la voz se puede pedir por partes (para que al adelantar el video la voz siga alineada)', async () => {
  const { c, videoId } = await videoListo();
  const grabada = audio(3, 'm4a');
  await subirGrabacion(c, videoId, grabada, 'audio/mp4');
  const url = `${s.base}/api/videos/${videoId}/voz`;
  const todo = await fetch(url, { headers: { cookie: c.cookie } });
  assert.equal(todo.status, 200);
  assert.equal(todo.headers.get('accept-ranges'), 'bytes');
  assert.equal((await todo.arrayBuffer()).byteLength, grabada.length);
  const parte = await fetch(url, { headers: { cookie: c.cookie, range: 'bytes=100-199' } });
  assert.equal(parte.status, 206);
  assert.equal(parte.headers.get('content-range'), `bytes 100-199/${grabada.length}`);
  assert.deepEqual(Buffer.from(await parte.arrayBuffer()), grabada.subarray(100, 200));
  const fuera = await fetch(url, { headers: { cookie: c.cookie, range: `bytes=${grabada.length + 10}-` } });
  assert.equal(fuera.status, 416);
});

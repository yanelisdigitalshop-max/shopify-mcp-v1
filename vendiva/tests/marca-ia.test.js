// Paso 4 del plan de TikTok (docs/plan-seguridad-tiktok.md): no borrar la "marca de IA" del archivo.
// Lo que se encontró con 8 clips reales de Runway (9 dic 2026): cada uno trae una caja 'uuid' de C2PA
// firmada por Runway y atada a los bytes del archivo. ffmpeg la pierde al unir clips o poner la voz.
// Entonces: 1 clip sin voz se entrega tal cual (con su C2PA) y lo que arma ffmpeg lleva una nota de texto.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { levantar, cuentaNueva } from './ayuda.js';
import { crearIaFalsa } from './ia-falsa.js';
import { crearRunwayFalso } from './runway-falso.js';
import { crearFastmossFalso } from './fastmoss-falso.js';
import { crearAlmacenFalso } from './almacen-falso.js';
import { audio, revisarMp4, videoSinSonido } from './medios.js';
import { guardarVideos, revisarVideos } from '../server/servicios/videos.js';
import { mezclarVozConVideo, notaIA, unirClips } from '../server/servicios/mezcla.js';

// El identificador de las cajas C2PA en MP4 (el mismo que traen los clips de Runway).
const UUID_C2PA = Buffer.from('d8fec3d61b0e483c92975828877ec481', 'hex');

/** Un MP4 de verdad con una caja C2PA de mentira al final (como un clip de Runway, sin firma real). */
function clipConC2PA(segundos = 2) {
  const relleno = Buffer.from('jumb....jumdc2pa....c2pa.hash.bmff....trainedAlgorithmicMedia....Runway AI');
  const caja = Buffer.alloc(8 + 16 + relleno.length);
  caja.writeUInt32BE(caja.length, 0);
  caja.write('uuid', 4, 'latin1');
  UUID_C2PA.copy(caja, 8);
  relleno.copy(caja, 24);
  return Buffer.concat([videoSinSonido(segundos), caja]);
}
const tieneC2PA = (bytes) => Buffer.from(bytes).includes(UUID_C2PA);

let s;
let rw;
let al;
before(async () => {
  rw = crearRunwayFalso();
  al = crearAlmacenFalso();
  s = await levantar({ ia: crearIaFalsa(), runway: rw, fastmoss: crearFastmossFalso(), almacen: al });
});
after(async () => {
  await s.cerrar();
});
beforeEach(() => {
  Object.assign(rw.control, { archivo: clipConC2PA(), resultado: 'listo' });
  Object.assign(al.control, { lista: false, fallarSubir: null, fallarBorrar: null });
});

const estado = async (c) => (await c.get('/api/estado')).json.estado;

/** Video listo. plan 'esencial': 1 clip (10 s); plan 'gratis': 2 clips (20 s), que se unen. */
async function videoListo({ plan = 'esencial' } = {}) {
  const c = s.cliente();
  const usuariaId = (await c.post('/api/cuenta/registro', cuentaNueva())).json.estado.usuaria.id;
  await c.patch('/api/perfil', { nicho: 'Belleza', seguidores: 340, modoGrabacion: 'sin_camara', objetivo: 'primeros_1000', onboardingCompleto: true });
  if (plan !== 'gratis') await s.db.query("update usuarias set plan = $2, periodo_creditos = '2000-01' where id = $1", [usuariaId, plan]);
  const b = (await c.post('/api/buscador', { consulta: 'serum' })).json.busqueda;
  const productoId = (await c.post(`/api/buscador/${b.id}/guardar`, { indice: 0 })).json.productoId;
  const p = await c.post(`/api/productos/${productoId}/videos`, { tipo: 'corto', indice: 1, costoAceptado: plan === 'gratis' ? 0 : 20 });
  assert.equal(p.estado, 201, JSON.stringify(p.json));
  rw.terminarProcesando('listo');
  await revisarVideos({ db: s.db, runway: rw, almacen: al });
  const v = (await estado(c)).videos[productoId].corto[0];
  assert.equal(v.estado, 'listo');
  // Pasos 2 y 3 (tienen sus pruebas): ya dijo que se ve igual y marcó las casillas.
  await c.post(`/api/videos/${v.id}/revision`, { igual: true });
  await c.post(`/api/videos/${v.id}/etiquetas-ia`, { ia: true, comercial: true });
  return { c, usuariaId, id: v.id };
}

async function bajar(c, id) {
  const r = await fetch(`${s.base}/api/videos/${id}/descargar`, { headers: { cookie: c.cookie } });
  assert.equal(r.status, 200);
  return Buffer.from(await r.arrayBuffer());
}

async function ponerVoz(usuariaId, videoId, tipo) {
  const bytes = audio(1, 'mp3');
  await s.db.query('insert into voces (id, usuaria_id, video_id, tipo, audio, mime, bytes) values ($1, $2, $3, $4, $5, $6, $7)', [
    crypto.randomUUID(),
    usuariaId,
    videoId,
    tipo,
    bytes,
    'audio/mpeg',
    bytes.length,
  ]);
}

test('la nota de IA dice qué se usó y nunca dice que es C2PA', () => {
  assert.equal(notaIA(), 'Hecho con IA: video de Runway (Gen-4 Turbo).');
  assert.equal(notaIA({ vozIA: true }), 'Hecho con IA: video de Runway (Gen-4 Turbo), voz de IA de ElevenLabs.');
  for (const n of [notaIA(), notaIA({ vozIA: true })]) assert.doesNotMatch(n, /c2pa|content credentials|credenciales/i);
});

test('1 clip y sin voz: se descarga tal cual llegó de Runway, con su C2PA', async () => {
  const { c, id } = await videoListo();
  const bytes = await bajar(c, id);
  assert.ok(bytes.equals(rw.control.archivo), 'byte por byte igual al de Runway');
  assert.ok(tieneC2PA(bytes));
});

test('1 clip y sin voz, guardado en el almacén: lo que se guarda y se descarga conserva el C2PA', async () => {
  al.control.lista = true;
  const { c, id } = await videoListo();
  await guardarVideos({ db: s.db, runway: rw, almacen: al, limite: 50 }); // también guarda los de otras pruebas
  const clave = (await s.db.query('select archivo_clave from videos where id = $1', [id])).rows[0].archivo_clave;
  assert.ok(clave, 'quedó guardado');
  assert.ok(tieneC2PA(al.archivos.get(clave).bytes), 'el guardado está intacto');
  const bytes = await bajar(c, id);
  assert.ok(bytes.equals(rw.control.archivo));
});

test('2 clips (video gratis): el archivo unido lleva la nota de IA en sus metadatos', async () => {
  const { c, id } = await videoListo({ plan: 'gratis' });
  const bytes = await bajar(c, id);
  const info = revisarMp4(bytes);
  assert.equal(info.comentario, notaIA());
  // Lo que se encontró: al unir, el C2PA de los clips no sobrevive (por eso va la nota).
  assert.equal(tieneC2PA(bytes), false);
});

test('con voz de IA: el archivo lleva la nota con la voz; con la voz de ella, sin la voz', async () => {
  const conIA = await videoListo();
  await ponerVoz(conIA.usuariaId, conIA.id, 'ia');
  const a = revisarMp4(await bajar(conIA.c, conIA.id));
  assert.deepEqual(a.tiposDeStream.sort(), ['audio', 'video']);
  assert.equal(a.comentario, notaIA({ vozIA: true }));

  const conReal = await videoListo();
  await ponerVoz(conReal.usuariaId, conReal.id, 'real');
  assert.equal(revisarMp4(await bajar(conReal.c, conReal.id)).comentario, notaIA());
});

test('unirClips y mezclarVozConVideo ponen la nota aunque la entrada ya tenga otra', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'vendiva-marca-'));
  try {
    const rutas = [1, 2].map((i) => {
      const r = path.join(carpeta, `clip-${i}.mp4`);
      fs.writeFileSync(r, clipConC2PA());
      return r;
    });
    const unido = path.join(carpeta, 'unido.mp4');
    await unirClips(rutas, unido);
    assert.equal(revisarMp4(fs.readFileSync(unido)).comentario, notaIA());

    const m = await mezclarVozConVideo({ rutaVideo: unido, audio: audio(1, 'mp3'), mime: 'audio/mpeg', vozIA: true });
    try {
      assert.equal(revisarMp4(fs.readFileSync(m.ruta)).comentario, notaIA({ vozIA: true }));
    } finally {
      await m.limpiar();
    }
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
});

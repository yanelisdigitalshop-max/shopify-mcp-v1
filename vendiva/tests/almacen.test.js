// El almacén real (server/fuentes/almacen.js) contra un servidor tipo S3 local de mentira:
// prueba que las órdenes que manda (subir, abrir con rango, listar y borrar) funcionan de punta a punta.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { crearAlmacen, configAlmacen } from '../server/fuentes/almacen.js';

const objetos = new Map(); // "bucket/clave" -> { bytes, tipo }
const pedidos = [];
let servidor;
let env;

function xml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

before(async () => {
  servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const [, bucket, ...resto] = url.pathname.split('/');
    const clave = decodeURIComponent(resto.join('/'));
    pedidos.push({ metodo: req.method, bucket, clave, firmado: /AWS4-HMAC-SHA256/.test(req.headers.authorization ?? '') });
    const partes = [];
    for await (const p of req) partes.push(p);
    const cuerpo = Buffer.concat(partes);
    const id = `${bucket}/${clave}`;

    if (req.method === 'PUT') {
      objetos.set(id, { bytes: cuerpo, tipo: req.headers['content-type'] });
      res.writeHead(200, { etag: '"x"' }).end();
    } else if (req.method === 'GET' && url.searchParams.get('list-type') === '2') {
      const prefijo = url.searchParams.get('prefix') ?? '';
      const claves = [...objetos.keys()].filter((k) => k.startsWith(`${bucket}/${prefijo}`)).map((k) => k.slice(bucket.length + 1));
      res.writeHead(200, { 'content-type': 'application/xml' }).end(
        `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>${bucket}</Name><Prefix>${xml(prefijo)}</Prefix><KeyCount>${claves.length}</KeyCount><IsTruncated>false</IsTruncated>${claves.map((k) => `<Contents><Key>${xml(k)}</Key><Size>1</Size></Contents>`).join('')}</ListBucketResult>`,
      );
    } else if (req.method === 'GET') {
      const o = objetos.get(id);
      if (!o) {
        res.writeHead(404, { 'content-type': 'application/xml' }).end('<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>no</Message></Error>');
        return;
      }
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      if (m) {
        const inicio = Number(m[1]);
        const fin = m[2] ? Math.min(Number(m[2]), o.bytes.length - 1) : o.bytes.length - 1;
        if (inicio >= o.bytes.length) {
          res.writeHead(416, { 'content-type': 'application/xml' }).end('<?xml version="1.0"?><Error><Code>InvalidRange</Code><Message>no</Message></Error>');
          return;
        }
        const parte = o.bytes.subarray(inicio, fin + 1);
        res.writeHead(206, { 'content-type': o.tipo, 'content-length': parte.length, 'content-range': `bytes ${inicio}-${fin}/${o.bytes.length}` }).end(parte);
        return;
      }
      res.writeHead(200, { 'content-type': o.tipo, 'content-length': o.bytes.length }).end(o.bytes);
    } else if (req.method === 'DELETE') {
      objetos.delete(id);
      res.writeHead(204).end();
    } else {
      res.writeHead(405).end();
    }
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  env = {
    VENDIVA_VIDEOS_ENDPOINT: `http://127.0.0.1:${servidor.address().port}`,
    VENDIVA_VIDEOS_REGION: 'auto',
    VENDIVA_VIDEOS_BUCKET: 'videos-prueba',
    VENDIVA_VIDEOS_ACCESS_KEY_ID: 'llave-de-prueba',
    VENDIVA_VIDEOS_SECRET_ACCESS_KEY: 'secreto-de-prueba',
    VENDIVA_VIDEOS_PATH_STYLE: '1',
  };
});
after(() => new Promise((ok) => servidor.close(ok)));

const leer = async (stream) => {
  const partes = [];
  for await (const p of stream) partes.push(p);
  return Buffer.concat(partes);
};

test('sin las 4 variables, el almacén no está conectado (y la app sigue con Runway)', () => {
  assert.equal(configAlmacen({}), null);
  assert.equal(crearAlmacen({}).lista(), false);
  const { VENDIVA_VIDEOS_SECRET_ACCESS_KEY, ...sinSecreto } = env;
  assert.equal(crearAlmacen(sinSecreto).lista(), false);
  assert.equal(crearAlmacen(env).lista(), true);
});

test('subir, abrir completo y por pedazos, y borrar todo lo de una cuenta', async () => {
  const al = crearAlmacen(env);
  const video = Buffer.alloc(5000, 7);
  video.write('inicio', 0);
  await al.subir('videos/u1/v1.mp4', video, 'video/mp4');
  await al.subir('videos/u1/v2.mp4', Buffer.from('otro'), 'video/mp4');
  await al.subir('videos/u2/v3.mp4', Buffer.from('de otra'), 'video/mp4');
  assert.ok(pedidos.every((p) => p.bucket === 'videos-prueba' && p.firmado), 'cada pedido va firmado al bucket');
  assert.equal(objetos.get('videos-prueba/videos/u1/v1.mp4').tipo, 'video/mp4');

  const todo = await al.abrir('videos/u1/v1.mp4');
  assert.equal(todo.tamano, 5000);
  assert.equal(todo.rango, null);
  assert.equal(todo.tipo, 'video/mp4');
  assert.equal(Buffer.compare(await leer(todo.cuerpo), video), 0);

  const parte = await al.abrir('videos/u1/v1.mp4', 'bytes=0-5');
  assert.equal(parte.tamano, 6);
  assert.equal(parte.rango, 'bytes 0-5/5000');
  assert.equal((await leer(parte.cuerpo)).toString(), 'inicio');

  await assert.rejects(al.abrir('videos/u1/v1.mp4', 'bytes=9999-'), { codigo: 'RANGO' });
  await assert.rejects(al.abrir('videos/u1/no-existe.mp4'), { codigo: 'NO_ESTA' });

  assert.equal(await al.borrarPrefijo('videos/u1/'), 2);
  assert.deepEqual([...objetos.keys()], ['videos-prueba/videos/u2/v3.mp4']);
  await al.borrar('videos/u2/v3.mp4');
  assert.equal(objetos.size, 0);
});

test('si el bucket no responde, el error lo dice claro (sin mostrar llaves)', async () => {
  const al = crearAlmacen({ ...env, VENDIVA_VIDEOS_ENDPOINT: 'http://127.0.0.1:1' });
  const err = await al.subir('videos/u/v.mp4', Buffer.from('x'), 'video/mp4').catch((e) => e);
  assert.equal(err.codigo, 'SUBIR_FALLO');
  assert.doesNotMatch(`${err.message} ${err.detalle}`, /secreto-de-prueba/);
});

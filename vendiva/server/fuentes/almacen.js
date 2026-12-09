// El almacén de los videos: un bucket tipo S3 (en producción, el bucket «videos» de Railway).
//
// Runway borra sus videos al poco tiempo (sus enlaces vencen en 24 a 48 horas y su manual
// dice que cada app guarde lo suyo). Por eso, en cuanto un video está listo, Vendiva lo
// guarda aquí y desde entonces lo muestra y lo descarga desde aquí.
//
// Variables de entorno (las llaves NUNCA en el código ni en el chat):
//   VENDIVA_VIDEOS_ENDPOINT, VENDIVA_VIDEOS_REGION, VENDIVA_VIDEOS_BUCKET,
//   VENDIVA_VIDEOS_ACCESS_KEY_ID, VENDIVA_VIDEOS_SECRET_ACCESS_KEY
//   (opcional) VENDIVA_VIDEOS_PATH_STYLE=1 si el proveedor pide direcciones tipo /bucket/archivo.
// Sin ellas, la app sigue como antes (mostrando el video desde Runway).

export class ErrorAlmacen extends Error {
  constructor(codigo, mensaje, { detalle } = {}) {
    super(mensaje);
    this.name = 'ErrorAlmacen';
    this.codigo = codigo;
    this.detalle = detalle;
  }
}

const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function configAlmacen(env = process.env) {
  const c = {
    endpoint: texto(env.VENDIVA_VIDEOS_ENDPOINT),
    region: texto(env.VENDIVA_VIDEOS_REGION) ?? 'auto',
    bucket: texto(env.VENDIVA_VIDEOS_BUCKET),
    accessKeyId: texto(env.VENDIVA_VIDEOS_ACCESS_KEY_ID),
    secretAccessKey: texto(env.VENDIVA_VIDEOS_SECRET_ACCESS_KEY),
    pathStyle: env.VENDIVA_VIDEOS_PATH_STYLE === '1',
  };
  return c.endpoint && c.bucket && c.accessKeyId && c.secretAccessKey ? c : null;
}

const detalleDe = (err) => `${err?.name ?? 'error'}${err?.$metadata?.httpStatusCode ? ` (HTTP ${err.$metadata.httpStatusCode})` : ''}: ${String(err?.message ?? err).slice(0, 160)}`;

/** Un almacén conectado al bucket. Mismo contrato que el de mentira de las pruebas. */
export function crearAlmacen(env = process.env) {
  let conexion = null;
  async function s3() {
    const c = configAlmacen(env);
    if (!c) throw new ErrorAlmacen('SIN_ALMACEN', 'El almacén de videos no está conectado.');
    if (!conexion) {
      const sdk = await import('@aws-sdk/client-s3');
      conexion = {
        sdk,
        bucket: c.bucket,
        cliente: new sdk.S3Client({
          endpoint: c.endpoint,
          region: c.region,
          credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
          forcePathStyle: c.pathStyle,
          // Los almacenes tipo S3 que no son de Amazon no siempre aceptan las sumas de
          // verificación nuevas del SDK: solo se mandan cuando hacen falta.
          requestChecksumCalculation: 'WHEN_REQUIRED',
          responseChecksumValidation: 'WHEN_REQUIRED',
        }),
      };
    }
    return conexion;
  }

  return {
    lista: () => Boolean(configAlmacen(env)),

    /** Guarda un archivo completo (Buffer). */
    async subir(clave, bytes, tipo = 'application/octet-stream') {
      const { sdk, cliente, bucket } = await s3();
      try {
        await cliente.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: clave, Body: bytes, ContentType: tipo, ContentLength: bytes.length }));
      } catch (err) {
        throw new ErrorAlmacen('SUBIR_FALLO', 'No se pudo guardar el video.', { detalle: detalleDe(err) });
      }
    },

    /**
     * Abre un archivo, completo o un pedazo (rango "bytes=inicio-fin", como lo pide el navegador).
     * Devuelve { cuerpo (stream de Node), tamano, rango ("bytes a-b/total" o null), tipo }.
     */
    async abrir(clave, rango = null) {
      const { sdk, cliente, bucket } = await s3();
      try {
        const r = await cliente.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: clave, ...(rango ? { Range: rango } : {}) }));
        return { cuerpo: r.Body, tamano: Number(r.ContentLength), rango: r.ContentRange ?? null, tipo: r.ContentType ?? 'video/mp4' };
      } catch (err) {
        const estado = err?.$metadata?.httpStatusCode;
        if (estado === 416 || err?.name === 'InvalidRange') throw new ErrorAlmacen('RANGO', 'Rango inválido.', { detalle: detalleDe(err) });
        if (estado === 404 || err?.name === 'NoSuchKey') throw new ErrorAlmacen('NO_ESTA', 'Ese video no está guardado.', { detalle: detalleDe(err) });
        throw new ErrorAlmacen('ABRIR_FALLO', 'No se pudo abrir el video guardado.', { detalle: detalleDe(err) });
      }
    },

    async borrar(clave) {
      const { sdk, cliente, bucket } = await s3();
      await cliente.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: clave }));
    },

    /** Borra todo lo que empieza con `prefijo` (por ejemplo, los videos de una cuenta). */
    async borrarPrefijo(prefijo) {
      const { sdk, cliente, bucket } = await s3();
      let token;
      let borrados = 0;
      do {
        const r = await cliente.send(new sdk.ListObjectsV2Command({ Bucket: bucket, Prefix: prefijo, ContinuationToken: token }));
        for (const o of r.Contents ?? []) {
          await cliente.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: o.Key }));
          borrados++;
        }
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return borrados;
    },
  };
}

/** El almacén real (lee las variables de entorno al usarse). */
export const almacenReal = crearAlmacen();

// Un almacén de videos de mentira (en memoria), con el mismo contrato que server/fuentes/almacen.js.
import { Readable } from 'node:stream';
import { ErrorAlmacen } from '../server/fuentes/almacen.js';

export function crearAlmacenFalso() {
  const archivos = new Map(); // clave -> { bytes, tipo }
  const control = { lista: true, fallarSubir: null, fallarBorrar: null };
  return {
    archivos,
    control,
    lista: () => control.lista,
    async subir(clave, bytes, tipo = 'application/octet-stream') {
      if (control.fallarSubir) throw control.fallarSubir;
      archivos.set(clave, { bytes: Buffer.from(bytes), tipo });
    },
    async abrir(clave, rango = null) {
      const a = archivos.get(clave);
      if (!a) throw new ErrorAlmacen('NO_ESTA', 'Ese video no está guardado.');
      const total = a.bytes.length;
      let parte = a.bytes;
      let contentRange = null;
      const m = rango && /^bytes=(\d*)-(\d*)$/.exec(rango);
      if (m) {
        const inicio = m[1] ? Number(m[1]) : total - Number(m[2]);
        const fin = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
        if (inicio > fin || inicio >= total) throw new ErrorAlmacen('RANGO', 'Rango inválido.');
        parte = a.bytes.subarray(inicio, fin + 1);
        contentRange = `bytes ${inicio}-${fin}/${total}`;
      }
      return { cuerpo: Readable.from([parte]), tamano: parte.length, rango: contentRange, tipo: a.tipo };
    },
    async borrar(clave) {
      if (control.fallarBorrar) throw control.fallarBorrar;
      archivos.delete(clave);
    },
    async borrarPrefijo(prefijo) {
      let n = 0;
      for (const k of [...archivos.keys()]) if (k.startsWith(prefijo)) { archivos.delete(k); n++; }
      return n;
    },
  };
}

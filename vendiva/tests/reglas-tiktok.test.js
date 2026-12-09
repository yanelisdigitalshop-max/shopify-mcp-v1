// Paso 6 del plan de TikTok (docs/plan-seguridad-tiktok.md): la pantalla «Reglas de TikTok para no
// tener problemas» existe, dice lo que pide el plan, y se llega desde Cuenta y desde cada video.
// Las pantallas se compilan con rolldown (viene con Vite) y se dibujan con react-dom/server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rolldown } from 'rolldown';
import { MAX_PUBLICACIONES_POR_DIA, REGLAS_TIKTOK } from '../shared/datos.js';
import { TERMINOS, VERSION_TERMINOS } from '../shared/terminos.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (archivo) => fs.readFileSync(path.join(RAIZ, archivo), 'utf8');

let carpeta;
let m; // las pantallas compiladas
before(async () => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'vendiva-reglas-'));
  const entrada = path.join(carpeta, 'entrada.jsx');
  const src = (archivo) => pathToFileURL(path.join(RAIZ, archivo)).href;
  fs.writeFileSync(
    entrada,
    `export { renderToStaticMarkup } from ${JSON.stringify(path.join(RAIZ, 'node_modules', 'react-dom', 'server.node.js'))};
export { createElement } from ${JSON.stringify(path.join(RAIZ, 'node_modules', 'react', 'index.js'))};
export { Reglas, EnlaceReglas } from ${JSON.stringify(fileURLToPath(src('src/pantallas/Reglas.jsx')))};
`,
  );
  const b = await rolldown({ input: entrada, platform: 'node', logLevel: 'silent', cwd: RAIZ });
  await b.write({ file: path.join(carpeta, 'salida.mjs'), format: 'esm' });
  await b.close();
  m = await import(pathToFileURL(path.join(carpeta, 'salida.mjs')).href);
});
after(() => {
  if (carpeta) fs.rmSync(carpeta, { recursive: true, force: true });
});

const dibujar = (Componente, props) => m.renderToStaticMarkup(m.createElement(Componente, props));
const sinEtiquetas = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

test('las reglas dicen lo que pide el plan, en 8 viñetas cortas', () => {
  assert.equal(REGLAS_TIKTOK.titulo, 'Reglas de TikTok para no tener problemas');
  assert.equal(REGLAS_TIKTOK.revisado, 'Revisado: 9 dic 2026');
  assert.deepEqual(REGLAS_TIKTOK.reglas, [
    'Enciende «Contenido generado por IA» en todo video o voz hecho con IA.',
    'Enciende el aviso de contenido comercial en los videos de afiliada.',
    'Solo di "yo lo uso" si es verdad y lo dices tú, con tu voz y tu cara.',
    'Nada de promesas médicas ni resultados garantizados.',
    'El producto tiene que verse como es.',
    'No subas el mismo video en varias cuentas; mezcla tus manos o tu voz con el video de IA.',
    `No más de ${MAX_PUBLICACIONES_POR_DIA} publicaciones al día.`,
    'Las reglas cambian: revisa el Seller Center de TikTok.',
  ]);
  assert.match(REGLAS_TIKTOK.intro, /según las reglas de TikTok/);
  // Se lee en menos de un minuto (a unas 200 palabras por minuto, con margen).
  const palabras = [REGLAS_TIKTOK.titulo, REGLAS_TIKTOK.intro, ...REGLAS_TIKTOK.reglas].join(' ').split(/\s+/).length;
  assert.ok(palabras < 150, `${palabras} palabras`);
  // Sin números de artículo inventados.
  assert.doesNotMatch(JSON.stringify(REGLAS_TIKTOK), /art[ií]culo|secci[oó]n \d|§/i);
});

test('la pantalla se dibuja con el título, la fecha de revisión y todas las reglas', () => {
  const texto = sinEtiquetas(dibujar(m.Reglas, { irA: () => {}, foco: null }));
  assert.match(texto, /Reglas de TikTok para no tener problemas/);
  assert.match(texto, /Revisado: 9 dic 2026/);
  for (const r of REGLAS_TIKTOK.reglas) assert.ok(texto.includes(r), `falta: ${r}`);
  assert.match(texto, /Volver/);
});

test('la pantalla está registrada en la app (#reglas)', () => {
  const app = leer('src/App.jsx');
  assert.match(app, /import \{ Reglas \} from '\.\/pantallas\/Reglas\.jsx'/);
  assert.match(app, /const PANTALLAS = \{[^}]*reglas: Reglas[^}]*\}/);
});

test('se llega desde Cuenta y desde el recuadro morado de cada video', () => {
  const enlace = sinEtiquetas(dibujar(m.EnlaceReglas, { irA: () => {} }));
  assert.match(enlace, /Ver las reglas de TikTok/);

  const cuenta = leer('src/pantallas/Cuenta.jsx');
  assert.match(cuenta, /<EnlaceReglas irA=\{irA\} volver=\{\{ volverA: 'cuenta' \}\} \/>/);

  const videos = leer('src/pantallas/Videos.jsx');
  const recuadro = videos.slice(videos.indexOf('export function AvisoEtiquetaIA'));
  assert.match(recuadro, /bg-violet-50/, 'es el recuadro morado');
  assert.match(recuadro.slice(0, recuadro.indexOf('\n}')), /<EnlaceReglas[^>]*volverA: 'hoy', volverFoco: \{ productoId \}/);
  assert.match(videos, /<AvisoEtiquetaIA vozIA=\{[^}]+\} irA=\{irA\} productoId=\{producto\.id\} \/>/);
});

test('«Volver» regresa a donde estaba (Cuenta o el mismo producto)', () => {
  // Se dibuja igual venga de donde venga.
  assert.match(dibujar(m.Reglas, { irA: () => {}, foco: { volverA: 'hoy', volverFoco: { productoId: 'p1' } } }), /Volver/);
  // El enlace manda adónde volver, y «Volver» lo usa (sin datos, vuelve a Cuenta).
  const fuente = leer('src/pantallas/Reglas.jsx');
  assert.match(fuente, /foco\?\.volverA \? irA\(foco\.volverA, foco\.volverFoco \?\? null\) : irA\('cuenta'\)/);
  assert.match(fuente, /onClick=\{\(\) => irA\('reglas', volver\)\}/);
});

test('términos: borrador de «tú decides qué publicas», marcado para revisar con el abogado', () => {
  const s = TERMINOS.find((t) => /TikTok/.test(t.titulo));
  assert.ok(s, 'falta la sección');
  assert.match(s.titulo, /borrador para revisar con el abogado/);
  assert.match(s.texto, /^Tú decides qué publicas en TikTok y eres responsable de cumplir sus reglas; Vendiva te ayuda a cumplirlas\./);
  assert.equal(VERSION_TERMINOS, 'borrador-2026-12-09', 'el texto cambió, la versión también');
});

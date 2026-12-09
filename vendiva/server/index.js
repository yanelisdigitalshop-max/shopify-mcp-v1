// Arranque del servidor de Vendiva.
//   npm run dev    -> desarrollo (interfaz con recarga en caliente, base local)
//   npm start      -> producción (sirve la interfaz ya construida en dist/)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { leerConfig } from './config.js';
import { abrirBase } from './db/index.js';
import { migrar } from './db/migrar.js';
import { crearApp } from './app.js';
import { borrarSesionesVencidas } from './auth/sesiones.js';
import { iniciarRevisorVideos } from './servicios/videos.js';
import { runwayReal } from './fuentes/runway.js';
import { almacenReal } from './fuentes/almacen.js';
import { fcmReal } from './fuentes/fcm.js';
import { iniciarAvisos } from './servicios/avisos.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function servirInterfaz(app, config) {
  if (!config.produccion) {
    const { createServer } = await import('vite');
    const vite = await createServer({ root: RAIZ, server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
    return;
  }

  const dist = path.join(RAIZ, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    throw new Error('Falta la carpeta dist/. Ejecuta "npm run build" antes de "npm start".');
  }
  // Los archivos con huella en el nombre pueden guardarse un año; index.html nunca.
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

async function main() {
  const config = leerConfig();
  const db = await abrirBase(config);
  const aplicadas = await migrar(db);
  if (aplicadas.length) console.log(`[db] migraciones aplicadas: ${aplicadas.join(', ')}`);

  const app = crearApp({ db, config });
  await servirInterfaz(app, config);

  // Express 5 llama a esta función también cuando NO pudo arrancar (con el error): sin revisarlo
  // decía «Vendiva lista» aunque el puerto estuviera ocupado por otra Vendiva vieja.
  const servidor = app.listen(config.puerto, (err) => {
    if (err) return noArranco(err);
    console.log(`Vendiva lista en http://localhost:${config.puerto}`);
    console.log(`  base de datos: ${db.motor === 'postgres' ? 'PostgreSQL' : `local (${config.dirDatosLocales})`}`);
    console.log(`  Claude: ${config.anthropic.llaveConfigurada ? 'llave puesta' : 'falta la llave (VENDIVA_ANTHROPIC_API_KEY)'}`);
    console.log(`  FastMoss: ${config.fastmoss.llaveConfigurada ? 'llave puesta' : 'falta la llave (VENDIVA_FASTMOSS_CLIENT_SECRET)'}`);
    console.log(`  Runway: ${config.runway.llaveConfigurada ? 'llave puesta' : 'falta la llave (VENDIVA_RUNWAY_API_KEY)'}`);
    console.log(`  Stripe: ${config.pagos.llaveConfigurada ? `llave puesta (modo ${config.pagos.modo})` : 'falta la llave (VENDIVA_STRIPE_SECRET_KEY)'}`);
    console.log(`  Firebase (avisos): ${fcmReal.lista() ? 'credenciales puestas' : 'faltan (VENDIVA_FIREBASE_CUENTA_SERVICIO)'}`);
    console.log(`  ElevenLabs: ${config.elevenlabs.llaveConfigurada ? 'llave puesta' : 'falta la llave (VENDIVA_ELEVENLABS_API_KEY)'}`);
    console.log(`  Almacén de videos: ${almacenReal.lista() ? 'conectado' : 'falta conectarlo (VENDIVA_VIDEOS_*): los videos se ven desde Runway y se pierden cuando Runway los borra'}`);
  });
  // Si ya hay otra Vendiva abierta (por ejemplo, en otra ventana), se dice claro en vez de caerse.
  function noArranco(err) {
    if (err.code === 'EADDRINUSE') {
      console.error(`Vendiva NO arrancó: el puerto ${config.puerto} ya está en uso. Seguramente hay otra ventana con Vendiva abierta (la versión vieja). Ciérrala con Ctrl+C y vuelve a arrancar.`);
    } else {
      console.error('Vendiva no pudo arrancar:', err.message);
    }
    process.exit(1);
  }
  servidor.on('error', noArranco);

  // Recoge los videos que Runway termina (tardan de 1 a 5 minutos).
  const pararRevisor = iniciarRevisorVideos({ db, runway: runwayReal, almacen: almacenReal });
  // Parte 8: avisa en el teléfono cuando le toca publicar (cada minuto).
  const pararAvisos = iniciarAvisos({ db, fcm: fcmReal });

  const limpieza = setInterval(() => borrarSesionesVencidas(db).catch(() => {}), 6 * 60 * 60 * 1000);
  limpieza.unref();

  const apagar = () => {
    clearInterval(limpieza);
    pararRevisor();
    pararAvisos();
    servidor.close(async () => {
      await db.close().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
}

main().catch((err) => {
  console.error('Vendiva no pudo arrancar:', err.message);
  process.exit(1);
});

// Créditos de prueba, SOLO en la computadora de la dueña (nunca en el hosting, nunca con cobros).
//
//   npm run creditos:prueba                    (si hay una sola cuenta, se usa esa)
//   npm run creditos:prueba -- tucorreo@ejemplo.com
//
// Le pone a esa cuenta 100 créditos de video (como de paquete: no vencen) y 100 de texto, y le
// devuelve el video gratis y las voces de IA del mes, para probar sin comprar nada en Stripe.
// Queda anotado en sus movimientos como «prueba_local».
//
// Se niega si: es producción, la base no está en esta computadora, o la app está abierta (la base
// local no se puede abrir desde dos programas a la vez: primero se cierra la app con Ctrl + C).

import { leerConfig } from '../config.js';
import { abrirBase } from '../db/index.js';
import { migrar } from '../db/migrar.js';
import { anotarMovimiento } from '../servicios/creditos.js';

export const CREDITOS_PRUEBA = { video: 100, texto: 100 };

/** Por qué no se puede usar aquí, o null si se puede. */
export function motivoParaNegarse(config, env = process.env) {
  if (config.produccion || env.NODE_ENV === 'production') return 'Esto es solo para tu computadora: aquí la app está en modo producción.';
  if (config.databaseUrl) {
    let host = '';
    try {
      host = new URL(config.databaseUrl).hostname;
    } catch {
      /* dirección rara: se trata como lejana */
    }
    if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) return 'La base de datos no está en esta computadora (DATABASE_URL apunta a otro lugar). No se tocan cuentas de verdad.';
  }
  return null;
}

export async function darCreditosPrueba(db, { correo = null } = {}) {
  return db.tx(async (t) => {
    let u;
    if (correo) {
      u = (await t.query('select * from usuarias where lower(correo) = lower($1) for update', [correo.trim()])).rows[0];
      if (!u) throw new Error(`No hay ninguna cuenta con el correo ${correo.trim()}.`);
    } else {
      const todas = (await t.query('select id, correo from usuarias order by creada_en')).rows;
      if (todas.length === 0) throw new Error('Todavía no hay ninguna cuenta. Crea una en la app y vuelve a intentarlo.');
      if (todas.length > 1) {
        throw new Error(`Hay ${todas.length} cuentas. Escribe el correo de la que quieres, así:\n  npm run creditos:prueba -- tucorreo@ejemplo.com\nCuentas: ${todas.map((x) => x.correo).join(', ')}`);
      }
      u = (await t.query('select * from usuarias where id = $1 for update', [todas[0].id])).rows[0];
    }
    const { video, texto } = CREDITOS_PRUEBA;
    const r = await t.query(
      `update usuarias set creditos_paquete = creditos_paquete + $2, creditos_plan = creditos_plan + $3,
              video_gratis_usado = false, voces_ia_mes = 0, actualizada_en = now()
        where id = $1 returning correo, plan, creditos_plan, creditos_video_plan, creditos_paquete`,
      [u.id, video, texto],
    );
    await anotarMovimiento(t, { usuariaId: u.id, bolsa: 'paquete', cantidad: video, motivo: 'prueba_local' });
    await anotarMovimiento(t, { usuariaId: u.id, bolsa: 'plan', cantidad: texto, motivo: 'prueba_local' });
    return r.rows[0];
  });
}

/** ¿La app está abierta en esta computadora? (entonces la base local está en uso) */
async function appAbierta(puerto) {
  try {
    await fetch(`http://127.0.0.1:${puerto}/api/salud`, { signal: AbortSignal.timeout(1500) });
    return true; // algo contestó en ese puerto
  } catch {
    return false;
  }
}

// Uso directo: npm run creditos:prueba
if (process.argv[1]?.endsWith('creditos-prueba.js')) {
  const config = leerConfig();
  const no = motivoParaNegarse(config);
  if (no) {
    console.error(`No se pusieron créditos. ${no}`);
    process.exit(1);
  }
  if (!config.databaseUrl && (await appAbierta(config.puerto))) {
    console.error('No se pusieron créditos: la app está abierta. Ciérrala primero (Ctrl + C en su ventana) y vuelve a escribir el comando.');
    process.exit(1);
  }
  const db = await abrirBase(config);
  try {
    await migrar(db);
    const u = await darCreditosPrueba(db, { correo: process.argv[2] ?? null });
    console.log(`Listo: créditos de prueba para ${u.correo} (plan ${u.plan}).`);
    console.log(`  Créditos de texto: ${u.creditos_plan}`);
    console.log(`  Créditos de video: ${u.creditos_video_plan + u.creditos_paquete} (${u.creditos_paquete} de paquete)`);
    console.log('  El video gratis y las voces de IA del mes quedaron disponibles otra vez.');
    console.log('Ahora abre la app de nuevo con: npm run dev');
  } catch (err) {
    console.error(`No se pusieron créditos. ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

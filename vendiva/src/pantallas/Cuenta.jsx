// Mi cuenta: ver y corregir sus datos, su actividad reciente y cerrar sesión.

import { useState } from 'react';
import { Check, FileText, LogOut, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import { MODOS_GRABACION, NEGOCIO, OBJETIVOS, PLANES, REDES, formatoNumero, objetivoDisponible } from '../../shared/datos.js';
import { AvisoError, Boton, Campo, Hoja, Opcion, Tarjeta } from '../componentes/base.jsx';
import { useAccion, useEstado } from '../estado/Estado.jsx';
import { BotonAtras } from './Acceso.jsx';
import { EnlaceReglas } from './Reglas.jsx';
import { AvisoMetaQuitada } from '../componentes/AvisoMetaQuitada.jsx';
import { ICONO_MODO, ICONO_OBJETIVO } from './Registro.jsx';

const USUARIOS_REDES = [
  { red: 'instagram', nombre: 'Instagram', campo: 'usuarioInstagram', max: 30 },
  { red: 'facebook', nombre: 'Facebook', campo: 'usuarioFacebook', max: 50 },
  { red: 'pinterest', nombre: 'Pinterest', campo: 'usuarioPinterest', max: 30 },
];

const cuando = (iso) => new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

function describir({ tipo, detalle }) {
  switch (tipo) {
    case 'cuenta_creada':
      return 'Creaste tu cuenta';
    case 'registro_completo':
      return 'Terminaste tu registro';
    case 'seguidores_actualizados':
      return `Actualizaste tus seguidores: de ${formatoNumero(detalle.antes)} a ${formatoNumero(detalle.ahora)}`;
    case 'producto_agregado':
      return `Agregaste «${detalle.nombre}»`;
    case 'producto_editado':
      return `Editaste «${detalle.nombre}»`;
    case 'producto_borrado':
      return `Borraste «${detalle.nombre}»`;
    case 'creacion': {
      const que = { guiones: '3 guiones', guion_en_vivo: 'un guion de en vivo', respuestas_comentarios: '3 respuestas para comentarios' }[detalle.tipo];
      if (!que) return null;
      return `Creaste ${que} para «${detalle.nombre}»${detalle.creditos ? ` (${detalle.creditos} créditos)` : ''}`;
    }
    case 'pago_plan':
      return detalle.antes === detalle.plan ? `Se cobró tu plan ${PLANES[detalle.plan]?.nombre ?? ''}` : `Pasaste al plan ${PLANES[detalle.plan]?.nombre ?? detalle.plan}`;
    case 'pago_paquete':
      return `Compraste el paquete ${detalle.nombre} (${formatoNumero(detalle.creditos)} créditos de video)`;
    case 'pago_fallido':
      return 'Tu cobro mensual no pasó';
    case 'plan_programado':
      return `Cambiaste a ${PLANES[detalle.a]?.nombre ?? detalle.a} desde tu próximo cobro`;
    case 'plan_cancelado':
      return 'Cancelaste tu plan';
    case 'plan_reanudado':
      return 'Seguiste con tu plan';
    case 'vuelta_a_gratis':
      return 'Volviste al plan Gratis';
    case 'textos_redes':
      return `Creaste textos para tus redes de «${detalle.titulo}»${detalle.creditos ? ` (${detalle.creditos} créditos)` : ''}`;
    case 'vitrina_actualizada':
      return `Escribiste la calificación de tu vitrina: ${String(detalle.estrellas).replace('.', ',')} estrellas`;
    case 'publicacion_programada':
      return `Programaste «${detalle.titulo}»`;
    case 'publicacion_hecha':
      return `Publicaste «${detalle.titulo}»`;
    default:
      return null;
  }
}

/** Parte 8: borrar la cuenta. Se explica todo lo que pasa y se pide la contraseña. */
function HojaBorrar({ abierta, alCerrar }) {
  const { datos, acciones } = useEstado();
  const [contrasena, setContrasena] = useState('');
  const borrar = useAccion((c) => acciones.borrarCuenta(c));
  const conPlan = Boolean(datos.pagos?.suscripcion);
  const cerrar = () => {
    if (borrar.cargando) return;
    setContrasena('');
    borrar.limpiar();
    alCerrar();
  };
  return (
    <Hoja abierta={abierta} alCerrar={cerrar} titulo="Borrar mi cuenta">
      <ul className="space-y-2.5 text-base leading-snug text-stone-800">
        {conPlan && (
          <li className="rounded-2xl bg-amber-100 px-4 py-3 font-semibold text-amber-950">
            Tu plan {datos.plan.nombre} se cancela ahora mismo y no se te vuelve a cobrar. No hay reembolso del mes ya pagado.
          </li>
        )}
        <li>Se borra todo lo tuyo: perfil, productos, guiones, videos, voces, calendario, vitrina y créditos (también los de paquetes).</li>
        <li className="font-semibold text-stone-900">No se puede deshacer.</li>
      </ul>
      <form
        className="mt-5 space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (contrasena) borrar.ejecutar(contrasena);
        }}
      >
        <Campo
          etiqueta="Escribe tu contraseña para confirmar"
          type="password"
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => setContrasena(e.target.value)}
          error={borrar.error?.campos?.contrasena}
        />
        {borrar.error && !borrar.error.campos && <AvisoError error={borrar.error} alReintentar={borrar.reintentar} reintentando={borrar.cargando} />}
        <Boton type="submit" variante="peligro" icono={Trash2} cargando={borrar.cargando} textoCargando="Borrando…" disabled={!contrasena}>
          Borrar mi cuenta para siempre
        </Boton>
        <Boton variante="secundario" onClick={cerrar} disabled={borrar.cargando}>
          No, quedarme
        </Boton>
      </form>
    </Hoja>
  );
}

export function Cuenta({ alVolver, irA }) {
  const { datos, acciones, metaQuitada: metaQuitadaAntes } = useEstado();
  const { usuaria, perfil, historial } = datos;
  const [guardado, setGuardado] = useState(false);
  const guardar = useAccion(acciones.guardarPerfil, { alExito: () => setGuardado(true) });
  const salir = useAccion(acciones.salir);
  const [borrar, setBorrar] = useState(false);
  // Las metas dependen de sus seguidores, con la misma regla que el registro.
  const metas = OBJETIVOS.map((o) => ({ ...o, ...objetivoDisponible(o.id, perfil.seguidores) }));
  // Si la meta guardada ya no es posible (bajaron sus seguidores), se quita y se le pide otra.
  const metaQuitada = perfil.objetivo && !objetivoDisponible(perfil.objetivo, perfil.seguidores).disponible ? OBJETIVOS.find((o) => o.id === perfil.objetivo) : null;
  const [f, setF] = useState({
    nombre: usuaria.nombre,
    telefono: usuaria.telefono,
    nicho: perfil.nicho ?? '',
    modoGrabacion: perfil.modoGrabacion,
    objetivo: metaQuitada ? null : perfil.objetivo,
    usuarioTiktok: perfil.usuarioTiktok ?? '',
    usuarioInstagram: perfil.usuarioInstagram ?? '',
    usuarioFacebook: perfil.usuarioFacebook ?? '',
    usuarioPinterest: perfil.usuarioPinterest ?? '',
    redes: perfil.redes,
  });
  const poner = (campo, valor) => {
    setGuardado(false);
    setF((v) => ({ ...v, [campo]: valor }));
  };
  const alternarRed = (id) => poner('redes', f.redes.includes(id) ? f.redes.filter((x) => x !== id) : [...f.redes, id]);
  const errores = guardar.error?.campos ?? {};

  const enviar = (e) => {
    e.preventDefault();
    setGuardado(false);
    // Los usuarios de las redes que no marcó no se mandan: así un dato escondido no frena el guardado.
    const cambios = { ...f };
    for (const u of USUARIOS_REDES) if (!f.redes.includes(u.red)) delete cambios[u.campo];
    guardar.ejecutar(cambios);
  };

  const actividad = historial.map((h) => ({ ...h, texto: describir(h) })).filter((h) => h.texto).slice(0, 6);

  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-center gap-2">
        <BotonAtras onClick={alVolver} />
        <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-stone-900">Mi cuenta</h1>
      </div>

      <form onSubmit={enviar} noValidate className="mt-5 space-y-8">
        <section className="space-y-4" aria-label="Tus datos">
          <Campo etiqueta="Tu nombre completo" autoComplete="name" value={f.nombre} onChange={(e) => poner('nombre', e.target.value)} error={errores.nombre} />
          <Campo etiqueta="Tu teléfono" type="tel" inputMode="tel" autoComplete="tel" value={f.telefono} onChange={(e) => poner('telefono', e.target.value)} error={errores.telefono} />
          <div>
            <p className="mb-1.5 text-base font-semibold text-stone-800">Tu correo</p>
            <p className="flex min-h-14 items-center gap-3 rounded-2xl bg-stone-100 px-4 text-lg text-stone-700">
              <Mail className="h-5 w-5 shrink-0 text-stone-500" aria-hidden="true" />
              <span className="truncate">{usuaria.correo}</span>
            </p>
          </div>
        </section>

        <section className="space-y-4" aria-label="Tu negocio">
          <h2 className="text-xl font-bold tracking-tight text-stone-900">Tu negocio</h2>
          <Campo etiqueta="Mi nicho" value={f.nicho} onChange={(e) => poner('nicho', e.target.value)} error={errores.nicho} maxLength={60} />
          <fieldset>
            <legend className="mb-2 text-base font-semibold text-stone-800">Cómo prefiero grabar</legend>
            <div className="space-y-3" role="radiogroup">
              {MODOS_GRABACION.map((m) => (
                <Opcion key={m.id} activa={f.modoGrabacion === m.id} alElegir={() => poner('modoGrabacion', m.id)} titulo={m.nombre} detalle={m.detalle} icono={ICONO_MODO[m.id]} />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-base font-semibold text-stone-800">Mi objetivo</legend>
            {/* Su meta ya no es posible: la quitó el servidor al bajar sus seguidores, o la guardada ya no vale. */}
            {!f.objetivo && (metaQuitada || !perfil.objetivo) && (
              <AvisoMetaQuitada className="mb-3" metaId={metaQuitada?.id ?? metaQuitadaAntes} seguidores={perfil.seguidores} cierre="Elige otra para guardar tus cambios." />
            )}
            <div className="space-y-3" role="radiogroup">
              {metas.map((o) => (
                <Opcion
                  key={o.id}
                  activa={f.objetivo === o.id}
                  alElegir={() => poner('objetivo', o.id)}
                  titulo={o.nombre}
                  icono={ICONO_OBJETIVO[o.id]}
                  bloqueada={!o.disponible}
                  motivo={o.motivo}
                />
              ))}
            </div>
          </fieldset>
        </section>

        <section className="space-y-4" aria-label="Tus redes">
          <h2 className="text-xl font-bold tracking-tight text-stone-900">Tus redes</h2>
          <Campo
            etiqueta="Tu usuario de TikTok"
            antes="@"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={f.usuarioTiktok}
            onChange={(e) => poner('usuarioTiktok', e.target.value.replace(/^@+/, '').replace(/\s/g, ''))}
            error={errores.usuarioTiktok}
            maxLength={24}
          />
          <div className="grid grid-cols-2 gap-3">
            {REDES.map((r) => (
              <Opcion key={r.id} multiple activa={f.redes.includes(r.id)} alElegir={() => alternarRed(r.id)} titulo={r.nombre} />
            ))}
          </div>
          {/* Parte 6: solo para las redes que marcó. Opcionales; nunca contraseñas. */}
          {USUARIOS_REDES.filter((u) => f.redes.includes(u.red)).map((u) => (
            <Campo
              key={u.red}
              etiqueta={`Tu usuario de ${u.nombre} (opcional)`}
              antes="@"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={f[u.campo]}
              onChange={(e) => poner(u.campo, e.target.value.replace(/^@+/, '').replace(/\s/g, ''))}
              error={errores[u.campo]}
              maxLength={u.max}
            />
          ))}
          <p className="text-base leading-snug text-stone-600">Vendiva nunca te pide la contraseña de tus redes, no entra a tus cuentas y no publica por ti.</p>
        </section>

        <div className="space-y-3">
          {guardar.error && !guardar.error.campos && <AvisoError error={guardar.error} alReintentar={guardar.reintentar} reintentando={guardar.cargando} />}
          {guardado && (
            <p className="anim-entrar flex items-center gap-2 rounded-2xl bg-amber-100 px-4 py-3 text-base font-semibold text-amber-950" role="status">
              <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" />
              Cambios guardados
            </p>
          )}
          <Boton type="submit" cargando={guardar.cargando} textoCargando="Guardando…" disabled={!f.objetivo}>
            Guardar cambios
          </Boton>
        </div>
      </form>

      {actividad.length > 0 && (
        <section className="mt-10" aria-labelledby="titulo-actividad">
          <h2 id="titulo-actividad" className="text-xl font-bold tracking-tight text-stone-900">
            Tu actividad reciente
          </h2>
          <Tarjeta className="mt-3 divide-y divide-stone-100 px-5">
            {actividad.map((h) => (
              <div key={h.id} className="flex items-baseline justify-between gap-4 py-3.5">
                <p className="text-base leading-snug text-stone-800">{h.texto}</p>
                <p className="shrink-0 text-sm tabular-nums text-stone-500">{cuando(h.creadoEn)}</p>
              </div>
            ))}
          </Tarjeta>
        </section>
      )}

      <section className="mt-10 space-y-3">
        {salir.error && <AvisoError error={salir.error} alReintentar={salir.reintentar} reintentando={salir.cargando} />}
        <Boton variante="secundario" icono={LogOut} onClick={() => salir.ejecutar()} cargando={salir.cargando} textoCargando="Cerrando sesión…">
          Cerrar sesión
        </Boton>
      </section>

      <section className="mt-10" aria-label="Reglas de TikTok">
        <EnlaceReglas irA={irA} volver={{ volverA: 'cuenta' }} />
      </section>

      <section className="mt-6 space-y-3" aria-label="Privacidad y cuenta">
        <div className="grid grid-cols-2 gap-3">
          <a href="/privacidad" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white px-3 text-base font-semibold text-stone-800 ring-1 ring-inset ring-stone-300">
            <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
            Privacidad
          </a>
          <a href="/terminos" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-white px-3 text-base font-semibold text-stone-800 ring-1 ring-inset ring-stone-300">
            <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
            Términos de pago
          </a>
        </div>
        <Boton variante="texto" icono={Trash2} className="min-h-12 text-red-700 hover:bg-red-50" onClick={() => setBorrar(true)}>
          Borrar mi cuenta
        </Boton>
      </section>
      <HojaBorrar abierta={borrar} alCerrar={() => setBorrar(false)} />

      <footer className="mt-8 text-center text-sm leading-relaxed text-stone-500">
        <p>
          ¿Necesitas ayuda? Escríbenos a{' '}
          <a href={`mailto:${NEGOCIO.correoSoporte}`} className="font-semibold text-orange-800 underline decoration-orange-300 underline-offset-4">
            {NEGOCIO.correoSoporte}
          </a>
        </p>
        <p className="mt-1">
          {NEGOCIO.nombreApp} · {NEGOCIO.direccion}
        </p>
      </footer>
    </div>
  );
}

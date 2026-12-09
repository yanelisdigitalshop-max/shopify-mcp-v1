// Paso 6 del plan de TikTok: «Reglas de TikTok para no tener problemas» (#reglas).
// Se llega desde Cuenta y desde el recuadro morado de cada video (EnlaceReglas).
// Corta a propósito: se lee en menos de un minuto. Los textos están en shared/datos.js (REGLAS_TIKTOK).

import { ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { REGLAS_TIKTOK } from '../../shared/datos.js';

const FOCO = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700';

/**
 * El botón que lleva a las reglas. `volver` dice adónde regresar al tocar «Volver»
 * (por ejemplo { volverA: 'hoy', volverFoco: { productoId } } para volver al mismo producto).
 */
export function EnlaceReglas({ irA, volver = null, className = '' }) {
  return (
    <button
      type="button"
      onClick={() => irA('reglas', volver)}
      className={`inline-flex min-h-12 items-center gap-2 rounded-2xl px-1 text-base font-semibold text-violet-900 underline decoration-violet-300 underline-offset-4 hover:decoration-violet-700 ${FOCO} ${className}`}
    >
      <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
      {REGLAS_TIKTOK.enlace}
    </button>
  );
}

export function Reglas({ irA, foco }) {
  const volver = () => (foco?.volverA ? irA(foco.volverA, foco.volverFoco ?? null) : irA('cuenta'));
  return (
    <article aria-labelledby="titulo-reglas">
      <button type="button" onClick={volver} className={`-ml-1 inline-flex min-h-12 items-center gap-2 rounded-2xl px-1 text-base font-semibold text-orange-800 ${FOCO}`}>
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        Volver
      </button>
      <h1 id="titulo-reglas" className="mt-2 text-2xl font-bold leading-tight tracking-tight text-stone-900">
        {REGLAS_TIKTOK.titulo}
      </h1>
      <p className="mt-1 text-base text-stone-500">{REGLAS_TIKTOK.revisado}</p>
      <p className="mt-4 text-lg leading-snug text-stone-700">{REGLAS_TIKTOK.intro}</p>
      <ul className="mt-4 space-y-3">
        {REGLAS_TIKTOK.reglas.map((r) => (
          <li key={r} className="flex items-start gap-3 rounded-2xl bg-white p-4 text-lg leading-snug text-stone-900 ring-1 ring-stone-900/5">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-violet-700" aria-hidden="true" />
            <span>{r}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

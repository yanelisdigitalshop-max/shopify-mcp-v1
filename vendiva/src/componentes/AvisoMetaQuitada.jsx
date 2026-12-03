// Aviso cuando su meta ya no es posible con sus seguidores (menos de 1.000).
// El mismo texto en Hoy y en "Mi cuenta".

import { OBJETIVOS, formatoNumero } from '../../shared/datos.js';

export function textoMetaQuitada({ metaId, seguidores }) {
  const nombre = OBJETIVOS.find((o) => o.id === metaId)?.nombre;
  return `Tu meta ${nombre ? `«${nombre}» ` : ''}ya no está disponible con ${formatoNumero(seguidores)} seguidores.`;
}

export function AvisoMetaQuitada({ metaId, seguidores, cierre, children, className = '' }) {
  return (
    <div className={`rounded-2xl bg-amber-100 px-4 py-3 text-base leading-snug text-amber-950 ${className}`} role="status">
      <p>
        {textoMetaQuitada({ metaId, seguidores })} {cierre}
      </p>
      {children}
    </div>
  );
}

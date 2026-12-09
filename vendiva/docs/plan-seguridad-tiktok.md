# Plan: que Vendiva no meta en problemas a las usuarias en TikTok Shop

Seis pasos, uno por sesión de trabajo. Se hacen **en orden** y **de uno en uno**: no empieces el
siguiente hasta que el anterior esté subido a GitHub.

Cómo usarlo: en Claude Code (en la laptop, carpeta `vendiva`), escribe

> Lee `docs/plan-seguridad-tiktok.md`, haz SOLO el paso N y sigue las reglas de todos los pasos.

---

## Reglas para todos los pasos

- Rama: `claude/loving-davinci-r18ppl`. Antes de empezar: `git pull origin claude/loving-davinci-r18ppl`.
- La app está en **español**, para el teléfono primero (React + Tailwind + lucide; servidor Express 5 + PostgreSQL/PGlite).
  Textos para la usuaria: cortos, claros, en palabras simples.
- Nunca pedir llaves en el chat ni escribirlas en el código. Nunca cobros reales de Stripe.
- Vendiva **nunca publica sola** en TikTok y **nunca inventa** reseñas, ventas ni calificaciones. No usar el nombre viejo de la app.
- Las pruebas usan `node:test` (`npm test`) y tienen que funcionar en **Windows y Linux**
  (nada de `mktemp`, rutas con `/` fijas ni comandos solo de Linux: usar `fs.mkdtempSync(path.join(os.tmpdir(), ...))`).
- Al terminar: `npm test` con todo en verde, `npx vite build` sin errores, commit con un mensaje en español que diga
  qué cambió y por qué, y `git push origin claude/loving-davinci-r18ppl`.
- Al final, explicarle a la dueña **en palabras simples** qué cambió y qué tiene que probar en el teléfono.
- Las reglas de TikTok se revisaron el 9 dic 2026 con fuentes de terceros: los textos de la app deben decir
  "según las reglas de TikTok" sin inventar números de artículo, y dejar anotado en el código que hay que confirmarlo
  en el Seller Center de TikTok.

---

## Paso 1. Revisor de guiones (lo que más protege)

**Por qué:** en TikTok Shop, lo que más baja o cierra cuentas (sobre todo en belleza y salud) son las promesas falsas
o médicas y los testimonios inventados.

**Qué hacer:**
1. Crear `server/ia/revisor.js` con una función pura `revisarTexto(texto, { modo })` que encuentre frases riesgosas y
   devuelva `{ problemas: [{ frase, motivo, sugerencia }] }`. Categorías:
   - Promesas médicas o garantizadas: "cura", "elimina el acné", "para siempre", "garantizado", "100%", "clínicamente
     probado" (si no viene de la ficha del producto), "sin efectos secundarios".
   - Testimonio en primera persona ("yo lo uso", "me cambió la piel", "lo llevo usando", "mi piel quedó") **cuando el
     video lo narra la IA o es solo el producto** (modos `sin_camara` con voz de IA). En el modo `con_camara`, donde
     ella habla, se permite solo si es verdad: dejarle una nota "Dilo solo si de verdad lo usaste".
   - Antes y después inventado, prisa falsa ("últimas unidades", "solo hoy", "se agota"), precios o descuentos.
2. Agregar a las instrucciones de Claude en `server/ia/guionista.js` (en `generarGuiones`, `generarPlanVideo`,
   `generarEnVivo` y `generarTextosRedes`) estas reglas en positivo: describir lo que el producto ES y HACE según su ficha,
   sin promesas médicas, sin testimonios en los videos con voz de IA.
3. Pasar cada guion por `revisarTexto` después de generarlo. Si hay problemas: pedirle a Claude **una** corrección; si
   siguen, quitar la frase o cambiarla por la sugerencia. Nunca cobrar de más por esa corrección.
4. Pruebas en `tests/revisor.test.js`: frases de cada categoría, en español con y sin tildes, y que un guion limpio quede igual.

**Listo cuando:** ningún guion nuevo trae promesas médicas ni testimonios en videos con voz de IA, y las pruebas pasan.

---

## Paso 2. Casilla de la etiqueta de IA antes de descargar

**Por qué:** si la usuaria sube un video de IA sin encender la etiqueta "Contenido generado por IA", TikTok puede bajarle
el alcance o borrar el video. Hoy solo hay un recuadro morado (`AvisoEtiquetaIA` en `src/pantallas/Videos.jsx`,
textos en `AVISO_ETIQUETA_IA` de `shared/datos.js`).

**Qué hacer:**
1. Antes de la **primera** descarga de cada video de IA, mostrar una hoja (componente `Hoja` de `src/componentes/base.jsx`)
   con dos casillas que hay que marcar:
   - "Al subirlo a TikTok voy a encender «Contenido generado por IA»."
   - "Voy a encender el aviso de contenido comercial (gano comisión)."
   El botón "Descargar video" se activa solo con las dos marcadas.
2. Guardar en el servidor que ya aceptó para ese video (columna nueva en `videos`, con una migración nueva en
   `server/db/migraciones/`, siguiente número). Las descargas siguientes no vuelven a preguntar.
3. Que el servidor rechace la descarga (`GET /api/videos/:id/descargar` en `server/rutas/videos.js`) si no aceptó, con un
   mensaje claro. Ojo: no romper la advertencia de descarga que ya existe para videos que no están guardados.
4. Pruebas: no descarga sin aceptar; descarga después de aceptar; la segunda vez no pregunta.

**Listo cuando:** ningún video de IA se puede descargar sin marcar las dos casillas una vez.

---

## Paso 3. "¿El producto se ve igual que el real?"

**Por qué:** TikTok Shop no permite que la IA cambie el color, la forma, el tamaño o la etiqueta del producto.

**Qué hacer:**
1. En la hoja del paso 2, agregar antes de las casillas: "Mira el video completo. ¿El producto se ve igual que el real
   (color, forma, etiqueta, tamaño)?" con dos botones: **"Sí, se ve igual"** y **"No, se ve distinto"**.
2. Si dice "No": no se descarga y se le ofrece **rehacer el video**. Si fue un error de la IA (el producto cambió),
   **devolverle los créditos** de video de ese video (o el video gratis del mes) una sola vez por video, y anotarlo en
   `movimientos` como devolución con motivo claro. Revisar `server/servicios/creditos.js` y `server/servicios/videos.js`
   para hacerlo igual que las devoluciones que ya existen.
3. Guardar la respuesta (para saber cuántos videos salen mal y mejorar los prompts).
4. Pruebas: "Sí" deja seguir; "No" no descarga y devuelve los créditos una sola vez.

**Listo cuando:** ella confirma que el producto se ve bien antes de descargar, y si se ve mal no pierde créditos.

---

## Paso 4. No borrar la "marca de IA" del archivo

**Por qué:** algunos programas de IA guardan dentro del MP4 una marca invisible (Content Credentials / C2PA) que dice
"hecho con IA", y TikTok la lee para poner la etiqueta solo. Vendiva une los 2 clips y le pone la voz con ffmpeg
(`unirClips` y `mezclarVozConVideo` en `server/servicios/mezcla.js`), y eso puede borrarla sin querer.

**Qué hacer:**
1. Averiguar si los MP4 de Runway (y los de ElevenLabs) traen esa marca: revisar la documentación oficial de Runway y
   probar con un video real descargado (por ejemplo con `c2patool`, si se puede instalar; si no, buscar la caja `uuid`/`jumb`
   en el MP4). Anotar lo que se encontró.
2. Si la traen y ffmpeg la borra: hacer que se conserve, o si no se puede, agregar los metadatos que sí se pueden poner
   (por ejemplo `-metadata comment="Hecho con IA (Runway)"`) y **no presentarlo como C2PA si no lo es**.
3. Si no la traen: dejarlo escrito en el README y no inventar nada. La etiqueta de los pasos 2 y la de TikTok siguen siendo la protección.
4. Pruebas de lo que se cambie (que la mezcla conserve los metadatos que se agreguen).

**Listo cuando:** sabemos con pruebas si la marca existe, y Vendiva no la borra.

---

## Paso 5. Límite de videos programados por día

**Por qué:** subir muchos videos de golpe se ve como spam y TikTok baja el alcance.

**Qué hacer:**
1. Constante en `shared/datos.js`: `MAX_PUBLICACIONES_POR_DIA = 3` (la dueña puede cambiarla).
2. En la agenda (`server/servicios/publicaciones.js`, `src/componentes/Programar.jsx`, `src/pantallas/Agenda.jsx`):
   no dejar programar más de 3 publicaciones el mismo día (en la zona horaria de la app, `ZONA_HORARIA`). Mensaje simple:
   "Ya tienes 3 publicaciones ese día. Para que TikTok no lo vea como spam, elige otro día."
3. Sugerir el siguiente día libre.
4. Pruebas: la 4.ª del mismo día se rechaza; en otro día sí se puede; el límite respeta la zona horaria.

**Listo cuando:** no se pueden programar más de 3 publicaciones por día.

---

## Paso 6. Página "Reglas de TikTok" y recordatorios

**Por qué:** que la usuaria entienda las reglas en palabras simples y sepa que ella decide qué publica.

**Qué hacer:**
1. Una pantalla corta "Reglas de TikTok para no tener problemas", a la que se llega desde Cuenta y desde el recuadro
   morado de cada video. Contenido (en viñetas, palabras simples):
   - Enciende «Contenido generado por IA» en todo video o voz hecho con IA.
   - Enciende el aviso de contenido comercial en los videos de afiliada.
   - Solo di "yo lo uso" si es verdad y lo dices tú, con tu voz y tu cara.
   - Nada de promesas médicas ni resultados garantizados.
   - El producto tiene que verse como es.
   - No subas el mismo video en varias cuentas; mezcla tus manos o tu voz con el video de IA.
   - No más de 3 publicaciones al día.
   - Las reglas cambian: revisa el Seller Center de TikTok.
2. Fecha de la última revisión visible ("Revisado: 9 dic 2026").
3. Agregar a los términos/privacidad (`shared/privacidad.js` u otro archivo de términos) un borrador: "Tú decides qué
   publicas en TikTok y eres responsable de cumplir sus reglas; Vendiva te ayuda a cumplirlas". Marcarlo como
   **borrador para revisar con el abogado**.
4. Prueba simple de que la pantalla existe y se llega desde los dos lugares.

**Listo cuando:** la usuaria puede leer las reglas en la app en menos de un minuto.

---

## Fuera de este plan (para más adelante)

- Avatar con la cara de la usuaria (HeyGen u otro): solo su propia cara, con consentimiento comprobado, siempre
  etiquetado, y sin testimonios. No empezar hasta terminar los 6 pasos.

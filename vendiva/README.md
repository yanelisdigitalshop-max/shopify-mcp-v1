# Vendiva

App de suscripción mensual para afiliadas de TikTok Shop: reciben un producto de muestra, lo muestran en video y ganan comisión. Vendiva les dice qué decir y cómo mostrarlo, con cámara o sin cámara (manos + producto + su voz). Sin avatar.

Esta es la **app real** (servidor + base de datos), no el prototipo. Se construye parte por parte siguiendo la *Guía para crear Vendiva con Claude*. El *Resumen de Vendiva para Claude* (9 de noviembre de 2026) manda sobre cualquier texto viejo.

## Estado

| Parte | Qué es | Estado |
|---|---|---|
| Paso 0 | Conexión con Claude leyendo la llave de variables de entorno | Listo. Probado con la llave de la dueña y `claude-opus-5-5` (10 nov 2026) |
| Parte 1 | Base y cuentas: registro (con confirmación de 18 años), sesión, Hoy, productos (tope de 6 en Gratis), 9 niveles | Lista para revisar |
| Parte 2 | Guiones con la IA real (gratis e ilimitados, en los dos modos), guion de en vivo (10 créditos) y 3 respuestas a comentarios (3 créditos) con aviso antes de crear | Lista para revisar |
| Parte 3 | Buscador y tendencias con datos de FastMoss (60 búsquedas al mes en Gratis; tendencias solo de pago) | Código listo y probado con un FastMoss de mentira. **Falta la llave de FastMoss** |
| Parte 4 | Videos con IA (Runway Gen-4 Turbo): 3 videos cortos, 3 desde la foto y 3 GIFs por producto; créditos de texto y de video por separado | Código listo y probado con un Runway de mentira. **Falta la llave de Runway** |
| Parte 5 | Voz (hecha en la Parte 4) y Programar: su calendario de publicaciones | Lista para revisar |
| Parte 6 | Textos para 4 redes y Vitrina | Lista para revisar (probada con una IA de mentira) |
| Parte 7 | Pagos con Stripe, en modo de prueba | Código listo y probado con un Stripe de mentira. **Faltan las llaves de prueba de Stripe.** Ningún cobro real sin aprobación escrita de la dueña |
| Parte 8 | Publicar en Apple y Google | En preparación: apps Capacitor, borrar cuenta, privacidad (borrador), avisos, galería, micrófono y textos de tienda listos. **Faltan decisiones de hosting y de pagos dentro de las apps.** Nada se envía a las tiendas sin aprobación escrita de la dueña |

## Paso 0: dónde va la llave de Anthropic

La llave la crea la dueña en [console.anthropic.com](https://console.anthropic.com) con su propia cuenta. **Nunca se pega en un chat, en el código ni en el repositorio.** Solo va en uno de estos dos lugares:

- **En producción:** en la configuración segura del hosting, como variable de entorno llamada `VENDIVA_ANTHROPIC_API_KEY`.
- **En una computadora de trabajo:** en el archivo `.env` (se crea copiando `.env.example`). Ese archivo está en `.gitignore` y no se sube.

La app lee `VENDIVA_ANTHROPIC_API_KEY` y, si no existe, `ANTHROPIC_API_KEY`. Se prefiere el nombre propio porque `ANTHROPIC_API_KEY` también lo leen otras herramientas (Claude Code, por ejemplo) y donde conviven se pisarían. La llave solo se envía a `api.anthropic.com`.

Para comprobar que quedó bien, sin que nadie vea la llave:

```bash
npm run probar:claude
```

Hace una sola llamada muy pequeña y responde «Conexión con Claude: funciona» o explica qué falló. También se puede abrir `/api/salud` en el navegador: dice `"claude": "llave puesta"` o `"falta la llave"`, nunca el valor.

El código de la conexión está en `server/ia/claude.js`:

- `callClaude(messages, opciones)` llama a la API de Anthropic y devuelve el texto.
- `parseClaudeJson(text)` convierte la respuesta en objeto, aunque venga con cercas de código o con texto alrededor.

## Cómo correrla en una computadora

Hace falta Node 22.9 o más nuevo.

```bash
npm install
```

```bash
npm run dev
```

Abre `http://localhost:3000`. Sin `DATABASE_URL`, la app crea sola una base PostgreSQL local en la carpeta `.datos-locales/` (PGlite), así que no hay que instalar nada más.

## Pruebas

```bash
npm test
```

Levantan el servidor real contra una base desechable y comprueban cuentas, sesiones, perfil, niveles, productos, créditos y la conexión con Claude (con un cliente de mentira: no gasta). Para correrlas contra un PostgreSQL de verdad:

```bash
VENDIVA_TEST_DATABASE_URL=postgres://usuario:clave@localhost:5432/vendiva_pruebas npm test
```

Esa base se vacía en cada corrida: usar una dedicada solo a pruebas.

### Créditos de prueba (solo en la computadora)

Para probar videos y voces sin comprar nada en Stripe. Primero se cierra la app (Ctrl + C) y luego:

```bash
npm run creditos:prueba
```

Si hay más de una cuenta, se escribe el correo: `npm run creditos:prueba -- tucorreo@ejemplo.com`. Le pone a esa cuenta 100 créditos de video (como de paquete) y 100 de texto, y le devuelve el video gratis y las voces de IA del mes; queda anotado como `prueba_local`. **Se niega** en producción, con una base que no está en la computadora y mientras la app está abierta (`server/scripts/creditos-prueba.js`).

## Producción

```bash
npm run build
```

```bash
npm start
```

Variables de entorno (ver `.env.example`):

| Variable | Para qué | Obligatoria |
|---|---|---|
| `DATABASE_URL` | PostgreSQL donde viven las cuentas y los datos (en Railway la pone sola la base de datos) | Sí en producción. Sin ella el servidor no arranca |
| `VENDIVA_ANTHROPIC_API_KEY` | Llave de Claude (Paso 0). También vale `ANTHROPIC_API_KEY` | Desde la Parte 2 |
| `VENDIVA_FASTMOSS_CLIENT_SECRET` | `client_secret` de FastMoss (buscador y tendencias) | Desde la Parte 3 |
| `VENDIVA_RUNWAY_API_KEY` | Llave de la API de Runway (videos con IA) | Desde la Parte 4 |
| `VENDIVA_ELEVENLABS_API_KEY` | Llave de la API de ElevenLabs (voz de IA de los videos) | Desde la Parte 4 |
| `VENDIVA_ELEVENLABS_VOICE_ID` | La voz de IA elegida (femenina, español). Vacía = voz prediseñada | No, pero recomendada |
| `VENDIVA_VIDEOS_ENDPOINT`, `VENDIVA_VIDEOS_REGION`, `VENDIVA_VIDEOS_BUCKET`, `VENDIVA_VIDEOS_ACCESS_KEY_ID`, `VENDIVA_VIDEOS_SECRET_ACCESS_KEY` | El bucket donde se guardan los videos (en Railway, el bucket `videos`; pestaña Credentials). `VENDIVA_VIDEOS_PATH_STYLE=1` solo si el bucket lo pide | Muy recomendadas: sin ellas los videos se pierden cuando Runway los borra (24-48 h) |
| `VENDIVA_STRIPE_SECRET_KEY` | Llave secreta de Stripe. **Solo de prueba** (`sk_test_...`): con otra el servidor no arranca | Desde la Parte 7 |
| `VENDIVA_STRIPE_WEBHOOK_SECRET` | Secreto del webhook de Stripe (`whsec_...`) | Desde la Parte 7 |
| `VENDIVA_PAGOS_REALES` | Quita el seguro de cobros reales. **No se pone** hasta que la dueña lo apruebe por escrito | No |
| `VENDIVA_FIREBASE_CUENTA_SERVICIO` | Cuenta de servicio de Firebase (el JSON o en base64) para los avisos del teléfono | Desde la Parte 8 |
| `VENDIVA_REVISOR_CONTRASENA` | Contraseña de la cuenta de los revisores (solo para `npm run cuenta:revisores`) | No |
| `VENDIVA_RESPALDO_CLAVE` | Llave (32 bytes en base64) que cifra las copias de seguridad. Guardarla también fuera del hosting | Para las copias |
| `VENDIVA_APP_URL` | Dirección pública para las apps (solo para `npm run app:preparar`) | No |
| `APP_ORIGIN` | Dirección pública, por ejemplo `https://app.vendiva.com` | Recomendada |
| `ANTHROPIC_MODEL` | Otro modelo de Claude. Por defecto `claude-haiku-5-5` | No |
| `PORT` | Puerto. Por defecto 3000 | No |

Las tablas se crean y actualizan solas al arrancar (`server/db/migraciones/`). También hay un `Dockerfile` listo para cualquier hosting que acepte contenedores.

## Cómo está armada

```
shared/datos.js        Datos fijos: planes, créditos, costos, paquetes, 9 niveles, datos del negocio
server/
  index.js             Arranque (en desarrollo sirve la interfaz con Vite; en producción, dist/)
  app.js               Seguridad, rutas /api y manejo de errores
  config.js            Lee las variables de entorno
  db/                  Conexión a PostgreSQL y migraciones
  auth/                Hash de contraseñas (scrypt) y sesiones
  rutas/               cuenta, perfil, productos
  servicios/           estado completo de la usuaria, créditos
  ia/claude.js         callClaude y parseClaudeJson
  ia/guionista.js      Lo que se le pide a Claude y la revisión de lo que devuelve
  fuentes/fastmoss.js  Conexión con la API de FastMoss (buscador y más vendidos de la semana)
  fuentes/runway.js    Conexión con la API de Runway (videos desde la foto)
  fuentes/almacen.js   El bucket tipo S3 donde se guardan los videos terminados
  fuentes/elevenlabs.js Conexión con la API de ElevenLabs (voz de IA)
  servicios/voces.js   Voz real y voz de IA de cada video
  servicios/mezcla.js  Une la voz con el video al descargarlo (ffmpeg)
  servicios/videos.js  Crear videos, revisar los que Runway termina y devolver créditos si fallan
  servicios/publicaciones.js  Programar: su calendario de publicaciones
  servicios/textos-redes.js  Textos de cada guion para Instagram, Facebook y Pinterest
  servicios/vitrina.js  Vitrina (solo Pro): calificaciones y plan
  fuentes/stripe.js    Conexión con Stripe (página de pago, suscripciones, firma de los avisos)
  servicios/pagos.js   Planes pagados, paquetes, cambios de plan, cancelación y cobros fallidos
  servicios/borrar-cuenta.js  Borrar la cuenta (cancela la suscripción y borra todo)
  servicios/avisos.js  Avisos del teléfono «Te toca publicar» (Firebase)
  fuentes/fcm.js       Conexión con Firebase Cloud Messaging
  scripts/             cuenta-revisores.js, preparar-app.js, respaldo.js (copias de seguridad)
.railway/railway.ts    Railway: app, base de datos, buckets de copias y de videos, y copia nocturna (ver DESPLIEGUE.md)
src/nativo.js          Lo del teléfono en la app: galería y notificaciones
android/, ios/         Las apps de Capacitor
tienda/                Textos, ícono y capturas para las tiendas (borrador)
src/
  estado/Estado.jsx    Un solo estado central; el servidor es la fuente de verdad
  componentes/         ProductCard, PlanCard, Stepper, TabBar, EmptyState, LoadingPulse...
  pantallas/           Acceso, Registro, Hoy, Productos, Planes, Cuenta
tests/                 Pruebas del servidor
```

## Reglas que el código hace cumplir

- **Datos fijos.** Planes (Gratis $0, Esencial $19, Crecimiento $39, Pro $59), créditos (30 / 200 / 600 / 2.000), costos, paquetes, niveles y datos del negocio viven en `shared/datos.js`. `tests/datos-fijos.test.js` falla si alguien cambia un número. No se tocan sin aprobación escrita de la dueña.
- **Plan Gratis: máximo 6 productos en total.** Lo decide el servidor, dentro de una transacción: ni con varios toques a la vez entra el séptimo.
- **Créditos.** Los del plan se reponen solos el día 1 (hora de Florida) y cada movimiento queda escrito en `movimientos_creditos`. Los de paquete no vencen.
- **Contraseñas.** Se guarda solo un hash scrypt con sal propia. La sesión viaja en una cookie que la página no puede leer; en la base queda solo su huella.
- **Nada en el navegador.** Ni `localStorage` ni `sessionStorage`: todo persiste en la base del servidor.
- **Nombre.** La app se llama Vendiva. Una prueba revisa que el nombre viejo no aparezca en ningún archivo.
- **Honestidad.** Lo que todavía no existe se marca como «Todavía no está construido». Nada de reseñas, ventas ni calificaciones inventadas.

## Parte 2: lo que escribe la IA

- **Guiones:** `POST /api/productos/:id/guiones`. Tres guiones, cada uno con cámara y sin cámara. No gastan créditos y no llevan aviso. Se escriben los tres a la vez para que la espera sea de unos 15 segundos.
- **Guion de en vivo (10 créditos) y 3 respuestas a comentarios (3 créditos):** el servidor solo crea si llega el costo que ella aceptó en el aviso (`costoAceptado`).
- **Créditos:** se gastan los créditos de texto del plan (desde la Parte 4 los paquetes son solo de video). El plan Gratis frena si no alcanza (sin llamar a la IA). Los planes de pago no frenan: se descuenta hasta cero y se crea igual. Si la IA falla, se devuelve lo cobrado.
- **Honestidad:** las instrucciones a la IA (`server/ia/guionista.js`) prohíben inventar datos del producto y prometer resultados, ventas o seguidores. Sin avatar; en el modo sin cámara su cara no aparece.
- **Modelo:** `claude-haiku-5-5`, el Haiku más reciente, para las tres creaciones (decisión de la dueña, 11 nov 2026).
- **Costo medido con `claude-haiku-5-5` (11 nov 2026):** cerca de 0,3 centavos de dólar por cada juego de 3 guiones, 0,14 por un guion de en vivo y 0,04 por las 3 respuestas. Con `claude-opus-5-5` eran 12, 6 y 2 centavos. Cada creación guarda el modelo y los tokens usados en la tabla `creaciones`.
- **Tope de guiones en el plan Gratis:** 100 veces «Crear mis 3 guiones» por mes. Solo cuenta lo entregado y vuelve a cero el día 1, junto con los créditos. Pasado el tope puede seguir creando: cada vez extra cuesta 1 crédito, con el aviso de costo antes y la devolución si la IA falla (decisión de la dueña, 11 nov 2026). Los planes de pago no tienen tope ni pagan nada por los guiones.
- **Sin construir en esta parte:** ChatGPT como respaldo (no hay llave de OpenAI) y el registro de ventas.

## Parte 3: buscador y tendencias con FastMoss

Los datos vienen de la API REST de FastMoss (`server/fuentes/fastmoss.js`), verificada en la documentación oficial (developers.fastmoss.com) el 11 de noviembre de 2026:

- **Dirección:** `https://openapi.fastmoss.com`, todo con POST y JSON. **Autenticación:** `Authorization: Bearer <client_secret>`.
- **Buscador:** `POST /product/v1/search` con `keywords`, región `US`, productos a la venta, ordenados por ventas de 7 días, `pagesize` 10. **Una búsqueda = una llamada**; nunca se reintenta sola.
- **Tendencias:** `POST /product/v1/rank/topSelling` con `date_info` de tipo `week` (la semana anterior completa), región `US`, `pagesize` 10. Un reporte por semana para todas las usuarias: se pide una sola vez. Si esa semana todavía no tiene datos, se pide la anterior.
- **Precio de lista:** 0,01 USD por llamada en las dos (hasta 10 resultados). Si no hay resultados, FastMoss no cobra.
- **Errores:** `code` distinto de 0 (10001 parámetros, 30001 sin permiso, 30002 límite de datos, 30003 demasiadas peticiones, 40001 servicio) se convierte en un mensaje amable.

Reglas:

- **La llave** va en la variable de entorno `VENDIVA_FASTMOSS_CLIENT_SECRET`. Nunca en el código ni en el chat. `/api/salud` dice si está puesta.
- **Búsquedas:** no gastan créditos. Plan Gratis: 60 al mes (decisión de la dueña, 13 nov 2026), vuelven a cero el día 1; una búsqueda sin resultados no cuenta y el servidor rechaza la 61 con el aviso de subir de plan. Planes de pago: sin límite. La pestaña Planes lo muestra en cada tarjeta.
- **En pantalla** se dice que las cifras son estimadas de FastMoss y que la muestra gratis no la confirma FastMoss: se confirma y se pide dentro de TikTok Shop.
- **Guardar** un producto lo agrega a sus productos con su precio, comisión y enlace, respetando el máximo de 6 del plan Gratis y sin duplicarlo. Desde ahí se crean sus guiones, guion de en vivo y respuestas como en la Parte 2.
- **Tendencias:** solo planes de pago. En Gratis no se piden ni se muestran: solo el aviso con «Subir de plan».
- **No hay publicación automática en TikTok.**

## Parte 4: videos con IA (Runway)

Los videos los hace la API de Runway (`server/fuentes/runway.js`), verificada en el SDK oficial de Runway (github.com/runwayml/sdk-node) el 25 de noviembre de 2026, porque docs.dev.runwayml.com no se pudo abrir desde el entorno de desarrollo:

- **Dirección:** `https://api.dev.runwayml.com`. **Cabeceras:** `Authorization: Bearer <llave>` y `X-Runway-Version: 2024-11-06`.
- **Crear:** `POST /v1/image_to_video` con `model: gen4_turbo`, `promptImage` (la foto del producto que trae FastMoss/TikTok Shop), `promptText` (lo escribe Claude, en inglés), `ratio: 720:1280` (vertical) y `duration: 10`. **Una llamada por clip; nunca se reintenta sola.** La foto se baja y va como data URI (Runway no acepta el enlace de FastMoss tal cual).
- **Esperar:** `GET /v1/tasks/{id}`. Un revisor en el servidor consulta cada 10 segundos los videos en curso (tardan de 1 a 5 minutos). Ella puede salir de la app y lo encuentra listo.
- **Precio de Runway:** 5 créditos de Runway por segundo a 0,01 USD = **0,05 USD por segundo; un video de 10 s cuesta 0,50 USD y uno de 20 s, 1,00 USD (100 créditos de Runway)**.
- **El video sale sin sonido.** Con cada video viene un guion en los dos modos (con cámara / sin cámara) para que ella ponga su voz. Sin avatar ni caras.
- **Cada video se guarda en el bucket de Vendiva** (decisión de la dueña, 9 dic 2026). Los enlaces de Runway vencen en 24 a 48 horas y Runway borra sus videos; su manual pide que cada app guarde lo suyo. En cuanto un video está listo, el revisor (cada 20 s) lo baja de Runway (los de 2 clips, ya unidos) y lo sube al bucket como `videos/<usuaria>/<video>.mp4` (`guardarVideos` en `server/servicios/videos.js`; columnas `archivo_clave`, `archivo_bytes`, `archivado_en`). Desde entonces `GET /api/videos/:id/ver` (con pedidos por partes, para adelantar) y `/descargar` lo sirven desde el bucket, con la sesión de la dueña del video; el bucket es privado. Si subir falla se reintenta hasta 5 veces; los videos que ya existían se rescatan solos mientras Runway los tenga. Al borrar la cuenta se borra también `videos/<usuaria>/`. **Sin las variables `VENDIVA_VIDEOS_*`** la app sigue como antes: guarda el id de la tarea, pide un enlace nuevo a Runway cuando el guardado tiene más de 20 horas y, si Runway ya borró la tarea, le dice que puede crearlo de nuevo.

Reglas:

- **Por producto:** 3 videos cortos (20 créditos cada uno), 3 videos desde la foto (20 cada uno) y 3 GIFs (9 créditos por los 3).
- **Plan Gratis: videos cortos de 20 segundos** (decisión de la dueña, 3 dic 2026). El video gratis del mes y los cortos adicionales (pagados con créditos de paquete, **40 créditos de video**, el doble que uno de 10 s) se hacen con **2 clips de 10 s** de Runway Gen-4 Turbo. Claude escribe un plan por clip (su prompt, su guion y su gancho; el clip 2 sigue la historia del clip 1) y la app une los clips con ffmpeg en **un solo video** que ella ve y descarga. Los planes de pago y los videos desde la foto siguen de 10 s y 20 créditos (`videoDelPlan` en `shared/datos.js`). Si un clip falla, se cancela el otro y se devuelve todo (o el video gratis). El video unido queda como mucho 15 minutos en una carpeta temporal del servidor y se borra.
- **Dos bolsas de créditos.** Texto: guion de en vivo, respuestas, GIFs y guiones extra. Video: solo videos. Gratis: 30 de texto y 1 video corto gratis de 10 segundos al mes (solo en Gratis). Esencial 100 + 100, Crecimiento 300 + 300, Pro 1.000 + 1.000. Los paquetes son créditos de video y no vencen (decisiones de la dueña, 25 nov 2026).
- **Aviso antes de crear** siempre, con el costo en créditos de video; nada se pide a Runway hasta «Sí, crear». El servidor exige el costo aceptado (`costoAceptado`).
- **Los videos frenan en cero en todos los planes** (cada uno cuesta dinero real en Runway).
- **Si algo falla** (Claude, Runway al pedir, Runway al procesar o más de 30 minutos), se devuelve todo una sola vez y el video gratis vuelve a quedar disponible.
- **Producto sin foto:** se explica y se ofrece el buscador.
- **Advertencia de descarga** (solo si el video todavía NO está guardado en el bucket; guardado, se ve directo y dice «Guardado en Vendiva: no se pierde»): mientras ella no descargue un video, al abrirlo sale «Descarga tu video ahora» (el enlace de Runway vence en 24 a 48 horas; si Runway borra el video se pierde y habría que crearlo de nuevo gastando créditos) con el botón grande «Descargar video». Sale cada vez que abre un video sin descargar. `GET /api/videos/:id/descargar` pasa el archivo (del bucket, o de Runway si todavía no está guardado) directo al teléfono y, cuando llegó completo, marca el video como descargado (`videos.descargado_en`).
- **No hay publicación automática en TikTok.**

### Voz de los videos

Los videos de Runway salen sin sonido. Cada video listo tiene «Voz del video»:

- **Voz real (la principal):** ella graba su voz en la app leyendo el guion (hasta 10 segundos, lo que dura el video). Gratis, sin créditos y sin límite. Se escucha junto al video en la app.
- **Voz de IA (ElevenLabs):** narra lo que «se escucha» del guion sin cámara con una voz femenina en español. **2 créditos de texto**, siempre con el aviso antes (costo, saldo y lo que queda); nada se genera hasta «Sí, crear». Si ElevenLabs falla, se devuelve todo y el uso no cuenta.
  - **Plan Gratis:** 3 voces de IA al mes con sus créditos de texto. Desde la 4.ª se frena hasta el mes siguiente o hasta subir de plan (los paquetes son de video y no pagan la voz; decisión de la dueña, 27 nov 2026). Vuelven a 3 el día 1.
  - **Planes de pago:** sin límite; los créditos de texto siguen su regla de siempre (no frenan).
- **ElevenLabs** (`server/fuentes/elevenlabs.js`), verificado en su SDK oficial (github.com/elevenlabs/elevenlabs-js) el 25 nov 2026: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128`, cabecera `xi-api-key`, modelo `eleven_multilingual_v2`. Precio de lista cerca de 0,10 USD por 1.000 caracteres: unos 2 centavos por narración. Nunca se reintenta solo.
- **Cada video tiene una sola voz;** la nueva reemplaza a la anterior. El audio (unos 10 segundos) se guarda en la base (`voces`) para unirlo al video.
- **Al descargar**, ffmpeg une la voz con el video en una carpeta temporal que se borra al terminar; el archivo sale con `-con-voz.mp4`. El video sigue sin guardarse en el servidor. Si la voz cambia, el video vuelve a «sin descargar» para que baje el nuevo. El `Dockerfile` instala ffmpeg.

### La «marca de IA» dentro del archivo (C2PA, paso 4 del plan de TikTok)

Revisado el 9 dic 2026 con 8 clips reales de Runway (Gen-4 Turbo) y las voces guardadas:

- **Runway sí la trae.** Cada clip lleva Content Credentials (C2PA): una caja `uuid` (d8fec3d6-1b0e-483c-9297-5828877ec481) con un manifiesto JUMBF firmado por «Runway AI» (`c2pa-rs` 0.90.5) que dice `trainedAlgorithmicMedia`. Runway dice en su página de seguridad que todo lo que genera lleva C2PA. Según las reglas de TikTok, TikTok la lee para poner la etiqueta de IA sola (confirmarlo en el Seller Center de TikTok).
- **ffmpeg la borra.** Al unir los 2 clips (`unirClips`) o poner la voz (`mezclarVozConVideo`), la caja se pierde (se comprobó con los clips reales). Y no se puede «copiar»: la firma va atada a los bytes del archivo (`c2pa.hash.bmff`), así que en un archivo nuevo quedaría inválida, y solo Runway puede firmarla.
- **Lo que hace Vendiva:**
  - Video de **1 clip y sin voz**: se entrega byte por byte como llegó de Runway (también desde el almacén), **con su C2PA**.
  - Lo que arma ffmpeg (2 clips, o con voz): lleva en sus metadatos `comment` = «Hecho con IA: video de Runway (Gen-4 Turbo).» (más «, voz de IA de ElevenLabs» si la voz es de IA). Es **solo una nota de texto: no es C2PA** y la app no la presenta como C2PA. TikTok probablemente no la lee.
  - Por eso la protección principal sigue siendo la etiqueta de IA que ella activa al subir el video (las casillas del paso 2).
- **ElevenLabs:** anunció C2PA para su audio (oct 2025), pero las voces guardadas en la base no lo traen, porque Vendiva ya las ajusta con ffmpeg al guardarlas. No se comprobó con un audio recién salido de ElevenLabs (cuesta unos centavos). De todos modos, la voz se pasa a AAC dentro del MP4, así que un C2PA del MP3 no podría pasar al video.
- **Para más adelante:** la única forma de que un video unido o con voz lleve C2PA válido es que Vendiva firme su propio manifiesto (con el de Runway como «ingrediente»), con un certificado de firma reconocido. Eso necesita comprar el certificado y decidirlo aparte.
- Pruebas: `tests/marca-ia.test.js`.

## Parte 5: Programar

Su propio calendario de publicaciones (decisiones de la dueña, 27 nov 2026):

- **Qué hace:** en cada guion y en cada video listo hay un botón **Programar**. Ella elige día y hora; el formulario empieza con la hora sugerida por la IA (hoy si todavía no pasó, si no mañana). Si ya estaba programado, el botón dice cuándo y deja cambiar la hora o quitarlo.
- **Vendiva no publica en TikTok.** A la hora elegida, en **Hoy** sale «Te toca publicar» con el texto y los hashtags del guion para copiar, y los botones «Ya lo publiqué» y «Cambiar la hora». Ella sube el video a mano.
- **Avisos:** solo dentro de la app. Las notificaciones del teléfono llegan con la Parte 8 (Apple y Google).
- **Costo:** gratis e ilimitado en todos los planes. No toca créditos.
- **En Hoy, «Tu calendario»:** lo que le toca, lo que viene agrupado por día, y lo publicado en los últimos 7 días (con «Deshacer»).
- **Reglas del servidor** (`shared/programar.js`): la hora viaja con su zona horaria (la del teléfono); no se acepta una hora pasada (con 5 minutos de tolerancia) ni a más de 90 días. Cada guion o video tiene a lo más una publicación pendiente: programarlo otra vez cambia la hora. Tope de seguridad de 60 pendientes a la vez (no es un límite de plan). Si borra el producto, lo suyo sale del calendario.
- **Rutas:** `POST /api/publicaciones`, `PATCH /api/publicaciones/:id` (`programadaPara` y/o `publicada`), `DELETE /api/publicaciones/:id`. Tabla `publicaciones` (migración `010_programar.sql`).

## Parte 6: textos para 4 redes y Vitrina

Decisiones de la dueña (27 nov 2026):

**Textos para sus redes**
- En cada guion, el botón **«Textos para mis redes»** escribe, a pedido, un texto adaptado a cada red: Instagram y Facebook con texto y hashtags a su estilo; Pinterest con título y descripción. TikTok no: el guion ya trae su texto.
- **Solo para las redes que ella marcó.** Si solo marcó TikTok, se le invita a marcar las otras en Mi cuenta.
- **1 crédito de texto por cada red** (`COSTOS_CREDITOS.textoRed`), con el aviso de costo antes. El servidor exige el costo aceptado, que depende de cuántas redes marcó. Gratis frena si no alcanza (sigue con sus 30 créditos al mes); los planes de pago no frenan. Si la IA falla, se devuelve todo. Volver a crearlos cobra otra vez y reemplaza a los anteriores.
- **Sus usuarios:** en Mi cuenta, campos opcionales para su usuario de Instagram, Facebook y Pinterest, solo para las redes marcadas. Claude puede usarlos para invitar a seguirla. Nunca contraseñas.
- Ruta: `POST /api/creaciones/:id/guiones/:numero/textos-redes` `{ costoAceptado }`. Tabla `textos_redes`.

**Vitrina (solo plan Pro, sin créditos extra)**
- Ella escribe sus **estrellas** (1 a 5, con un decimal), el **número de reseñas** y **de qué se quejan** (lista fija en `QUEJAS_VITRINA` más una queja libre). Vendiva no entra a su TikTok.
- Claude escribe un **plan** cada vez que actualiza la calificación: prioridades con pasos, una respuesta para reseñas negativas, qué evitar y cuándo revisar. Las instrucciones prohíben reseñas falsas, pedir reseñas a cambio de algo y prometer que la calificación va a subir.
- **Historial:** cada calificación queda guardada (`vitrina_calificaciones`); se muestran las últimas 12 y cuánto subió o bajó.
- **Aviso si baja de 4**, en la Vitrina y arriba en Hoy.
- Si la IA falla, la calificación igual queda guardada y el plan se pide otra vez con «Crear mi plan» (`POST /api/vitrina/:id/plan`).
- **Gratis, Esencial y Crecimiento** ven el aviso «Subir de plan», igual que en Tendencias; el servidor no deja guardar (`SOLO_PRO`) ni manda su historial. Quien eligió el objetivo «Subir la calificación de mi vitrina» sin ser Pro también ve el aviso en Hoy. La tarjeta de cada plan en Planes dice si incluye la Vitrina.

## Parte 7: pagos con Stripe (modo de prueba)

**Ningún cobro real hasta que la dueña lo apruebe por escrito.** El seguro está en el código:

- Con una llave de Stripe que no sea de prueba (`sk_test_` o `rk_test_`), **el servidor no arranca** (`server/config.js`). La conexión con Stripe lo revisa otra vez antes de cada llamada.
- El seguro solo se quita poniendo `VENDIVA_PAGOS_REALES` con un texto exacto que está en el código. No se pone hasta la aprobación escrita.
- Los avisos de Stripe de modo real se ignoran mientras el seguro esté puesto.

Decisiones de la dueña (27 nov 2026):

- **Qué se vende:** suscripciones mensuales (Esencial $19, Crecimiento $39, Pro $59) y paquetes de créditos de video como compra única. Sin prueba gratis: el plan Gratis ya es la prueba.
- **Créditos:** al pagar recibe enseguida todos los créditos del plan; se reponen en cada cobro mensual, en su propia fecha (no se acumulan). El plan Gratis sigue con el día 1.
- **Subir de plan:** inmediato; Stripe cobra solo la diferencia de los días que faltan y recibe ya los créditos del plan nuevo. Si el cobro no pasa, no cambia nada.
- **Bajar de plan o cancelar:** sigue en su plan hasta el fin del mes pagado; después baja o vuelve a Gratis. Si vuelve a Gratis con más de 6 productos, los conserva pero no puede agregar más. Los créditos de paquete no vencen.
- **Cobro fallido:** Stripe reintenta unos días y se le avisa en Hoy y en Planes, con el botón para actualizar su forma de pago. Si no se logra, vuelve a Gratis.
- **Sin reembolsos:** puede cancelar cuando quiera y no se vuelve a cobrar; los paquetes no se reembolsan una vez entregados.
- **Voz de IA:** los paquetes son de video y no pagan la voz. En Gratis, después de las 3 voces de IA del mes, se frena hasta el mes siguiente o hasta subir de plan. En los planes de pago, sin límite.
- **Términos:** antes de cualquier pago se muestra qué se cobra, cuándo, cómo cancelar y que no hay reembolsos, y ella marca «Acepto los términos de pago y cancelación». Se guarda qué versión aceptó y cuándo. El texto (`shared/terminos.js`) es un **borrador** que la dueña o un abogado revisan antes de cobrar de verdad.
- **Impuestos: PENDIENTE.** La dueña o su contador lo confirman antes de los cobros reales.
- **Apple y Google:** por ahora se paga desde la página web de Vendiva; se revisa en la Parte 8.

Cómo funciona:

- Elegir un plan o un paquete abre la **página de pago de Stripe** (Checkout). Stripe muestra las formas de pago que estén activas en la cuenta de la dueña (tarjetas, Apple Pay, Google Pay, Klarna…).
- Los créditos y el plan **solo cambian cuando Stripe avisa** que el cobro pasó (webhook firmado en `POST /api/pagos/webhook`), una sola vez por cobro (tablas `pagos` y `eventos_stripe`). Un pago que queda en proceso (por ejemplo Klarna) se entrega cuando Stripe confirma.
- «Mis recibos y forma de pago» abre el portal de clientes de Stripe.
- La API se verificó en el paquete oficial de Stripe para Node (23.2.0, versión de API `2026-11-18.endive`), porque docs.stripe.com no se pudo abrir desde el entorno de desarrollo.

Para conectarlo (lo hace la dueña, en modo de prueba):

1. En dashboard.stripe.com, con **Modo de prueba** encendido, copiar la llave secreta (`sk_test_...`) a `VENDIVA_STRIPE_SECRET_KEY`.
2. En Desarrolladores → Webhooks, crear un endpoint a `https://<dominio>/api/pagos/webhook` con los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` y `customer.subscription.deleted`. Copiar su secreto (`whsec_...`) a `VENDIVA_STRIPE_WEBHOOK_SECRET`.
   - **Mientras no haya dominio** (probando en una computadora): en vez de crear el endpoint en el panel, usar la herramienta de línea de comandos de Stripe (Stripe CLI), que reenvía los avisos al servidor local. Con la app corriendo (`npm run dev`), en otra terminal:

     ```bash
     stripe listen --forward-to localhost:3000/api/pagos/webhook
     ```

     Al arrancar muestra su propio secreto (`whsec_...`): ese va en `VENDIVA_STRIPE_WEBHOOK_SECRET` mientras se prueba así (en el `.env`, nunca en un chat). Cambia si se vuelve a iniciar sesión en la CLI. Cuando haya dominio, se crea el endpoint del panel y se usa su secreto.
   - **Sin secreto del webhook, los pagos quedan apagados:** la pestaña Planes dice «Los pagos todavía no están activos». Es a propósito: sin los avisos de Stripe, un pago no podría activar el plan ni entregar los créditos.
3. En Facturación → Reintentos de cobro: que al agotar los reintentos **se cancele la suscripción** (así vuelve a Gratis).
4. En el portal de clientes: permitir solo cambiar la forma de pago y ver recibos (cancelar y cambiar de plan se hacen en Vendiva).
5. Probar con la tarjeta 4242 4242 4242 4242.

**Sin construir todavía:** PayPal (va aparte; falta decidir cómo conectarlo), Shop Pay (no está en la página de pago de Stripe) y Bitcoin (fuera por decisión de la dueña).

## Parte 8: publicar en Apple y Google (en preparación)

**Nada se envía ni se publica en ninguna tienda sin la aprobación escrita de la dueña.** Las cuentas de desarrollador las abre ella y el envío lo hace ella; el código no tiene acceso a esas cuentas.

Decisiones de la dueña (27 nov 2026):

- **Apps con Capacitor** (`android/`, `ios/`, `capacitor.config.json`). Identificador `com.vendiva.app`, nombre «Vendiva». La app abre la página de Vendiva en su dirección pública (`server.url`) y le suma lo del teléfono. Se prepara con `VENDIVA_APP_URL=https://<dominio> npm run app:preparar`.
- **Sin Mac:** la app de iPhone se compila con un servicio en la nube (por ejemplo Codemagic). La de Android también se puede compilar ahí; en el entorno de desarrollo no se pudo porque el SDK de Android se descarga de un sitio bloqueado.
- **Cuentas de empresa** a nombre de **Machado Luxury Estates Corp.** (Apple y Google). Solo **Estados Unidos**. **18+**.
- **Borrar la cuenta** (Mi cuenta → «Borrar mi cuenta», con la contraseña): se cancela YA la suscripción en Stripe (sin reembolso), se borra el cliente de Stripe y todo lo suyo en Vendiva. Si Stripe no puede cancelar, no se borra nada. Página pública `/borrar-cuenta` para Google.
- **Política de privacidad** (`shared/privacidad.js`, página pública `/privacidad`): **borrador** que revisan la dueña o un abogado. También son públicas `/terminos` y `/ayuda`.
- **Cuenta para los revisores:** `VENDIVA_REVISOR_CONTRASENA=... npm run cuenta:revisores` crea o pone al día `revision@vendiva.app` con el plan Pro sin cobro y dos productos de ejemplo.
- **Notificaciones «Te toca publicar»** (Firebase Cloud Messaging, iPhone y Android): el permiso se pide la primera vez que programa algo en la app, no al abrirla. El servidor revisa cada minuto y avisa una vez por publicación en todos sus teléfonos; si cambia la hora, avisa otra vez; no avisa lo que tiene más de 6 horas de atrasado. Al cerrar sesión, ese teléfono deja de recibir.
- **Videos a la galería:** en la app, «Descargar video» lo guarda en el álbum «Vendiva» de la galería.
- **Micrófono:** con su texto explicativo (iPhone: `NSMicrophoneUsageDescription`; Android: `RECORD_AUDIO`).
- **Textos e imágenes de tienda** en `tienda/` (borrador en español para revisar): `tienda/textos-tienda.md`, ícono de 1024 px y capturas de iPhone (1320×2868) y Android (1080×1920).
- **Shop Pay queda fuera** (decisión de la dueña). PayPal: lo revisa la dueña en su panel de Stripe.

Para conectar los avisos (lo hace la dueña): crear un proyecto en Firebase con las apps `com.vendiva.app` de iPhone y Android; poner `google-services.json` en `android/app/` y `GoogleService-Info.plist` en `ios/App/App/` (no se suben al repositorio si tienen datos privados); subir la llave de APNs de Apple a Firebase; crear una cuenta de servicio con permiso de Firebase Cloud Messaging y poner su JSON en `VENDIVA_FIREBASE_CUENTA_SERVICIO`. Sin eso, la app funciona igual pero sin avisos al teléfono.

**Pagos en las apps: opción (b)** (decisión de la dueña, 27 nov 2026). En la app del teléfono no se compra nada adentro: los botones de planes y paquetes abren la página de Planes de Vendiva en el navegador del teléfono (Safari o Chrome), ya con su sesión, gracias a un **enlace de un solo uso que vence en 10 minutos** (`POST /api/cuenta/enlace-web` → `/?acceso=...#planes`; en la base solo queda su huella). Ahí paga con Stripe como en la web. Al volver a la app, el estado se pone al día solo. Cancelar, seguir con el plan y «Mis recibos y forma de pago» siguen en la app (no cobran).
- **Apple (tienda de EE. UU.):** desde mayo de 2025 se permiten botones y enlaces a pagar en la web. Sigue sin resolverse si Apple puede exigir además su propio cobro (guía 3.1.3(b)). **Si Apple lo exige, se agrega su cobro (StoreKit)** como otra forma de pagar los mismos planes; el código quedó preparado para eso en un solo lugar (`HojaPagoWeb` en `src/pantallas/Planes.jsx` y `src/nativo.js`).
- **Google Play (EE. UU.):** hay que inscribir la app en el programa de **enlaces a contenido externo** en Play Console. Google cobra una comisión también por esas ventas y pide reportarlas desde el 1 de octubre de 2026. Las tasas exactas se confirman al inscribirse.

**Pendiente de decisión de la dueña:**

1. **Hosting: Railway** (decisión de la dueña, 27 nov 2026). La configuración está lista y **no se ha contratado ni conectado nada**: `.railway/railway.ts` (app, base de datos, bucket de copias y copia nocturna) y la guía paso a paso en **`DESPLIEGUE.md`**, con las copias de seguridad en dos capas (las de Railway y unas propias, cifradas, cada noche: `npm run respaldo`). Falta comprar el dominio. Precios oficiales confirmados el 27 nov 2026:

   | | Railway | Render | Fly.io |
   |---|---|---|---|
   | Plan de la cuenta | Hobby $5/mes, incluye $5 de uso | Hobby $0 (personal) o Pro $25/mes fijo | Sin cuota fija |
   | Servidor | Por uso: ~$10 por GB de memoria al mes, ~$20 por vCPU al mes | Starter $7/mes (512 MB) | shared-cpu-1x 512 MB: $3.69/mes |
   | Base de datos | Por uso (la mantiene uno mismo) | Desde ~$6–7/mes + $0.30/GB | Managed Postgres Basic $38/mes |
   | Tráfico | $0.05/GB | Hobby 5 GB incluidos, luego $0.15/GB | según su tabla |
   | **Estimado para Vendiva** | **~$7–12/mes** | **~$14–16/mes** (o ~$40 con Pro) | **~$42–44/mes** |

2. **Impuestos y revisión legal** de privacidad y términos (siguen siendo borradores).

## Decisiones de la dueña sobre la Parte 1

- La pestaña Planes se queda como está: su plan, su saldo de créditos y la tabla de los 4 planes.
- Los créditos del plan se reponen solos el día 1.
- El modelo de Claude fue `claude-opus-5-5` hasta el 11 de noviembre de 2026; desde entonces es `claude-haiku-5-5`.
- Al registrarse hay una casilla obligatoria, «Confirmo que tengo 18 años o más». Sin marcarla el servidor no crea la cuenta, y queda guardado cuándo la marcó.
- **Queda para después, por decisión suya (no construir todavía):** recuperar la contraseña olvidada y aceptar las políticas al registrarse.
- El hosting todavía no se elige: por ahora se prueba en local.

## Datos del negocio

Vendiva · 420 Opa Locka Blvd, North Miami, FL 33168 · machadodelosangele@gmail.com · Ley de Florida.

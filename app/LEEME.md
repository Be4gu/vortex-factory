# Pizarra

Herramienta local para planificar, revisar y montar los vídeos de un canal. Qué hace y por qué: `../.scratch/pizarra/spec.md`, `../.scratch/shorts/spec.md`, `../.scratch/beagu/spec.md`, `../docs/adr/` y `../GLOSSARY.md`.

- **Abrir:** desde el código, el icono «Vortex Factory» del escritorio (lo crea `../Crear icono en el escritorio.ps1`). Los iconos de antes abren lo mismo.
- **Cómo van juntas:** `vortex.mjs` pone un solo servidor en `localhost:47615`. Lo que empieza por `/pizarra/` va a `servidor.mjs`, y lo demás, al `servidor.mjs` de Beagu Studio. La ventana es la suya, con la pizarra en un marco. Se hablan con `postMessage`: `abre` (cambia de pestaña), `nueva` (hay versión nueva), y `oculta` y `visible` (los vídeos sueltan su conexión). Los avisos de la pizarra se piden por `127.0.0.1`, porque el navegador solo abre 6 conexiones por nombre y los vídeos del editor las necesitan.
- **Colores:** hay modo claro y oscuro, y los dos valen para toda la app. Lo elige el selector de arriba y lo pinta `public/tema.js`, que está igual en las dos partes. Los colores están en variables al principio de `src/estilos.css` aquí y de `src/styles.css` en Beagu Studio: si cambia uno, se cambia en los dos sitios (hay una prueba que lo comprueba). Lo que va encima de un vídeo o de una foto no cambia con el modo.
- **Sola:** con `PIZARRA_PUERTO` arranca solo la pizarra; así van casi todas las pruebas. Las de las dos juntas están en `tests/vortex.spec.mjs`.
- **Cambiar algo:** `npm run build` y volver a abrir el icono. La ventana abierta se pone al día sola.
- **Probar:** `npm test`. Usa notas, disco, Beagu Studio y un Claude de mentira, y se compila aparte, en `dist-pruebas/`: no gasta suscripción ni toca la pizarra abierta.
- **De quién es:** en el código no hay nombres, carpetas, marca ni sonidos de nadie. Los pone la pantalla «Ajustes» (`src/Ajustes.jsx`, `servidor/ajustes.mjs`), que sale sola la primera vez. El canal, el nombre (`autor`) y las carpetas van a `../datos/canales.json`; la música, los efectos y la marca, a `ajustes.json` de Beagu Studio (`servidor/ajustes.cjs` allí explica cada campo). En lo que se le dice a Claude se escribe `{{autor}}`, y `servidor/autor.mjs` pone el nombre al enviarlo.
- **Programas que no van en el instalador:** ffmpeg, Python con OpenCV, Whisper y yt-dlp. `servidor/programas.mjs` mira si ya están y, si no, los baja a `herramientas/` de Beagu Studio cuando alguien pulsa «Preparar» (`src/Programas.jsx`).
- **Quien empieza de cero** encuentra las recetas generales, la nota «Mi canal» y un primer encargo (`bienvenida`, en `servidor/ajustes.mjs`).
- **Para los demás:** `../instalador/LEEME.md`.
- **Datos:** `../datos/`. `canales.json` dice dónde están las notas y los vídeos de cada canal, y con `beagu`, si hace falta, dónde está la carpeta `app` de Beagu Studio (sin él, se busca al lado y en `~/.vortex-factory.json`, que se escribe al abrir la app). Hay una copia diaria de cada pizarra en `copias/`, y otra de cada nota antes de cambiarla.

| Carpeta | Qué hay |
| --- | --- |
| `servidor/` | notas, pizarras, chat con Claude, vídeos, disco y lo que monta los vídeos |
| `comun/` | qué ha usado cada resultado, si está desfasado, cuántos shorts faltan y qué toca en Beagu Studio; lo usan el servidor y la pantalla |
| `src/` | la pantalla |
| `recetas/` | las seis recetas que la pizarra crea la primera vez que hacen falta, las cinco generales para quien empieza y la nota «Mi canal» |

Las subcarpetas de cada vídeo son las de Beagu Studio (`servidor/canal.cjs` allí, `servidor/disco.mjs` aquí): si cambian en un sitio, hay que cambiarlas en el otro.

## La unión con Beagu Studio

Está en `servidor/beagu.mjs`. Usa el código de Beagu Studio en un programa aparte, sin que esté abierto, y si falla la pizarra sigue igual. Decisión: `../docs/adr/0003`.

| Qué usa de allí | Para qué |
| --- | --- |
| `canal.cjs`: `existe`, `listarVideos`, `listarShorts`, `SUBCARPETAS` | encontrar cada vídeo y la carpeta de cada short suelto |
| `brutos.cjs`: `fichaDe`, `fichas`, `videosDe`, `sello`, `leer`, `leerJson`, `dirDe`, `TIPOS`, `HABLA` | leer lo grabado, con los trozos elegidos como un plano más (`elegido`) |
| `guion.cjs`: `archivo`, `resolver`, `guardar` | comprobar el guion de montaje y dejarlo allí |
| `revisar.cjs`: `finales`, `informe` | saber si el vídeo final está revisado |
| `conector/server/index.js`: `ver_short`, `montar_short`, `crear_short_proyecto`, `crear_animacion` | montar los shorts y dejar cualquier vídeo como proyecto |
| `ajustes.cjs`: `leer`, `guardar`, `sonidos`, `paraLaPagina`; las carpetas de música y efectos (solo se leen) y `sfx.cjs`: `destino` | la marca, la música y los efectos de sonido, y el nombre con el que se copian a `medios/` al terminar un vídeo largo allí |
| `src/` (el motor y `marca-piezas.js`), `docs/marca/kit.json`, `servidor/html/captura.cjs` y las tipografías; solo se leen | pintar los rótulos, la señal y el mapa de los vídeos largos |
| `davinci.cjs`: `planear`, `otio`, `script`, `lua`, `carasDe`, `carpetaScripts`, `SCRIPT`, con su `davinci.lua`, y `premontaje.cjs`: `sondear` | los cortes, las transiciones y el programa del menú de DaVinci (`Workspace › Scripts`). La pizarra le añade lo suyo con `servidor/davinci-monta.mjs` y `davinci-extra.lua`. En las pruebas, `PIZARRA_RESOLVE` dice qué programa se abre (vacío, ninguno) y `BEAGU_DAVINCI_SCRIPTS`, dónde se deja el del menú |
| `gpx.cjs`: `leerRuta`, `serieRuta`, `posicionEn`, `horaDeNombre`, `rotuloKmAlt` | el mapa y el kilómetro de cada sitio |
| `voz.cjs`: `asegurar` | escuchar los brutos antes de dejar allí un guion, para que DaVinci también corte en los silencios |
| `ffmpeg.cjs`: `findFfmpeg` | montar los borradores largos y mirar los vídeos de otros |
| `brutos.cjs`: `transcripcion`, y `herramientas/whisper/`: `whisper-vad-speech-segments.exe` y `ggml-silero-….bin` | llevar los cortes a los silencios (`servidor/voz.mjs`). Si falta el detector, se corta donde diga Beagu Studio |
| `iniciar.cmd`, el puerto 47615, `/api/estado`, `#brutos` y `#motion` | abrirlo donde toca |

Si cambian las funciones, falla la prueba «con el código de verdad de Beagu Studio». Lo de abrirlo se prueba con uno de mentira: si cambian el puerto o `iniciar.cmd`, hay que mirarlo a mano.

- **Solo escribe allí al pulsar un botón:** el guion de montaje («Pasar a Beagu Studio») y un vídeo como proyecto («Retocar» o «Terminarlo en Beagu Studio»). De un vídeo largo deja además un vídeo ligero de cada bruto en `medios/pizarra-….mp4`, unos 100 MB por minuto. Si había otro guion de montaje, deja una copia en `../datos/<canal>/copias/beagu/`.
- **«Terminarlo en DaVinci» no escribe en Beagu Studio.** Deja los rótulos, el mapa y los círculos en `07 Overlays` de la carpeta del vídeo (ProRes 4444 a 2560×1440, unos 500 MB para nueve minutos) y el programa en el menú de DaVinci.
- **Lo que guarda aquí:** lo último que ha leído, en `../datos/<canal>/beagu/`, y las propuestas de montaje, en `../datos/<canal>/montajes/`.

## Cambiar una receta de fábrica

Las recetas que ya están en Obsidian se ponen al día solas al abrir la pizarra, pero solo si no las ha tocado quien la usa, y con copia en `../datos/<canal>/copias/notas/`. Para eso, antes de cambiar un archivo de `recetas/` hay que apuntar su huella en `recetas/anteriores.json`:

```bash
tr -d '\r' < recetas/corto.md | grep -v '^actualizado:' | sha1sum | cut -c1-16
```

## Aprender de otros vídeos

Qué hace: `../.scratch/estudios/spec.md`. Está en `servidor/estudios.mjs` (los pasos), `estudia.mjs` (bajar y medir uno de YouTube) y `davinci.mjs` (leer los propios de los proyectos de DaVinci; en las pruebas, `PIZARRA_DAVINCI` dice dónde están). Hace falta `yt-dlp` en el PATH (`pip install -U yt-dlp`); si YouTube deja de dejar bajar vídeos, casi siempre es que hay que ponerlo al día. En las pruebas se cambia por uno de mentira con `PIZARRA_YTDLP`.

## Vídeos montados

Qué hace: `../.scratch/beagu/montados.md`. Está en `servidor/montados.mjs` (los pasos), `conector.mjs` (Beagu Studio) y `pelicula.mjs` (ffmpeg).

- **Dónde se corta:** `../docs/como-se-corta.md`.
- **Un short:** Claude recibe el guion, lo grabado, la receta «Cómo monto los shorts», los estudios aprobados y fotogramas. Beagu Studio pone los segundos, enseña cómo queda, Claude lo repasa y se monta. Poco más de un minuto.
- **Un vídeo largo:** se monta con ffmpeg a 1080p desde el guion de montaje. Un minuto y medio para siete minutos de vídeo.
- **Se guardan** en `../datos/<canal>/montados/<tarjeta>/`: tres versiones de un short (unos 45 MB cada una) y dos de un vídeo largo (unos 70 MB por minuto). Lo que lleve dos semanas sin estar en ninguna pizarra se borra al abrir.
- **«Exportar» copia** el vídeo a `Shorts` o a `03 Final` del canal, y nunca pisa otro.

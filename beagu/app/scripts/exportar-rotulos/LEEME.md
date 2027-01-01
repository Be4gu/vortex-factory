# Exportar rótulos para DaVinci

Saca los rótulos (animaciones de Beagu Studio) como **un MOV con transparencia por rótulo** (ProRes 4444, 2560 × 1440 a 29,97 fps, color BT.709), sin abrir la app ni exportarlos uno a uno. Con `--formato png` salen como secuencias PNG, una carpeta por rótulo.

Desde Claude, con el conector: `exportar_animacion({"buscar":"Vuelta · R"})`. Desde la app, uno a uno: el botón «MOV para DaVinci» del diálogo de exportar.

- Pinta con el **mismo motor que la app** (`src/engine`), en un navegador sin ventana (Brave, Chrome o Edge).
- Lee los proyectos de la **última copia de seguridad automática** (`copias/AAAA-MM-DD_HHMM.json`). Así respeta lo que hayas retocado a mano: si acabas de cambiar algo, espera a que la app haga la copia (unos minutos con la app abierta).
- No toca los proyectos ni la app: solo escribe los MOV (o los PNG).
- Solo pinta los fotogramas que cambian: un título quieto 4 segundos se pinta una vez.
- Si a la animación le falta una tipografía, se para y lo dice (antes salía con una letra de Windows sin avisar).

## Uso

```
npm run rotulos -- --buscar "Vuelta · R" --hoja "D:\Canal\2026-11 Mi ruta\02 DaVinci\hoja-de-montaje.md"
```

Por defecto los deja en `07 Overlays` del **vídeo activo del canal** (el de `exportados/canal-activo.json`), con el minuto en el nombre: `R04_datos_como-elegi-la-ruta_1m12.mov`. En PNG, cada uno en su carpeta: `R04_datos_como-elegi-la-ruta_1m12/R04_datos_como-elegi-la-ruta_1m12_00000.png`, `…_00001.png`…

| Opción | Qué hace |
|---|---|
| `--buscar TEXTO` | Animaciones cuyo nombre lleve ese texto (obligatoria; da igual mayúsculas y tildes). |
| `--solo R10,R20` | Solo esas (por el principio del código o un trozo del nombre). |
| `--salida CARPETA` | Otra carpeta de salida. |
| `--hoja ARCHIVO.md` | Hoja de montaje con filas `\| R01 \| 0:17.2 \| …`: añade el minuto al nombre. |
| `--formato png` | Secuencias PNG en vez de MOV. |
| `--ancho 2560` | Ancho de salida (2560 → 2560 × 1440; 1920 → 1920 × 1080). |
| `--fps 29.97` | 29.97 (por defecto), 30, 25, 24, 23.976, 50, 59.94 o 60. |
| `--navegadores 3` | Navegadores en paralelo (3 va bien). |
| `--copia ARCHIVO` | Usar una copia concreta en vez de la más reciente. |
| `--lista` | Solo enseña qué exportaría y con qué nombre. |

Si se vuelve a exportar un rótulo, el MOV nuevo sustituye al anterior con el mismo nombre (si la exportación falla, se queda el que había). En PNG, primero se borran los de su carpeta con ese mismo nombre, para que no queden fotogramas sueltos de una versión más larga.

## En DaVinci

Arrastra los `.mov` de `07 Overlays` al Media Pool y suéltalos en una pista por encima del vídeo. **Si alguno sale con el fondo negro**: clic derecho en el clip › Atributos de clip › Vídeo › Modo alfa › Directo (*Straight*).

Las secuencias PNG: importa la carpeta y cada una entra como **un solo clip** con su transparencia.

Para meterlos todos de golpe en su sitio sirve la consola de DaVinci (Workspace → Console → Lua):
- `MediaPool:ImportMedia({{FilePath = "…\\R01_…_%05d.png", StartIndex = 0, EndIndex = n - 1}})` importa una secuencia como un clip.
- `MediaPool:AppendToTimeline({{mediaPoolItem = clip, startFrame = 0, endFrame = n - 1, trackIndex = pista, recordFrame = fotograma}})` lo coloca en una pista nueva (`Timeline:AddTrack("video")`).

DaVinci no conserva los marcadores de un `.fcpxml` importado, así que el fotograma de cada rótulo hay que calcularlo a partir de los clips: `TimelineItem:GetLeftOffset()` es el punto de entrada en el bruto y `GetStart()` su posición en el timeline. En la consola, `dofile` está bloqueado: el script se pega en una sola línea.

## MOV o PNG

| | MOV (por defecto) | PNG |
|---|---|---|
| Archivos | 1 por rótulo | 1 por fotograma |
| Color | BT.709 marcado dentro del archivo | sin marcar |
| Transparencia en DaVinci | casi siempre bien; en un vídeo DaVinci no la leyó | bien siempre |

Los dos casos de MOV eran el mismo tipo de archivo, y no está claro qué cambió en DaVinci. Con un vídeo nuevo, prueba primero un rótulo; si ni cambiando el modo alfa se ve bien, usa `--formato png`.

# Cómo está hecha

Dos partes en una sola ventana, con un solo servidor en `localhost:47615`:

- `app/`: la pizarra y `vortex.mjs`, que lo une todo. Detalles en [app/LEEME.md](app/LEEME.md).
- `beagu/app/`: los brutos, el editor y las miniaturas. En el código se llama «Beagu Studio», que es como empezó.
- `instalador/`: hace el instalador.
- `web/`: la página de descarga.

Todo va en español, también el código.

## Arrancarla desde el código

Con Node 24 o más nuevo:

```powershell
npm install --prefix app
npm install --prefix beagu/app
npm run build --prefix app
npm run build --prefix beagu/app
node app/vortex.mjs
```

## Probar

`npm test --prefix app` usa notas, vídeos y un Claude de mentira: no gasta nada ni toca tus datos.

## Hacer el instalador

```powershell
node instalador/prepara.mjs
```

Lo deja en `instalador/salida/`. Usa el compilador de C# que ya trae Windows. Antes hay que dejar el modelo de caras [face_detection_yunet_2023mar.onnx](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) en `beagu/app/herramientas/deteccion/`.

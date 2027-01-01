# Cómo aportar

Gracias por querer echar una mano. Hay sitio para todo el mundo, sepas programar o no. Aquí todo va en español, también el código.

## Sin programar

- **Pruébala y cuenta qué falla.** Lo que más ayuda es verla en ordenadores distintos. Usa el formulario [«Algo no funciona»](../../issues/new/choose).
- **Propón una idea.** Cuenta qué quieres conseguir, no solo el botón que echas en falta.
- **Comparte una receta.** Las recetas le explican a Claude cómo hacer un guion o una idea. Son texto normal: las de fábrica están en [app/recetas](app/recetas). Ponla en [«Discussions»](../../discussions) y, si gusta, entra en la app.
- **Contesta dudas** de quien acaba de llegar.

Antes de subir una captura o un registro, mira que no salga nada tuyo: correo, carpetas, claves o caras de otras personas.

## Con código

1. **Elige algo.** Las tareas con la etiqueta [good first issue](../../labels/good%20first%20issue) son pequeñas y no hace falta conocer el resto. Escribe en la tarea que te pones con ella.
2. **Si es un cambio grande, cuéntalo antes** en una idea. Así no trabajas para algo que luego no encaja.
3. **Haz tu copia** («Fork»), cambia lo que toque y pasa las pruebas.
4. **Envía la propuesta** («Pull request»). Mejor varias pequeñas que una enorme.

Las pruebas se pasan solas con cada propuesta. La primera vez que envías algo hay que aprobarlas a mano, así que pueden tardar en arrancar. Después se revisa el código, se prueba y se te contesta ahí mismo. Nada entra sin esa revisión.

### Qué encaja

- Que sea fácil de usar para quien graba vídeos y no sabe de informática.
- Que los vídeos no salgan del ordenador. Si algo tiene que ir a internet, lo decide quien usa la app.
- Que no dependa de una cuenta de pago nueva.
- Que los brutos no se toquen nunca.

Si usas una IA para escribir código, revísalo y pruébalo tú antes de enviarlo.

## Cómo está hecha

Dos partes en una sola ventana, con un solo servidor en `localhost:47615`:

- `app/`: la pizarra y `vortex.mjs`, que lo une todo. Detalles en [app/LEEME.md](app/LEEME.md).
- `beagu/app/`: los brutos, el editor y las miniaturas. En el código se llama «Beagu Studio», que es como empezó.
- `instalador/`: hace el instalador. Detalles en [instalador/LEEME.md](instalador/LEEME.md).
- `web/`: la página.
- `docs/`: [cómo se llama cada cosa](docs/GLOSARIO.md) y [cómo se decide dónde cortar](docs/como-se-corta.md).

## Arrancarla desde el código

Hace falta Windows y [Node 24](https://nodejs.org) o más nuevo. En una ventana de PowerShell, dentro de la carpeta del proyecto:

```powershell
npm ci --prefix app
npm ci --prefix beagu/app
npm run build --prefix app
npm run build --prefix beagu/app
node app/vortex.mjs
```

Si ya tienes la app instalada, ciérrala antes: las dos usan la misma dirección y comparten los proyectos de miniaturas. Lo que guardas al probar queda en carpetas que git no sube.

## Pasar las pruebas

La primera vez, baja el navegador de las pruebas:

```powershell
npx --prefix app playwright install chromium
```

Y luego:

```powershell
npm test --prefix app
npm test --prefix beagu/app
```

Las notas, los vídeos y Claude son de mentira: no gastan nada ni tocan tus cosas. Las de `app` tardan un par de minutos y las de `beagu/app`, bastante más. Para pasar solo una parte:

```powershell
npm test --prefix beagu/app -- brutos
```

Si no tienes ffmpeg o Python con OpenCV, las que los necesitan se saltan.

Si cambias algo que se ve y fallan las capturas de `beagu/app/tests/referencias`, mira la diferencia en `test-results`. Si es lo que querías, rehazlas con `npm run test:actualizar-referencias --prefix beagu/app`.

## Hacer el instalador

```powershell
node instalador/prepara.mjs
```

Lo deja en `instalador/salida/`. Usa el compilador de C# que ya trae Windows.

## Trato

Habla como te gustaría que te hablaran. No se admiten insultos ni ataques a nadie, y quien los use se queda fuera.

## Licencia

Lo que aportes se publica con la misma licencia que el resto, [AGPL 3](LICENSE), y sigue siendo tuyo. Si añades algo de otra persona, apúntalo en [LICENCIAS.md](LICENCIAS.md) y comprueba que su licencia lo permite.

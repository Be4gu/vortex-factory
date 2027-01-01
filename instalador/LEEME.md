# El instalador

`node instalador/prepara.mjs` junta el código de las dos partes, lo limpia y deja en `instalador/salida/` (fuera de git):

| Qué | Para qué |
| --- | --- |
| `codigo/` | lo que se publica: sin historial, sin notas de trabajo y sin nada de nadie |
| `Instalar-Vortex-Factory.exe` y su `.sha256.txt` | lo que se descarga la gente |
| `web/` | la página, con la versión, el tamaño y la huella puestos |

- **Si encuentra algo personal, se para** y dice en qué archivo. Lo que busca está en `datos/lo que no se publica.txt`, fuera de git: la lista también es personal. Sin ese archivo solo busca claves y correos.
- **Versión:** la de `app/package.json`. Hay que subirla antes de publicar otra.
- **Para GitHub:** con `--repo=quien/nombre`, la página enlaza al instalador de la última versión publicada allí y al código. Con `--web=https://direccion` sale la imagen al compartir el enlace.
- **Publicar otra versión:** subir la versión, preparar con `--repo` y `--web`, guardar `salida/codigo/` en el repositorio público, crear allí la versión con el `.exe` y su `.sha256.txt`, y publicar `salida/web/`. En ese orden: la página enlaza a la última versión publicada.
- **Logo:** en `logo/`. Si cambia, `node instalador/iconos.mjs` rehace los iconos de la app, del instalador y de la web. Después, `npm run build` en las dos partes y volver a ejecutar `Crear icono en el escritorio.ps1`: Windows y el navegador recuerdan el dibujo viejo por el nombre del archivo, y así cada logo lleva el suyo.
- **Licencias:** `textos/LICENCIAS.md` y `licencias/`. Si se añade algo de otros, hay que apuntarlo.

## Qué hace al instalar

Va en C# (`Instalador.cs`, `Lanzador.cs`) porque Windows ya trae el compilador. Copia los archivos en `%LOCALAPPDATA%\Programs\Vortex Factory`, apunta cuáles son en `archivos.txt` y al ponerla al día o quitarla solo toca esos. Lo que crea quien la usa (`Suyas`) se queda, salvo que marque la casilla, y entonces va a la papelera.

Para probarlo sin ventanas: `/silencio /sinaccesos /carpeta=…`. Con `VORTEX_PUERTO` y otro `USERPROFILE` no se mezcla con la que tengas instalada.

## Los programas que baja la app

Están en `app/servidor/programas.mjs`, cada uno con su dirección, su tamaño y su huella: para cambiar de versión hay que cambiar las tres cosas y volver a probarlo. Las pruebas (`tests/programas.spec.mjs`) usan archivos de mentira.

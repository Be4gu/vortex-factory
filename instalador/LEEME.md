# El instalador

`node instalador/prepara.mjs` compila la app y deja en `instalador/salida/` (fuera de git):

| Qué | Para qué |
| --- | --- |
| `limpio/` | los archivos del repositorio, sin nada de lo que guarda quien usa la app |
| `Instalar-Vortex-Factory.exe` y su `.sha256.txt` | lo que se descarga la gente |
| `web/` | la página, con el enlace a GitHub puesto |

- **Si encuentra algo personal, se para** y dice en qué archivo. Lo que busca está en `datos/lo que no se publica.txt`, fuera de git: la lista también es personal. Sin ese archivo solo busca claves y correos. Con `--solo-revisar` mira eso y no hace nada más.
- **Versión:** la de `app/package.json`. Hay que subirla antes de publicar otra.
- **La página:** enlaza a este repositorio, o al que digas con `--repo=quien/nombre`. Y no ofrece descargas directas, solo lleva a GitHub: el instalador no va firmado y Windows avisa al abrirlo. Con `--web=https://direccion` sale la imagen al compartir el enlace.
- **Publicar otra versión:** subir la versión, hacer el instalador y crear en GitHub la versión con el `.exe` y su `.sha256.txt`. La página solo hay que volver a publicarla si cambia.
- **Logo:** en `logo/`. Si cambia, `node instalador/iconos.mjs` rehace los iconos de la app, del instalador y de la web.
- **Licencias:** `../LICENCIAS.md` y `licencias/`. Si se añade algo de otros, hay que apuntarlo.

## Qué hace al instalar

Va en C# (`Instalador.cs`, `Lanzador.cs`) porque Windows ya trae el compilador. Copia los archivos en `%LOCALAPPDATA%\Programs\Vortex Factory`, apunta cuáles son en `archivos.txt` y al ponerla al día o quitarla solo toca esos. Lo que crea quien la usa (`Suyas`) se queda, salvo que marque la casilla, y entonces va a la papelera.

Para probarlo sin ventanas: `/silencio /sinaccesos /carpeta=…`. Con `VORTEX_PUERTO` y otro `USERPROFILE` no se mezcla con la que tengas instalada.

## Los programas que baja la app

Están en `app/servidor/programas.mjs`, cada uno con su dirección, su tamaño y su huella: para cambiar de versión hay que cambiar las tres cosas y volver a probarlo. Las pruebas (`tests/programas.spec.mjs`) usan archivos de mentira.

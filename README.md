# Vortex Factory

Una app de escritorio para Windows que te acompaña de la idea al vídeo: planificas en una pizarra, revisas lo que has grabado y lo montas. Gratis, sin anuncios y de código abierto.

- **Pizarra:** ideas, guiones y revisiones con Claude, que lee tus notas y no hace nada hasta que le dices «Adelante».
- **Brutos:** separa lo grabado por planos, lo pasa a texto y te deja marcar los trozos que tienen que salir.
- **Montaje:** hace un short o un vídeo largo a partir del guion aprobado, y te lo deja en un MP4 o en DaVinci Resolve.
- **Miniaturas:** plantillas y quitar el fondo, sin internet.

Tus vídeos no se suben a ninguna parte. A Claude le llegan tus notas, el texto de lo que dices y algunos fotogramas en pequeño.

## Qué hace falta

- Windows 10 u 11 de 64 bits, y Edge, Chrome o Brave.
- [Claude Code](https://code.claude.com/docs/en/setup), con tu propia cuenta. Los planes de pago lo incluyen y también vale una clave de API. Sin él funcionan los brutos y las miniaturas.
- Unos 600 MB, más los programas que la app te ofrece bajar la primera vez: el motor de vídeo, el análisis de imagen y la transcripción. Con el modelo ligero son otros 700 MB; con el preciso, 3,3 GB.
- DaVinci Resolve, solo si quieres terminar allí.

## Instalarla

Descarga «Instalar-Vortex-Factory.exe» de [la última versión](../../releases/latest) y ábrelo. No pide permisos de administrador.

El instalador no lleva firma digital, porque cuesta dinero cada año. Por eso Windows puede decir que «protegió su PC»: pulsa «Más información» y «Ejecutar de todas formas». Si quieres comprobar antes que es el bueno, compara su huella con la publicada:

```powershell
Get-FileHash "Instalar-Vortex-Factory.exe"
```

Para ponerla al día, pasa el instalador nuevo por encima: tus pizarras y tus ajustes se quedan. Para quitarla, ve a Configuración › Aplicaciones.

## Dónde está lo tuyo

En la carpeta donde se instala: las pizarras en `datos/` y las copias, la biblioteca y los medios en `beagu/app/`. Las notas y los vídeos, donde tú digas la primera vez. Los proyectos de miniaturas los guarda el navegador, con una copia diaria en `beagu/app/copias/`.

## Aportar

Hace falta gente que la pruebe en su ordenador, avise de fallos, dé ideas, comparta recetas o escriba código. En [CONTRIBUTING.md](CONTRIBUTING.md) está cómo, también si no programas.

## Licencia

[AGPL 3](LICENSE): puedes usarla, cambiarla y compartirla, y si repartes una versión cambiada tienes que dar también su código. Lo que hacen otros y va dentro está en [LICENCIAS.md](LICENCIAS.md). Vortex Factory no es un producto de Anthropic, de Google ni de Blackmagic Design.

// Hace los iconos a partir de los dibujos de instalador/logo/ y los deja en las dos partes de la app, en el instalador y en la web. Solo hace falta si cambia el logo: node instalador/iconos.mjs
//   icono.svg               turquesa intermedio, para donde no se sabe el fondo: escritorio, barra de tareas, pestaña del navegador
//   remolino-claro.svg      junto al nombre, en modo claro
//   remolino-oscuro.svg     junto al nombre, en modo oscuro; también en el instalador y en la web, que son oscuros
// Los que acaban en «-pequeno» están adaptados para que se lean a 32 px o menos.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dondeBeagu } from '../app/servidor/beagu.mjs';

const AQUI = import.meta.dirname, APP = path.join(AQUI, '..', 'app'), { chromium } = createRequire(path.join(APP, 'package.json'))('@playwright/test'), lee = f => fs.readFileSync(path.join(AQUI, 'logo', f), 'utf8');
const b = await chromium.launch(), p = await b.newPage({ deviceScaleFactor: 1 });
async function pinta(n, svg = lee(n <= 32 ? 'icono-pequeno.svg' : 'icono.svg')) { // cada tamaño se pinta aparte: queda más nítido que encoger uno grande
  await p.setViewportSize({ width: n, height: n }); await p.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${svg}`); const png = await p.screenshot({ omitBackground: true });
  const px = await p.evaluate(async ([u, n]) => { const i = new Image(); i.src = u; await i.decode(); const c = new OffscreenCanvas(n, n).getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(0, 0, n, n).data]; }, ['data:image/png;base64,' + png.toString('base64'), n]); return { n, png, px };
}
/** los pequeños van como mapa de bits, que lo entiende todo; el de 256, como PNG */
function bmp({ n, px }) {
  const cab = Buffer.alloc(40); cab.writeUInt32LE(40, 0); cab.writeInt32LE(n, 4); cab.writeInt32LE(n * 2, 8); cab.writeUInt16LE(1, 12); cab.writeUInt16LE(32, 14); const d = Buffer.alloc(n * n * 4), m = Buffer.alloc(Math.ceil(n / 32) * 4 * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = ((n - 1 - y) * n + x) * 4, i = (y * n + x) * 4; d[o] = px[i + 2]; d[o + 1] = px[i + 1]; d[o + 2] = px[i]; d[o + 3] = px[i + 3]; } return Buffer.concat([cab, d, m]);
}
const l = []; for (const n of [16, 20, 24, 32, 40, 48, 64, 128, 256]) l.push(await pinta(n)); const grande = await pinta(512), ventana = await pinta(256, lee('remolino-oscuro.svg')); await b.close();
const datos = l.map(i => (i.n === 256 ? i.png : bmp(i))), cab = Buffer.alloc(6 + 16 * l.length); cab.writeUInt16LE(1, 2); cab.writeUInt16LE(l.length, 4); let en = cab.length;
l.forEach((i, k) => { const o = 6 + 16 * k; cab[o] = cab[o + 1] = i.n % 256; cab.writeUInt16LE(1, o + 4); cab.writeUInt16LE(32, o + 6); cab.writeUInt32LE(datos[k].length, o + 8); cab.writeUInt32LE(en, o + 12); en += datos[k].length; });
const ico = Buffer.concat([cab, ...datos]);
const BEAGU = path.join(dondeBeagu(), 'public'), WEB = path.join(AQUI, '..', 'web', 'img'), deja = (d, f, x) => fs.writeFileSync(path.join(d, f), x);
for (const d of [path.join(APP, 'public'), BEAGU]) { deja(d, 'icono.ico', ico); deja(d, 'icono.png', grande.png); }
// el navegador recuerda durante días el icono de la ventana por su dirección: con la huella del dibujo en ella, un logo nuevo se ve a la primera
const huella = createHash('sha256').update(ico).digest('hex').slice(0, 8);
for (const f of [path.join(APP, 'index.html'), path.join(BEAGU, '..', 'index.html')]) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/(icono\.(?:ico|png))(\?v=\w+)?"/g, `$1?v=${huella}"`));
for (const f of ['remolino-claro-pequeno.svg', 'remolino-oscuro-pequeno.svg']) deja(BEAGU, f, lee(f));
for (const f of ['icono-pequeno.svg', 'remolino-oscuro.svg']) deja(WEB, f, lee(f));
deja(path.join(AQUI, 'logo'), 'ventana.png', ventana.png);

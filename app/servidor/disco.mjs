// Mira y crea las carpetas de los vídeos. Va en un programa aparte y con tiempo límite:
// si el disco está dormido, lento o desconectado, la pizarra no se queda esperando.
// Mismas carpetas que Beagu Studio (servidor/canal.cjs): si cambian allí, hay que cambiarlas aquí.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SUBCARPETAS = ['01 Brutos', '02 DaVinci', '03 Final', '04 Shorts', '05 Miniaturas', '06 Publicación', '07 Overlays'], VIDEO = /\.(mp4|mov|mkv|avi|m4v|mts|insv)$/i;
export const NOMBRE = /^\d{4}-(0[1-9]|1[0-2]) \S.*$/;

function hayVideo(dir, hondo) {
  let l; try { l = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  return l.some(d => d.isFile() && VIDEO.test(d.name)) || (hondo > 0 && l.some(d => d.isDirectory() && hayVideo(path.join(dir, d.name), hondo - 1)));
}
const HACE = {
  mira: raiz => fs.readdirSync(raiz, { withFileTypes: true }).filter(d => d.isDirectory() && NOMBRE.test(d.name)).map(d => ({ nombre: d.name, montado: hayVideo(path.join(raiz, d.name, '03 Final'), 0), grabado: hayVideo(path.join(raiz, d.name, '01 Brutos'), 3) })),
  crea: (raiz, nombre) => { // nunca borra ni vacía nada
    if (!NOMBRE.test(nombre) || /[\\/:*?"<>|]/.test(nombre) || !fs.statSync(raiz).isDirectory()) throw new Error('nombre');
    const existia = fs.existsSync(path.join(raiz, nombre)); for (const s of SUBCARPETAS) fs.mkdirSync(path.join(raiz, nombre, s), { recursive: true }); return { existia };
  },
  /** copia un vídeo terminado a la carpeta del canal. Nunca pisa otro: «nombre (2)» */
  guarda: (raiz, origen, carpeta, nombre) => {
    if (!/^(Shorts|\d{4}-(0[1-9]|1[0-2]) [^\\/:*?"<>|]+[\\/]03 Final)$/.test(carpeta) || /[\\/:*?"<>|]/.test(nombre) || !fs.statSync(raiz).isDirectory()) throw new Error('sitio');
    const dir = path.join(raiz, carpeta), e = path.extname(nombre), b = path.basename(nombre, e); fs.mkdirSync(dir, { recursive: true }); let f = path.join(dir, nombre); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${b} (${i})${e}`);
    const tmp = f + '.copiando'; try { fs.copyFileSync(origen, tmp); fs.renameSync(tmp, f); } catch (x) { fs.rmSync(tmp, { force: true }); throw x; } return f;
  },
};
const YO = fileURLToPath(import.meta.url);
/** -> lo que devuelve, o null si el disco no contesta */
export const disco = (que, ...args) => conTope(Number(process.env.PIZARRA_DISCO_TOPE || 10000), que, ...args);
export const conTope = (tope, que, ...args) => new Promise(si => {
  const p = spawn(process.execPath, [YO, que, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let s = '';
  const reloj = setTimeout(() => { p.kill(); si(null); }, tope);
  p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { s += d; }); p.on('error', () => { clearTimeout(reloj); si(null); });
  p.on('close', c => { clearTimeout(reloj); try { si(c === 0 ? JSON.parse(s) : null); } catch { si(null); } });
});
if (process.argv[1] && path.resolve(process.argv[1]) === YO) {
  const lento = Number(process.env.PIZARRA_DISCO_LENTO || 0); if (lento) await new Promise(r => setTimeout(r, lento)); // solo para las pruebas
  try { process.stdout.write(JSON.stringify(HACE[process.argv[2]](...process.argv.slice(3)))); } catch { process.exitCode = 1; }
}

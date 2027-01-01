// Las notas de Obsidian de un canal: listar, leer, guardar una que el usuario ha cambiado y crear recetas.
// Aquí no se borra ni se renombra nada.
import fs, { existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

/** dentro de Vortex Factory no hay un «Beagu Studio» aparte: es el editor de la misma app */
export const nombra = t => (process.env.VORTEX ? String(t).replace(/\b([aA]|[dD]e) Beagu Studio/g, '$1l editor').replace(/\b(Este|este) Beagu Studio/g, '$1 editor').replace(/(^|[.:] )Beagu Studio/g, '$1El editor').replaceAll('Beagu Studio', 'el editor') : t);
export class Fallo extends Error {
  constructor(codigo, mensaje) { super(nombra(mensaje)); this.codigo = codigo; }
}
const huella = t => crypto.createHash('sha1').update(t).digest('hex');
const cache = new Map(); // ruta completa -> { sello, nota }

/** «Recetas/Guion.md» -> ruta completa, siempre dentro de la carpeta de notas del canal */
async function rutaDe(raiz, ruta) {
  const partes = String(ruta || '').split('/');
  if (!ruta || !/\.md$/i.test(ruta) || /[\\:*?"<>|\x00-\x1f]/.test(ruta) || partes.some(p => !p || p.startsWith('.'))) throw new Fallo(400, 'Esa nota no es válida.');
  const completa = path.join(raiz, ...partes);
  let real;
  try { real = await fsp.realpath(completa); } catch { throw new Fallo(404, 'No encuentro esa nota.'); }
  const base = await fsp.realpath(raiz);
  if (!real.startsWith(base + path.sep)) throw new Fallo(400, 'Esa nota está fuera de la carpeta del canal.');
  return real;
}

function partir(texto) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(texto);
  const datos = {};
  if (m) for (const l of m[1].split(/\r?\n/)) { const k = /^([\w-]+):\s*(.+)$/.exec(l); if (k) datos[k[1]] = k[2].trim().replace(/^["']|["']$/g, ''); }
  return { datos, cuerpo: m ? texto.slice(m[0].length) : texto };
}
const limpio = l => l.replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[([^\]|]*\\?\|)?([^\]]*)\]\]/g, '$2').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[__+/g, '[\u2026').replace(/[*_`]{1,3}/g, '').replace(/^\s*(?:[-+>]|\d+\.)\s+(?:\[[ x]\]\s*)?/i, '').trim();
/** las primeras líneas con contenido, sin títulos ni tablas */
function resumenDe(cuerpo) {
  const l = [];
  for (const x of cuerpo.split(/\r?\n/)) {
    if (/^\s*(#|\||```|---|!\[|>\s*\[!)/.test(x)) continue;
    const t = limpio(x); if (t) l.push(t);
    if (l.join(' ').length > 170) break;
  }
  const t = l.join('\n');
  return t.length > 190 ? t.slice(0, 190).replace(/\s+\S*$/, '') + '…' : t;
}

export async function listar(raiz) {
  const salida = [];
  async function entra(dir, rel) {
    let hijos; try { hijos = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { if (!rel) throw new Fallo(404, 'No encuentro la carpeta de notas: ' + raiz); return; }
    await Promise.all(hijos.map(async h => {
      if (h.name.startsWith('.')) return;
      const completa = path.join(dir, h.name), ruta = rel ? `${rel}/${h.name}` : h.name;
      if (h.isDirectory()) return entra(completa, ruta);
      if (!h.isFile() || !/\.md$/i.test(h.name)) return;
      try {
        const s = await fsp.stat(completa), sello = `${s.mtimeMs}|${s.size}`, c = cache.get(completa);
        if (c && c.sello === sello) return salida.push(c.nota);
        const texto = await fsp.readFile(completa, 'utf8'), { datos, cuerpo } = partir(texto);
        const nota = { ruta, titulo: h.name.replace(/\.md$/i, ''), tipo: datos.tipo || '', fecha: datos.actualizado || datos.fecha_datos || datos.fecha || '', resumen: resumenDe(cuerpo), huella: huella(texto) };
        cache.set(completa, { sello, nota }); salida.push(nota);
      } catch { /* la nota ha cambiado de sitio mientras se leía */ }
    }));
  }
  await entra(raiz, '');
  return salida.sort((a, b) => a.ruta.localeCompare(b.ruta, 'es'));
}

export async function leer(raiz, ruta) {
  const texto = await fsp.readFile(await rutaDe(raiz, ruta), 'utf8');
  return { ruta, titulo: path.posix.basename(ruta).replace(/\.md$/i, ''), texto, huella: huella(texto) };
}

/** Guarda lo que el usuario ha cambiado en la pizarra. Si la nota cambió mientras tanto en Obsidian, no la pisa. La versión anterior se copia en `copias`. */
export async function guardar(raiz, ruta, { texto, huella: antes }, copias) {
  if (typeof texto !== 'string' || texto.length > 2e6) throw new Fallo(400, 'Ese texto no se puede guardar.');
  const completa = await rutaDe(raiz, ruta), ahora = await fsp.readFile(completa, 'utf8');
  if (huella(ahora) !== antes) throw new Fallo(409, 'Esta nota ha cambiado fuera de la pizarra mientras la tenías abierta.');
  if (ahora === texto) return leer(raiz, ruta);
  await fsp.mkdir(copias, { recursive: true });
  const sello = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.writeFile(path.join(copias, `${sello} ${path.basename(completa)}`), ahora, 'utf8');
  const crlf = ahora.includes('\r\n'); // el cuadro de texto del navegador siempre devuelve \n
  await escribir(completa, crlf ? texto.replace(/\r?\n/g, '\r\n') : texto);
  return leer(raiz, ruta);
}

export async function crearReceta(raiz, nombre, canal) {
  const n = String(nombre || '').trim();
  if (!n || n.length > 100 || n.startsWith('.') || /[\\/:*?"<>|#^[\]\x00-\x1f]/.test(n) || /[. ]$/.test(n)) throw new Fallo(400, 'Ese nombre no vale para una nota. Evita / \\ : * ? " < > | # ^ [ ]');
  await fsp.mkdir(path.join(raiz, 'Recetas'), { recursive: true });
  const ruta = `Recetas/${n}.md`, hoy = new Date().toLocaleDateString('sv');
  try { await fsp.writeFile(path.join(raiz, 'Recetas', `${n}.md`), `---\ntipo: receta\ncanales: ${canal}\nactualizado: ${hoy}\n---\n\n# ${n}\n\n## Qué necesita\n- \n\n## Reglas\n1. \n\n## Qué devuelve\n- \n`, { flag: 'wx' }); }
  catch (e) { if (e.code === 'EEXIST') throw new Fallo(409, 'Ya hay una receta con ese nombre.'); throw e; }
  return leer(raiz, ruta);
}

/** Una receta que trae la pizarra. Si ya hay una con ese nombre, vale la que hay: puede estar cambiada por el usuario. */
export async function recetaDeFabrica(raiz, nombre, archivo) {
  const ruta = `Recetas/${nombre}.md`, texto = (await fsp.readFile(archivo, 'utf8')).replace('{{hoy}}', new Date().toLocaleDateString('sv'));
  await fsp.mkdir(path.join(raiz, 'Recetas'), { recursive: true });
  try { await fsp.writeFile(path.join(raiz, 'Recetas', `${nombre}.md`), texto, { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return leer(raiz, ruta);
}

/** Pone al día las recetas que trae la pizarra y que el usuario no ha cambiado: si la nota es igual que una versión anterior (sin contar la fecha), se cambia por la nueva y la de antes se copia. -> cuáles */
export async function renuevaRecetas(raiz, nombres, dir, copias) {
  const viejas = JSON.parse(await fsp.readFile(path.join(dir, 'anteriores.json'), 'utf8')), sello = t => huella(t.replace(/\r/g, '').split('\n').filter(l => !l.startsWith('actualizado:')).join('\n')).slice(0, 16), hechas = [];
  for (const [k, l] of Object.entries(viejas)) {
    const n = await leer(raiz, `Recetas/${nombres[k]}.md`).catch(() => null); if (!n || !l.includes(sello(n.texto))) continue;
    await guardar(raiz, n.ruta, { texto: (await fsp.readFile(path.join(dir, `${k}.md`), 'utf8')).replace(/\r/g, '').replace('{{hoy}}', new Date().toLocaleDateString('sv')), huella: n.huella }, copias); hechas.push(n.titulo);
  } return hechas;
}

/** Una nota nueva. Si ya hay una con ese nombre, no la toca: crea «nombre (2)». -> ruta */
export async function crear(raiz, carpeta, nombre, texto) {
  const n = nombre.replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110).replace(/[. ]+$/, '') || 'Sin título';
  await fsp.mkdir(path.join(raiz, carpeta), { recursive: true });
  for (let i = 1; ; i++) {
    const f = `${n}${i > 1 ? ` (${i})` : ''}.md`;
    try { await fsp.writeFile(path.join(raiz, carpeta, f), texto, { encoding: 'utf8', flag: 'wx' }); return `${carpeta}/${f}`; }
    catch (e) { if (e.code !== 'EEXIST' || i > 200) throw e; }
  }
}

/** Escribe entero o no escribe: nunca deja un archivo a medias. */
export async function escribir(archivo, texto) {
  const tmp = `${archivo}.${process.pid}.tmp`;
  const f = await fsp.open(tmp, 'w');
  try { await f.writeFile(texto, 'utf8'); await f.sync(); } finally { await f.close(); }
  for (let i = 0; ; i++) {
    try { await fsp.rename(tmp, archivo); return; }
    catch (e) { if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await fsp.rm(tmp, { force: true }); throw e; } await new Promise(r => setTimeout(r, 60 * (i + 1))); } // Obsidian o el antivirus la tienen abierta un instante
  }
}

/** Si las notas están en una bóveda de Obsidian: { vault, carpeta }, con la carpeta contada desde la bóveda. Si no, null: valen igual, son archivos de texto */
export function boveda(raiz) {
  for (let d = path.resolve(raiz), i = 0; i < 8; i++) { if (existsSync(path.join(d, '.obsidian'))) return { vault: path.basename(d), carpeta: path.relative(d, raiz).replaceAll('\\', '/') }; const p = path.dirname(d); if (p === d) break; d = p; } return null;
}
/** enseña una nota en el Explorador de Windows */
export async function enCarpeta(raiz, ruta) { const f = await rutaDe(raiz, ruta); spawn('explorer.exe', ['/select,', f], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); return { ok: true }; }

/** Avisa cuando cambia algo en la carpeta de notas. */
export function vigilar(raiz, aviso) {
  let w, reloj, cerrado = false;
  const empieza = () => {
    if (cerrado) return;
    try { w = fs.watch(raiz, { recursive: true }, (_, f) => { if (f && !/\.md$/i.test(f)) return; clearTimeout(reloj); reloj = setTimeout(aviso, 200); }); w.on('error', () => { w.close(); setTimeout(empieza, 5000).unref(); }); }
    catch { setTimeout(empieza, 5000).unref(); }
  };
  empieza();
  return () => { cerrado = true; clearTimeout(reloj); w?.close(); };
}

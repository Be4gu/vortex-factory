// Los ajustes de quien usa la app: su canal, su nombre, sus carpetas y su marca. Los escribe la pantalla «Ajustes», que también sale la primera vez.
// Lo de la pizarra (nombre, notas y vídeos) se queda en datos/canales.json; la música, los efectos y la marca, en ajustes.json de Beagu Studio.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Fallo, escribir, recetaDeFabrica } from './notas.mjs';
import { GENERALES } from '../comun/beagu.mjs';
import { ajustesDe } from './beagu.mjs';

const esCarpeta = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }, linea = (v, max = 60) => String(v ?? '').replace(/[\x00-\x1f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'canal';
const casa = () => process.env.USERPROFILE || '';
/** lo que se propone la primera vez */
const DE_FABRICA = () => ({ nombre: '', autor: '', usuario: '', notas: path.join(casa(), 'Documents', 'Vortex Factory', 'Notas'), videos: path.join(casa(), 'Videos', 'Vortex Factory'), musica: '', efectos: '' });

export function leeAjustes(canal, app) {
  const a = ajustesDe(app).leer(app); if (!canal) return { nuevo: true, ...DE_FABRICA() };
  return { nuevo: false, nombre: canal.nombre, autor: canal.autor || '', usuario: a.marca?.principal?.usuario || '', notas: canal.notas, videos: canal.videos, musica: a.musica || '', efectos: a.efectos || '', clave: canal.clave === true };
}
/** una carpeta escrita a mano: entera y en un disco que exista. Las de notas y vídeos se crean si no están; la música y los efectos tienen que estar */
async function carpeta(v, nombre, crea) {
  const d = String(v ?? '').trim().replace(/^"|"$/g, ''); if (!d) { if (crea) throw new Fallo(400, `Falta la carpeta de ${nombre}.`); return ''; }
  if (!path.isAbsolute(d) || /[*?"<>|\x00-\x1f]/.test(d)) throw new Fallo(400, `La carpeta de ${nombre} tiene que ir entera, como C:\\Usuarios\\…`);
  const f = path.resolve(d); if (esCarpeta(f)) return f; if (!crea) throw new Fallo(400, `No encuentro la carpeta de ${nombre}: ${f}`);
  try { await fsp.mkdir(f, { recursive: true }); } catch { throw new Fallo(400, `No he podido crear la carpeta de ${nombre}: ${f}`); } return f;
}
/** Guarda los ajustes. `canales` se cambia en el sitio. -> el canal */
export async function guardaAjustes(o, { canales, archivo, app }) {
  const nombre = linea(o.nombre), autor = linea(o.autor, 40), u = linea(o.usuario, 40).replace(/\s/g, ''), usuario = u && !u.startsWith('@') ? '@' + u : u; if (!nombre) throw new Fallo(400, 'Falta el nombre del canal.');
  const [musica, efectos] = [await carpeta(o.musica, 'la música', false), await carpeta(o.efectos, 'los efectos', false)], notas = await carpeta(o.notas, 'las notas', true), videos = await carpeta(o.videos, 'los vídeos', true);
  const canal = canales[0] || { id: slug(nombre) }, antes = structuredClone(canal); Object.assign(canal, { nombre, notas, videos, autor, clave: o.clave === true }); if (!autor) delete canal.autor; if (!canal.clave) delete canal.clave; if (!canales.length) canales.push(canal);
  try { await escribir(archivo, JSON.stringify(canales, null, 2)); } catch (e) { if (antes.nombre) Object.assign(canal, antes); else canales.length = 0; throw e; }
  const B = ajustesDe(app), a = B.leer(app), marca = { ...a.marca, principal: { ...a.marca?.principal, nombre, ...(usuario ? { usuario } : {}) } };
  if (fs.existsSync(path.join(app, 'servidor', 'ajustes.cjs'))) B.guardar({ autor, canal: nombre, carpetaVideos: videos, musica, efectos, marca }, app);
  return canal;
}
/** Lo que encuentra quien empieza: las recetas generales, la nota «Mi canal» para rellenar y un primer encargo ya unido a ella. No toca nada que ya esté. -> la pizarra de ideas */
export async function bienvenida(canal, dir) {
  const texto = await fsp.readFile(path.join(dir, 'canal.md'), 'utf8'); let datos;
  for (const [k, nombre] of Object.entries(GENERALES)) { const r = await recetaDeFabrica(canal.notas, nombre, path.join(dir, `${k}.md`)); if (k === 'datos') datos = r.ruta; }
  try { await fsp.writeFile(path.join(canal.notas, 'Mi canal.md'), texto.replace('{{hoy}}', new Date().toLocaleDateString('sv')).replace('{{canal}}', canal.nombre), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return { tarjetas: [{ id: 'm-1', clase: 'material', nota: 'Mi canal.md', x: 0, y: 0, w: 320 }, { id: 'r-1', clase: 'receta', nota: datos, x: 0, y: 330, w: 320 },
    { id: 'e-1', clase: 'encargo', titulo: 'Dame 5 ideas de vídeo', texto: 'Para grabar este mes, con lo que tengo.', x: 470, y: 120, w: 320 }], flechas: [['m-1', 'e-1'], ['r-1', 'e-1']], vista: null, version: 0 };
}
/** La ventana de Windows para elegir una carpeta. -> { carpeta } (vacía si se cierra sin elegir) */
export function eligeCarpeta(desde) {
  const guion = "Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.ShowNewFolderButton = $true; if ($env:VORTEX_DESDE -and (Test-Path -LiteralPath $env:VORTEX_DESDE)) { $d.SelectedPath = $env:VORTEX_DESDE }; $p = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }; if ($d.ShowDialog($p) -eq 'OK') { [Console]::Write($d.SelectedPath) }";
  return new Promise((si, no) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', guion], { windowsHide: true, env: { ...process.env, VORTEX_DESDE: String(desde || '') }, stdio: ['ignore', 'pipe', 'ignore'] }); let s = '';
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { s += d; }); p.on('error', () => no(new Fallo(500, 'No he podido abrir la ventana para elegir. Escribe la carpeta a mano.'))); p.on('close', () => si({ carpeta: s.trim() }));
  });
}

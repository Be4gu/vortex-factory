// Los rótulos con la marca del usuario, la señal que sigue a algo y el mapa «Dónde está», para los vídeos largos.
// Los pinta un navegador sin ventana con el código de Beagu Studio (solo se lee) y salen como vídeos con transparencia que pelicula.mjs pone encima.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ajustesDe } from './beagu.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), FPS = 30000 / 1001, E = process.env, A_LA_VEZ = 3;
const TIPO = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const navegadores = () => [['BraveSoftware', 'Brave-Browser'], ['Google', 'Chrome'], ['Microsoft', 'Edge']].flatMap(([a, b]) => [E.ProgramFiles, E['ProgramFiles(x86)'], E.LOCALAPPDATA].filter(Boolean).map(d => path.join(d, a, b, 'Application', b === 'Brave-Browser' ? 'brave.exe' : b === 'Chrome' ? 'chrome.exe' : 'msedge.exe'))).filter(f => fs.existsSync(f));

/* ---------- qué rótulo sale y cuándo ---------- */
export const CLASES = ['titulo', 'lugar', 'datos', 'portada', 'partes'];
const palabras = t => String(t || '').split(/\s+/).filter(Boolean).length, corta = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n), entre = (v, a, b) => Math.min(b, Math.max(a, v));
/** la palabra que se resalta va entre asteriscos, que es como lo entiende Beagu Studio */
const conColor = (t, q) => { const x = corta(q, 40); if (!x || t.includes('*')) return t; const i = t.toLowerCase().indexOf(x.toLowerCase()); return i < 0 ? t : `${t.slice(0, i)}*${t.slice(i, i + x.length)}*${t.slice(i + x.length)}`; };
/** lo que pide Claude -> la pieza de la marca y lo que tiene que durar para leerla. `donde`: «km 4,7 · 1.751 m», de la ruta grabada */
export function piezaDe({ rotulo, clase, detalle, lista, resalta }, donde = '') {
  const texto = corta(rotulo, 90), t = conColor(texto, resalta), d = corta(detalle, 60); if (!texto) return null; const lee = entre(1.6 + .36 * palabras(`${texto} ${d}`), 2.8, 7);
  if (clase === 'lugar') { const debajo = [donde, d].filter(Boolean).join(' · '); if (debajo) return { tipo: 'lugar', campos: { nombre: corta(texto, 40), debajo }, dur: Math.max(3.6, lee) }; }
  if (clase === 'datos') { const l = (Array.isArray(lista) ? lista : []).map(x => corta(x, 44)).filter(Boolean).slice(0, 6); return { tipo: 'datos', campos: { etiqueta: d || 'Datos', dato: t, lista: l.join('\n') || ' ' }, dur: entre(3 + 1.1 * l.length, 3.6, 10) }; }
  if (clase === 'portada') return { tipo: 'portada', campos: { titular: t, dato: d || ' ' }, dur: Math.max(4, lee) };
  if (clase === 'partes') return { tipo: 'partes', campos: { nombre: t, parte: d || ' ' }, dur: Math.max(3, lee) };
  return { tipo: 'tituloArriba', campos: { titulo: conColor(texto, resalta) }, dur: lee };
}
/** Todo lo que se pinta encima, en segundos del vídeo: [{ i (el trozo), t, dur, pieza }]. Un rótulo puede seguir por encima de los cortes, pero nunca se pisa con el siguiente. */
export function piezasEn(trozos) {
  const out = [], total = trozos.reduce((s, t) => s + t.dur, 0); let t = 0;
  trozos.forEach((x, i) => { let ini = t + (x.transicion ? x.paso || 0 : .1); if (x.mapa) { out.push({ i, t: ini, dur: Math.min(x.mapa.dur, total - ini), pieza: x.mapa }); ini += x.mapa.dur; } if (x.pieza) out.push({ i, t: ini, dur: x.pieza.dur, pieza: x.pieza }); for (const s of x.senal || []) out.push({ i, t: t + s.en, dur: s.dur, pieza: s }); t += x.dur; });
  const fijas = out.filter(p => p.pieza.tipo !== 'senal'); fijas.forEach((p, i) => { p.dur = Math.min(p.dur, (fijas[i + 1]?.t ?? total) - p.t - .05); });
  return out.filter(p => p.dur >= 1.3).map(p => ({ ...p, pieza: { ...p.pieza, dur: p.dur } })).sort((a, b) => (a.pieza.tipo === 'senal' ? 0 : 1) - (b.pieza.tipo === 'senal' ? 0 : 1) || a.t - b.t);
}

/* ---------- pintar ---------- */
/** la página que pinta, con el código, las tipografías y los colores de Beagu Studio. Sin red. */
async function abrePagina(app) {
  const { lanzar, dirFuentes } = createRequire(path.join(app, 'servidor', 'html', 'captura.cjs'))('./captura.cjs'), fuentes = dirFuentes(app); let mio = null; try { const k = JSON.parse(fs.readFileSync(['kits-de-marca/principal.json', 'kit-de-marca.json'].map(f => path.join(app, 'exportados', f)).find(f => fs.existsSync(f)), 'utf8')); mio = { ...k.colores, usuario: k.usuario }; } catch { /* no ha cambiado su marca en «Kit de marca» */ }
  const b = await lanzar(navegadores()), ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } }); await ctx.addInitScript(ajustesDe(app).paraLaPagina(app)); if (mio) await ctx.addInitScript(k => { try { localStorage.setItem('beagu-kit-marca', JSON.stringify(k)); } catch { /* */ } }, mio);
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url()), rel = decodeURIComponent(u.pathname).replace(/^\/+/, ''); if (u.hostname !== 'pizarra.local') return r.abort();
    if (!rel) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/f/fonts.css"><script type="module" src="/pizarra.js"></script>' });
    const f = rel === 'pizarra.js' ? path.join(AQUI, 'rotulos-pagina.js') : rel.startsWith('f/') && fuentes ? path.join(fuentes, rel.slice(2)) : /^(src|docs\/marca)\//.test(rel) ? path.join(app, rel) : null; if (!f || rel.includes('..') || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
    if (f.endsWith('.json')) return r.fulfill({ contentType: TIPO['.js'], body: `export default ${fs.readFileSync(f, 'utf8')}` }); return r.fulfill({ contentType: TIPO[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const pagina = async () => { const p = await ctx.newPage(), mal = []; p.on('pageerror', e => mal.push(e.message)); await p.goto('http://pizarra.local/', { waitUntil: 'load' }); await p.waitForFunction(() => window.lista, null, { timeout: 15000 }).catch(() => { throw new Error('No carga el código de Beagu Studio: ' + mal.join(' | ')); }); await p.evaluate(() => window.lista); return p; };
  return { pagina, cierra: () => b.close().catch(() => {}) };
}
/** las capas de Beagu Studio de cada pieza, para dejarlas allí editables. `l`: [{ t, pieza }] -> [[capas]] */
export async function enCapas(app, l) { const v = await abrePagina(app); try { return await (await v.pagina()).evaluate(x => window.pizarra.capas(x), l.map(p => [p.pieza, p.t])); } finally { await v.cierra(); } }
/** pinta cada pieza en `dir`. -> por cada una { f, x, y, w, h, n } o null si no ha salido. Con `escala`, el vídeo es más grande, pero su sitio y su tamaño se dan sobre 1920×1080 */
export async function pinta(app, ffmpeg, l, dir, alPaso = () => {}, { escala = 1 } = {}) {
  const out = l.map(() => null); if (!l.length) return out; const v = await abrePagina(app); let hecho = 0;
  try {
    const cola = l.map((p, i) => [p, i]).sort((a, b) => (b[0].pieza.tipo === 'mapa') - (a[0].pieza.tipo === 'mapa')); // lo que más tarda, primero
    await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, l.length) }, async () => {
      const p = await v.pagina();
      for (let x; (x = cola.shift());) try {
        const r = await p.evaluate(q => window.pizarra.abre(q), x[0].pieza); if (!r) continue; const f = path.join(dir, `p${x[1]}.mov`), ff = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '30000/1001', '-c:v', 'png', '-i', '-', '-c:v', 'copy', f], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] }); let mal = '', sigue = null; const suelta = () => { sigue?.(); sigue = null; }; ff.stdin.on('drain', suelta); ff.on('close', suelta); ff.stderr.on('data', d => { mal += d; }); ff.stdin.on('error', () => {}); const fin = new Promise(si => { ff.on('error', () => si(1)); ff.on('close', si); });
        const guarda = new Map(), usos = new Map(); for (const k of r.de) usos.set(k, (usos.get(k) || 0) + 1);
        for (const k of r.de) { let b = guarda.get(k); if (!b) { b = Buffer.from(await p.evaluate(([i, z]) => window.pizarra.foto(i, z), [k, escala]), 'base64'); if (usos.get(k) > 1) guarda.set(k, b); } if (!ff.stdin.write(b)) await new Promise(si => { sigue = si; if (ff.exitCode !== null) suelta(); }); }
        ff.stdin.end(); if (await fin) throw new Error(mal.slice(-300)); out[x[1]] = { f, x: r.x, y: r.y, w: r.w, h: r.h, n: r.n };
      } catch (e) { console.error('Rótulo sin pintar:', JSON.stringify(x[0].pieza).slice(0, 200), e.message.slice(0, 300)); } finally { alPaso(++hecho, l.length); }
    }));
  } finally { await v.cierra(); }
  return out;
}

'use strict';
/* Copias de seguridad automáticas (Fase K.6): la parte del disco. La app (src/services/copias.js) manda aquí instantáneas de todos
   sus proyectos y las imágenes de IndexedDB, que hasta ahora vivían solo en el navegador.
     app/copias/AAAA-MM-DD_HHMM.json   una instantánea: { app, tipo: 'copia', fecha, proyectos: [registros], imagenes: [catálogo] }
     app/copias/imagenes/<id>.png      cada imagen, UNA sola vez (por id no cambian); .bin si es un audio o vídeo guardado en el navegador
   Retención: las ÚLTIMAS 10 instantáneas más la más reciente de cada día durante 30 días. Las imágenes que ya no cita ninguna copia
   se borran (con 10 minutos de gracia, por si una subida acaba de llegar y su instantánea aún no).
   Todo lo que se escribe pasa por `destino(rel)`: nombres con un formato cerrado (nada de «..» ni separadores) y un tamaño máximo.
   Sin dependencias, y casi todo síncrono. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MB = 1024 * 1024;
const MAX = Number(process.env.BEAGU_COPIAS_MAX) > 0 ? Number(process.env.BEAGU_COPIAS_MAX) : 64 * MB; // una instantánea o una imagen (las pruebas lo bajan)
const ULTIMAS = 10, DIAS = 30;
const GRACIA_MS = process.env.BEAGU_COPIAS_GRACIA_MS !== undefined ? Number(process.env.BEAGU_COPIAS_GRACIA_MS) : 10 * 60e3;

const RE_NOMBRE = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})$/; // AAAA-MM-DD_HHMM, en la hora local del ordenador
const RE_IMAGEN = /^([A-Za-z0-9_-]{1,64})\.(png|bin)$/;
const RE_ARCHIVO = /^imagenes\/([A-Za-z0-9_-]{1,64}\.(?:png|bin))$/; // como lo cita una instantánea
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const dos = n => String(n).padStart(2, '0');
/** AAAA-MM-DD de una fecha, en hora local */
const dia = d => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
/** la fecha (local) que dice el nombre, o null si no es una fecha de verdad (2026-13-45_2599) */
function fechaDeNombre(nombre) {
  const m = RE_NOMBRE.exec(String(nombre)); if (!m) return null;
  const [a, mes, d, h, mi] = m.slice(1).map(Number), f = new Date(a, mes - 1, d, h, mi);
  return f.getFullYear() === a && f.getMonth() === mes - 1 && f.getDate() === d && f.getHours() === h && f.getMinutes() === mi ? f : null;
}
const nombreValido = nombre => !!fechaDeNombre(nombre);

/** qué instantáneas se quedan y cuáles se borran. `nombres` sin extensión; `ahora` solo cuenta para los 30 días */
function planRetencion(nombres, ahora = new Date()) {
  const orden = [...nombres].filter(nombreValido).sort().reverse(); // la más reciente primero (el formato se ordena como el tiempo)
  const quedan = new Set(orden.slice(0, ULTIMAS));
  const limite = dia(new Date(ahora.getTime() - DIAS * 864e5)), vistos = new Set();
  for (const n of orden) { const d = n.slice(0, 10); if (d < limite || vistos.has(d)) continue; vistos.add(d); quedan.add(n); } // la más reciente de cada día
  return { quedan: orden.filter(n => quedan.has(n)), borrar: orden.filter(n => !quedan.has(n)) };
}

function gestor(appDir, { ahora = () => new Date() } = {}) {
  const dir = path.join(appDir, 'copias'), dirImg = path.join(dir, 'imagenes');
  /** @type {Map<string, { size: number, mtimeMs: number, info: any }>} */
  const cache = new Map(); // lo que dice cada instantánea, para no leerla entera cada vez que se pide la lista
  const unico = () => crypto.randomBytes(5).toString('hex');
  const rmf = f => { try { fs.rmSync(f, { force: true }); } catch (e) { /* ya no está o está en uso */ } };

  /** lo que se puede escribir: { tipo, file, max, ... } o null. `rel` es la ruta decodificada de la dirección, sin la «/» inicial */
  function destino(rel) {
    rel = String(rel);
    let m = /^copias\/([^/]+)\.json$/.exec(rel);
    if (m && nombreValido(m[1])) return { tipo: 'copia', nombre: m[1], file: path.join(dir, m[1] + '.json'), max: MAX };
    m = /^copias\/imagenes\/([^/]+)$/.exec(rel);
    const i = m && RE_IMAGEN.exec(m[1]);
    if (i) return { tipo: 'imagen', id: i[1], ext: i[2], file: path.join(dirImg, m[1]), max: MAX };
    return null;
  }
  /** ¿ya está esa imagen? (no cambian: la segunda vez no hace falta volver a subirla) */
  const existe = d => { try { return fs.statSync(d.file).isFile(); } catch (e) { return false; } };
  /** el archivo temporal donde llega el cuerpo (en la misma carpeta, para poder renombrar de golpe) */
  function temporal(d) { fs.mkdirSync(path.dirname(d.file), { recursive: true }); return `${d.file}.${unico()}.tmp`; }

  const nombres = () => { try { return fs.readdirSync(dir).filter(f => f.endsWith('.json') && nombreValido(f.slice(0, -5))).map(f => f.slice(0, -5)).sort().reverse(); } catch (e) { return []; } };
  function imagenesEnDisco() {
    /** @type {Map<string, number>} */ const r = new Map();
    try { for (const f of fs.readdirSync(dirImg)) if (RE_IMAGEN.test(f)) { try { r.set(f, fs.statSync(path.join(dirImg, f)).size); } catch (e) { /* desapareció */ } } } catch (e) { /* aún no hay */ }
    return r;
  }
  /** { fecha, proyectos, archivos: ['imagenes/…'] | null (no se pudo leer), bytes } de una instantánea */
  function info(nombre) {
    const file = path.join(dir, nombre + '.json'); let st;
    try { st = fs.statSync(file); } catch (e) { return null; }
    const c = cache.get(nombre); if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.info;
    const i = { fecha: fechaDeNombre(nombre).toISOString(), proyectos: 0, archivos: /** @type {string[] | null} */ (null), bytes: st.size };
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (j && Array.isArray(j.proyectos)) i.proyectos = j.proyectos.length;
      if (j && typeof j.fecha === 'string' && !isNaN(Date.parse(j.fecha))) i.fecha = new Date(j.fecha).toISOString();
      if (j && Array.isArray(j.imagenes)) i.archivos = j.imagenes.map(e => e && e.archivo).filter(a => typeof a === 'string' && RE_ARCHIVO.test(a));
    } catch (e) { /* dañada: aparece en la lista, sin datos, y no se borran imágenes mientras haya una así */ }
    cache.set(nombre, { size: st.size, mtimeMs: st.mtimeMs, info: i });
    return i;
  }
  /** GET copias/indice.json: la lista para «Restaurar copia…» y las imágenes que ya están en el disco */
  function indice() {
    const imgs = imagenesEnDisco();
    const copias = nombres().map(n => {
      const i = info(n); if (!i) return null;
      const pesoImg = (i.archivos || []).reduce((s, a) => s + (imgs.get(a.slice(9)) || 0), 0); // 'imagenes/'.length === 9
      return { nombre: n, fecha: i.fecha, proyectos: i.proyectos, bytes: i.bytes + pesoImg, ...(i.archivos ? {} : { dañada: true }) };
    }).filter(Boolean);
    return { app: 'beagu-studio', tipo: 'indice-copias', version: 1, copias, imagenes: [...imgs.keys()].sort() };
  }

  /** aplica la retención y borra las imágenes huérfanas. Devuelve lo borrado */
  function podar() {
    const plan = planRetencion(nombres(), ahora());
    for (const n of plan.borrar) { rmf(path.join(dir, n + '.json')); cache.delete(n); }
    const citadas = new Set(); let todas = true;
    for (const n of plan.quedan) { const i = info(n); if (!i || !i.archivos) todas = false; else for (const a of i.archivos) citadas.add(a.slice(9)); }
    const imagenes = [];
    if (todas) { // si alguna instantánea no se puede leer, no se sabe qué imágenes necesita: no se borra ninguna
      const t = Date.now();
      for (const f of imagenesEnDisco().keys()) {
        if (citadas.has(f)) continue;
        const p = path.join(dirImg, f);
        try { if (t - fs.statSync(p).mtimeMs < GRACIA_MS) continue; } catch (e) { continue; }
        rmf(p); imagenes.push(f);
      }
    }
    for (const d of [dir, dirImg]) { // restos de subidas a medias
      try { for (const f of fs.readdirSync(d)) if (f.endsWith('.tmp')) { const p = path.join(d, f); if (Date.now() - fs.statSync(p).mtimeMs > 3600e3) rmf(p); } } catch (e) { /* no existe */ }
    }
    return { copias: plan.borrar, imagenes };
  }

  /** `tmp` es el cuerpo ya escrito en el disco. Lo comprueba y lo deja en su sitio; { ok: true, ... } o { ok: false, error } */
  function confirmar(d, tmp) {
    if (d.tipo === 'copia') {
      let j; try { j = JSON.parse(fs.readFileSync(tmp, 'utf8')); } catch (e) { return { ok: false, error: 'JSON no válido.' }; }
      if (!j || j.app !== 'beagu-studio' || j.tipo !== 'copia' || !Array.isArray(j.proyectos) || !Array.isArray(j.imagenes)) return { ok: false, error: 'No es una copia de Beagu Studio.' };
      fs.renameSync(tmp, d.file); cache.delete(d.nombre);
      return { ok: true, podado: podar() };
    }
    if (d.ext === 'png') {
      let cab = Buffer.alloc(8); try { const fd = fs.openSync(tmp, 'r'); try { fs.readSync(fd, cab, 0, 8, 0); } finally { fs.closeSync(fd); } } catch (e) { cab = Buffer.alloc(0); }
      if (!cab.equals(PNG)) return { ok: false, error: 'Eso no es un PNG.' };
    }
    fs.renameSync(tmp, d.file);
    return { ok: true };
  }
  return { dir, destino, existe, temporal, confirmar, indice, podar };
}

module.exports = { MAX, ULTIMAS, DIAS, nombreValido, fechaDeNombre, planRetencion, gestor };

import { uid } from '../core/base.js';
import { friendlyError, toast } from '../ui/dom.js';
import { DB, SCHEMA_VERSION } from './db.js';
import { EXPORT_BUSY, LOCAL } from './export.js';

/* ---------- copia de seguridad automática en disco (Fase K.6) ----------
   Los proyectos y las fotos viven solo en IndexedDB (el almacén del navegador): borrar los datos del sitio o un perfil dañado se los lleva.
   El servidor de Node (servidor.mjs) guarda en app/copias/ instantáneas de todo:
     copias/AAAA-MM-DD_HHMM.json    todos los proyectos tal como están en IndexedDB + el catálogo de imágenes
     copias/imagenes/<id>.png       cada imagen, una sola vez (por id no cambian); .bin si es un audio o vídeo que está dentro del navegador
   Cuándo: unos 5 minutos después del primer cambio, y al ocultar o cerrar la pestaña (en el cierre, si da tiempo).
   Los vídeos y audios de medios/ no se copian: la instantánea solo lleva su ruta. La retención (10 últimas + una por día, 30 días) la aplica el servidor.
   Sin servidor (claude.ai, pruebas, servidor de respaldo) no pasa nada: un aviso, una sola vez, y la app sigue igual. */
const CADA = Math.max(300, Number(new URLSearchParams(location.search).get('copias')) || 5 * 60e3); // con cambios, como mucho una instantánea cada 5 minutos (?copias=ms solo para las pruebas)
const REINTENTO = 30e3; // con una exportación en marcha se espera (el JSON y las lecturas de IndexedDB le quitarían fluidez)
const MAX_IMAGEN = 60 * 1024 * 1024; // un poco menos que el límite del servidor; más pesado se queda sin copiar y la copia lo dice
const ID_IMAGEN = /^[A-Za-z0-9_-]{1,64}$/;
const NOMBRE = /^\d{4}-\d{2}-\d{2}_\d{4}$/;

/** @typedef {{ nombre: string, fecha: string, proyectos: number, bytes: number, dañada?: boolean }} CopiaInfo */
/** @typedef {{ app: string, tipo: string, copias: CopiaInfo[], imagenes: string[] }} Indice */

let activo = false, cambios = 0, enviados = 0, timer = 0, ocupada = false, avisado = false, fallos = 0, ultimaHuella = '', ultimoNombre = '';
/** @type {() => any[]} */ let todosEditores = () => [];
/** @type {() => any} */ let editorActivo = () => null;
/** @type {(ed: any) => void} */ let abrirRestaurar = () => {};

const dos = n => String(n).padStart(2, '0');
/** AAAA-MM-DD_HHMM en la hora local, como el nombre del archivo de la instantánea */
const nombreCopia = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}_${dos(d.getHours())}${dos(d.getMinutes())}`;
/** una huella corta del texto, para saber si ha cambiado algo desde la última instantánea */
function huella(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16) + ':' + s.length;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));

/** la lista de copias del servidor, o null si no hay servidor (o es uno sin copias: servidor.ps1, una versión vieja, Vite, claude.ai) */
async function listarCopias() {
  if (!LOCAL) return null;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch('copias/indice.json', { cache: 'no-store', signal: ctl.signal });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) return null;
    const j = await r.json();
    return j && j.tipo === 'indice-copias' && Array.isArray(j.copias) ? /** @type {Indice} */ (j) : null;
  } catch (e) { return null; } finally { clearTimeout(to); }
}
async function poner(ruta, cuerpo, corta = false) {
  const r = await fetch(ruta, { method: 'PUT', body: cuerpo, headers: { 'Content-Type': typeof cuerpo === 'string' ? 'application/json' : 'application/octet-stream' }, keepalive: corta && (typeof cuerpo === 'string' ? cuerpo.length : cuerpo.size) < 60000 });
  if (!r.ok) throw new Error(`El servidor ha dicho ${r.status} al guardar ${ruta.split('/').pop()}.`);
}

/** el catálogo de imágenes de la instantánea y lo que falta subir. `ya` = nombres de archivo que el servidor tiene */
function catalogar(registros, ya) {
  /** @type {any[]} */ const catalogo = [];
  /** @type {{ ruta: string, blob: Blob }[]} */ const subir = [];
  let omitidas = 0;
  for (const r of registros) {
    if (!r || !ID_IMAGEN.test(String(r.id))) continue;
    const tipo = r.audio ? 'audio' : r.video ? 'video' : 'imagen', e = /** @type {any} */ ({ id: r.id, tipo });
    if (r.orig) e.orig = r.orig;
    if (r.remote) e.remote = r.remote; // un archivo de medios/: solo se guarda la ruta
    else if (r.blob) {
      if (r.blob.size > MAX_IMAGEN) { e.omitida = 'pesa demasiado'; omitidas++; }
      else {
        const ext = tipo === 'imagen' && /png/.test(r.blob.type) ? 'png' : 'bin', archivo = `imagenes/${r.id}.${ext}`;
        e.archivo = archivo; if (ext === 'bin') e.mime = r.blob.type || '';
        if (!ya.has(`${r.id}.${ext}`)) subir.push({ ruta: 'copias/' + archivo, blob: r.blob });
      }
    } else continue;
    catalogo.push(e);
  }
  return { catalogo, subir, omitidas };
}

/** hace una instantánea ahora. Devuelve { ok, nombre?, proyectos?, imagenes?, omitida?, sinServidor?, error? }.
 *  forzar: aunque no haya cambiado nada · enSalida: se cierra la pestaña (sin esperas) · ahora: la hora que se pone en el nombre (las pruebas) */
async function hacerCopia({ forzar = false, enSalida = false, ahora = new Date() } = {}) {
  if (!LOCAL) return { ok: false, sinServidor: true };
  if (ocupada) return { ok: false, ocupada: true };
  ocupada = true;
  const marca = cambios;
  try {
    const idx = await listarCopias();
    if (!idx) { avisarSinServidor(); return { ok: false, sinServidor: true }; }
    const proyectos = await DB.all('projects');
    if (!proyectos.length) { enviados = marca; return { ok: true, omitida: 'vacía' }; } // una copia sin proyectos no sirve de nada
    const { catalogo, subir, omitidas } = catalogar(await DB.all('images'), new Set(idx.imagenes || []));
    const h = huella(JSON.stringify({ p: proyectos, i: catalogo }));
    if (!forzar && h === ultimaHuella && idx.copias.some(c => c.nombre === ultimoNombre)) { enviados = marca; return { ok: true, omitida: 'igual' }; }
    for (const s of subir) await poner(s.ruta, s.blob); // las imágenes primero: la instantánea que las cita llega después
    const nombre = nombreCopia(ahora);
    await poner(`copias/${nombre}.json`, JSON.stringify({ app: 'beagu-studio', tipo: 'copia', version: 1, schemaVersion: SCHEMA_VERSION, fecha: ahora.toISOString(), proyectos, imagenes: catalogo }), enSalida);
    ultimaHuella = h; ultimoNombre = nombre; enviados = marca; fallos = 0;
    return { ok: true, nombre, proyectos: proyectos.length, imagenes: subir.length, omitidas };
  } catch (e) {
    if (++fallos === 2) toast('No se ha podido guardar la copia de seguridad: ' + friendlyError(e) + ' Se reintentará.', 9000);
    return { ok: false, error: String(e && e.message || e) };
  } finally { ocupada = false; }
}
function avisarSinServidor() {
  if (avisado) return; avisado = true; // una sola vez por sesión
  toast('No hay copias de seguridad automáticas: ahora Beagu Studio no está abierto con su servidor de Node. Ábrelo con su icono para tenerlas.', 9000);
}

/* ---------- cuándo ---------- */
/** los proyectos han cambiado (lo avisa PROJECTS_CHANGED): la instantánea sale unos minutos después */
function anotarCambio() { if (!LOCAL) return; cambios++; if (activo) programar(CADA); }
function programar(ms) { if (timer) return; timer = setTimeout(() => { timer = 0; tictac(); }, ms); }
async function tictac() {
  if (cambios === enviados) return;
  if (EXPORT_BUSY) { programar(REINTENTO); return; }
  const r = await hacerCopia();
  if (!r.sinServidor && cambios !== enviados) programar(CADA); // hubo cambios mientras tanto, o falló o estaba ocupada: otra vez más tarde
}
function alOcultar() { if (cambios !== enviados) hacerCopia({ enSalida: true }); }

/** se llama una vez, al arrancar la app. todos: los editores · activo: el que se ve · abrir: el diálogo «Restaurar copia…» de ese editor */
function iniciarCopias({ todos = /** @type {() => any[]} */ (() => []), activo: ed = /** @type {() => any} */ (() => null), abrir = /** @type {(ed: any) => void} */ (() => {}) } = {}) {
  if (!LOCAL || activo) return;
  activo = true; todosEditores = todos; editorActivo = ed; abrirRestaurar = abrir;
  addEventListener('pagehide', alOcultar);
  document.addEventListener('visibilitychange', () => { if (document.hidden) alOcultar(); });
  if (cambios !== enviados) programar(CADA); // lo guardado al arrancar ya cuenta como cambio
  setTimeout(revisarAlArrancar, 2000);
}
/** al abrir: si la copia más reciente es anterior a lo último que hay aquí, se hace una pronto (cierre sin tiempo, fallo...);
 *  y si aquí hay casi nada pero la copia tiene mucho (datos del sitio borrados, perfil nuevo) se ofrece restaurar */
async function revisarAlArrancar() {
  const idx = await listarCopias(); if (!idx) return;
  const ultima = idx.copias[0], proyectos = await DB.all('projects').catch(() => []);
  if (ultima && proyectos.length <= 1 && ultima.proyectos >= 2) {
    const cuando = new Date(ultima.fecha).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
    toast(`Aquí casi no hay proyectos, pero hay una copia de seguridad con ${ultima.proyectos} (${cuando}).`, 20000, { label: 'Restaurar…', fn: () => { const ed = editorActivo(); if (ed) abrirRestaurar(ed); } });
    return;
  }
  if (proyectos.length && (!ultima || proyectos.some(p => p.updated > Date.parse(ultima.fecha)))) { cambios++; programar(15e3); }
}

/* ---------- restaurar ---------- */
async function leerCopia(nombre) {
  if (!NOMBRE.test(nombre)) throw new Error('Nombre de copia no válido.');
  const r = await fetch(`copias/${nombre}.json`, { cache: 'no-store' });
  if (!r.ok) throw new Error('No se ha podido leer esa copia.');
  let j; try { j = await r.json(); } catch (e) { throw new Error('Esa copia está dañada.'); }
  if (!j || j.tipo !== 'copia' || !Array.isArray(j.proyectos) || !Array.isArray(j.imagenes)) throw new Error('Esa copia no es de Beagu Studio.');
  return j;
}
const valido = p => p && typeof p.id === 'string' && p.id && (p.kind === 'thumb' || p.kind === 'motion') && p.doc && typeof p.doc === 'object';

/** vuelve a poner en IndexedDB las imágenes de la copia que no están. Devuelve cuántas y cuáles no se han podido traer */
async function restaurarImagenes(copia) {
  const tiene = new Set(await DB.tx('images', 'readonly', s => s.getAllKeys()));
  let puestas = 0; const faltan = [];
  for (const e of copia.imagenes) {
    if (!e || !ID_IMAGEN.test(String(e.id)) || tiene.has(e.id)) continue;
    const marca = e.tipo === 'audio' ? { audio: true } : e.tipo === 'video' ? { video: true } : {};
    if (e.remote) { await DB.put('images', { id: e.id, remote: e.remote, ...marca }); puestas++; continue; }
    if (!e.archivo || !/^imagenes\/[A-Za-z0-9_-]{1,64}\.(png|bin)$/.test(e.archivo)) { faltan.push(e.id); continue; }
    try {
      const r = await fetch('copias/' + e.archivo, { cache: 'no-store' }); if (!r.ok) throw new Error('falta');
      const blob = new Blob([await r.blob()], { type: e.archivo.endsWith('.png') ? 'image/png' : e.mime || '' });
      await DB.put('images', { id: e.id, blob, ...(e.orig ? { orig: e.orig } : {}), ...marca }); puestas++;
    } catch (err) { faltan.push(e.id); }
  }
  return { puestas, faltan };
}
/** vuelve a cargar los editores con lo que hay ahora en IndexedDB (cada uno su proyecto abierto, o el más reciente de su tipo) */
async function recargarEditores(eds) {
  for (const e of eds) {
    if (!e || !e.doc) continue;
    const mios = (await DB.all('projects')).filter(p => p.kind === e.kind).sort((a, b) => b.updated - a.updated);
    const rec = mios.find(p => p.id === e.pid) || mios[0];
    if (rec) await e.loadRecord(rec); else await e.newProject(e.freshDoc(), 'Sin nombre');
  }
}
/** restaura una copia. modo 'anadir': los proyectos que ya no están vuelven tal cual y los que sí están (distintos) entran como copias nuevas;
 *  no se toca ninguno que exista. modo 'reemplazar': todo lo que hay se sustituye por la copia (antes se guarda una copia de lo actual).
 *  Devuelve { nuevos, copias, iguales, invalidos, imagenes, faltan } */
async function restaurar(nombre, modo, { editores = todosEditores() } = {}) {
  if (modo !== 'anadir' && modo !== 'reemplazar') throw new Error('Modo no válido.');
  const copia = await leerCopia(nombre);
  for (const e of editores) if (e && e.doc && e.saveNow) await e.saveNow(); // lo último que haya tocado, ya en IndexedDB
  if (modo === 'reemplazar') { // una red por debajo: lo de ahora queda en una instantánea antes de pisarlo
    for (let i = 0; ocupada && i < 50; i++) await esperar(200);
    const antes = await hacerCopia({ forzar: true });
    if (!antes.ok && !antes.omitida) throw new Error('No he podido guardar antes una copia de lo que tienes ahora, así que no he cambiado nada.');
  }
  const imgs = await restaurarImagenes(copia);
  const r = { nuevos: 0, copias: 0, iguales: 0, invalidos: 0, imagenes: imgs.puestas, faltan: imgs.faltan };
  const buenos = copia.proyectos.filter(valido);
  r.invalidos = copia.proyectos.length - buenos.length;
  if (modo === 'reemplazar') {
    await DB.tx('projects', 'readwrite', s => s.clear());
    for (const p of buenos) { await DB.put('projects', p); r.nuevos++; }
    await recargarEditores(editores);
  } else {
    const hay = await DB.all('projects'), igual = (a, b) => a.name === b.name && JSON.stringify(a.doc) === JSON.stringify(b.doc);
    for (const p of buenos) {
      const mismo = hay.find(x => x.id === p.id);
      if (!mismo) { await DB.put('projects', p); hay.push(p); r.nuevos++; continue; }
      if (igual(mismo, p)) { r.iguales++; continue; }
      // existe y es distinto: la versión de la copia entra aparte (y si ya se restauró así otra vez, no se duplica)
      const nombre = `${p.name || 'Sin nombre'} (restaurado)`;
      if (hay.some(x => x.name === nombre && JSON.stringify(x.doc) === JSON.stringify(p.doc))) { r.iguales++; continue; }
      const copia = { ...p, id: uid(), name: nombre, updated: Date.now() }; delete copia.claude; // la copia es tuya: Claude no la sustituye ni la borra
      await DB.put('projects', copia); hay.push(copia); r.copias++;
    }
  }
  anotarCambio();
  return r;
}

const editoresDeCopias = () => todosEditores();

export { nombreCopia, listarCopias, hacerCopia, anotarCambio, iniciarCopias, leerCopia, restaurar, editoresDeCopias };

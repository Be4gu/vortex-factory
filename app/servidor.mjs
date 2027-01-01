// La pizarra: servidor local, solo para este ordenador. Abre su ventana y se apaga solo un rato después de cerrarla.
// Lo normal es que vaya dentro de Vortex Factory (vortex.mjs), que usa `atiende` y pone la dirección; con PIZARRA_PUERTO, como en las pruebas, arranca sola.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Fallo, boveda, enCarpeta, leer, guardar, crearReceta, recetaDeFabrica, renuevaRecetas, vigilar } from './servidor/notas.mjs';
import { ponAutor } from './servidor/autor.mjs';
import { bienvenida, eligeCarpeta, guardaAjustes, leeAjustes } from './servidor/ajustes.mjs';
import { ponClave } from './servidor/claude.mjs';
import { Programas } from './servidor/programas.mjs';
import { Pizarras } from './servidor/pizarras.mjs';
import { Charlas } from './servidor/charla.mjs';
import { Videos } from './servidor/videos.mjs';
import { Beagu } from './servidor/beagu.mjs';
import { Montados } from './servidor/montados.mjs';
import { Estudios } from './servidor/estudios.mjs';
import { malCiclo } from './comun/shorts.mjs';
import { GENERALES, RECETAS as DE_BEAGU } from './comun/beagu.mjs';

const APP = path.dirname(fileURLToPath(import.meta.url)), E = process.env;
const DATOS = path.resolve(E.PIZARRA_DATOS || path.join(APP, '..', 'datos')), DIST = path.resolve(APP, E.PIZARRA_DIST || 'dist');
const PUERTOS = E.PIZARRA_PUERTO !== undefined ? [Number(E.PIZARRA_PUERTO)] : Array.from({ length: 10 }, (_, i) => 47640 + i);
const ESPERA = Number(E.PIZARRA_ESPERA || 60000); // sin ninguna ventana abierta, se apaga

/** cambia cuando se mejora la pizarra: así una ventana vieja se pone al día */
export const VERSION = E.PIZARRA_VERSION || String(Math.max(...[path.join(DIST, 'index.html'), path.join(APP, 'servidor.mjs'), ...['comun', 'servidor'].flatMap(d => fs.readdirSync(path.join(APP, d)).map(f => path.join(APP, d, f)))].map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } })));

await fsp.mkdir(DATOS, { recursive: true });
const fCanales = path.join(DATOS, 'canales.json');
/** sin ninguno (la primera vez), la ventana pide los ajustes */
export const canales = fs.existsSync(fCanales) ? JSON.parse(await fsp.readFile(fCanales, 'utf8')) : [], pizarras = new Pizarras(DATOS);
const canalDe = id => { const c = canales.find(x => x.id === id); if (!c) throw new Fallo(404, 'No encuentro ese canal.'); return c; };

/* ---------- ventanas abiertas ---------- */
const ventanas = new Set(); let reloj, dentro = null; // `dentro`: { version, base, otros } si va en Vortex Factory
const avisa = (tipo, datos) => { for (const v of ventanas) v.write(`event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`); };
const cuentaAtras = () => { clearTimeout(reloj); if (!ventanas.size && ESPERA > 0) reloj = setTimeout(() => (trabajando() || dentro?.otros() ? cuentaAtras() : pizarras.turno.finally(() => process.exit(0))), ESPERA); }; // si Claude está trabajando, espera a que acabe
export const beagu = new Beagu({ datos: DATOS, avisa }), charlas = new Charlas({ datos: DATOS, pizarras, avisa, beagu }), videos = new Videos({ datos: DATOS, pizarras, avisa, beagu }), estudios = new Estudios({ datos: DATOS, pizarras, beagu, charlas }), montados = new Montados({ datos: DATOS, pizarras, avisa, beagu, charlas, estudios });
/** ffmpeg, Python, Whisper y lo demás que no va en el instalador */
const programas = new Programas({ avisa, app: () => beagu.app(canales[0]) }); programas.aplica();
const RECETAS = { ...GENERALES, ...DE_BEAGU }, vigilados = new Map();
/** deja un canal en marcha: limpia lo que quedó a medias, pone al día sus recetas y vigila sus notas */
async function enciende(c) {
  if (c === canales[0]) { ponAutor(c.autor); ponClave(c.clave); }
  if (!vigilados.has(c.id)) { estudios.limpia(c).catch(e => console.error('Al borrar vídeos a medias:', e.message)); montados.limpia(c).catch(e => console.error('Al limpiar vídeos viejos:', e.message)); }
  if (vigilados.get(c.id)?.notas === c.notas) return; vigilados.get(c.id)?.para();
  await renuevaRecetas(c.notas, DE_BEAGU, path.join(APP, 'recetas'), path.join(DATOS, c.id, 'copias', 'notas')).then(l => { if (l.length) console.log('Recetas puestas al día: ' + l.join(', ')); }, e => console.error('Al poner al día las recetas:', e.message));
  vigilados.set(c.id, { notas: c.notas, para: vigilar(c.notas, () => avisa('notas', { canal: c.id })) });
}
for (const c of canales) await enciende(c);
setInterval(() => { for (const v of ventanas) v.write(': sigo aquí\n\n'); }, 25000).unref();

/* ---------- peticiones ---------- */
let anfitriones = new Set();
/** Solo atiende a su propia ventana: ni a otra web abierta en el navegador ni a otro ordenador. */
export function permitido(req) {
  if (!anfitriones.has(String(req.headers.host || '').toLowerCase())) return false;
  const o = req.headers.origin, sf = req.headers['sec-fetch-site'];
  if (o !== undefined && !anfitriones.has(String(o).toLowerCase().replace(/^http:\/\//, ''))) return false;
  return sf === undefined || sf === 'same-origin' || sf === 'none' || o !== undefined; // con «origin» ya se sabe que es la suya: los avisos se piden por 127.0.0.1 desde localhost
}
async function cuerpo(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Fallo(415, 'Formato no válido.');
  const p = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > 8e6) throw new Fallo(413, 'Es demasiado grande.'); p.push(b); }
  try { return JSON.parse(Buffer.concat(p).toString('utf8')); } catch { throw new Fallo(400, 'Formato no válido.'); }
}
const CH = '^\\/api\\/charla\\/([\\w-]+)\\/([\\w-]+)', charla = (c, i) => charlas.abre(canalDe(c), i), ya = { ok: true };
const RUTAS = [
  ['GET', new RegExp(CH + '$'), async (_, c, i) => charlas.enseña(await charla(c, i))],
  ['POST', new RegExp(CH + '\\/(mira|adelante|deja|habla|para|colocado|modelo|vacia|estudia)$'), async (r, c, i, que) => { const o = await cuerpo(r.req), ch = await charla(c, i); await { mira: () => charlas.mira(ch, o.encargo), adelante: () => charlas.adelante(ch), habla: () => charlas.habla(ch, o.texto), deja: () => charlas.deja(ch), para: () => charlas.para(ch), colocado: () => charlas.colocado(ch, o.id), modelo: () => charlas.modelo(ch, o.modelo), vacia: () => charlas.vacia(ch), estudia: () => charlas.estudia(ch, o.encargo) }[que](); return ya; }],
  ['GET', /^\/api\/hola$/, () => ({ app: 'pizarra', version: VERSION, ventanas: ventanas.size })],
  ['POST', /^\/api\/relevo$/, () => { if (trabajando()) return { sale: false }; setTimeout(() => pizarras.turno.finally(() => process.exit(0)), 100); return { sale: true }; }], // deja paso a una versión más nueva
  ['GET', /^\/api\/canales$/, () => canales.map(c => ({ id: c.id, nombre: c.nombre, obsidian: boveda(c.notas) }))],
  ['GET', /^\/api\/ajustes$/, () => leeAjustes(canales[0], beagu.app(canales[0]))],
  ['POST', /^\/api\/ajustes$/, async r => { if (charlas.trabajo) throw new Fallo(409, 'Claude está trabajando. Cambia los ajustes cuando termine.'); const nuevo = !canales.length, c = await guardaAjustes(await cuerpo(r.req), { canales, archivo: fCanales, app: beagu.app(canales[0]) }); if (nuevo && !fs.existsSync(pizarras.archivo(c.id, 'ideas'))) await pizarras.guardar(c.id, 'ideas', await bienvenida(c, path.join(APP, 'recetas'))).catch(e => console.error('Al preparar la pizarra:', e)); await enciende(c); beagu.canales.delete(c.id); return ya; }],
  ['GET', /^\/api\/programas$/, () => programas.estado()],
  ['POST', /^\/api\/programas$/, async r => { await programas.empieza((await cuerpo(r.req)).lista); return ya; }],
  ['POST', /^\/api\/programas\/para$/, () => { programas.para(); return ya; }],
  ['POST', /^\/api\/ajustes\/elige$/, async r => eligeCarpeta((await cuerpo(r.req)).desde)],
  ['GET', /^\/api\/pizarra\/([\w-]+)\/([\w-]+)$/, (_, c, id) => pizarras.leer(canalDe(c), id, canalDe(c).notas)],
  ['PUT', /^\/api\/pizarra\/([\w-]+)\/([\w-]+)$/, async (r, c, id) => { const o = await cuerpo(r.req), { version } = await pizarras.guardar(canalDe(c).id, id, o); avisa('pizarra', { canal: c, pizarra: id, version, cliente: o.cliente }); return { version }; }],
  ['GET', /^\/api\/pizarras\/([\w-]+)$/, (_, c) => videos.lista(canalDe(c))],
  ['POST', /^\/api\/video\/([\w-]+)$/, async (r, c) => videos.crear(canalDe(c), await cuerpo(r.req))],
  ['POST', /^\/api\/video\/([\w-]+)\/(v-[\w-]+)\/(carpeta|publica)$/, async (r, c, i, que) => { const o = await cuerpo(r.req); return que === 'carpeta' ? videos.carpeta(canalDe(c), i) : (await videos.publica(canalDe(c), i, !!o.si), ya); }],
  ['POST', /^\/api\/ciclo\/([\w-]+)$/, async (r, c) => {
    const { ultimo, siguiente, deVideo } = await cuerpo(r.req), ciclo = { ultimo, siguiente, deVideo }, mal = malCiclo(ciclo); if (mal) throw new Fallo(400, mal);
    await pizarras.leer(canalDe(c), 'shorts', canalDe(c).notas); await pizarras.ficha(c, 'shorts', () => ciclo, 'ciclo'); avisa('ciclo', { canal: c, ciclo }); return ciclo;
  }],
  ['GET', /^\/api\/notas\/([\w-]+)$/, (_, c) => beagu.todas(canalDe(c))],
  ['GET', /^\/api\/beagu\/([\w-]+)\/grabado$/, (r, c) => beagu.abierto(canalDe(c), r.url.searchParams.get('nota'))],
  ['POST', /^\/api\/beagu\/([\w-]+)\/abre$/, async (r, c) => { const { donde } = await cuerpo(r.req); return beagu.abre(canalDe(c), alBeagu, donde === 'motion' ? 'motion' : 'brutos'); }],
  ['POST', /^\/api\/beagu\/([\w-]+)\/montaje$/, async (r, c) => { const o = await cuerpo(r.req); return beagu.entrega(canalDe(c), beagu.archivo(canalDe(c), o.id), o.sustituye === true); }],
  ['GET', /^\/api\/nota\/([\w-]+)$/, (r, c) => leer(canalDe(c).notas, r.url.searchParams.get('ruta'))],
  ['PUT', /^\/api\/nota\/([\w-]+)$/, async (r, c) => guardar(canalDe(c).notas, r.url.searchParams.get('ruta'), await cuerpo(r.req), path.join(DATOS, c, 'copias', 'notas'))],
  ['POST', /^\/api\/nota\/([\w-]+)\/carpeta$/, async (r, c) => enCarpeta(canalDe(c).notas, (await cuerpo(r.req)).ruta)],
  ['GET', /^\/api\/mios\/([\w-]+)$/, (_, c) => estudios.mios(canalDe(c))],
  ['GET', /^\/api\/montados\/([\w-]+)$/, (_, c) => montados.lista(canalDe(c))],
  ['GET', /^\/api\/arranques\/([\w-]+)\/([\w-]+)$/, (_, c, r) => montados.arranques(canalDe(c), r)],
  ['POST', /^\/api\/montado\/([\w-]+)\/([\w-]+)\/([\w-]+)\/(monta|cambia|arranca|favoritos|nota|retoca|exporta|davinci|ve)$/, async (r, c, i, id, que) => {
    const o = await cuerpo(r.req), canal = canalDe(c), ch = await charla(c, i);
    return (await { monta: () => montados.monta(ch, id, o), cambia: () => montados.cambia(ch, id, o.texto), arranca: () => montados.arranca(ch, id, o.arranque), favoritos: () => montados.favoritos(ch, id), nota: () => montados.nota(ch, id), retoca: () => montados.retoca(ch, id, alBeagu), exporta: () => montados.exporta(canal, id), davinci: () => montados.davinci(ch, id), ve: () => montados.ve(canal, id, o.n) }[que]()) || ya;
  }],
  ['POST', /^\/api\/receta\/([\w-]+)$/, async (r, c) => { const o = await cuerpo(r.req), { notas, nombre } = canalDe(c); return Object.hasOwn(RECETAS, o.plantilla || '') ? recetaDeFabrica(notas, RECETAS[o.plantilla], path.join(APP, 'recetas', `${o.plantilla}.md`)) : crearReceta(notas, o.nombre, nombre); }],
];
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

const alBeagu = url => { if (dentro) return avisa('abre', { donde: new URL(url).hash.slice(1) }); console.log('Beagu Studio en ' + url); ventana(url); }; // en la misma app, solo se cambia de pestaña
/** un vídeo montado, a trozos, para poder saltar dentro de él */
async function mandaVideo(req, res, f) {
  const { size } = await fsp.stat(f).catch(() => { throw new Fallo(404, 'Ese vídeo ya no está.'); }), m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let de = 0, a = size - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { de = +m[1]; if (m[2]) a = Math.min(a, +m[2]); } else de = Math.max(0, size - m[2]); if (de > a) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); } }
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'content-length': a - de + 1, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', ...(m ? { 'content-range': `bytes ${de}-${a}/${size}` } : {}) });
  const s = fs.createReadStream(f, { start: de, end: a }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
}
export async function atiende(req, res) {
  const responde = (codigo, o) => { res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(o)); };
  try {
    if (!permitido(req)) throw new Fallo(403, 'No permitido.');
    const url = new URL(req.url, 'http://pizarra');
    if (url.pathname === '/api/avisos') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...(req.headers.origin ? { 'access-control-allow-origin': req.headers.origin } : {}) }); res.write(`event: hola\ndata: ${JSON.stringify({ version: dentro?.version || VERSION })}\n\n`);
      ventanas.add(res); clearTimeout(reloj); res.on('close', () => { ventanas.delete(res); cuentaAtras(); }); return;
    }
    const foto = req.method === 'GET' && /^\/api\/beagu\/([\w-]+)\/foto$/.exec(url.pathname);
    if (foto) { const b = await beagu.imagen(canalDe(foto[1]), url.searchParams.get('f')); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }); return res.end(b); }
    const peli = req.method === 'GET' && /^\/api\/montado\/([\w-]+)\/([\w-]+)\/(v\d+\.mp4)$/.exec(url.pathname);
    if (peli) return await mandaVideo(req, res, montados.archivo(canalDe(peli[1]), peli[2], peli[3]));
    if (url.pathname.startsWith('/api/')) {
      for (const [m, re, hace] of RUTAS) { const k = re.exec(url.pathname); if (k && m === req.method) return responde(200, await hace({ req, url }, ...k.slice(1))); }
      throw new Fallo(404, 'No existe.');
    }
    const f = path.join(DIST, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (req.method !== 'GET' || !f.startsWith(DIST + path.sep)) throw new Fallo(404, 'No existe.');
    const b = await fsp.readFile(f).catch(() => { throw new Fallo(404, 'No existe.'); });
    res.writeHead(200, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'self'" }); res.end(b);
  } catch (e) {
    if (!(e instanceof Fallo)) console.error(new Date().toISOString(), req.method, req.url, e);
    if (!res.headersSent) responde(e.codigo >= 400 ? e.codigo : 500, { error: e instanceof Fallo ? e.message : 'Algo ha fallado al leer o guardar.' });
  }
}

/* ---------- arrancar ---------- */
function abre(url) { console.log('Pizarra en ' + url); ventana(url); }
export function ventana(url) {
  if (E.PIZARRA_SIN_VENTANA) return;
  const nav = [['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'], ['Google', 'Chrome', 'Application', 'chrome.exe'], ['Microsoft', 'Edge', 'Application', 'msedge.exe']]
    .flatMap(p => [E.ProgramFiles, E['ProgramFiles(x86)'], E.LOCALAPPDATA].filter(Boolean).map(b => path.join(b, ...p))).find(f => fs.existsSync(f));
  const [exe, args] = nav ? [nav, [`--app=${url}`, '--window-size=1600,960']] : ['cmd', ['/c', 'start', '', url]];
  spawn(exe, args, { detached: true, stdio: 'ignore' }).on('error', e => console.error('No se ha podido abrir la ventana:', e.message)).unref();
}
const servidor = http.createServer(atiende);
const escucha = p => new Promise((si, no) => { servidor.once('error', no); servidor.listen(p, '127.0.0.1', () => { servidor.off('error', no); si(servidor.address().port); }); });
const yaAbierta = p => fetch(`http://127.0.0.1:${p}/api/hola`, { signal: AbortSignal.timeout(1500) }).then(r => r.json()).then(r => r.app === 'pizarra' && r).catch(() => null);
async function relevo(p) {
  const r = await fetch(`http://127.0.0.1:${p}/api/relevo`, { method: 'POST', signal: AbortSignal.timeout(3000) }).then(r => r.json()).catch(() => null); if (!r?.sale) return false;
  for (let i = 0; i < 50 && await yaAbierta(p); i++) await new Promise(r => setTimeout(r, 100)); return true;
}
/* lo que usa Vortex Factory */
export function prepara(puerto, o) { dentro = o; beagu.base = o.base; anfitriones = new Set([`127.0.0.1:${puerto}`, `localhost:${puerto}`, `[::1]:${puerto}`]); cuentaAtras(); }
/** alguien va a abrir una ventana: la cuenta para apagarse vuelve a empezar */
export const despierta = () => cuentaAtras();
export const abiertas = () => ventanas.size, trabajando = () => !!charlas.trabajo || programas.trabajo, cierra = () => pizarras.turno.finally(() => process.exit(0));

/** la pizarra sola, en su propia dirección */
export async function sola() {
  let puerto = null, yaHay = false;
  for (const p of PUERTOS) {
    try { puerto = await escucha(p); break; }
    catch (e) { if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e; const otra = await yaAbierta(p); if (!otra) continue;
      if (otra.version !== VERSION && await relevo(p)) { puerto = await escucha(p); yaHay = otra.ventanas !== 0; break; }
      { abre(`http://127.0.0.1:${p}/`); setTimeout(() => process.exit(0), 500); puerto = 0; break; } }
  }
  if (puerto === null) { console.error('No hay ningún puerto libre para la pizarra.'); process.exit(1); }
  if (puerto) { anfitriones = new Set([`127.0.0.1:${puerto}`, `localhost:${puerto}`]); const url = `http://127.0.0.1:${puerto}/`; cuentaAtras();
    if (yaHay) { console.log('Pizarra en ' + url); for (let i = 0; i < 80 && !ventanas.size; i++) await new Promise(r => setTimeout(r, 100)); } // la ventana que ya estaba abierta vuelve sola
    if (!ventanas.size) abre(url);
  }
}
if (!E.VORTEX) { if (E.PIZARRA_PUERTO !== undefined) await sola(); else import('./vortex.mjs').catch(e => { console.error(e); process.exit(1); }); } // sin «await»: vortex.mjs necesita que este archivo haya terminado de cargarse

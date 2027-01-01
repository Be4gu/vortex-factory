'use strict';
/* Motion graphics para DaVinci en un solo archivo: ProRes 4444 con transparencia (.mov).
   La app (o scripts/exportar-rotulos) pinta cada fotograma y lo manda en crudo (RGBA sin premultiplicar); aquí entra por la
   entrada estándar de ffmpeg. Un fotograma igual que el anterior no se vuelve a mandar: se pide repetirlo.
   - Color: BT.709 de verdad (matriz y etiquetas). Sin eso ffmpeg usa BT.601 y DaVinci lo lee como BT.709: el cian del kit
     (#6FE7F2) salía #65DCF5.
   - Tamaño: qscale 9 pesa unas 4 veces menos que el valor por defecto y no se nota (el 01/12 un rótulo de 25 s ocupó 3,9 GB).
   Sin dependencias; lo usan servidor.mjs y scripts/exportar-rotulos. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const CANAL = require('./canal.cjs');

/** fps admitidos -> fracción exacta (29,97 es el de los vídeos del usuario: 30000/1001) */
const FPS = { 23.976: [24000, 1001], 24: [24, 1], 25: [25, 1], 29.97: [30000, 1001], 30: [30, 1], 50: [50, 1], 59.94: [60000, 1001], 60: [60, 1] };
const LADO_MAX = 4096;

/** argumentos de ffmpeg: RGBA en crudo por stdin -> ProRes 4444 con alfa de 16 bits */
function argumentos({ w, h, fps, salida }) {
  const f = FPS[fps];
  return ['-hide_banner', '-nostats', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', `${f[0]}/${f[1]}`, '-i', 'pipe:0',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709', '-c:v', 'prores_ks', '-profile:v', '4444', '-alpha_bits', '16', '-qscale:v', '9', '-vendor', 'apl0',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-movflags', '+write_colr', '-f', 'mov', salida];
}

/** Abre un .mov para ir añadiéndole fotogramas. Lanza si los datos no valen o no hay ffmpeg.
 *  @param {{ ffmpeg: string, w: number, h: number, fps: number, salida: string }} o */
function abrirMov({ ffmpeg, w, h, fps, salida }) {
  if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 16 && h >= 16 && w <= LADO_MAX && h <= LADO_MAX) || w % 2 || h % 2) throw new Error(`Tamaño no válido: ${w}×${h}.`);
  if (!FPS[fps]) throw new Error(`Esos fps no valen: ${fps} (${Object.keys(FPS).join(', ')}).`);
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  const tam = w * h * 4, p = spawn(ffmpeg, argumentos({ w, h, fps, salida }), { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '', roto = null, ultimo = null, n = 0, cerrado = false;
  p.stderr.on('data', d => { err = (err + d).slice(-4000); });
  p.stdin.on('error', e => { roto = roto || e; });
  const fin = new Promise(res => { p.on('error', e => { roto = e; cerrado = true; res(-1); }); p.on('close', c => { cerrado = true; res(c); }); });
  const fallo = () => new Error('ffmpeg no ha podido hacer el .mov: ' + (err.trim().split(/\r?\n/).slice(-3).join(' ') || (roto && roto.message) || 'se ha cerrado solo'));
  const escribir = b => new Promise((res, rej) => {
    if (cerrado || roto) return rej(fallo());
    if (p.stdin.write(b)) return res();
    const listo = () => { p.stdin.off('drain', listo); p.off('close', roto_); res(); }, roto_ = () => { p.stdin.off('drain', listo); rej(fallo()); };
    p.stdin.once('drain', listo); p.once('close', roto_);
  });
  return {
    w, h, fps, salida, tam,
    get fotogramas() { return n; },
    /** uno o varios fotogramas seguidos en crudo */
    async anadir(buf) {
      if (!buf.length || buf.length % tam) throw new Error('Ha llegado un fotograma a medias.');
      for (let i = 0; i < buf.length; i += tam) { ultimo = buf.subarray(i, i + tam); await escribir(ultimo); n++; }
    },
    /** el último fotograma, `veces` más */
    async repetir(veces) { if (!ultimo) throw new Error('No hay ningún fotograma que repetir.'); for (let i = 0; i < veces; i++) { await escribir(ultimo); n++; } },
    /** cierra el archivo; lanza (y lo borra) si algo ha fallado */
    async terminar() {
      if (!n) { await this.cancelar(); throw new Error('No ha llegado ningún fotograma.'); }
      p.stdin.end(); const c = await fin; ultimo = null;
      if (c !== 0 || roto) { fs.rmSync(salida, { force: true }); throw fallo(); }
      return { fotogramas: n, bytes: fs.statSync(salida).size };
    },
    async cancelar() { ultimo = null; if (!cerrado) p.kill(); await fin; fs.rmSync(salida, { force: true }); },
  };
}

/** Las órdenes HTTP (POST) que usa src/services/mov.js, para servidor.mjs y para scripts/exportar-rotulos:
 *    abrir { nombre, w, h, fps, destino, tipo } -> { id } · <id>/fotogramas?repetir=n (RGBA en crudo; antes repite n veces el último) -> { fotogramas }
 *    <id>/terminar?repetir=n -> { ruta, fotogramas, bytes } · <id>/cancelar
 *  Nunca pisa un archivo (nombre-2, -3…) y hasta el final se llama «….mov.haciendo». Si la página se cierra a medias, se borra solo.
 *  @param {{ ffmpeg: () => string, carpeta: (o: any) => string, log?: Function, espera?: number, max?: number, alTerminar?: Function }} o */
function servicio({ ffmpeg, carpeta, log = () => {}, espera = 120000, max = 2, alTerminar = () => {} }) {
  const ABIERTOS = new Map(), LOTE_MAX = 200e6;
  const json = (res, code, o) => { const b = Buffer.from(JSON.stringify(o)); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b); };
  const cuerpo = async (req, tope) => { const p = []; let n = 0; for await (const c of req) { n += c.length; if (n > tope) throw new Error('Ha llegado demasiado de una vez.'); p.push(c); } return Buffer.concat(p); };
  const vigilar = m => { clearTimeout(m.reloj); m.reloj = setTimeout(() => { ABIERTOS.delete(m.id); log('MOV abandonado:', m.nombre); m.mov.cancelar().catch(() => {}); }, espera); };
  async function abrir(req, res) {
    if (ABIERTOS.size >= max) { req.resume(); return json(res, 409, { error: 'Ya se están generando otros MOV: espera a que acaben.' }); }
    try {
      const b = JSON.parse((await cuerpo(req, 10000)).toString('utf8') || '{}'), nombre = CANAL.limpiarNombre(String(b.nombre || '').replace(/\.mov$/i, '')) || 'animacion', dir = carpeta(b);
      const m = { id: randomBytes(6).toString('hex'), nombre, dir, reloj: null, mov: abrirMov({ ffmpeg: ffmpeg(), w: b.w, h: b.h, fps: b.fps, salida: path.join(dir, `${nombre}-${randomBytes(3).toString('hex')}.mov.haciendo`) }) };
      ABIERTOS.set(m.id, m); vigilar(m); return json(res, 200, { id: m.id });
    } catch (e) { return json(res, e.code >= 400 ? e.code : 400, { error: e.message }); }
  }
  async function atender(req, res, ruta, q) {
    if (ruta === 'abrir') return abrir(req, res);
    const [, id, que] = /^([0-9a-f]{12})\/(fotogramas|terminar|cancelar)$/.exec(ruta) || [], m = ABIERTOS.get(id), repetir = Number(q.get('repetir') || 0);
    if (!m) { req.resume(); return json(res, 404, { error: 'Ese MOV ya no está en marcha.' }); }
    clearTimeout(m.reloj);
    try {
      if (que === 'cancelar') { req.resume(); ABIERTOS.delete(id); await m.mov.cancelar(); return json(res, 200, { ok: true }); }
      if (!Number.isInteger(repetir) || repetir < 0 || repetir > 1e6) throw new Error('Repeticiones no válidas.');
      if (que === 'fotogramas') {
        const b = await cuerpo(req, LOTE_MAX); if (repetir) await m.mov.repetir(repetir); await m.mov.anadir(b); vigilar(m);
        return json(res, 200, { fotogramas: m.mov.fotogramas });
      }
      req.resume(); if (repetir) await m.mov.repetir(repetir);
      const r = await m.mov.terminar(); ABIERTOS.delete(id);
      const final = CANAL.libre(m.dir, m.nombre, '.mov').file; fs.renameSync(m.mov.salida, final);
      log(`MOV: ${final} (${r.fotogramas} fotogramas, ${Math.round(r.bytes / 1e6)} MB)`); alTerminar({ nombre: m.nombre, ruta: final, ...r });
      return json(res, 200, { ruta: final, ...r });
    } catch (e) { req.resume(); ABIERTOS.delete(id); await m.mov.cancelar().catch(() => {}); return json(res, 500, { error: e.message }); }
  }
  /** para y borra los que estén a medias (al cancelar la exportación entera) */
  atender.cerrar = () => Promise.all([...ABIERTOS.values()].map(m => { clearTimeout(m.reloj); ABIERTOS.delete(m.id); return m.mov.cancelar().catch(() => {}); }));
  return atender;
}

module.exports = { FPS, argumentos, abrirMov, servicio };

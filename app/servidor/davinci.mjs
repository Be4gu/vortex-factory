// Lee los proyectos de DaVinci del usuario para aprender cómo edita: dónde corta, qué transición pone, cuándo acerca la imagen y qué suena (.scratch/estudios/spec.md).
// Cada proyecto es una base de datos (Project.db). Se copia y se lee la copia: DaVinci puede estar abierto y aquí no se escribe nada suyo.
// Va en un programa aparte (lo lanza estudios.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hoja } from './pelicula.mjs';
import { ritmo } from './estudia.mjs';
import { ajustesDe } from './beagu.mjs';

const E = process.env, mmss = t => { const n = Math.max(0, Math.floor(t)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }, s1 = t => String(Math.round(t * 10) / 10).replace('.', ','), x2 = v => String(Math.round(v * 100) / 100).replace('.', ',');
const mediana = l => { const o = l.slice().sort((a, b) => a - b), k = o.length >> 1; return !o.length ? 0 : o.length % 2 ? o[k] : (o[k - 1] + o[k]) / 2; };
/** dónde guarda DaVinci los proyectos de este ordenador */
const BIBLIOTECA = () => E.PIZARRA_DAVINCI || path.join(E.APPDATA || '', 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Resolve Project Library', 'Resolve Projects', 'Users');
/** Abre DaVinci. -> 'abierto' (ya lo estaba), 'abriendo' o null si no está en este ordenador */
export async function abreDavinci() {
  const exe = E.PIZARRA_RESOLVE ?? path.join(E.ProgramFiles || '', 'Blackmagic Design', 'DaVinci Resolve', 'Resolve.exe'); if (!exe || !fs.existsSync(exe)) return null; const nombre = path.basename(exe);
  const ya = await new Promise(si => { const p = spawn('tasklist', ['/FI', `IMAGENAME eq ${nombre}`, '/NH', '/FO', 'CSV'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let s = ''; p.stdout.on('data', d => { s += d; }); p.on('error', () => si(false)); p.on('close', () => si(s.toLowerCase().includes(nombre.toLowerCase()))); }); if (ya) return 'abierto';
  return new Promise(si => { const p = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }); p.on('error', e => { console.error('DaVinci no se abre:', e.message); si(null); }); p.on('spawn', () => { p.unref(); si('abriendo'); }); });
}
/** cómo se llama en la pizarra cada transición de DaVinci */
const TIPOS = { 'Cross Dissolve': 'fundido', 'Additive Dissolve': 'fundido', 'Non-Additive Dissolve': 'fundido', 'Smooth Cut': 'fundido', 'Blur Dissolve': 'fundido con desenfoque', 'Dip To Color Dissolve': 'fundido a un color (negro o blanco)', Push: 'empuje', Slide: 'barrido', 'Crash Zoom': 'zoom', 'Shape Transition': 'circulo', 'Triangle Right': 'barrido', Edgy: 'destello' };

/* ---------- la base de datos ---------- */
const abre = x => { if (!x) return null; const b = Buffer.from(x), i = b.indexOf(Buffer.from([0x28, 0xb5, 0x2f, 0xfd])); if (i >= 0) try { return zlib.zstdDecompressSync(b.subarray(i)); } catch { return null; } return b.subarray(b.length > 9 && b.readUInt32BE(0) === 2 ? 9 : 0); };
/** protobuf sin su esquema -> [[campo, valor]] */
function campos(b, prof = 0) {
  const out = []; let p = 0; const num = () => { let r = 0n, s = 0n; for (;;) { if (p >= b.length) throw new Error('corto'); const c = b[p++]; r |= BigInt(c & 127) << s; if (!(c & 128)) return Number(r); s += 7n; } };
  while (p < b.length) {
    const k = num(), f = k >> 3, t = k & 7; if (!f) throw new Error('no es');
    if (t === 0) out.push([f, num()]); else if (t === 1) { out.push([f, b.readDoubleLE(p)]); p += 8; } else if (t === 5) { out.push([f, b.readFloatLE(p)]); p += 4; }
    else if (t === 2) { const n = num(); if (p + n > b.length) throw new Error('corto'); const s = b.subarray(p, p + n); p += n; let v = s; if (n && prof < 8) try { v = campos(s, prof + 1); } catch { v = s; } out.push([f, v]); } else throw new Error('no es');
  } return out;
}
const da = (l, k) => (Array.isArray(l) ? l.find(x => x[0] === k)?.[1] : undefined);
/** el zoom de un clip: { zoom, claves: [[segundos desde el principio del clip, zoom]] }. En DaVinci, 42 es el zoom, y cada clave son 16 bytes: fotograma del bruto y valor, contado desde 1 */
function transforma(blob, de, fps) {
  const o = { zoom: 1, claves: null }, b = abre(blob); if (!b?.length) return o; let l; try { l = campos(b); } catch { return o; }
  for (const [k, e] of l) { if (k !== 1 || da(e, 1) !== 4) continue; for (const [c, v] of e) { if (c !== 9 || !Array.isArray(v) || da(v, 1) !== 42) continue; const fijo = da(da(da(v, 3), 1), 2); if (Number.isFinite(fijo)) o.zoom = fijo;
    const m = da(v, 10); if (Buffer.isBuffer(m)) { const q = []; for (let p = 4; p + 16 <= m.length; p += 16) q.push([(m.readUInt32LE(p) - de) / fps, 1 + m.readDoubleLE(p + 8)]); if (q.length > 1 && Math.max(...q.map(x => x[1])) - Math.min(...q.map(x => x[1])) > .015) o.claves = q; } } }
  return o;
}
/** a cuántos decibelios está un sonido: en DaVinci, el parámetro 95 del bloque 124 */
function volumen(blob) { const b = abre(blob); if (!b?.length) return 0; try { for (const [k, e] of campos(b)) if (k === 1 && da(e, 1) === 124) for (const [c, v] of e) if (c === 9 && Array.isArray(v) && da(v, 1) === 95) { const x = da(da(da(v, 3), 1), 2); return Number.isFinite(x) ? x : 0; } } catch { /* sin volumen propio */ } return 0; }
/** abre una copia -> hace(base) */
async function conCopia(f, hace) {
  const { DatabaseSync } = await import('node:sqlite'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-dv-')), c = path.join(tmp, 'p.db'); let d;
  try { for (const x of ['', '-wal', '-journal']) if (fs.existsSync(f + x)) fs.copyFileSync(f + x, c + x); d = new DatabaseSync(c); return hace(d); } finally { try { d?.close(); } catch { /* */ } fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
const entero = v => parseInt(v, 10) || 0; // algunos llevan detrás una fracción: «1683|9c09…»
/** las líneas de tiempo de un proyecto: [{ nombre, fps, dur, video: [pista], audio: [pista] }]; cada pista, sus trozos y sus transiciones en segundos */
export function lineas(d) {
  const L = []; for (const t of d.prepare('select Name,Sequence from Sm2Timeline').all()) {
    const s = d.prepare('select FrameRate from Sm2Sequence where Sm2Sequence_id=?').get(t.Sequence), c = d.prepare('select Sm2SequenceContainer_id id from Sm2SequenceContainer where Sm2Sequence_id=?').get(t.Sequence); if (!s?.FrameRate || !c) continue; const fps = Buffer.from(s.FrameRate).readDoubleLE(0); if (!(fps > 1)) continue;
    const pistas = d.prepare('select t.Sm2TiTrack_id id,r.DbPropertyName p,r.DbIndex i from Sm2TiTrack t join Sm2SequenceContainer_Sm2TiTrack r on r.DbAssociate=t.Sm2TiTrack_id where r.DbOwner=? order by r.DbIndex').all(c.id).map(p => ({ ...p, items: d.prepare('select DbType,Name,PrettyType,Start,Duration,"In",MediaFilePath,EffectFiltersBA from Sm2TiItem where Sm2TiTrack_id=? order by cast(Start as integer)').all(p.id) }));
    const todos = pistas.flatMap(p => p.items); if (!todos.length) continue; const ini = Math.min(...todos.map(x => entero(x.Start))), fin = Math.max(...todos.map(x => entero(x.Start) + entero(x.Duration)));
    const pasa = (p, v) => p.items.map(x => { const tipo = x.DbType.replace('Sm2Ti', ''), de = entero(x.In); return { tipo, nombre: x.Name || '', clase: x.PrettyType || '', t: (entero(x.Start) - ini) / fps, dur: entero(x.Duration) / fps, de: de / fps, archivo: path.win32.basename(x.MediaFilePath || ''), ...(tipo === 'Transition' ? {} : v ? transforma(x.EffectFiltersBA, de, fps) : { ruta: x.MediaFilePath || '', db: volumen(x.EffectFiltersBA) }) }; });
    L.push({ nombre: t.Name, fps, dur: (fin - ini) / fps, video: pistas.filter(p => p.p === 'VideoTrackVec').map(p => pasa(p, true)), audio: pistas.filter(p => p.p === 'AudioTrackVec').map(p => pasa(p, false)) });
  } return L;
}

/* ---------- lo que decidió el usuario ---------- */
const VIDEO = /\.(mp4|mov|m4v|mkv|webm|avi)$/i, limpio = n => n.replace(/\.\w{2,4}$/, '').replace(/^ES_/, '').replace(/ - Epidemic Sound.*$/, '').replace(/\s+/g, ' ').trim();
/** todo lo que se puede contar de una línea de tiempo, cruzado con lo que se dice. `palabras`: [{ texto, desde, hasta }] del vídeo final */
export function decisiones(L, palabras = []) {
  const base = L.video.map(p => p.filter(x => x.tipo !== 'Transition')).reduce((a, b) => (b.reduce((s, x) => s + x.dur, 0) > a.reduce((s, x) => s + x.dur, 0) * 1.05 ? b : a), []), k0 = L.video.findIndex(p => p.includes(base[0]));
  const antes = (t, n = 9) => palabras.filter(w => w.hasta <= t + .15 && w.hasta > t - 6).slice(-n).map(w => w.texto).join(' '), despues = (t, n = 9) => palabras.filter(w => w.desde >= t - .15 && w.desde < t + 6).slice(0, n).map(w => w.texto).join(' '), durante = (a, b) => palabras.filter(w => (w.desde + w.hasta) / 2 >= a && (w.desde + w.hasta) / 2 < b).slice(0, 16).map(w => w.texto).join(' ');
  const efectos = L.audio.flat().filter(x => x.tipo === 'AudioClip' && !VIDEO.test(x.nombre) && x.dur < 6).map(x => ({ t: x.t, nombre: limpio(x.nombre) })), musica = L.audio.flat().filter(x => x.tipo === 'AudioClip' && /\.(mp3|wav|m4a|aac|flac)$/i.test(x.nombre) && x.dur >= 6).map(x => ({ t: x.t, dur: x.dur, nombre: limpio(x.nombre) })).sort((a, b) => a.t - b.t), suena = (t, d = .7) => efectos.find(e => Math.abs(e.t - t) < d)?.nombre;
  const transiciones = L.video.flatMap((p, k) => p.filter(x => x.tipo === 'Transition').map(x => {
    const c = x.t + x.dur / 2, clips = p.filter(y => y.tipo !== 'Transition'), a = clips.findLast(y => y.t < c && y.t + y.dur <= c + x.dur), b = clips.find(y => y.t >= c - x.dur && y !== a && y.t + y.dur > c), entre = k !== k0 ? 'en un recurso puesto encima' : !a || !b ? (a ? 'al final' : 'al principio') : a.archivo === b.archivo ? `dentro del mismo bruto, saltando ${s1(Math.max(0, b.de - a.de - a.dur))} s` : 'cambia de bruto';
    return { t: c, dur: x.dur, tipo: TIPOS[x.nombre] || TIPOS[x.clase] || x.nombre || x.clase, original: x.nombre || x.clase, encima: k !== k0, entre, antes: antes(c), despues: despues(c), sonido: suena(c) };
  })).sort((a, b) => a.t - b.t);
  const normal = mediana(base.map(x => x.zoom)) || 1, zooms = []; base.forEach((x, i) => {
    const a = base[i - 1], z = x.zoom / normal, za = a ? a.zoom / normal : 1, pegado = a && Math.abs(a.t + a.dur - x.t) < .1; if (x.claves) { const q = x.claves; zooms.push({ t: x.t + Math.max(0, q[0][0]), dur: q.at(-1)[0] - q[0][0], animado: true, de: q[0][1] / normal, a: q.at(-1)[1] / normal, dice: durante(x.t, x.t + x.dur), sonido: suena(x.t + Math.max(0, q[0][0])) }); }
    else if (pegado && z > 1.03 && z > za * 1.03) { let fin = x.t + x.dur, trozos = 1; for (let j = i + 1; base[j] && Math.abs(base[j].t - fin) < .1 && Math.abs(base[j].zoom - x.zoom) < .02 && !base[j].claves; j++) { fin = base[j].t + base[j].dur; trozos++; } // hasta cuándo lo mantiene
      zooms.push({ t: x.t, dur: fin - x.t, trozos, animado: false, de: za, a: z, mismo: a.archivo === x.archivo, dice: durante(x.t, fin), sonido: suena(x.t) }); }
  });
  const encima = L.video.flatMap((p, k) => (k === k0 ? [] : p.filter(x => x.tipo !== 'Transition').map(x => ({ t: x.t, dur: x.dur, clase: /title/i.test(x.clase) || x.clase === 'Rich' ? 'título' : VIDEO.test(x.nombre) ? 'vídeo' : 'imagen o animación', nombre: limpio(x.nombre).slice(0, 50), dice: durante(x.t - .5, x.t + x.dur), sonido: suena(x.t) })))).sort((a, b) => a.t - b.t);
  const cortes = base.slice(1).map(x => x.t), mismo = base.filter((x, i) => i && base[i - 1].archivo === x.archivo).length; return { dur: L.dur, base, cortes, mismo, transiciones, zooms, encima, musica, efectos, ritmo: ritmo(cortes, L.dur) };
}
/* ---------- sus efectos de sonido ---------- */
const FAMILIAS = [['pitido', /beep|censor/i], ['pop', /\bpops?\b/i], ['whoosh', /whoosh|swoosh/i], ['camara', /camera/i], ['moneda', /\bcoin/i], ['tintineo', /\bding\b/i], ['subida', /\briser\b/i]], EFECTO = /- Epidemic Sound( - [\d-]+)?\.\w+$/i;
/** Los sonidos que usa el usuario, con el trocito exacto de cada archivo, su volumen respecto a la voz, cuánto entra antes de lo que acompaña y con qué va.
 *  `esEfecto`: si un archivo es un efecto y no una canción. `proyectos`: [{ cuando, lineas }]. Manda el proyecto más nuevo que lo use dos veces o más. -> [{ nombre, archivo, de, dur, db, antes, veces, con }] */
export function sonidosDe(proyectos, esEfecto = n => EFECTO.test(n)) {
  const m = new Map();
  for (const { cuando, lineas: LL } of proyectos) for (const L of LL) {
    const A = L.audio.flat().filter(x => x.tipo === 'AudioClip'), voz = mediana(A.filter(x => VIDEO.test(x.nombre) && x.db > -40).map(x => x.db)), D = decisiones(L), que = [...D.transiciones.map(t => [`la transición «${t.tipo}»`, t.t - t.dur / 2]), ...D.encima.map(e => [e.clase === 'vídeo' ? 'un vídeo encima' : e.clase === 'título' ? 'un texto' : 'una imagen encima', e.t]), ...D.zooms.map(z => ['un acercamiento', z.t])];
    for (const x of A) { if (!esEfecto(x.nombre)) continue; const f = FAMILIAS.find(([, re]) => re.test(x.nombre))?.[0]; if (!f) continue; const c = f === 'pitido' ? null : que.map(q => [q[0], x.t - q[1]]).filter(q => Math.abs(q[1]) < .4).sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0]; m.set(f, [...(m.get(f) || []), { cuando, nombre: x.nombre, ruta: x.ruta, de: x.de, dur: x.dur, db: x.db - voz, con: c?.[0], antes: c?.[1] }]); }
  }
  return [...m].map(([nombre, l]) => { const dias = [...new Set(l.map(x => x.cuando))].sort((a, b) => b - a), nuevo = l.filter(x => x.cuando === dias.find(d => l.filter(y => y.cuando === d).length > 1)), u = nuevo.length ? nuevo : l, arch = cuentas(u.map(x => x.nombre))[0][0], v = u.filter(x => x.nombre === arch), an = l.filter(x => x.antes !== undefined).map(x => x.antes);
    return { nombre, archivo: arch, rutas: [...new Set(l.filter(x => x.nombre === arch).map(x => x.ruta))], de: mediana(v.map(x => x.de)), dur: mediana(v.map(x => x.dur)), db: Math.round(mediana(v.map(x => x.db)) * 10) / 10, antes: Math.round(Math.min(.1, Math.max(-.3, an.length ? mediana(an) : 0)) * 100) / 100, veces: l.length, con: cuentas(l.map(x => x.con).filter(Boolean)).slice(0, 3).map(([k, n]) => `${k} (${n})`).join(', ') }; }).sort((a, b) => b.veces - a.veces);
}
const cuentas = l => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
const cuenta = l => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(', '); }, por = (n, d) => s1(n / (d / 60));
/** lo mismo, escrito para Claude */
export function escrito(nombre, D, palabras) {
  const { transiciones: T, zooms: Z, encima: N, ritmo: r } = D, golpes = Z.filter(z => !z.animado), lentos = Z.filter(z => z.animado), dice = x => `antes: «…${x.antes}» · después: «${x.despues}…»`, son = x => (x.sonido ? ` · suena «${x.sonido}»` : '');
  const seguido = []; let caja = null; for (const w of palabras) { if (!caja || w.desde - caja.t > 20) seguido.push(caja = { t: w.desde, l: [] }); caja.l.push(w.texto); }
  return [`Vídeo de {{autor}}: ${nombre}. Dura ${mmss(D.dur)}. Todo esto sale de su proyecto de DaVinci: son sus decisiones, no una suposición.`, '',
    `CORTES: ${D.cortes.length}, ${por(D.cortes.length, D.dur)} por minuto. ${D.mismo} son dentro del mismo bruto (quita pausas o tomas) y ${D.cortes.length - D.mismo} cambian de bruto. Con transición, ${T.filter(t => !t.encima).length}; el resto, corte seco.`, ...r.partes.map(p => `- ${mmss(p.de)}–${mmss(p.a)}: ${p.cortes} cortes, trozo típico de ${s1(p.plano)} s`), '',
    `TRANSICIONES: ${T.length}. ${cuenta(T.map(t => t.tipo))}. Duran ${s1(Math.min(...T.map(t => t.dur), 9))}–${s1(Math.max(...T.map(t => t.dur), 0))} s.`.replace(/ Duran 9–0 s\./, ''), ...T.map(t => `- ${mmss(t.t)} ${t.tipo} [${t.original}], ${s1(t.dur)} s, ${t.entre} · ${dice(t)}${son(t)}`), '',
    `ACERCAMIENTOS DE GOLPE EN UN CORTE: ${golpes.length}. ${golpes.length ? `Zoom típico ×${x2(mediana(golpes.map(z => z.a)))}. ${golpes.filter(z => z.mismo).length} tapan un corte del mismo bruto.` : ''}`, ...golpes.slice(0, 60).map(z => `- ${mmss(z.t)} de ×${x2(z.de)} a ×${x2(z.a)}, lo mantiene ${s1(z.dur)} s${z.trozos > 1 ? ` (${z.trozos} trozos)` : ''}${z.mismo ? '' : ', cambiando de bruto'}: «${z.dice}»${son(z)}`), '',
    `ZOOMS ANIMADOS: ${lentos.length}.`, ...lentos.slice(0, 40).map(z => `- ${mmss(z.t)} de ×${x2(z.de)} a ×${x2(z.a)} en ${s1(z.dur)} s: «${z.dice}»${son(z)}`), '',
    `RECURSOS ENCIMA: ${N.length}. ${cuenta(N.map(n => n.clase))}.`, ...N.slice(0, 70).map(n => `- ${mmss(n.t)} ${n.clase}, ${s1(n.dur)} s («${n.nombre}»): mientras dice «${n.dice}»${son(n)}`), '',
    `MÚSICA: ${D.musica.length ? D.musica.map(m => `${mmss(m.t)}–${mmss(m.t + m.dur)} «${m.nombre}»`).join(', ') : 'no hay'}.`, `EFECTOS DE SONIDO: ${D.efectos.length}. ${cuenta(D.efectos.map(e => e.nombre))}.`, '', palabras.length ? `LO QUE DICE:\n${seguido.map(c => `[${mmss(c.t)}] ${c.l.join(' ')}`).join('\n').slice(0, 30000)}` : 'No está transcrito, así que no se sabe qué dice.'].join('\n');
}
/** qué fotogramas enseñar: antes, en medio y después de cada transición; antes y después de cada zoom; y cada recurso */
export function momentos({ transiciones: T, zooms: Z, encima: N, dur }) {
  const reparte = (l, n) => (l.length <= n ? l : Array.from({ length: n }, (_, i) => l[Math.floor((i + .5) * l.length / n)])), t = v => Math.min(dur - .2, Math.max(0, v)), h = [];
  if (T.length) h.push(['Transiciones: antes, en medio y después de cada una', reparte(T, 14).flatMap(x => [t(x.t - x.dur / 2 - .25), t(x.t), t(x.t + x.dur / 2 + .25)])]);
  if (Z.length) h.push(['Zooms: antes y después de cada uno', reparte(Z, 18).flatMap(z => [t(z.t - .15), t(z.animado ? z.t + z.dur - .05 : z.t + .15)])]);
  if (N.length) h.push(['Recursos puestos encima', reparte(N, 30).map(n => t(n.t + n.dur / 2))]); return h;
}

/* ---------- buscar y medir ---------- */
const dura = (ffprobe, f) => new Promise(si => { const p = spawn(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let s = ''; p.stdout.on('data', d => { s += d; }); p.on('error', () => si(0)); p.on('close', () => si(+s || 0)); });
/** los pitidos seguidos que hay en un archivo, para usar uno tan largo como la palabra: [[de, dura]] */
const tonosDe = (ffmpeg, f) => new Promise(si => { const p = spawn(ffmpeg, ['-hide_banner', '-nostats', '-i', f, '-af', 'silencedetect=noise=-35dB:d=0.03', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let s = ''; p.stderr.on('data', d => { s += d; }); p.on('error', () => si([])); p.on('close', () => { const out = []; let ini = 0; for (const [, q, t] of s.matchAll(/silence_(start|end): ([\d.]+)/g)) if (q === 'end') ini = +t; else if (+t - ini > .1) out.push([+(ini + .01).toFixed(3), +(+t - ini - .02).toFixed(3)]); si(out.sort((a, b) => a[1] - b[1])); }); });
const beagu = app => { const r = createRequire(path.join(app, 'servidor', 'brutos.cjs')); return { C: r('./canal.cjs'), B: r('./brutos.cjs'), F: r('./ffmpeg.cjs') }; };
const bases = () => { const u = BIBLIOTECA(), out = []; for (const q of fs.existsSync(u) ? fs.readdirSync(u) : []) { const P = path.join(u, q, 'Projects'); if (fs.existsSync(P)) for (const n of fs.readdirSync(P)) { const f = path.join(P, n, 'Project.db'); if (fs.existsSync(f)) out.push({ proyecto: n, f }); } } return out; };
/** todos los proyectos, leídos de una copia: [{ proyecto, cuando, lineas }] */
export async function leeProyectos() { const P = []; for (const b of bases()) try { P.push({ proyecto: b.proyecto, cuando: fs.statSync(b.f).mtimeMs, lineas: await conCopia(b.f, lineas) }); } catch (e) { console.error(b.proyecto, e.message); } return P; }
const HACE = {
  /** los vídeos terminados del canal que tienen su línea de tiempo en DaVinci: se emparejan por lo que duran */
  async lista(app, raiz) {
    const { C, F } = beagu(app), { ffprobe } = F.findFfmpeg(), finales = []; for (const v of C.listarVideos(raiz)) { const d = path.join(v.ruta, C.SUBCARPETAS.final); let l = []; try { l = fs.readdirSync(d).filter(x => VIDEO.test(x)); } catch { /* sin finales */ } for (const x of l) finales.push({ video: v.nombre, archivo: path.join(d, x) }); }
    await Promise.all(finales.map(async x => { x.dur = await dura(ffprobe, x.archivo); })); const out = [];
    for (const b of bases()) try { await conCopia(b.f, d => { for (const L of lineas(d)) { if (L.dur < 60) continue; const x = finales.filter(y => Math.abs(y.dur - L.dur) < 1.2).sort((p, q) => Math.abs(p.dur - L.dur) - Math.abs(q.dur - L.dur))[0]; if (!x) continue; const D = decisiones(L); out.push({ video: x.video, archivo: x.archivo, proyecto: b.proyecto, linea: L.nombre, dur: L.dur, cortes: D.cortes.length, transiciones: D.transiciones.length, zooms: D.zooms.length, encima: D.encima.length, deBeagu: /montaje/i.test(L.nombre) }); } }); } catch (e) { console.error(b.proyecto, e.message); }
    return out.sort((a, b) => a.video.localeCompare(b.video)).reverse();
  },
  /** los efectos de sonido del usuario que están en este ordenador */
  async sonidos(app) {
    const { efectos: dir, juntos } = ajustesDe(app).sonidos(app); let suyos = []; if (!juntos) try { suyos = fs.readdirSync(dir); } catch { /* no tiene carpeta de efectos */ } const mios = new Set(suyos);
    const l = sonidosDe(await leeProyectos(), n => EFECTO.test(n) || mios.has(n)).map(({ rutas, archivo, ...s }) => ({ ...s, archivo: [path.join(dir, archivo), ...rutas].find(f => fs.existsSync(f)) })).filter(s => s.archivo && s.dur > .04), p = l.find(s => s.nombre === 'pitido');
    if (p) p.tonos = await tonosDe(beagu(app).F.findFfmpeg().ffmpeg, p.archivo); return l;
  },
  /** todo lo de un vídeo -> { ficha, texto, hojas } */
  async mide(app, raiz, plan) {
    const { video, archivo, proyecto, linea, dir } = JSON.parse(fs.readFileSync(plan, 'utf8')), { B, F } = beagu(app), ff = F.findFfmpeg(), avanza = t => process.stdout.write(JSON.stringify({ t }) + '\n'); avanza('Leyendo tu proyecto de DaVinci');
    const b = bases().find(x => x.proyecto === proyecto); if (!b) throw new Error('SIN_PROYECTO'); const L = await conCopia(b.f, d => lineas(d).find(x => x.nombre === linea)); if (!L) throw new Error('SIN_PROYECTO'); if (!fs.existsSync(archivo)) throw new Error('SIN_FINAL');
    let palabras = []; try { palabras = B.transcripcion(app, archivo)?.palabras || []; } catch { /* sin transcribir */ } const D = decisiones(L, palabras); avanza('Mirando tus transiciones y tus zooms'); const hojas = [];
    for (const [titulo, ts] of momentos(D)) { const salida = path.join(dir, `hoja-${hojas.length}.jpg`); await hoja(ff, { fotos: ts.map(x => ({ f: archivo, t: x, nombre: `${mmss(x)},${Math.floor(x * 10) % 10}` })), salida, cols: 6, w: 256, h: 144 }); hojas.push({ titulo, f: salida }); }
    return { ficha: { titulo: video, dur: L.dur, cortes: D.cortes.length, plano: mediana(D.ritmo.planos.map(p => p.dur)), transiciones: D.transiciones.map(t => ({ t: t.t, tipo: t.tipo })), golpes: D.zooms.filter(z => !z.animado).length, lentos: D.zooms.filter(z => z.animado).length, encima: D.encima.length, conVoz: !!palabras.length }, texto: escrito(video, D, palabras), hojas };
  },
};
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , que, app, raiz, plan] = process.argv;
  try { process.stdout.write(JSON.stringify({ fin: await HACE[que](app, raiz, plan) }) + '\n'); } catch (e) { console.error(e?.message || e); process.exitCode = 1; }
}

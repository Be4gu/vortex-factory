// Lleva un vídeo largo montado a DaVinci, con todo lo que lleva el borrador: cortes, planos encima, transiciones, rótulos de la marca, mapa, círculos, música y efectos.
// El montaje y el programa que lo lanza desde el menú de DaVinci son los de Beagu Studio (servidor/davinci.cjs allí: solo se lee). Aquí se añade lo que él no sabe: davinci-extra.lua.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mapaDe } from './ruta.mjs';
import { enTrozos, hablando, musicaEn } from './musica.mjs';
import { piezasEn, pinta } from './rotulos.mjs';

const AQUI = import.meta.dirname, ANCHO = 2560, ALTO = 1440, ESCALA = ANCHO / 1920; // como los rótulos que el usuario ya tiene en «07 Overlays»
const r3 = v => Math.round(v * 1000) / 1000, limpio = (t, n) => String(t).replace(/[*\\/:?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).replace(/[. ]+$/, '');
const nombreDe = p => { const c = p.campos || {}; return p.tipo === 'mapa' ? `Mapa ${p.lugar}` : p.tipo === 'senal' ? `Círculo ${p.que}` : `Rótulo ${c.titular || c.titulo || c.nombre || c.dato || ''}`; };

/* ---------- lógica pura ---------- */
/** De segundos del borrador a fotogramas del montaje de DaVinci. Allí cada corte se redondea al fotograma, y sin esto lo de encima se iría separando de la imagen */
export function reloj(trozos, v1, fps) {
  if (trozos.length !== v1.length) throw new Error(`El borrador tiene ${trozos.length} trozos y el montaje ${v1.length}.`); const ini = [], C = v1.map(c => [c.en, c.dur]); let s = 0; for (const t of trozos) { ini.push(s); s += t.dur; } const fin = C.at(-1)[0] + C.at(-1)[1]; // se apuntan ya: luego los tacos parten clips y las cuentas se correrían
  return t => { let i = ini.length - 1; while (i > 0 && ini[i] > t + 1e-6) i--; return Math.max(0, Math.min(fin, C[i][0] + Math.min(C[i][1], Math.round((t - ini[i]) * fps)))); };
}
/** los acercamientos, donde los lleva el borrador, y con lo que se acercan allí */
export function comoElBorrador(v1, trozos, caras = new Map()) {
  v1.forEach((c, i) => { const t = trozos[i]; if (!t.efecto) delete c.zoom; else if (t.efecto === 'golpe') { const p = caras.get(`${t.clip}@${t.de}`) || [.5, .42], z = t.zoom || 1.14; c.zoom = { fijo: z, x: r3((.5 - p[0]) * (z - 1)), y: r3((p[1] - .5) * (z - 1)) }; } }); return v1;
}
const corta = (c, k) => { const z = c.zoom, q = z && !z.fijo ? z.de + (z.a - z.de) * k / c.dur : 0; return [{ ...c, dur: k, ...(q ? { zoom: { ...z, a: q } } : {}) }, { ...c, src: c.src + k, en: c.en + k, dur: c.dur - k, ...(q ? { zoom: { ...z, de: q } } : {}) }]; };
/** Deja sin sonido unos ratos ([[de, a]] en fotogramas): los tacos, que se tapan con el pitido. Parte el clip y corre las transiciones que van detrás */
export function calla(p, ratos) {
  for (const [a, b] of ratos) for (let i = 0; i < p.v1.length; i++) {
    const c = p.v1[i], x = Math.max(a, c.en), y = Math.min(b, c.en + c.dur); if (y - x < 1) continue; const l = []; let q = c; if (x > c.en) { const [u, v] = corta(q, x - q.en); l.push(u); q = v; } let cola = null; if (y < q.en + q.dur) [q, cola] = corta(q, y - q.en); l.push({ ...q, info: { ...q.info, audio: null } }); if (cola) l.push(cola);
    p.v1.splice(i, 1, ...l); for (const t of p.trans) if (t.pista === 1 && (t.n > i || (t.n === i && t.lado === 'end'))) t.n += l.length - 1; i += l.length - 1;
  } return p;
}
/** reparte lo que se pisa en varias filas: [[…], […]] */
export function filas(l) { const F = []; for (const x of [...l].sort((a, b) => a.en - b.en)) { const f = F.find(q => q.at(-1).en + q.at(-1).largo <= x.en); if (f) f.push(x); else F.push([x]); } return F; }
/** Las pistas de sonido: { archivos, pistas }. La música, partida en trozos altos y bajos como la deja el usuario, y dos canciones seguidas en pistas distintas para que se crucen */
export function suena({ trozos, canciones = [], niveles, efectos = [], cuando, fps, k0 = 0 }) {
  const archivos = [], de = f => { let i = archivos.indexOf(f); if (i < 0) i = archivos.push(f) - 1; return k0 + i + 1; }, F = s => Math.round(s * fps), pistas = [], M = canciones.length ? musicaEn(trozos, canciones) : [], CRUCE = 1.6;
  if (M.length) {
    const P = enTrozos(M, hablando(trozos), niveles, { pasos: false }), dos = [[], []]; let k = -1;
    P.forEach((p, i) => {
      const nueva = p.de < .01, ultima = !P[i + 1] || P[i + 1].de < .01, sigue = ultima && P[i + 1] && Math.abs(p.t + p.dur - P[i + 1].t) < .05; if (nueva) k++; const en = cuando(p.t), cola = sigue ? Math.max(0, Math.min(CRUCE, p.cancion.dur - .1 - p.de - p.dur)) : 0, dur = cuando(p.t + p.dur) - en + F(cola); if (dur < 2) return;
      const antes = dos[k % 2].at(-1), junto = !nueva && antes && antes.en + antes.dur === en; dos[k % 2].push({ f: de(p.cancion.archivo), nombre: p.cancion.nombre, en, de: F(p.de), dur, db: Math.round(p.db * 10) / 10, ...(nueva ? { entra: F(i ? .8 : .4) } : {}), ...(ultima ? { sale: Math.min(dur - 1, F(sigue ? Math.max(.4, cola) : Math.min(3, p.dur / 3))) } : {}), ...(junto ? { une: Math.max(2, Math.min(F(.5), dur - 1, antes.dur - 1)) } : {}) });
    });
    dos.filter(l => l.length).forEach((l, i, o) => pistas.push({ tipo: 'audio', nombre: o.length > 1 ? `Música ${i + 1}` : 'Música', clips: l }));
  }
  const E = efectos.map(({ s, t, dur }) => ({ f: s.archivo, nombre: s.nombre, en: cuando(t), de: F(s.de || 0), dur: Math.max(2, F(Math.min(dur, s.dur))), db: Math.round((s.db || 0) * 10) / 10 })).map(x => ({ ...x, largo: x.dur }));
  filas(E).forEach((l, i, o) => pistas.push({ tipo: 'audio', nombre: o.length > 1 ? `Efectos ${i + 1}` : 'Efectos', clips: l.map(({ largo: _, f, ...x }) => ({ f: de(f), ...x })) }));
  return { archivos, pistas, canciones: M.length };
}
/** el programa del menú de DaVinci, con lo de la pizarra dentro */
export function conExtra(script, lua, P) {
  const antes = '\nlocal function montar()\n', sitio = '  tl:SetCurrentTimecode(tl:GetStartTimecode())\n'; for (const x of [antes, sitio]) if (script.split(x).length !== 2) throw new Error('El programa de Beagu Studio para DaVinci ha cambiado: mira servidor/davinci.lua.');
  return script.replace(antes, () => `\n-- lo que añade la pizarra\nlocal P = ${lua(P)}\n${fs.readFileSync(path.join(AQUI, 'davinci-extra.lua'), 'utf8').replace(/\r/g, '')}${antes}`).replace(sitio, () => `  pizarra(tl, mp, bin, inicio)\n${sitio}`).replace(`#D.rotulos .. ' rótulos.'`, () => `(#D.rotulos + (P.rotulos or 0)) .. ' rótulos.'`);
}

/* ---------- hacerlo ---------- */
/** `plan`: { carpeta, titulo, tramos, trozos, paleta, canciones, niveles, destino, otio }. Los vídeos con transparencia se quedan en `destino`: DaVinci los usa desde ahí.
 *  -> { menu, nuevo, tramos, recursos, transiciones, rotulos, mapas, circulos, canciones, efectos, carpeta, avisos } */
export async function aDavinci({ ffmpeg }, plan, app, { corre, avanza, sonidosEn }) {
  const pide = createRequire(path.join(app, 'servidor', 'davinci.cjs')), D = pide('./davinci.cjs'), PRE = pide('./premontaje.cjs'), B = pide('./brutos.cjs'), T = plan.trozos, menu = D.carpetaScripts(), avisos = [];
  const Q = piezasEn(T).map(p => { const id = crypto.createHash('sha1').update(JSON.stringify([p.pieza, ANCHO, 1])).digest('hex').slice(0, 6), n = nombreDe(p.pieza); return { ...p, nombre: n, f: path.join(plan.destino, `${limpio(n, 60)} ${id}.mov`) }; }), faltan = Q.filter((p, i) => !fs.existsSync(p.f) && Q.findIndex(q => q.f === p.f) === i), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-davinci-'));
  try {
    if (faltan.length) {
      fs.mkdirSync(plan.destino, { recursive: true }); const N = 2 * faltan.length; let hechos = 0; const paso = () => avanza(++hechos / N, `Preparando los rótulos y el mapa: ${Math.round(100 * hechos / N)} %`); avanza(0, 'Preparando los rótulos y el mapa');
      const P = await pinta(app, ffmpeg, faltan.map(p => (p.pieza.tipo === 'mapa' ? { ...p, pieza: { ...p.pieza, ...mapaDe(p.pieza.punto) } } : p)), tmp, paso, { escala: ESCALA }).catch(e => { console.error('Sin rótulos:', e.message); return faltan.map(() => null); }), cola = faltan.map((p, i) => [p, P[i]]);
      // ProRes 4444 con transparencia, con los mismos colores que hace Beagu Studio para DaVinci (servidor/mov.cjs allí)
      await Promise.all(Array.from({ length: 3 }, async () => { for (let x; (x = cola.shift());) { const [p, h] = x; if (h) { const parte = p.f + '.haciendo'; try { await corre(ffmpeg, ['-v', 'error', '-y', '-i', h.f, '-vf', `format=rgba,pad=${ANCHO}:${ALTO}:${Math.round(h.x * ESCALA)}:${Math.round(h.y * ESCALA)}:color=black@0,scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`, '-c:v', 'prores_ks', '-profile:v', '4444', '-alpha_bits', '16', '-qscale:v', '9', '-vendor', 'apl0', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-movflags', '+write_colr', '-f', 'mov', parte]); fs.renameSync(parte, p.f); } finally { fs.rmSync(parte, { force: true }); } } paso(); } }));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  avanza(1, 'Preparando el montaje de DaVinci'); const listas = Q.filter(p => fs.existsSync(p.f)), conPieza = new Set(listas.filter(p => !['mapa', 'senal'].includes(p.pieza.tipo)).map(p => p.i)); if (listas.length < Q.length) avisos.push('Algún rótulo no ha salido con tu marca: prepáralo otra vez o ponlo tú.');
  // los que no han salido con la marca van como texto normal, que lo pone el programa de Beagu Studio. `i` es el trozo: se busca de qué tramo es
  let k = 0; const tramos = plan.tramos.map(t => { const x = { ...t }; if (conPieza.has(k)) delete x.rotulo; k += t.trozos.length; return x; });
  const ficha = B.leer(app, B.fichaDe(plan.carpeta).id), infos = new Map(); await Promise.all([...new Set(tramos.flatMap(t => [t.clip, ...(t.encima || []).map(e => e.clip)]))].map(async n => infos.set(n, await PRE.sondear(path.join(plan.carpeta, n)))));
  const caras = await D.carasDe(app, ficha, tramos), p = D.planear(tramos, infos, { titulo: plan.titulo, caras }), cuando = reloj(T, p.v1, p.fps), ini = []; T.reduce((s, t) => (ini.push(s), s + t.dur), 0); comoElBorrador(p.v1, T, caras);
  const tapas = T.flatMap((t, i) => (t.tapa || []).map(([a, b]) => [cuando(ini[i] + a), cuando(ini[i] + b)])); calla(p, tapas);
  const efectos = sonidosEn(T, plan.paleta).filter(x => fs.existsSync(x.s.archivo)), S = suena({ trozos: T, canciones: plan.canciones, niveles: plan.niveles, efectos, cuando, fps: p.fps }), archivos = [...S.archivos], F = f => { let i = archivos.indexOf(f); if (i < 0) i = archivos.push(f) - 1; return i + 1; };
  const video = (l, nombre) => filas(l.map(x => ({ x, en: cuando(x.t), largo: Math.round(x.dur * p.fps) }))).map((q, i, o) => ({ tipo: 'video', nombre: o.length > 1 ? `${nombre} ${i + 1}` : nombre, clips: q.map(({ x, en }) => ({ f: F(x.f), nombre: x.nombre, en })) })), es = t => x => (x.pieza.tipo === 'senal') === t;
  const pistas = [...video(listas.filter(es(true)), 'Círculos'), ...video(listas.filter(es(false)), 'Rótulos y mapa'), ...S.pistas]; if (tapas.length && !efectos.some(x => x.s.nombre === 'pitido')) avisos.push(`Hay ${tapas.length === 1 ? 'una palabra' : `${tapas.length} palabras`} sin sonido: falta el pitido.`);
  fs.mkdirSync(path.dirname(plan.otio), { recursive: true }); fs.writeFileSync(plan.otio, D.otio(p), 'utf8'); const texto = conExtra(D.script(p, plan.otio), D.lua, { archivos: archivos.map(f => path.resolve(f)), pistas, rotulos: conPieza.size }); let nuevo = false; if (menu) { const f = path.join(menu, D.SCRIPT); nuevo = !fs.existsSync(f); fs.writeFileSync(f, texto, 'utf8'); }
  return { menu: menu ? D.SCRIPT.replace(/\.lua$/, '') : null, nuevo, tramos: p.v1.length, recursos: p.v2.length, transiciones: p.trans.length, rotulos: conPieza.size + p.rotulos.length, mapas: listas.filter(x => x.pieza.tipo === 'mapa').length, circulos: listas.filter(es(true)).length, canciones: S.canciones, efectos: efectos.length, carpeta: plan.destino, avisos: [...avisos, ...p.avisos] };
}

'use strict';
/* Pre-montaje para DaVinci Resolve (Fase O.10 · F-23).
   Con las palabras de cada bruto transcrito, quita lo que sobra (tomas falsas y muletillas de P.3, lo dudoso de Whisper de P.2 y los silencios largos) y
   escribe un .fcpxml 1.9 con los clips en orden, solo con los tramos que se quedan, y marcadores en los cambios de tema. El formato es el de los .fcpxml de
   unos shorts ya hechos: un <asset> por archivo con su timecode de origen (start) y un <asset-clip> por tramo, todo en
   fracciones exactas de fotograma. Los vídeos NO se copian: el .fcpxml apunta a ellos por su ruta.
   Lógica pura salvo `sondear` (ffprobe). */
const fs = require('node:fs');
const path = require('node:path');
const TOM = require('./tomas.cjs');

const r3 = v => Math.round(v * 1000) / 1000;
const STD = [[24000 / 1001, 24000, 1001], [24, 24, 1], [25, 25, 1], [30000 / 1001, 30000, 1001], [30, 30, 1], [50, 50, 1], [60000 / 1001, 60000, 1001], [60, 60, 1]];

/* ---------- datos de cada archivo (ffprobe) ---------- */
const fraccion = s => { const [n, d] = String(s || '').split('/').map(Number); return n && d ? n / d : 0; };
/** la cadencia del vídeo -> { fps, num, den } con frameDuration = den/num s (p. ej. 30000/1001 -> 1001/30000) */
function cadencia(raw) {
  const std = STD.filter(([f]) => Math.abs(f - raw) < .08).sort((a, b) => Math.abs(a[0] - raw) - Math.abs(b[0] - raw))[0]; // la más cercana: 30 no es 29,97 (en 12 minutos se va casi un segundo)
  return std ? { fps: std[0], num: std[1], den: std[2] } : { fps: raw || 30, num: Math.round((raw || 30) * 1000), den: 1000 };
}
/** "01:00:03:18" (o con ; en 29,97) -> segundos de timecode a la cadencia dada; null si no es un timecode */
function tcASegundos(tc, fps) {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(String(tc || '').trim());
  return m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) + (+m[4]) / Math.round(fps) : null;
}
/** el fotograma en el que empieza a contar el archivo. «01:00:00:00» a 29,97 son 108000 fotogramas (30 por segundo de reloj), no 3600 s por 29,97; con «;» (drop frame) se saltan 2 números por minuto, menos en los múltiplos de 10 */
function tcFrames({ tc, tcTexto, fps }) {
  const r = Math.round(fps), min = Math.floor((tc || 0) / 60);
  return Math.round((tc || 0) * r) - (/;\d\d$/.test(tcTexto || '') && r % 30 === 0 ? r / 15 * (min - Math.floor(min / 10)) : 0);
}
/** los datos de un vídeo para el .fcpxml: { file, nombre, dur, fps, num, den, w, h, audio, tc (segundos del timecode de origen), frames } */
async function sondear(file) {
  const ff = require('./ffmpeg.cjs');
  const r = await ff.run(ff.findFfmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeout: 60000 });
  if (r.code !== 0) throw new Error(`ffprobe no puede leer «${file}».\n${r.stderr.trim().slice(-300)}`);
  const j = JSON.parse(r.stdout.toString('utf8')), ss = j.streams || [];
  const v = ss.find(s => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic)), a = ss.find(s => s.codec_type === 'audio');
  if (!v) throw new Error(`«${path.basename(file)}» no tiene imagen de vídeo.`);
  const raw = fraccion(v.r_frame_rate) > 0 && fraccion(v.r_frame_rate) <= 61 ? fraccion(v.r_frame_rate) : fraccion(v.avg_frame_rate) || 30, cad = cadencia(raw);
  const rot = Math.abs(+((v.side_data_list || []).find(d => d.rotation !== undefined) || {}).rotation || +(v.tags && v.tags.rotate) || 0) % 180 === 90;
  const dur = +(j.format && j.format.duration) || +v.duration || 0;
  const tcTag = (j.format && j.format.tags && j.format.tags.timecode) || (v.tags && v.tags.timecode) || (ss.find(s => s.codec_type === 'data' && s.tags && s.tags.timecode) || { tags: {} }).tags.timecode;
  const tc = tcASegundos(tcTag, cad.fps);
  return { file, nombre: path.basename(file), dur, ...cad, w: rot ? v.height : v.width, h: rot ? v.width : v.height, tc: tc || 0, ...(tcTag ? { tcTexto: tcTag } : {}),
    audio: a ? { canales: a.channels || 2, rate: +a.sample_rate || 48000 } : null, frames: Math.max(1, Math.round(dur * cad.fps)) };
}

/* ---------- qué se queda ---------- */
/** Los trozos [desde, hasta] del archivo que se quedan.
 *  palabras: las buenas (sin dudosas); opciones: { tomas (true), silencios (true), pausa (0,6: un hueco así o mayor se salta), margen (0,15 s a cada lado), duracion }.
 *  -> { trozos: [[a, b]], tomas: { n, segundos }, silencio: segundos, queda: segundos } */
function trozosDeClip(palabras, { tomas = true, silencios = true, pausa = .6, margen = .15, duracion = 0 } = {}) {
  const dur = duracion || (palabras.length ? palabras[palabras.length - 1].hasta + 1 : 0);
  const res = tomas && palabras.length ? TOM.detectarTomas(palabras, { duracion: dur }) : null;
  const quitar = res ? res.tramos.filter(t => t.accion === 'quitar') : [];
  const kept = palabras.filter(w => { const m = (w.desde + w.hasta) / 2; return !quitar.some(t => m >= t.desde && m <= t.hasta); });
  let trozos;
  if (!silencios) trozos = TOM.trozosQueSeQuedan(res ? res.tramos : [], 0, dur, .25);
  else {
    const g = [];
    for (const w of kept) { const u = g[g.length - 1]; if (u && w.desde - u[1] < pausa) u[1] = Math.max(u[1], w.hasta); else g.push([w.desde, w.hasta]); }
    trozos = g.map(([a, b]) => [Math.max(0, a - margen), Math.min(dur, b + margen)]);
    for (let i = 1; i < trozos.length; i++) if (trozos[i][0] <= trozos[i - 1][1] + .05) { trozos[i - 1][1] = Math.max(trozos[i - 1][1], trozos[i][1]); trozos.splice(i, 1); i--; }
    trozos = trozos.filter(([a, b]) => b - a >= .25);
  }
  trozos = trozos.map(([a, b]) => [r3(a), r3(b)]);
  const queda = r3(trozos.reduce((s, [a, b]) => s + b - a, 0)), seg = r3(quitar.reduce((s, t) => s + t.hasta - t.desde, 0));
  return { trozos, tomas: { n: res ? res.tomas : 0, segundos: seg }, silencio: r3(Math.max(0, dur - queda - seg)), queda };
}

/* ---------- temas ---------- */
const PARADAS = new Set(('para pero como este esta esto estos estas porque cuando donde entonces aunque tambien siempre mucho mucha muchos muchas todo toda todos todas algo nada cada otro otra otros otras ' +
  'tengo tiene tienen tener hacer hace hacen estoy esta estan estamos tenemos puedo puede pueden poder vamos voy dice digo bueno vale pues cosa cosas sido ahora luego despues antes ' +
  'bien dado hacia posible mismo misma hasta desde sobre entre tambien solo sino muy menos mas ya que asi aqui alli ahi eso esas esos aquel').split(/\s+/));
const palabrasDeContenido = ws => ws.map(w => TOM.norm(w.texto)).filter(t => t.length >= 4 && !PARADAS.has(t) && !/^\d+$/.test(t));
const original = (ws, n) => { const w = ws.find(x => TOM.norm(x.texto) === n); return w ? String(w.texto).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : n; };
const coseno = (A, B) => { let p = 0, na = 0, nb = 0; for (const [k, v] of A) { na += v * v; if (B.has(k)) p += v * B.get(k); } for (const v of B.values()) nb += v * v; return na && nb ? p / Math.sqrt(na * nb) : 0; };
const contar = ts => { const m = new Map(); for (const t of ts) m.set(t, (m.get(t) || 0) + 1); return m; };
/** Cambios de tema de un clip a partir de sus palabras: se compara el vocabulario de las 40 palabras de antes con el de las 40 de después en cada punto;
 *  donde casi no se parecen (mínimos locales por debajo de `umbral`, a `minimo` s o más unos de otros) empieza otro tema.
 *  -> [{ t (segundo del archivo), texto: «Tema: fuerza, rodilla, ejercicios» }] */
function temasDe(palabras, { ventana = 40, minimo = 45, umbral = .1 } = {}) {
  const n = palabras.length;
  if (n < ventana * 2) return [];
  const puntos = [];
  for (let i = ventana; i <= n - ventana; i += 4) {
    const A = contar(palabrasDeContenido(palabras.slice(i - ventana, i))), B = contar(palabrasDeContenido(palabras.slice(i, i + ventana)));
    const na = [...A.values()].reduce((x, v) => x + v, 0), nb = [...B.values()].reduce((x, v) => x + v, 0);
    puntos.push({ i, sim: na < 6 || nb < 6 ? 1 : coseno(A, B) });
  }
  const minimos = puntos.filter((p, k) => p.sim < umbral && (k === 0 || p.sim <= puntos[k - 1].sim) && (k === puntos.length - 1 || p.sim < puntos[k + 1].sim));
  const out = [];
  for (const p of minimos.sort((x, y) => x.sim - y.sim)) {
    const t = palabras[p.i].desde;
    if (out.some(o => Math.abs(o.t - t) < minimo)) continue;
    const B = contar(palabrasDeContenido(palabras.slice(p.i, p.i + ventana))), top = [...B].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => k);
    out.push({ t: r3(t), texto: `Tema: ${top.map(k => original(palabras.slice(p.i, p.i + ventana), k)).join(', ')}` });
  }
  return out.sort((x, y) => x.t - y.t);
}

/* ---------- el .fcpxml ---------- */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** n fotogramas de num/den s -> «n·den/num s» (0 -> «0s»), como en los .fcpxml de DaVinci */
const tiempo = (frames, c) => (frames ? `${frames * c.den}/${c.num}s` : '0s');
const aFrames = (seg, c) => Math.round(seg * c.fps);
const urlDe = file => 'file:///' + path.resolve(file).replace(/\\/g, '/').split('/').map((p, i) => (i === 0 ? p : encodeURIComponent(p))).join('/');

/** Plan -> texto .fcpxml. clips: [{ info (de sondear), trozos: [[a, b]], marcadores?: [{ t, texto }] }]. opciones: { titulo, evento, marcadoresDeClip (true) }.
 *  -> { xml, duracion (s de la secuencia), tramos (nº de asset-clip), marcadores (nº) } */
function fcpxml(clips, { titulo = 'Pre-montaje', evento = 'Pre-montaje', marcadoresDeClip = true } = {}) {
  const validos = clips.filter(c => c.trozos && c.trozos.length);
  if (!validos.length) throw new Error('No queda ningún tramo que montar.');
  const seq = validos[0].info, cadS = { fps: seq.fps, num: seq.num, den: seq.den };
  const formatos = [], formatoDe = i => {
    const clave = `${i.w}x${i.h}@${i.num}/${i.den}`;
    let f = formatos.find(x => x.clave === clave);
    if (!f) { f = { clave, id: 'r' + formatos.length, w: i.w, h: i.h, num: i.num, den: i.den, fps: i.fps }; formatos.push(f); }
    return f;
  };
  formatoDe(seq); // r0: la secuencia
  const assets = new Map(); // archivo -> { id, info, formato }
  validos.forEach(c => { if (!assets.has(c.info.file)) assets.set(c.info.file, { id: null, info: c.info, formato: formatoDe(c.info) }); });
  let n = formatos.length; for (const a of assets.values()) a.id = 'r' + n++;
  const L = [], p = (nivel, t) => L.push('    '.repeat(nivel) + t);
  L.push('<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE fcpxml>', '<fcpxml version="1.9">');
  p(1, '<resources>');
  for (const f of formatos) p(2, `<format id="${f.id}" name="FFVideoFormat${f.h}p${Math.round(f.fps * 100)}" frameDuration="${f.den}/${f.num}s" width="${f.w}" height="${f.h}"/>`);
  for (const a of assets.values()) {
    const i = a.info, c = { fps: i.fps, num: i.num, den: i.den };
    p(2, `<asset id="${a.id}" name="${esc(i.nombre)}" start="${tiempo(tcFrames(i), c)}" duration="${tiempo(i.frames, c)}" hasVideo="1"${i.audio ? ' hasAudio="1"' : ''} format="${a.formato.id}"${i.audio ? ` audioSources="1" audioChannels="${i.audio.canales}" audioRate="${i.audio.rate}"` : ''}>`);
    p(3, `<media-rep kind="original-media" src="${esc(urlDe(i.file))}"/>`);
    p(2, '</asset>');
  }
  p(1, '</resources>');
  // la secuencia: cada tramo es un asset-clip; offset y duración en fotogramas de la secuencia, start en fotogramas del archivo
  const clipsXml = []; let off = 0, nTramos = 0, nMarc = 0;
  for (const c of validos) {
    const a = assets.get(c.info.file), i = c.info, ci = { fps: i.fps, num: i.num, den: i.den };
    const marcs = [...(c.marcadores || [])].sort((x, y) => x.t - y.t);
    c.trozos.forEach((tr, k) => {
      const f0 = Math.max(0, Math.min(i.frames - 1, aFrames(tr[0], ci))), f1 = Math.max(f0 + 1, Math.min(i.frames, aFrames(tr[1], ci))), durF = f1 - f0;
      const durS = Math.max(1, Math.round(durF / i.fps * seq.fps)); // fotogramas de la secuencia
      const mk = [];
      if (marcadoresDeClip && k === 0) mk.push({ f: f0, texto: c.etiqueta || i.nombre.replace(/\.[^.]+$/, '') });
      for (const m of marcs) { const fm = aFrames(m.t, ci); if (fm >= f0 && fm < f1) mk.push({ f: fm, texto: m.texto }); }
      const conform = a.formato.id !== 'r0' ? '<adjust-conform type="fit"/>' : '';
      const abre = `<asset-clip ref="${a.id}" name="${esc(i.nombre)}" offset="${tiempo(off, cadS)}" start="${tiempo(tcFrames(i) + f0, ci)}" duration="${tiempo(durS, cadS)}" format="${a.formato.id}" tcFormat="NDF"`;
      if (!mk.length && !conform) clipsXml.push(`${abre}/>`);
      else clipsXml.push([`${abre}>`, ...(conform ? ['    ' + conform] : []), ...mk.map(m => `    <marker start="${tiempo(tcFrames(i) + m.f, ci)}" duration="${tiempo(1, ci)}" value="${esc(m.texto)}"/>`), '</asset-clip>'].join('\n'));
      nMarc += mk.length; nTramos++; off += durS;
    });
  }
  p(1, '<library>'); p(2, `<event name="${esc(evento)}">`); p(3, `<project name="${esc(titulo)}">`);
  p(4, `<sequence format="r0" duration="${tiempo(off, cadS)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`);
  p(5, '<spine>');
  for (const x of clipsXml) for (const l of x.split('\n')) p(6, l);
  p(5, '</spine>'); p(4, '</sequence>'); p(3, '</project>'); p(2, '</event>'); p(1, '</library>');
  L.push('</fcpxml>');
  return { xml: L.join('\n') + '\n', duracion: r3(off / seq.fps), tramos: nTramos, marcadores: nMarc };
}

module.exports = { cadencia, tcASegundos, tcFrames, sondear, trozosDeClip, temasDe, fcpxml, tiempo, urlDe, esc };

// Monta con ffmpeg: el borrador de un vídeo largo a partir del guion de montaje, y las hojas de fotogramas que mira Claude.
// Va en un programa aparte (lo lanza montados.mjs). Los brutos solo se leen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { enCapas, piezaDe, piezasEn, pinta } from './rotulos.mjs';
import { mapaDe } from './ruta.mjs';
import { aDavinci } from './davinci-monta.mjs';
import { curva, enTrozos, hablando, mezcla, musicaEn } from './musica.mjs';

const W = 1920, H = 1080, FPS = '30000/1001', ALA_VEZ = 3;
const FUENTE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fuentes', 'BricolageGrotesque-Bold.ttf');
const corre = (exe, args, cwd) => new Promise((si, no) => { const p = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', d => { e = (e + d).slice(-3000); }); p.on('error', no); p.on('close', c => (c === 0 ? si() : no(new Error(e.trim().split('\n').slice(-4).join('\n') || 'ffmpeg ha fallado')))); });
const avanza = (p, t) => process.stdout.write(JSON.stringify({ p, t }) + '\n'), n3 = v => v.toFixed(3);

/** cómo se pinta cada transición y cuánto dura si no se dice */
export const PASOS = { fundido: ['fade', .5], negro: ['fadeblack', .6], destello: ['fadewhite', .3], zoom: ['zoomin', .3], latigazo: ['hblur', .3], empuje: ['slideleft', .35], barrido: ['wipeleft', .5], circulo: ['circleopen', .6] }, GOLPE = 1.14;
const entre = (v, a, b) => (Number.isFinite(+v) && +v > 0 ? Math.min(b, Math.max(a, +v)) : null);
/** los trozos seguidos del vídeo: cada uno con los planos que lleva encima, su rótulo y su acercamiento */
export function trozosDe(tramos) {
  return tramos.filter(t => !t.fuera).flatMap(t => {
    let u = 0; const crudo = [].concat(t.pide?.encima || []).filter(x => x?.sonido); // qué suena con cada plano de encima: Beagu Studio no lo guarda, así que se busca en lo que pidió Claude
    const suena = e => { const k = crudo.findIndex(x => String(x.plano || x.clip || '').split('@')[0] === e.corto); return k < 0 ? null : crudo.splice(k, 1)[0].sonido; }, con = new Map((t.encima || []).map(e => [e, suena(e)]));
    const lista = t.trozos.map(([de, a], i) => {
      const d = a - de, ini = u; u += d;
      const encima = (t.encima || []).filter(e => e.en < ini + d - .05 && e.en + e.dur > ini + .05).map(e => { const corte = Math.max(0, ini - e.en), en = Math.max(0, e.en - ini); return { corto: e.corto, clip: e.clip, de: e.de + corte, en, dur: Math.min(e.dur - corte, d - en), ...(con.get(e) && !corte ? { sonido: con.get(e) } : {}) }; });
      const efecto = t.efecto === 'golpe' ? (i % 2 || t.trozos.length === 1 ? 'golpe' : null) : t.efecto && d <= 15 ? t.efecto : null; // el zoom lento solo se nota en planos cortos
      return { clip: t.clip, de, dur: d, encima, efecto, ...(efecto === 'golpe' ? { zoom: entre(t.pide?.zoom, 1.05, 2) || GOLPE } : {}), ...(t.pide?.sonido && !i ? { sonido: t.pide.sonido } : {}), ...((q => (q.length ? { tapa: q } : {}))((t.tapa || []).filter(([x, y]) => y > de && x < a).map(([x, y]) => [Math.max(0, x - de), Math.min(d, y - de)]))), ...(t.voz ? { voz: t.voz.filter(([x, y]) => y > de && x < a).map(([x, y]) => [Math.max(0, x - de), Math.min(d, y - de)]) } : {}), ...(t.musica && !i ? { musica: t.musica } : {}), ...(t.mapa && !i ? { mapa: { ...t.mapa, dur: 4.4 } } : {}), ...(t.rotulo && !i ? { rotulo: t.rotulo, pieza: piezaDe({ ...t.pide, rotulo: t.rotulo }, t.donde) } : {}), ...(t.transicion && !i ? { transicion: t.transicion, paso: Math.min(d * .8, entre(t.pide?.dura, .15, 2) || PASOS[t.transicion]?.[1] || .5) } : {}) };
    });
    // lo que hay que señalar: en el plano de encima que lo enseña, o en el rato más largo en que se ve este bruto
    const nombre = x => { const s = String(x || '').trim().slice(0, 28); return s && s[0].toUpperCase() + s.slice(1); }, que = nombre(t.pide?.senal), libres = []; if (que) for (const x of lista) { let d = x.transicion ? x.paso : 0; for (const e of [...x.encima].sort((p, q) => p.en - q.en).concat({ en: x.dur, dur: 0 })) { if (e.en - d >= 1.6) libres.push([e.en - d, x, d]); d = Math.max(d, e.en + e.dur); } }
    const m = libres.sort((p, q) => q[0] - p[0])[0]; if (m) (m[1].busca ||= []).push({ que, clip: t.clip, de: m[1].de + m[2], en: m[2], dur: Math.min(4.5, m[0]) });
    for (const p of [].concat(t.pide?.encima || []).filter(p => p?.senal)) for (const x of lista) { const e = x.encima.find(q => q.corto === String(p.plano || p.clip || '').split('@')[0] && q.dur >= 1.6 && !q.ya); if (e) { e.ya = true; (x.busca ||= []).push({ que: nombre(p.senal), clip: e.clip, de: e.de, en: e.en, dur: Math.min(4.5, e.dur) }); break; } }
    for (const x of lista) { for (const e of x.encima) { delete e.ya; delete e.corto; } if (x.busca) x.efecto = null; } return lista; // con la imagen moviéndose por un zoom, la señal no caería en su sitio
  });
}
/** Qué efecto suena y cuándo, en segundos del vídeo: [{ s, t, dur }]. `paleta`: los sonidos del usuario (davinci.mjs, sonidosDe). Lo que no está en ella no suena */
export function sonidosEn(trozos, paleta = []) {
  const P = new Map(paleta.map(s => [s.nombre, s])), out = [], tono = (s, d) => { const x = s.tonos?.find(q => q[1] >= d) || s.tonos?.at(-1); return x && x[1] > s.dur ? { ...s, de: x[0], dur: x[1] } : s; }; let t = 0; // `tono`: un pitido tan largo como la palabra, si lo hay
  const pon = (n, en, dur) => { const s0 = P.get(n), s = s0 && dur > s0.dur ? tono(s0, dur) : s0; if (s) out.push({ s, t: Math.max(0, en + (dur ? 0 : s.antes)), dur: dur || s.dur }); };
  for (const x of trozos) { if (x.sonido) pon(x.sonido, t); for (const e of x.encima) if (e.sonido) pon(e.sonido, t + e.en); for (const [a, b] of x.tapa || []) pon('pitido', t + a, b - a); t += x.dur; }
  return out.sort((a, b) => a.t - b.t).filter((x, i, l) => !i || x.s !== l[i - 1].s || x.t - l[i - 1].t > .06).slice(0, 90);
}
/** un rótulo largo, en dos líneas: por el « · » o por el hueco más centrado */
export function enLineas(t, max = 38) {
  if (t.length <= max) return [t]; const lejos = i => Math.abs(i - t.length / 2), h = re => [...t.matchAll(re)].map(m => m.index).sort((a, b) => lejos(a) - lejos(b))[0], p = h(/\s+·\s/g), i = p !== undefined && lejos(p) < t.length * .35 ? p : h(/\s+/g);
  return i === undefined ? [t] : [t.slice(0, i).trim(), t.slice(i).replace(/^\s*·?\s*/, '')];
}
// lo que casi es 16:9 llena la pantalla; lo vertical va entero, con los lados en negro
const CASI = 'between(a,1.6,1.95)', encaja = `scale=w='if(eq(${CASI},gte(a,16/9)),-2,${W})':h='if(eq(${CASI},gte(a,16/9)),${H},-2)':flags=bicubic,crop='min(iw,${W})':'min(ih,${H})',pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${FPS},format=yuv420p`;

/* ---------- señalar algo ---------- */
/** fotogramas de los brutos, encajados como en el vídeo y con una regla en los bordes, para que Claude diga dónde está cada cosa. `plan.fotos`: [{ clip, t, caja?: [x, y, w, h], f }] */
async function mira({ ffmpeg }, plan) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-mira-')); try {
    fs.copyFileSync(FUENTE, path.join(tmp, 'f.ttf')); const regla = [1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap(k => [`drawtext=fontfile=f.ttf:text=${k * 10}:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.6:boxborderw=3:x=w*${k / 10}-tw/2:y=3`, `drawtext=fontfile=f.ttf:text=${k * 10}:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.6:boxborderw=3:x=3:y=h*${k / 10}-th/2`]).join(','), cola = [...plan.fotos];
    await Promise.all(Array.from({ length: 4 }, async () => { for (let x; (x = cola.shift());) await corre(ffmpeg, ['-v', 'error', '-y', '-ss', n3(x.t), '-i', path.join(plan.carpeta, x.clip), '-frames:v', '1', '-vf', `${encaja}${x.caja ? `,crop=${x.caja[2]}:${x.caja[3]}:${x.caja[0]}:${x.caja[1]}` : ''},scale=1280:720,drawgrid=w=128:h=72:c=yellow@0.22:t=1,${regla}`, '-q:v', '3', x.f], tmp); })); return { ok: true };
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
const SW = 960, SH = 540, SF = 15;
/** Sigue un trocito de imagen por los fotogramas en gris `F`, hacia delante y hacia atrás desde el `k`. Sin IA: busca dónde se parece más. -> [[fotograma, x, y, parecido]] mientras no lo pierda */
export function sigue(F, k, x0, y0, r, w = SW, h = SH, b = 26) {
  const lado = 2 * r + 1, out = new Map(), parche = (G, cx, cy) => { const p = new Float32Array(lado * lado); for (let j = 0; j < lado; j++) for (let i = 0; i < lado; i++) p[j * lado + i] = G[(cy - r + j) * w + cx - r + i]; return p; }, x1 = Math.min(w - r - 1, Math.max(r, Math.round(x0))), y1 = Math.min(h - r - 1, Math.max(r, Math.round(y0)));
  const busca = (P, G, cx, cy) => { let m = 0; for (const v of P) m += v; m /= P.length; let pn = 0; for (const v of P) pn += (v - m) ** 2; let mejor = [-2, cx, cy]; for (let dy = -b; dy <= b; dy++) { const v = cy + dy; if (v < r || v >= h - r) continue; for (let dx = -b; dx <= b; dx++) { const u = cx + dx; if (u < r || u >= w - r) continue; let s = 0, s2 = 0, c = 0; for (let j = 0, q = 0; j < lado; j++) { const f = (v - r + j) * w + u - r; for (let i = 0; i < lado; i++, q++) { const g = G[f + i]; s += g; s2 += g * g; c += g * P[q]; } } const n = P.length, var2 = s2 - s * s / n, z = (c - m * s) / Math.sqrt(pn * var2 + 1e-3); if (z > mejor[0]) mejor = [z, u, v]; } } return mejor; };
  out.set(k, [k, x1, y1, 1]); for (const paso of [1, -1]) { let P = parche(F[k], x1, y1), cx = x1, cy = y1; for (let i = k + paso; i >= 0 && i < F.length; i += paso) { const [z, u, v] = busca(P, F[i], cx, cy); if (z < .55) break; out.set(i, [i, u, v, z]); cx = u; cy = v; if (z > .8) { const Q = parche(F[i], u, v); for (let q = 0; q < P.length; q++) P[q] = .8 * P[q] + .2 * Q[q]; } } }
  return [...out.values()].sort((a, b2) => a[0] - b2[0]);
}
/** por dónde va cada cosa mientras se ve. `plan.cosas`: [{ clip, de, dur, t, x, y, w, h }], en píxeles de 1920×1080. -> por cada una { en, dur, pista: [[t, x, y]] } o null si se pierde enseguida */
async function persigue({ ffmpeg }, plan) {
  return Promise.all(plan.cosas.map(async c => {
    const crudo = await new Promise(si => { const p = spawn(ffmpeg, ['-v', 'error', '-ss', n3(c.de), '-t', n3(c.dur), '-i', path.join(plan.carpeta, c.clip), '-vf', `${encaja},fps=${SF},scale=${SW}:${SH},format=gray`, '-f', 'rawvideo', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }), l = []; p.stdout.on('data', d => l.push(d)); p.on('error', () => si(Buffer.alloc(0))); p.on('close', () => si(Buffer.concat(l))); }), n = Math.floor(crudo.length / (SW * SH)); if (n < SF) return null;
    const F = Array.from({ length: n }, (_, i) => crudo.subarray(i * SW * SH, (i + 1) * SW * SH)), P = sigue(F, Math.min(n - 1, Math.max(0, Math.round((c.t - c.de) * SF))), c.x / 2, c.y / 2, Math.min(28, Math.max(12, Math.round(Math.max(c.w, c.h) * .35)))); if (P.length < 1.6 * SF) return null;
    const suave = (i, k) => { const l = P.slice(Math.max(0, i - 1), i + 2); return Math.round(l.reduce((s, p) => s + p[k], 0) / l.length * 20) / 10; }; return { en: P[0][0] / SF, dur: (P.length - 1) / SF, pista: P.map((p, i) => [Math.round(i / SF * 1000) / 1000, suave(i, 1), suave(i, 2)]) };
  }));
}

/** `plan`: { carpeta, trozos, paleta, niveles, canciones, salida } */
async function monta(ff, plan, app) {
  const { ffmpeg, ffprobe } = ff, tmp = fs.mkdtempSync(path.join(path.dirname(plan.salida), 'tmp-')), T = plan.trozos, total = T.reduce((s, t) => s + t.dur, 0); let hecho = 0, gpu = true;
  try {
    fs.copyFileSync(FUENTE, path.join(tmp, 'f.ttf')); const conSonido = new Map();
    for (const c of new Set(T.map(t => t.clip))) conSonido.set(c, await new Promise(si => { const p = spawn(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', path.join(plan.carpeta, c)], { windowsHide: true }); let s = ''; p.stdout.on('data', d => { s += d; }); p.on('error', () => si(false)); p.on('close', () => si(!!s.trim())); }));
    // los rótulos, el mapa y la señal se pintan antes; si el navegador falla, los rótulos salen como texto y lo demás no sale
    const R = piezasEn(T), pintadas = await pinta(app, ffmpeg, R.map(p => (p.pieza.tipo === 'mapa' ? { ...p, pieza: { ...p.pieza, ...mapaDe(p.pieza.punto) } } : p)), tmp, (n, de) => avanza(.04 * n / de, `Pintando los rótulos: ${n} de ${de}`)).catch(e => { console.error('Sin rótulos:', e.message); return R.map(() => null); }), encimas = R.map((p, j) => ({ ...p, ...pintadas[j], f: pintadas[j]?.f })).filter(p => p.f), conRotulo = new Set(encimas.filter(p => p.pieza.tipo !== 'mapa' && p.pieza.tipo !== 'senal').map(p => p.i)), ini = []; T.reduce((s, t) => (ini.push(s), s + t.dur), 0);
    const uno = async (t, i) => {
      const ent = [], g = [], callado = t.tapa && plan.paleta?.some(s => s.nombre === 'pitido') ? `volume=0:enable='${t.tapa.map(([x, y]) => `between(t,${n3(x)},${n3(y)})`).join('+')}',` : '', D = n3(t.dur), son = conSonido.get(t.clip), hw = gpu ? ['-hwaccel', 'cuda'] : [];
      ent.push(...hw, '-ss', n3(t.de), '-t', D, '-i', path.join(plan.carpeta, t.clip)); t.encima.forEach(e => ent.push(...hw, '-ss', n3(e.de), '-t', n3(e.dur), '-i', path.join(plan.carpeta, e.clip)));
      const golpe = z => `,crop=${n3(W / z)}:${n3(H / z)}:(iw-ow)/2:(ih-oh)*0.4,scale=${W}:${H},setsar=1`, zoom = t.efecto === 'golpe' ? golpe(t.zoom || GOLPE) : t.efecto === 'acercar' ? `,scale=w='2*trunc(${W}*(1+0.09*t/${D})/2)':h='2*trunc(${H}*(1+0.09*t/${D})/2)':eval=frame,crop=${W}:${H}` : t.efecto === 'alejar' ? `,scale=w='2*trunc(${W}*(1.09-0.09*t/${D})/2)':h='2*trunc(${H}*(1.09-0.09*t/${D})/2)':eval=frame,crop=${W}:${H}` : '';
      g.push(`[0:v]setpts=PTS-STARTPTS,${encaja}${zoom}[b0]`);
      t.encima.forEach((e, k) => g.push(`[${k + 1}:v]setpts=PTS-STARTPTS+${n3(e.en)}/TB,${encaja}[e${k}]`, `[b${k}][e${k}]overlay=eof_action=pass:enable='between(t,${n3(e.en)},${n3(e.en + e.dur)})'[b${k + 1}]`));
      let v = `[b${t.encima.length}]`, libre = 1 + t.encima.length; const a = i && PASOS[t.transicion] && T[i - 1];
      if (a) { // lo que se va: el trozo de antes (o lo que lo tapaba), que sigue corriendo mientras dura la transición. Si su bruto se acaba, se queda en el último fotograma
        const e = a.encima.findLast(x => x.en + x.dur >= a.dur - .05), [c, fin] = e ? [e.clip, e.de + e.dur] : [a.clip, a.de + a.dur], k = libre++; ent.push(...hw, '-ss', n3(Math.max(0, fin - .05)), '-t', n3(t.paso + .1), '-i', path.join(plan.carpeta, c));
        g.push(`[${k}:v]setpts=PTS-STARTPTS,${encaja}${e ? '' : a.efecto === 'golpe' ? golpe(a.zoom || GOLPE) : a.efecto === 'acercar' ? golpe(1.09) : ''},tpad=stop_mode=clone:stop_duration=${n3(t.paso + .2)},trim=duration=${n3(t.paso + .1)},setpts=PTS-STARTPTS,settb=AVTB[sale]`, `${v}settb=AVTB[entra]`, `[sale][entra]xfade=transition=${PASOS[t.transicion][0]}:duration=${n3(t.paso)}:offset=0,format=yuv420p[paso]`); v = '[paso]';
      }
      for (const p of encimas) { const a0 = Math.max(p.t, ini[i]), z = Math.min(p.t + p.dur, ini[i] + t.dur); if (z - a0 < .04) continue; const k = libre++; ent.push('-ss', n3(Math.max(0, a0 - p.t)), '-t', n3(z - a0), '-i', p.f); g.push(`[${k}:v]setpts=PTS-STARTPTS+${n3(a0 - ini[i])}/TB[r${k}]`, `${v}[r${k}]overlay=${p.x}:${p.y}:eof_action=pass:format=auto,format=yuv420p[c${k}]`); v = `[c${k}]`; }
      if (t.rotulo && !conRotulo.has(i)) { const l = enLineas(t.rotulo), hasta = n3(Math.min(t.dur, Math.max(3, 1 + .35 * t.rotulo.split(/\s+/).length))); fs.writeFileSync(path.join(tmp, `r${i}.txt`), l.join('\n'), 'utf8'); g.push(`${v}drawtext=fontfile=f.ttf:textfile=r${i}.txt:expansion=none:fontsize=58:line_spacing=12:fontcolor=0xEEFAFC:box=1:boxcolor=0x0B4250@0.92:boxborderw=26:text_align=C:x=(w-text_w)/2:y=h-text_h-120:enable='lt(t,${hasta})'[rot]`); v = '[rot]'; }
      g.push(`${v}trim=duration=${D},setpts=PTS-STARTPTS[v]`, son ? `[0:a:0]atrim=duration=${D},asetpts=PTS-STARTPTS,${callado}aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,afade=t=in:d=0.02,afade=t=out:st=${n3(Math.max(0, t.dur - .02))}:d=0.02,apad=whole_dur=${D}[a]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${D}[a]`);
      fs.writeFileSync(path.join(tmp, `g${i}.txt`), g.join(';\n'), 'utf8');
      const enc = gpu ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '29', '-b:v', '0', '-maxrate', '10M', '-bufsize', '20M'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23'];
      await corre(ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-y', ...ent, '-/filter_complex', `g${i}.txt`, '-map', '[v]', '-map', '[a]', ...enc, '-g', '60', '-pix_fmt', 'yuv420p', '-video_track_timescale', '30000', '-c:a', 'pcm_s16le', '-shortest', `t${i}.mkv`], tmp);
      hecho += t.dur; avanza(.92 * hecho / total, `Montando el vídeo: ${Math.round(100 * hecho / total)} %`);
    };
    // el primero dice si la tarjeta gráfica sirve; si no, todo con el procesador
    try { await uno(T[0], 0); } catch (e) { gpu = false; hecho = 0; await uno(T[0], 0).catch(() => { throw e; }); }
    const cola = T.map((t, i) => [t, i]).slice(1); await Promise.all(Array.from({ length: gpu ? ALA_VEZ : 2 }, async () => { for (let x; (x = cola.shift());) await uno(...x); }));
    fs.writeFileSync(path.join(tmp, 'lista.txt'), T.map((_, i) => `file 't${i}.mkv'`).join('\n')); avanza(.94, 'Igualando el volumen');
    // los efectos de sonido van encima de todo, a su volumen respecto a la voz; después se iguala el conjunto
    const son = sonidosEn(T, plan.paleta).filter(x => x.t < total - .05), iguala = 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000';
    const M = musicaEn(T, plan.canciones), voz = hablando(T), mus = mezcla(M, 1 + son.length, total, 'curva.f32'); if (mus) fs.writeFileSync(path.join(tmp, 'curva.f32'), Buffer.from(curva(total, voz, plan.niveles).buffer));
    if (son.length || mus) fs.writeFileSync(path.join(tmp, 'son.txt'), [...(mus?.filtros || []), ...son.map(({ s, t, dur }, i) => { const base = Math.min(dur, s.dur), vueltas = Math.ceil(dur / base - .001); return `[${i + 1}:a:0]atrim=start=${n3(s.de)}:duration=${n3(base)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${vueltas > 1 ? `,aloop=loop=${vueltas - 1}:size=${Math.round(base * 48000)},atrim=duration=${n3(dur)}` : ''},afade=t=out:st=${n3(Math.max(0, dur - .03))}:d=0.03,volume=${s.db}dB,adelay=${Math.round(t * 1000)}:all=1[s${i}]`; }), `[0:a:0]${son.map((_, i) => `[s${i}]`).join('')}${mus?.sale || ''}amix=inputs=${son.length + 1 + (mus ? 1 : 0)}:duration=first:normalize=0,${iguala}[a]`].join(';\n'), 'utf8');
    await corre(ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'lista.txt', ...son.flatMap(x => ['-i', x.s.archivo]), ...(mus?.entradas || []), ...(son.length || mus ? ['-/filter_complex', 'son.txt', '-map', '0:v:0', '-map', '[a]'] : ['-af', iguala]), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'fin.mp4'], tmp);
    fs.renameSync(path.join(tmp, 'fin.mp4'), plan.salida); return { dur: total, sonidos: son.length, rotulos: encimas.length, sinPintar: R.length - encimas.length, musica: M.map(m => ({ nombre: m.cancion.nombre, t: Math.round(m.t) })).filter((m, i, l) => m.nombre !== l[i - 1]?.nombre) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
/* ---------- el vídeo largo como proyecto de Beagu Studio ---------- */
const AIRE = 1, JUNTA = 3, CAPAS = 200; // lo que se deja a cada lado de un corte, para poder alargarlo allí, y a qué distancia dos trozos van en el mismo rato
/** Beagu Studio admite 200 piezas: si hay más, se dejan sin quitar las pausas más cortas. -> { trozos, pausas } */
const cuentaPiezas = T => T.reduce((s, t) => s + 1 + t.encima.length + (t.rotulo ? 1 : 0) + (t.mapa ? 1 : 0) + 2 * (t.senal?.length || 0) + (t.sonido ? 1 : 0) + t.encima.filter(e => e.sonido).length + 3 * (t.tapa?.length || 0), 0);
export function cabe(trozos, max = CAPAS) {
  let T = trozos.map(t => ({ ...t, encima: t.encima.map(e => ({ ...e })) })), pausas = 0; const suelto = b => !b.rotulo && !b.transicion && !b.sonido && !b.tapa && !b.mapa && b.musica === undefined && !b.senal?.length;
  while (cuentaPiezas(T) > max) {
    let k = -1, menor = Infinity; for (let i = 1; i < T.length; i++) { const a = T[i - 1], b = T[i], hueco = b.de - a.de - a.dur; if (a.clip === b.clip && suelto(b) && hueco >= -.05 && hueco < menor) { k = i; menor = hueco; } } if (k < 0 || menor > 6) break;
    const a = T[k - 1], b = T[k], corre = b.de - a.de; T.splice(k - 1, 2, { ...a, dur: corre + b.dur, efecto: null, encima: [...a.encima, ...b.encima.map(e => ({ ...e, en: e.en + corre }))], ...(a.voz || b.voz ? { voz: [...(a.voz || []), ...(b.voz || []).map(([x, y]) => [x + corre, y + corre])] } : {}) }); pausas++;
  }
  return { trozos: T, pausas };
}
/** qué ratos de cada bruto hacen falta. -> Map(clip -> [[de, a]]) */
export function ratos(trozos, dur = () => Infinity) {
  const m = new Map(), pon = (c, de, a) => m.set(c, [...(m.get(c) || []), [Math.max(0, de - AIRE), Math.min(dur(c), a + AIRE)]]); for (const t of trozos) { pon(t.clip, t.de, t.de + t.dur); for (const e of t.encima) pon(e.clip, e.de, e.de + e.dur); }
  for (const [c, l] of m) m.set(c, l.sort((a, b) => a[0] - b[0]).reduce((o, r) => { const u = o.at(-1); if (u && r[0] - u[1] < JUNTA) u[1] = Math.max(u[1], r[1]); else o.push([...r]); return o; }, []));
  return m;
}
/** el proyecto: un clip por corte en V1, los planos de encima en V2 y los rótulos en V3. `piezas`: Map(clip -> { id, file, nombre, w, h, dur, ratos }) */
/** los trozos con un taco, partidos en tres: la palabra va muda, para que el pitido la tape */
export const partidos = trozos => trozos.flatMap(t => { if (!t.tapa?.length) return [t]; const q = [0, ...t.tapa.flat(), t.dur], out = []; for (let i = 0; i + 1 < q.length; i++) if (q[i + 1] - q[i] > .02) out.push({ clip: t.clip, de: t.de + q[i], dur: q[i + 1] - q[i], efecto: t.efecto === 'golpe' ? 'golpe' : null, zoom: t.zoom, mudo: i % 2 === 1, encima: [], ...(out.length ? { sigue: true } : { transicion: t.transicion, paso: t.paso, rotulo: t.rotulo, largo: t.dur, encima: t.encima }) }); return out; });
/** qué música y qué rótulos caben: `quedan` son las piezas libres. Los rótulos van editables mientras haya sitio, empezando por los que menos ocupan; el resto, ya pintados */
export function reparte(R, capas, quedan) { const editable = new Set(); let q = quedan; for (const j of R.map((_, i) => i).filter(i => capas?.[i]?.length && R[i].pieza.tipo !== 'mapa').sort((a, b) => capas[a].length - capas[b].length)) { const mas = capas[j].length - (R[j].pieza.tipo === 'senal' ? 2 : 1); if (capas[j].length <= 9 && mas <= q) { editable.add(j); q -= mas; } } return editable; }
/** `mas.rotulos`: [{ t, dur, nombre, capas } | { t, dur, nombre, medio: { id, file, x, y, w, h, dur } }]; `mas.musica`: [{ cancion, t, dur, de, db }] con sus archivos en `medios` */
export function enProyecto(trozos, piezas, paleta = [], medios = new Map(), mas = {}) {
  const r = v => Math.round(v * 1000) / 1000, capas = [], dentro = (p, t) => { let u = 0; for (const [a, b] of p.ratos) { if (t >= a - .01 && t <= b + .01) return u + t - a; u += b - a; } return 0; }; let en = 0;
  const clip = (c, de, ini, dur, pista, nombre, mas) => { const p = piezas.get(c), alta = p.h > p.w; return { type: 'video', name: nombre, src: p.id, pista, start: r(ini), end: r(ini + dur), from: r(dentro(p, de)), x: W / 2, y: H / 2, frame: true, zoom: 1, ox: 0, oy: 0, ...(alta ? { w: Math.round(H * p.w / p.h), fh: H, fondoBorroso: true } : { w: W, fh: H }), ...mas }; };
  const pita = paleta.some(s => s.nombre === 'pitido'); (pita ? partidos(trozos) : trozos).forEach((t, i) => {
    const zoom = t.efecto === 'golpe' ? { zoom: t.zoom || GOLPE, oy: -.2 } : t.efecto ? { keys: { scale: [{ t: r(en), v: t.efecto === 'acercar' ? 1 : 1.09 }, { t: r(en + t.dur), v: t.efecto === 'acercar' ? 1.09 : 1 }] } } : {};
    capas.push(clip(t.clip, t.de, en, t.dur, 'V1', `Corte ${i + 1}`, { ...(t.mudo ? { silent: true } : {}), ...zoom, ...(t.transicion && i ? { trans: { tipo: t.transicion, ...(t.paso ? { dur: r(t.paso) } : {}) } } : {}) }));
    t.encima.forEach(e => capas.push(clip(e.clip, e.de, en + e.en, e.dur, 'V2', `Encima del corte ${i + 1}`, { silent: true })));
    if (t.rotulo && !mas.rotulos) capas.push({ type: 'text', name: 'Rótulo', text: enLineas(t.rotulo).join('\n'), pista: 'V3', start: r(en), end: r(en + Math.min(t.largo || t.dur, Math.max(3, 1 + .35 * t.rotulo.split(/\s+/).length))), font: 'Bricolage Grotesque', weight: 700, size: 58, fill: '#EEFAFC', strokeW: 0, shadow: false, upper: false, lh: 1.25, align: 'center', x: W / 2, y: 900, box: true, boxColor: '#0B4250', boxPadX: 30, boxPadY: 20, boxRadius: 14, inAnim: 'rise', inDur: .3, outAnim: 'fade', outDur: .3 });
    en += t.dur;
  });
  // cada efecto, en la primera pista de sonido que esté libre
  const libre = []; for (const { s, t, dur } of sonidosEn(trozos, paleta)) { const m = medios.get(s.nombre); if (!m || t >= en - .05) continue; let k = libre.findIndex(f => f <= t + .001); if (k < 0) k = libre.push(0) - 1; const fin = Math.min(en, t + Math.min(dur, s.dur, m.dur - s.de)); libre[k] = fin; capas.push({ type: 'audio', name: `Sonido: ${s.nombre}`, src: m.id, pista: `A${k + 2}`, start: r(t), end: r(fin), from: r(s.de), vol: r(Math.min(2, 10 ** (s.db / 20))) }); }
  for (const m of mas.musica || []) { const f = medios.get(m.cancion.archivo); if (f && m.t < en - .05) capas.push({ type: 'audio', name: `Música: ${m.cancion.nombre}`, src: f.id, pista: `A${libre.length + 2}`, start: r(m.t), end: r(Math.min(en, m.t + m.dur)), from: r(m.de), vol: r(Math.min(3, 10 ** (m.db / 20))) }); }
  // los rótulos, del más bajo al más alto: cada capa en su pista, y las señales en unas aparte para que no se pisen
  const pintados = []; for (const p of mas.rotulos || []) { const alta = p.senal ? 12 : 3; if (p.medio) { const m = p.medio; pintados.push(m); capas.push({ type: 'video', name: p.nombre, src: m.id, pista: `V${alta}`, start: r(p.t), end: r(p.t + Math.min(p.dur, m.dur)), from: 0, x: m.x + m.w / 2, y: m.y + m.h / 2, w: m.w, fh: m.h, frame: true, zoom: 1, ox: 0, oy: 0, silent: true }); } else p.capas.forEach((c, i) => { const { id: _, ...q } = c; capas.push({ ...q, pista: `V${alta + i}` }); }); }
  const usados = [...medios.values()].filter(m => capas.some(c => c.src === m.id));
  return { aspect: '16:9', bg: 'solido', bgColor: '#000000', dur: r(en), fps: 30, media: [...piezas.values()].map(p => ({ id: p.id, kind: 'video', name: p.nombre, file: p.file, w: p.w, h: p.h, dur: r(p.dur) })).concat(pintados.map(m => ({ id: m.id, kind: 'video', name: m.id, file: m.file, w: m.w, h: m.h, dur: r(m.dur) })), usados.map(m => ({ id: m.id, kind: 'audio', name: m.nombre, file: m.file, dur: r(m.dur) }))), layers: capas };
}
/** deja en `plan.medios` un vídeo ligero por bruto, solo con los ratos que se usan. Lo que ya estaba se aprovecha. -> { escena, bytes } */
async function proyecto({ ffmpeg, ffprobe }, plan, app) {
  // la música va en trozos altos y bajos: con pasos intermedios si hay sitio, y si no, solo en los ratos más largos
  const N = plan.niveles, musica = (X, o) => enTrozos(musicaEn(X, plan.canciones), hablando(X), N, o), modos = [{}, { pasos: false }, { pasos: false, cuantos: 6 }], modo = !plan.canciones?.length ? null : modos.find(o => cuentaPiezas(plan.trozos) + musica(plan.trozos, o).length <= CAPAS) || modos[2];
  const { trozos: T, pausas } = cabe(plan.trozos, CAPAS - (modo ? musica(plan.trozos, modo).length + 2 : 0)), mira = f => new Promise((si, no) => { const p = spawn(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:stream_side_data=rotation:format=duration', '-of', 'json', f], { windowsHide: true }); let s = ''; p.stdout.on('data', d => { s += d; }); p.on('error', no); p.on('close', () => { try { const j = JSON.parse(s), v = j.streams.find(x => x.codec_type === 'video'), gira = Math.abs(v.side_data_list?.find(x => x.rotation !== undefined)?.rotation || 0) % 180 === 90; si({ w: gira ? v.height : v.width, h: gira ? v.width : v.height, dur: +j.format.duration, son: j.streams.some(x => x.codec_type === 'audio') }); } catch (e) { no(e); } }); });
  const clips = [...new Set(T.flatMap(t => [t.clip, ...t.encima.map(e => e.clip)]))], info = new Map(await Promise.all(clips.map(async c => [c, await mira(path.join(plan.carpeta, c))]))), R = ratos(T, c => info.get(c).dur), total = [...R.values()].flat().reduce((s, [a, b]) => s + b - a, 0), piezas = new Map(); let hecho = 0, bytes = 0, gpu = true; fs.mkdirSync(plan.medios, { recursive: true });
  const una = async c => {
    const f = path.join(plan.carpeta, c), st = fs.statSync(f), l = R.get(c), i = info.get(c), id = 'pizarra-' + crypto.createHash('sha1').update(JSON.stringify([f, st.size, Math.round(st.mtimeMs), l.map(x => x.map(n3)), 1])).digest('hex').slice(0, 12), salida = path.join(plan.medios, id + '.mp4'), parte = path.join(plan.medios, id + '.parte.mp4');
    if (!fs.existsSync(salida)) {
      const g = l.map((_, k) => `[${k}:v]setpts=PTS-STARTPTS,fps=${FPS},scale=w='if(gt(a,1),min(1920,iw),-2)':h='if(gt(a,1),-2,min(1080,ih))',setsar=1,format=yuv420p[v${k}]${i.son ? `;[${k}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[a${k}]` : ''}`), pares = l.map((_, k) => `[v${k}]${i.son ? `[a${k}]` : ''}`).join('');
      const hace = nv => corre(ffmpeg, ['-hide_banner', '-nostats', '-v', 'error', '-y', ...l.flatMap(([a, b]) => [...(nv ? ['-hwaccel', 'cuda'] : []), '-ss', n3(a), '-t', n3(b - a), '-i', f]), '-filter_complex', `${g.join(';')};${pares}concat=n=${l.length}:v=1:a=${i.son ? 1 : 0}[v]${i.son ? '[x];[x]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]' : ''}`, '-map', '[v]', ...(i.son ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '160k'] : []), ...(nv ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '27', '-b:v', '0', '-maxrate', '9M', '-bufsize', '18M', '-profile:v', 'high'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22']), '-g', '30', '-movflags', '+faststart', parte]);
      try { try { if (!gpu) throw 0; await hace(true); } catch { gpu = false; await hace(false); } fs.renameSync(parte, salida); } finally { fs.rmSync(parte, { force: true }); }
    }
    const x = await mira(salida); piezas.set(c, { id, file: `medios/${id}.mp4`, nombre: c, w: x.w, h: x.h, dur: x.dur, ratos: l }); bytes += fs.statSync(salida).size; hecho += l.reduce((s, [a, b]) => s + b - a, 0); avanza(hecho / total, `Preparando los vídeos: ${Math.round(100 * hecho / total)} %`);
  };
  const cola = clips.slice(); await una(cola.shift()); await Promise.all(Array.from({ length: 2 }, async () => { for (let c; (c = cola.shift());) await una(c); })); const suenan = new Map(), usados = new Set(sonidosEn(T, plan.paleta).map(x => x.s.nombre)); // los efectos se copian con el nombre que les da Beagu Studio: si ya estaban, valen
  for (const s of plan.paleta || []) if (usados.has(s.nombre)) try {
    const n = path.basename(s.archivo); let d; try { d = createRequire(path.join(path.dirname(plan.medios), 'servidor', 'sfx.cjs'))('./sfx.cjs').destino(n); } catch { const id = 'pizarra-sfx-' + crypto.createHash('sha1').update(n).digest('hex').slice(0, 10); d = { id, archivo: id + path.extname(n).toLowerCase() }; }
    const f = path.join(plan.medios, d.archivo); if (!fs.existsSync(f)) fs.copyFileSync(s.archivo, f); const dur = await new Promise(si => { const p = spawn(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); let x = ''; p.stdout.on('data', q => { x += q; }); p.on('error', () => si(0)); p.on('close', () => si(+x || 0)); }); if (dur) suenan.set(s.nombre, { id: d.id, file: `medios/${d.archivo}`, nombre: s.nombre, dur });
  } catch (e) { console.error('Sin el sonido', s.nombre, e.message); }
  // las canciones, y los rótulos: editables los que quepan, y el resto como vídeo con transparencia
  const suena = modo ? musica(T, modo) : [], Q = piezasEn(T); let rotulos;
  for (const a of new Set(suena.map(m => m.cancion.archivo))) try { const st = fs.statSync(a), id = 'pizarra-musica-' + crypto.createHash('sha1').update(`${path.basename(a)}|${st.size}`).digest('hex').slice(0, 12), n = id + path.extname(a).toLowerCase(), f = path.join(plan.medios, n); if (!fs.existsSync(f)) { fs.copyFileSync(a, f + '.copia'); fs.renameSync(f + '.copia', f); } suenan.set(a, { id, file: `medios/${n}`, nombre: path.basename(a), dur: suena.find(m => m.cancion.archivo === a).cancion.dur }); } catch (e) { console.error('Sin la canción', a, e.message); }
  if (Q.length) try {
    avanza(1, 'Preparando los rótulos'); const con = Q.map(p => (p.pieza.tipo === 'mapa' ? { ...p, pieza: { ...p.pieza, ...mapaDe(p.pieza.punto) } } : p)), capas = await enCapas(app, Q.map(p => (p.pieza.tipo === 'mapa' ? { ...p, pieza: { tipo: 'tituloArriba', campos: { titulo: '·' }, dur: 1 } } : p))), si = reparte(Q, capas, CAPAS - cuentaPiezas(T) - suena.length), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-rotulos-')), nombre = p => (p.pieza.tipo === 'mapa' ? 'Mapa' : p.pieza.tipo === 'senal' ? `Señal: ${p.pieza.que}` : 'Rótulo'); rotulos = [];
    try {
      const faltan = Q.map((_, j) => j).filter(j => !si.has(j)), hechos = await pinta(app, ffmpeg, faltan.map(j => con[j]), tmp), alfa = await Promise.all(hechos.map(async (h, k) => { if (!h) return null; const id = 'pizarra-rotulo-' + crypto.createHash('sha1').update(JSON.stringify([Q[faltan[k]].pieza, 1])).digest('hex').slice(0, 12), f = path.join(plan.medios, id + '.webm'); if (!fs.existsSync(f)) { await corre(ffmpeg, ['-v', 'error', '-y', '-i', h.f, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-crf', '24', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', path.join(tmp, id + '.webm')]); fs.copyFileSync(path.join(tmp, id + '.webm'), f); } return { id, file: `medios/${id}.webm`, x: h.x, y: h.y, w: h.w, h: h.h, dur: h.n * 1001 / 30000 }; }));
      Q.forEach((p, j) => { const q = { t: p.t, dur: p.dur, nombre: nombre(p), senal: p.pieza.tipo === 'senal' }; if (si.has(j)) rotulos.push({ ...q, capas: capas[j] }); else { const m = alfa[faltan.indexOf(j)]; if (m) rotulos.push({ ...q, medio: m }); } });
    } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  } catch (e) { console.error('Rótulos como texto:', e.message); rotulos = undefined; }
  return { escena: enProyecto(T, piezas, plan.paleta, suenan, { rotulos, musica: suena }), bytes, pausas, editables: rotulos?.filter(p => p.capas && !p.senal).length || 0, pintados: rotulos?.filter(p => p.medio && p.nombre === 'Rótulo').length || 0 };
}
/** una hoja con un fotograma por plano y su nombre encima. `plan`: { fotos: [{ f, nombre, t }], salida, cols, w, h }; con `t`, el fotograma de ese segundo de un vídeo */
export async function hoja({ ffmpeg }, { fotos: F, salida, cols: C = 5, w = 300, h = 190 }) {
  const cols = Math.min(C, F.length), filas = Math.ceil(F.length / cols), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-hoja-')), letra = w < 200 ? 16 : 20;
  try {
    fs.copyFileSync(FUENTE, path.join(tmp, 'f.ttf')); F.forEach((x, i) => fs.writeFileSync(path.join(tmp, `n${i}.txt`), x.nombre));
    const g = F.map((x, i) => `[${i}:v]${x.t === undefined ? '' : 'trim=end_frame=1,setpts=0,'}scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,drawtext=fontfile=f.ttf:textfile=n${i}.txt:fontsize=${letra}:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=5:x=6:y=6[f${i}]`);
    const entra = F.flatMap(x => (x.t === undefined ? ['-i', x.f] : ['-threads', '1', '-ss', n3(x.t), '-t', '0.5', '-i', x.f]));
    fs.writeFileSync(path.join(tmp, 'g.txt'), `${g.join(';')};${F.map((_, i) => `[f${i}]`).join('')}concat=n=${F.length}:v=1:a=0,tile=${cols}x${filas}:padding=4[o]`);
    await corre(ffmpeg, ['-v', 'error', '-y', ...entra, '-/filter_complex', 'g.txt', '-map', '[o]', '-frames:v', '1', '-q:v', '4', path.resolve(salida)], tmp); return { ok: true };
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , que, app, plan] = process.argv;
  try { const ff = createRequire(path.join(app, 'servidor', 'ffmpeg.cjs'))('./ffmpeg.cjs').findFfmpeg(), r = await { monta, hoja, proyecto, mira, persigue, davinci: (...a) => aDavinci(...a, { corre, avanza, sonidosEn }) }[que](ff, JSON.parse(fs.readFileSync(plan, 'utf8')), app); process.stdout.write(JSON.stringify({ fin: r }) + '\n'); }
  catch (e) { console.error(e?.stack || e); process.exitCode = 1; }
}

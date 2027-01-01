'use strict';
/* Whisper (whisper.cpp) para el servidor de Node y para el conector de Claude (transcribir_medio).
   Todo en este ordenador: whisper-cli.exe y el modelo ggml-large-v3 los deja instalar-whisper.ps1 en herramientas/whisper
   (o donde diga BEAGU_WHISPER_DIR). Prima la precisión: modelo grande, búsqueda en haz (beam 5) y puntuación de Whisper.
   Intenta la tarjeta gráfica (build CUDA) y, si no hay CUDA o no cabe en su memoria, sigue en CPU sin que haga falta hacer nada.
   Tiempos (H.3): Whisper solo da el segundo de cada trozo con mucho error (hasta un segundo, y en un silencio largo inventa frases),
   así que se pide (1) VAD de Silero: solo se transcribe la voz y se sabe dónde empieza y acaba cada tramo de voz, y (2) DTW: el instante
   de cada palabra a partir de la atención del modelo. Cada palabra se ajusta después a la voz real (ajustarAVoz) y las frases
   (frasesCortas) se cortan en las pausas reales: ninguna aparece antes de oírse ni se queda durante un silencio.
   Sin dependencias. */
const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ff = require('./ffmpeg.cjs');
const { sinTildes } = require('./sintildes.cjs');

/** sube cada vez que cambia cómo se calculan los tiempos: la caché de transcripciones (conector) lo lleva en la clave */
const VERSION = 3;
const MODELO_VAD = 'ggml-silero-v5.1.2.bin';
const MODELOS = ['ggml-large-v3.bin', 'ggml-large-v3-q5_0.bin', 'ggml-large-v3-turbo.bin', 'ggml-medium.bin', 'ggml-small.bin']; // el primero que haya
const MODELOS_RAPIDOS = ['ggml-large-v3-turbo.bin', 'ggml-large-v3-turbo-q5_0.bin']; // modelo: "rapido" (borrador): el primero que haya
const COMO_INSTALAR_TURBO = 'Para tener el modelo rápido, descarga ggml-large-v3-turbo.bin (unos 1,6 GB, huggingface.co/ggerganov/whisper.cpp) y déjalo en herramientas\\whisper junto al modelo normal.';
/** qué ajuste de DTW lleva cada modelo: con el de otro, whisper-cli no arranca */
const dtwDe = m => { const n = path.basename(m).toLowerCase(); return /turbo/.test(n) ? 'large.v3.turbo' : (/ggml-(tiny|base|small|medium)/.exec(n) || [])[1] || 'large.v3'; };
/** cómo se consigue lo que falta: en Vortex Factory hay un botón; en Beagu Studio solo, un programa aparte */
const COMO = process.env.VORTEX ? 'Prepáralo en Pizarra › Ajustes › Programas que usa.' : 'Ejecuta instalar-whisper.ps1 (se descarga una vez).';
const EXE = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';
const dirWhisper = () => (process.env.BEAGU_WHISPER_DIR ? path.resolve(process.env.BEAGU_WHISPER_DIR) : path.join(__dirname, '..', 'herramientas', 'whisper'));

/* busca whisper-cli dentro de una carpeta (el zip lo deja en Release/) */
function buscarExe(base, prof = 3) {
  let ents; try { ents = fs.readdirSync(base, { withFileTypes: true }); } catch (e) { return null; }
  const f = ents.find(e => e.isFile() && e.name.toLowerCase() === EXE);
  if (f) return path.join(base, f.name);
  if (prof > 0) for (const d of ents.filter(e => e.isDirectory())) { const r = buscarExe(path.join(base, d.name), prof - 1); if (r) return r; }
  return null;
}
const hay = m => { try { return fs.statSync(m).size > 1e7; } catch (e) { return false; } };
/** `rapido`: el modelo turbo si está instalado (rapido: true); si no, el normal (rapido: false, y `turboFalta`). */
function instalado({ rapido = false } = {}) {
  const dir = dirWhisper();
  const turbo = rapido ? MODELOS_RAPIDOS.map(m => path.join(dir, m)).find(hay) || null : null;
  const modelo = turbo || (process.env.BEAGU_WHISPER_MODELO ? path.resolve(process.env.BEAGU_WHISPER_MODELO) : MODELOS.map(m => path.join(dir, m)).find(hay) || null);
  const vad = process.env.BEAGU_WHISPER_VAD ? path.resolve(process.env.BEAGU_WHISPER_VAD) : path.join(dir, MODELO_VAD);
  let vadOk = false; try { vadOk = fs.statSync(vad).size > 5e5; } catch (e) { /* no está */ }
  return { dir, modelo, rapido: !!turbo, ...(rapido && !turbo ? { turboFalta: true } : {}), vad: vadOk ? vad : null, cuda: buscarExe(path.join(dir, 'cuda')), cpu: buscarExe(path.join(dir, 'cpu')) };
}

/* si la tarjeta gráfica ya falló con este modelo (sin memoria, sin CUDA…), no se pierde un minuto intentándolo cada vez */
const fichGpu = () => path.join(dirWhisper(), 'gpu-fallo.json');
function gpuFallo(modelo) {
  try { const j = JSON.parse(fs.readFileSync(fichGpu(), 'utf8')); return j.modelo === path.basename(modelo) ? j : null; } catch (e) { return null; }
}
function recordarFalloGpu(modelo, motivo) { try { fs.writeFileSync(fichGpu(), JSON.stringify({ modelo: path.basename(modelo), motivo, fecha: new Date().toISOString() })); } catch (e) { /* carpeta de solo lectura */ } }

/** { listo, modelo, gpu: 'cuda' | 'cpu', gpuFallo?, motivo? } sin lanzar nada. `modelo: 'rapido'` pide el borrador con el modelo turbo:
 *  si no está instalado, usa el normal y lo cuenta en `aviso` (con cómo instalarlo). */
function estado(modelo = '') {
  const I = instalado({ rapido: modelo === 'rapido' });
  if (!I.modelo) return { listo: false, motivo: 'Falta el modelo de Whisper. ' + COMO };
  if (!I.cuda && !I.cpu) return { listo: false, motivo: 'Falta whisper.cpp. ' + COMO };
  const f = I.cuda && process.env.BEAGU_WHISPER_GPU !== '0' ? gpuFallo(I.modelo) : null;
  return { listo: true, modelo: path.basename(I.modelo).replace(/^ggml-|\.bin$/g, ''), ...(modelo === 'rapido' ? { rapido: I.rapido } : {}), ...(I.turboFalta ? { aviso: `No tienes el modelo rápido (turbo): se usa el normal. ${COMO_INSTALAR_TURBO}` } : {}), gpu: I.cuda && !(f && process.env.BEAGU_WHISPER_GPU !== '1') && process.env.BEAGU_WHISPER_GPU !== '0' ? 'cuda' : 'cpu', ...(I.vad ? {} : { vad: false, vadMotivo: 'Falta el detector de voz (Silero): ejecuta instalar-whisper.ps1 para que los subtítulos respeten los silencios.' }), ...(f ? { gpuFallo: f.motivo } : {}) };
}

/* ---------- vocabulario propio (F-14) ----------
   herramientas/whisper/vocabulario.txt (o BEAGU_WHISPER_DIR): una palabra o nombre por línea (tu nombre, el de un sitio…) que se pasa a
   whisper-cli --prompt para que acierte la grafía, y líneas «mal => bien» (mal => bien) que se aplican a las palabras después de transcribir.
   Las líneas con # son comentarios. Hay un ejemplo versionado en servidor/vocabulario.ejemplo.txt (se copia a herramientas/whisper/vocabulario.txt). */
const normPalabra = t => String(t).normalize('NFC').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
/** el texto de vocabulario.txt -> { terminos, correcciones: [{ de: [palabras normalizadas], a }], prompt, hash } (hash '' si está vacío) */
function leerVocabulario(txt) {
  const terminos = [], correcciones = [];
  for (const crudo of String(txt || '').replace(/^﻿/, '').split(/\r?\n/)) {
    const l = crudo.trim(); if (!l || l.startsWith('#')) continue;
    const m = /^(.+?)\s*(?:=>|->)\s*(.+)$/.exec(l);
    if (m) { const de = m[1].trim().split(/\s+/).map(normPalabra).filter(Boolean); if (de.length) correcciones.push({ de, a: m[2].trim() }); }
    else terminos.push(l);
  }
  correcciones.sort((a, b) => b.de.length - a.de.length); // la más larga primero
  const prompt = terminos.join(', ').slice(0, 500);
  const hash = terminos.length || correcciones.length ? crypto.createHash('sha1').update(JSON.stringify([terminos, correcciones])).digest('hex').slice(0, 8) : '';
  return { terminos, correcciones, prompt, hash };
}
/** el vocabulario del usuario (vacío si no hay herramientas/whisper/vocabulario.txt) */
function vocabulario() {
  let txt = ''; try { txt = fs.readFileSync(path.join(dirWhisper(), 'vocabulario.txt'), 'utf8'); } catch (e) { /* sin vocabulario */ }
  return leerVocabulario(txt);
}
/** aplica las correcciones a una lista de palabras { texto, desde, hasta }: una corrección de varias palabras las junta en una (del inicio de la primera al final de la última);
 *  la puntuación pegada a los extremos se conserva. No distingue mayúsculas al buscar; el reemplazo sale tal cual. */
function corregirPalabras(palabras, correcciones) {
  if (!correcciones || !correcciones.length) return palabras;
  const out = [];
  for (let i = 0; i < palabras.length;) {
    const c = correcciones.find(x => i + x.de.length <= palabras.length && x.de.every((t, j) => normPalabra(palabras[i + j].texto) === t));
    if (!c) { out.push(palabras[i++]); continue; }
    const p = palabras[i], u = palabras[i + c.de.length - 1];
    out.push({ ...p, texto: (/^[^\p{L}\p{N}]*/u.exec(p.texto) || [''])[0] + c.a + (/[^\p{L}\p{N}]*$/u.exec(u.texto) || [''])[0], hasta: u.hasta });
    i += c.de.length;
  }
  return out;
}

/* ---------- salida de Whisper -> palabras y frases ---------- */
const FIN_FRASE = /[.?!…]["”»)]*$/, PAUSA_FLOJA = /[,;:]["”»)]*$/;
const FLOJAS = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'y', 'o', 'u', 'e', 'que', 'con', 'por', 'para', 'sin', 'se', 'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'lo', 'le', 'les', 'me', 'te', 'ni', 'como', 'pero', 'si', 'no', 'más', 'muy', 'es', 'son', 'está']);
const r3 = v => Math.round(v * 1000) / 1000;
const ms = o => (typeof o === 'number' ? o : 0);
/** convierte el JSON completo de whisper-cli (-ojf) en { segmentos: [{ desde, hasta, texto, palabras: [{ texto, desde, hasta }] }] }; `base` = segundo donde empezaba el trozo.
 *  `mapa`: con --vad, whisper-cli deja los tiempos de cada palabra (no los del segmento) en el audio recortado, sin los silencios: esta función los devuelve al audio original. */
function leerSalida(json, base = 0, { mapa = null } = {}) {
  const mp = mapa || (x => x);
  const trans = (json && (json.transcription || json.segments)) || [];
  const segmentos = [];
  for (const seg of trans) {
    const off = seg.offsets || {}, s0 = ms(off.from) / 1000, s1 = ms(off.to) / 1000, palabras = [];
    for (const tk of seg.tokens || []) {
      const txt = String(tk.text ?? ''), o = tk.offsets || {};
      if (!txt || /^\[_[A-Za-z]+_?\d*\]$/.test(txt.trim()) || /^<\|.*\|>$/.test(txt.trim())) continue; // marcas internas ([_BEG_], [_TT_150]…)
      const ini = mp((typeof tk.t_dtw === 'number' && tk.t_dtw >= 0 ? tk.t_dtw * 10 : ms(o.from)) / 1000), fin = Math.max(ini, mp(ms(o.to) / 1000));
      const nueva = /^\s/.test(txt) || !palabras.length;
      if (nueva) { if (!txt.trim()) continue; palabras.push({ texto: txt.trim(), desde: ini, hasta: fin }); }
      else { const w = palabras[palabras.length - 1]; w.texto += txt; w.hasta = Math.max(w.hasta, fin); }
    }
    const texto = String(seg.text ?? palabras.map(w => w.texto).join(' ')).trim();
    if (!texto && !palabras.length) continue;
    // sin tiempos por palabra (el JSON no los trae): se reparten por el largo de cada palabra dentro del segmento, como hace el conector con un .srt
    const sinTiempos = !palabras.length || (s1 > s0 && palabras.every(w => w.desde === 0 && w.hasta === 0) && palabras.length > 1);
    if (sinTiempos && texto) {
      const ws = texto.split(/\s+/).filter(Boolean), total = ws.reduce((n, w) => n + w.length + 1, 0);
      let at = s0; palabras.length = 0;
      for (const w of ws) { const d = (s1 - s0) * (w.length + 1) / total; palabras.push({ texto: w, desde: at, hasta: at + d }); at += d; }
    }
    // sin símbolos sueltos: una palabra que es solo puntuación se pega a la anterior (o a la siguiente si es de apertura)
    const limpias = [];
    for (const w of palabras) {
      if (/^[\p{P}\p{S}]+$/u.test(w.texto)) {
        if (/^[¿¡([«"“]+$/.test(w.texto)) { limpias.push({ ...w, abre: true }); continue; }
        if (limpias.length) { const p = limpias[limpias.length - 1]; p.texto += w.texto; p.hasta = Math.max(p.hasta, w.hasta); continue; }
      }
      if (limpias.length && limpias[limpias.length - 1].abre) { const p = limpias.pop(); limpias.push({ texto: p.texto + w.texto, desde: p.desde, hasta: w.hasta }); continue; }
      limpias.push(w);
    }
    segmentos.push({ desde: base + s0, hasta: base + Math.max(s1, s0), texto, palabras: limpias.map(w => ({ texto: w.texto, desde: base + w.desde, hasta: base + w.hasta })) });
  }
  // tiempos coherentes en todo el texto: sin saltos atrás, ninguna palabra dura menos de 20 ms ni pisa a la siguiente
  const todas = segmentos.flatMap(s => s.palabras);
  for (let i = 0; i < todas.length; i++) {
    const w = todas[i], ant = todas[i - 1], sig = todas[i + 1];
    if (ant && w.desde < ant.desde) w.desde = ant.desde;
    if (sig && w.hasta > sig.desde && sig.desde >= w.desde + .02) w.hasta = sig.desde;
    if (w.hasta < w.desde + .02) w.hasta = w.desde + .02;
  }
  for (const s of segmentos) { s.desde = r3(s.desde); s.hasta = r3(Math.max(s.hasta, s.palabras.length ? s.palabras[s.palabras.length - 1].hasta : s.hasta)); for (const w of s.palabras) { w.desde = r3(w.desde); w.hasta = r3(w.hasta); } }
  return segmentos;
}

/* ---------- tiempos exactos: la voz manda ---------- */
/** Tabla de whisper-cli --vad (líneas «vad_segment_info: orig_start…») -> { voz: [[desde, hasta]], mapa(t), hay }.
 *  `voz` son los tramos con voz del audio original; `mapa` pasa un instante del audio recortado (sin silencios) al original. */
function leerVad(texto) {
  const tabla = [...String(texto).matchAll(/vad_segment_info:\s*orig_start:\s*([\d.]+),\s*orig_end:\s*([\d.]+),\s*vad_start:\s*([\d.]+),\s*vad_end:\s*([\d.]+)/g)].map(m => ({ os: +m[1], oe: +m[2], vs: +m[3], ve: +m[4] }));
  const mapa = t => {
    if (!tabla.length) return t;
    let k = 0; for (let i = 0; i < tabla.length; i++) if (tabla[i].vs <= t + 1e-9) k = i;
    const s = tabla[k], sig = tabla[k + 1];
    return Math.min(s.os + (t - s.vs), s.oe + .1, sig ? sig.os : Infinity); // en el hueco que whisper deja entre tramos no hay voz: no pasa del final del tramo
  };
  return { voz: tabla.map(s => [s.os, s.oe]), mapa, hay: tabla.length > 0 };
}

/** Energía del audio en tramos de 10 ms (dB) de un WAV de 16 bits y 16 kHz mono (lo que saca ffmpeg para Whisper). Vacío si no se puede leer. */
function energiaWav(archivo) {
  let b; try { b = fs.readFileSync(archivo); } catch (e) { return []; }
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return [];
  let p = 12, ini = -1, len = 0;
  while (p + 8 <= b.length) { const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4); if (id === 'data') { ini = p + 8; len = Math.min(n, b.length - ini); break; } p += 8 + n + (n & 1); }
  if (ini < 0) return [];
  const F = 160, n = Math.floor(len / 2 / F), db = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < F; k++) { const v = b.readInt16LE(ini + (i * F + k) * 2) / 32768; s += v * v; } db[i] = 10 * Math.log10(s / F + 1e-12); }
  return db;
}
/** Afina los tramos de voz del detector (el principio es exacto, pero el final llega entre 0,1 y 0,3 s tarde porque necesita oír 0,1 s de silencio)
 *  mirando la energía real del audio: cada tramo empieza donde sube de verdad y acaba donde baja a la del ruido de fondo (suelo medido en los huecos de al lado). */
function refinarVoz(voz, db) {
  if (!db.length || !voz.length) return voz;
  const FR = .01, at = t => Math.max(0, Math.min(db.length - 1, Math.round(t / FR)));
  const pct = (xs, q) => { const s = [...xs].sort((a, c) => a - c); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  return voz.map(([a, b], i) => {
    const prev = voz[i - 1], next = voz[i + 1];
    const dentro = []; for (let k = at(a); k <= at(b); k++) dentro.push(db[k]);
    if (dentro.length < 8) return [a, b];
    const nivel = pct(dentro, .9);
    const suelo = []; // el ruido de fondo de los huecos de al lado (hasta 0,5 s a cada lado)
    for (let k = at(Math.max(prev ? prev[1] : 0, a - .5)); k < at(a) - 3; k++) suelo.push(db[k]);
    for (let k = at(b) + 3; k < at(Math.min(next ? next[0] : Infinity, b + .5)); k++) suelo.push(db[k]);
    if (suelo.length < 8) return [a, b]; // sin hueco de referencia (tramos pegados): se queda como está
    const T = Math.max(pct(suelo, .5) + 7, nivel - 24); // por encima = voz
    let d = a, h = b;
    for (let k = at(a - .05); k <= Math.min(at(b), at(a) + 35); k++) if (db[k] > T) { d = Math.max(a - .05, k * FR - .03); break; } // principio: solo se afina hacia dentro 0,35 s
    for (let k = at(b + .05); k >= Math.max(at(a), at(b) - 50); k--) if (db[k] > T) { h = Math.min(b, k * FR + .05); break; } // final: como mucho 0,5 s antes; 0,05 s de cola
    return h - d >= Math.max(.12, (b - a) * .5) ? [Math.round(d * 1000) / 1000, Math.round(h * 1000) / 1000] : [a, b];
  });
}

const MIN_PALABRA = .04, TOPE_FIN = .15;
const pesoPalabra = w => Math.max(2, String(w.texto).replace(/[^\p{L}\p{N}]/gu, '').length);
/** Ajusta el instante de cada palabra a la voz real: ninguna empieza en un silencio ni sigue sonando después de que la voz acabe.
 *  `voz`: tramos [[desde, hasta]] con voz (VAD). Sin ellos, solo se aseguran tiempos coherentes. Devuelve palabras nuevas (no toca las de entrada). */
function ajustarAVoz(palabras, voz) {
  const ws = palabras.map(w => ({ ...w }));
  const sp = (voz || []).map(([d, h]) => ({ d, h })).filter(s => s.h > s.d).sort((a, b) => a.d - b.d);
  const uni = []; for (const s of sp) { const u = uni[uni.length - 1]; if (u && s.d - u.h < .05) u.h = Math.max(u.h, s.h); else uni.push({ ...s }); }
  if (!uni.length) {
    for (let i = 0; i < ws.length; i++) { const w = ws[i], ant = ws[i - 1], sig = ws[i + 1]; if (ant && w.desde < ant.desde) w.desde = ant.desde; w.hasta = Math.max(w.desde + MIN_PALABRA, sig ? Math.min(w.hasta, Math.max(sig.desde, w.desde + MIN_PALABRA)) : w.hasta); }
    return ws;
  }
  // 1) cada palabra a un tramo de voz: el que contiene su inicio; si cae en un silencio, el más cercano (el siguiente salvo que el anterior esté mucho más cerca)
  for (const w of ws) {
    const s = w.desde, i = uni.findIndex(u => s >= u.d - .02 && s <= u.h);
    if (i >= 0) { w.k = i; w.desde = Math.max(s, uni[i].d); continue; }
    const sig = uni.findIndex(u => u.d > s), ant = sig < 0 ? uni.length - 1 : sig - 1;
    const dSig = sig >= 0 ? uni[sig].d - s : Infinity, dAnt = ant >= 0 ? s - uni[ant].h : Infinity;
    if (dSig <= dAnt * 1.5 + .1) { w.k = sig; w.desde = uni[sig].d; }
    else { w.k = ant; w.desde = Math.max(uni[ant].d, uni[ant].h - Math.min(pesoPalabra(w) * .07, uni[ant].h - uni[ant].d)); }
  }
  for (let i = 1; i < ws.length; i++) { // el orden manda: ni un salto atrás en el tiempo ni en los tramos
    if (ws[i].k < ws[i - 1].k) { ws[i].k = ws[i - 1].k; ws[i].desde = Math.max(ws[i].desde, ws[i - 1].desde); }
    if (ws[i].k === ws[i - 1].k && ws[i].desde < ws[i - 1].desde) ws[i].desde = ws[i - 1].desde;
    if (ws[i].k > ws[i - 1].k && ws[i].desde < uni[ws[i].k].d) ws[i].desde = uni[ws[i].k].d;
  }
  // 2) dentro de cada tramo: la primera palabra empieza cuando empieza la voz (el DTW suele llegar algo tarde) y cada una acaba donde empieza la siguiente; la última, donde acaba la voz
  const porTramo = new Map(); ws.forEach(w => { if (!porTramo.has(w.k)) porTramo.set(w.k, []); porTramo.get(w.k).push(w); });
  for (const [k, g] of porTramo) {
    const u = uni[k];
    if (g[0].desde - u.d < .45) g[0].desde = u.d;
    for (let i = 0; i < g.length; i++) g[i].hasta = i < g.length - 1 ? g[i + 1].desde : u.h;
    // palabras amontonadas en el mismo instante (el DTW las pega): se reparten por su largo hasta la siguiente que tiene su sitio
    for (let a = 0; a < g.length;) {
      let b = a + 1; while (b < g.length && g[b].desde - g[b - 1].desde < MIN_PALABRA) b++;
      if (b - a > 1) {
        const fin = b < g.length ? g[b].desde : u.h, total = g.slice(a, b).reduce((n, w) => n + pesoPalabra(w), 0), ini = g[a].desde;
        let at = ini;
        for (let i = a; i < b; i++) { const d = Math.max(MIN_PALABRA, (fin - ini) * pesoPalabra(g[i]) / total); g[i].desde = Math.min(at, Math.max(ini, fin - MIN_PALABRA)); at += d; g[i].hasta = i === b - 1 ? fin : Math.min(fin, Math.max(at, g[i].desde + MIN_PALABRA)); }
      }
      a = b;
    }
    for (const w of g) w.hasta = Math.min(Math.max(w.hasta, w.desde + MIN_PALABRA), Math.max(u.h, w.desde + MIN_PALABRA));
  }
  return ws.map(({ k, ...w }) => ({ ...w, desde: r3(w.desde), hasta: r3(w.hasta) }));
}

/** parte las palabras en frases cortas, como los subtítulos hechos a mano: en la puntuación y en las pausas reales (un hueco de `pausa` s o más
 *  corta siempre: en ese hueco no hay subtítulo), sin pasar de `maxPalabras` ni `maxCaracteres`; no deja una frase acabada en «de», «la», «que»…
 *  Cada frase acaba cuando acaba su última palabra (+ `margen`, nunca más de 0,15 s; si la siguiente sigue sin pausa, enlaza con ella). */
function frasesCortas(palabras, { maxPalabras = 7, maxCaracteres = 42, pausa = .3, margen = .1 } = {}) {
  const out = []; let cur = [];
  const cierra = n => { const g = cur.splice(0, n ?? cur.length); if (g.length) out.push(g); };
  const largo = ws => ws.map(w => w.texto).join(' ').length;
  palabras.forEach((w, i) => {
    cur.push(w);
    const sig = palabras[i + 1], hueco = sig ? sig.desde - w.hasta : Infinity;
    const lleno = sig && (cur.length + 1 > maxPalabras || largo([...cur, sig]) > maxCaracteres);
    if (hueco >= pausa) return cierra(); // pausa real: aquí no hay subtítulo
    if (FIN_FRASE.test(w.texto) && cur.length >= 2) return cierra();
    if (lleno) {
      // se corta en la última coma si hay una; si no, antes de la palabra floja que cerraría la frase
      let n = cur.length; const coma = cur.map((x, k) => (PAUSA_FLOJA.test(x.texto) ? k + 1 : 0)).filter(Boolean).pop();
      if (coma && coma >= 2) n = coma; else while (n > 2 && FLOJAS.has(cur[n - 1].texto.toLowerCase().replace(/[^\p{L}]/gu, ''))) n--;
      return cierra(n);
    }
    if (PAUSA_FLOJA.test(w.texto) && cur.length >= 3 && largo(cur) >= 14) return cierra();
  });
  cierra();
  // una frase de una palabra se junta con la vecina más cercana si no hay una pausa real entre las dos y cabe
  for (let i = 0; i < out.length; i++) {
    if (out[i].length !== 1) continue;
    const prev = out[i - 1], next = out[i + 1], hP = prev ? out[i][0].desde - prev[prev.length - 1].hasta : Infinity, hN = next ? next[0].desde - out[i][0].hasta : Infinity;
    const cabe = g => g.length < maxPalabras && largo([...g, out[i][0]]) <= maxCaracteres;
    if (next && hN <= hP && hN < pausa && cabe(next)) { next.unshift(...out.splice(i, 1)[0]); i--; }
    else if (prev && hP < pausa && cabe(prev)) { prev.push(...out.splice(i, 1)[0]); i--; }
  }
  const fr = out.map(g => ({ desde: r3(g[0].desde), hasta: r3(g[g.length - 1].hasta), texto: g.map(w => w.texto).join(' '), palabras: g }));
  const m = Math.min(Math.max(0, margen), TOPE_FIN);
  fr.forEach((f, i) => { const sig = fr[i + 1]; f.hasta = r3(sig && sig.desde - f.hasta < pausa ? Math.max(f.hasta, Math.min(f.hasta + m, sig.desde)) : f.hasta + m); });
  return fr;
}

const hms = (s, sep = ',') => { const t = Math.max(0, Math.round(s * 1000)), h = Math.floor(t / 3600000), m = Math.floor(t % 3600000 / 60000), x = Math.floor(t % 60000 / 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}${sep}${String(t % 1000).padStart(3, '0')}`; };
const aSrt = frases => frases.map((f, i) => `${i + 1}\n${hms(f.desde)} --> ${hms(f.hasta)}\n${f.texto}\n`).join('\n');

/* ---------- lanzar whisper-cli ---------- */
const FALLO_MEMORIA = /out of memory|failed to allocate|cudaMalloc failed|unable to allocate|ggml_backend_cuda_buffer_type_alloc_buffer|CUDA error|cublas|failed to initialize whisper context|no CUDA-capable|failed to load CUDA/i;
function lanzar(exe, args, { signal, onProgreso, cwd = path.dirname(exe) }) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { cwd, windowsHide: true });
    let err = '', resto = '', vad = '', linea = '';
    const mira = d => {
      const t = d.toString('utf8'); err = (err + t).slice(-20000); resto = (resto + t).slice(-200);
      linea += t; const ls = linea.split(/\r?\n/); linea = ls.pop().slice(-400); // la tabla del VAD sale al principio y el resto de la salida es larga: se guarda aparte
      for (const l of ls) if (l.includes('vad_segment_info')) vad += l + '\n';
      const m = [...resto.matchAll(/progress\s*=\s*(\d+)\s*%/g)].pop(); if (m) { onProgreso(Math.min(1, +m[1] / 100)); resto = ''; }
    };
    p.stderr.on('data', mira); p.stdout.on('data', mira);
    const abort = () => { try { p.kill(); } catch (e) { /* ya acabó */ } };
    if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
    p.on('error', reject);
    p.on('close', code => { if (signal) signal.removeEventListener('abort', abort); resolve({ code, err, vad, cancelado: !!(signal && signal.aborted) }); });
  });
}
/** el aparato que usó (de lo que cuenta whisper-cli al arrancar) */
function dispositivo(err, gpu) {
  const m = /Device 0: ([^,\n]+)/.exec(err) || /using ([A-Za-z0-9_]+) backend/.exec(err);
  return gpu ? `GPU (${m ? m[1].trim() : 'CUDA'})` : 'CPU';
}

/** Transcribe un vídeo o audio. Devuelve { idioma, modelo, dispositivo, segundosDeProceso, duracion, segmentos, frases }.
 *  opciones: { desde, hasta (segundos del archivo), idioma ('es'), onProgreso(0..1, texto), signal, gpu (false: solo CPU), vad (false: sin detector de voz), dtw (false: sin DTW), frases: opciones de frasesCortas }.
 *  `voz`: tramos con voz [[desde, hasta]] en segundos del archivo (vacío si no se pudo usar el detector de voz). */
async function transcribir(archivo, { desde = 0, hasta = 0, idioma = 'es', onProgreso = () => {}, signal = null, gpu = true, dtw = process.env.BEAGU_WHISPER_DTW !== '0', vad: usarVad = process.env.BEAGU_WHISPER_VAD_OFF !== '1', frases: fr = {}, modelo: pideModelo = '' } = {}) {
  const I = instalado({ rapido: pideModelo === 'rapido' }), voc = vocabulario();
  const est = estado(pideModelo); if (!est.listo) throw new Error(est.motivo);
  if (!fs.existsSync(archivo)) throw new Error(`No existe «${archivo}».`);
  const t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-whisper-'));
  try {
    onProgreso(0, 'Sacando el sonido…');
    const info = await ff.sondear(archivo);
    if (!info.audio) throw new Error('Ese archivo no tiene sonido que transcribir.');
    const fin = hasta > desde ? Math.min(hasta, info.dur) : 0, ini = Math.max(0, desde);
    const wav = path.join(tmp, 'audio.wav'), base = path.join(tmp, 'salida');
    await ff.extraerWav(archivo, wav, { desde: ini, hasta: fin, dur: info.dur, signal, onProgreso: p => onProgreso(p * .04, 'Sacando el sonido…') });
    const hilos = Math.max(4, Math.floor(os.cpus().length / 2));
    const comun = ['-m', I.modelo, '-f', wav, '-l', idioma, '-ojf', '-of', base, '-pp', '-t', String(hilos), '-bs', '5', '-bo', '5', '-sns', '-ml', '200', '-sow' /* -ml activa los tiempos por palabra; 200 = sin cortar frases normales, y -sow no corta palabras */,
      ...(voc.prompt ? ['--prompt', voc.prompt] : []), ...(dtw ? ['-dtw', dtwDe(I.modelo), '-nfa' /* el DTW no funciona con la atención rápida (flash) */] : []), ...(usarVad && I.vad ? ['--vad', '-vm', I.vad] : [])];
    const intentos = [];
    if (gpu && est.gpu === 'cuda' && I.cuda) intentos.push({ exe: I.cuda, gpu: true });
    intentos.push(I.cpu ? { exe: I.cpu, gpu: false } : { exe: I.cuda, gpu: false, extra: ['-ng'] }); // sin build de CPU: la de CUDA con -ng
    let r, usado;
    for (const it of intentos) {
      try { fs.rmSync(base + '.json', { force: true }); } catch (e) { /* no estaba */ }
      onProgreso(.04, it.gpu ? 'Transcribiendo con la tarjeta gráfica…' : 'Transcribiendo con el procesador…');
      const o = sinTildes(tmp, dirWhisper(), [...comun, ...(it.extra || [])], path.dirname(it.exe));
      try { r = await lanzar(it.exe, o.args, { signal, cwd: o.cwd, onProgreso: p => onProgreso(.04 + p * .95, it.gpu ? 'Transcribiendo con la tarjeta gráfica…' : 'Transcribiendo con el procesador…') }); } finally { o.limpia(); }
      if (r.cancelado) throw Object.assign(new Error('Cancelado.'), { cancelado: true });
      usado = it;
      if (r.code === 0 && fs.existsSync(base + '.json')) break;
      if (it.gpu) { recordarFalloGpu(I.modelo, FALLO_MEMORIA.test(r.err) ? 'no cabe en la memoria de la tarjeta gráfica o no hay CUDA' : `falló con código ${r.code}`); continue; } // sigue con la CPU
      throw new Error(`Whisper ha fallado (código ${r.code}).\n` + r.err.trim().split(/\r?\n/).slice(-6).join('\n'));
    }
    let json; try { json = JSON.parse(fs.readFileSync(base + '.json', 'utf8')); } catch (e) { throw new Error('No se ha podido leer lo que ha escrito Whisper.'); }
    // con el detector de voz, los tiempos de las palabras vienen del audio sin silencios: se devuelven al original y se ajustan a la voz
    const v = leerVad(r.vad), voz = v.hay ? refinarVoz(v.voz, energiaWav(wav)).map(([a, b]) => [r3(ini + a), r3(ini + b)]) : [];
    const segmentos = leerSalida(json, ini, { mapa: v.hay ? t => v.mapa(t) : null });
    const ajustadas = ajustarAVoz(segmentos.flatMap(s => s.palabras), voz);
    let k = 0; for (const s of segmentos) { s.palabras = ajustadas.slice(k, k += s.palabras.length); if (s.palabras.length) { s.desde = Math.min(s.desde, s.palabras[0].desde); s.hasta = Math.max(s.hasta, s.palabras[s.palabras.length - 1].hasta); } }
    if (voc.correcciones.length) for (const s of segmentos) { const antes = s.palabras.map(w => w.texto).join(' '); s.palabras = corregirPalabras(s.palabras, voc.correcciones); const ahora = s.palabras.map(w => w.texto).join(' '); if (ahora !== antes) s.texto = ahora; }
    const palabras = segmentos.flatMap(s => s.palabras);
    onProgreso(1, 'Listo');
    return { version: VERSION, idioma: (json.result && json.result.language) || idioma, modelo: est.modelo, dispositivo: dispositivo(r.err, usado.gpu), segundosDeProceso: Math.round((Date.now() - t0) / 1000), duracion: r3((fin || info.dur) - ini), desde: ini,
      tiempos: { dtw: !!dtw, vad: v.hay }, ...(voc.hash ? { vocabulario: voc.hash } : {}), voz, segmentos, frases: frasesCortas(palabras, fr) };
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ya no estaba */ } }
}

module.exports = { dtwDe, VERSION, MODELOS_RAPIDOS, COMO_INSTALAR_TURBO, leerVocabulario, vocabulario, corregirPalabras, estado, instalado, transcribir, leerSalida, leerVad, refinarVoz, energiaWav, ajustarAVoz, frasesCortas, aSrt, dirWhisper };

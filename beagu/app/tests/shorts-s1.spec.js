// Mejora V.3 · S1: el modelo, el conector y la app aceptan capas video/audio y la lista `media` (archivos de app/medios).
// El vídeo de la prueba se genera por código con el exportador de la app (MP4 con VP9 y un pitido al empezar cada segundo)
// y se sirve desde la dirección medios/… de la página: no hay ningún archivo de vídeo en el repositorio.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);

const MEDIA = [{ id: 'final', kind: 'video', name: 'final.mp4', file: 'medios/final-s1.mp4', w: 320, h: 180, dur: 4 }];

test.describe('conector', () => {
  let dir;
  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-s1-'));
    fs.mkdirSync(path.join(dir, 'app', 'medios'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
    fs.writeFileSync(path.join(dir, 'app', 'medios', 'final-s1.mp4'), Buffer.from('no-es-un-video-de-verdad'));
    process.env.BEAGU_STUDIO_DIR = dir;
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
  const inbox = () => { const d = path.join(dir, 'app', 'inbox'); return fs.readdirSync(d).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))); };

  test('crear_animacion acepta vídeo y audio con su media, la ruta medios/… y rechaza lo que no vale', () => {
    const c = C();
    const par = { type: 'video', src: 'final', start: 0, dur: 2, from: 1, link: 'a', pista: 'V1', zoom: 1.4, ox: -0.5, fondoBorroso: true, tapar: [[0.1, 0.1, 0.2, 0.1]] };
    const ok = c.callTool('crear_animacion', { nombre: 'Con vídeo', escena: { aspect: '9:16', media: MEDIA, layers: [par, { type: 'audio', src: 'final', start: 0, dur: 2, from: 1, link: 'a', pista: 'A1', vol: 0.8 }] } });
    expect(ok).toContain('Hecho'); expect(ok).not.toMatch(/no existe/i);
    const sc = inbox()[0].escena;
    expect(sc.media).toHaveLength(1); expect(sc.layers.map(l => l.type)).toEqual(['video', 'audio']);
    // la ruta medios/… se registra sola como medio y la capa pasa a apuntar a su id
    c.callTool('crear_animacion', { nombre: 'Por ruta', escena: { layers: [{ type: 'video', src: 'medios/final-s1.mp4', dur: 2 }] } });
    const por = inbox().find(x => x.nombre === 'Por ruta').escena;
    expect(por.media).toHaveLength(1); expect(por.media[0]).toMatchObject({ kind: 'video', file: 'medios/final-s1.mp4' }); expect(por.layers[0].src).toBe(por.media[0].id);
    const err = (esc, txt) => expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: esc })).toThrow(txt);
    err({ layers: [{ type: 'video', src: 'otro', start: 0, dur: 2 }], media: MEDIA }, 'no está en «media»');
    err({ layers: [{ type: 'video', dur: 2 }] }, 'necesita «src»');
    err({ layers: [{ type: 'video', src: 'x' }], media: [{ id: 'x', kind: 'video', file: 'medios/no-existe.mp4' }] }, 'no existe el archivo');
    err({ layers: [{ type: 'video', src: 'x' }], media: [{ id: 'x', kind: 'video', file: '../../secreto.mp4' }] }, '«file» tiene que ser');
    err({ layers: [{ type: 'video', src: 'a1' }], media: [{ id: 'a1', kind: 'audio', file: 'medios/final-s1.mp4' }] }, 'es un audio');
    err({ layers: [{ type: 'video', src: 'final', pista: 'A1' }], media: MEDIA }, '«pista» debe ser «V1»');
    err({ layers: [{ type: 'audio', src: 'final', pista: 'V1' }], media: MEDIA }, 'debe ser «A1»');
    err({ layers: [{ type: 'video', src: 'final', tapar: [[1, 2]] }], media: MEDIA }, '«tapar» tiene que ser');
    expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena: { layers: [{ type: 'video', src: 'final' }] } })).toThrow('solo existe en animaciones');
  });

  test('los campos de vídeo no salen como «no existe» y los que sobran sí; editar_animacion lleva media y capas video/audio', () => {
    const c = C();
    const r = c.callTool('crear_animacion', { nombre: 'Avisos', escena: { media: MEDIA, layers: [{ type: 'video', src: 'final', dur: 2, flip: true, from: 1, zoom: 1.2 }] } });
    expect(r).toMatch(/«flip» no existe en una capa video/); expect(r).not.toMatch(/«zoom»|«from»|«src»/);
    const e = c.callTool('editar_animacion', { nombre: 'Avisos', media: [{ id: 'b', kind: 'audio', file: 'medios/final-s1.mp4' }], capas: [{ capa: 0, zoom: 1.5, dur: 3 }], nuevas: [{ type: 'audio', src: 'b', start: 0, dur: 2, pista: 'A1' }] });
    expect(e).toContain('Orden enviada');
    const orden = inbox().find(x => x.tipo === 'editar');
    expect(orden.cambios.media).toHaveLength(1); expect(orden.cambios.nuevas[0].src).toBe('b');
    expect(() => c.callTool('editar_animacion', { nombre: 'Avisos', media: [{ id: 'b', kind: 'audio', file: 'medios/no-esta.mp4' }], capas: [{ capa: 0, vol: 1 }] })).toThrow('no existe el archivo');
    expect(c.callTool('guia_beagu_studio', { seccion: 'capas' })).toContain('VIDEO y AUDIO');
  });
});

test('normalizeScene y applyEdits: capas video/audio con media, tramo, encuadre, vínculo y pista', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { normalizeScene } = window.__CS, { applyEdits } = await import('/src/model/scene.js');
    const media = [{ id: 'final', kind: 'video', name: 'final.mp4', file: 'medios/final-s1.mp4', w: 1920, h: 1080, dur: 600 }, { id: 'malo', kind: 'video', file: '../fuera.mp4' }, { id: 'sin', kind: 'video' }, { id: 'foto', kind: 'image', file: 'medios/a.png' }];
    const sc = normalizeScene({ aspect: '9:16', media, layers: [
      { type: 'video', src: 'final', start: 0, dur: 6.5, from: 312.4, zoom: 1.3, ox: -0.4, oy: 3, vol: 0.8, link: 'a', pista: 'V1', fondoBorroso: true, tapar: [[0.1, 0.2, 0.3, 0.4], [1, 2], ['x', 0, 0, 0], [0, 0, 5, 0.5]] },
      { type: 'audio', src: 'final', start: 0, dur: 6.5, from: 312.4, vol: 1.2, link: 'a', pista: 'A1', muted: true },
      { type: 'video', src: 'final', start: 6.5, end: 9, pista: 'V1' },
      { type: 'video', src: 'no-esta', start: 0, dur: 1 }, { type: 'audio', src: 'malo' }, { type: 'text', text: 'HOLA', pista: 'V2', start: 1, end: 3 },
    ] }, 'motion');
    const [V, A, V2, T] = sc.layers, nombre = L => sc.tracks.find(t => t.id === L.track).name;
    const ed = applyEdits(sc, { media: [{ id: 'm2', kind: 'audio', name: 'voz', file: 'medios/voz.m4a', dur: 30 }],
      capas: [{ capa: 0, zoom: 2, dur: 3, ox: 0.5, tapar: [[0, 0, 0.5, 0.5]] }, { capa: 1, vol: 0.5, from: 320 }],
      nuevas: [{ type: 'audio', src: 'm2', start: 1, dur: 4, pista: 'A2' }, { type: 'video', src: 'no-esta' }] }, 'motion');
    const E = ed.doc.layers;
    return {
      media: sc.media, aspect: sc.aspect, dur: sc.dur, n: sc.layers.length,
      V: { src: V.src, start: V.start, end: V.end, from: V.from, frame: V.frame, w: V.w, fh: V.fh, zoom: V.zoom, ox: V.ox, oy: V.oy, vol: V.vol, link: V.link, silent: V.silent, ph: V.ph, file: V.file, inAnim: V.inAnim, fondoBorroso: V.fondoBorroso, tapar: V.tapar, pista: V.pista, pistaV: nombre(V) },
      A: { src: A.src, from: A.from, end: A.end, vol: A.vol, link: A.link, muted: A.muted, pistaA: nombre(A) }, V2: { start: V2.start, end: V2.end, link: V2.link, silent: V2.silent, silentUndefined: V2.silent === undefined, pista: nombre(V2) }, T: nombre(T),
      editV: { zoom: E[0].zoom, end: E[0].end, ox: E[0].ox, tapar: E[0].tapar }, editA: { vol: E[1].vol, from: E[1].from }, editMedia: ed.doc.media.map(m => m.id), nuevoA: E.filter(l => l.type === 'audio').map(l => ({ src: l.src, pista: ed.doc.tracks.find(t => t.id === l.track).name })), avisos: ed.avisos,
    };
  });
  expect(r.media.map(m => m.id)).toEqual(['final']); // sin archivo válido en medios/ no hay medio
  expect(r.media[0]).toMatchObject({ kind: 'video', file: 'medios/final-s1.mp4', w: 1920, h: 1080, dur: 600 });
  expect(r.aspect).toBe('9:16'); expect(r.n).toBe(4); // la capa con un medio que no existe se descarta
  expect(r.dur).toBeCloseTo(9, 0);
  expect(r.V).toMatchObject({ src: 'final', start: 0, from: 312.4, frame: true, w: 1080, fh: 1920, zoom: 1.3, ox: -0.4, oy: 1, vol: 0.8, link: 'a', silent: true, inAnim: 'none', fondoBorroso: true, pistaV: 'V1' });
  expect(r.V.end).toBeCloseTo(6.5); expect(r.V.ph).toBeCloseTo(0.5625); expect(r.V.file).toBe('final.mp4');
  expect(r.V.tapar).toEqual([[0.1, 0.2, 0.3, 0.4], [0, 0, 1, 0.5]]); expect(r.V.pista).toBeUndefined();
  expect(r.A).toMatchObject({ src: 'final', from: 312.4, vol: 1.2, link: 'a', muted: true, pistaA: 'A1' }); expect(r.A.end).toBeCloseTo(6.5);
  expect(r.V2).toMatchObject({ start: 6.5, end: 9, pista: 'V1', silentUndefined: true }); expect(r.V2.link).toBeUndefined(); expect(r.T).toBe('V2');
  expect(r.editV).toMatchObject({ zoom: 2, ox: 0.5, tapar: [[0, 0, 0.5, 0.5]] }); expect(r.editV.end).toBeCloseTo(3);
  expect(r.editA).toMatchObject({ vol: 0.5, from: 320 });
  expect(r.editMedia).toEqual(['final', 'm2']); expect(r.nuevoA).toEqual(expect.arrayContaining([{ src: 'm2', pista: 'A2' }]));
  expect(r.avisos.some(a => a.includes('no-esta'))).toBe(true);
});

test('app: una escena con vídeo y audio vinculados desde el conector se ve y suena al abrirla', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  // el vídeo de prueba: 4 s, cada segundo de un color (rojo, verde, azul, amarillo) y un pitido al empezar cada segundo
  const b64 = await page.evaluate(async () => {
    const E = await import('/src/services/export.js'); const out = []; E.setDownloads({ async save({ data }) { out.push(data); return { status: 'saved' }; } });
    const COL = [[238, 51, 51], [51, 170, 51], [51, 51, 238], [238, 238, 51]];
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const c = cv.getContext('2d');
    const renderAt = t => { const [r, g, b] = COL[Math.floor(t + 1e-6) % 4]; c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(0, 0, 320, 180); };
    const audio = async () => { const sr = 48000, oc = new OfflineAudioContext(2, sr * 4, sr), b = oc.createBuffer(1, sr * 4, sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (t % 1) < .1 ? Math.sin(t * 2 * Math.PI * 440) * .8 : 0; } const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start(); return oc.startRendering(); };
    await E.exportVideo({ canvas: cv, renderAt, duration: 4, fps: 30, filename: 'fuente', onStatus: () => {}, onProgress: () => {}, audio });
    const buf = new Uint8Array(await out[0].arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192)); return btoa(s);
  });
  const bytes = Buffer.from(b64, 'base64');
  // el sonido: un tono continuo grabado en la página (el Chromium de las pruebas no decodifica el Opus dentro de un MP4; Brave y Chrome sí)
  const tono = Buffer.from(await page.evaluate(async () => {
    const ac = new AudioContext(), osc = ac.createOscillator(), dst = ac.createMediaStreamDestination(); osc.connect(dst); osc.start();
    const rec = new MediaRecorder(dst.stream, { mimeType: 'audio/webm;codecs=opus' }), parts = []; rec.ondataavailable = e => parts.push(e.data); rec.start(100);
    await new Promise(res => setTimeout(res, 2500)); rec.stop(); await new Promise(res => { rec.onstop = res; }); osc.stop();
    const buf = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192)); return btoa(s);
  }), 'base64');
  await page.route('**/medios/tono-s1.weba', route => route.fulfill({ status: 200, body: tono, headers: { 'content-type': 'audio/webm' } }));
  // la dirección medios/… de la página (con soporte de Range, como el servidor de la app)
  await page.route('**/medios/final-s1.mp4', route => {
    const h = route.request().headers()['range'], m = h && /bytes=(\d+)-(\d*)/.exec(h);
    if (!m) return route.fulfill({ status: 200, body: bytes, headers: { 'content-type': 'video/mp4', 'accept-ranges': 'bytes' } });
    const a = +m[1], z = m[2] ? Math.min(+m[2], bytes.length - 1) : bytes.length - 1;
    return route.fulfill({ status: 206, body: bytes.subarray(a, z + 1), headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${a}-${z}/${bytes.length}`, 'accept-ranges': 'bytes' } });
  });
  const r = await page.evaluate(async media => {
    media = [...media, { id: 'tono', kind: 'audio', name: 'tono', file: 'medios/tono-s1.weba', dur: 2.5 }];
    const { normalizeScene } = window.__CS, ed = window.__CS.MODS.motion, { mixDoc, prepareVideos } = await import('/src/services/media.js');
    const doc = normalizeScene({ aspect: '9:16', bg: 'solido', bgColor: '#000000', media, layers: [
      { type: 'video', src: 'final', start: 0, dur: 2, from: 1, link: 'a', silent: true, pista: 'V1' },
      { type: 'audio', src: 'tono', start: 0, dur: 2, link: 'a', pista: 'A1' }] }, 'motion');
    await ed.newProject(doc, 'Con vídeo del conector'); ed.T.setPlaying(false);
    const color = async t => {
      ed.T.t = t; const cv = document.createElement('canvas'); cv.width = 54; cv.height = 96; const c = cv.getContext('2d'); c.scale(54 / ed.DW, 96 / ed.DH);
      await prepareVideos(ed.doc, t); ed.renderDoc(c, t, false, ed.doc); return [...c.getImageData(27, 48, 1, 1).data].slice(0, 3);
    };
    const colores = [await color(0.5), await color(1.5)];
    const buf = await mixDoc(ed.doc, 2), ch = buf ? buf.getChannelData(0) : null; let pico = 0; if (ch) for (let i = 0; i < ch.length; i++) pico = Math.max(pico, Math.abs(ch[i]));
    const A = ed.doc.layers.find(l => l.type === 'audio'); A.muted = true; const mudo = await mixDoc(ed.doc, 2);
    return { colores, pico, mudo: mudo === null, silent: ed.doc.layers.find(l => l.type === 'video').silent, media: ed.doc.media, size: [ed.DW, ed.DH] };
  }, MEDIA);
  expect(r.size).toEqual([1080, 1920]);
  const cerca = (px, q) => px.every((v, i) => Math.abs(v - q[i]) < 40);
  expect(cerca(r.colores[0], [51, 170, 51])).toBe(true); // from=1: al empezar se ve el segundo 1 del archivo (verde)…
  expect(cerca(r.colores[1], [51, 51, 238])).toBe(true); // …y 1 s después, el segundo 2 (azul)
  expect(r.pico).toBeGreaterThan(0.1); // suena, por la capa de audio vinculada (el vídeo va en silencio)
  expect(r.silent).toBe(true); expect(r.mudo).toBe(true);
});

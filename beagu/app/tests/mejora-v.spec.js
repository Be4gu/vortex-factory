// Mejora V.1 del plan de mejora: medios del proyecto (fotos, vídeos y audios) y capas de vídeo y de audio.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

/* Prepara en la página un vídeo de prueba (MP4 con VP9 y sonido, hecho con el propio exportador de la app:
   el Chromium de Playwright no trae H.264). Cada segundo es de un color y hay un pitido al empezar cada segundo. */
async function prepararVideo(page) {
  await page.evaluate(async () => {
    const E = await import('/src/services/export.js');
    window.__descargas = [];
    E.setDownloads({ async save({ filename, data }) { window.__descargas.push({ filename, data }); return { status: 'saved' }; } });
    window.__COLORES = [[238, 51, 51], [51, 170, 51], [51, 51, 238], [238, 238, 51], [238, 51, 238], [51, 238, 238]];
    window.__hazVideo = async (secs = 4, nombre = 'ruta.mp4') => {
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const c = cv.getContext('2d');
      const renderAt = t => { const [r, g, b] = window.__COLORES[Math.floor(t + 1e-6) % 6]; c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(0, 0, 320, 180); };
      const audio = async () => {
        const sr = 48000, oc = new OfflineAudioContext(2, sr * secs, sr), b = oc.createBuffer(1, sr * secs, sr), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (t % 1) < .1 ? Math.sin(t * 2 * Math.PI * 440) * .8 : 0; }
        const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start(); return oc.startRendering();
      };
      window.__descargas.length = 0;
      await E.exportVideo({ canvas: cv, renderAt, duration: secs, fps: 30, filename: 'fuente', onStatus: () => {}, onProgress: () => {}, audio });
      const out = window.__descargas.pop(); return new File([out.data], nombre, { type: 'video/mp4' });
    };
    /* color del lienzo de la escena en el instante t (con los vídeos ya en su fotograma). El cabezal también va a t:
       el bucle del editor sigue en marcha y, si no, movería los vídeos a otro instante (al exportar está parado) */
    window.__colorEn = async t => {
      const ed = window.__CS.MODS.motion, { prepareVideos } = await import('/src/services/media.js');
      ed.T.setPlaying(false); ed.T.t = t;
      const cv = document.createElement('canvas'); cv.width = 96; cv.height = 96; const c = cv.getContext('2d'); c.scale(96 / ed.DW, 96 / ed.DH);
      await prepareVideos(ed.doc, t); ed.renderDoc(c, t, false, ed.doc);
      return [...c.getImageData(48, 48, 1, 1).data].slice(0, 3);
    };
    /* índice del color más parecido de la lista (o -1 si no se parece a ninguno) */
    window.__queColor = px => window.__COLORES.findIndex(q => q.every((v, i) => Math.abs(v - px[i]) < 40));
  });
}
const nuevaAnimacion = page => page.evaluate(async () => { const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Short de prueba'); ed.T.setPlaying(false); ed.T.t = 0; });

test('importar un vídeo: va al panel «Medios», entra debajo de todo llenando el lienzo y se guarda en el navegador', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    ed.addText({ text: 'TÍTULO' }); ed.T.t = 1;
    const L = await ed.addFile(await window.__hazVideo(4), null);
    await ed.saveNow();
    const rec = await DB.get('projects', ed.pid), blob = await DB.get('images', L.src);
    return { media: ed.doc.media, L: { type: L.type, start: L.start, end: L.end, frame: L.frame, w: L.w, fh: L.fh, inAnim: L.inAnim }, abajo: (await import('/src/model/tracks.js')).drawOrder(ed.doc).filter(x => x.type !== 'audio')[0] === L, dur: ed.doc.dur, guardado: rec.doc.media.length, archivo: !!(blob && blob.video) };
  });
  expect(r.media).toHaveLength(1);
  expect(r.media[0]).toMatchObject({ kind: 'video', name: 'ruta.mp4', w: 320, h: 180 });
  expect(r.media[0].dur).toBeCloseTo(4, 0);
  expect(r.L).toMatchObject({ type: 'video', start: 1, frame: true, w: 1920, fh: 1080, inAnim: 'none' });
  expect(r.L.end).toBeCloseTo(5, 1);
  expect(r.abajo).toBe(true); // el metraje va debajo de los textos
  expect(r.dur).toBeGreaterThanOrEqual(5); // la animación se alarga para que quepa
  expect(r.guardado).toBe(1);
  expect(r.archivo).toBe(true);
  await expect(page.locator('.mediapool .media')).toHaveCount(1);
  await expect(page.locator('.mediapool .media .mname')).toHaveText('ruta.mp4');
  await expect(page.locator('#mod-motion .tlbar.t-video')).toHaveCount(1);
});

test('cada fotograma del vídeo sale en su instante: cortar con C, recortar el principio y «Empieza en el segundo»', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, q = window.__queColor, en = async t => q(await window.__colorEn(t));
    ed.T.t = 1; const L = await ed.addFile(await window.__hazVideo(5), null);
    const antes = [await en(1.1), await en(2.5), await en(3.5)]; // segundos 0, 1 y 2 del archivo
    // C en 3 s: dos capas; la segunda sigue en el segundo 2 del archivo
    ed.setSelection([L.id]); ed.T.t = 3; ed.splitSel();
    const [A, B] = ed.doc.layers.filter(l => l.type === 'video');
    const corte = { A: [A.start, A.end, A.from], B: [B.start, B.end, B.from] };
    const tras = [await en(2.5), await en(3.5)];
    // recortar el principio de la segunda hasta 4 s: lo que se ve en 4,5 s no cambia
    const antes45 = await en(4.5); ed.trimStart(B, 4); const recorte = [B.start, B.from], tras45 = await en(4.5);
    // «Empieza en el segundo» 0 en la segunda: en 4,5 s se ve el segundo 0,5 del archivo
    B.from = 0; ed.clampClip(B); const desde0 = await en(4.5);
    return { antes, corte, tras, antes45, recorte, tras45, desde0 };
  });
  expect(r.antes).toEqual([0, 1, 2]);
  expect(r.corte.A).toEqual([1, 3, 0]);
  expect(r.corte.B[0]).toBe(3); expect(r.corte.B[2]).toBe(2);
  expect(r.tras).toEqual([1, 2]);
  expect(r.recorte).toEqual([4, 3]);
  expect(r.tras45).toBe(r.antes45);
  expect(r.desde0).toBe(0);
});

test('el MP4 exportado lleva el vídeo en su sitio, también en vertical', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    ed.setAspect('9:16'); ed.T.t = 1; await ed.addFile(await window.__hazVideo(4), null);
    ed.doc.dur = 5; ed.sel = null; ed.refresh(true); window.__descargas.length = 0;
  });
  await page.keyboard.press('Control+e');
  await page.getByRole('button', { name: /^Exportar vídeo MP4/ }).click();
  await page.waitForFunction(() => window.__descargas.length > 0, null, { timeout: 60000 });
  const r = await page.evaluate(async () => {
    const out = window.__descargas[0].data, v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(out);
    await new Promise(res => { v.onloadeddata = res; });
    const cv = document.createElement('canvas'); cv.width = 54; cv.height = 96; const c = cv.getContext('2d'), colores = [];
    for (const t of [0.5, 1.5, 2.5, 3.5]) { v.currentTime = t; await new Promise(res => { v.onseeked = res; }); c.drawImage(v, 0, 0, 54, 96); colores.push(window.__queColor([...c.getImageData(27, 48, 1, 1).data])); }
    return { w: v.videoWidth, h: v.videoHeight, colores };
  });
  expect([r.w, r.h]).toEqual([1080, 1920]);
  expect(r.colores).toEqual([-1, 0, 1, 2]); // antes de que empiece, el fondo negro
});

/* El sonido de un vídeo: el Chromium de las pruebas no decodifica el Opus dentro de un MP4 (Brave y Chrome sí, y el
   MP4 de la app lleva AAC), así que aquí la fuente es un WebM grabado en la página con un tono continuo. */
test('el sonido del vídeo va en la mezcla desde que empieza la capa, recortado y con su volumen, y el MP4 lo lleva', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const c = cv.getContext('2d');
    const ac = new AudioContext(), osc = ac.createOscillator(), dst = ac.createMediaStreamDestination(); osc.connect(dst); osc.start();
    const rec = new MediaRecorder(new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dst.stream.getAudioTracks()]), { mimeType: 'video/webm;codecs=vp8,opus' }), parts = [];
    rec.ondataavailable = e => parts.push(e.data); rec.start(100);
    const t0 = performance.now(); await new Promise(res => { const f = () => { c.fillStyle = '#' + (Math.floor(performance.now()) % 999).toString().padStart(3, '0'); c.fillRect(0, 0, 160, 90); if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(); }; f(); });
    rec.stop(); await new Promise(res => { rec.onstop = res; }); osc.stop();
    const ed = window.__CS.MODS.motion, { mixDoc } = await import('/src/services/media.js');
    // desde la tarea 10 un vídeo con sonido son dos capas vinculadas: el sonido sale de la capa de audio (el vídeo va sin sonido propio)
    ed.doc.dur = 4; ed.T.t = 1; const V = await ed.addFile(new File(parts, 'tono.webm', { type: 'video/webm' }), null); ed.setClip(V, 'end', 2.5); const L = ed.doc.layers.find(l => l.type === 'audio' && l.link === V.link);
    const tramo = async () => { const buf = await mixDoc(ed.doc, 4), ch = buf.getChannelData(0); let a = -1, b = -1, pico = 0; for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > .05) { if (a < 0) a = i / buf.sampleRate; b = i / buf.sampleRate; } pico = Math.max(pico, v); } return { a, b, pico }; };
    const normal = await tramo(); L.vol = .5; const medio = await tramo(); L.muted = true; const sinSonido = await mixDoc(ed.doc, 4); L.muted = false; L.vol = 1;
    ed.sel = null; ed.refresh(true); window.__descargas.length = 0;
    return { normal, medio, sinSonido: sinSonido === null };
  });
  expect(r.normal.a).toBeCloseTo(1, 1);
  expect(r.normal.b).toBeCloseTo(2.5, 1); // se corta donde acaba la capa
  expect(r.medio.pico).toBeCloseTo(r.normal.pico / 2, 1);
  expect(r.sinSonido).toBe(true);
  await page.keyboard.press('Control+e');
  await page.getByRole('button', { name: /^Exportar vídeo MP4/ }).click();
  await page.waitForFunction(() => window.__descargas.length > 0, null, { timeout: 60000 });
  const pista = await page.evaluate(async () => { const t = new TextDecoder('latin1').decode(new Uint8Array(await window.__descargas[0].data.arrayBuffer())); return t.includes('Opus') || t.includes('mp4a'); });
  expect(pista).toBe(true);
});

test('al reproducir, el vídeo va a la vez que el cabezal', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { VID } = await import('/src/engine/assets.js');
    ed.T.t = 0; const L = await ed.addFile(await window.__hazVideo(4), null);
    L.start = .5; L.from = 1; ed.commit();
    ed.T.t = .4; ed.T.setPlaying(true);
    const out = [];
    for (let i = 0; i < 5; i++) { await new Promise(res => setTimeout(res, 300)); const v = VID.get(L.id); out.push({ t: ed.T.t, esperado: L.from + ed.T.t - L.start, video: v.currentTime, parado: v.paused }); }
    ed.T.setPlaying(false);
    return out;
  });
  for (const s of r.slice(1)) { expect(s.parado).toBe(false); expect(Math.abs(s.video - s.esperado)).toBeLessThan(.2); }
});

test('audios y fotos en los medios: el audio suena en su tramo con su forma de onda, y lo usado no se puede quitar', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  await page.locator('#mod-motion .ed-layers').getByRole('tab', { name: 'Medios' }).click();
  await page.locator('.mediapool').getByRole('button', { name: 'Importar' }).waitFor();
  // por el botón del panel: solo al panel, sin ponerlo en la escena
  const sr = 8000, n = sr * 3, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(i / sr < .2 ? Math.round(Math.sin(i / sr * 2 * Math.PI * 330) * 20000) : 0, 44 + i * 2);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page.locator('#mod-motion .ed-layers > input[type=file]').setInputFiles([{ name: 'voz.wav', mimeType: 'audio/wav', buffer: wav }, { name: 'cumbre.png', mimeType: 'image/png', buffer: png }]);
  await expect(page.locator('.mediapool .media')).toHaveCount(2);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { mixDoc } = await import('/src/services/media.js');
    const capasAntes = ed.doc.layers.length, voz = ed.doc.media.find(m => m.kind === 'audio');
    const A = ed.placeMedia(voz, { t: 2 }); // como al soltarlo en la línea de tiempo en 2 s
    const buf = await mixDoc(ed.doc, 6), ch = buf.getChannelData(0); let primero = -1;
    for (let i = 0; i < ch.length; i++) if (Math.abs(ch[i]) > .2) { primero = i / buf.sampleRate; break; }
    return { capasAntes, A: [A.type, A.start, A.end], primero, ondas: document.querySelectorAll('#mod-motion .tlbar.t-audio canvas').length };
  });
  expect(r.capasAntes).toBe(0);
  expect(r.A).toEqual(['audio', 2, 5]);
  expect(r.primero).toBeCloseTo(2, 1);
  expect(r.ondas).toBe(1);
  // el audio no se dibuja ni se selecciona en el lienzo, y su panel no tiene «Posición y orden»
  await expect(page.locator('#mod-motion .ed-props summary', { hasText: 'Posición y orden' })).toHaveCount(0);
  await expect(page.locator('#mod-motion .ed-props summary', { hasText: 'Audio' }).first()).toBeVisible();
  const quitar = page.getByRole('button', { name: 'Quitar voz.wav de los medios' });
  await expect(quitar).toBeDisabled();
  await page.getByRole('button', { name: 'Quitar cumbre.png de los medios' }).click({ force: true });
  await expect(page.locator('.mediapool .media')).toHaveCount(1);
});

test('vídeo que el navegador no puede abrir: aviso claro y no se añade nada', async ({ page }) => {
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { importMedia } = await import('/src/services/media.js');
    let msg = ''; try { await importMedia(new File([new Uint8Array(4000).fill(7)], 'IMG_0001.MOV', { type: 'video/quicktime' })); } catch (e) { msg = e.message; }
    const L = await ed.addFile(new File([new Uint8Array(4000).fill(7)], 'IMG_0001.MOV', { type: 'video/quicktime' }), null);
    return { msg, L, media: (ed.doc.media || []).length, capas: ed.doc.layers.length };
  });
  expect(r.msg).toContain('conviértelo a MP4');
  expect(r.L).toBeNull();
  expect(r.media).toBe(0);
  expect(r.capas).toBe(0);
});

test('capas de vídeo y audio: el motor no se rompe sin archivo y la limpieza al arrancar conserva los medios', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { DB } = await import('/src/services/db.js');
    // sin el archivo cargado, el vídeo se pinta como un rectángulo con su nombre y el audio no se pinta
    const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const c = cv.getContext('2d');
    const base = { rot: 0, opacity: 1, start: 0, end: 5, inAnim: 'none', outAnim: 'none', idle: 'none', inDur: .5, outDur: .5 };
    window.__CS.renderScene(c, { bg: 'transparente', dim: 0, dur: 5, fps: 30, layers: [
      { ...base, id: 'v', type: 'video', src: 'no-existe', file: 'falta.mp4', x: 960, y: 540, w: 800, ph: .5625, from: 0 },
      { ...base, id: 'a', type: 'audio', src: 'no-existe-2', file: 'voz.wav', x: 960, y: 540, from: 0 },
    ] }, { motion: true, DW: 1920, DH: 1080, t: 1 });
    const dentro = c.getImageData(960, 400, 1, 1).data[3], fuera = c.getImageData(100, 100, 1, 1).data[3];
    // limpieza: se conservan los archivos de los medios y de las capas de vídeo y audio
    for (const id of ['m-video', 'm-audio', 'm-suelto', 'huerfano']) await DB.put('images', { id, blob: new Blob(['x']) });
    await DB.put('projects', { id: 'p-medios', kind: 'motion', name: 'x', updated: 1, doc: { layers: [{ type: 'video', src: 'm-video' }, { type: 'audio', src: 'm-audio' }], media: [{ id: 'm-suelto', kind: 'video', name: 's' }] } });
    await DB.gcImages();
    const quedan = await Promise.all(['m-video', 'm-audio', 'm-suelto', 'huerfano'].map(async id => !!(await DB.get('images', id))));
    await DB.del('projects', 'p-medios');
    return { dentro, fuera, quedan };
  });
  expect(r.dentro).toBeGreaterThan(200);
  expect(r.fuera).toBe(0);
  expect(r.quedan).toEqual([true, true, true, false]);
});

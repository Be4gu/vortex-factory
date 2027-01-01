// Subfase F.3 del plan de mejora: exportación (WebM VP9 con alfa, 60 fps y 4K, solo el tramo I/O y cola de exportación).
// Todo se genera por código: no se usan vídeos ni imágenes de prueba.
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const T = o => ({ type: 'text', text: 'HOLA', x: 960, y: 540, rot: 0, opacity: 1, font: 'Anton', size: 220, fill: '#FFCC00', stroke: '#000000', strokeW: 0, upper: true, lh: 1, align: 'center', spacing: 0, start: 0, end: 9, inAnim: 'none', outAnim: 'none', idle: 'none', ...o });

test('4K: «outRes» es opcional en normalizeScene (solo se guarda «4k») y el tamaño de salida sale del formato', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { exportSize } = await import('/src/model/formats.js');
    const n = window.__CS.normalizeScene;
    return {
      antes: 'outRes' in n({ layers: [] }, 'motion'), raro: 'outRes' in n({ outRes: '8k', layers: [] }, 'motion'), hd: 'outRes' in n({ outRes: 'hd', layers: [] }, 'motion'),
      cuatroK: n({ outRes: '4k', layers: [] }, 'motion').outRes,
      tam: [{}, { outRes: '4k' }, { aspect: '9:16', outRes: '4k' }, { aspect: '1:1', outRes: '4k' }, { aspect: '4:5', outRes: '4k' }, { aspect: '9:16' }].map(exportSize),
    };
  });
  expect(r).toEqual({ antes: false, raro: false, hd: false, cuatroK: '4k',
    tam: [[1920, 1080], [3840, 2160], [2160, 3840], [2160, 2160], [2160, 2700], [1080, 1920]] });
});

test('4K: el render escalado mide el doble y es el mismo dibujo (sombra, desenfoque y fases incluidos), no una imagen estirada', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async layers => {
    const out = {};
    const doc = { bg: 'solido', bgColor: '#12232B', dim: 0, dur: 9, fps: 30, layers: window.__CS.normalizeScene({ layers }, 'motion').layers };
    const un = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
    const a = un(1920, 1080), b = un(3840, 2160);
    window.__CS.renderScene(a.getContext('2d'), doc, { motion: true, DW: 1920, DH: 1080, t: 3 });
    window.__CS.renderScene(b.getContext('2d'), doc, { motion: true, DW: 1920, DH: 1080, t: 3, scale: 2 });
    // el grande, bajado a la mitad, debe parecerse al pequeño
    const c = un(1920, 1080), cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(b, 0, 0, 1920, 1080);
    const da = a.getContext('2d').getImageData(0, 0, 1920, 1080).data, dc = cx.getImageData(0, 0, 1920, 1080).data;
    let suma = 0, n = 0; for (let i = 0; i < da.length; i += 16) { suma += Math.abs(da[i] - dc[i]) + Math.abs(da[i + 1] - dc[i + 1]) + Math.abs(da[i + 2] - dc[i + 2]); n += 3; }
    out.tam = [b.width, b.height]; out.diferencia = suma / n;
    // la escala vuelve a 1: un render normal después sale igual que antes
    const a2 = un(1920, 1080); window.__CS.renderScene(a2.getContext('2d'), doc, { motion: true, DW: 1920, DH: 1080, t: 3 });
    out.igualDespues = a.toDataURL() === a2.toDataURL();
    return out;
  }, [T({ shadow: true, shadowBlur: 40, shadowY: 20, shadowA: .9 }), { type: 'fases', title: 'PREPARACIÓN', phases: [{ name: 'Fase 1', start: 0.5 }, { name: 'Fase 2', start: 2 }] }]);
  expect(r.tam).toEqual([3840, 2160]);
  expect(r.diferencia).toBeLessThan(2.5);
  expect(r.igualDespues).toBe(true);
});

/* un trabajo de exportación sencillo: la escena de prueba pintada a `ancho` px de ancho (16:9), sin vídeos ni imágenes de fuera */
const JOB = `(kind, o = {}) => {
  const layers = window.__CS.normalizeScene({ layers: o.layers || [{ type: 'text', text: 'HOLA', font: 'Anton', size: 400, fill: '#FFCC00', start: 0, end: 9 }] }, 'motion').layers;
  const doc = { bg: 'topo', dim: 0, bgColor: '#12232B', dur: 9, fps: 10, layers, ...(o.doc || {}) };
  const w = o.ancho || 320, h = Math.round(w * 9 / 16);
  return { kind, filename: o.nombre || 'prueba', fps: o.fps || 10, from: o.from || 0, to: o.to || 1, size: [w, h], scale: w / 1920, withBg: !!o.conFondo,
    render: (c, t, tr, sc) => window.__CS.renderScene(c, doc, { motion: true, DW: 1920, DH: 1080, t, transparent: tr, scale: sc }), prepare: null, audio: null };
}`;

/* lee un .webm descargado en la propia página y devuelve el alfa y el color de los píxeles que se piden */
async function leerWebm(page, buf, puntos, t = .4) {
  return page.evaluate(async ([b64, puntos, t]) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
    const v = document.createElement('video'); v.muted = true; v.src = url;
    await new Promise((ok, mal) => { v.onloadeddata = ok; v.onerror = () => mal(new Error('el navegador no abre el WebM')); });
    v.currentTime = t; await new Promise(r => { v.onseeked = r; });
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight; const c = cv.getContext('2d'); c.drawImage(v, 0, 0);
    return { w: v.videoWidth, h: v.videoHeight, dur: v.duration, px: puntos.map(([x, y]) => Array.from(c.getImageData(x, y, 1, 1).data)) };
  }, [buf.toString('base64'), puntos, t]);
}

test('WebM con alfa: sale un .webm VP9 con canal alfa real (fondo transparente y letras opacas)', async ({ page }) => {
  await abrirApp(page, 'motion');
  expect(await page.evaluate(async () => (await import('/src/services/export.js')).WEBM_ALPHA)).toBe(true);
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.evaluate(async src => {
    const { runExportJob } = await import('/src/services/export.js');
    const job = eval(src)('webm', { to: 1 });
    return runExportJob(job, { onStatus: () => {}, onProgress: () => {}, cancel: { requested: false } });
  }, JOB)]);
  expect(descarga.suggestedFilename()).toBe('prueba.webm');
  const buf = fs.readFileSync(await descarga.path());
  // estructura: EBML, pista V_VP9, AlphaMode = 1 y un BlockAdditional (el alfa) en los fotogramas
  expect(buf.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  expect(buf.includes(Buffer.from('V_VP9'))).toBe(true);
  expect(buf.includes(Buffer.from([0x53, 0xC0, 0x81, 0x01]))).toBe(true);
  expect(buf.includes(Buffer.from([0xA5]))).toBe(true);
  // el navegador lo abre y respeta el alfa: esquina vacía, centro (letra) opaco y amarillo
  const r = await leerWebm(page, buf, [[3, 3], [316, 3], [160, 90]]);
  expect([r.w, r.h]).toEqual([320, 180]);
  expect(r.dur).toBeCloseTo(1, 0);
  expect(r.px[0][3]).toBeLessThan(10);
  expect(r.px[1][3]).toBeLessThan(10);
  expect(r.px[2][3]).toBeGreaterThan(245);
  expect(r.px[2][0]).toBeGreaterThan(200); expect(r.px[2][2]).toBeLessThan(90);
});

test('WebM con fondo: con «incluir el fondo» sale opaco (sin pista de alfa) y se abre', async ({ page }) => {
  await abrirApp(page, 'motion');
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.evaluate(async src => {
    const { runExportJob } = await import('/src/services/export.js');
    return runExportJob(eval(src)('webm', { conFondo: true, nombre: 'opaco' }), { onStatus: () => {}, onProgress: () => {}, cancel: { requested: false } });
  }, JOB)]);
  const buf = fs.readFileSync(await descarga.path());
  expect(buf.includes(Buffer.from([0x53, 0xC0, 0x81, 0x01]))).toBe(false);
  const r = await leerWebm(page, buf, [[3, 3]]);
  expect(r.px[0][3]).toBe(255);
});

/* escena de prueba del diálogo: un rectángulo verde hasta 0,9 s y otro rojo desde 1,0 s, grandes y sin animación,
   para ver qué instante se ha exportado; y fondo transparente en el documento */
const ESCENA = [
  { type: 'shape', shape: 'rect', w: 1600, h: 800, radius: 0, strokeW: 0, fill: '#00FF00', opacity: 1, start: 0, end: .9, inAnim: 'none', outAnim: 'none' },
  { type: 'shape', shape: 'rect', w: 1600, h: 800, radius: 0, strokeW: 0, fill: '#FF0000', opacity: 1, start: 1, end: 9, inAnim: 'none', outAnim: 'none' },
];
async function prepararEscena(page, { rango = null, aspect = null } = {}) {
  await page.evaluate(([ls, rango, aspect]) => {
    const ed = window.__CS.MODS.motion; ed.T.setPlaying(false);
    ed.doc.layers = window.__CS.normalizeScene({ layers: ls }, 'motion').layers; ed.doc.bg = 'transparente'; delete ed.doc.pngWithBg;
    if (aspect) ed.setAspect(aspect);
    ed.refresh(true); ed.T.range = rango ? { a: rango[0], b: rango[1] } : null;
  }, [ESCENA, rango, aspect]);
}
/* ancho y alto del vídeo VP9 dentro de un MP4: están justo después del nombre «vp09» y 24 bytes de cabecera de la entrada */
function tamMp4(buf) { const i = buf.indexOf('vp09'); return [buf.readUInt16BE(i + 4 + 24), buf.readUInt16BE(i + 4 + 26)]; }

test('diálogo: 60 fps, 4K y solo el tramo I/O dan un WebM de 3840×2160 con alfa que empieza en la entrada del tramo', async ({ page }) => {
  await abrirApp(page, 'motion');
  await prepararEscena(page, { rango: [1, 1.2] });
  await page.keyboard.press('Control+e');
  const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(dlg.getByLabel('Tamaño de salida')).toContainText('4K');
  await expect(dlg.getByTestId('export-summary')).toContainText('1920 × 1080 px · 30 fps · 9 s');
  await dlg.getByLabel('Fotogramas por segundo').selectOption('60');
  await dlg.getByLabel('Tamaño de salida').selectOption('4k');
  await dlg.getByLabel(/Exportar solo el tramo I\/O/).check();
  await expect(dlg.getByTestId('export-summary')).toContainText('3840 × 2160 px · 60 fps · 0,2 s (tramo I/O)');
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), dlg.getByRole('button', { name: 'Vídeo WebM con transparencia' }).click()]);
  expect(descarga.suggestedFilename()).toMatch(/\.webm$/);
  const buf = fs.readFileSync(await descarga.path());
  expect(buf.includes(Buffer.from([0x23, 0xE3, 0x83, 0x83, 0xFE, 0x50, 0x2B]))).toBe(true); // DefaultDuration = 1/60 s
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.outRes)).toBe('4k');
  const r = await leerWebm(page, buf, [[8, 8], [1920, 1080]], .05);
  expect([r.w, r.h]).toEqual([3840, 2160]);
  expect(r.dur).toBeCloseTo(.2, 1);          // 12 fotogramas a 60 fps: solo el tramo
  expect(r.px[0][3]).toBeLessThan(10);       // fondo transparente
  expect(r.px[1][3]).toBeGreaterThan(245);   // el rectángulo, opaco…
  expect(r.px[1][0]).toBeGreaterThan(200); expect(r.px[1][1]).toBeLessThan(60); // …roja (la que empieza en 1,0 s), no verde
});

test('diálogo: sin tramo I/O la casilla está desactivada; con I y O en la línea de tiempo se activa y la regla lo muestra', async ({ page }) => {
  await abrirApp(page, 'motion');
  await prepararEscena(page);
  await page.keyboard.press('Control+e');
  const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(dlg.getByLabel(/Exportar solo el tramo I\/O/)).toBeDisabled();
  await page.keyboard.press('Escape');
  // I y O con el teclado, como en los editores de vídeo
  await page.locator('#mod-motion .stage').focus();
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.setPlaying(false); ed.T.t = 1; });
  await page.keyboard.press('i');
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 3; });
  await page.keyboard.press('o');
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.range)).toEqual({ a: 1, b: 3 });
  const marca = page.locator('#mod-motion .tlrange');
  await expect(marca).toBeVisible();
  await expect(marca).toHaveAttribute('title', /exportar solo/);
  await page.keyboard.press('Control+e');
  await expect(dlg.getByLabel(/Exportar solo el tramo I\/O \(1 – 3 s\)/)).toBeEnabled();
});

test('MP4 en 9:16 y 4K con 60 fps y solo el tramo I/O: el vídeo mide 2160×3840', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararEscena(page, { rango: [1, 1.1], aspect: '9:16' });
  await page.keyboard.press('Control+e');
  const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await dlg.getByLabel('Fotogramas por segundo').selectOption('60');
  await dlg.getByLabel('Tamaño de salida').selectOption('4k');
  await dlg.getByLabel(/Exportar solo el tramo I\/O/).check();
  const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), dlg.getByRole('button', { name: /^Exportar vídeo MP4/ }).click()]);
  const buf = fs.readFileSync(await descarga.path());
  expect(buf.subarray(4, 8).toString()).toBe('ftyp');
  expect(tamMp4(buf)).toEqual([2160, 3840]);
});

test('audio de un tramo: la mezcla empieza donde empieza el tramo (clips recortados o descartados)', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { shiftClip, mixDoc } = await import('/src/services/media.js');
    const { AUD } = await import('/src/services/audio.js');
    // un audio de 3 s con un golpe en 1,25 s, creado por código
    const sr = 48000, ctx = new OfflineAudioContext(1, sr * 3, sr), buf = ctx.createBuffer(1, sr * 3, sr), d = buf.getChannelData(0);
    for (let i = 0; i < 480; i++) d[Math.round(1.25 * sr) + i] = 1;
    AUD.set('test-golpe', { buffer: buf, peaks: [], dur: 3, name: 'golpe' });
    const pico = b => { const x = b.getChannelData(0); let i = 0; while (i < x.length && Math.abs(x[i]) < .1) i++; return i / b.sampleRate; };
    const doc = { audio: { id: 'test-golpe', name: 'golpe', offset: 0, vol: 1 }, layers: [] };
    const doc2 = { layers: [{ type: 'audio', src: 'test-golpe', start: .5, end: 3.5, from: 0, vol: 1 }] };
    return {
      entero: pico(await mixDoc(doc, 2)), desdeUno: pico(await mixDoc(doc, 1, 1)),
      capaEntera: pico(await mixDoc(doc2, 3)), capaDesdeUno: pico(await mixDoc(doc2, 2, 1)),
      a: shiftClip({ id: 'x', when: .5, offset: 0, length: 2 }, 1), b: shiftClip({ id: 'x', when: 0, offset: 0, length: .5 }, 1), c: shiftClip({ id: 'x', when: 2, offset: 0, length: 2 }, 1),
    };
  });
  expect(r.entero).toBeCloseTo(1.25, 1); expect(r.desdeUno).toBeCloseTo(.25, 1);
  expect(r.capaEntera).toBeCloseTo(1.75, 1); expect(r.capaDesdeUno).toBeCloseTo(.75, 1);
  expect(r.a).toEqual({ id: 'x', when: 0, offset: .5, length: 1.5 });
  expect(r.b).toBeNull();
  expect(r.c).toEqual({ id: 'x', when: 1, offset: 0, length: 2 });
});

test('cola: el mismo proyecto sale en 16:9 con alfa (WebM) y en 9:16 para Shorts (MP4), uno detrás de otro, con progreso', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararEscena(page, { rango: [1, 1.2] });
  await page.evaluate(() => { window.__CS.MODS.motion.doc.fps = 25; window.__CS.MODS.motion.doc.file = 'recurso'; });
  const bajadas = []; page.on('download', d => bajadas.push(d));
  await page.keyboard.press('Control+e');
  const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(dlg.getByRole('button', { name: /^Exportar la cola/ })).toHaveCount(0); // sin elementos, no hay nada que exportar
  await dlg.getByLabel(/Exportar solo el tramo I\/O/).check();
  // 1.º: 16:9 con transparencia en WebM
  await dlg.getByRole('button', { name: 'Añadir WebM' }).click();
  const items = dlg.locator('.qlist li');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('recurso');
  await expect(items.first()).toContainText('1920×1080 · 25 fps · WebM · 0,2 s');
  // 2.º: el mismo proyecto en 9:16 para Shorts, en MP4 (el formato se cambia desde el editor, con el diálogo abierto)
  await page.evaluate(() => window.__CS.MODS.motion.setAspect('9:16'));
  await dlg.getByRole('button', { name: 'Añadir MP4' }).click();
  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toContainText('recurso_9x16');
  await expect(items.nth(1)).toContainText('1080×1920 · 25 fps · MP4 · 0,2 s');
  await expect(items.nth(1)).toHaveAttribute('data-state', 'pendiente');
  // quitar uno y volver a añadirlo: la cola es editable
  await dlg.getByRole('button', { name: /Quitar «recurso_9x16»/ }).click();
  await expect(items).toHaveCount(1);
  await dlg.getByRole('button', { name: 'Añadir MP4' }).click();
  await expect(dlg.getByRole('button', { name: 'Exportar la cola (2)' })).toBeEnabled();
  await dlg.getByRole('button', { name: 'Exportar la cola (2)' }).click();
  await expect(dlg.getByRole('button', { name: 'Cancelar exportación' })).toBeVisible();
  await expect(dlg.locator('.status')).toHaveText('Cola terminada: 2 archivos.', { timeout: 60000 });
  await expect(items.nth(0)).toHaveAttribute('data-state', 'hecho');
  await expect(items.nth(1)).toHaveAttribute('data-state', 'hecho');
  expect(bajadas.map(d => d.suggestedFilename())).toEqual(['recurso.webm', 'recurso_9x16.mp4']); // en orden
  const webm = fs.readFileSync(await bajadas[0].path()), mp4 = fs.readFileSync(await bajadas[1].path());
  expect(webm.includes(Buffer.from([0x53, 0xC0, 0x81, 0x01]))).toBe(true); // el 16:9 lleva alfa…
  const r = await leerWebm(page, webm, [[8, 8], [960, 540]], .05);
  expect([r.w, r.h]).toEqual([1920, 1080]); expect(r.px[0][3]).toBeLessThan(10); expect(r.px[1][3]).toBeGreaterThan(245);
  expect(tamMp4(mp4)).toEqual([1080, 1920]);                               // …y el 9:16 mide 1080×1920
  expect(await page.evaluate(async () => (await import('/src/services/export.js')).EXPORT_BUSY)).toBe(false);
  // el proyecto sigue en 9:16, pero el primer elemento salió en 16:9: cada uno lleva su copia
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.aspect)).toBe('9:16');
});

test('cola: Cancelar para el archivo en curso y deja el resto pendiente; no se descarga nada', async ({ page }) => {
  await abrirApp(page, 'motion');
  await prepararEscena(page);
  let descargas = 0; page.on('download', () => descargas++);
  await page.keyboard.press('Control+e');
  const dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  for (const n of [1, 2, 3]) await dlg.getByRole('button', { name: 'Añadir WebM' }).click();   // 9 s a 30 fps cada uno: da tiempo a cancelar
  await expect(dlg.locator('.qlist li')).toHaveCount(3);
  await dlg.getByRole('button', { name: 'Exportar la cola (3)' }).click();
  await expect(dlg.locator('.qlist li').first()).toHaveAttribute('data-state', 'exportando');
  await expect(dlg.locator('.status')).toContainText('Cola 1 de 3');
  await expect.poll(async () => dlg.locator('.progress > div').evaluate(e => parseFloat(e.style.width))).toBeGreaterThan(0);
  await dlg.getByRole('button', { name: 'Cancelar exportación' }).click();
  await expect(dlg.locator('.status')).toHaveText('Cola cancelada.');
  await expect(dlg.locator('.qlist li').nth(0)).toHaveAttribute('data-state', 'cancelado');
  await expect(dlg.locator('.qlist li').nth(1)).toHaveAttribute('data-state', 'pendiente');
  await expect(dlg.locator('.qlist li').nth(2)).toHaveAttribute('data-state', 'pendiente');
  await expect(dlg.getByRole('button', { name: 'Exportar la cola (2)' })).toBeEnabled();
  await page.waitForTimeout(400);
  expect(descargas).toBe(0);
  expect(await page.evaluate(async () => (await import('/src/services/export.js')).EXPORT_BUSY)).toBe(false);
  // vaciar la cola
  await dlg.getByRole('button', { name: 'Vaciar la cola' }).click();
  await expect(dlg.locator('.qlist li')).toHaveCount(0);
});

test('cola: sobrevive a cerrar el diálogo y exporta cada elemento con su propia copia del documento', async ({ page }) => {
  await abrirApp(page, 'motion');
  await prepararEscena(page, { rango: [1, 1.1] });
  const bajadas = []; page.on('download', d => bajadas.push(d));
  await page.keyboard.press('Control+e');
  let dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await dlg.getByLabel(/Exportar solo el tramo I\/O/).check();
  await dlg.getByRole('button', { name: 'Añadir WebM' }).click();     // el rectángulo rojo, transparente, 16:9
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  // se cambia lo que hay en el proyecto (rectángulo azul) y se añade otra variante, con otro nombre
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; for (const L of ed.doc.layers) L.fill = '#0000FF'; ed.doc.file = 'azul'; ed.commit(); });
  await page.keyboard.press('Control+e');
  dlg = page.getByRole('dialog', { name: 'Exportar para DaVinci' });
  await expect(dlg.locator('.qlist li')).toHaveCount(1);              // la cola sigue ahí
  await dlg.getByLabel(/Exportar solo el tramo I\/O/).check();
  await dlg.getByRole('button', { name: 'Añadir WebM' }).click();
  await dlg.getByRole('button', { name: 'Exportar la cola (2)' }).click();
  await expect(dlg.locator('.status')).toHaveText('Cola terminada: 2 archivos.', { timeout: 60000 });
  expect(bajadas.length).toBe(2);
  const color = async d => (await leerWebm(page, fs.readFileSync(await d.path()), [[960, 540]], .05)).px[0];
  const [a, b] = [await color(bajadas[0]), await color(bajadas[1])];
  expect(a[0]).toBeGreaterThan(200); expect(a[2]).toBeLessThan(60);   // el primero, rojo
  expect(b[2]).toBeGreaterThan(200); expect(b[0]).toBeLessThan(60);   // el segundo, azul
});

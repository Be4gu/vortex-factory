// Fase F del plan de mejora: formatos (16:9, 9:16, 1:1, 4:5), adaptar a vertical, audio y exportación.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const T = o => ({ type: 'text', text: 'HOLA', x: 960, y: 540, rot: 0, opacity: 1, font: 'Anton', size: 160, fill: '#FFFFFF', stroke: '#000000', strokeW: 0, upper: true, lh: 1, align: 'center', spacing: 0, start: 0, end: 9, inAnim: 'none', outAnim: 'none', idle: 'none', ...o });

test('formato: sin «aspect» es 16:9 y no se guarda; el vertical mide 1080×1920 y llega desde Claude', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { docSize } = await import('/src/model/formats.js');
    const n = window.__CS.normalizeScene;
    return { antes: n({ layers: [] }, 'motion'), vertical: n({ aspect: '9:16', layers: [{ type: 'text', text: 'A' }] }, 'motion'), raro: n({ aspect: '3:2', layers: [] }, 'motion'),
      tam: [docSize({}), docSize({ aspect: '9:16' }), docSize({ aspect: '1:1' }), docSize({ aspect: '4:5' })] };
  });
  expect('aspect' in r.antes).toBe(false);
  expect('aspect' in r.raro).toBe(false);
  expect(r.vertical.aspect).toBe('9:16');
  expect([r.vertical.layers[0].x, r.vertical.layers[0].y]).toEqual([540, 960]); // centrada en el lienzo vertical
  expect(r.tam).toEqual([[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350]]);
});

test('fondos en vertical: cubren todo el lienzo; en 16:9 se pintan igual que antes', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(() => {
    const out = {};
    for (const bg of ['montana', 'neon', 'solido', 'topo']) {
      const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1920; const c = cv.getContext('2d');
      window.__CS.renderScene(c, { bg, dim: 0, bgColor: '#12232B', dur: 4, fps: 30, layers: [] }, { motion: true, DW: 1080, DH: 1920, t: 1 });
      const d = c.getImageData(0, 0, 1080, 1920).data; let vacios = 0; for (let i = 3; i < d.length; i += 400) if (d[i] < 255) vacios++;
      out[bg] = vacios;
    }
    // 16:9: mismo resultado con y sin DW/DH
    const a = document.createElement('canvas'), b = document.createElement('canvas'); a.width = b.width = 1920; a.height = b.height = 1080;
    window.__CS.drawBackground(a.getContext('2d'), 1, { bg: 'montana', dim: .2 }, null, false);
    window.__CS.drawBackground(b.getContext('2d'), 1, { bg: 'montana', dim: .2 }, null, false, 1920, 1080);
    out.igual = a.toDataURL() === b.toDataURL();
    return out;
  });
  expect(r).toEqual({ montana: 0, neon: 0, solido: 0, topo: 0, igual: true });
});

test('cambiar el formato: el lienzo cambia de tamaño y las capas siguen centradas; deshacer vuelve a 16:9', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(L => {
    const ed = window.__CS.MODS.motion; ed.doc.layers = [L]; ed.refresh(true);
    ed.setAspect('9:16');
    const v = { w: ed.canvas.width, h: ed.canvas.height, x: ed.doc.layers[0].x, y: ed.doc.layers[0].y, keys: ed.doc.layers[0].keys.x.map(k => k.v), alto: ed.stage.classList.contains('tall') };
    ed.undo();
    return { v, despues: { w: ed.canvas.width, aspect: ed.doc.aspect, alto: ed.stage.classList.contains('tall') } };
  }, T({ id: 'a', keys: { x: [{ t: 0, v: 800 }, { t: 2, v: 960 }] } }));
  expect(r.v).toEqual({ w: 1080, h: 1920, x: 540, y: 960, keys: [380, 540], alto: true });
  expect(r.despues).toEqual({ w: 1920, aspect: undefined, alto: false });
});

test('adaptar a vertical: copia nueva con las piezas apiladas dentro de la zona segura y lo de pantalla completa cubriéndola', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async ls => {
    const { adaptDoc } = await import('/src/ui/editor/adapt.js');
    const { layerBox } = await import('/src/engine/layers.js');
    const d = adaptDoc({ bg: 'topo', dur: 9, fps: 30, layers: ls }, '9:16');
    const box = L => { const { w, h } = layerBox(L); return { x0: L.x - w / 2, x1: L.x + w / 2, y0: L.y - h / 2, y1: L.y + h / 2 }; };
    const by = id => d.layers.find(L => L.id === id);
    return { aspect: d.aspect, fondo: { x: by('f').x, y: by('f').y, w: by('f').w, h: by('f').h }, izq: box(by('i')), der: box(by('d')), tit: box(by('t')), grupo: [by('g1').x - by('g2').x, by('g1').y - by('g2').y] };
  }, [
    { id: 'f', type: 'shape', shape: 'rect', x: 960, y: 540, w: 1920, h: 1080, fill: '#000000', start: 0, end: 9 },
    T({ id: 't', text: 'TÍTULO', y: 200 }),
    T({ id: 'i', text: 'UNO', x: 400, y: 700, size: 120 }), T({ id: 'd', text: 'DOS', x: 1500, y: 700, size: 120 }),
    T({ id: 'g1', text: 'A', x: 900, y: 950, size: 80, group: 'g' }), T({ id: 'g2', text: 'B', x: 1100, y: 980, size: 80, group: 'g' }),
  ]);
  expect(r.aspect).toBe('9:16');
  expect(r.fondo.w).toBeGreaterThanOrEqual(1080); expect(r.fondo.h).toBeGreaterThanOrEqual(1920);
  expect([Math.round(r.fondo.x), Math.round(r.fondo.y)]).toEqual([540, 960]);
  // orden de lectura: el título arriba, luego «UNO» (izquierda) y «DOS» (derecha) uno debajo de otro
  expect(r.tit.y1).toBeLessThanOrEqual(r.izq.y0);
  expect(r.izq.y1).toBeLessThanOrEqual(r.der.y0);
  for (const b of [r.tit, r.izq, r.der]) { expect(b.x0).toBeGreaterThanOrEqual(1080 * .06 - 1); expect(b.x1).toBeLessThanOrEqual(1080 * .82 + 1); expect(b.y0).toBeGreaterThanOrEqual(1920 * .1 - 1); expect(b.y1).toBeLessThanOrEqual(1920 * .75 + 1); }
  // el grupo se mueve como una pieza: la distancia entre sus capas solo cambia de escala, no de dirección
  expect(r.grupo[0]).toBeLessThan(0); expect(r.grupo[1]).toBeLessThan(0);
});

test('adaptar desde el panel crea otro proyecto en 9:16 sin tocar el original', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.sel = null; ed.setSelection([]); ed.refresh(true); });
  const antes = await page.evaluate(() => window.__CS.MODS.motion.pid);
  await page.locator('summary', { hasText: 'Formato' }).click();
  await page.getByRole('button', { name: 'Adaptar a vertical (copia 9:16)' }).click();
  await page.waitForFunction(p => window.__CS.MODS.motion.pid !== p, antes);
  const r = await page.evaluate(async p => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js'), orig = await DB.get('projects', p);
    return { aspect: ed.doc.aspect, nombre: ed.pname, w: ed.canvas.width, orig: orig.doc.aspect };
  }, antes);
  expect(r).toEqual({ aspect: '9:16', nombre: 'Balance del mes (vertical)', w: 1080, orig: undefined });
  await expect(page.getByLabel('Relación de aspecto')).toHaveValue('9:16');
  await expect(page.getByLabel('Ver las zonas que tapa el móvil')).toBeChecked();
});

test('elementos rápidos en vertical: entran dentro del lienzo; las transiciones lo cubren', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { layerBox } = await import('/src/engine/layers.js');
    const { QUICK_ELEMENTS, TRANSITIONS } = await import('/src/model/motion-elements.js');
    const ed = window.__CS.MODS.motion; ed.doc.layers = []; ed.setAspect('9:16');
    ed.addQuick(QUICK_ELEMENTS[0]);
    const dentro = ed.doc.layers.every(L => { const { w } = layerBox(L); return L.x - w / 2 >= 0 && L.x + w / 2 <= 1080; });
    ed.doc.layers = []; ed.addQuick(TRANSITIONS[0]); const L = ed.doc.layers[0];
    return { dentro, cubre: L.w >= 1080 && L.h >= 1920 };
  });
  expect(r).toEqual({ dentro: true, cubre: true });
});

test('el fotograma y la secuencia PNG salen al tamaño del formato', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { exportPngSequence } = await import('/src/services/export.js');
    const ed = window.__CS.MODS.motion; ed.setAspect('4:5');
    let tam = null;
    await exportPngSequence({ size: [ed.DW, ed.DH], duration: .04, fps: 25, filename: 'x', onStatus: () => {}, onProgress: () => {}, renderAt: c => { tam = [c.canvas.width, c.canvas.height]; } });
    return tam;
  });
  expect(r).toEqual([1080, 1350]);
});

/* WAV de prueba: silencio con golpes de 50 ms cada 0,5 s (desde 0,25 s) */
const wavGolpes = (dur = 3) => {
  const sr = 8000, n = sr * dur, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / sr, k = (t - .25) % .5, on = t >= .25 && k < .05; b.writeInt16LE(on ? Math.round(Math.sin(t * 2 * Math.PI * 440) * 20000) : 0, 44 + i * 2); }
  return b;
};

test('audio de referencia: se carga, se ve su forma de onda, pone marcas en los golpes y se guarda con el proyecto', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([]); ed.refresh(true); });
  await page.locator('summary', { hasText: 'Audio de referencia' }).click();
  await page.getByLabel('Voz o música (MP3, WAV, M4A…)').setInputFiles({ name: 'golpes.wav', mimeType: 'audio/wav', buffer: wavGolpes() });
  await page.waitForFunction(() => !!window.__CS.MODS.motion.doc.audio);
  await expect(page.locator('.tlaudio canvas')).toHaveCount(1);
  await page.getByRole('button', { name: 'Poner marcas en los golpes' }).click();
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js');
    await ed.saveNow(); const rec = await DB.get('projects', ed.pid), blob = await DB.get('images', ed.doc.audio.id);
    return { marcas: ed.doc.markers.filter(m => m.beat).map(m => m.t), nombre: ed.doc.audio.name, guardado: !!rec.doc.audio, archivo: !!blob };
  });
  expect(r.nombre).toBe('golpes.wav');
  expect(r.guardado && r.archivo).toBe(true);
  expect(r.marcas.length).toBeGreaterThanOrEqual(5);
  for (const t of r.marcas.slice(0, 5)) { const k = ((t - .25) % .5 + .5) % .5; expect(Math.min(k, .5 - k)).toBeLessThan(.06); } // cada golpe, en su sitio
});

test('mezcla para el vídeo: el desplazamiento mueve el sonido en el tiempo y el MP4 lleva pista de audio', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const r = await page.evaluate(async b64 => {
    const { loadAudioFile, mixAudio } = await import('/src/services/audio.js');
    const { AUDIO_CODEC } = await import('/src/services/export.js');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), a = await loadAudioFile(new File([bytes], 'g.wav', { type: 'audio/wav' }));
    const pico = buf => { const d = buf.getChannelData(0); let i = 0; while (i < d.length && Math.abs(d[i]) < .1) i++; return i / buf.sampleRate; };
    const sin = await mixAudio(a, 2), con = await mixAudio({ ...a, offset: 1 }, 2);
    return { sin: pico(sin), con: pico(con), codec: (await AUDIO_CODEC)?.mux || null };
  }, wavGolpes().toString('base64'));
  expect(r.sin).toBeCloseTo(.25, 1);
  expect(r.con).toBeCloseTo(1.25, 1);
  expect(r.codec).not.toBeNull();
});

// Mejora H.1: la app con el servidor de Node (servidor.mjs). El servidor se simula con page.route (sin ffmpeg ni vídeos reales):
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const { ESTADO, hacerMp4, json, nuevaAnimacion, simularServidor } = require('./servidor-simulado');

test('sin el servidor de Node (pruebas, claude.ai, servidor de respaldo) no hay llamadas ni cambia nada', async ({ page }) => {
  const llamadas = []; page.on('request', r => { if (/\/api\//.test(r.url())) llamadas.push(r.url()); });
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const r = await page.evaluate(async () => { const { servidorNode } = await import('/src/services/servidor.js'); return servidorNode(); });
  expect(r).toBeNull(); // /api/estado cae en el index.html del servidor de pruebas: no es del servidor de Node
  expect(llamadas.length).toBe(1);
});

test('con el servidor: un MP4 va a la carpeta medios/ y en el navegador solo queda la ruta', async ({ page }) => {
  const sim = await simularServidor(page);
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async b64 => {
    const ed = window.__CS.MODS.motion, { DB } = await import('/src/services/db.js'), { URLS } = await import('/src/services/media.js');
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const L = await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null);
    const rec = await DB.get('images', L.src);
    return { media: ed.doc.media, rec: { remote: rec.remote, blob: !!rec.blob, video: rec.video }, url: URLS.get(L.src).slice(0, 5) };
  }, b64);
  expect(sim.subidas).toHaveLength(1); expect(sim.subidas[0]).toMatchObject({ nombre: 'toma.mp4', convertir: 'no' });
  expect(r.media[0]).toMatchObject({ kind: 'video', name: 'toma.mp4', w: 320, h: 180 }); expect(r.media[0].file).toMatch(/^medios\/.+\.mp4$/);
  expect(r.rec).toEqual({ remote: r.media[0].file, blob: false, video: true });
});

test('un .mov que el navegador no abre se convierte en el servidor y se importa como MP4 de medios/', async ({ page }) => {
  const sim = await simularServidor(page, {});
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  // el "convertido" que devuelve el servidor es el MP4 bueno; lo que sube la página es un .mov que no es un vídeo
  await page.route(/\/api\/medios\?/, r => { // esta ruta, añadida después, tiene preferencia
    const q = new URL(r.request().url()).searchParams; sim.subidas.push({ id: q.get('id'), nombre: q.get('nombre'), convertir: q.get('convertir') });
    sim.guardados.set(q.get('id'), Buffer.from(b64, 'base64'));
    return json(r, { trabajo: 'bbbbbbbbbbbb' }, 202);
  });
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, avisos = [];
    const { importMedia } = await import('/src/services/media.js');
    const m = await importMedia(new File([new Uint8Array(2000)], 'IMG_0042.MOV', { type: 'video/quicktime' }), t => avisos.push(t));
    return { m, avisos };
  });
  expect(sim.subidas).toHaveLength(1); expect(sim.subidas[0]).toMatchObject({ nombre: 'IMG_0042.MOV', convertir: 'video' });
  expect(r.m).toMatchObject({ kind: 'video', name: 'IMG_0042.MOV', w: 320, h: 180 }); expect(r.m.file).toMatch(/^medios\/.+\.mp4$/); expect(r.m.dur).toBeCloseTo(2, 0);
  expect(r.avisos.some(a => a.includes('Convirtiendo'))).toBe(true);
});

test('sin ffmpeg en el servidor, un .mov avisa de cómo instalarlo', async ({ page }) => {
  await simularServidor(page, { estado: { ...ESTADO, ffmpeg: false } });
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const msg = await page.evaluate(async () => {
    const { importMedia } = await import('/src/services/media.js');
    try { await importMedia(new File([new Uint8Array(2000)], 'IMG_0042.MOV', { type: 'video/quicktime' })); return 'sin error'; } catch (e) { return e.message; }
  });
  expect(msg).toContain('winget install Gyan.FFmpeg');
});

test('si el servidor no puede guardar el archivo, el vídeo se queda en el navegador como siempre', async ({ page }) => {
  await simularServidor(page, { falloSubida: true });
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page);
  const r = await page.evaluate(async b64 => {
    const { importMedia } = await import('/src/services/media.js'), { DB } = await import('/src/services/db.js');
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const m = await importMedia(new File([u], 'toma.mp4', { type: 'video/mp4' }));
    const rec = await DB.get('images', m.id);
    return { file: m.file, blob: !!rec.blob, remote: rec.remote };
  }, b64);
  expect(r).toEqual({ file: undefined, blob: true, remote: undefined });
});

test('un vídeo guardado en medios/ se vuelve a ver al abrir el proyecto (el vídeo sale de la dirección del servidor)', async ({ page }) => {
  const sim = await simularServidor(page, {});
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  const b64 = await hacerMp4(page); await nuevaAnimacion(page);
  const id = await page.evaluate(async b64 => {
    const ed = window.__CS.MODS.motion, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const L = await ed.addFile(new File([u], 'toma.mp4', { type: 'video/mp4' }), null); await ed.saveNow(); return L.src;
  }, b64);
  expect(sim.guardados.has(id)).toBe(true);
  // el servidor de pruebas sirve ahora el archivo que guardó el simulado; se olvida la copia local y se vuelve a cargar
  const r = await page.evaluate(async id => {
    const ed = window.__CS.MODS.motion, m = await import('/src/services/media.js');
    m.URLS.delete(id); await m.ensureMedia(ed.doc);
    return { url: m.URLS.get(id) };
  }, id);
  expect(r.url).toBe(`medios/${id}.mp4`);
});

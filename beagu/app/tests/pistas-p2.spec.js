// Pistas P2: línea de tiempo por pistas (V arriba, A debajo de la línea), clips rectos, arrastre horizontal y vertical entre pistas y pistas nuevas.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

const clipTexto = (id, s, e) => ({ id, type: 'text', text: id, font: 'Anton', size: 60, fill: '#ffffff', x: 960, y: 540, start: s, end: e, inAnim: 'none', outAnim: 'none', inDur: .3, outDur: .3, idle: 'none' });

/* escena: V1 (clip «base» 0–8), V2 (clip «uno» 1–4 y «dos» 5–7), V3 («tres» 2–6), y un vídeo con audio vinculados en otra pareja de pistas (sin archivo: medio inventado) */
async function preparar(page, { conVideo = false } = {}) {
  await abrirApp(page, 'motion');
  await page.evaluate(async conVideo => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000', dur: 10 }, 'Pistas'); ed.T.setPlaying(false); ed.T.t = 0;
    const d = ed.doc, T = await import('/src/model/tracks.js');
    const mk = (id, s, e) => ed.baseLayer({ ...window.__CS.editorDefaults.text(1), text: id, id, start: s, end: e });
    d.layers = []; d.tracks = [];
    const v1 = T.addTrack(d, 'video'), v2 = T.addTrack(d, 'video'), v3 = T.addTrack(d, 'video');
    for (const [id, s, e, t] of [['base', 0, 8, v1], ['uno', 1, 4, v2], ['dos', 5, 7, v2], ['tres', 2, 6, v3]]) { const L = mk(id, s, e); L.track = t.id; d.layers.push(L); }
    if (conVideo) {
      const m = { id: 'm-x', kind: 'video', name: 'Largo', dur: 10, w: 160, h: 90 }; (d.media || (d.media = [])).push(m);
      const V = ed.baseLayer(window.__CS.editorDefaults.video(m.id, m.name, ed.DW, .5625)); Object.assign(V, { id: 'vid', frame: true, fh: ed.DH, start: 0, end: 4, link: 'k', silent: true, track: v1.id });
      const A = ed.baseLayer(window.__CS.editorDefaults.audio(m.id, m.name)); Object.assign(A, { id: 'aud', start: 0, end: 4, from: 0, link: 'k' }); A.track = T.addTrack(d, 'audio').id;
      V.start = 8.2; V.end = 9.8; A.start = 8.2; A.end = 9.8; d.layers.push(V, A);
    }
    ed.sel = null; ed.commit(); ed.refresh(true);
  }, conVideo);
}
const nombrePista = (page, id) => page.evaluate(id => { const d = window.__CS.MODS.motion.doc, L = d.layers.find(l => l.id === id); return d.tracks.find(t => t.id === L.track).name; }, id);
const caja = (page, id) => page.locator(`#mod-motion .tlbar[data-id="${id}"]`).boundingBox();
const arrastrar = async (page, id, dx, dy) => {
  const b = await caja(page, id), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: 6 }); await page.mouse.up();
};

test('la línea de tiempo muestra una fila por pista: V arriba (Vn encima de V1), línea y A debajo; clips rectos', async ({ page }) => {
  await preparar(page, { conVideo: true });
  const r = await page.evaluate(() => {
    const filas = [...document.querySelectorAll('#mod-motion .tlbody .tltracks > .tlrow[data-track], #mod-motion .tlbody .tltracks > .tlsep')].map(e => e.classList.contains('tlsep') ? '---' : e.classList.contains('tk-audio') ? 'A' : 'V');
    const cabs = [...document.querySelectorAll('#mod-motion .tlhdr[data-track] .tlhname')].map(e => e.textContent);
    const bar = document.querySelector('#mod-motion .tlbar');
    const top = id => document.querySelector(`#mod-motion .tlbar[data-id="${id}"]`).getBoundingClientRect().top;
    return { filas, cabs, radio: getComputedStyle(bar).borderTopLeftRadius, orden: [top('tres') < top('uno'), top('uno') < top('base'), top('base') < top('aud')] };
  });
  expect(r.filas).toEqual(['V', 'V', 'V', '---', 'A']);
  expect(r.cabs).toEqual(['V3', 'V2', 'V1', 'A1']);
  expect(r.radio).toBe('0px');
  expect(r.orden).toEqual([true, true, true]);
  await expect(page.locator('#mod-motion .tlbar[data-id="aud"] canvas.tlbarwave, #mod-motion .tlbar[data-id="aud"]')).toHaveCount(1);
  await expect(page.locator('#mod-motion .tlbar[data-id="vid"] .tllink')).toHaveCount(1);
  await expect(page.locator('#mod-motion .ed-layers [role="tab"]')).toHaveText(['Medios', 'Elementos']); // sin pestaña Capas
});

test('arrastrar un clip hacia arriba lo pasa a otra pista de vídeo y su posición en el tiempo no cambia; un solo Deshacer', async ({ page }) => {
  await preparar(page);
  const h = (await page.locator('#mod-motion .tlrow.tk-video').first().boundingBox()).height + 2;
  const pasos = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  expect(await nombrePista(page, 'uno')).toBe('V2');
  await arrastrar(page, 'base', 0, -2 * h); // V1 -> V3, donde «tres» solo ocupa 2–6 y «base» (0–8) lo solaparía: sobrescribe
  expect(await nombrePista(page, 'base')).toBe('V3');
  const r = await page.evaluate(() => { const L = window.__CS.MODS.motion.layer('base'); return [L.start, L.end]; });
  expect(r).toEqual([0, 8]);
  expect((await page.evaluate(() => window.__CS.MODS.motion.history.past.length)) - pasos).toBe(1);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect(await nombrePista(page, 'base')).toBe('V1');
});

test('soltar un clip por encima de la última pista de vídeo (o por debajo de la última de audio) crea una pista nueva', async ({ page }) => {
  await preparar(page, { conVideo: true });
  const h = (await page.locator('#mod-motion .tlrow.tk-video').first().boundingBox()).height;
  const n0 = await page.evaluate(() => window.__CS.MODS.motion.doc.tracks.length);
  await arrastrar(page, 'tres', 0, -(h + 24)); // por encima de V3, hasta la zona vacía
  expect(await nombrePista(page, 'tres')).toBe('V4');
  expect(await page.evaluate(() => window.__CS.MODS.motion.doc.tracks.length)).toBe(n0 + 1);
  await expect(page.locator('#mod-motion .tlhdr.tk-video .tlhname').first()).toHaveText('V4');
  // el audio, por debajo de la última pista de audio: A2
  await arrastrar(page, 'aud', 0, 80);
  expect(await nombrePista(page, 'aud')).toBe('A2');
});

test('un vídeo y su audio vinculados cambian de pista juntos y el audio va a la A del mismo número (se crea si no existe)', async ({ page }) => {
  await preparar(page, { conVideo: true });
  expect(await nombrePista(page, 'vid')).toBe('V1'); expect(await nombrePista(page, 'aud')).toBe('A1');
  const h = (await page.locator('#mod-motion .tlrow.tk-video').first().boundingBox()).height + 2;
  await arrastrar(page, 'vid', 0, -h); // V1 -> V2 (el hueco 8,2–9,8 está libre ahí)
  expect(await nombrePista(page, 'vid')).toBe('V2');
  expect(await nombrePista(page, 'aud')).toBe('A2');
  const pistas = await page.evaluate(() => window.__CS.MODS.motion.doc.tracks.filter(t => t.kind === 'audio').map(t => t.name));
  expect(pistas).toEqual(['A1', 'A2']);
});

test('soltar un clip encima de otro de la misma pista sobrescribe: lo de debajo se recorta, se parte o desaparece, en un solo paso de Deshacer', async ({ page }) => {
  await preparar(page);
  const pasos = await page.evaluate(() => window.__CS.MODS.motion.history.past.length);
  // «uno» (1–4) y «dos» (5–7) en V2; se suelta en V2 un clip de V1 («base», 0–8) recortado a 2–6: tapa el final de «uno» y el principio de «dos»
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, L = ed.layer('base'), T = ed.doc.tracks.find(t => t.name === 'V2'); L.start = 2; L.end = 6; L.track = T.id; });
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion, T = await import('/src/model/tracks.js'); T.overwriteSpan(ed.doc, ed.layer('base').track, 2, 6, ['base']); ed.commit(); ed.refresh(true); });
  const r = await page.evaluate(() => ['uno', 'dos', 'base'].map(id => { const L = window.__CS.MODS.motion.layer(id); return [L.start, L.end]; }));
  expect(r).toEqual([[1, 2], [6, 7], [2, 6]]);
  expect((await page.evaluate(() => window.__CS.MODS.motion.history.past.length)) - pasos).toBe(1);
  // en la interfaz: arrastrar «tres» (2–6, V3) a V2 y a la derecha, sobre «dos»
  const h = (await page.locator('#mod-motion .tlrow.tk-video').first().boundingBox()).height + 2;
  const sp = (await page.locator('#mod-motion .tltracks').boundingBox()).width / (10 + 5);
  await arrastrar(page, 'tres', 4 * sp, h); // V3 -> V2 y +4 s: 6–10 (tapa a «dos»)
  const t = await page.evaluate(() => ['tres', 'dos'].map(id => { const L = window.__CS.MODS.motion.layer(id); return L ? [L.start, L.end] : null; }));
  expect(await nombrePista(page, 'tres')).toBe('V2');
  expect(t[0][0]).toBeGreaterThan(5.5);
  const solapes = await page.evaluate(() => { const d = window.__CS.MODS.motion.doc; let n = 0; for (const a of d.layers) for (const b of d.layers) if (a.id < b.id && a.track === b.track && a.start < b.end - 1e-6 && b.start < a.end - 1e-6) n++; return n; });
  expect(solapes).toBe(0);
});

test('las pruebas de siempre: el cabezal no se mueve al arrastrar un clip y una pista bloqueada no se arrastra', async ({ page }) => {
  await preparar(page);
  await page.evaluate(() => { window.__CS.MODS.motion.T.t = 2; });
  const sp = (await page.locator('#mod-motion .tltracks').boundingBox()).width / 15;
  await arrastrar(page, 'dos', sp, 0);
  expect(await page.evaluate(() => window.__CS.MODS.motion.T.t)).toBe(2);
  const antes = await page.evaluate(() => window.__CS.MODS.motion.layer('dos').start);
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.toggleTrack(ed.doc.tracks.find(t => t.name === 'V2'), 'locked'); });
  await arrastrar(page, 'dos', sp, 0);
  expect(await page.evaluate(() => window.__CS.MODS.motion.layer('dos').start)).toBe(antes);
});

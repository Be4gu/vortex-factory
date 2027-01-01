// Editar con la reproducción en marcha: el sonido (WebAudio) tiene que seguir al clip cuando cambian su principio o su final.
// Antes, una fuente ya lanzada se daba por buena mientras el cabezal coincidiera con ella, aunque el clip hubiera cambiado de final
// (el sonido se cortaba antes que el vídeo) o de principio mientras esperaba su turno (arrancaba antes de tiempo, con el trozo recortado).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { nuevaAnimacion } = require('./servidor-simulado');

/* audio generado en la página (sin archivos): 12 s; se anotan los arranques de cada fuente de sonido y las paradas.
   El reloj de audio de Chromium sin tarjeta de sonido corre más rápido que el real: se sustituye por el real (como en fase-p0-audio) */
async function preparar(page) {

  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  await page.evaluate(async () => {
    const Au = await import('/src/services/audio.js');
    const oc = new OfflineAudioContext(1, 44100 * 12, 44100), o = oc.createOscillator(); o.frequency.value = 220; o.connect(oc.destination); o.start();
    Au.AUD.set('voz', { buffer: await oc.startRendering(), peaks: new Float32Array(1) });
    const base = performance.now();
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { configurable: true, get() { return (performance.now() - base) / 1000; } });
    const arranques = [], orig = AudioContext.prototype.createBufferSource;
    window.__arranques = arranques;
    AudioContext.prototype.createBufferSource = function () {
      const s = orig.call(this), st = s.start.bind(s), sp = s.stop.bind(s), ac = this, a = { vivo: false };
      s.start = (when, off, dur) => { Object.assign(a, { espera: when - ac.currentTime, off, dur, fin: off + dur, vivo: true, en: ac.currentTime }); arranques.push(a); return st(when, off, dur); };
      s.stop = (...x) => { a.vivo = false; return sp(...x); };
      return s;
    };
  });
}
const clip = (page, def) => page.evaluate(d => {
  const ed = window.__CS.MODS.motion;
  ed.doc.dur = 12;
  ed.doc.layers = [{ id: 'a1', name: 'a1', type: 'audio', src: 'voz', start: d.start, end: d.end, from: d.from, vol: .88, muted: false, inAnim: 'none', outAnim: 'none' }];
  ed.T.t = d.t; ed.T.setPlaying(true);
}, def);
/* espera a que el arranque se asiente (sin fuentes nuevas durante 400 ms): así un reinicio por desfase del primer fotograma no se confunde con la reacción a la edición */
async function estable(page) {
  for (let ult = -1, desde = Date.now(), i = 0; i < 100; i++) {
    const n = await page.evaluate(() => window.__arranques.length);
    if (n !== ult || !n) { ult = n; desde = Date.now(); } else if (Date.now() - desde > 400) return;
    await page.waitForTimeout(50);
  }
}
const sonando = page => page.evaluate(() => window.__arranques.filter(a => a.vivo).map(a => ({ off: +a.off.toFixed(3), fin: +a.fin.toFixed(3), espera: +a.espera.toFixed(3) })));

test('alargar el final de un clip de audio mientras suena: el sonido llega hasta el nuevo final', async ({ page }) => {
  test.setTimeout(60000);
  await preparar(page);
  await clip(page, { start: 1, end: 3, from: 4, t: 1 }); // el clip suena del segundo 4 al 6 del archivo
  await estable(page);
  expect(await sonando(page)).toHaveLength(1);
  // se arrastra el borde final hacia lo cortado: ahora el clip dura hasta el segundo 9 del archivo
  await page.evaluate(() => { window.__CS.MODS.motion.layer('a1').end = 6; });
  await page.waitForTimeout(500);
  const vivas = await sonando(page);
  expect(vivas, `debe quedar una sola fuente sonando: ${JSON.stringify(vivas)}`).toHaveLength(1);
  expect(vivas[0].fin, 'la fuente tiene que cubrir hasta el nuevo final (segundo 9 del archivo)').toBeGreaterThan(8.99);
});

test('recortar el principio de un clip que aún no ha empezado: el sonido espera al nuevo principio', async ({ page }) => {
  test.setTimeout(60000);
  await preparar(page);
  await clip(page, { start: 2, end: 4.5, from: 3, t: 1.1 }); // dentro de la precarga (1 s antes): su fuente espera ~0,9 s
  await estable(page);
  expect(await page.evaluate(() => window.__arranques.length)).toBeGreaterThan(0);
  // se recorta el principio (como trimStart): empieza en 2,3 y el trozo pasa a empezar en el segundo 3,3 del archivo
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.trimStart(ed.layer('a1'), 2.3); });
  await page.waitForTimeout(150);
  const vivas = await page.evaluate(() => window.__arranques.filter(a => a.vivo).map(a => ({ off: +a.off.toFixed(3), espera: +a.espera.toFixed(3) })));
  expect(vivas, `debe quedar una sola fuente: ${JSON.stringify(vivas)}`).toHaveLength(1);
  expect(vivas[0].off, 'tiene que arrancar en el nuevo from (3,3), no en el trozo recortado (3)').toBeGreaterThan(3.29);
});

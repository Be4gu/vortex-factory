// Fase P.0 (seguimiento): audio vinculado (WebAudio) en los cortes.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { nuevaAnimacion } = require('./servidor-simulado');


/* ---------- audio vinculado: tres cortes, cada tramo debe sonar desde su `from` sin reinicios en bucle ---------- */
test('P.0: audio vinculado, cada tramo arranca en su `from` y no hay reinicios en bucle', async ({ page }) => {
  test.setTimeout(60000);
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const Au = await import('/src/services/audio.js');
    // audio generado en la página (sin archivos): 8 s, un tono que sube con el tiempo
    const oc = new OfflineAudioContext(1, 44100 * 8, 44100), o = oc.createOscillator(); o.frequency.setValueAtTime(200, 0); o.frequency.linearRampToValueAtTime(1200, 8); o.connect(oc.destination); o.start();
    const buf = await oc.startRendering(); Au.AUD.set('voz', { buffer: buf, peaks: new Float32Array(1) });
    // se registran los arranques de cada fuente de sonido: segundo del archivo y espera programada
    // el reloj de audio de Chromium sin pantalla ni tarjeta de sonido corre ~4/3 más rápido que el real: se sustituye por el reloj real
    // (en un equipo con tarjeta de sonido los dos van a la par), si no el desfase sería un artefacto de la prueba
    const base = performance.now();
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { configurable: true, get() { return (performance.now() - base) / 1000; } });
    const arranques = [], orig = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      const s = orig.call(this), st = s.start.bind(s), ac = this;
      s.start = (when, off, dur) => { arranques.push({ espera: +(when - ac.currentTime).toFixed(3), off: +off.toFixed(3) }); return st(when, off, dur); };
      return s;
    };
    const ed = window.__CS.MODS.motion;
    const mk = (id, start, end, from) => ({ id, name: id, type: 'audio', src: 'voz', start, end, from, vol: 1, muted: false, inAnim: 'none', outAnim: 'none' });
    // tres cortes seguidos del mismo audio en 5 s: from 0, 5 y 2,5
    ed.doc.dur = 6; ed.doc.layers = [mk('a1', 0, 2, 0), mk('a2', 2, 3.5, 5), mk('a3', 3.5, 5, 2.5)];
    ed.T.t = 0; ed.T.setPlaying(true);
    await new Promise(done => { const paso = () => { if (ed.T.t >= 5) done(); else requestAnimationFrame(paso); }; requestAnimationFrame(paso); });
    ed.T.setPlaying(false);
    AudioContext.prototype.createBufferSource = orig;
    return arranques;
  });
  const quiere = [0, 5, 2.5];
  expect(r.length, `reinicios en bucle: ${JSON.stringify(r)}`).toBeLessThanOrEqual(quiere.length + 1);
  for (const from of quiere) expect(r.some(a => Math.abs(a.off - from) < .05), `el tramo con from ${from} debe empezar en su from (arranques: ${JSON.stringify(r)})`).toBe(true);
});


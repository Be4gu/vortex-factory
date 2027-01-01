// Fluidez de la reproducción (16/11/2026): la vuelta del bucle llega preparada, un vídeo que se queda atrás alcanza al cabezal
// sin un salto detrás de otro, y nunca hay más <video> abiertos de los que el navegador puede atender a la vez.
// El vídeo se genera en la página (rojo 0-1 s, verde 1-2 s); no hay archivos de prueba nuevos. En el Chromium de las pruebas ese vídeo corre
// un poco más deprisa que el reloj, así que el desfase que se admite es holgado (0,2 s, como en mejora-v): lo que se mide es que no haya saltos ni parones.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const { hacerMp4, nuevaAnimacion } = require('./servidor-simulado');

/* abre el Lienzo libre con las capas de vídeo dadas ([id, start, end, from]), todas del mismo archivo y sin sonido propio (`silent`),
   y deja en window.__saltos la cuenta de saltos (cambios de currentTime) que se piden a cualquier <video> */
async function montar(page, capas, dur) {
  await abrirApp(page, 'motion');
  await nuevaAnimacion(page);
  const b64 = await hacerMp4(page);
  await page.evaluate(async ({ b64, capas, dur }) => {
    const M = await import('/src/services/media.js');
    M.URLS.set('fuente', URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'video/mp4' })));
    const ed = window.__CS.MODS.motion, D = window.__CS.editorDefaults;
    const mk = ([id, start, end, from]) => ({ id, name: id, ...D.video('fuente', 'fuente.mp4', ed.DW, ed.DH), silent: true, x: ed.DW / 2, y: ed.DH / 2, start, end, from, opacity: 1, rot: 0 });
    ed.doc.dur = dur; ed.doc.layers = capas.map(mk);
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    window.__saltos = 0;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { configurable: true, get: d.get, set(v) { window.__saltos++; d.set.call(this, v); } });
    ed.T.t = 0; ed.dirty = true;
  }, { b64, capas, dur });
  // los vídeos del primer instante, cargados y quietos en su sitio
  await page.waitForFunction(async () => { const A = await import('/src/engine/assets.js'); const vs = [...A.VID.values()]; return vs.length > 0 && vs.every(v => v.readyState >= 2 && !v.seeking); });
}

test('bucle: lo que se ve al volver al principio espera ya colocado y arranca sin saltar', async ({ page }) => {
  test.setTimeout(60000);
  await montar(page, [['a', 0, 1.2, 0], ['b', 1.2, 2.4, .7]], 2.4);
  const r = await page.evaluate(async () => {
    const A = await import('/src/engine/assets.js'), ed = window.__CS.MODS.motion;
    const out = { preparado: false, vuelta: false, saltosTrasVolver: -1, parados: 0, muestras: 0, desfase: 0 };
    ed.T.loop = true; ed.T.t = 0; ed.T.setPlaying(true);
    let antes = 0, s0 = 0; const fin = performance.now() + 9000;
    await new Promise(done => {
      const paso = () => {
        const t = ed.T.t, va = A.VID.get('a');
        if (!out.vuelta && t < antes - 1) { out.vuelta = true; s0 = window.__saltos; }
        antes = t;
        // antes de llegar al final, el elemento de «a» ya está cargado y quieto en su primer fotograma
        if (!out.vuelta && t > 1.9 && t < 2.35 && va && va.paused && !va.seeking && va.readyState >= 2 && Math.abs(va.currentTime) < .06) out.preparado = true;
        if (out.vuelta && t > .12 && t < .7) {
          out.muestras++;
          if (!va || va.paused || va.seeking || va.readyState < 2) out.parados++;
          else out.desfase = Math.max(out.desfase, Math.abs(va.currentTime - t));
        }
        if ((out.vuelta && t > .7) || performance.now() > fin) { out.saltosTrasVolver = window.__saltos - s0; done(); } else requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    });
    ed.T.setPlaying(false);
    return out;
  });
  expect(r.vuelta, 'el bucle ha vuelto al principio').toBe(true);
  expect(r.preparado, 'el primer tramo estaba colocado antes de volver').toBe(true);
  expect(r.muestras).toBeGreaterThan(15);
  expect(r.parados, 'fotogramas con el vídeo parado o saltando tras volver').toBe(0);
  expect(r.desfase).toBeLessThan(.2);
  // tras volver solo se coloca el tramo siguiente («b»): ningún salto del que ya se está viendo
  expect(r.saltosTrasVolver).toBeLessThanOrEqual(2);
});

test('un vídeo que se queda atrás alcanza al cabezal acelerando, sin saltar; si queda muy lejos, salta una vez por delante y lo espera', async ({ page }) => {
  test.setTimeout(60000);
  await montar(page, [['a', 0, 2, 0]], 2);
  const r = await page.evaluate(async () => {
    const A = await import('/src/engine/assets.js'), ed = window.__CS.MODS.motion, v = () => A.VID.get('a');
    const hasta = t1 => new Promise(done => { const fin = performance.now() + 6000, paso = () => (ed.T.t >= t1 || performance.now() > fin ? done() : requestAnimationFrame(paso)); requestAnimationFrame(paso); });
    ed.T.loop = false; ed.T.t = 0; ed.T.setPlaying(true);
    await hasta(.2);
    // 1) el cabezal se adelanta 0,3 s: se recupera con la velocidad
    let s0 = window.__saltos, rapido = 1; ed.T.t += .3;
    const mira = () => { rapido = Math.max(rapido, v() ? v().playbackRate : 1); if (ed.T.playing && ed.T.t < 1.1) requestAnimationFrame(mira); }; requestAnimationFrame(mira);
    await hasta(1.1);
    const cerca = { saltos: window.__saltos - s0, desfase: Math.abs(v().currentTime - ed.T.t), parado: v().paused, rapido };
    // 2) ahora el cabezal vuelve 0,9 s atrás de golpe: un solo salto, por delante del cabezal, y sigue en marcha
    s0 = window.__saltos; ed.T.t = .2;
    await hasta(1.1);
    const lejos = { saltos: window.__saltos - s0, desfase: Math.abs(v().currentTime - ed.T.t), parado: v().paused };
    ed.T.setPlaying(false);
    return { cerca, lejos };
  });
  expect(r.cerca.saltos, 'un retraso pequeño no pide ningún salto').toBe(0);
  expect(r.cerca.rapido, 'el vídeo aceleró para alcanzar al cabezal').toBeGreaterThan(1.05);
  expect(r.cerca.parado).toBe(false);
  expect(r.cerca.desfase).toBeLessThan(.2);
  expect(r.lejos.saltos, 'un retraso grande se resuelve con un salto (no con uno detrás de otro)').toBeLessThanOrEqual(2);
  expect(r.lejos.saltos).toBeGreaterThanOrEqual(1);
  expect(r.lejos.parado).toBe(false);
  expect(r.lejos.desfase).toBeLessThan(.2);
});

test('cortes muy seguidos: nunca hay más <video> abiertos que conexiones puede dar el navegador, y el corte siguiente espera colocado', async ({ page }) => {
  test.setTimeout(60000);
  // ocho tramos de 0,25 s del mismo archivo, saltando de un lado a otro
  const capas = [0, 1.2, .3, 1.5, .6, 1.7, .1, 1.3].map((from, i) => ['c' + i, i * .25, (i + 1) * .25, from]);
  await montar(page, capas, 2);
  const r = await page.evaluate(async () => {
    const M = await import('/src/services/media.js'), A = await import('/src/engine/assets.js'), ed = window.__CS.MODS.motion;
    const out = { max: 0, tope: M.MAX_VIVOS, listos: 0, cortes: 0 }; const visto = new Set();
    ed.T.loop = false; ed.T.t = 0; ed.T.setPlaying(true);
    await new Promise(done => {
      const fin = performance.now() + 6000;
      const paso = () => {
        const t = ed.T.t; out.max = Math.max(out.max, M.videosAbiertos());
        // justo antes de cada corte: ¿el tramo que entra tiene ya su elemento quieto en su inicio?
        for (const L of ed.doc.layers) if (L.start > 0 && t > L.start - .08 && t < L.start && !visto.has(L.id)) {
          visto.add(L.id); out.cortes++;
          const v = A.VID.get(L.id); if (v && v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - L.from) < .06) out.listos++;
        }
        if (t < 1.95 && ed.T.playing && performance.now() < fin) requestAnimationFrame(paso); else done();
      };
      requestAnimationFrame(paso);
    });
    ed.T.setPlaying(false);
    return out;
  });
  expect(r.tope).toBeLessThanOrEqual(5); // el navegador abre 6 conexiones con el mismo sitio: una queda para el resto de la app
  expect(r.max).toBeLessThanOrEqual(r.tope);
  expect(r.cortes).toBeGreaterThanOrEqual(6);
  expect(r.listos, 'cortes que llegaron con su vídeo preparado').toBeGreaterThanOrEqual(r.cortes - 1);
});

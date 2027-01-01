// Mejoras de Ana, tarea 8: forma de onda del sonido de los vídeos, dentro de su barra de la línea de tiempo.
// (Desde la tarea 10 un vídeo con sonido son dos capas: la onda va en la barra de la capa de audio vinculada; la de un vídeo
// de un proyecto de antes, que suena por su cuenta, sigue en la barra del propio vídeo.)
// El vídeo y su sonido se generan por código en la propia página (sin archivos de prueba).
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

test('un vídeo con audio enseña su onda alineada con el sonido y recortada con él; uno sin audio no enseña nada', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.T.t = 0;
    // WebM (VP8 + Opus) grabado en el propio navegador: el Chromium de Playwright no decodifica el AAC de los MP4
    window.__hazVideo = (secs, nombre, conSonido) => new Promise((resolve, reject) => {
      const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const c = cv.getContext('2d');
      const pinta = setInterval(() => { c.fillStyle = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); c.fillRect(0, 0, 160, 90); }, 30);
      const stream = cv.captureStream(30), ac = new AudioContext();
      if (conSonido) {
        const dest = ac.createMediaStreamDestination(), buf = ac.createBuffer(1, ac.sampleRate * secs, ac.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) { const t = i / ac.sampleRate; d[i] = t < secs / 2 ? Math.sin(t * 2 * Math.PI * 440) * .8 : 0; } // suena solo la primera mitad
        const src = ac.createBufferSource(); src.buffer = buf; src.connect(dest); src.start();
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      }
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' }), trozos = [];
      rec.ondataavailable = e => trozos.push(e.data);
      rec.onstop = () => { clearInterval(pinta); ac.close(); resolve(new File(trozos, nombre, { type: 'video/webm' })); };
      rec.onerror = e => reject(e.error || e);
      rec.start(); setTimeout(() => rec.stop(), secs * 1000);
    });
  });
  const ids = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    ed.T.t = 0; const con = await ed.addFile(await window.__hazVideo(3, 'con.webm', true), null);
    ed.T.t = 0; const sin = await ed.addFile(await window.__hazVideo(3, 'sin.webm', false), null);
    return { con: ed.doc.layers.find(l => l.type === 'audio' && l.link === con.link).id, vcon: con.id, sin: sin.id }; // la onda del vídeo con sonido va en su capa de audio
  });
  const ondaDe = id => page.locator(`#mod-motion .tlbar[data-id="${id}"] canvas.tlbarwave`);
  const pixeles = (loc, x0, x1) => loc.evaluate((cv, [a, b]) => {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0;
    for (let x = Math.floor(cv.width * a); x < Math.floor(cv.width * b); x++) for (let y = 0; y < cv.height; y++) if (d[(y * cv.width + x) * 4 + 3]) n++;
    return n;
  }, [x0, x1]);

  await expect(ondaDe(ids.con)).toHaveCount(1, { timeout: 15000 });
  expect(await pixeles(ondaDe(ids.con), 0, .25)).toBeGreaterThan(100); // suena en la primera mitad…
  expect(await pixeles(ondaDe(ids.con), .7, 1)).toBeLessThan(40); // …y en la segunda hay silencio
  // el vídeo sin pista de audio no enseña nada
  await expect(page.locator(`#mod-motion .tlbar[data-id="${ids.sin}"]`)).toHaveCount(1);
  await expect(ondaDe(ids.sin)).toHaveCount(0);

  // el vídeo que tiene su sonido en otra capa no repite la onda en su barra
  await expect(page.locator(`#mod-motion .tlbar[data-id="${ids.vcon}"]`)).toHaveCount(1);
  await expect(ondaDe(ids.vcon)).toHaveCount(0);
  // recortar el principio: la onda se recorta con el clip (desde el segundo 1,8 ya no suena (la mitad sonora acaba en 1,5))
  await page.evaluate(id => { const ed = window.__CS.MODS.motion, L = ed.doc.layers.find(l => l.id === id); ed.trimStart(L, 1.8); ed.commit(); ed.refresh(true); }, ids.con);
  expect(await pixeles(ondaDe(ids.con), 0, 1)).toBeLessThan(40);
  // un vídeo de un proyecto de antes (suena por su cuenta, sin capa de audio): la onda sigue en su propia barra
  await page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.doc.layers = ed.doc.layers.filter(l => l.type !== 'audio'); const V = ed.layer(id); delete V.silent; delete V.link; ed.commit(); ed.refresh(true); }, ids.vcon);
  await expect(ondaDe(ids.vcon)).toHaveCount(1);
});

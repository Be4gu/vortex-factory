// Shorts S3: «fondo desenfocado» y «tapar» en la capa de vídeo (visor, miniaturas y exportación usan el mismo dibujo).
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

/* Vídeo de prueba hecho en la página con el exportador de la app: fondo verde y, en x 0,1–0,4 / y 0,1–0,4, un tablero
   de ajedrez rojo y azul de 8 px (mucho detalle). */
async function prepararVideo(page) {
  await page.evaluate(async () => {
    const E = await import('/src/services/export.js');
    window.__descargas = [];
    E.setDownloads({ async save({ filename, data }) { window.__descargas.push({ filename, data }); return { status: 'saved' }; } });
    window.__hazVideo = async (nombre = 'plano.mp4') => {
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const c = cv.getContext('2d');
      const renderAt = () => {
        c.fillStyle = '#33aa33'; c.fillRect(0, 0, 320, 180);
        for (let y = 18; y < 72; y += 8) for (let x = 32; x < 128; x += 8) { c.fillStyle = ((x - 32 + y - 18) / 8) % 2 ? '#ffffff' : '#000000'; c.fillRect(x, y, 8, 8); }
      };
      window.__descargas.length = 0;
      await E.exportVideo({ canvas: cv, renderAt, duration: 2, fps: 30, filename: 'fuente', onStatus: () => {}, onProgress: () => {}, audio: null });
      const out = window.__descargas.pop(); return new File([out.data], nombre, { type: 'video/mp4' });
    };
    /* pinta la escena a media resolución en el instante t y devuelve la función para leer píxeles */
    window.__pinta = async t => {
      const ed = window.__CS.MODS.motion, { prepareVideos } = await import('/src/services/media.js');
      ed.T.setPlaying(false); ed.T.t = t;
      const cv = document.createElement('canvas'); cv.width = ed.DW / 2; cv.height = ed.DH / 2; const c = cv.getContext('2d'); c.scale(.5, .5);
      await prepareVideos(ed.doc, t); ed.renderDoc(c, t, false, ed.doc);
      return c;
    };
    /* desviación típica de la luminosidad y media de un rectángulo (px del lienzo a media resolución) */
    window.__medida = (c, x, y, w, h) => {
      const d = c.getImageData(x, y, w, h).data, n = d.length / 4; let s = 0, s2 = 0;
      for (let i = 0; i < d.length; i += 4) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; s += l; s2 += l * l; }
      const m = s / n; return { media: m, desv: Math.sqrt(Math.max(0, s2 / n - m * m)) };
    };
  });
}
const nuevaAnimacion = page => page.evaluate(async () => {
  const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Short de prueba');
  ed.setAspect('9:16'); ed.T.setPlaying(false); ed.T.t = 0;
});

test('fondo desenfocado: hay imagen fuera del recuadro del clip, oscura y borrosa; sin la opción, negro', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    ed.T.t = 0; const L = await ed.addFile(await window.__hazVideo(), null);
    Object.assign(L, { frame: true, w: 1080, fh: 608, x: 540, y: 960, end: 2 }); ed.doc.dur = 2; ed.refresh(true);
    const sin = window.__medida(await window.__pinta(.5), 30, 40, 480, 200); // arriba del recuadro del clip
    const png0 = (await window.__pinta(.5)).canvas.toDataURL();
    L.fondoBorroso = true; L.tapar = [[.08, .08, .34, .34]];
    const png = [png0, (await window.__pinta(.5)).canvas.toDataURL()]; delete L.tapar;
    const con = window.__medida(await window.__pinta(.5), 30, 40, 480, 200);
    const dentro = window.__medida(await window.__pinta(.5), 250, 380, 40, 40); // dentro del clip: el vídeo nítido
    L.opacity = .5; const medio = window.__medida(await window.__pinta(.5), 30, 40, 480, 200);
    L.opacity = 1; L.hidden = true; const oculto = window.__medida(await window.__pinta(.5), 30, 40, 480, 200);
    return { sin, con, dentro, medio, oculto, png };
  });
  // capturas de revisión (la carpeta revision/ no se versiona)
  fs.mkdirSync('revision/shorts-s3', { recursive: true });
  ['sin', 'con'].forEach((n, i) => fs.writeFileSync('revision/shorts-s3/' + n + '-fondo-y-tapar.png', Buffer.from(r.png[i].split(',')[1], 'base64')));
  expect(r.con.media).toBeGreaterThan(r.sin.media + 25); // hay imagen donde antes solo había el fondo liso
  expect(r.con.media).toBeLessThan(110);   // oscurecida
  expect(r.con.desv).toBeLessThan(25);     // desenfocada: sin detalle
  expect(r.medio.media).toBeLessThan(r.con.media * .75); // respeta la opacidad del clip
  expect(Math.abs(r.oculto.media - r.sin.media)).toBeLessThan(2);  // respeta la ocultación
});

test('tapar: la zona pierde el detalle y las demás no; sigue el encuadre', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion;
    ed.T.t = 0; const L = await ed.addFile(await window.__hazVideo(), null);
    Object.assign(L, { frame: true, w: 1080, fh: 608, x: 540, y: 960, end: 2 }); ed.doc.dur = 2; ed.refresh(true);
    // el tablero está en x 0,1–0,4 / y 0,1–0,4 del plano: en el lienzo a media resolución, x 54–216 y y 328+30–328+120 aprox.
    const caja = () => [70, 380, 130, 60];
    const sin = window.__medida(await window.__pinta(.5), ...caja());
    L.zoom = 1.4; L.ox = -.5; L.oy = 0; const zoomSin = window.__medida(await window.__pinta(.5), 60, 330, 110, 100);
    L.zoom = 1; L.ox = 0;
    L.tapar = [[.08, .08, .34, .34]];
    const con = window.__medida(await window.__pinta(.5), ...caja());
    // con zoom y desplazamiento la zona se mueve con el encuadre: sigue tapada
    L.zoom = 1.4; L.ox = -.5; L.oy = 0;
    const lienzo = await window.__pinta(.5);
    const zoomCon = window.__medida(lienzo, 60, 330, 110, 100);
    const resto = window.__medida(await window.__pinta(.5), 400, 330, 100, 100); // verde liso, sin detalle ni cambio
    return { sin, con, zoomSin, zoomCon, resto };
  });
  expect(r.sin.desv).toBeGreaterThan(40);
  expect(r.con.desv).toBeLessThan(r.sin.desv / 4);
  expect(r.zoomSin.desv).toBeGreaterThan(40);
  expect(r.zoomCon.desv).toBeLessThan(r.zoomSin.desv / 3);
  expect(r.resto.desv).toBeLessThan(10);
});

test('normalizar: fondoBorroso booleano y tapar recortado a 0–1; lo inválido se descarta', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { saneaShortVideo } = await import('/src/model/scene.js');
    return [
      saneaShortVideo({ fondoBorroso: true, tapar: [[.1, .2, .3, .1], [-1, 0.5, 2, 0.5], [1, 2, 3], 'x', [0, 0, 0, .5], ['a', 0, 1, 1]] }),
      saneaShortVideo({ fondoBorroso: 'sí', tapar: 5 }),
    ];
  });
  expect(r[0]).toEqual({ fondoBorroso: true, tapar: [[.1, .2, .3, .1], [0, .5, 1, .5]] });
  expect(r[1]).toEqual({});
});

test('inspector: casilla «Fondo desenfocado» y zonas «Tapar» que se añaden y se quitan', async ({ page }) => {
  await abrirApp(page, 'motion', { query: '?webcodecs=vp9' });
  await prepararVideo(page); await nuevaAnimacion(page);
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; const L = await ed.addFile(await window.__hazVideo(), null); ed.setSelection([L.id]); ed.refresh(true); });
  const sec = page.locator('details', { hasText: 'Fondo y tapar' });
  await sec.locator('summary').click();
  await sec.getByLabel('Fondo desenfocado').check();
  await sec.getByRole('button', { name: '+ Tapar zona' }).click();
  await sec.getByRole('button', { name: '+ Tapar zona' }).click();
  await expect(sec.locator('.tapar-fila')).toHaveCount(2);
  await sec.getByRole('button', { name: 'Eliminar zona' }).first().click();
  await expect(sec.locator('.tapar-fila')).toHaveCount(1);
  const L = await page.evaluate(() => { const l = window.__CS.MODS.motion.doc.layers.find(x => x.type === 'video'); return { f: l.fondoBorroso, t: l.tapar }; });
  expect(L.f).toBe(true); expect(L.t).toEqual([[.05, .05, .3, .1]]);
});

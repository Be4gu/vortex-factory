// Mejoras de Ana, tarea 10: un vídeo con sonido son dos capas vinculadas (vídeo sin sonido propio + audio con el mismo tramo),
// como en DaVinci. Mover, recortar, cortar y borrar afectan a las dos; «Desvincular» las separa y «Vincular» las junta.
// El vídeo se graba por código en la propia página (WebM VP8 + Opus): no hay archivos de prueba.
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });

async function preparar(page) {
  await abrirApp(page, 'motion');
  await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion; await ed.newProject({ ...ed.blankDoc(), bg: 'solido', bgColor: '#000000' }, 'Prueba'); ed.T.setPlaying(false); ed.T.t = 0;
    ed.doc.dur = 10; // sitio de sobra para mover y cortar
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
}
/* importa un vídeo en el segundo `t` y devuelve los datos de sus capas */
const importar = (page, nombre, conSonido, t = 0) => page.evaluate(async ([n, cs, t0]) => {
  const ed = window.__CS.MODS.motion; ed.T.t = t0;
  const V = await ed.addFile(await window.__hazVideo(3, n, cs), null);
  return V.id;
}, [nombre, conSonido, t]);
/* capas de vídeo y de audio (con lo que importa de cada una) */
const capas = page => page.evaluate(() => window.__CS.MODS.motion.doc.layers.map(L => ({ id: L.id, type: L.type, src: L.src, link: L.link || null, silent: !!L.silent, start: L.start, end: L.end, from: L.from || 0 })));
const por = (cs, type) => cs.filter(c => c.type === type);

test('importar un vídeo con sonido da dos capas vinculadas: el vídeo sin sonido propio y el audio con el mismo tramo y su onda', async ({ page }) => {
  await preparar(page);
  const vid = await importar(page, 'con.webm', true, 1);
  const cs = await capas(page), [V] = por(cs, 'video'), [A] = por(cs, 'audio');
  expect(cs.length).toBe(2); expect(V.id).toBe(vid);
  expect(A.src).toBe(V.src); expect(A.link).toBeTruthy(); expect(A.link).toBe(V.link);
  expect(V.silent).toBe(true); expect(A.silent).toBe(false);
  expect([A.start, A.end, A.from]).toEqual([V.start, V.end, V.from]);
  expect(V.start).toBeCloseTo(1, 1);
  // dos clips en la línea de tiempo, el vídeo en V1 y el audio en A1 (debajo de la línea), y la onda solo en la barra del audio
  const filas = await page.locator('#mod-motion .tlbody .tlrow .tlbar').evaluateAll(bs => bs.map(b => [b.getAttribute('data-id'), b.closest('.tlrow').classList.contains('tk-audio')]));
  expect(filas).toEqual([[V.id, false], [A.id, true]]);
  await expect(page.locator(`#mod-motion .tlbar[data-id="${A.id}"] canvas.tlbarwave`)).toHaveCount(1);
  await expect(page.locator(`#mod-motion .tlbar[data-id="${V.id}"] canvas.tlbarwave`)).toHaveCount(0);
  await expect(page.locator(`#mod-motion .tlbar[data-id="${A.id}"].linked .tllink`)).toHaveCount(1);
  await expect(page.locator(`#mod-motion .tlbar[data-id="${V.id}"].linked .tllink`)).toHaveCount(1);
  // un solo paso de Deshacer quita las dos capas
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await capas(page)).length).toBe(0);
});

test('un vídeo sin pista de audio sigue siendo una sola capa', async ({ page }) => {
  await preparar(page);
  await importar(page, 'sin.webm', false);
  const cs = await capas(page);
  expect(cs.length).toBe(1); expect(cs[0].type).toBe('video'); expect(cs[0].link).toBeNull(); expect(cs[0].silent).toBe(false);
});

test('mover y recortar una de las barras mueve y recorta la otra; cortar con C y borrar también afectan a las dos', async ({ page }) => {
  await preparar(page);
  await importar(page, 'con.webm', true, 0);
  let [V, A] = [por(await capas(page), 'video')[0], por(await capas(page), 'audio')[0]];
  const caja = id => page.locator(`#mod-motion .tlbar[data-id="${id}"]`).boundingBox();
  const track = await page.locator('#mod-motion .tltracks').boundingBox(), pxS = track.width / 10;
  // arrastrar la barra del AUDIO 2 s a la derecha con el ratón: el vídeo se mueve con ella
  const b = await caja(A.id);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + pxS * 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
  [V, A] = [por(await capas(page), 'video')[0], por(await capas(page), 'audio')[0]];
  expect(A.start).toBeGreaterThan(1.7); expect(V.start).toBeCloseTo(A.start, 3); expect(V.end).toBeCloseTo(A.end, 3);
  // recortar el borde izquierdo de la barra del VÍDEO 1 s: el audio se recorta igual (y suena el mismo trozo)
  const v0 = A.start, f0 = A.from, e0 = A.end, b2 = await caja(V.id);
  await page.mouse.move(b2.x + 3, b2.y + b2.height / 2); await page.mouse.down(); await page.mouse.move(b2.x + 3 + pxS, b2.y + b2.height / 2, { steps: 8 }); await page.mouse.up();
  [V, A] = [por(await capas(page), 'video')[0], por(await capas(page), 'audio')[0]];
  expect(V.start).toBeGreaterThan(v0 + .7); expect(A.start).toBeCloseTo(V.start, 3); expect(A.from).toBeCloseTo(V.from, 3); expect(V.from).toBeGreaterThan(f0 + .7); expect(A.end).toBeCloseTo(e0, 3);
  // cortar en el cabezal (C): cuatro capas, dos parejas vinculadas
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; const L = ed.doc.layers.find(l => l.type === 'audio'); ed.T.t = (L.start + L.end) / 2; ed.setSelection([L.id]); });
  await page.keyboard.press('c');
  const cs = await capas(page), links = new Set(cs.map(c => c.link));
  expect(cs.length).toBe(4); expect(links.size).toBe(2); expect(cs.every(c => c.link)).toBe(true);
  for (const l of links) { const par = cs.filter(c => c.link === l); expect(par.map(p => p.type).sort()).toEqual(['audio', 'video']); expect(par[0].start).toBeCloseTo(par[1].start, 3); expect(par[0].end).toBeCloseTo(par[1].end, 3); expect(par.every(p => p.silent === (p.type === 'video'))).toBe(true); }
  // borrar con Supr una de las capas borra su pareja (las otras dos se quedan)
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.setSelection([ed.doc.layers.find(l => l.type === 'video').id]); });
  await page.keyboard.press('Delete');
  const resto = await capas(page);
  expect(resto.length).toBe(2); expect(resto.map(c => c.type).sort()).toEqual(['audio', 'video']);
});

test('desvincular (Ctrl+Alt+L, menú Editar o menú de la barra): se recorta solo el audio o solo el vídeo; Vincular las junta de nuevo', async ({ page }) => {
  await preparar(page);
  await importar(page, 'con.webm', true, 0);
  let cs = await capas(page); const V = por(cs, 'video')[0], A = por(cs, 'audio')[0];
  const sel = () => page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.setSelection([id]); ed.refresh(false); }, V.id);
  await sel();
  await page.locator('#mod-motion .stage').focus().catch(() => {});
  await page.keyboard.press('Control+Alt+l');
  cs = await capas(page); expect(cs.every(c => !c.link)).toBe(true);
  expect(por(cs, 'video')[0].silent).toBe(true); // el vídeo sigue sin sonido propio: el sonido es de la capa de audio
  // recortar solo el audio no cambia el vídeo…
  await page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.setSelection([id]); ed.setClip(ed.layer(id), 'start', 1); ed.commit(); ed.refresh(true); }, A.id);
  cs = await capas(page); expect(por(cs, 'audio')[0].start).toBeCloseTo(1, 2); expect(por(cs, 'video')[0].start).toBe(V.start); expect(por(cs, 'video')[0].from).toBe(V.from);
  // …y recortar solo el vídeo no cambia el audio
  await page.evaluate(id => { const ed = window.__CS.MODS.motion, L = ed.layer(id); ed.setSelection([id]); ed.setClip(L, 'end', 2); ed.commit(); ed.refresh(true); }, V.id);
  cs = await capas(page); expect(por(cs, 'video')[0].end).toBeCloseTo(2, 2); expect(por(cs, 'audio')[0].end).toBeCloseTo(A.end, 3);
  // borrar solo el vídeo deja el audio
  // — Vincular desde el menú Editar con las dos seleccionadas (Mayús + clic en la lista de la línea de tiempo)
  await page.evaluate(([v, a]) => { const ed = window.__CS.MODS.motion; ed.setSelection([v, a]); ed.refresh(false); }, [V.id, A.id]);
  await page.locator('#mod-motion .menubar button', { hasText: 'Editar' }).click();
  await expect(page.getByRole('menuitem', { name: /^Desvincular audio y vídeo/ })).toBeDisabled();
  await page.getByRole('menuitem', { name: /^Vincular audio y vídeo/ }).click();
  cs = await capas(page); expect(new Set(cs.map(c => c.link)).size).toBe(1); expect(cs.every(c => c.link)).toBe(true);
  // desvincular desde el menú contextual de la barra
  await page.locator(`#mod-motion .tlbar[data-id="${A.id}"]`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Desvincular audio y vídeo/ }).click();
  cs = await capas(page); expect(cs.every(c => !c.link)).toBe(true);
});

test('el sonido sale de la capa de audio: con ella suena en la exportación; sin ella el vídeo sale mudo; los proyectos antiguos suenan como siempre', async ({ page }) => {
  await preparar(page);
  await importar(page, 'con.webm', true, 0);
  const r = await page.evaluate(async () => {
    const ed = window.__CS.MODS.motion, M = await import('/src/services/media.js'), doc = ed.doc;
    // energía de lo mezclado en los 3 s de la mezcla (el tono suena en la primera mitad)
    const energia = b => { if (!b) return null; const d = b.getChannelData(0); let e = 0; for (let i = 0; i < d.length; i++) e = Math.max(e, Math.abs(d[i])); return e; };
    const out = {};
    out.conAudio = { hay: M.hasSound(doc), e: energia(await M.mixDoc(doc, 3)) };
    // sin la capa de audio: el vídeo (silent) sale mudo
    const copia = JSON.parse(JSON.stringify(doc)); copia.layers = copia.layers.filter(l => l.type !== 'audio');
    out.sinAudio = { hay: M.hasSound(copia), e: energia(await M.mixDoc(copia, 3)) };
    // proyecto de antes: un vídeo sin `silent` ni `link` suena por sí mismo, igual que siempre
    const viejo = JSON.parse(JSON.stringify(copia)); viejo.layers.forEach(l => { delete l.silent; delete l.link; });
    out.viejo = { hay: M.hasSound(viejo), e: energia(await M.mixDoc(viejo, 3)) };
    // la capa de audio en silencio (Sin sonido) tampoco suena
    const muda = JSON.parse(JSON.stringify(doc)); muda.layers.find(l => l.type === 'audio').muted = true;
    out.muda = { hay: M.hasSound(muda) };
    return out;
  });
  expect(r.conAudio.hay).toBe(true); expect(r.conAudio.e).toBeGreaterThan(.3);
  expect(r.sinAudio.hay).toBe(false); expect(r.sinAudio.e).toBeNull();
  expect(r.viejo.hay).toBe(true); expect(r.viejo.e).toBeGreaterThan(.3);
  expect(r.muda.hay).toBe(false);
});

test('los datos nuevos son opcionales: normalizeScene y las órdenes del conector no rompen vídeos y audios vinculados', async ({ page }) => {
  await preparar(page);
  const r = await page.evaluate(async () => {
    const { normalizeScene } = window.__CS, { applyEdits } = await import('/src/model/scene.js'), { cleanLinks } = await import('/src/model/links.js');
    const V = { id: 'v', type: 'video', src: 's', start: 0, end: 3, from: 0, link: 'k', silent: true }, A = { id: 'a', type: 'audio', src: 's', start: 0, end: 3, from: 0, link: 'k' };
    const out = {};
    // una escena de Claude con capas de vídeo y audio: igual que antes (esas capas no se crean desde el conector)
    const n = normalizeScene({ dur: 5, layers: [{ type: 'text', text: 'Hola' }, V, A] }, 'motion');
    out.normalizadas = n.layers.map(l => l.type);
    // «eliminar» una de las dos capas desde editar_animacion no deja un vínculo colgando en la otra
    const doc = { dur: 5, fps: 30, bg: 'solido', dim: 0, bgColor: '#000000', layers: [JSON.parse(JSON.stringify(V)), JSON.parse(JSON.stringify(A))] };
    const ed = applyEdits(doc, { capas: [{ capa: 0, eliminar: true }] }, 'motion').doc;
    out.tras = ed.layers.map(l => ({ type: l.type, link: l.link || null }));
    // y cleanLinks quita lo que no vale: un vínculo suelto, o entre capas que no son de vídeo o audio
    const ls = [{ type: 'video', link: 'x' }, { type: 'audio', link: 'y' }, { type: 'audio', link: 'y' }, { type: 'text', link: 'y' }];
    out.limpio = [cleanLinks(ls), ls.map(l => l.link || null)];
    return out;
  });
  expect(r.normalizadas).toEqual(['text']);
  expect(r.tras).toEqual([{ type: 'audio', link: null }]);
  expect(r.limpio).toEqual([true, [null, 'y', 'y', null]]);
});

test('al elegir una capa vinculada el inspector enseña esa capa (no «2 capas»); la lista de capas marca las vinculadas', async ({ page }) => {
  await preparar(page);
  const errores = []; page.on('pageerror', e => errores.push(e.message));
  await importar(page, 'con.webm', true, 0);
  const [V, A] = [por(await capas(page), 'video')[0], por(await capas(page), 'audio')[0]];
  await page.locator(`#mod-motion .tlbar[data-id="${A.id}"]`).click();
  await expect(page.locator('#mod-motion .propsstick .colhead')).toHaveText(/con\.webm/i);
  expect(await page.evaluate(() => window.__CS.MODS.motion.userSelIds().length)).toBe(1);
  // las dos filas de la línea de tiempo se ven seleccionadas (la elegida y su pareja)
  await expect(page.locator('#mod-motion .tlbar.sel')).toHaveCount(2);
  await expect(page.locator('#mod-motion .tlbar.linked')).toHaveCount(2); // los dos clips llevan el icono de enlace
  await expect(page.locator('#mod-motion .propsstick ~ .tabpane .linkrow')).toContainText('Vinculado con');
  // reproducir un momento con la pareja vinculada no da errores (el vídeo calla y suena el audio)
  await page.evaluate(() => { const ed = window.__CS.MODS.motion; ed.T.t = 0; ed.T.setPlaying(true); });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__CS.MODS.motion.T.setPlaying(false));
  expect(errores).toEqual([]);
  // «Eliminar» del inspector (una sola capa) quita las dos; y un solo Deshacer las devuelve
  await page.locator('#mod-motion .propsstick .propshead').getByRole('button', { name: 'Eliminar' }).click();
  expect((await capas(page)).length).toBe(0);
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await capas(page)).length).toBe(2);
  // «Duplicar» (una sola capa) da otra pareja vinculada, distinta de la primera
  await page.evaluate(id => { const ed = window.__CS.MODS.motion; ed.duplicate(id); }, V.id);
  const cs = await capas(page), links = [...new Set(cs.map(c => c.link))];
  expect(cs.length).toBe(4); expect(links.length).toBe(2); expect(links.every(Boolean)).toBe(true);
});

test('un vídeo cuyo sonido aún no estaba decodificado (desde el panel Medios) recibe su audio sin duplicar el paso de deshacer; un vídeo antiguo puede separar su audio', async ({ page }) => {
  await preparar(page);
  const vid = await importar(page, 'con.webm', true, 0);
  const r = await page.evaluate(async id => {
    const ed = window.__CS.MODS.motion, { AUD } = await import('/src/services/audio.js'), V0 = ed.layer(id), src = V0.src, m = ed.mediaItem(src);
    // empezar de cero: sin capas y sin el sonido decodificado (como un medio importado en otra sesión)
    ed.doc.layers = []; ed.commit(); ed.refresh(true); AUD.delete(src);
    const antes = ed.history.past.length, L = ed.placeMedia(m);
    const justo = ed.doc.layers.length; // el vídeo se pone al instante…
    for (let i = 0; i < 100 && ed.doc.layers.length < 2; i++) await new Promise(r => setTimeout(r, 50)); // …y su audio llega en cuanto se decodifica
    const pasos = ed.history.past.length - antes;
    return { justo, total: ed.doc.layers.length, pasos, vinculadas: ed.doc.layers.every(l => l.link && l.link === ed.doc.layers[0].link), silent: ed.layer(L.id).silent };
  }, vid);
  expect(r.justo).toBe(1); expect(r.total).toBe(2); expect(r.pasos).toBe(1); expect(r.vinculadas).toBe(true); expect(r.silent).toBe(true);
  // un solo Deshacer quita las dos capas
  await page.evaluate(() => window.__CS.MODS.motion.undo());
  expect((await capas(page)).length).toBe(0);
  // proyecto de antes: un vídeo que suena por sí mismo (sin silent ni link) separa su audio con un clic; luego «Desvincular» y volver a «Vincular»
  await page.evaluate(async () => { const ed = window.__CS.MODS.motion; ed.undo(); ed.doc.layers.filter(l => l.type === 'audio').forEach(a => { ed.doc.layers.splice(ed.doc.layers.indexOf(a), 1); }); const V = ed.doc.layers[0]; delete V.silent; delete V.link; ed.commit(); ed.refresh(true); ed.setSelection([V.id]); await ed.separateAudio(V); });
  const cs = await capas(page);
  expect(cs.length).toBe(2); expect(cs[0].link).toBeTruthy(); expect(cs[0].link).toBe(cs[1].link); expect(cs.find(c => c.type === 'video').silent).toBe(true);
  // «Empieza en el segundo» de uno cambia el de los dos
  await page.evaluate(() => { const ed = window.__CS.MODS.motion, V = ed.doc.layers.find(l => l.type === 'video'); ed.setClip(V, 'from', 1); ed.commit(); });
  const c2 = await capas(page); expect(por(c2, 'video')[0].from).toBeCloseTo(1, 2); expect(por(c2, 'audio')[0].from).toBeCloseTo(1, 2);
});

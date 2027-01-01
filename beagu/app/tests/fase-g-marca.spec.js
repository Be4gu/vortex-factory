// Fase G (kit de marca de Canal de prueba): el kit como fuente única, las 7 piezas de marca en 16:9 y 9:16 y los subtítulos de marca.
// Las capturas de cada pieza (a mitad de la animación y al final) se guardan en revision/fase-g/ para compararlas con la referencia del kit.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const CAPTURAS = path.join(__dirname, '..', 'revision', 'fase-g');
const PIEZAS = ['tituloArriba', 'portada', 'lugar', 'datos', 'antesDespues', 'partes', 'subtitulos'];
const nueva = (page, aspect) => page.evaluate(async aspect => {
  const ed = window.__CS.MODS.motion;
  await ed.newProject({ ...ed.blankDoc(), aspect, bg: 'solido', bgColor: '#2A2F2C', dur: 12 }, 'G'); ed.T.setPlaying(false); ed.doc.layers = []; ed.commit();
}, aspect);

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.removeItem('beagu-kit-marca'); } catch (e) { /* nada */ } }); });

test('G.1: marca.js lee el kit.json y cambiar un color cambia lo que se crea después, sin tocar lo ya creado', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const m = await import('/src/model/marca.js'), d = await import('/src/model/defaults.js'), th = await import('/src/model/thumb-templates.js'), cat = await import('/src/ui/editor/catalog.js'), pz = await import('/src/model/marca-piezas.js');
    const o = {};
    o.base = { claro: m.kit().cianClaro, usuario: m.kit().usuario, fuente: m.FUENTE_TITULOS, mono: m.FUENTE_MONO, panel: m.kit().panel };
    const antes = d.editorDefaults.text(1), capa = pz.piezaLayers('portada', 0, 1920, 1080)[1];
    o.textoAntes = [antes.fill, antes.font];
    m.setKit({ cianClaro: '#FF8800', usuario: '@OtroCanal' });
    const K = m.kit(); o.kit = [K.cianClaro, K.usuario];
    o.textoDespues = d.editorDefaults.text(1).fill;
    o.estilo = cat.textStyles()[0].p.fill;
    o.plantilla = th.THUMB_TEMPLATES[1].build().layers.filter(L => L.type === 'text').map(L => L.fill).includes('#FF8800');
    o.pieza = pz.piezaLayers('portada', 0, 1920, 1080).map(L => L.fill).includes('#FF8800');
    o.piezaUsuario = pz.piezaLayers('portada', 0, 1920, 1080).some(L => L.text === '@OtroCanal');
    o.capaYaCreada = capa.fill; // la capa creada antes del cambio no se mueve
    o.subs = d.LAYER_STYLE.subtitulos(1080, 1920).hlColor;
    o.guardado = JSON.parse(localStorage.getItem('beagu-kit-marca'));
    m.reiniciarKit(); o.vuelta = m.kit().cianClaro;
    return o;
  });
  expect(r.base).toEqual({ claro: '#6FE7F2', usuario: '@CanalDePrueba', fuente: 'Bricolage Grotesque', mono: 'IBM Plex Mono', panel: 'rgba(6,40,49,.82)' });
  expect(r.textoAntes).toEqual(['#6FE7F2', 'Bricolage Grotesque']);
  expect(r.kit).toEqual(['#FF8800', '@OtroCanal']); expect(r.textoDespues).toBe('#FF8800'); expect(r.estilo).toBe('#FF8800');
  expect(r.plantilla).toBe(true); expect(r.pieza).toBe(true); expect(r.piezaUsuario).toBe(true); expect(r.capaYaCreada).not.toBe('#FF8800'); expect(r.subs).toBe('#FF8800');
  expect(r.guardado).toEqual({ cianClaro: '#FF8800', usuario: '@OtroCanal' }); expect(r.vuelta).toBe('#6FE7F2');
});

test('G.1: la fuente IBM Plex Mono (500 y 600) y Bricolage 700 están en la lista y se cargan', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const f = await import('/src/engine/fonts.js'); await f.fontsReady;
    return { lista: f.FONT_LIST.map(x => x[0]), pesos: [f.FONT_WEIGHTS['IBM Plex Mono'], f.FONT_WEIGHTS['Bricolage Grotesque']],
      ok: ['500 20px "IBM Plex Mono"', '600 20px "IBM Plex Mono"', '700 20px "Bricolage Grotesque"', '800 20px "Bricolage Grotesque"'].map(x => document.fonts.check(x)) };
  });
  expect(r.lista).toContain('IBM Plex Mono'); expect(r.pesos[0]).toEqual([500, 600]); expect(r.pesos[1]).toContain(700); expect(r.ok).toEqual([true, true, true, true]);
});

test('G.1: «Archivo > Kit de marca…» cambia los colores y el usuario y se guarda', async ({ page }) => {
  await abrirApp(page, 'motion');
  await page.getByRole('button', { name: 'Archivo' }).click();
  await page.getByRole('menuitem', { name: 'Kit de marca…' }).click();
  await page.locator('#kit-cianClaro').fill('#ff8800');
  await page.locator('#kit-usuario').fill('@Prueba');
  const r = await page.evaluate(async () => { const m = await import('/src/model/marca.js'); return [m.kit().cianClaro, m.kit().usuario, localStorage.getItem('beagu-kit-marca')]; });
  expect(r[0]).toBe('#FF8800'); expect(r[1]).toBe('@Prueba'); expect(JSON.parse(r[2])).toEqual({ cianClaro: '#FF8800', usuario: '@Prueba' });
  await page.locator('#kit-reiniciar').click();
  expect(await page.evaluate(async () => (await import('/src/model/marca.js')).kit().cianClaro)).toBe('#6FE7F2');
});

for (const aspect of ['16:9', '9:16']) {
  test(`G.2: las 7 piezas se insertan en ${aspect}, con k-rise, motivos y dentro del lienzo; capturas`, async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, aspect);
    fs.mkdirSync(CAPTURAS, { recursive: true });
    for (const id of PIEZAS) {
      const r = await page.evaluate(async ([id, aspect]) => {
        const { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'), { renderScene } = await import('/src/engine/render-scene.js'), { docSize } = await import('/src/model/formats.js');
        const ed = window.__CS.MODS.motion, [DW, DH] = docSize(ed.doc), q = QUICK_ELEMENTS.find(x => x.pieza && x.pieza.id === id);
        ed.doc.layers = []; ed.T.t = 0; ed.addQuick({ ...q, form: undefined }); // sin el formulario: valores de ejemplo del kit
        const ls = ed.doc.layers.map(L => ({ ...L })), doc = { ...ed.doc, layers: ed.doc.layers };
        const png = t => { const cv = document.createElement('canvas'); cv.width = DW; cv.height = DH; renderScene(cv.getContext('2d'), doc, { motion: true, DW, DH, t }); return cv.toDataURL('image/png'); };
        const t0 = Math.min(...ls.map(L => L.start));
        return { DW, DH, n: ls.length, tipos: ls.map(L => L.type + ':' + (L.shape || L.inAnim)), rise: ls.filter(L => L.inAnim === 'rise').length, subs: ls.some(L => L.type === 'subtitulos'),
          formas: ls.filter(L => L.type === 'shape').map(L => L.shape), dentro: ls.every(L => L.x > -50 && L.x < DW + 50 && L.y > -50 && L.y < DH + 50), grupo: new Set(ls.map(L => L.group)).size,
          mitad: png(t0 + .3 + (id === 'subtitulos' ? .2 : 0)), fin: png(t0 + (id === 'subtitulos' ? 1.2 : 2.5)) };
      }, [id, aspect]);
      const nombre = `${id}-${aspect === '16:9' ? 'h' : 'v'}`;
      for (const [tag, d] of [['mitad', r.mitad], ['fin', r.fin]]) fs.writeFileSync(path.join(CAPTURAS, `${nombre}-${tag}.png`), Buffer.from(d.split(',')[1], 'base64'));
      expect([r.DW, r.DH]).toEqual(aspect === '16:9' ? [1920, 1080] : [1080, 1920]);
      expect(r.n).toBeGreaterThan(0); expect(r.dentro).toBe(true);
      if (id === 'subtitulos') expect(r.subs).toBe(true); else { expect(r.rise).toBeGreaterThan(0); expect(r.grupo).toBe(1); }
      if (id === 'portada' || id === 'partes') expect(r.formas).toContain('ruta-track');
      if (id === 'lugar') expect(r.formas).toEqual(expect.arrayContaining(['cumbre', 'perfil-mini']));
      if (id === 'antesDespues') expect(r.formas).toContain('linea-disc');
    }
  });
}

test('G.2: el formulario de la pieza pide sus campos y los aplica; «Marca Canal de prueba» está en Insertar > Elemento', async ({ page }) => {
  await abrirApp(page, 'motion'); await nueva(page, '9:16');
  await page.getByRole('button', { name: 'Insertar' }).click();
  await page.getByRole('menuitem', { name: 'Elemento' }).click();
  await expect(page.getByText('Marca Canal de prueba', { exact: true }).first()).toBeVisible();
  await page.getByRole('menuitem', { name: 'Portada' }).click();
  await page.locator('#mc-titular').fill('Cima de *Peñalara*');
  await page.locator('#mc-dato').fill('Día 3');
  await page.locator('form.marcaform button[type=submit]').click();
  const r = await page.evaluate(() => window.__CS.MODS.motion.doc.layers.filter(L => L.type === 'text').map(L => L.text));
  expect(r.some(t => t.includes('Día 3'))).toBe(true); expect(r.some(t => t.includes('Peñalara'))).toBe(true);
});

test('G.2: k-rise sube 0,35 em en 0,3 s con ease-out y escalonado 0 / 0,12 / 0,26 s en la portada', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { piezaLayers } = await import('/src/model/marca-piezas.js'), { animState } = await import('/src/engine/anim.js');
    const ls = piezaLayers('portada', 0, 1080, 1920).filter(L => L.inAnim === 'rise'), s = 135;
    const A0 = animState(ls[0], 0), A1 = animState(ls[0], .3), Am = animState(ls[0], .09);
    return { starts: ls.map(L => L.start), d0: A0.dy, alpha0: A0.alpha, d1: A1.dy, alpha1: A1.alpha, dm: Am.dy, s, dur: ls[0].inDur, sal: ls[0].outAnim };
  });
  expect(r.starts).toEqual([0, .12, .26]); expect(r.d0).toBeCloseTo(.35 * r.s, 1); expect(r.alpha0).toBeCloseTo(0, 2); expect(r.d1).toBeCloseTo(0, 3); expect(r.alpha1).toBeCloseTo(1, 3);
  expect(r.dm).toBeLessThan(.35 * r.s * .6); expect(r.dur).toBe(.3); expect(r.sal).toBe('fade'); // ease-out de CSS: a 0,09 s ya queda menos de la mitad
});

test('G.3: la capa «subtitulos» y «Transcribir» salen con el estilo de marca; las capas guardadas no cambian', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const d = await import('/src/model/defaults.js'), s = await import('/src/model/subtitles.js'), sc = await import('/src/model/scene.js');
    const v = d.editorDefaults.subtitulos(1080, 1920), h = d.editorDefaults.subtitulos(1920, 1080);
    const palabras = 'Hace tres meses guardé las botas, y hoy vuelvo a la montaña'.split(' ').map((t, i) => ({ texto: t, desde: i * .3, hasta: i * .3 + .3 }));
    const lay = s.subtitleLayer([{ desde: 0, hasta: 4, palabras }], { W: 1080, H: 1920 });
    // una capa guardada con el estilo de antes pasa por normalizeScene sin cambiar
    const vieja = sc.normalizeScene({ dur: 5, layers: [{ type: 'subtitulos', font: 'Montserrat', fill: '#ffffff', hlColor: '#FFD400', cues: [{ desde: 0, hasta: 2, texto: 'hola mundo' }] }] }, 'motion').layers[0];
    const nueva = sc.normalizeScene({ dur: 5, layers: [{ type: 'subtitulos', cues: [{ desde: 0, hasta: 2, texto: 'hola mundo' }] }] }, 'motion').layers[0];
    return { v: [v.font, v.weight, v.fill, v.strokeW, v.size, Math.round(v.y / 19.2) / 100, v.hlStyle, v.hlColor, v.inAnim, v.inDur, v.shadows.length], h: [h.size, h.y > 1080 * .85, h.y < 1080 * .92], grupos: lay.props.cues.map(c => c.texto), nCues: lay.props.cues.length,
      vieja: [vieja.font, vieja.weight, vieja.hlColor, vieja.shadows], nueva: [nueva.font, nueva.weight, nueva.hlColor] };
  });
  expect(r.v).toEqual(['Bricolage Grotesque', 700, '#FFFFFF', 0, 76, .68, 'color', '#6FE7F2', 'rise', .18, 3]);
  expect(r.h[0]).toBe(59); expect(r.h[1]).toBe(true); expect(r.h[2]).toBe(true);
  for (const g of r.grupos) { expect(g.split(' ').length).toBeLessThanOrEqual(2); expect(g.length).toBeLessThanOrEqual(10); }
  expect(r.grupos.join(' ')).toBe('Hace tres meses guardé las botas y hoy vuelvo a la montaña'); expect(r.nCues).toBeGreaterThan(6);
  expect(r.grupos).toContain('botas'); expect(r.grupos).toContain('y hoy'); // la coma cierra el grupo (y «y» abre el siguiente) y se quita la puntuación
  expect(r.vieja).toEqual(['Montserrat', undefined, '#FFD400', undefined]); expect(r.nueva).toEqual(['Bricolage Grotesque', 700, '#6FE7F2']);
});

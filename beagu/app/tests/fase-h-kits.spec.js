// Fase H (varios kits de marca): el kit de «IA de prueba» junto al de Canal de prueba, sus 5 piezas, el kit por proyecto,
// el servidor (/api/kit-marca con id), la pantalla dividida y «Sincronizar por sonido» (con una señal sintética hecha aquí, sin archivos de medios).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

test.use({ viewport: { width: 1440, height: 900 } });
const IA = 'burbujas', CO = 'principal';
const CLAVE_IA = 'beagu-kit-marca-burbujas';

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.removeItem('beagu-kit-marca'); localStorage.removeItem('beagu-kit-marca-burbujas'); } catch (e) { /* nada */ } }); });

test.describe('H.1 · varios kits', () => {
  test('el registro: kit() sin argumentos es el activo; cada kit con sus nombres de color y sus ajustes guardados aparte', async ({ page }) => {
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async ([IA, CO]) => {
      const m = await import('/src/model/marca.js'), o = {};
      o.lista = m.KITS_LISTA; o.activo0 = m.kitActivo(); o.mio = [m.kit().cianClaro, m.kit().usuario, m.kit(CO).titulos];
      const k = m.kit(IA); o.ia = { moradoNoche: k.moradoNoche, moradoVivo: k.moradoVivo, cian: k.cian, lila: k.lila, tinta: k.tinta, blanco: k.blanco, usuario: k.usuario, titulos: k.titulos, resalte: k.resalte, fondo: k.fondo };
      o.editables = [m.editablesDe(CO).map(x => x[0]), m.editablesDe(IA).map(x => x[0])];
      m.setKit({ cian: '#FF8800', usuario: '@Otra' }, IA); m.setKit({ cianClaro: '#00FF00' }, CO);
      o.guardados = [JSON.parse(localStorage.getItem('beagu-kit-marca')), JSON.parse(localStorage.getItem('beagu-kit-marca-burbujas'))];
      o.sinMezcla = [m.kit(CO).cianClaro, m.kit(IA).cian, m.kit(IA).usuario, m.kit(CO).usuario];
      m.setKitActivo(IA); o.activoIA = [m.kitActivo(), m.kit().cian, m.kit().titulos, m.tamanoPieza('subtitulos', 1080, 1920), m.tamanoPieza('subtitulos', 1920, 1080)];
      m.setKitActivo('no-existe'); o.sigue = m.kitActivo();
      o.completo = (({ id, usuario, colores }) => ({ id, usuario, cian: colores.cian }))(m.kitCompleto(IA));
      m.reiniciarKit(IA); m.reiniciarKit(CO); o.vuelta = [m.kit(IA).cian, m.kit(CO).cianClaro, m.hayCambios(IA)];
      m.setKitActivo(CO); return o;
    }, [IA, CO]);
    expect(r.lista).toEqual([{ id: CO, nombre: 'Canal de prueba' }, { id: IA, nombre: 'IA de prueba' }]); expect(r.activo0).toBe(CO);
    expect(r.mio).toEqual(['#6FE7F2', '@CanalDePrueba', 'Bricolage Grotesque']);
    expect(r.ia).toEqual({ moradoNoche: '#2B1166', moradoVivo: '#7C3AED', cian: '#22D3EE', lila: '#F3EEFF', tinta: '#1A1033', blanco: '#FFFFFF', usuario: '@iadeprueba', titulos: 'Nunito', resalte: '#22D3EE', fondo: '#2B1166' });
    expect(r.editables).toEqual([['cianOscuro', 'cianClaro', 'papel', 'tinta'], ['moradoNoche', 'moradoVivo', 'cian', 'lila', 'tinta']]);
    expect(r.guardados).toEqual([{ cianClaro: '#00FF00' }, { cian: '#FF8800', usuario: '@Otra' }]);
    expect(r.sinMezcla).toEqual(['#00FF00', '#FF8800', '@Otra', '@CanalDePrueba']);
    expect(r.activoIA).toEqual([IA, '#FF8800', 'Nunito', 80, 62]); expect(r.sigue).toBe(IA);
    expect(r.completo).toEqual({ id: IA, usuario: '@Otra', cian: '#FF8800' });
    expect(r.vuelta).toEqual(['#22D3EE', '#6FE7F2', false]);
  });

  test('cada proyecto recuerda su kit: el campo kit se guarda, se abre y no se pierde al sanear; un proyecto viejo sin kit sigue siendo de Canal de prueba', async ({ page }) => {
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async ([IA, CO]) => {
      const m = await import('/src/model/marca.js'), { DB } = await import('/src/services/db.js'), { normalizeScene } = await import('/src/model/scene.js'), ed = window.__CS.MODS.motion, o = {};
      // un proyecto viejo, sin campo kit
      await ed.newProject({ ...ed.blankDoc(), bg: 'solido', layers: [] }, 'Viejo'); const idViejo = ed.pid;
      o.viejo = [ed.doc.kit === undefined, m.kitActivo()];
      // otro proyecto, que pasamos a la IA: el campo se guarda en el proyecto y el kit activo cambia
      await ed.newProject({ ...ed.blankDoc(), bg: 'solido', layers: [] }, 'Medio'); const idNuevo = ed.pid;
      ed.setKitProyecto(IA); await ed.flushSave();
      o.ia = [ed.doc.kit, m.kitActivo(), JSON.parse(JSON.stringify((await DB.get('projects', ed.pid)).doc)).kit];
      // un proyecto nuevo usa el kit activo
      await ed.newProject(ed.blankDoc(), 'Nuevo'); o.nuevo = [ed.doc.kit, m.kitActivo()];
      // abrir el viejo (sin campo) deja el kit activo en Canal de prueba y no le añade el campo
      await ed.loadRecord(await DB.get('projects', idViejo), { guardar: false }); o.alAbrirViejo = [m.kitActivo(), 'kit' in ed.doc ? ed.doc.kit : null];
      // y abrir el de la IA lo vuelve a activar
      await ed.loadRecord(await DB.get('projects', idNuevo), { guardar: false }); o.alAbrirNuevo = [m.kitActivo(), ed.doc.kit];
      // volver a Canal de prueba quita el campo (sin campo = Canal de prueba)
      ed.setKitProyecto(CO); o.vueltaCO = [ed.doc.kit === undefined, m.kitActivo()];
      // deshacer devuelve el kit del documento (y el activo)
      ed.undo(); o.deshacer = [ed.doc.kit, m.kitActivo()];
      // normalizeScene (escenas de Claude, conector): conserva un kit conocido, descarta uno desconocido o el de siempre
      o.norm = [normalizeScene({ kit: IA, layers: [] }, 'motion').kit, normalizeScene({ kit: 'otro', layers: [] }, 'motion').kit, normalizeScene({ kit: CO, layers: [] }, 'motion').kit, normalizeScene({ layers: [] }, 'motion').kit];
      // los subtítulos de una escena de la IA salen con su estilo aunque otro kit sea el activo
      m.setKitActivo(CO);
      const esc = normalizeScene({ kit: IA, aspect: '9:16', layers: [{ type: 'subtitulos', cues: [{ desde: 0, hasta: 2, texto: 'hola mundo' }] }] }, 'motion').layers[0];
      o.subsEscena = [esc.font, esc.weight, esc.hlColor];
      m.setKitActivo(CO); return o;
    }, [IA, CO]);
    expect(r.viejo).toEqual([true, CO]);
    expect(r.ia).toEqual([IA, IA, IA]);
    expect(r.nuevo).toEqual([IA, IA]);
    expect(r.alAbrirViejo).toEqual([CO, null]);
    expect(r.alAbrirNuevo).toEqual([IA, IA]);
    expect(r.vueltaCO).toEqual([true, CO]);
    expect(r.deshacer).toEqual([IA, IA]);
    expect(r.norm).toEqual([IA, undefined, undefined, undefined]);
    expect(r.subsEscena).toEqual(['Nunito', 900, '#22D3EE']);
  });

  test('un proyecto sin kit se ve igual que antes: las capas de Canal de prueba no cambian', async ({ page }) => {
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async () => {
      const pz = await import('/src/model/marca-piezas.js'), d = await import('/src/model/defaults.js'), m = await import('/src/model/marca.js');
      const sub = d.LAYER_STYLE.subtitulos(1080, 1920), por = pz.piezaLayers('portada', 0, 1920, 1080)[2];
      return { activo: m.kitActivo(), sub: [sub.font, sub.weight, sub.size, sub.strokeW, sub.fill, sub.hlColor, sub.y, sub.x], por: [por.font, por.weight, por.size, por.fill], n: pz.MARCA_PIEZAS.length, agrupa: m.kit().agrupar };
    });
    expect(r.activo).toBe(CO);
    expect(r.sub).toEqual(['Bricolage Grotesque', 700, 76, 0, '#FFFFFF', '#6FE7F2', 1306, 540]);
    expect(r.por).toEqual(['Bricolage Grotesque', 800, 108, '#FFFFFF']); expect(r.n).toBe(7); expect(r.agrupa).toEqual({ maxPal: 2, maxCar: 10 });
  });

  test('la fuente Nunito (700, 800 y 900) está en la lista y se carga', async ({ page }) => {
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async () => {
      const f = await import('/src/engine/fonts.js'); await f.fontsReady;
      for (const w of [700, 800, 900]) await document.fonts.load(`${w} 20px "Nunito"`);
      return { lista: f.FONT_LIST.map(x => x[0]), pesos: f.FONT_WEIGHTS.Nunito, ok: [700, 800, 900].map(w => document.fonts.check(`${w} 20px "Nunito"`)) };
    });
    expect(r.lista).toContain('Nunito'); expect(r.pesos).toEqual([700, 800, 900]); expect(r.ok).toEqual([true, true, true]);
  });

  test('«Archivo > Kit de marca…»: selector de kit, colores del kit elegido, usuario y «Volver a los valores del kit»', async ({ page }) => {
    await abrirApp(page, 'motion');
    await page.getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem', { name: 'Kit de marca…' }).click();
    await expect(page.locator('#kit-cianClaro')).toBeVisible(); await expect(page.locator('#kit-moradoNoche')).toHaveCount(0);
    await expect(page.locator('#kit-elegir option')).toHaveCount(1); // el de la IA ya no se ofrece, salvo en un proyecto que lo lleve
    await page.getByRole('button', { name: 'Listo' }).click(); await page.evaluate(id => window.__CS.MODS.motion.setKitProyecto(id), IA);
    await page.getByRole('button', { name: 'Archivo' }).click(); await page.getByRole('menuitem', { name: 'Kit de marca…' }).click(); await expect(page.locator('#kit-elegir option')).toHaveCount(2);
    await expect(page.locator('#kit-moradoNoche')).toBeVisible(); await expect(page.locator('#kit-cianClaro')).toHaveCount(0);
    expect(await page.locator('[id^="kit-"][type="color"]').count()).toBe(5);
    await page.locator('#kit-cian').fill('#ff8800'); await page.locator('#kit-usuario').fill('@Prueba');
    const r = await page.evaluate(async () => { const m = await import('/src/model/marca.js'), ed = window.__CS.MODS.motion; return { proyecto: ed.doc.kit, activo: m.kitActivo(), cian: m.kit().cian, usuario: m.kit().usuario, ls: localStorage.getItem('beagu-kit-marca-burbujas'), mio: localStorage.getItem('beagu-kit-marca') }; });
    expect(r.proyecto).toBe(IA); expect(r.activo).toBe(IA); expect(r.cian).toBe('#FF8800'); expect(r.usuario).toBe('@Prueba');
    expect(JSON.parse(r.ls)).toEqual({ cian: '#FF8800', usuario: '@Prueba' }); expect(r.mio).toBeNull();
    await page.locator('#kit-reiniciar').click();
    expect(await page.evaluate(async () => (await import('/src/model/marca.js')).kit().cian)).toBe('#22D3EE');
    await page.locator('#kit-elegir').selectOption(CO);
    expect(await page.evaluate(() => ({ kit: window.__CS.MODS.motion.doc.kit ?? null }))).toEqual({ kit: null });
  });
});

test.describe('H.2 · piezas de la IA de prueba', () => {
  const nueva = (page, aspect) => page.evaluate(async ([aspect, IA]) => {
    const ed = window.__CS.MODS.motion;
    await ed.newProject({ ...ed.blankDoc(), aspect, bg: 'solido', bgColor: '#2B1166', dur: 12, kit: IA }, 'H'); ed.T.setPlaying(false); ed.doc.layers = []; ed.commit();
  }, [aspect, IA]);

  test('las 5 piezas en 9:16: tipos, campos y medidas del kit', async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, '9:16');
    const r = await page.evaluate(async () => {
      const pz = await import('/src/model/marca-piezas.js'), { layerSize } = await import('/src/engine/layers.js'), o = {}, IA = 'burbujas';
      const mini = L => ({ type: L.type, name: L.name, shape: L.shape, font: L.font, weight: L.weight, size: L.size, fill: L.fill, stroke: L.stroke, strokeW: L.strokeW, x: L.x, y: L.y, w: L.w, h: L.h, radius: L.radius, text: L.text, start: L.start, end: L.end, inAnim: L.inAnim, inDur: L.inDur, riseY: L.riseY, hlIdxs: L.hlIdxs, hlColor: L.hlColor, box: L.box, boxColor: L.boxColor, boxRadius: L.boxRadius, boxPadX: L.boxPadX, boxPadY: L.boxPadY, align: L.align, upper: L.upper });
      o.ids = pz.MARCA_PIEZAS_IA.map(p => p.id);
      o.gancho = pz.piezaLayers('gancho', 7, 1080, 1920, { texto: 'Haz esto con la *IA* hoy' }, 4, IA).map(mini);
      o.mensaje = pz.piezaLayers('mensaje', 2, 1080, 1920, { etiqueta: 'Copia esto', texto: 'Dame un menú semanal' }, 5, IA).map(mini);
      o.serie = pz.piezaLayers('serie', 0, 1080, 1920, { serie: '#07' }, 12, IA).map(mini);
      o.fondo = pz.piezaLayers('fondo', 0, 1080, 1920, {}, 12, IA).map(mini);
      const s = pz.piezaLayers('subtitulos', 1, 1080, 1920, { frase: 'Pega esto en *ChatGPT* y mira lo que pasa ahora mismo' }, 5, IA)[0];
      o.subs = { ...mini(s), cues: s.cues.map(c => c.texto), sombras: s.shadows, sombraColor: s.shadowColor, wrapW: s.wrapW, lh: s.lh, agrupa: s.agrupa, outAnim: s.outAnim };
      // zonas seguras: nada importante en los 400 px de abajo ni en los 130 px de la derecha
      const cajas = [...pz.piezaLayers('gancho', 0, 1080, 1920, { texto: 'Una frase de gancho bastante larga para que ocupe dos líneas de la caja' }, 4, IA), ...pz.piezaLayers('mensaje', 0, 1080, 1920, { texto: 'Un mensaje largo para pegar en la inteligencia artificial y que ocupe varias líneas del bocadillo de chat de arriba a abajo' }, 5, IA), ...pz.piezaLayers('serie', 0, 1080, 1920, {}, 5, IA)].filter(L => L.name !== 'Piquito');
      o.cajas = cajas.map(L => { const z = layerSize(L); return [L.name, L.x + z.w / 2, L.y + z.h / 2]; });
      return o;
    });
    expect(r.ids).toEqual(['subtitulos', 'gancho', 'mensaje', 'serie', 'fondo']);
    // gancho: una capa de texto (caja morado noche con radio .35 em), Nunito 900 de 64 px, blanco, *IA* en cian, centrada al 24 % del alto, desde el fotograma 0 y sin entrada
    expect(r.gancho).toHaveLength(1);
    expect(r.gancho[0]).toMatchObject({ type: 'text', name: 'Gancho', font: 'Nunito', weight: 900, size: 64, fill: '#FFFFFF', text: 'Haz esto con la IA hoy', hlIdxs: [4], hlColor: '#22D3EE', box: true, boxColor: '#2B1166', align: 'center', upper: false, x: 540, y: 460.8, start: 0, end: 4, inAnim: 'none' });
    expect(r.gancho[0].boxRadius).toBeCloseTo(22.4, 1); expect(r.gancho[0].boxPadX).toBeCloseTo(35.2, 1);
    // mensaje: burbuja lila (radio .6 em), piquito, etiqueta (Nunito 800 .55 em morado vivo) y texto (Nunito 700 de 46 px, tinta); todo entra con k-rise
    expect(r.mensaje.map(L => L.name)).toEqual(['Burbuja', 'Piquito', 'Etiqueta', 'Mensaje']);
    const [bur, piq, eti, men] = r.mensaje;
    expect(bur).toMatchObject({ type: 'shape', shape: 'rect', fill: '#F3EEFF', inAnim: 'rise', inDur: 0.3, x: 540 }); expect(bur.radius).toBeCloseTo(27.6, 1);
    expect(bur.w).toBeLessThanOrEqual(820); expect(Math.abs(bur.y - 1152)).toBeLessThan(1); // centro al 60 % del alto
    expect(piq).toMatchObject({ type: 'shape', shape: 'piquito', fill: '#F3EEFF' }); expect(piq.x).toBeLessThan(bur.x - bur.w / 2 + 40); expect(piq.y + piq.h / 2).toBeGreaterThan(bur.y + bur.h / 2);
    expect(eti).toMatchObject({ type: 'text', font: 'Nunito', weight: 800, fill: '#7C3AED', text: 'Copia esto', align: 'left' }); expect(eti.size).toBeCloseTo(25.3, 1);
    expect(men).toMatchObject({ type: 'text', font: 'Nunito', weight: 700, size: 46, fill: '#1A1033', text: 'Dame un menú semanal', align: 'left' });
    expect(men.hlIdxs).toBeUndefined(); // nunca cian sobre lila
    // serie: «#01» Nunito 800 de 44 px, cian, arriba a la izquierda (8 % del alto, 6 % de margen)
    expect(r.serie[0]).toMatchObject({ type: 'text', name: 'Serie', font: 'Nunito', weight: 800, size: 44, fill: '#22D3EE', text: '#07', align: 'left', y: 153.6, start: 0, end: 12 });
    expect(r.serie[0].x - 0).toBeGreaterThan(64.8); // el borde izquierdo del texto está en 6 % de 1080 = 64,8 (x es el centro)
    // fondo: rectángulo morado noche liso a lienzo completo
    expect(r.fondo).toHaveLength(1); expect(r.fondo[0]).toMatchObject({ type: 'shape', shape: 'rect', name: 'Fondo', x: 540, y: 960, w: 1080, h: 1920, radius: 0, fill: '#2B1166', start: 0, end: 12, inAnim: 'none' });
    // subtítulos: una capa «subtitulos» Nunito 900 de 80 px, blanco con contorno morado noche de .12 em, sombra morada, resalte cian, centrada al 33 % del alto, grupos de 2 a 4 palabras
    expect(r.subs).toMatchObject({ type: 'subtitulos', font: 'Nunito', weight: 900, size: 80, fill: '#FFFFFF', stroke: '#2B1166', hlColor: '#22D3EE', x: 540, y: 634, upper: false, inAnim: 'rise', inDur: 0.18, sombraColor: '#2B1166', agrupa: true, align: 'center' });
    expect(r.subs.strokeW).toBeCloseTo(9.6, 1); expect(r.subs.sombras.length).toBeGreaterThan(0); expect(r.subs.wrapW).toBe(820);
    expect(r.subs.cues.length).toBeGreaterThan(1); for (const c of r.subs.cues) expect(c.split(' ').length).toBeLessThanOrEqual(4);
    expect(r.subs.cues.join(' ')).toBe('Pega esto en ChatGPT y mira lo que pasa ahora mismo'.replace(/\*/g, ''));
    for (const [nombre, dcha, abajo] of r.cajas) { expect(dcha, nombre).toBeLessThanOrEqual(1080 - 130 + 1); expect(abajo, nombre).toBeLessThanOrEqual(1920 - 400); }
  });

  test('en 16:9 las piezas usan los tamaños del kit (62, 54, 40, 40) y salen dentro del lienzo; los colores y el usuario del kit se notan', async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, '16:9');
    const r = await page.evaluate(async () => {
      const pz = await import('/src/model/marca-piezas.js'), m = await import('/src/model/marca.js'), IA = 'burbujas';
      const sz = id => pz.piezaLayers(id, 0, 1920, 1080, {}, 5, IA).filter(L => L.type !== 'shape').map(L => L.size);
      const o = { subs: sz('subtitulos'), gancho: sz('gancho'), mensaje: sz('mensaje'), serie: sz('serie') };
      m.setKit({ moradoNoche: '#112233', cian: '#FF8800', moradoVivo: '#00AA00' }, IA);
      o.fondo = pz.piezaLayers('fondo', 0, 1920, 1080, {}, 5, IA)[0].fill;
      o.gancho2 = pz.piezaLayers('gancho', 0, 1920, 1080, { texto: 'a *b*' }, 4, IA)[0]; o.gancho2 = [o.gancho2.boxColor, o.gancho2.hlColor];
      o.serie2 = pz.piezaLayers('serie', 0, 1920, 1080, {}, 5, IA)[0].fill; o.etiqueta = pz.piezaLayers('mensaje', 0, 1920, 1080, {}, 5, IA)[2].fill;
      o.subs2 = (L => [L.stroke, L.hlColor, L.shadowColor])(pz.piezaLayers('subtitulos', 0, 1920, 1080, {}, 5, IA)[0]);
      m.reiniciarKit(IA);
      // otro kit activo: las piezas se piden con su kit y no mezclan
      o.mio = pz.piezaLayers('portada', 0, 1920, 1080, {}, 5, 'principal')[2].font; o.sinKit = pz.piezaLayers('gancho', 0, 1920, 1080, {}, 4, 'principal').length;
      return o;
    });
    expect(r.subs).toEqual([62]); expect(r.gancho).toEqual([54]); expect(r.mensaje[r.mensaje.length - 1]).toBe(40); expect(r.serie).toEqual([40]);
    expect(r.fondo).toBe('#112233'); expect(r.gancho2).toEqual(['#112233', '#FF8800']); expect(r.serie2).toBe('#FF8800'); expect(r.etiqueta).toBe('#00AA00'); expect(r.subs2).toEqual(['#112233', '#FF8800', '#112233']);
    expect(r.mio).toBe('Bricolage Grotesque'); expect(r.sinKit).toBeGreaterThan(0); // 'gancho' no existe en Canal de prueba: se encuentra en el kit que lo tiene
  });

  test('el catálogo enseña las piezas del kit del proyecto, se insertan (gancho desde el 0, fondo en la pista más baja) y piden sus textos', async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, '9:16');
    const r = await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion, { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'), { tracksOf, ordinalOf, trackOf } = await import('/src/model/tracks.js'), { editorDefaults } = await import('/src/model/defaults.js'), o = {};
      const cabeceras = it => it.filter(x => x.head).map(x => x.head), etiquetas = it => it.filter(x => x.label).map(x => x.label);
      const items = ed.elementMenuItems(); o.ia = [cabeceras(items), etiquetas(items).filter(x => ['Gancho', 'Mensaje «Copia esto»', 'Número de serie', 'Fondo morado noche', 'Subtítulos de marca (IA)', 'Portada', 'Título de arriba'].includes(x))];
      // un clip de vídeo ya en el proyecto
      ed.doc.media = [{ id: 'mv', kind: 'video', name: 'v.mp4', w: 1080, h: 1920, dur: 10 }];
      ed.push(ed.baseLayer({ ...editorDefaults.video('mv', 'v.mp4', 1080, 16 / 9), start: 0, end: 10 }));
      ed.T.t = 3; const q = n => QUICK_ELEMENTS.find(x => x.name === n && x.kit === 'burbujas');
      ed.addQuick({ ...q('Gancho'), form: undefined }); const g = ed.doc.layers.find(L => L.name === 'Gancho');
      ed.addQuick(q('Fondo morado noche')); const f = ed.doc.layers.find(L => L.name === 'Fondo');
      ed.addQuick({ ...q('Número de serie'), form: undefined }); const s = ed.doc.layers.find(L => L.name === 'Serie');
      o.gancho = [g.start, g.end]; o.fondo = [f.start, f.end, ordinalOf(ed.doc, trackOf(ed.doc, f)), tracksOf(ed.doc, 'video').length]; o.serie = [s.start, s.end];
      const v = ed.doc.layers.find(L => L.type === 'video'); o.video = ordinalOf(ed.doc, trackOf(ed.doc, v));
      o.campos = [q('Gancho'), q('Mensaje «Copia esto»'), q('Fondo morado noche')].map(x => x.form ? x.pieza.campos.map(c => c.id) : null);
      // un proyecto de Canal de prueba enseña sus 7
      ed.setKitProyecto('principal'); const it2 = ed.elementMenuItems(); o.co = [cabeceras(it2), etiquetas(it2).filter(x => ['Gancho', 'Portada'].includes(x))];
      return o;
    });
    expect(r.ia[0]).toContain('Marca IA de prueba'); expect(r.ia[0]).not.toContain('Marca Canal de prueba');
    expect(r.ia[1].sort()).toEqual(['Fondo morado noche', 'Gancho', 'Mensaje «Copia esto»', 'Número de serie', 'Subtítulos de marca (IA)']);
    expect(r.gancho).toEqual([0, 4]); expect(r.serie[0]).toBe(0); expect(r.serie[1]).toBeGreaterThanOrEqual(10);
    expect(r.fondo.slice(0, 2)).toEqual([0, r.fondo[1]]); expect(r.fondo[2]).toBe(1); expect(r.video).toBeGreaterThan(1);
    expect(r.campos).toEqual([['texto'], ['etiqueta', 'texto'], null]);
    expect(r.co[0]).toContain('Marca Canal de prueba'); expect(r.co[1]).toEqual(['Portada']);
  });

  test('un formulario por pieza: el gancho pide su frase y la inserta', async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, '9:16');
    await page.evaluate(async () => { const { QUICK_ELEMENTS } = await import('/src/model/motion-elements.js'); window.__CS.MODS.motion.addQuick(QUICK_ELEMENTS.find(x => x.name === 'Gancho')); });
    await page.locator('#mc-texto').fill('Esto *sí* funciona');
    await page.locator('.marcaform button[type=submit]').click();
    const L = await page.evaluate(() => { const g = window.__CS.MODS.motion.doc.layers.find(x => x.name === 'Gancho'); return { text: g.text, hl: g.hlIdxs, start: g.start }; });
    expect(L).toEqual({ text: 'Esto sí funciona', hl: [1], start: 0 });
  });

  test('«Subtitular pista» y transcribir usan el estilo y los grupos del kit del proyecto', async ({ page }) => {
    await abrirApp(page, 'motion'); await nueva(page, '9:16');
    const r = await page.evaluate(async () => {
      const ed = window.__CS.MODS.motion, { aplicarSubtitulosPista } = await import('/src/model/subtitles-pista.js'), { subtitleLayer } = await import('/src/model/subtitles.js'), { tracksOf } = await import('/src/model/tracks.js');
      const tr = tracksOf(ed.doc, 'audio')[0] || tracksOf(ed.doc, 'video')[0];
      const res = aplicarSubtitulosPista(ed.doc, tr, [{ desde: 1, hasta: 5, texto: 'pega esto en chat gpt ahora mismo' }]);
      const L = res.L, o = { font: L.font, weight: L.weight, size: L.size, stroke: L.stroke, hl: L.hlColor, y: L.y, cues: L.cues.map(c => c.texto), agrupa: L.agrupa };
      const p = subtitleLayer([{ palabras: 'uno dos tres cuatro cinco seis'.split(' ').map((t, i) => ({ texto: t, desde: i * .4, hasta: i * .4 + .3 })), desde: 0, hasta: 2.5 }], { W: 1080, H: 1920 });
      o.trans = [p.props.font, p.props.weight, p.props.cues.map(c => c.texto)];
      return o;
    });
    expect(r).toMatchObject({ font: 'Nunito', weight: 900, size: 80, stroke: '#2B1166', hl: '#22D3EE', agrupa: true }); expect(r.y).toBeCloseTo(633.6, 0);
    expect(r.cues.join(' ')).toBe('pega esto en chat gpt ahora mismo'); for (const c of r.cues) expect(c.split(' ').length).toBeLessThanOrEqual(4);
    expect(r.trans).toEqual(['Nunito', 900, ['uno dos tres cuatro', 'cinco seis']]);
  });
});

/* ---------- el servidor de verdad: /api/kit-marca con id ---------- */
const PORT = 47662;
test.describe('H.1 · servidor.mjs: /api/kit-marca escribe exportados/kits-de-marca/<id>.json y, el de Canal de prueba, también kit-de-marca.json', () => {
  test.describe.configure({ mode: 'serial' });
  let dir, proc, salida = '';
  const raiz = () => path.join(dir, 'app'), APP = path.join(__dirname, '..');
  const pedir = (ruta, body) => new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port: PORT, path: ruta, method: body ? 'POST' : 'GET', headers: { Host: `localhost:${PORT}`, Origin: `http://localhost:${PORT}`, 'Content-Type': 'application/json' } }, res => {
      const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
    });
    rq.on('error', reject); if (body) rq.write(JSON.stringify(body)); rq.end();
  });
  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fh-srv-'));
    for (const d of ['dist', 'inbox', 'biblioteca', 'medios']) fs.mkdirSync(path.join(raiz(), d), { recursive: true });
    fs.writeFileSync(path.join(raiz(), 'dist', 'index.html'), 'HOLA');
    proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: raiz(), BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') } });
    proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
    for (let i = 0; i < 100; i++) { try { if ((await pedir('/api/estado')).status === 200) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca:\n' + salida);
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });
  const json = f => JSON.parse(fs.readFileSync(path.join(raiz(), 'exportados', ...f.split('/')), 'utf8'));
  const kitIA = () => ({ ...require('../docs/marca/burbujas.json'), id: IA });

  test('el de la IA va a kits-de-marca/<id>.json y no toca kit-de-marca.json; el de Canal de prueba (con id o sin él) va a los dos', async () => {
    const a = JSON.parse((await pedir('/api/kit-marca', { ...kitIA(), colores: { ...kitIA().colores, cian: '#FF8800' }, usuario: '@Otra' })).body);
    expect(a.ok).toBe(true); expect(a.archivo).toBe('exportados/kits-de-marca/burbujas.json');
    expect(json('kits-de-marca/burbujas.json')).toMatchObject({ id: IA, usuario: '@Otra', nombre: 'Burbujas', colores: { cian: '#FF8800' } });
    expect(fs.existsSync(path.join(raiz(), 'exportados', 'kit-de-marca.json'))).toBe(false);
    const co = require('../docs/marca/kit.json');
    const b = JSON.parse((await pedir('/api/kit-marca', { ...co, id: CO, usuario: '@UnoNuevo' })).body);
    expect(b.ok).toBe(true); expect(b.archivo).toBe('exportados/kit-de-marca.json'); expect(b.archivos).toEqual(['exportados/kits-de-marca/principal.json', 'exportados/kit-de-marca.json']);
    expect(json('kit-de-marca.json').usuario).toBe('@UnoNuevo'); expect(json('kits-de-marca/principal.json').usuario).toBe('@UnoNuevo');
    // sin id (la app de antes): como Canal de prueba
    const c = JSON.parse((await pedir('/api/kit-marca', { ...co, usuario: '@SinId' })).body);
    expect(c.ok).toBe(true); expect(json('kit-de-marca.json').usuario).toBe('@SinId'); expect(json('kits-de-marca/principal.json').usuario).toBe('@SinId');
    expect(json('kits-de-marca/burbujas.json').usuario).toBe('@Otra'); // el otro kit no se toca
  });

  test('rechaza un id raro, colores o usuario no válidos', async () => {
    const co = require('../docs/marca/kit.json');
    expect((await pedir('/api/kit-marca', { ...co, id: '../fuera' })).status).toBe(400);
    expect((await pedir('/api/kit-marca', { ...co, id: 'Con Espacios' })).status).toBe(400);
    expect((await pedir('/api/kit-marca', { ...co, id: 7 })).status).toBe(400);
    expect((await pedir('/api/kit-marca', { ...kitIA(), colores: { cian: 'rojo' } })).status).toBe(400);
    expect((await pedir('/api/kit-marca', { ...kitIA(), usuario: 'sin arroba' })).status).toBe(400);
    expect(fs.readdirSync(path.join(raiz(), 'exportados', 'kits-de-marca')).sort()).toEqual(['burbujas.json', 'principal.json']);
  });
});

/* ---------- H.3 ---------- */

test.describe('H.2 · signos en los subtítulos', () => {
  test('con el kit de la IA los subtítulos conservan ¿ ? ¡ !; con Canal de prueba se quitan como antes', async ({ page }) => {
    await abrirApp(page, 'motion');
    const r = await page.evaluate(async ([IA, CO]) => {
      const s = await import('/src/model/subtitles.js'), m = await import('/src/model/marca.js');
      const frase = [{ texto: '¿Dices que no sabes? ¡Mira!', desde: 0, hasta: 3 }];
      m.setKitActivo(IA); const ia = s.agruparCues(frase).map(c => c.texto);
      m.setKitActivo(CO); const co = s.agruparCues(frase).map(c => c.texto);
      return { ia, co };
    }, [IA, CO]);
    expect(r.ia).toEqual(['¿Dices que no sabes?', '¡Mira!']);
    expect(r.co.join(' ')).toBe('Dices que no sabes Mira');
  });
});

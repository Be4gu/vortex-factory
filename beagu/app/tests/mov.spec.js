// MOV con transparencia para DaVinci (22/12/2026): el archivo de verdad (ffmpeg del equipo), el servicio del servidor, los fotogramas
// repetidos, y los fallos del motor que salieron en la auditoría (grupos con desenfoque de movimiento, efectos en textos resaltados y
// tipografías que faltan). Todo se escribe en carpetas temporales.
const { test, expect } = require('@playwright/test');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { abrirApp } = require('./app');
const { abrirMov, argumentos, servicio } = require('../servidor/mov.cjs');
let FF = null; try { FF = require('../servidor/ffmpeg.cjs').findFfmpeg(); } catch (e) { /* equipo sin ffmpeg */ }
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-mov-')));
const borrar = d => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
/* un fotograma liso w×h en RGBA */
const liso = (w, h, rgba) => { const b = Buffer.alloc(w * h * 4); for (let i = 0; i < b.length; i += 4) b.set(rgba, i); return b; };
/* lo que lee otro programa: datos del vídeo y el color del centro del fotograma n */
const sondear = f => JSON.parse(spawnSync(FF.ffprobe, ['-v', 'error', '-select_streams', 'v', '-show_streams', '-of', 'json', f], { encoding: 'utf8' }).stdout).streams[0];
function centro(f, n, w, h) {
  const r = spawnSync(FF.ffmpeg, ['-v', 'error', '-i', f, '-vf', `select=eq(n\\,${n}),scale=in_color_matrix=bt709:in_range=tv,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }).stdout;
  const i = ((h >> 1) * w + (w >> 1)) * 4; return [...r.subarray(i, i + 4)];
}

test.describe('el archivo .mov', () => {
  test.skip(!FF, 'este equipo no tiene ffmpeg');
  test('ProRes 4444 a 29,97 con el color exacto del kit, su transparencia y los fotogramas repetidos', async () => {
    const dir = tmp(), salida = path.join(dir, 'a.mov'), W = 64, H = 36;
    try {
      const m = abrirMov({ ffmpeg: FF.ffmpeg, w: W, h: H, fps: 29.97, salida });
      await m.anadir(Buffer.concat([liso(W, H, [0x6f, 0xe7, 0xf2, 255]), liso(W, H, [255, 176, 32, 128])])); await m.repetir(7); await m.anadir(liso(W, H, [0, 0, 0, 0]));
      expect(await m.terminar()).toMatchObject({ fotogramas: 10 });
      const s = sondear(salida);
      expect(s).toMatchObject({ codec_name: 'prores', profile: '4444', width: W, height: H, r_frame_rate: '30000/1001', nb_frames: '10', color_space: 'bt709', color_primaries: 'bt709', color_transfer: 'bt709', color_range: 'tv' });
      const cerca = (a, b) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} frente a ${b}`).toBeLessThanOrEqual(2));
      cerca(centro(salida, 0, W, H), [0x6f, 0xe7, 0xf2, 255]); // antes salía #65DCF5
      cerca(centro(salida, 1, W, H), [255, 176, 32, 128]); cerca(centro(salida, 8, W, H), [255, 176, 32, 128]); // el repetido
      expect(centro(salida, 9, W, H)[3]).toBe(0);
    } finally { borrar(dir); }
  });
  test('datos que no valen, un fotograma a medias y cancelar no dejan nada', async () => {
    const dir = tmp(), salida = path.join(dir, 'a.mov');
    try {
      for (const o of [{ w: 63, h: 36 }, { w: 64, h: 9000 }, { w: '64', h: 36 }, { fps: 31 }]) expect(() => abrirMov({ ffmpeg: FF.ffmpeg, w: 64, h: 36, fps: 30, salida, ...o })).toThrow(/no válido|no valen/);
      const m = abrirMov({ ffmpeg: FF.ffmpeg, w: 64, h: 36, fps: 30, salida });
      await expect(m.anadir(Buffer.alloc(100))).rejects.toThrow('a medias'); await expect(m.repetir(1)).rejects.toThrow('que repetir');
      await m.anadir(liso(64, 36, [1, 2, 3, 255])); await m.cancelar(); expect(fs.readdirSync(dir)).toEqual([]);
    } finally { borrar(dir); }
  });
  test('si ffmpeg no arranca, el error es claro', async () => {
    const dir = tmp();
    try { const m = abrirMov({ ffmpeg: path.join(dir, 'no-esta.exe'), w: 64, h: 36, fps: 30, salida: path.join(dir, 'a.mov') }); await expect((async () => { for (let i = 0; i < 50; i++) { await m.anadir(liso(64, 36, [0, 0, 0, 0])); await new Promise(r => setTimeout(r, 10)); } await m.terminar(); })()).rejects.toThrow('ffmpeg no ha podido hacer el .mov'); } finally { borrar(dir); }
  });
});
test('los argumentos llevan la matriz y las etiquetas BT.709', () => {
  const a = argumentos({ w: 2560, h: 1440, fps: 29.97, salida: 'x.mov' }).join(' ');
  expect(a).toContain('out_color_matrix=bt709'); expect(a).toContain('setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709'); expect(a).toContain('-r 30000/1001'); expect(a).toContain('-profile:v 4444');
});

/* pinta el documento en t a 480 px y devuelve sus píxeles; en la página, `P(doc, t, o)` */
const PINTAR = `window.P = (doc, t, o = {}) => { const cv = document.createElement('canvas'); cv.width = 480; cv.height = 270; const c = cv.getContext('2d', { willReadFrequently: true }); window.__CS.renderScene(c, doc, { motion: true, DW: 1920, DH: 1080, t, transparent: true, scale: .25, ...o }); return c.getImageData(0, 0, 480, 270).data; };
  window.DIF = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; }; window.TINTA = d => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; };
  window.DOC = layers => ({ aspect: '16:9', dur: 5, fps: 30, bg: 'transparente', layers: layers.map((L, i) => ({ id: 'c' + i, start: 0, end: 5, opacity: 1, rot: 0, x: 960, y: 540, ...L })) });
  window.TXT = o => ({ type: 'text', text: 'La Maliciosa', font: 'Bricolage Grotesque', size: 160, color: '#ffffff', align: 'center', shadow: false, inAnim: 'none', outAnim: 'none', inDur: .5, outDur: .5, ...o });`;

test('frameKey: la misma clave solo cuando la imagen es la misma, y nunca con capas que cambian solas', async ({ page }) => {
  await abrirApp(page, 'motion'); await page.evaluate(PINTAR);
  const r = await page.evaluate(async () => {
    const { frameKey } = await import('/src/engine/frame-key.js'), k = (d, t) => frameKey(d, t, { transparent: true }), { DOC, TXT, P, DIF } = window;
    const quieto = DOC([TXT({ inAnim: 'fade', outAnim: 'fade' })]), cuenta = DOC([TXT({ counter: true, cfrom: 0, cto: 8, cdur: 1.5, text: '8 km' })]), resalta = DOC([TXT({ hlWord: 'Maliciosa', hlStyle: 'color', hlColor: '#6FE7F2', hlAt: 2, hlDur: .5 })]);
    const oculta = DOC([{ type: 'shape', shape: 'rect', w: 400, h: 400, fill: '#fff', hidden: true, inAnim: 'none', outAnim: 'none', keys: { x: [{ t: 0, v: 400, e: 'linear' }, { t: 4, v: 1500, e: 'linear' }] } }, TXT({ matte: 'normal' })]);
    const igual = (d, a, b) => ({ clave: k(d, a) === k(d, b) && k(d, a) != null, img: DIF(P(d, a), P(d, b)) });
    return { quieto: igual(quieto, 2, 3), entrando: igual(quieto, .1, .2), contando: igual(cuenta, .3, .9), contado: igual(cuenta, 2, 4), antes: igual(resalta, 1, 1.5), resaltando: igual(resalta, 2.1, 2.3), mascara: igual(oculta, 1, 2),
      video: k(DOC([{ type: 'video', w: 100, h: 100 }]), 1), mblur: k(DOC([TXT({ mblur: true })]), 1), fondo: frameKey({ ...quieto, bg: 'aurora' }, 2), split: k(DOC([TXT({ split: 'char', inAnim: 'up' })]), .3) };
  });
  for (const n of ['quieto', 'contado', 'antes']) expect(r[n], n).toEqual({ clave: true, img: 0 });
  for (const n of ['entrando', 'contando', 'resaltando', 'mascara']) expect(r[n].clave, n).toBe(false);
  expect([r.video, r.mblur, r.fondo, r.split]).toEqual([null, null, null, null]);
});
test('un grupo con desenfoque de movimiento sale al exportar (antes desaparecía)', async ({ page }) => {
  await abrirApp(page, 'motion'); await page.evaluate(PINTAR);
  const r = await page.evaluate(() => { const { DOC, P, TINTA, DIF } = window, C = { type: 'shape', shape: 'rect', fill: '#fff', cont: 'g', w: 600, h: 400, inAnim: 'none', outAnim: 'none' }, dentro = { type: 'shape', shape: 'rect', w: 300, h: 300, fill: '#6FE7F2', en: 'g', inAnim: 'none', outAnim: 'none' };
    const quieto = DOC([dentro, { ...C, mblur: true }]), mueve = DOC([dentro, { ...C, mblur: true, keys: { x: [{ t: 0, v: 300, e: 'linear' }, { t: 1, v: 1600, e: 'linear' }] } }]);
    return { quieto: TINTA(P(quieto, 1, { motionBlur: 30 })), sin: TINTA(P(quieto, 1)), igual: DIF(P(quieto, 1, { motionBlur: 30 }), P(quieto, 1)), movido: DIF(P(mueve, .5, { motionBlur: 30 }), P(mueve, .5)) }; });
  expect(r.sin).toBeGreaterThan(4000); expect(Math.abs(r.quieto - r.sin)).toBeLessThan(400); expect(r.movido).toBeGreaterThan(30);
});
test('un texto con una palabra resaltada hace su barrido, máscara y desenfoque como los demás', async ({ page }) => {
  await abrirApp(page, 'motion'); await page.evaluate(PINTAR);
  const r = await page.evaluate(() => { const { DOC, TXT, P, TINTA } = window, out = {};
    for (const an of ['wipe', 'mask', 'blur']) { const n = hl => TINTA(P(DOC([TXT({ inAnim: an, inDur: 1, ...(hl ? { hlWord: 'Maliciosa', hlStyle: 'color', hlColor: '#ffffff', hlAt: 4 } : {}) })]), .3)); out[an] = [n(false), n(true), TINTA(P(DOC([TXT({})]), .3))]; }
    return out; });
  for (const [an, [normal, resaltado, entero]] of Object.entries(r)) { expect(normal, an + ' sirve de prueba').not.toBe(entero); expect(Math.abs(normal - resaltado), an).toBeLessThan(entero * .06 + 20); }
});
test('avisa antes de exportar si falta una tipografía', async ({ page }) => {
  await abrirApp(page, 'motion');
  const faltan = await page.evaluate(async () => { const { fuentesQueFaltan } = await import('/src/engine/fonts.js'), t = font => ({ type: 'text', font, text: 'a' }); return fuentesQueFaltan({ layers: [t('Bricolage Grotesque'), t('IBM Plex Mono'), t('No Existe'), { ...t('Oculta'), hidden: true }] }); });
  expect(faltan).toEqual(['No Existe']);
});

test.describe('conector: exportar_animacion', () => {
  let dir, c, antes; const canal = () => path.join(dir, 'Canal');
  test.beforeEach(() => {
    dir = tmp(); antes = { ...process.env }; const guion = path.join(dir, 'app', 'scripts', 'exportar-rotulos'); fs.mkdirSync(guion, { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
    fs.cpSync(path.join(__dirname, '..', 'servidor'), path.join(dir, 'app', 'servidor'), { recursive: true }); fs.mkdirSync(path.join(canal(), '2026-11 Vuelta', '07 Overlays'), { recursive: true });
    // un guion de mentira: apunta lo que le piden; «lento» espera a que lo cancelen y «falla» acaba mal
    fs.writeFileSync(path.join(guion, 'exportar-rotulos.mjs'), `const a = process.argv.slice(2), b = a[a.indexOf('--buscar') + 1]; console.log('Copia: x.json (hoy) · 1 rótulos · 10 fotogramas'); console.log('ARGS ' + JSON.stringify(a));
      if (b === 'falla') { console.error('Ninguna animación lleva «falla».'); process.exit(1); } else if (b === 'lento') process.stdin.on('data', d => { if (/cancelar/.test(d)) process.exit(1); }); else console.log('HECHO R01');`);
    Object.assign(process.env, { BEAGU_CONECTOR_PRUEBAS: '1', BEAGU_STUDIO_DIR: dir, BEAGU_CANAL_DIR: canal(), BEAGU_TRANSCRIPCION_ESPERA: '2500' });
    const f = require.resolve('../conector/server/index.js'); delete require.cache[f]; c = require(f);
  });
  test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_CANAL_DIR', 'BEAGU_TRANSCRIPCION_ESPERA']) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; borrar(dir); });
  test('va a 07 Overlays del vídeo pedido (o a la carpeta que se diga) con sus opciones, y está en el manifest y en la guía', async () => {
    const args = async a => JSON.parse(/ARGS (.*)/.exec(await c.callTool('exportar_animacion', a))[1]);
    expect(await args({ buscar: 'Vuelta · R', video_carpeta: 'Vuelta', solo: ['R01', 'R02'] })).toEqual(['--buscar', 'Vuelta · R', '--salida', path.join(canal(), '2026-11 Vuelta', '07 Overlays'), '--formato', 'mov', '--solo', 'R01,R02']);
    expect(await args({ buscar: 'x', formato: 'png', lista: true })).toEqual(['--buscar', 'x', '--salida', path.join(dir, 'app', 'exportados', 'overlays'), '--formato', 'png', '--lista']);
    expect(await args({ buscar: 'x', carpeta: path.join(dir, 'otra') })).toContain(path.join(dir, 'otra'));
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8')); expect(m.tools.map(t => t.name)).toContain('exportar_animacion'); expect(c.callTool('guia_beagu_studio', { seccion: 'capas' })).toContain('exportar_animacion');
  });
  test('errores claros, avance de lo que tarda y cancelar', async () => {
    await expect(c.callTool('exportar_animacion', {})).rejects.toThrow('Falta «buscar»'); await expect(c.callTool('exportar_animacion', { buscar: 'x', hoja: path.join(dir, 'no.md') })).rejects.toThrow('No existe la hoja');
    await expect(c.callTool('exportar_animacion', { buscar: 'falla' })).rejects.toThrow('Ninguna animación lleva «falla»');
    expect(await c.callTool('exportar_animacion', { buscar: 'lento' })).toContain('Exportando a DaVinci: 0 de 1'); await expect(c.callTool('exportar_animacion', { buscar: 'otra' })).rejects.toThrow('Ya hay otra exportación');
    expect(await c.callTool('exportar_animacion', { buscar: 'lento', cancelar: true })).toContain('cancelada'); expect(await c.callTool('exportar_animacion', { buscar: 'lento', cancelar: true })).toContain('No hay ninguna');
  });
});

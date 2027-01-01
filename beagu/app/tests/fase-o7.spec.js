// Fase O.7 (conector 3.11.0): el sujeto de cada plano (F-2) y el seguimiento en el short (F-3).
// Sin vídeos ni detector: la lógica pura (cajas simuladas → estado, zona muerta, suavizado, expresión de ffmpeg, claves ox/oy) y las cadenas de filtros.
// La detección real (Python + OpenCV + YuNet) no corre aquí.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const leer = f => fs.readFileSync(f, 'utf8');

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo7-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const VID = { w: 2688, h: 1520, fps: 30 }; // el recorte vertical enseña ~31,6 % del ancho
/* una cara de 12 % de ancho centrada en (cx, cy), en fracciones del fotograma */
const cara = (cx, cy = 0.4, w = 0.12) => ({ k: 'cara', x: cx - w / 2, y: cy - w * 0.9, w, h: w * 1.8, p: 0.9 });
/* muestras a 3 por segundo desde t = 0: `fx` da la caja (o null) de cada una */
const serie = (n, fx) => Array.from({ length: n }, (_, i) => ({ t: i / 3, c: fx(i) }));
// evalúa la expresión de ffmpeg (if, lt y t) en JavaScript
const evalExpr = (e, t) => new Function('t', 'iff', 'lt', `return ${e.replace(/\bif\(/g, 'iff(')}`)(t, (c, a, b) => (c ? a : b), (a, b) => a < b);

test('conector 3.11.0: versión, guía corta de menos de 400 palabras y la guía de shorts explica seguir y la cara cortada', () => {
  const c = C(), manifest = JSON.parse(leer(path.join(__dirname, '..', 'conector', 'manifest.json')));
  expect(manifest.version).toBe('3.25.0'); expect(leer(SERVER)).toContain("const VERSION = '3.25.0'");
  const resumen = c.callTool('guia_beagu_studio', {});
  expect(resumen.split(/\s+/).length).toBeLessThan(400);
  const shorts = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
  for (const s of ['"seguir":true', 'cara_cortada_en_origen', 'sin_sujeto', 'sujeto_se_mueve', 'cara cortada en el origen', '"entero"']) expect(shorts).toContain(s);
  expect(Object.keys(c.TOOLS.find(t => t.name === 'analizar_video').inputSchema.properties)).toContain('sujeto');
  for (const n of ['montar_short', 'ver_short', 'crear_short_proyecto']) expect(c.TOOLS.find(t => t.name === n).inputSchema.properties.guion.description).toContain('seguir?');
  expect(leer(path.join(__dirname, '..', 'package.json'))).toContain('server/sujeto.py');
});

test('F-2: una cara bien dentro del cuadro es ok y da x, y, zoom y ancho recomendados', () => {
  const c = C(), r = c.resumirSujeto(serie(30, () => cara(0.52, 0.35)), 0, 10, VID);
  expect(r.estado).toBe('ok'); expect(r.tipo).toBe('cara'); expect(r.cobertura).toBe(1);
  expect(r.x).toBeCloseTo(0.52, 2); expect(r.y).toBeCloseTo(0.35, 2);
  expect(r.zoom).toBeGreaterThanOrEqual(1); expect(r.zoom).toBeLessThanOrEqual(1.6);
  expect(r.ancho).toBeCloseTo(0.316 / r.zoom, 2); expect(r.cortes).toEqual([]);
});

test('F-2: la caja que toca el borde del original durante un rato es cara_cortada_en_origen, con su tiempo y su borde', () => {
  const c = C();
  // de 4 s a 6 s la cara sube hasta salirse por arriba del fotograma (y < 0)
  const ms = serie(30, i => (i >= 12 && i < 18 ? { ...cara(0.5, 0.35), y: -0.02 } : cara(0.5, 0.35)));
  const r = c.resumirSujeto(ms, 0, 10, VID);
  expect(r.estado).toBe('cara_cortada_en_origen');
  expect(r.cortes).toHaveLength(1); expect(r.cortes[0].bordes).toEqual(['superior']);
  expect(r.cortes[0].desde).toBeCloseTo(4, 1); expect(r.cortes[0].hasta).toBeCloseTo(6, 1);
  // por la derecha: x + w pasa de 1
  const d = c.resumirSujeto(serie(12, () => ({ k: 'cara', x: 0.93, y: 0.2, w: 0.12, h: 0.2, p: 0.9 })), 0, 4, VID);
  expect(d.estado).toBe('cara_cortada_en_origen'); expect(d.cortes[0].bordes).toEqual(['derecho']);
});

test('F-2: rozar el borde un solo fotograma no es una cara cortada, y en una persona los pies no cuentan', () => {
  const c = C();
  const uno = c.resumirSujeto(serie(30, i => (i === 10 ? { ...cara(0.5), y: -0.01 } : cara(0.5))), 0, 10, VID);
  expect(uno.estado).toBe('ok');
  const persona = { k: 'persona', x: 0.4, y: 0.1, w: 0.2, h: 0.9, p: 1 }; // los pies llegan al borde de abajo
  expect(c.bordesTocados(persona)).toEqual([]); expect(c.resumirSujeto(serie(9, () => persona), 0, 3, VID).estado).toBe('ok');
  expect(c.bordesTocados({ ...persona, x: -0.03 })).toEqual(['izquierdo']);
  expect(c.bordesTocados({ k: 'cara', x: 0.4, y: 0.85, w: 0.1, h: 0.2, p: 1 })).toEqual(['inferior']);
});

test('F-2: sin_sujeto cuando casi no se detecta nada y sujeto_se_mueve cuando recorre más de un tercio del recorte', () => {
  const c = C();
  expect(c.resumirSujeto(serie(30, i => (i < 3 ? cara(0.5) : null)), 0, 10, VID).estado).toBe('sin_sujeto');
  expect(c.resumirSujeto([], 0, 4, VID).estado).toBe('sin_sujeto');
  const mueve = c.resumirSujeto(serie(30, i => cara(0.25 + i * 0.016)), 0, 10, VID);
  expect(mueve.estado).toBe('sujeto_se_mueve'); expect(mueve.recorrido).toBeGreaterThan(0.1);
  // en un plano vertical el recorte ya enseña todo el ancho: nada que seguir
  expect(c.resumirSujeto(serie(30, i => cara(0.25 + i * 0.016)), 0, 10, { w: 1080, h: 1920 }).estado).toBe('ok');
  // un tramo corto sin muestra propia usa la más cercana
  expect(c.resumirSujeto(serie(30, () => cara(0.5)), 4.1, 4.2, VID).estado).toBe('ok');
});

test('F-2: la cara manda sobre la persona y se elige la mayor', () => {
  const c = C();
  const p = { k: 'persona', x: 0.1, y: 0.1, w: 0.5, h: 0.8, p: 1 }, a = cara(0.8, 0.3, 0.05), b = cara(0.4, 0.3, 0.1);
  expect(c.cajaDeSujeto([p, a, b])).toBe(b); expect(c.cajaDeSujeto([p])).toBe(p); expect(c.cajaDeSujeto([])).toBe(null);
});

test('F-3: la zona muerta evita el temblor y el recorte sigue cuando el sujeto se va de verdad', () => {
  const c = C();
  const tiembla = c.rutaDeSujeto(serie(31, i => cara(0.5 + (i % 2 ? 0.012 : -0.012))), 0, 10);
  expect(Math.max(...tiembla.map(p => p[1])) - Math.min(...tiembla.map(p => p[1]))).toBeLessThan(0.001); // quieta
  const camina = c.rutaDeSujeto(serie(31, i => cara(0.3 + (i / 30) * 0.4)), 0, 10);
  expect(camina[0][0]).toBe(0); expect(camina[camina.length - 1][0]).toBeCloseTo(10, 1);
  expect(camina[camina.length - 1][1]).toBeGreaterThan(0.6); // llega cerca de donde está
  const xs = camina.map(p => p[1]); expect(xs.every((x, i) => !i || x >= xs[i - 1] - 1e-9)).toBe(true); // sin vaivenes
  expect(camina.length).toBeLessThan(31); // simplificada
  // velocidad máxima: un salto de la cara no teletransporta el recorte
  const salto = c.rutaDeSujeto(serie(31, i => cara(i < 15 ? 0.2 : 0.8)), 0, 10);
  const v = Math.max(...salto.slice(1).map((p, i) => Math.abs(p[1] - salto[i][1]) / (p[0] - salto[i][0])));
  expect(v).toBeLessThanOrEqual(c.SUJ.vMax * 1.01);
  // una detección suelta (falso positivo de un solo fotograma) se ignora
  const falso = c.rutaDeSujeto(serie(31, i => (i === 10 ? cara(0.95) : cara(0.5))), 0, 10);
  expect(Math.max(...falso.map(p => p[1]))).toBeLessThan(0.52);
  expect(c.rutaDeSujeto([], 0, 5)).toBe(null);
});

test('F-3: la expresión de ffmpeg interpola linealmente la ruta y acaba en el último valor', () => {
  const c = C(), e = c.exprRuta([[0, 100], [2, 300], [4, 300], [6, 100]]);
  expect(evalExpr(e, 0)).toBe(100); expect(evalExpr(e, 1)).toBe(200); expect(evalExpr(e, 3)).toBe(300);
  expect(evalExpr(e, 5)).toBe(200); expect(evalExpr(e, 9)).toBe(100);
  expect(c.exprRuta([[0, 7], [3, 7]])).toBe('7'); expect(c.exprRuta([[0, 5]])).toBe('5');
  const ruta = [[0, 0.3, 0.5], [2, 0.5, 0.5], [4, 0.7, 0.5]];
  // el recorte no se sale del plano: la esquina se limita como con x fija
  const g = c.cropIn(1080, 1920, [0, 0, 2688, 1520], 0.5, 0.5, 1, ruta);
  expect(g).toMatch(/^crop=856:1520:'if\(lt\(t,2\),/); expect(g).toContain(":'0',scale"); // y fija (zoom 1: solo cabe una posición)
  expect(evalExpr(g.match(/:'(if[^']*)':/)[1], 0)).toBe(Math.round(0.3 * 2688 - 428));
  expect(evalExpr(g.match(/:'(if[^']*)':/)[1], 4)).toBe(Math.round(0.7 * 2688 - 428));
  // sin ruta, igual que siempre
  expect(c.cropIn(1080, 1920, [0, 0, 2688, 1520], 0.5, 0.5, 1)).toMatch(/^crop=856:1520:\d+:0,scale=1080:1920/);
});

test('F-3: frameGraph usa la ruta en recorte y partido; posicionEn da el instante de la vista previa', () => {
  const c = C(), ruta = [[0, 0.3, 0.4], [4, 0.7, 0.4]], vid = { w: 2688, h: 1520 };
  const tr = { modo: 'recorte', x: 0.5, y: 0.5, zoom: 1, ruta }, g = c.frameGraph(tr, vid, 'a', 'b', 0);
  expect(g).toContain("'if(lt(t,4)"); expect(c.frameGraph({ ...tr, ruta: null }, vid, 'a', 'b', 0)).not.toContain('lt(t');
  const p = c.posicionEn(ruta, 1); expect(p.x).toBeCloseTo(0.4, 5); expect(p.y).toBeCloseTo(0.4, 5);
  expect(c.posicionEn(ruta, 99).x).toBeCloseTo(0.7, 5);
});

test('F-3: crear_short_proyecto lleva la ruta como claves de ox y oy en el clip de vídeo', () => {
  const c = C(), vid = { w: 1920, h: 1080 };
  const tr = { modo: 'recorte', x: 0.5, y: 0.5, zoom: 1, off: 0, len: 4, prof: c.shortProfile(), ruta: [[0, 0.3, 0.5], [2, 0.5, 0.5], [4, 0.7, 0.5]] };
  const [clip] = c.shortClips(tr, vid, { w: 1920, h: 1080 });
  expect(clip.keys.ox.map(k => k.t)).toEqual([0, 2, 4]); expect(clip.keys.ox[0].v).toBeLessThan(clip.keys.ox[1].v); expect(clip.keys.ox[1].v).toBeLessThan(clip.keys.ox[2].v);
  expect(clip.keys.oy).toBeUndefined(); // y no se mueve a zoom 1
  expect(clip.ox).toBe(clip.keys.ox[0].v);
  const [fijo] = c.shortClips({ ...tr, ruta: null }, vid, { w: 1920, h: 1080 }); expect(fijo.keys).toBeUndefined();
});

test('F-2: el texto de la respuesta lista los tramos con la cara cortada, sus tiempos y las alternativas', () => {
  const c = C();
  const sujeto = c.resumirSujeto(serie(30, i => (i >= 12 && i < 18 ? { ...cara(0.5, 0.35), x: -0.03 } : cara(0.5, 0.35))), 0, 10, VID);
  const G = { tramos: [{ i: 0, desde: 100, hasta: 110, sujeto: { ...sujeto, cortes: sujeto.cortes.map(z => ({ ...z, desde: z.desde + 100, hasta: z.hasta + 100 })) } }, { i: 1, desde: 120, hasta: 125, sujeto: { estado: 'ok' } }] };
  const t = c.textoSujeto(G);
  for (const s of ['aquí la cara ya está cortada', '104,0–106,0 s (tramos[0])', 'borde izquierdo', '"entero"', 'fondoBorroso', 'acortar el tramo', 'descartarlo']) expect(t).toContain(s);
  expect(t).not.toContain('tramos[1]');
  expect(c.textoSujeto({ tramos: [{ i: 0, desde: 1, hasta: 2, sujeto: { estado: 'ok' } }] })).toBe('');
  const m = c.textoSujeto({ tramos: [{ i: 2, desde: 5, hasta: 9, sujeto: { estado: 'sujeto_se_mueve', seMueve: true, cortes: [] } }] });
  expect(m).toContain('"seguir": true'); expect(m).toContain('tramos[2]');
});

test('las claves de ox y oy valen en el motor de la app (el clip de vídeo las anima) y en el conector', async ({ page }) => {
  expect(leer(SERVER)).toMatch(/KEY_NAMES = \[[^\]]*'ox', 'oy'/);
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { normalizeScene } = await import('/src/model/scene.js');
    const { keyedState } = await import('/src/engine/keys.js');
    const d = normalizeScene({ dur: 5, aspect: '9:16', layers: [{ type: 'shape', shape: 'rect', x: 100, y: 100, w: 50, h: 50, keys: { ox: [{ t: 0, v: -0.5, ease: 'linear' }, { t: 2, v: 0.5, ease: 'linear' }], oy: [{ t: 0, v: 3 }] } }] }, 'motion');
    const L = d.layers[0];
    return { keys: Object.keys(L.keys || {}), medio: keyedState(L, 1).ox, oy: L.keys.oy.map(k => k.v) };
  });
  expect(r.keys).toEqual(expect.arrayContaining(['ox', 'oy'])); expect(r.medio).toBeCloseTo(0, 5); expect(r.oy[0]).toBe(1); // 3 se limita a 1
});

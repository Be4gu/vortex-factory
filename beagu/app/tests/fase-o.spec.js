// Fase O.1 y O.2 (conector 3.8.0): quitar silencios en los shorts y exportar_miniatura con variantes A/B/C.
// Sin vídeos ni imágenes de prueba: el troceo de tramos se prueba con una transcripción simulada (lógica pura); el render real de
// exportar_miniatura solo se comprueba con el navegador del sistema y escribe en una carpeta temporal que se borra.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_MINIATURAS_DIR']) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });

const W = (texto, desde, hasta) => ({ texto, desde, hasta });
/* "Hola a todos" (0,5–1,5), pausa de 1,5 s, "esto es" (3,0–3,6), pausa de 0,2 s, "una prueba" (3,8–4,6), pausa de 3,4 s hasta el final del tramo (8) */
const FRASES = [
  { desde: 0.5, hasta: 1.5, texto: 'Hola a todos', palabras: [W('Hola', 0.5, 0.9), W('a', 0.9, 1.0), W('todos', 1.0, 1.5)] },
  { desde: 3.0, hasta: 4.6, texto: 'esto es una prueba', palabras: [W('esto', 3.0, 3.3), W('es', 3.3, 3.6), W('una', 3.8, 4.1), W('prueba', 4.1, 4.6)] },
];
const redond = l => l.map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);

test('conector 3.8.0: exportar_miniatura y las dos opciones de los shorts están en TOOLS, el manifest y la guía', () => {
  const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
  expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(SERVER, 'utf8')).toContain("const VERSION = '3.25.0'");
  expect(c.TOOLS.map(t => t.name)).toContain('exportar_miniatura'); expect(manifest.tools.map(t => t.name)).toContain('exportar_miniatura');
  expect(c.TOOLS.find(t => t.name === 'crear_miniatura').inputSchema.properties.variantes.maxItems).toBe(2);
  for (const n of ['montar_short', 'ver_short', 'crear_short_proyecto']) expect(c.TOOLS.find(t => t.name === n).inputSchema.properties.guion.description).toContain('silencios');
  const shorts = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
  expect(shorts).toContain('"silencios": { "minimo": 0.35, "margen": 0.08 }'); expect(shorts).toContain('"ritmo": "dinamico"'); expect(shorts).toContain('silencedetect');
  const mini = c.callTool('guia_beagu_studio', { seccion: 'miniaturas' });
  expect(mini).toContain('exportar_miniatura'); expect(mini).toContain('BEAGU_MINIATURAS_DIR'); expect(mini).toContain('AAAA-MM_tema_miniatura_A.jpg');
  expect(c.callTool('guia_beagu_studio')).toContain('exportar_miniatura');
  expect(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.gitignore'), 'utf8')).toMatch(/^\/beagu\/app\/exportados\/$/m);
});

test('silencios: parseSilencios acepta true, un objeto o false, y acota los valores', () => {
  const c = C();
  expect(c.parseSilencios(undefined)).toBeNull(); expect(c.parseSilencios(false)).toBeNull(); expect(c.parseSilencios('no')).toBeNull();
  expect(c.parseSilencios(true)).toEqual({ minimo: 0.35, margen: 0.08, ruido: -35 });
  expect(c.parseSilencios({ minimo: 0.6 })).toEqual({ minimo: 0.6, margen: 0.08, ruido: -35 });
  expect(c.parseSilencios({ minimo: 99, margen: -1, ruido: -3 })).toEqual({ minimo: 5, margen: 0, ruido: -10 });
});

test('silencios: las pausas salen de las palabras de la transcripción y el tramo se parte saltándolas (con margen)', () => {
  const c = C(), p = c.pausasDePalabras(FRASES, 0, 8);
  expect(redond(p)).toEqual([[0, 0.5], [1.5, 3.0], [3.6, 3.8], [4.6, 8]]);
  // pausas de 0,35 s o más, con 0,08 s a cada lado: la de 0,2 s se queda, la inicial y la final se recortan
  const trozos = c.cortarPausas(0, 8, p, { minimo: 0.35, margen: 0.08 });
  expect(redond(trozos)).toEqual([[0.42, 1.58], [2.92, 4.68]]);
  expect(redond(c.cortarPausas(0, 8, p, { minimo: 0.15, margen: 0.05 }))).toEqual([[0.45, 1.55], [2.95, 3.65], [3.75, 4.65]]);
  expect(c.cortarPausas(0, 8, [], { minimo: 0.35, margen: 0.08 })).toEqual([[0, 8]]); // sin pausas: el tramo entero
  expect(c.pausasDePalabras(FRASES, 10, 12)).toBeNull(); // sin palabras en el tramo: hay que usar otra fuente
});

test('silencios: los rangos de voz valen cuando no hay palabras', () => {
  const c = C(), p = c.pausasDeVoz([[0.5, 1.5], [3, 4.6]], 0, 8);
  expect(redond(p)).toEqual([[0, 0.5], [1.5, 3], [4.6, 8]]);
  expect(redond(c.pausasDeVoz([{ desde: 2, hasta: 6 }], 4, 8))).toEqual([[6, 8]]);
  expect(c.pausasDeVoz([[20, 30]], 0, 8)).toBeNull(); expect(c.pausasDeVoz(null, 0, 8)).toBeNull();
});

test('silencios: quitarSilencios parte cada tramo, recalcula off e i, y "ritmo dinamico" alterna el zoom 1 / 1,12', async () => {
  const c = C(), avisos = [], sil = c.parseSilencios(true);
  const base = { prof: {}, modo: 'recorte', x: 0.5, y: 0.5, zoom: 1 };
  const tramos = [
    { ...base, i: 0, desde: 0, hasta: 8, len: 8, off: 0, sil },
    { ...base, i: 1, desde: 20, hasta: 25, len: 5, off: 8, sil: null, zoom: 1.5 }, // este tramo no pide silencios: queda como está
  ];
  const out = await c.quitarSilencios(tramos, { audio: {} }, { frases: FRASES, voz: null, falta: [] }, 'dinamico', avisos);
  expect(out.map(t => [t.i, +t.desde.toFixed(2), +t.hasta.toFixed(2), +t.off.toFixed(2), t.zoom])).toEqual([[0, 0.42, 1.58, 0, 1], [1, 2.92, 4.68, 1.16, 1.12], [2, 20, 25, 2.92, 1.5]]);
  expect(out[0].len + out[1].len + out[2].len).toBeCloseTo(1.16 + 1.76 + 5, 5);
  expect(avisos.join(' ')).toContain('tramos[0]: 2 trozos'); expect(avisos.join(' ')).toContain('las palabras de la transcripción');
  // sin "ritmo": el zoom no cambia
  const normal = await c.quitarSilencios([{ ...base, i: 0, desde: 0, hasta: 8, len: 8, off: 0, sil }], { audio: {} }, { frases: FRASES, falta: [] }, undefined, []);
  expect(normal.map(t => t.zoom)).toEqual([1, 1]);
  // sin audio y sin transcripción que sirva: se avisa y el tramo queda entero (no hace falta ffmpeg)
  const av2 = []; const entero = await c.quitarSilencios([{ ...base, i: 0, desde: 0, hasta: 8, len: 8, off: 0, sil }], { audio: null }, null, null, av2);
  expect(entero).toHaveLength(1); expect(av2[0]).toContain('no tiene sonido');
  // una transcripción que no cubre el tramo no se usa (sus huecos no son silencios): cae en ffmpeg, que aquí no hay vídeo y avisa
  const av3 = []; const sinCubrir = await c.quitarSilencios([{ ...base, i: 0, desde: 0, hasta: 8, len: 8, off: 0, sil }], { audio: null }, { frases: FRASES, falta: [[0, 8]] }, null, av3);
  expect(sinCubrir).toHaveLength(1); expect(av3[0]).toContain('no tiene sonido');
});

test('silencios: los subtítulos palabra a palabra se pasan a través de los cortes (shortWords)', () => {
  const c = C(), p = c.pausasDePalabras(FRASES, 0, 8), trozos = c.cortarPausas(0, 8, p, { minimo: 0.35, margen: 0.08 });
  const tramos = c.trocearTramo({ desde: 0, hasta: 8, len: 8, off: 0, zoom: 1 }, trozos); let off = 0; tramos.forEach(t => { t.off = off; off += t.len; });
  const ws = c.shortWords(FRASES, tramos);
  expect(ws.map(w => w.w)).toEqual(['Hola', 'a', 'todos', 'esto', 'es', 'una', 'prueba']);
  // "Hola" empieza en 0,5 del vídeo = 0,08 s dentro del primer subtramo; "esto" (3,0) es 0,08 s dentro del segundo, que empieza en 1,16 del short
  expect(ws[0].s).toBeCloseTo(0.08, 5); expect(ws[3].s).toBeCloseTo(1.16 + 0.08, 5);
  expect(ws[6].e).toBeCloseTo(1.16 + 4.6 - 2.92, 5);
  expect(ws.every((w, i) => i === 0 || w.s >= ws[i - 1].s)).toBe(true);
});

test('exportar_miniatura: nombre AAAA-MM_tema_miniatura_A.jpg, carpeta por BEAGU_MINIATURAS_DIR o app/exportados/miniaturas', () => {
  const c = C(), f = new Date(2026, 10, 3);
  expect(c.nombreMiniatura('Ruta del Peñalara', 'A', f)).toBe('2026-11_ruta-del-penalara_miniatura_A.jpg');
  expect(c.nombreMiniatura('Miniatura', 'C', f)).toBe('2026-11_miniatura_C.jpg');
  expect(c.nombreMiniatura('', 'B', f)).toBe('2026-11_miniatura_B.jpg');
  expect(c.miniaturasDir()).toBe(path.join(dir, 'app', 'exportados', 'miniaturas'));
  process.env.BEAGU_MINIATURAS_DIR = path.join(dir, 'otra'); expect(c.miniaturasDir()).toBe(path.join(dir, 'otra'));
});

test('crear_miniatura con variantes: se mandan a la bandeja junto a la escena; más de 2 o mal formadas, error', () => {
  const c = C(), escena = { layers: [{ type: 'text', text: 'ASÍ SÍ', name: 'TITULAR', y: 360 }] };
  const r = c.callTool('crear_miniatura', { nombre: 'Prueba', escena, variantes: [{ capas: [{ capa: 'TITULAR', text: 'ASÍ NO' }] }, { escena: { bg1: '#7A1F1F' } }] });
  expect(r).toContain('con 2 variantes (B y C)');
  const inbox = path.join(dir, 'app', 'inbox'), idx = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(inbox, idx.items[0].file), 'utf8'));
  expect(data.tipo).toBe('miniatura'); expect(data.variantes).toHaveLength(2); expect(data.variantes[0].capas[0].text).toBe('ASÍ NO');
  expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena, variantes: [{}, {}, {}] })).toThrow('máximo 2');
  expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena, variantes: [{ capas: [{ text: 'sin capa' }] }] })).toThrow('necesita «capa»');
  expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena, variantes: 'no' })).toThrow('«variantes»');
  // sin variantes: la bandeja no lleva el campo
  c.callTool('crear_miniatura', { nombre: 'Sola', escena });
  const idx2 = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8')), ultima = JSON.parse(fs.readFileSync(path.join(inbox, idx2.items[idx2.items.length - 1].file), 'utf8'));
  expect(ultima.variantes).toBeUndefined();
});

test('exportar_miniatura: errores claros sin escena, con letras que no existen o con una miniatura que no se envió', async () => {
  const c = C(), escena = { layers: [{ type: 'text', text: 'HOLA', y: 360 }] };
  await expect(c.callTool('exportar_miniatura', {})).rejects.toThrow('Indica «nombre»');
  await expect(c.callTool('exportar_miniatura', { nombre: 'No existe' })).rejects.toThrow('No encuentro en la bandeja');
  await expect(c.callTool('exportar_miniatura', { escena, cuales: ['B'] })).rejects.toThrow('«cuales» tiene que ser');
  await expect(c.callTool('exportar_miniatura', { escena: { layers: [{ type: 'shape', shape: 'garabato' }] } })).rejects.toThrow('la forma «garabato» no existe');
});

test('variantes en el modelo: withVariants deja doc.variants como ThumbEditor (A activa con data null, B y C con su documento)', async ({ page }) => {
  await abrirApp(page);
  const r = await page.evaluate(async () => {
    const { normalizeScene, withVariants } = await import('/src/model/scene.js');
    const base = normalizeScene({ bg1: '#101820', layers: [{ type: 'text', text: 'ASÍ SÍ', name: 'TITULAR', y: 360, fill: '#FFFFFF' }] }, 'thumb');
    const { doc, avisos } = withVariants(base, [{ capas: [{ capa: 'TITULAR', text: 'ASÍ NO' }] }, { bg1: '#7A1F1F', capas: [{ capa: 'NO EXISTE', text: 'x' }] }, { escena: { bg1: '#000000' } }]);
    const sin = withVariants(base, []);
    return {
      nombres: doc.variants.map(v => v.name), vi: doc.vi, aData: doc.variants[0].data,
      aTexto: doc.layers[0].text, bTexto: doc.variants[1].data.layers[0].text, cTexto: doc.variants[2].data.layers[0].text, cBg: doc.variants[2].data.bg1, aBg: doc.bg1,
      bSinVariantes: 'variants' in doc.variants[1].data, avisos, sin: sin.doc === base,
    };
  });
  expect(r.nombres).toEqual(['A', 'B', 'C']); expect(r.vi).toBe(0); expect(r.aData).toBeNull();
  expect(r.aTexto).toBe('ASÍ SÍ'); expect(r.bTexto).toBe('ASÍ NO'); expect(r.cTexto).toBe('ASÍ SÍ');
  expect(r.cBg).toBe('#7A1F1F'); expect(r.aBg).toBe('#101820'); expect(r.bSinVariantes).toBe(false);
  expect(r.avisos.join(' ')).toContain('variante C: no hay ninguna capa «NO EXISTE»'); expect(r.avisos.join(' ')).toContain('solo caben 3 miniaturas');
  expect(r.sin).toBe(true);
});

test('exportar_miniatura de verdad: A, B y C en JPG de menos de 2 MB (navegador sin ventana; se salta si no hay)', async () => {
  test.skip(!C().findBrowser(), 'No hay Brave, Chrome ni Edge instalados');
  const fix = path.join(__dirname, '..');
  test.skip(!fs.existsSync(path.join(fix, 'dist', 'vista.html')), 'Falta compilar la app (npm run build)');
  const salida = path.join(dir, 'salida'); process.env.BEAGU_MINIATURAS_DIR = salida;
  fs.rmSync(path.join(dir, 'app'), { recursive: true, force: true }); fs.symlinkSync(fix, path.join(dir, 'app'), 'junction'); // <dir>/app = esta copia de la app, ya compilada
  const c = C();
  const r = await c.callTool('exportar_miniatura', { tema: 'Prueba Fase O', escena: { layers: [{ type: 'text', text: 'HOLA', name: 'TITULAR', y: 360, size: 200 }] }, variantes: [{ capas: [{ capa: 'TITULAR', text: 'ADIOS' }] }, { bg1: '#7A1F1F' }] });
  const mes = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const files = fs.readdirSync(salida).sort();
  expect(files).toEqual(['A', 'B', 'C'].map(l => `${mes}_prueba-fase-o_miniatura_${l}.jpg`));
  for (const f of files) { const b = fs.readFileSync(path.join(salida, f)); expect(b.subarray(0, 2).toString('hex')).toBe('ffd8'); expect(b.length).toBeLessThan(2e6); expect(b.length).toBeGreaterThan(3000); }
  expect(fs.readFileSync(path.join(salida, files[0])).equals(fs.readFileSync(path.join(salida, files[1])))).toBe(false); // la variante B no es igual que la A
  expect(r).toContain('exportadas');
});

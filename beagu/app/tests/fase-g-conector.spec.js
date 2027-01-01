// Fase G (G.4 y G.5): kit de marca en los shorts y en el conector. Sin vídeos: solo el .ass, la guía y las herramientas.
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const RAIZ = path.join(__dirname, '..');
const SERVER = path.join(RAIZ, 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const palabras = txt => txt.split(' ').map((w, i) => ({ w, frase: 0, s: i * 0.4, e: i * 0.4 + 0.35 }));

test('G.4 · grupos de la marca: hasta 2 palabras o 10 caracteres y se corta en la puntuación', () => {
  const c = C(), g = ws => c.wordGroups(ws, 'palabra').map(x => x.map(w => w.w).join(' '));
  expect(g(palabras('Pues la he repartido en tres fases.'))).toEqual(['Pues la', 'he', 'repartido', 'en tres', 'fases.']);
  expect(g(palabras('Bueno, ¿y cómo se ha ido'))).toEqual(['Bueno,', '¿y cómo', 'se ha', 'ido']);
  expect(c.wordGroups(palabras('a b c d e')).map(x => x.length)).toEqual([4, 1]); // lo de siempre no cambia
});

test('G.4 · subtítulos de la marca: Bricolage, sin mayúsculas, sombra difusa, palabra en cian y entrada que sube', () => {
  const c = C(), prof = c.shortProfile('youtube');
  const e = c.parseSubEstilo(null, prof, { font: 'Bricolage Grotesque', marca: true, colorGuion: '#6FE7F2' });
  expect(e).toMatchObject({ tamano: 76, relleno: '#FFFFFF', borde: 0, color_resaltado: '#6FE7F2', posicion: 0.68, marca: true, suave: true });
  const ass = c.buildAss([{ w: 'Hola', frase: 0, s: 0, e: 0.5 }, { w: 'tú.', frase: 0, s: 0.5, e: 1 }], { prof, estilo: e });
  expect(ass).toContain('Hola');
  expect(ass).not.toContain('HOLA');
  expect(ass).toContain('\\fnBricolage Grotesque\\b1');
  expect(ass).toContain('\\blur'); // sombra difusa
  expect(ass).toContain('\\move('); // sube
  expect(ass).toContain('\\fad(180,0)'); // 0,18 s
  // la palabra que suena en cian (#6FE7F2, en BGR): mientras suena «Hola» va en cian y el resto en blanco
  expect(ass).toMatch(/Dialogue: 1,0:00:00\.00,0:00:00\.50,S,.*\{\\1c&H00F2E76F&\}Hola\{\\1c&H00FFFFFF&\} \{\\1c&H00FFFFFF&\}tú/);
  // y a 0,68 de 1920 (1306 px): el texto de las 76 px queda centrado ahí
  const y = +ass.match(/Dialogue: 1,.*\\move\(\d+,(\d+),\d+,(\d+)/)[2];
  expect(y).toBeGreaterThan(1306 - 100); expect(y).toBeLessThan(1306);
});

test('G.4 · con caja o resalte en caja el dibujo es el de siempre, y el estilo clásico sigue en Anton y mayúsculas', () => {
  const c = C(), prof = c.shortProfile('youtube');
  expect(c.parseSubEstilo({ caja: '#0B4250' }, prof, { marca: true }).suave).toBe(false);
  const e = c.parseSubEstilo(null, prof, { font: 'Anton' });
  expect(e).toMatchObject({ tamano: 104, color_resaltado: '#FFD400', marca: false });
  const ass = c.buildAss([{ w: 'hola', frase: 0, s: 0, e: 0.5 }], { prof, estilo: e });
  expect(ass).toContain('HOLA');
  expect(ass).not.toContain('\\move(');
});

test('G.4 · título de arriba y «lugar o ruta»: caja redondeada, línea discontinua, textos y perfil', () => {
  const c = C(), prof = c.shortProfile('youtube'), e = c.parseSubEstilo(null, prof, { font: 'Bricolage Grotesque', marca: true });
  const t1 = { texto: 'Mi entrenamiento en *tres fases*', s: 0.3, e: 6, x: 0.5, y: 0.11, size: 56, estilo: 'caja', fill: '#FFFFFF', caja: '#E62117', alinear: 'centro', borde: null };
  const a1 = c.buildAss([], { prof, estilo: e, textos: [t1] });
  expect(a1).toContain('\\p1}m '); // dibujos
  expect(a1).toContain('\\1c&H0050420B&'); // #0B4250: el rojo de la cinta no se usa
  expect(a1).not.toMatch(/Dialogue.*1721E6/);
  expect(a1).toContain('\\1c&H00FCFAEE&'); // texto #EEFAFC
  expect(a1).toContain('tres fases'); expect(a1).not.toContain('*');
  expect(a1).toMatch(/Dialogue: 3,.*\\fnBricolage Grotesque\\b1/);
  const t2 = { texto: 'Cima', texto2: 'km 6,2 · 1.642 m', s: 0, e: 3, x: 0.05, y: 0.56, size: 67, estilo: 'lugar', fill: '#FFFFFF', caja: null, alinear: 'izquierda', borde: null };
  const a2 = c.buildAss([], { prof, estilo: e, textos: [t2] });
  expect(a2).toContain('\\fnBricolage Grotesque ExtraBold');
  expect(a2).toContain('\\fnIBM Plex Mono Medium');
  expect(a2).toContain('\\1a&H2E&'); // panel al 82 %
  expect(a2).toContain('km 6,2 · 1.642 m');
  // sin estilo de marca, el rótulo es el de siempre
  const a3 = c.buildAss([], { prof, textos: [t1] });
  expect(a3).not.toContain('\\p1');
});

test('G.4 · fuentes de la marca y medidas del .ttf', () => {
  const c = C(), d = path.join(RAIZ, 'conector', 'fuentes');
  for (const f of ['Anton-Regular.ttf', 'BricolageGrotesque-Bold.ttf', 'BricolageGrotesque-ExtraBold.ttf', 'IBMPlexMono-Medium.ttf', 'IBMPlexMono-SemiBold.ttf', 'OFL-BricolageGrotesque.txt', 'OFL-IBMPlexMono.txt']) expect(fs.existsSync(path.join(d, f)), f).toBe(true);
  const m = c.ttfMedidas(path.join(d, 'IBMPlexMono-Medium.ttf'));
  expect(m.ancho('abcd')).toBeCloseTo(4 * 0.6, 2); // monoespaciada: 600/1000 por letra
  const b = c.ttfMedidas(path.join(d, 'BricolageGrotesque-Bold.ttf'));
  expect(b.winAsc + b.winDesc).toBeGreaterThan(1.4);
  expect(b.ancho('Hola mundo')).toBeGreaterThan(3);
  expect(c.FONTS).toContain('IBM Plex Mono'); expect(c.APP_FONTS).toContain('IBM Plex Mono');
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).scripts.conector;
  for (const f of ['BricolageGrotesque-Bold.ttf', 'BricolageGrotesque-ExtraBold.ttf', 'IBMPlexMono-Medium.ttf', 'IBMPlexMono-SemiBold.ttf', 'kit-de-marca.json']) expect(pkg).toContain(f);
});

test('G.5 · kit_de_marca: solo lectura, usa el kit empaquetado y el de la app si Ana lo ha editado', () => {
  const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(RAIZ, 'conector', 'manifest.json'), 'utf8'));
  expect(manifest.tools.map(t => t.name)).toContain('kit_de_marca'); expect(c.TOOLS.map(t => t.name)).toContain('kit_de_marca');
  expect(fs.readFileSync(path.join(RAIZ, 'conector', 'kit-de-marca.json'), 'utf8')).toBe(fs.readFileSync(path.join(RAIZ, 'docs', 'marca', 'kit.json'), 'utf8')); // la copia que va en el paquete
  delete process.env.BEAGU_KIT_MARCA; const sinKit = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'beagu-sin-')); fs.mkdirSync(path.join(sinKit, 'app')); fs.writeFileSync(path.join(sinKit, 'app', 'index.html'), ''); process.env.BEAGU_STUDIO_DIR = sinKit; // una app sin kit guardado
  const txt = c.callTool('kit_de_marca', {});
  expect(txt).toContain('#0B4250'); expect(txt).toContain('#6FE7F2'); expect(txt).toContain('Bricolage Grotesque'); expect(txt).toContain('IBM Plex Mono'); expect(txt).toContain('@CanalDePrueba'); expect(txt).toContain('"1080x1920": 76');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'beagu-kit-'));
  try {
    const f = path.join(dir, 'kit.json'); fs.writeFileSync(f, JSON.stringify({ nombre: 'Otro', usuario: '@Otro', colores: { cianClaro: '#112233', cianOscuro: 'rojo' } }));
    process.env.BEAGU_KIT_MARCA = f;
    const k = c.kitMarca();
    expect(k.nombre).toBe('Otro'); expect(k.colores.cianClaro).toBe('#112233'); expect(k.colores.cianOscuro).toBe('#0B4250'); // lo que no es un color se descarta
  } finally { delete process.env.BEAGU_KIT_MARCA; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('G.5 · guía y valores por defecto: la guía recomienda la marca; texto y subtítulos salen con Bricolage, blanco, sombra y cian', () => {
  const c = C(), guia = c.callTool('guia_beagu_studio', { seccion: 'estilo' });
  for (const t of ['Bricolage Grotesque', 'IBM Plex Mono', '#0B4250', '#6FE7F2', '#E9F4F6', '#0D2329']) expect(guia).toContain(t);
  expect(c.callTool('guia_beagu_studio', { seccion: 'shorts' })).toContain('"estilo":"clasico"');
  const [t, s, s2, otro] = c.marcaPorDefecto([{ type: 'text', text: 'Hola' }, { type: 'subtitulos', cues: [] }, { type: 'subtitulos', cues: [], font: 'Anton', stroke: '#000000', strokeW: 9 }, { type: 'text', text: 'x', font: 'Anton' }]);
  expect(t.font).toBe('Bricolage Grotesque'); expect(otro.font).toBe('Anton');
  expect(s).toMatchObject({ font: 'Bricolage Grotesque', fill: '#FFFFFF', strokeW: 0, upper: false, hlStyle: 'color', hlColor: '#6FE7F2', shadow: true });
  expect(s2.strokeW).toBe(9); expect(s2.font).toBe('Anton'); expect(s2.shadow).toBeUndefined();
});

// Mejora V.3 · S2: crear_short_proyecto deja el short como proyecto editable 9:16 en la bandeja de la app (proxy en app/medios,
// clips de vídeo + audio vinculado, rótulos, una capa de subtítulos). Los vídeos de prueba los hace ffmpeg en una carpeta temporal.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-s2-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
const ffmpeg = () => { try { return C().findFfmpeg(); } catch (e) { return null; } };
const hazVideo = (nombre, vcodec) => {
  const f = path.join(dir, nombre), r = spawnSync(ffmpeg().ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=8', '-f', 'lavfi', '-i', 'sine=frequency=300:d=8', '-c:v', ...vcodec, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f]);
  return r.status === 0 ? f : null;
};
const escenaDe = () => { const d = path.join(dir, 'app', 'inbox'); return fs.readdirSync(d).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))).find(x => x.tipo === 'animacion'); };
const guion = video => ({ video, nombre: 'prueba-s2', plataforma: 'youtube',
  tramos: [{ desde: 1, hasta: 3, encuadre: 'recorte', x: 0.3, zoom: 1.2, tapar: [[0.1, 0.1, 0.2, 0.1]] }, { desde: 3, hasta: 5, encuadre: 'partido', zona: [0.1, 0.1, 0.5, 0.3], x: 0.7 }, { desde: 5, hasta: 6.5, encuadre: 'zona', zona: [0.2, 0.2, 0.5, 0.5] }, { desde: 6.5, hasta: 7.5, encuadre: 'apilado' }],
  textos: [{ texto: 'PESO INICIAL', desde: 1.2, hasta: 2.8, estilo: 'caja', x: 0.05, y: 0.3, alinear: 'izquierda' }, { texto: 'OTRO', desde: 2, hasta: 3.5, y: 0.35 }],
  subtitulos: [{ desde: 1, hasta: 3, texto: 'Hola a todos, esto es una prueba' }, { desde: 3, hasta: 5, texto: 'segunda frase del short' }],
  subtitulos_estilo: { tamano: 90, resaltado: 'caja' }, publicacion: { titulo: 'Prueba', hashtags: ['shorts'] } });

test('crear_short_proyecto: proxy en app/medios y proyecto con clips, audio vinculado, rótulos y subtítulos', async ({ page }) => {
  test.skip(!ffmpeg(), 'No hay ffmpeg instalado');
  const v264 = hazVideo('h264.mp4', ['libx264']);
  test.skip(!v264, 'ffmpeg sin libx264');
  const c = C();
  const txt = await c.callTool('crear_short_proyecto', { guion: guion(v264) });
  expect(txt).toContain('Proyecto del short creado'); expect(txt).toContain('copiado');
  const ord = escenaDe(), esc = ord.escena;
  expect(ord.nombre).toBe('Short · prueba-s2');
  expect(esc.aspect).toBe('9:16'); expect(esc.media).toHaveLength(1);
  expect(fs.existsSync(path.join(dir, 'app', esc.media[0].file))).toBe(true);
  const tipos = esc.layers.map(l => l.type + ':' + (l.pista || ''));
  // 4 tramos: recorte (V1), partido (V1+V2), zona (V1), apilado (V1+V2) → 6 vídeos y 4 audios; rótulos en V3/V4; subtítulos encima
  expect(tipos.filter(t => t.startsWith('video')).length).toBe(6); expect(tipos.filter(t => t === 'audio:A1').length).toBe(4);
  expect(esc.layers.filter(l => l.type === 'text').map(l => l.pista)).toEqual(['V3', 'V4']); // se solapan: cada uno, en su pista
  expect(esc.layers.filter(l => l.type === 'subtitulos')).toHaveLength(1);
  const sub = esc.layers.find(l => l.type === 'subtitulos'); expect(sub.pista).toBe('V5'); expect(sub.hlStyle).toBe('box'); expect(sub.size).toBe(90);
  const v = esc.layers.filter(l => l.type === 'video');
  expect(v[0]).toMatchObject({ pista: 'V1', start: 0, from: 1, w: 1080, fh: 1920, link: 'tramo1', silent: true }); expect(v[0].tapar).toHaveLength(1);
  expect(v[0].zoom).toBeGreaterThan(1.1);
  expect(v.find(l => l.fondoBorroso)).toMatchObject({ pista: 'V1', start: 4 });
  expect(esc.layers.find(l => l.type === 'audio').vol).toBeGreaterThan(0);

  // la app lo normaliza sin perder nada: pistas, vínculos y subtítulos con tiempo por palabra
  await abrirApp(page, 'motion');
  const r = await page.evaluate(escena => {
    const d = window.__CS.normalizeScene(escena, 'motion'), nom = L => d.tracks.find(t => t.id === L.track).name;
    return { n: d.layers.length, dur: d.dur, aspect: d.aspect, pistas: d.layers.map(l => l.type + ':' + nom(l)), links: d.layers.filter(l => l.link).length, media: d.media.length,
      cues: d.layers.find(l => l.type === 'subtitulos').cues.length, palabras: d.layers.find(l => l.type === 'subtitulos').cues[0].palabras.length };
  }, esc);
  expect(r.n).toBe(esc.layers.length); expect(r.aspect).toBe('9:16'); expect(r.dur).toBeCloseTo(6.5, 1);
  expect(r.links).toBe(10); expect(r.media).toBe(1); expect(r.cues).toBeGreaterThan(2); expect(r.palabras).toBeLessThanOrEqual(4);
  expect(r.pistas.filter(p => p === 'audio:A1')).toHaveLength(4);
  expect(r.pistas.filter(p => p === 'video:V1')).toHaveLength(4);
});

test('crear_short_proyecto: un vídeo que el navegador no abre se recodifica a H.264 (solo el trozo usado) y se reutiliza', async () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg instalado');
  const raro = hazVideo('raro.mp4', ['mpeg4']);
  test.skip(!raro, 'ffmpeg sin mpeg4');
  const c = C(), g = { video: raro, nombre: 'raro', tramos: [{ desde: 3, hasta: 5, encuadre: 'recorte' }], subtitulos: false };
  const txt = await c.callTool('crear_short_proyecto', { guion: g });
  expect(txt).toContain('recodificado'); expect(txt).toMatch(/solo desde el segundo 2/);
  const esc = escenaDe().escena;
  expect(esc.layers.find(l => l.type === 'video').from).toBeCloseTo(1, 1); // 3 − 2 s de margen del proxy
  const txt2 = await c.callTool('crear_short_proyecto', { guion: g });
  expect(txt2).toContain('reutilizado');
  expect(fs.readdirSync(path.join(dir, 'app', 'medios')).filter(f => f.endsWith('.mp4'))).toHaveLength(1);
});

test('encuadre: frameFit coloca la zona visible donde pide el guion', () => {
  const { frameFit } = C();
  // vídeo 1920×1080 en un marco 1080×1920: sin zoom se ve un trozo de 607×1080
  expect(frameFit(1920, 1080, 1080, 1920, 1920 / 1080, 960, 540)).toMatchObject({ zoom: 1, ox: 0 });
  expect(frameFit(1920, 1080, 1080, 1920, 1920 / 1080, 0, 540).ox).toBe(-1);
  expect(frameFit(1920, 1080, 1080, 1920, 1920 / 1080, 1920, 540).ox).toBe(1);
  expect(frameFit(1920, 1080, 1080, 1920, 2 * 1920 / 1080, 960, 540).zoom).toBe(2);
});

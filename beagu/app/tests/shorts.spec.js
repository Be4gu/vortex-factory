// Mejora V.2: shorts con ffmpeg desde el conector (analizar_video, ver_short, montar_short), sin navegador.
// Trabaja con un vídeo de prueba hecho con ffmpeg en una carpeta temporal y deja los shorts en BEAGU_SHORTS_DIR.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-shorts-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir; process.env.BEAGU_SHORTS_DIR = path.join(dir, 'Shorts');
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; delete process.env.BEAGU_SHORTS_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
const ffmpeg = () => { try { return C().findFfmpeg(); } catch (e) { return null; } };

test('subtítulos: las frases se reparten en palabras, pasan por los cortes y salen en grupos de 2–4', () => {
  const c = C();
  const srt = '1\r\n00:00:01,000 --> 00:00:03,000\r\nHola, esto es una prueba\r\n\r\n2\r\n00:00:10,500 --> 00:00:12,500\r\n<i>Segunda frase</i> del vídeo largo\r\n';
  const frases = c.parseSrt(srt);
  expect(frases).toEqual([{ desde: 1, hasta: 3, texto: 'Hola, esto es una prueba' }, { desde: 10.5, hasta: 12.5, texto: 'Segunda frase del vídeo largo' }]);
  // dos tramos: 0–4 s del vídeo y 10–13 s (en el short, de 4 a 7 s)
  const words = c.shortWords(frases, [{ desde: 0, hasta: 4, off: 0, len: 4 }, { desde: 10, hasta: 13, off: 4, len: 3 }]);
  expect(words.map(w => w.w)).toEqual(['Hola,', 'esto', 'es', 'una', 'prueba', 'Segunda', 'frase', 'del', 'vídeo', 'largo']);
  expect(words[0].s).toBeCloseTo(1); expect(words[4].e).toBeCloseTo(3);
  expect(words[5].s).toBeCloseTo(4.5); expect(words[9].e).toBeCloseTo(6.5);
  for (let i = 1; i < words.length; i++) expect(words[i].s).toBeGreaterThanOrEqual(words[i - 1].s);
  // «Hola,» cierra grupo por la coma; ningún grupo pasa de 4 palabras; la frase nueva empieza grupo
  const groups = c.wordGroups(words).map(g => g.map(w => w.w).join(' '));
  expect(groups[0]).toBe('Hola,');
  expect(groups.every(g => g.split(' ').length <= 4)).toBe(true);
  expect(groups.some(g => g.startsWith('Segunda'))).toBe(true);
  // un evento por palabra, con la que suena resaltada en el color del canal
  const ass = c.buildAss(words, { font: 'Anton' });
  expect(ass).toContain('PlayResX: 1080'); expect(ass).toContain('Style: S,Anton,');
  expect(ass.match(/^Dialogue:/gm)).toHaveLength(10);
  expect(ass).toContain('{\\c&H0000D4FF&\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}HOLA{\\c&H00FFFFFF&}');
  expect(ass).toContain('Dialogue: 0,0:00:04.50,');
  // textos rehechos: su propio estilo (rótulo o caja), en su posición y por encima de los subtítulos
  const t = c.buildAss([], { textos: [{ texto: 'PESO\n69,5 KG', s: 1, e: 3, x: 0.03, y: 0.3, size: 86, estilo: 'caja', color: '#E62117', izq: true }] });
  expect(t).toContain('Style: C,Anton,');
  expect(t).toContain('Dialogue: 1,0:00:01.00,0:00:03.00,C,,0,0,0,,{\\an7\\pos(32,576)\\fs86\\c&H00FFFFFF&\\3c&H001721E6&');
  expect(t).toContain('}PESO\\N69,5 KG');
});

test('el guion se comprueba antes de lanzar ffmpeg', async () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg instalado');
  const c = C();
  await expect(c.callTool('montar_short', { guion: { video: path.join(dir, 'no-existe.mp4'), tramos: [] } })).rejects.toThrow('No existe el vídeo');
  const video = path.join(dir, 'final.mp4');
  spawnSync(ffmpeg().ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=4', video]);
  await expect(c.callTool('ver_short', { guion: { video, tramos: [{ desde: 0, hasta: 2, encuadre: 'de lado' }] } })).rejects.toThrow('«encuadre» tiene que ser recorte, partido, apilado, zona, entero');
  await expect(c.callTool('ver_short', { guion: { video, tramos: [{ desde: 0, hasta: 2, encuadre: 'zona', zona: [0.1, 0.1] }] } })).rejects.toThrow('«zona» tiene que ser [x, y, w, h]');
  await expect(c.callTool('ver_short', { guion: { video, tramos: [{ desde: 3, hasta: 2 }] } })).rejects.toThrow('hasta > desde');
});

test('analizar_video, ver_short y montar_short con un vídeo de verdad (ffmpeg)', async () => {
  test.skip(!ffmpeg(), 'No hay ffmpeg instalado');
  test.setTimeout(180000);
  const c = C(), FF = ffmpeg().ffmpeg, video = path.join(dir, 'final.mp4');
  // dos planos distintos de 4 s (con un rótulo en el segundo) y sonido
  const r = spawnSync(FF, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=25:d=4', '-f', 'lavfi', '-i', 'color=c=0x1F7A4D:s=1920x1080:r=25:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=8:r=48000',
    '-filter_complex', '[1:v]drawbox=x=100:y=800:w=900:h=160:color=white:t=fill[b];[0:v][b]concat=n=2:v=1[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);
  expect(r.status).toBe(0);
  fs.writeFileSync(path.join(dir, 'final.srt'), '1\n00:00:00,500 --> 00:00:03,500\nEsto es el primer plano del vídeo\n\n2\n00:00:04,500 --> 00:00:07,500\nY esto es el rótulo del segundo\n');

  const a = await c.callTool('analizar_video', { ruta: video });
  expect(a.content[0].type).toBe('image');
  const info = a.content[1].text;
  expect(info).toContain('1920×1080 · 25 fps'); expect(info).toContain('2 planos'); expect(info).toMatch(/Planos \(segundos del vídeo\): 0,0–4,0 · 4,0–8,0/);
  expect(info).toContain('[4,5–7,5] Y esto es el rótulo del segundo');

  const guion = { video, nombre: 'Prueba de short', tramos: [{ desde: 0.5, hasta: 3.5, encuadre: 'recorte', x: 0.3 }, { desde: 4.5, hasta: 7.5, encuadre: 'zona', zona: [0.04, 0.7, 0.5, 0.2] }],
    publicacion: { titulo: 'Título de prueba', descripcion: 'Una descripción.', hashtags: ['shorts', '#mochila'] } };
  const v = await c.callTool('ver_short', { guion });
  expect(v.content[0].type).toBe('image'); expect(v.content[1].text).toContain('6,0 s en 2 tramos'); expect(v.content[1].text).toMatch(/Subtítulos: \d+ palabras \(de final\.srt\)/);

  // los otros modos y los textos rehechos (que pasan por el corte entre tramos sin partirse)
  const otros = { video, subtitulos: false, tramos: [{ desde: 4.5, hasta: 6, encuadre: 'partido', zona: [0.04, 0.7, 0.5, 0.2], x: 0.7, tapar: [0.04, 0.7, 0.5, 0.2] }, { desde: 6, hasta: 7.5, encuadre: 'apilado' }, { desde: 0.5, hasta: 2, encuadre: 'entero' }],
    textos: [{ texto: 'RÓTULO', desde: 5, hasta: 7, estilo: 'caja' }, { texto: 'FUERA', desde: 3, hasta: 4 }] };
  const o = await c.callTool('ver_short', { guion: otros, tiempos: [0.5, 2, 3.5] });
  expect(o.content[0].type).toBe('image');
  expect(o.content[1].text).toContain('Textos rehechos: 1.');
  expect(o.content[1].text).toContain('textos[1]: no cae dentro de ningún tramo');
  await expect(c.callTool('ver_short', { guion: { video, tramos: [{ desde: 0, hasta: 2, encuadre: 'partido' }] } })).rejects.toThrow('«zona» tiene que ser');

  const m = await c.callTool('montar_short', { guion });
  expect(m.content[0].type).toBe('image');
  const hoy = new Date(), dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`; // el conector usa la fecha local
  const mp4 = path.join(dir, 'Shorts', `${dia}_prueba-de-short.mp4`);
  expect(m.content[1].text).toContain(mp4);
  expect(m.content[1].text).toContain('igualado a −14 LUFS');
  const probe = JSON.parse(spawnSync(c.findFfmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', mp4]).stdout.toString());
  const vs = probe.streams.find(s => s.codec_type === 'video'), as = probe.streams.find(s => s.codec_type === 'audio');
  expect([vs.codec_name, vs.width, vs.height, vs.r_frame_rate]).toEqual(['h264', 1080, 1920, '25/1']);
  expect(as.codec_name).toBe('aac');
  expect(+probe.format.duration).toBeCloseTo(6, 0);
  expect(fs.readFileSync(mp4.replace(/\.mp4$/, '.txt'), 'utf8')).toBe('TÍTULO\nTítulo de prueba\n\nDESCRIPCIÓN\nUna descripción.\n\nHASHTAGS\n#shorts #mochila\n');
  // otro con el mismo nombre no pisa el anterior
  const m2 = await c.callTool('montar_short', { guion: { ...guion, subtitulos: false } });
  expect(m2.content[1].text).toContain('_prueba-de-short_2.mp4'); expect(m2.content[1].text).toContain('Sin subtítulos');
});

// Mejora H.2: de lo que escribe whisper.cpp (-ojf) a palabras con su tiempo y a frases cortas, sin lanzar Whisper.
// El JSON de entrada imita el que escribe whisper-cli: transcription[] con offsets en ms y tokens[] (los trozos de palabra llevan espacio delante).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const W = require('../servidor/whisper.cjs');
const tk = (text, from, to, extra = {}) => ({ text, timestamps: { from: '', to: '' }, offsets: { from, to }, id: 1, p: 0.9, t_dtw: -1, ...extra });
const seg = (from, to, text, tokens) => ({ timestamps: { from: '', to: '' }, offsets: { from, to }, text, tokens });

const JSON_EJEMPLO = { result: { language: 'es' }, transcription: [
  seg(500, 4400, ' Hola a todos, bienvenidos. ¿Qué tal estáis? Hoy toca mochila.', [
    tk('[_BEG_]', 0, 0), tk(' Hola', 500, 900), tk(' a', 900, 1000), tk(' todos', 1000, 1400), tk(',', 1400, 1500), tk(' bien', 1600, 1900), tk('venidos', 1900, 2400), tk('.', 2400, 2500),
    tk(' ¿', 2900, 2900), tk('Qué', 2900, 3100), tk(' tal', 3100, 3300), tk(' est', 3300, 3500), tk('áis', 3500, 3700), tk('?', 3700, 3800),
    tk(' Hoy', 5000, 5300), tk(' toca', 5300, 5700), tk(' moch', 5700, 5900), tk('ila', 5900, 6300), tk('.', 6300, 6350), tk('[_TT_315]', 6300, 6300),
  ]),
  seg(9000, 9500, ' [Música]', [tk(' [', 9000, 9100), tk('Mús', 9100, 9300), tk('ica', 9300, 9400), tk(']', 9400, 9500)]),
  seg(0, 0, '', []), // segmento vacío: se ignora
] };

test('las palabras salen de los trozos de palabra (el espacio delante marca la nueva), con la puntuación pegada y sin marcas internas', () => {
  const s = W.leerSalida(JSON_EJEMPLO);
  const palabras = s.flatMap(x => x.palabras).map(w => w.texto);
  expect(palabras).toEqual(['Hola', 'a', 'todos,', 'bienvenidos.', '¿Qué', 'tal', 'estáis?', 'Hoy', 'toca', 'mochila.', '[Música]']);
  const w = s[0].palabras;
  expect(w[0]).toMatchObject({ desde: 0.5 }); expect(w[3]).toMatchObject({ texto: 'bienvenidos.', desde: 1.6, hasta: 2.5 });
  expect(w[4]).toMatchObject({ texto: '¿Qué', desde: 2.9 }); // el signo de apertura va con su palabra
  expect(s).toHaveLength(2);
});

test('los tiempos son coherentes: el desplazamiento del trozo se suma, no hay saltos atrás y ninguna palabra queda sin duración', () => {
  const raro = { transcription: [seg(1000, 3000, ' uno dos tres', [tk(' uno', 1000, 1000), tk(' dos', 900, 1500), tk(' tres', 1400, 2000)])] };
  const s = W.leerSalida(raro, 10), p = s[0].palabras;
  expect(p.map(x => x.desde)).toEqual([11, 11, 11.4]); // «dos» no empieza antes que «uno»
  for (let i = 0; i < p.length; i++) { expect(p[i].hasta).toBeGreaterThanOrEqual(p[i].desde + 0.02 - 1e-9); if (i) expect(p[i].desde).toBeGreaterThanOrEqual(p[i - 1].desde); }
  expect(s[0].desde).toBe(11);
});

test('con DTW usa el tiempo de alineación de cada palabra (t_dtw, en centésimas)', () => {
  const j = { transcription: [seg(0, 1000, ' hola mundo', [tk(' hola', 0, 400, { t_dtw: 12 }), tk(' mundo', 400, 900, { t_dtw: 55 })])] };
  expect(W.leerSalida(j)[0].palabras.map(w => w.desde)).toEqual([0.12, 0.55]);
});

test('si el JSON no trae tiempos por palabra, se reparten dentro del segmento por el largo de cada palabra', () => {
  const sin = { transcription: [seg(2000, 4000, ' uno tres seis', []), seg(5000, 6000, ' dos tantos', [tk(' dos', 0, 0), tk(' tantos', 0, 0)])] };
  const s = W.leerSalida(sin, 0);
  expect(s[0].palabras.map(w => w.texto)).toEqual(['uno', 'tres', 'seis']);
  expect(s[0].palabras[0].desde).toBe(2); expect(s[0].palabras[2].hasta).toBeCloseTo(4, 1);
  expect(s[0].palabras[1].desde).toBeCloseTo(s[0].palabras[0].hasta, 2);
  expect(s[1].palabras.map(w => w.texto)).toEqual(['dos', 'tantos']); expect(s[1].palabras[0].desde).toBe(5);
});

test('frases cortas: se corta en la puntuación y las pausas, sin pasar de 6 palabras y sin acabar en «de», «la» o «que»', () => {
  const t = (txt, d, h) => ({ texto: txt, desde: d, hasta: h });
  const largo = [t('Hoy', 0, .3), t('vamos', .3, .6), t('a', .6, .7), t('hablar', .7, 1), t('de', 1, 1.1), t('la', 1.1, 1.2), t('preparación', 1.2, 1.8), t('de', 1.8, 1.9), t('la', 1.9, 2), t('montaña', 2, 2.5), t('después', 2.6, 3), t('de', 3, 3.1), t('la', 3.1, 3.2), t('excursión.', 3.2, 3.9)];
  const f = W.frasesCortas(largo, { maxPalabras: 6 });
  expect(f.every(x => x.palabras.length <= 6)).toBe(true);
  expect(f.map(x => x.texto).join(' ')).toBe(largo.map(x => x.texto).join(' ')); // no se pierde ni se repite ninguna palabra
  for (const x of f) expect(/ (de|la|que|el|y|a)$/i.test(x.texto), x.texto).toBe(false); // ninguna acaba en palabra floja
  expect(f[f.length - 1].texto.endsWith('excursión.')).toBe(true);
  // tiempos de la frase = de su primera a su última palabra
  expect(f[0].desde).toBe(0); expect(f[0].hasta).toBe(f[0].palabras[f[0].palabras.length - 1].hasta);
  // una pausa larga corta aunque la frase sea corta; un punto también
  const g = W.frasesCortas([t('Hola', 0, .4), t('a', .4, .5), t('todos', .5, 1), t('bienvenidos.', 3, 3.8), t('Hoy', 4, 4.3), t('toca', 4.3, 4.6), t('pierna', 4.6, 5)]);
  expect(g.map(x => x.texto)).toEqual(['Hola a todos', 'bienvenidos. Hoy toca pierna']);
});

test('una palabra suelta se une a la frase vecina más cercana', () => {
  const t = (txt, d, h) => ({ texto: txt, desde: d, hasta: h });
  const f = W.frasesCortas([t('Vale.', 0, .4), t('Entonces', .6, 1), t('empezamos', 1, 1.5), t('ya.', 1.5, 1.8)]);
  expect(f.map(x => x.texto)).toEqual(['Vale. Entonces empezamos ya.']);
});

test('.srt con el formato de siempre', () => {
  const srt = W.aSrt([{ desde: 1.5, hasta: 3.25, texto: 'Hola' }, { desde: 3661.007, hasta: 3662, texto: 'Adiós' }]);
  expect(srt).toBe('1\n00:00:01,500 --> 00:00:03,250\nHola\n\n2\n01:01:01,007 --> 01:01:02,000\nAdiós\n');
});

test('el estado dice qué falta y no lanza nada; con la tarjeta gráfica que ya falló, usa la CPU', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-wh-'));
  const antes = process.env.BEAGU_WHISPER_DIR; process.env.BEAGU_WHISPER_DIR = dir;
  try {
    expect(W.estado()).toMatchObject({ listo: false }); expect(W.estado().motivo).toContain('modelo');
    fs.writeFileSync(path.join(dir, 'ggml-large-v3.bin'), Buffer.alloc(2e7));
    expect(W.estado().motivo).toContain('whisper.cpp');
    for (const sub of ['cuda', 'cpu']) { fs.mkdirSync(path.join(dir, sub, 'Release'), { recursive: true }); fs.writeFileSync(path.join(dir, sub, 'Release', process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'), ''); }
    expect(W.estado()).toMatchObject({ listo: true, modelo: 'large-v3', gpu: 'cuda', vad: false }); // sin el detector de voz, lo avisa
    fs.writeFileSync(path.join(dir, 'gpu-fallo.json'), JSON.stringify({ modelo: 'ggml-large-v3.bin', motivo: 'no cabe en la memoria de la tarjeta gráfica o no hay CUDA' }));
    expect(W.estado()).toMatchObject({ listo: true, gpu: 'cpu', gpuFallo: expect.stringContaining('memoria') });
  } finally { if (antes === undefined) delete process.env.BEAGU_WHISPER_DIR; else process.env.BEAGU_WHISPER_DIR = antes; fs.rmSync(dir, { recursive: true, force: true }); }
});

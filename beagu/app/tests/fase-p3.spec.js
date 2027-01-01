// Fase P (04/11/2026), tercera tanda: P.8 tomas falsas de un tramo ("tomas":"falsas") y P.11 fotogramas por momento (sacar_fotogramas).
// Lógica pura con transcripciones simuladas.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(path.join(__dirname, '..', 'conector', 'server', 'index.js'));
const olvidarConector = () => { try { delete require.cache[require.resolve(path.join(__dirname, '..', 'conector', 'server', 'index.js'))]; } catch (e) { /* no estaba cargado */ } };
test.beforeAll(olvidarConector); test.afterAll(olvidarConector);
const TR = require('../servidor/transcripciones.cjs');
const TOM = require('../servidor/tomas.cjs');
const BL = require('../servidor/bloopers.cjs');
const PR = require('../servidor/privacidad.cjs');

function hablar(partes, { t0 = 0, dur = .35, pausa = 1 } = {}) {
  const ws = []; let t = t0;
  for (const p of partes) { for (const x of p.split(/\s+/).filter(Boolean)) { ws.push({ texto: x, desde: +t.toFixed(3), hasta: +(t + dur).toFixed(3) }); t += dur; } t += pausa; }
  return ws;
}
const comoTranscripcion = ws => ({ idioma: 'es', duracion: ws.length ? ws[ws.length - 1].hasta + 1 : 1, desde: 0,
  frases: ws.length ? [{ desde: ws[0].desde, hasta: ws[ws.length - 1].hasta, texto: ws.map(w => w.texto).join(' '), palabras: ws }] : [] });
const quitar = (desde, hasta, texto, motivo = 'corrección') => ({ accion: 'quitar', desde, hasta, texto, motivo });

test.describe('P.8 · bloopers: puntuar y elegir', () => {
  test('puntúa tacos, risas, autoinsultos y tropiezos; un «eh» suelto no hace gracia', () => {
    expect(BL.puntuar('joder, eres tonto, no me sale', 3).razones).toEqual(expect.arrayContaining(['taco', 'autoinsulto']));
    expect(BL.puntuar('ja, ja, ja, no puedo más', 3).razones).toContain('risas');
    expect(BL.puntuar('termo, termómetro, tío', 2, 'palabra corregida').razones).toEqual(expect.arrayContaining(['tropiezo', 'exclamación']));
    expect(BL.puntuar('eh', 0.4).puntos).toBeLessThan(0);
    expect(BL.puntuar('joder', 3).puntos).toBeGreaterThan(BL.puntuar('vamos a ver', 3).puntos);
  });
  test('elige los más graciosos con tope de segundos y de trozos, y los ordena por tiempo (o por puntos)', () => {
    const tr = [quitar(5, 8, 'joder, me he liado'), quitar(20, 22, 'ja, ja, ja, qué desastre'), quitar(40, 43, 'vamos a ver'), quitar(60, 64, 'qué tonto, soy tonto')];
    const a = BL.elegirBloopers(tr, { duracion: 100 });
    expect(a.elegidos.map(e => e.desde)).toEqual([4.8, 19.8, 59.8]); expect(a.elegidos.every(e => e.puntos >= 2)).toBe(true);
    expect(BL.elegirBloopers(tr, { orden: 'puntos', duracion: 100 }).elegidos[0].razones).toContain('risas');
    expect(BL.elegirBloopers(tr, { maxTramos: 1, duracion: 100 }).elegidos.length).toBe(1);
    expect(BL.elegirBloopers(tr, { maxSegundos: 5, duracion: 100 }).segundos).toBeLessThanOrEqual(5);
    expect(BL.elegirBloopers([{ accion: 'quedarse', desde: 0, hasta: 9, texto: 'joder joder' }], {}).elegidos).toEqual([]); // solo vale lo que se descarta
  });
  test('los tramos a quitar seguidos son un solo intento y una corrección arrastra lo que la corrige', () => {
    const a = BL.elegirBloopers([quitar(10, 12, 'parte 2 de la excu', 'arranque repetido'), quitar(12.3, 14, 'no, joder', 'corrección')], { duracion: 50 });
    expect(a.candidatos.length).toBe(1); expect(a.candidatos[0]).toMatchObject({ desde: 10, hasta: 14 });
    const ws = hablar(['termo termómetro tío siempre es medirte'], { t0: 10, dur: .4, pausa: 0 });
    const b = BL.elegirBloopers([quitar(10, 10.4, 'termo', 'palabra corregida')], { palabras: ws, duracion: 50 });
    expect(b.candidatos[0].texto).toBe('termo termómetro tío siempre'); expect(b.candidatos[0].hasta).toBeLessThanOrEqual(11.6);
  });
  test('nunca incluye un trozo que toque privacidad (aviso cercano o en su propio texto)', () => {
    const tr = [quitar(5, 8, 'joder, me he liado'), quitar(30, 33, 'joder, me dice tu hermana que mires el whatsapp'), quitar(50, 53, 'joder, soy tonto')];
    const avisos = [{ desde: 52.5, hasta: 56 }], toca = t => PR.avisosPrivacidad([{ desde: 0, hasta: 1, texto: t }]).length > 0;
    const a = BL.elegirBloopers(tr, { avisos, toca, duracion: 100 });
    expect(a.elegidos.map(e => e.texto)).toEqual(['joder, me he liado']); expect(a.excluidos).toBe(2);
  });
});

test.describe('P.8 · conector: "tomas":"falsas"', () => {
  let raiz, carpeta, v1, v2;
  const guardar = (video, partes, opc) => {
    const id = TR.identidad(video), ws = hablar(partes, opc), dir = path.join(raiz, 'app', 'medios', 'transcripciones');
    TR.guardar(dir, id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { ...comoTranscripcion(ws), modelo: 'large-v3' }, { version: 3 });
  };
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp8-')); carpeta = path.join(raiz, 'brutos'); fs.mkdirSync(carpeta);
    fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = raiz;
    v1 = path.join(carpeta, 'a.mp4'); v2 = path.join(carpeta, 'b.mp4'); fs.writeFileSync(v1, 'x'); fs.writeFileSync(v2, 'yy');
    guardar(v1, ['Hoy subimos a la Maliciosa por el camino de siempre.', 'Hace mucho viento arriba pero merece la pena, que digo, joder, soy tonto, que digo.', 'Hace mucho viento arriba y merece la pena de verdad.', 'Seguimos.'], { pausa: 1.5 });
    guardar(v2, ['Bajamos por el otro lado con calma.', 'Vamos a ver la fuente y rellenamos la botella.'], { pausa: 1.5 });
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); });

  test('"tomas":"falsas" deja en el tramo solo los trozos de las tomas falsas', async () => {
    const c = C(), avisos = [], tr = { i: 0, desde: 0, hasta: 40, len: 40, off: 0, sil: null };
    const out = await c.quitarTomas([tr], { file: v1 }, { tomas: 'falsas', tramos: [{}] }, avisos);
    const limpias = await c.quitarTomas([{ ...tr }], { file: v1 }, { tomas: 'limpias', tramos: [{}] }, []);
    const total = a => a.reduce((s, t) => s + t.len, 0);
    expect(out.length).toBeGreaterThanOrEqual(1); expect(total(out)).toBeLessThan(10); expect(total(limpias)).toBeLessThan(40); // los márgenes de uno y otro se pisan un poco
    expect(avisos.join(' ')).toContain('solo las tomas falsas');
    await expect(c.quitarTomas([{ ...tr, desde: 0, hasta: 3, len: 3 }], { file: v2 }, { tomas: 'falsas', tramos: [{}] }, [])).rejects.toThrow(/ha quitado todos/);
  });
});

/* ---------- P.11 · fotogramas por momento ---------- */
const MOM = require('../servidor/momentos.cjs');
const fr = (desde, hasta, texto, extra = {}) => ({ desde, hasta, texto, ...extra });

test.describe('P.11 · momentos de la transcripción', () => {
  const frases = [fr(1, 4, 'Estamos llegando!'), fr(6, 7, 'Por fin!'), fr(50, 52, 'Habemos llegado.'), fr(70, 73, 'Uf, qué cuesta esto.'), fr(80, 81, 'Ascenso total de 360.'), fr(120, 124, 'Y ahí, el pico de la Maliciosa.'), fr(130, 132, 'Mirad qué vistas.'), fr(140, 142, 'Hola.', { dudoso: true })];
  test('llegada, cima y esfuerzo salen de las palabras (sin acentos ni mayúsculas) y ordenados por puntos', () => {
    expect(MOM.buscarMomentos(frases, { momento: 'llegada' }).map(m => m.desde)).toEqual([1, 6, 50]);
    expect(MOM.buscarMomentos(frases, { momento: 'cima' }).map(m => m.desde)).toEqual([130, 120]); // «mirad qué vistas» suma por enseñar a cámara
    expect(MOM.buscarMomentos(frases, { momento: 'esfuerzo' }).map(m => m.desde).sort((a, b) => a - b)).toEqual([70, 80]);
    expect(() => MOM.buscarMomentos(frases, { momento: 'playa' })).toThrow(/tiene que ser/);
  });
  test('cue: todas sus palabras en la frase; una lista vale como «o»; el rango y la separación se respetan; lo dudoso no cuenta', () => {
    expect(MOM.buscarMomentos(frases, { cue: 'estamos llegando' }).map(m => m.desde)).toEqual([1]);
    expect(MOM.buscarMomentos(frases, { cue: ['pico', 'ascenso'] }).map(m => m.desde).sort((a, b) => a - b)).toEqual([80, 120]);
    expect(MOM.buscarMomentos(frases, { momento: 'llegada', desde: 40 }).map(m => m.desde)).toEqual([50]);
    expect(MOM.buscarMomentos(frases, { momento: 'llegada', sep: 10 }).length).toBe(2); // 1 y 6 están a menos de 10 s
    expect(MOM.buscarMomentos(frases, { cue: 'hola' })).toEqual([]); expect(MOM.buscarMomentos(frases, {})).toEqual([]);
  });
  test('tiemposDe: desde el comienzo de la frase, cada 0,8 s, sin pasarse del vídeo', () => {
    const t = MOM.tiemposDe({ desde: 10, hasta: 12 }, {}); expect(t[0]).toBeCloseTo(10.1, 1); expect(t.length).toBeGreaterThanOrEqual(3); expect(t.every((x, i) => i === 0 || Math.abs(x - t[i - 1] - 0.8) < 1e-6)).toBe(true);
    expect(MOM.tiemposDe({ desde: 99, hasta: 105 }, { dur: 100 }).every(x => x < 100)).toBe(true); expect(MOM.tiemposDe({ desde: 10, hasta: 40 }, {}).length).toBeLessThanOrEqual(7);
  });
  test('bonusCara: una cara grande y entera puntúa más que sin cara o con la cara cortada', () => {
    const grande = MOM.bonusCara([{ k: 'cara', x: .4, y: .2, w: .25, h: .35, p: .9 }]), pequena = MOM.bonusCara([{ k: 'cara', x: .4, y: .2, w: .05, h: .08, p: .9 }]);
    const cortada = MOM.bonusCara([{ k: 'cara', x: -.1, y: .2, w: .25, h: .35, p: .9 }]), sin = MOM.bonusCara([]), persona = MOM.bonusCara([{ k: 'persona', x: .1, y: .1, w: .3, h: .8, p: .7 }]);
    expect(grande.bonus).toBeGreaterThan(pequena.bonus); expect(pequena.bonus).toBeGreaterThan(cortada.bonus); expect(cortada.bonus).toBeGreaterThan(sin.bonus); expect(persona.bonus).toBeGreaterThan(sin.bonus);
    expect(grande.texto).toMatch(/^cara 8,8 % del plano$|^cara 8.8 % del plano$/); expect(cortada.texto).toContain('cortada');
  });
  test('elegirFotogramas: el bonus de cara desempata a favor del fotograma con cara dentro del mismo momento', () => {
    const c = C(), cands = [{ t: 1, grupo: 0, varianza: 1000, expo: .9, bonus: .3 }, { t: 2, grupo: 0, varianza: 900, expo: .9, bonus: 1.4 }, { t: 3, grupo: 0, varianza: 1000, expo: .9 }];
    expect(c.elegirFotogramas(cands, 1).elegidos[0].t).toBe(2); expect(c.elegirFotogramas(cands.map(({ bonus, ...x }) => x), 1).elegidos[0].t).toBe(1); // sin bonus, como siempre
  });

  let raiz;
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp11-')); fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = raiz;
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); });
  test('candidatosPorMomento: un grupo por momento con sus instantes; sin coincidencias, un error que dice qué probar; el esquema trae momento y cue', () => {
    const video = path.join(raiz, 'bruto.mp4'); fs.writeFileSync(video, 'x');
    const id = TR.identidad(video), ws = hablar(['Estamos llegando por fin', 'Hace mucho viento.', 'Mirad qué vistas desde la cima.'], { pausa: 4 });
    TR.guardar(path.join(raiz, 'app', 'medios', 'transcripciones'), id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { ...comoTranscripcion(ws), modelo: 'large-v3' }, { version: 3 });
    const c = C(), r = c.candidatosPorMomento(video, { momento: 'llegada' }, 60, 3);
    expect(r.momentos.length).toBe(1); expect(r.cands.every(x => x.grupo === 0) && r.cands.length >= 3).toBe(true);
    expect(c.candidatosPorMomento(video, { cue: 'vistas' }, 60, 3).momentos[0].texto).toContain('Mirad qué vistas');
    expect(() => c.candidatosPorMomento(video, { momento: 'esfuerzo' }, 60, 3)).toThrow(/No encuentro ningún momento/);
    const sch = c.TOOLS.find(t => t.name === 'sacar_fotogramas').inputSchema; expect(Object.keys(sch.properties)).toEqual(expect.arrayContaining(['momento', 'cue', 'caras'])); expect(sch.required).toEqual(['ruta']);
    const otro = path.join(raiz, 'otro.mp4'); fs.writeFileSync(otro, 'yy'); expect(() => c.candidatosPorMomento(otro, { momento: 'cima' }, 60, 3)).toThrow(/No hay transcripción guardada/);
  });
});

test.describe('conector 3.18.1', () => {
  test('versión, las mismas herramientas en TOOLS y manifest, y la guía cuenta los fotogramas por momento', () => {
    const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(path.join(__dirname, '..', 'conector', 'server', 'index.js'), 'utf8')).toContain("const VERSION = '3.25.0'");
    expect(c.TOOLS.length).toBe(manifest.tools.length);
    expect(c.callTool('guia_beagu_studio')).not.toContain('tomas_falsas');
    expect(c.callTool('guia_beagu_studio', { seccion: 'miniaturas' })).toContain('"momento":"llegada"');
  });
});

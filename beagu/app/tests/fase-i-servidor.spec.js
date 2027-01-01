// Fase I (servidor): la transcripción como recurso guardado (caché por archivo exacto y tramo) y los subtítulos de una pista que siguen el montaje.
// Sin Whisper ni ffmpeg: transcripciones simuladas (palabras con su segundo) y el motor de mentira de tests/fixtures/motor-falso.cjs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');

const APP = path.join(__dirname, '..');
const TR = require('../servidor/transcripciones.cjs');
const SUB = require('../servidor/subtitular.cjs');
const { aSrt } = require('../servidor/whisper.cjs');

const P = (texto, desde, hasta) => ({ texto, desde, hasta });
/* una transcripción simulada: palabras de 0,4 s seguidas cada 0,5 s desde `desde`, con su texto */
function habla(textos, desde = 0, paso = .5) { return textos.map((t, i) => P(t, desde + i * paso, desde + i * paso + .4)); }

test.describe('remapeo de palabras al montaje (servidor/subtitular.cjs)', () => {
  const cuesDe = (clips, ws, opts) => SUB.subtitular(clips, () => ws, opts).cues;
  const flat = cues => cues.flatMap(c => c.palabras.map(w => [w.texto, w.desde, w.hasta]));

  test('un clip con from≠0 pasa cada palabra a start + (t_medio − from) y descarta las de fuera', () => {
    const ws = habla(['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis'], 0); // uno 0–.4, dos .5–.9 … seis 2.5–2.9
    const cues = cuesDe([{ src: 'm', from: 1, start: 10, end: 12 }], ws);
    // se ve el segundo 1–3 del medio: tres (1.0), cuatro (1.5), cinco (2.0), seis (2.5)
    expect(flat(cues)).toEqual([['tres', 10, 10.4], ['cuatro', 10.5, 10.9], ['cinco', 11, 11.4], ['seis', 11.5, 11.9]]);
    expect(cues.map(c => c.texto).join(' ')).toBe('tres cuatro cinco seis');
  });

  test('las palabras que cortan un borde se recortan; la que apenas asoma se descarta', () => {
    const ws = [P('antes', 0.2, 0.9), P('borde', 0.9, 1.4), P('dentro', 1.5, 1.9), P('final', 2.7, 3.3), P('fuera', 2.97, 3.4)];
    const cues = cuesDe([{ src: 'm', from: 1, start: 0, end: 2 }], ws); // se ve 1–3
    const w = flat(cues);
    expect(w[0]).toEqual(['borde', 0, 0.4]); // empezaba en 0.9: se recorta a 1.0 (t_linea 0)
    expect(w.map(x => x[0])).toEqual(['borde', 'dentro', 'final']); // «antes» no llega al clip; «fuera» asoma 0,03 s: no cuenta
    expect(w[2]).toEqual(['final', 1.7, 2]); // acababa en 3.3: se recorta al final del clip (2)
  });

  test('dos clips cortados con C (pegados en la línea de tiempo y en el medio) son uno: la palabra del corte sale entera y una sola vez', () => {
    const ws = [P('hola', 0, .4), P('amigos', 1.8, 2.4), P('de', 2.5, 2.7), P('la', 2.8, 2.9), P('montaña', 3, 3.6)];
    const cues = cuesDe([{ src: 'm', from: 0, start: 0, end: 2 }, { src: 'm', from: 2, start: 2, end: 4 }], ws);
    expect(flat(cues).map(x => x[0])).toEqual(['hola', 'amigos', 'de', 'la', 'montaña']);
    expect(flat(cues)[1]).toEqual(['amigos', 1.8, 2.4]); // cruza el corte y no se parte
    expect(SUB.tramosDeClips([{ src: 'm', from: 0, start: 0, end: 2 }, { src: 'm', from: 2, start: 2, end: 4 }])).toHaveLength(1);
  });

  test('un clip movido: los tiempos siguen al clip, no al medio; y el orden es el de la línea de tiempo', () => {
    const ws = habla(['a1', 'a2', 'a3', 'a4'], 0); // 0, .5, 1, 1.5
    // el segundo trozo del medio (from 1) va ANTES en el montaje
    const cues = cuesDe([{ src: 'm', from: 0, start: 20, end: 21 }, { src: 'm', from: 1, start: 5, end: 6 }], ws);
    expect(flat(cues)).toEqual([['a3', 5, 5.4], ['a4', 5.5, 5.9], ['a1', 20, 20.4], ['a2', 20.5, 20.9]]);
  });

  test('una frase nunca cruza un corte entre clips que no son contiguos en el medio, aunque no haya hueco en la línea de tiempo', () => {
    const ws = habla(['esto', 'es', 'una', 'frase', 'larga', 'sin', 'pausas', 'de', 'verdad'], 0, .3);
    // el medio de 0 a 1 y luego salta al 1.5: pegados en la línea de tiempo (1 y 1), no en el medio
    const cues = cuesDe([{ src: 'm', from: 0, start: 0, end: 1 }, { src: 'm', from: 1.5, start: 1, end: 2 }], ws);
    for (const c of cues) { const dentroA = c.palabras.every(w => w.hasta <= 1 + 1e-6), dentroB = c.palabras.every(w => w.desde >= 1 - 1e-6); expect(dentroA || dentroB, c.texto).toBe(true); }
    expect(cues.length).toBeGreaterThanOrEqual(2);
    // y ninguna frase se prolonga más allá del corte
    expect(Math.max(...cues.filter(c => c.palabras.every(w => w.hasta <= 1 + 1e-6)).map(c => c.hasta))).toBeLessThanOrEqual(1);
  });

  test('la velocidad del clip comprime el tiempo: t_linea = start + (t_medio − from) / velocidad', () => {
    const ws = habla(['x', 'y', 'z'], 0, 1); // 0–.4, 1–1.4, 2–2.4
    const cues = cuesDe([{ src: 'm', from: 0, start: 4, end: 5, speed: 2 }], ws); // se ve 0–2 del medio en 1 s
    expect(flat(cues).map(([t, d]) => [t, d])).toEqual([['x', 4], ['y', 4.5]]);
  });

  test('cada frase lleva de qué palabra del medio sale (ref) y su texto automático (auto)', () => {
    const cues = cuesDe([{ src: 'medios/a.mp4', from: 0, start: 3, end: 6 }], habla(['hola', 'que', 'tal'], 0));
    expect(cues[0].ref).toBe('medios/a.mp4:0'); expect(cues[0].auto).toBe(cues[0].texto);
  });
});

test.describe('caché de transcripciones (servidor/transcripciones.cjs)', () => {
  let dir, dirT;
  test.beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fi-')); dirT = TR.dirDe(dir); });
  test.afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const medio = (n, txt = 'x') => { const f = path.join(dir, n); fs.writeFileSync(f, txt); return f; };
  /* Whisper de mentira: cada llamada apunta el tramo pedido y devuelve palabras a lo largo de él */
  function whisper(llamadas) {
    return {
      VERSION: 3, estado: () => ({ listo: true, modelo: 'large-v3' }),
      async transcribir(archivo, { desde = 0, hasta = 0 }) {
        llamadas.push([desde, hasta]);
        const ws = []; for (let t = desde; t + .4 <= hasta; t += .5) ws.push(P('p' + Math.round(t * 10), t, t + .4));
        const fr = [{ desde, hasta, texto: ws.map(w => w.texto).join(' '), palabras: ws }];
        return { idioma: 'es', modelo: 'large-v3', dispositivo: 'CPU', segundosDeProceso: 1, duracion: hasta - desde, desde, segmentos: fr, frases: fr };
      },
    };
  }

  test('lo ya transcrito se reutiliza y solo se transcribe lo que falta (con medio segundo de margen)', async () => {
    const f = medio('final.mp4'), id = TR.identidad(f), llamadas = [], w = whisper(llamadas);
    let a = await TR.asegurar({ dir: dirT, id, intervalos: [[10, 20]], dur: 100, whisper: w, aSrt });
    expect(llamadas).toEqual([[9.5, 20.5]]); expect(a.nuevas).toHaveLength(1);
    // pedir lo mismo, o algo dentro: nada nuevo
    llamadas.length = 0;
    a = await TR.asegurar({ dir: dirT, id, intervalos: [[12, 18]], dur: 100, whisper: w, aSrt });
    expect(llamadas).toEqual([]); expect(a.nuevas).toEqual([]); expect(a.entradas).toHaveLength(1);
    // pedir un tramo que se solapa: solo lo que falta
    a = await TR.asegurar({ dir: dirT, id, intervalos: [[15, 30]], dur: 100, whisper: w, aSrt });
    expect(llamadas).toEqual([[20, 30.5]]); expect(a.entradas).toHaveLength(2);
    // cada palabra, una sola vez aunque las transcripciones se pisen
    const pal = TR.palabrasDe(a.entradas), textos = pal.map(p => p.texto);
    expect(new Set(textos).size).toBe(textos.length);
    // y los archivos quedan guardados: .json (con la identidad del archivo en la cabecera) y .srt
    const nombres = fs.readdirSync(dirT).sort();
    expect(nombres.filter(n => n.endsWith('.json'))).toHaveLength(2); expect(nombres.filter(n => n.endsWith('.srt'))).toHaveLength(2);
    expect(nombres[0]).toMatch(/^final-[0-9a-f]{10}\./);
    const cab = TR.cabecera(path.join(dirT, nombres.find(n => n.endsWith('.json'))));
    expect(cab).toMatchObject({ archivo: f, tam: 1, version: 3, idioma: 'es', modelo: 'large-v3' });
  });

  test('si el archivo cambia (tamaño o fecha) la transcripción guardada ya no vale', async () => {
    const f = medio('final.mp4'), llamadas = [], w = whisper(llamadas);
    await TR.asegurar({ dir: dirT, id: TR.identidad(f), intervalos: [[0, 10]], dur: 60, whisper: w });
    expect(TR.listar(dirT, TR.identidad(f))).toHaveLength(1);
    fs.writeFileSync(f, 'xx'); // otro tamaño
    expect(TR.listar(dirT, TR.identidad(f))).toHaveLength(0);
    llamadas.length = 0;
    await TR.asegurar({ dir: dirT, id: TR.identidad(f), intervalos: [[0, 10]], dur: 60, whisper: w });
    expect(llamadas).toHaveLength(1); // hay que volver a transcribir
    // misma ruta y tamaño pero otra fecha
    const t = new Date(Date.now() + 5000); fs.utimesSync(f, t, t);
    expect(TR.listar(dirT, TR.identidad(f))).toHaveLength(0);
    // la clave cambia con el archivo, el tramo, el idioma y la versión
    const id = TR.identidad(f), k = o => TR.clave(id, { desde: 0, hasta: 10, idioma: 'es', modelo: 'm', version: 3, ...o });
    expect(new Set([k({}), k({ desde: 1 }), k({ hasta: 11 }), k({ idioma: 'en' }), k({ version: 4 }), k({ modelo: 'n' })]).size).toBe(6);
    expect(k({})).toBe(k({}));
  });

  test('una transcripción de otro archivo con el mismo nombre no se confunde', async () => {
    const a = medio('final.mp4', 'a'), llamadas = [], w = whisper(llamadas);
    await TR.asegurar({ dir: dirT, id: TR.identidad(a), intervalos: [[0, 10]], dur: 60, whisper: w });
    fs.mkdirSync(path.join(dir, 'otra')); const b = path.join(dir, 'otra', 'final.mp4'); fs.writeFileSync(b, 'a'); // mismo nombre y tamaño, otra carpeta
    expect(TR.listar(dirT, TR.identidad(b))).toHaveLength(0);
  });

  test('huecos: ignora lo que no cabe una palabra y une tramos pedidos que se tocan', () => {
    expect(TR.huecos([[0, 10]], [[2, 4], [6, 20]])).toEqual([[0, 2], [4, 6]]);
    expect(TR.huecos([[0, 10]], [[0, 9.9]])).toEqual([]);
    expect(TR.huecos([[0, 5], [5, 10]], [])).toEqual([[0, 10]]);
  });
});

/* ---------- el servidor de verdad, con el motor de mentira ---------- */
const PORT = 47661;
test.describe('servidor.mjs: /api/transcribir guarda y reutiliza; /api/subtitular monta los subtítulos de una pista', () => {
  test.describe.configure({ mode: 'serial' });
  let dir, proc, salida = '';
  const raiz = () => path.join(dir, 'app');
  function pedir(ruta, { method = 'GET', body = null } = {}) {
    return new Promise((resolve, reject) => {
      const rq = http.request({ host: '127.0.0.1', port: PORT, path: ruta, method, headers: { Host: `localhost:${PORT}`, Origin: `http://localhost:${PORT}`, 'Content-Type': 'application/json' } }, res => {
        const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
      });
      rq.on('error', reject); if (body) rq.write(typeof body === 'string' ? body : JSON.stringify(body)); rq.end();
    });
  }
  const post = (ruta, body) => pedir(ruta, { method: 'POST', body });
  async function trabajo(res) {
    expect(res.status).toBe(202); const id = JSON.parse(res.body).trabajo; let t;
    for (let i = 0; i < 200; i++) { t = JSON.parse((await pedir('/api/trabajos/' + id)).body); if (t.estado !== 'en curso') break; await new Promise(r => setTimeout(r, 40)); }
    return t;
  }
  test.beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fi-srv-'));
    for (const d of ['dist', 'inbox', 'biblioteca', 'medios']) fs.mkdirSync(path.join(raiz(), d), { recursive: true });
    fs.writeFileSync(path.join(raiz(), 'dist', 'index.html'), 'HOLA'); fs.writeFileSync(path.join(raiz(), 'medios', 'toma.mp4'), 'VIDEO UNO'); fs.writeFileSync(path.join(raiz(), 'medios', 'otra.mp4'), 'VIDEO DOS');
    proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: raiz(), BEAGU_PUERTO: String(PORT), BEAGU_SIN_NAVEGADOR: '1', BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, windowsHide: true });
    proc.stdout.on('data', d => { salida += d; }); proc.stderr.on('data', d => { salida += d; });
    for (let i = 0; i < 100; i++) { try { if ((await pedir('/api/estado')).status === 200) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('El servidor no arranca:\n' + salida);
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } fs.rmSync(dir, { recursive: true, force: true }); });

  test('transcribir guarda la transcripción en medios/transcripciones/ y la segunda vez la reutiliza; «forzar» la rehace', async () => {
    const a = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 0, hasta: 5 }));
    expect(a.estado).toBe('listo'); expect(a.resultado.cache).toBe(false);
    const rec = a.resultado.recurso; expect(rec).toMatchObject({ archivo: expect.stringMatching(/^medios\/transcripciones\/toma-[0-9a-f]{10}\.json$/), desde: 0, dur: 5, palabras: 7, frases: 2 });
    expect(fs.existsSync(path.join(raiz(), rec.archivo))).toBe(true); expect(fs.existsSync(path.join(raiz(), rec.archivo.replace(/\.json$/, '.srt')))).toBe(true);
    // la app la lee como cualquier archivo de medios/
    const j = JSON.parse((await pedir('/' + rec.archivo)).body); expect(j.frases).toHaveLength(2); expect(j.clave).toBe(rec.clave);
    // segunda vez: reutiliza (sin pasar por Whisper: ni cola ni progreso)
    const b = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 0, hasta: 5 }));
    expect(b.estado).toBe('listo'); expect(b.resultado.cache).toBe(true); expect(b.resultado.recurso.clave).toBe(rec.clave);
    // un tramo contenido en el guardado también lo reutiliza
    const c = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 1, hasta: 4 }));
    expect(c.resultado.cache).toBe(true); expect(c.resultado.recurso.clave).toBe(rec.clave);
    // otro tramo que no está cubierto: transcribe
    const d = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 4, hasta: 9 }));
    expect(d.resultado.cache).toBe(false); expect(d.resultado.recurso.clave).not.toBe(rec.clave);
    // volver a transcribir
    const e = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 0, hasta: 5, forzar: true }));
    expect(e.resultado.cache).toBe(false); expect(e.resultado.recurso.clave).toBe(rec.clave);
    // si el archivo cambia, no se reutiliza
    fs.writeFileSync(path.join(raiz(), 'medios', 'toma.mp4'), 'VIDEO UNO CAMBIADO');
    const f = await trabajo(await post('/api/transcribir', { archivo: 'medios/toma.mp4', desde: 0, hasta: 5 }));
    expect(f.resultado.cache).toBe(false); expect(f.resultado.recurso.clave).not.toBe(rec.clave);
  });

  test('quitar una transcripción borra su .json y su .srt (y solo ese)', async () => {
    const a = await trabajo(await post('/api/transcribir', { archivo: 'medios/otra.mp4', desde: 0, hasta: 5 }));
    const k = a.resultado.recurso.clave, carpeta = path.join(raiz(), 'medios', 'transcripciones');
    const antes = fs.readdirSync(carpeta).length;
    expect(JSON.parse((await post('/api/transcripciones/borrar', { clave: k })).body).borrados).toBe(2);
    expect(fs.readdirSync(carpeta).length).toBe(antes - 2); expect(fs.readdirSync(carpeta).some(n => n.includes(k))).toBe(false);
    expect(JSON.parse((await post('/api/transcripciones/borrar', { clave: '../../x' })).body).borrados).toBe(0); // clave no válida
  });

  test('subtitular: monta los subtítulos del montaje desde las transcripciones guardadas y transcribe solo lo que falta', async () => {
    // el medio, cortado en dos y reordenado: el trozo 2.5–5 del medio va primero, luego el 0–2.5
    const clips = [{ archivo: 'medios/otra.mp4', from: 2.5, start: 0, end: 2.5 }, { archivo: 'medios/otra.mp4', from: 0, start: 2.5, end: 5 }];
    const a = await trabajo(await post('/api/subtitular', { clips }));
    expect(a.estado).toBe('listo');
    const r = a.resultado;
    expect(r.nuevas).toHaveLength(1); expect(r.recursos).toHaveLength(1); expect(r.recursos[0]).toMatchObject({ medio: 'medios/otra.mp4', nueva: true });
    // el motor de mentira dice «Hola a todos, bienvenidos.» (0,5–2,5) y «Hoy toca pierna» (3–4,4): del segundo 2.5 en adelante solo la segunda frase, y va ANTES
    const textos = r.cues.map(c => c.texto);
    expect(textos).toEqual(['Hoy toca pierna', 'Hola a todos, bienvenidos.']); // la segunda frase del medio va primero
    expect(r.cues[0].desde).toBeCloseTo(0.5, 2); // «Hoy» sonaba en 3.0: 3.0 − 2.5 = 0.5
    expect(r.cues[0].palabras.map(w => w.texto)).toEqual(['Hoy', 'toca', 'pierna']);
    expect(r.cues.some(c => c.texto.startsWith('Hola'))).toBe(true); expect(r.cues.find(c => c.texto.startsWith('Hola')).desde).toBeCloseTo(3.0, 2); // 0.5 + 2.5
    // segunda vez: nada que transcribir
    const b = await trabajo(await post('/api/subtitular', { clips }));
    expect(b.resultado.nuevas).toEqual([]); expect(b.resultado.cues).toEqual(r.cues);
  });

  test('subtitular: errores claros (sin clips, archivo que no está en medios/)', async () => {
    expect((await post('/api/subtitular', { clips: [] })).status).toBe(400);
    expect((await post('/api/subtitular', { clips: [{ archivo: '../secreto.mp4', from: 0, start: 0, end: 3 }] })).status).toBe(404);
    expect((await post('/api/subtitular', { clips: [{ archivo: 'medios/no-esta.mp4', from: 0, start: 0, end: 3 }] })).status).toBe(404);
  });
});

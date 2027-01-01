import { test, expect } from '@playwright/test';
import { dondeBeagu } from '../servidor/beagu.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cabe, enProyecto, reparte, sigue, trozosDe } from '../servidor/pelicula.mjs';
import { piezaDe, piezasEn, pinta, enCapas } from '../servidor/rotulos.mjs';
import { ajusta, buscaRuta, cifrasDe, encadena, mapaDe, paisDe, puntoDe, rutaGrabada, sinRespaldo } from '../servidor/ruta.mjs';
import { cancionDe, curva, diMusica, enTrozos, hablando, mide, musicaEn, nivelEn, usosDe } from '../servidor/musica.mjs';
import { MONTAR, diTodo, montarCon } from '../servidor/montaje.mjs';

const hayFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0, REAL = dondeBeagu(), hayReal = fs.existsSync(path.join(REAL, 'src', 'model', 'marca-piezas.js'));
const trozo = (dur, mas) => ({ clip: 'a', de: 0, dur, encima: [], efecto: null, ...mas }), aparte = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-rot-'));

test('cada rótulo usa su pieza de la marca, y no se pisa con el siguiente', () => {
  expect(piezaDe({ rotulo: 'Mirador', clase: 'lugar', detalle: 'Guadarrama' }, 'km 4,7 · 1.751 m')).toMatchObject({ tipo: 'lugar', campos: { nombre: 'Mirador', debajo: 'km 4,7 · 1.751 m · Guadarrama' } }); expect(piezaDe({ rotulo: 'Mirador', clase: 'lugar' }).tipo).toBe('tituloArriba'); // sin nada que poner debajo, un título
  expect(piezaDe({ rotulo: 'Frío y con viento', resalta: 'viento' }).campos.titulo).toBe('Frío y con *viento*'); expect(piezaDe({ rotulo: '8,5 km', clase: 'datos', detalle: 'La ruta', lista: ['Uno', 'Dos'] })).toMatchObject({ tipo: 'datos', campos: { etiqueta: 'La ruta', dato: '8,5 km', lista: 'Uno\nDos' } }); expect(piezaDe({ rotulo: ' ' })).toBe(null);
  const T = [trozo(2, { pieza: { tipo: 'portada', dur: 5 } }), trozo(4), trozo(1, { pieza: { tipo: 'lugar', dur: 4 }, mapa: { tipo: 'mapa', dur: 4.4 } }), trozo(9, { senal: [{ tipo: 'senal', en: 1, dur: 2 }] })], P = piezasEn(T); // sigue por encima de los cortes
  expect(P.map(p => [p.pieza.tipo, +p.t.toFixed(2), +p.dur.toFixed(2), p.i])).toEqual([['senal', 8, 2, 3], ['portada', .1, 5, 0], ['mapa', 6.1, 4.35, 2], ['lugar', 10.5, 4, 2]]); expect(piezasEn([trozo(1, { pieza: { tipo: 'lugar', dur: 4 } })])).toEqual([]); // sin tiempo para leerlo, no sale
});

test('ningún rótulo lleva una cifra que no salga de la ruta o de lo que se dice', () => {
  expect(cifrasDe('mil setecientos cincuenta y uno, 1.751 m, 8,5 km y tres meses')).toEqual([1751, 8.5, 1751, 3]); const vale = [9.7, 378, 1755.6, 3, 43];
  expect(sinRespaldo('Unos 10 km · 378 m', vale)).toEqual([]); expect(sinRespaldo('3 h 43 min', vale)).toEqual([]); expect(sinRespaldo('La cumbre, 2.227 m', vale)).toEqual([2227]); expect(sinRespaldo('Tres amigos', [])).toEqual([]); expect(sinRespaldo('7 meses', cifrasDe('hace tres meses'))).toEqual([7]);
});

test('la hora de la ruta se ajusta con los vídeos, y si no está claro no se da el kilómetro', () => {
  const h = 36e5, base = Date.UTC(2026, 10, 3, 10), S = { t: Array.from({ length: 61 }, (_, i) => base + i * 4 * 6e4), km: Array.from({ length: 61 }, (_, i) => i * .16), alt: Array(61).fill(1500), conAltitud: true }; // cuatro horas, 9,6 km
  const G = { horaDeNombre: (n, z) => Number(n) - z * h, posicionEn: (s, t) => ({ km: Math.max(0, Math.min(9.6, (t - base) / 4 / h * 9.6)), alt: 1500, fuera: 0 }) }, v = (min, texto) => ({ nombre: String(base + 2 * h + min * 6e4), frases: texto ? [{ de: 0, texto }] : [] });
  expect(ajusta(G, S, [v(1), v(120), v(239)], 1)).toBe(2); expect(ajusta(G, S, [v(100), v(140)], 1)).toBe(null); expect(ajusta(G, S, [v(100, 'pues ya llevamos cuatro kilómetros'), v(140)], 1)).toBe(2); expect(ajusta(G, S, [], 1)).toBe(null);
});

test('el GPX se busca en la carpeta del vídeo, y el mapa sabe en qué país cae', () => {
  const d = aparte(); fs.mkdirSync(path.join(d, '01 Brutos', 'Reloj'), { recursive: true }); expect(buscaRuta(d)).toBe(null); fs.writeFileSync(path.join(d, '01 Brutos', 'Reloj', 'b.tcx'), ''); fs.writeFileSync(path.join(d, '01 Brutos', 'Reloj', 'c.gpx'), ''); expect(buscaRuta(d)).toMatch(/c\.gpx$/); fs.rmSync(d, { recursive: true });
  expect(paisDe([-4, 40.75])).toMatchObject({ hora: 'Europe/Madrid' }); expect(paisDe([-7.6, 40.3])).toMatchObject({ hora: 'Europe/Lisbon' }); expect(paisDe([25.6, 45.6])).toMatchObject({ hora: 'Europe/Bucharest' }); expect(paisDe([-40, 30])).toBe(null); const m = mapaDe([-4, 40.75]); expect(m.paises.filter(p => p.aqui)).toHaveLength(1); expect(m.ciudades.map(c => c[0])).toContain('Segovia'); expect(m.paises.find(p => p.aqui).cita).toContain('IGN'); expect(m.paises.find(p => p.aqui).anillos.length).toBeGreaterThan(15); expect(mapaDe([25.6, 45.6]).paises.find(p => p.aqui).cita).toBe(undefined); expect(paisDe([-16.6, 28.3])).toMatchObject({ hora: 'Europe/Madrid' });
});

test('cada mapa sale del sitio anterior, y un punto que no cuadra no se pinta', () => {
  expect(puntoDe({ lat: 43.421, lon: -4.755 })).toEqual([-4.755, 43.421]); for (const mal of [{ lat: -4.755, lon: 43.421 }, { lat: 45, lon: -5 }, { lat: 43 }, {}, undefined]) expect(puntoDe(mal)).toBe(null); // al revés, en el mar o a medias
  const l = encadena([['Cangas', -5.129, 43.351], ['Covadonga', -5.055, 43.309], ['Llanes', -4.755, 43.421], ['Cangas', -5.129, 43.351], ['Sevilla', -5.99, 37.39]].map(([lugar, ...punto]) => ({ lugar, punto })));
  expect(l.map(m => m.ancho)).toEqual([450, 90, 90, 100, 450]); expect(l[0].desde).toBe(undefined); expect(l[2].desde).toEqual({ punto: [-5.055, 43.309], ancho: 90 }); expect(l.map(m => m.vistos?.map(x => x[0]))).toEqual([undefined, ['Cangas'], ['Cangas', 'Covadonga'], ['Covadonga', 'Llanes'], ['Covadonga', 'Llanes', 'Cangas']]);
});

test('la música suena desde donde se pide, baja al hablar y sube cuando no', () => {
  const C = [{ nombre: 'A', archivo: 'a.mp3', dur: 20 }, { nombre: 'B', archivo: 'b.mp3', dur: 200, iguala: 2 }], T = [trozo(30, { musica: 'A', voz: [[0, 10], [11, 14]] }), trozo(10, { musica: 'ninguna', voz: [] }), trozo(40, { musica: 'B', voz: [[20, 38]] })], N = { bajo: -21, alto: -7 };
  const M = musicaEn(T, C); expect(M.map(m => [m.cancion.nombre, +m.t.toFixed(1)])).toEqual([['A', 0], ['A', expect.any(Number)], ['B', 40]]); expect(M[1].t + M[1].dur).toBeCloseTo(30); expect(musicaEn([trozo(9, { musica: 'No la tiene' })], C)).toEqual([]);
  const voz = hablando(T); expect(voz).toEqual([[0, 14], [60, 78]]); expect(nivelEn(5, voz, N)).toBe(-21); expect(nivelEn(30, voz, N)).toBe(-7); expect(nivelEn(59.75, voz, N)).toBeCloseTo(-14); const c = curva(80, voz, N); expect(c).toHaveLength(80000); expect(20 * Math.log10(c[5000])).toBeCloseTo(-21, 1); expect(20 * Math.log10(c[30000])).toBeCloseTo(-7, 1);
  const P = enTrozos(M, voz, N, { pasos: false }); expect(P.filter(p => p.cancion.nombre === 'B').map(p => [Math.round(p.t), p.db])).toEqual([[40, -5], [60, -19]]); expect(P.every((p, i) => p.de >= 0 && p.dur > 0)).toBe(true); expect(enTrozos(M, voz, N).length).toBeGreaterThan(P.length); expect(enTrozos(M, voz, N, { pasos: false, cuantos: 0 }).every(p => p.db <= -19)).toBe(true);
});

test('se sabe cómo son las canciones y cómo las usa el usuario', () => {
  expect(cancionDe('ES_Before Chill - Yomoti.mp3')).toMatchObject({ nombre: 'Before Chill', artista: 'Yomoti' }); expect(cancionDe('ES_Cartoon, Pop - Epidemic Sound.mp3')).toBe(null); expect(cancionDe('factura.pdf')).toBe(null);
  const hz = 11025, x = new Float32Array(hz * 40).map((_, i) => (i % Math.round(hz / 2) < 500 ? Math.sin(i / 3) * .8 : .01 * Math.sin(i / 9)) * (i < hz * 10 ? .3 : 1)), m = mide(x); expect(m.bpm).toBe(120); expect(m.forma[0]).toBeLessThan(5); expect(m.forma[7]).toBe(9);
  const L = { audio: [[{ tipo: 'AudioClip', nombre: 'VID_1.mp4', t: 0, dur: 100, db: -2 }], [{ tipo: 'AudioClip', nombre: 'ES_A - X.mp3', t: 0, dur: 20, db: -23 }, { tipo: 'AudioClip', nombre: 'ES_A - X.mp3', t: 20, dur: 9, db: -8 }, { tipo: 'AudioClip', nombre: 'ES_B - Y.mp3', t: 80, dur: 20, db: -23 }, { tipo: 'AudioClip', nombre: 'ES_B - Y.mp3', t: 60, dur: 9, db: -23 }]] }, u = usosDe([{ proyecto: 'p', cuando: 1, lineas: [L] }]);
  expect(u.niveles).toEqual({ bajo: -21, alto: -8 }); expect(u.usos.get('A')[0].parte).toBe('al principio'); expect(u.usos.get('B')[0].parte).toBe('al final');
});

test('Claude solo puede pedir lo que hay', () => {
  expect(montarCon()).toBe(MONTAR); expect(diTodo({ canciones: [], rotulos: false })).toBe(''); const canciones = [{ nombre: 'A', artista: 'X', dur: 100, bpm: 90, aire: 'tranquila', forma: [1, 2], usos: [] }], e = montarCon({ canciones, rotulos: true, ruta: null }), t = e.properties.bloques.items.properties.tramos.items.properties;
  expect(e.properties.bloques.items.properties.musica.enum).toEqual(['A', 'ninguna']); expect(t.clase.enum).toContain('lugar'); expect(t.senal).toBeTruthy(); expect(t.mapa.required).toEqual(['lugar', 'lat', 'lon']); expect(diTodo({ canciones, rotulos: true, ruta: null })).toContain('si deja ahí el GPX'); expect(diTodo({ rotulos: true, ruta: null })).toContain('un mapa al llegar a cada uno'); expect(diMusica(canciones)).toContain('A (X): 1:40, 90 pulsaciones, tranquila');
  const con = montarCon({ rotulos: true, ruta: { texto: '9,7 km', sabeDonde: true } }); expect(con.properties.bloques.items.properties.tramos.items.properties.mapa.required).toEqual(['lugar']); expect(con.properties.bloques.items.properties.musica).toBe(undefined); expect(MONTAR.properties.bloques.items.properties.musica).toBe(undefined); expect(diTodo({ rotulos: true, ruta: { texto: '9,7 km', sabeDonde: false } })).toContain('No se sabe en qué kilómetro');
});

test('se señala en el rato en que se ve, y la señal sigue a la cosa', () => {
  const [a, b] = trozosDe([{ clip: 'v', trozos: [[10, 13], [20, 30]], efecto: 'golpe', encima: [{ clip: 'w', corto: '102', de: 5, en: 4, dur: 3 }], pide: { senal: 'cabra montés', encima: [{ plano: '102@50', senal: 'Refugio' }] } }]); // el segundo trozo está tapado de 1 a 4
  expect(a.busca).toBe(undefined); expect(b.busca).toEqual([{ que: 'Cabra montés', clip: 'v', de: 24, en: 4, dur: 4.5 }, { que: 'Refugio', clip: 'w', de: 5, en: 1, dur: 3 }]); expect(b.efecto).toBe(null); expect(b.encima[0].corto).toBe(undefined);
  const w = 160, h = 90, foto = (x, y) => { const f = new Uint8Array(w * h); for (let i = 0; i < f.length; i++) f[i] = 90 + (i * 7919 % 13); for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) f[(y + j) * w + x + i] = (i * j) % 3 ? 240 : 10; return f; }, F = Array.from({ length: 12 }, (_, i) => foto(40 + i * 5, 40 + i)), P = sigue(F, 4, 60, 44, 8, w, h, 12);
  expect(P.map(p => p.slice(1, 3))).toEqual(F.map((_, i) => [40 + i * 5, 40 + i])); const Q = sigue([...F.slice(0, 6), new Uint8Array(w * h).fill(90), ...F.slice(6)], 2, 50, 42, 8, w, h, 12); expect(Q.at(-1)[0]).toBe(5); // si la pierde, se para
});

test('en Beagu Studio los rótulos llegan editables mientras quepan, y la música en trozos', () => {
  const T = [trozo(10, { rotulo: 'x', pieza: {} }), trozo(10, { mapa: {} })], pieza = [['a', { id: 'a', file: 'medios/a.mp4', nombre: 'a', w: 1920, h: 1080, dur: 30, ratos: [[0, 30]] }]], R = [{ pieza: { tipo: 'lugar' } }, { pieza: { tipo: 'mapa' } }, { pieza: { tipo: 'tituloArriba' } }, { pieza: { tipo: 'senal' } }], capas = [Array(6).fill({}), [{}], [{}], [{}, {}]];
  expect([...reparte(R, capas, 100)].sort()).toEqual([0, 2, 3]); expect([...reparte(R, capas, 3)].sort()).toEqual([2, 3]); expect([...reparte(R, null, 9)]).toEqual([]);
  const s = enProyecto(T, new Map(pieza), [], new Map([['a.mp3', { id: 'm', file: 'medios/m.mp3', nombre: 'a', dur: 90 }]]), { rotulos: [{ t: .1, dur: 4, nombre: 'Rótulo', capas: [{ id: 'q', type: 'shape', start: .1 }, { id: 'z', type: 'text', start: .1 }] }, { t: 10, dur: 4.4, nombre: 'Mapa', medio: { id: 'w', file: 'medios/w.webm', x: 0, y: 0, w: 1920, h: 1080, dur: 4.4 } }], musica: [{ cancion: { nombre: 'A', archivo: 'a.mp3' }, t: 0, dur: 12, de: 0, db: -20 }] });
  expect(s.layers.filter(l => /^V[3-9]/.test(l.pista)).map(l => [l.type, l.pista])).toEqual([['shape', 'V3'], ['text', 'V4'], ['video', 'V3']]); expect(s.layers.find(l => l.type === 'audio')).toMatchObject({ src: 'm', pista: 'A2', start: 0, end: 12, vol: .1 }); expect(s.media.map(m => m.id)).toEqual(['a', 'w', 'm']); expect(s.layers.some(l => l.name === 'Rótulo' && l.type === 'text' && l.text)).toBe(false);
  const junta = cabe([trozo(5, { voz: [[0, 4]] }), trozo(5, { de: 5.3, voz: [[1, 2]] }), trozo(5, { de: 10.5, musica: 'A' })], 2); expect(junta.trozos).toHaveLength(2); expect(junta.trozos[0].voz).toEqual([[0, 4], [6.3, 7.3]]); // donde entra una canción no se junta
});

test('las piezas las pinta el código de Beagu Studio de verdad', async () => {
  test.skip(!hayReal || !hayFfmpeg, 'hace falta Beagu Studio en este ordenador'); test.setTimeout(60000); const d = aparte(), l = [piezaDe({ rotulo: 'Mirador', clase: 'lugar', detalle: 'Guadarrama' }), piezaDe({ rotulo: 'Con viento', resalta: 'viento' }), { tipo: 'senal', que: 'Cabra', dur: 2, w: 150, h: 120, pista: [[0, 900, 500], [2, 960, 520]] }, { tipo: 'mapa', lugar: 'Mirador', zona: 'Guadarrama', dur: 1.5, punto: [-4, 40.75], ...mapaDe([-4, 40.75]) }].map(pieza => ({ t: 3, dur: pieza.dur, pieza }));
  try {
    const r = await pinta(REAL, 'ffmpeg', l, d); expect(r.map(x => !!x)).toEqual([true, true, true, true]); expect(r[3]).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080 }); expect(r[0].y).toBeGreaterThan(500); expect(r[1].y + r[1].h).toBeLessThan(260);
    const alfa = (i, t) => execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', r[i].f, '-frames:v', '1', '-vf', 'extractplanes=a,scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])[0]; expect(alfa(0, 1.5)).toBeGreaterThan(60); expect(alfa(0, 0)).toBeLessThan(alfa(0, 1.5)); // entra desde nada
    const c = await enCapas(REAL, l.slice(0, 3)); expect(c.map(x => x.length)).toEqual([6, 1, 2]); expect(c[1][0]).toMatchObject({ type: 'text', text: 'Con viento', start: 3 }); expect(c[2][0].keys.x.at(-1)).toMatchObject({ t: 5, v: 960 });
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

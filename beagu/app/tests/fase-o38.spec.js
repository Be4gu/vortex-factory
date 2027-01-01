// Fase O.3 y O.8 (conector 3.9.0): paquete de publicación (guardar_publicacion), .srt para YouTube con traducciones (guardar_srt),
// vocabulario propio de Whisper, modelo "rapido" y buscar_en_transcripciones (con lector de .sbv).
// Sin vídeos, audios ni Whisper de verdad: transcripciones simuladas en una carpeta temporal y el motor falso (tests/fixtures/motor-falso.cjs).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const W = require('../servidor/whisper.cjs');
const TR = require('../servidor/transcripciones.cjs');

let dir, salida;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo38-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  salida = path.join(dir, 'salida'); fs.mkdirSync(salida);
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => {
  for (const k of ['BEAGU_STUDIO_DIR', 'BEAGU_MOTOR_FALSO', 'BEAGU_TRANSCRIPCIONES_DIR', 'BEAGU_WHISPER_DIR', 'FALSO_CON_TURBO']) delete process.env[k];
  fs.rmSync(dir, { recursive: true, force: true });
});
const leer = f => fs.readFileSync(f, 'utf8');
const P = (texto, desde, hasta) => ({ texto, desde, hasta });

/* ---------------- O.3: paquete de publicación ---------------- */
const CAPS = [{ tiempo: '0:00', titulo: 'Intro' }, { tiempo: '1:45', titulo: 'Subida a la Maliciosa' }, { tiempo: '6:30', titulo: 'La cumbre' }, { tiempo: '12:05', titulo: 'Bajada y conclusiones' }];
const PAQUETE = {
  ruta: path.join('C:', 'no-existe', 'final.mp4'), duracion: 900, capitulos: CAPS,
  titulos: ['Subo la Maliciosa tras un año sin salir', 'Mi primera cumbre en mucho tiempo', 'Maliciosa: ¿puedo con ella?'],
  descripcion: 'Hoy subo la Maliciosa por primera vez desde el verano.\nSuscríbete: https://youtube.com/@canaldeprueba\n#CanalDePrueba #Senderismo',
  hashtags: ['Cumbre'], etiquetas: ['senderismo', 'La Maliciosa', 'volver al monte'], comentario_fijado: '¿Cuál fue tu primera ruta tras un parón?',
};

test('conector 3.9.0: las tres herramientas nuevas, el modelo rápido y la sección youtube están en TOOLS, el manifest y la guía', () => {
  const c = C(), manifest = JSON.parse(leer(path.join(__dirname, '..', 'conector', 'manifest.json')));
  expect(manifest.version).toBe('3.25.0'); expect(leer(SERVER)).toContain("const VERSION = '3.25.0'");
  for (const n of ['guardar_publicacion', 'guardar_srt', 'buscar_en_transcripciones']) { expect(c.TOOLS.map(t => t.name)).toContain(n); expect(manifest.tools.map(t => t.name)).toContain(n); }
  expect(c.TOOLS.find(t => t.name === 'transcribir_medio').inputSchema.properties.modelo.enum).toEqual(['rapido']);
  const yt = c.callTool('guia_beagu_studio', { seccion: 'youtube' });
  for (const s of ['guardar_publicacion', 'guardar_srt', '0:00', '10 s', '60 caracteres', '3 hashtags', 'traducciones']) expect(yt).toContain(s);
  expect(yt).toContain('cambia de tema'); // cómo proponer capítulos a partir de la transcripción
  const tr = c.callTool('guia_beagu_studio', { seccion: 'transcripcion' });
  for (const s of ['"modelo":"rapido"', 'vocabulario.txt', 'buscar_en_transcripciones', '.sbv']) expect(tr).toContain(s);
  const resumen = c.callTool('guia_beagu_studio', {});
  expect(resumen).toContain('guardar_publicacion'); expect(resumen).toContain('youtube'); expect(resumen.split(/\s+/).length).toBeLessThan(400); // límite de la guía corta
  expect(c.callTool('guia_beagu_studio', { seccion: 'todo' })).toContain('## Publicar el vídeo largo en YouTube');
});

test('tiempos de capítulo: m:ss, h:mm:ss y segundos', () => {
  const c = C();
  expect(c.parseTiempo('0:00')).toBe(0); expect(c.parseTiempo('1:45')).toBe(105); expect(c.parseTiempo('1:02:03')).toBe(3723); expect(c.parseTiempo(90)).toBe(90); expect(c.parseTiempo('125')).toBe(125);
  expect(c.parseTiempo('abc')).toBeNaN(); expect(c.parseTiempo(-1)).toBeNaN();
  expect(c.fmtTiempo(105)).toBe('1:45'); expect(c.fmtTiempo(3723, true)).toBe('1:02:03');
});

test('guardar_publicacion: escribe el .txt junto al vídeo (o en la carpeta), añade los capítulos a la descripción y cuenta los hashtags', () => {
  const c = C();
  const r = c.callTool('guardar_publicacion', { ...PAQUETE, ruta: path.join(salida, 'final.mp4') });
  const f = path.join(salida, 'final_publicacion.txt');
  expect(r).toContain(f); expect(r).toContain('4 capítulos'); expect(r).toContain('3 hashtags'); expect(r).toContain('3 etiquetas');
  const t = leer(f);
  expect(t).not.toContain('\r');
  for (const s of ['== TÍTULOS', '1. Subo la Maliciosa tras un año sin salir', '== DESCRIPCIÓN ==', 'Capítulos:\n0:00 Intro\n1:45 Subida a la Maliciosa\n6:30 La cumbre\n12:05 Bajada y conclusiones', '== ETIQUETAS', 'senderismo, La Maliciosa, volver al monte', '== COMENTARIO FIJADO ==', '¿Cuál fue tu primera ruta']) expect(t).toContain(s);
  expect(t).toContain('#CanalDePrueba #Senderismo'); expect(t).toContain('#Cumbre'); // el de «hashtags» se añade al final
  expect(r).toContain('se han añadido al final');
  // en otra carpeta y con otro nombre; la descripción que ya trae los capítulos no los repite
  const otra = path.join(salida, 'sub', 'paquete');
  c.callTool('guardar_publicacion', { ...PAQUETE, ruta: undefined, carpeta: otra, nombre: 'tema-1', hashtags: [], descripcion: 'Gancho\n0:00 Intro\n1:45 Subida\n6:30 Cumbre\n#Uno' });
  const t2 = leer(path.join(otra, 'tema-1_publicacion.txt'));
  expect(t2.match(/0:00 Intro/g)).toHaveLength(1); expect(t2).not.toContain('Capítulos:');
});

test('guardar_publicacion: capítulos, títulos, hashtags y etiquetas que no cumplen las reglas de YouTube; no se guarda nada', () => {
  const c = C(), mal = { ...PAQUETE, ruta: path.join(salida, 'final.mp4') };
  const fallo = args => { try { c.callTool('guardar_publicacion', { ...mal, ...args }); } catch (e) { return e.message; } return ''; };
  expect(fallo({ capitulos: [{ tiempo: '0:05', titulo: 'a' }, { tiempo: '1:00', titulo: 'b' }, { tiempo: '2:00', titulo: 'c' }] })).toContain('empezar en 0:00');
  expect(fallo({ capitulos: CAPS.slice(0, 2) })).toContain('al menos 3');
  expect(fallo({ capitulos: [{ tiempo: '0:00', titulo: 'a' }, { tiempo: '0:08', titulo: 'b' }, { tiempo: '1:00', titulo: 'c' }] })).toContain('dura 8 s');
  expect(fallo({ capitulos: [{ tiempo: '0:00', titulo: 'a' }, { tiempo: '1:00', titulo: 'b' }, { tiempo: '0:50', titulo: 'c' }] })).toContain('en orden');
  expect(fallo({ duracion: 12 * 60 + 8, capitulos: CAPS })).toContain('«Bajada y conclusiones» (12:05) dura 3 s'); // el último también cuenta
  const largo = 'x'.repeat(61);
  expect(fallo({ titulos: [largo, 'ok', 'ok'] })).toContain('Título 1: 61 caracteres (máximo 60)');
  expect(fallo({ titulos: ['uno', 'dos'] })).toContain('Hacen falta 3 títulos');
  expect(fallo({ descripcion: 'x #a #b #c #d', hashtags: [] })).toContain('Hay 4 hashtags');
  expect(fallo({ descripcion: 'x #a #b', hashtags: ['c', 'd'] })).toContain('Hay 4 hashtags'); // los de «hashtags» cuentan con los de la descripción
  expect(fallo({ etiquetas: Array.from({ length: 80 }, (_, i) => 'etiqueta-numero-' + i) })).toContain('máximo 500');
  expect(fallo({ descripcion: '' })).toContain('Falta la «descripcion»');
  const todo = fallo({ capitulos: CAPS.slice(0, 2), titulos: [largo, 'a', 'b'] });
  expect(todo).toContain('al menos 3'); expect(todo).toContain('Título 1'); // los errores salen todos juntos
  expect(fs.readdirSync(salida)).toEqual([]);
  expect(() => c.callTool('guardar_publicacion', { ...PAQUETE, ruta: undefined })).toThrow('Falta «ruta»');
  // sin «duracion» avisa de que el último capítulo no se ha podido medir
  expect(c.callTool('guardar_publicacion', { ...PAQUETE, ruta: path.join(salida, 'v.mp4'), duracion: undefined })).toContain('No has pasado «duracion»');
});

/* ---------------- O.3: guardar_srt ---------------- */
/* una transcripción simulada con palabras: una frase normal, una larga de ~170 caracteres en 11 s, y una de 0,4 s */
function transcripcionSimulada() {
  const palabras = (txt, desde, hasta) => { const ws = txt.split(' '), paso = (hasta - desde) / ws.length; return ws.map((w, i) => P(w, +(desde + i * paso).toFixed(3), +(desde + (i + 1) * paso).toFixed(3))); };
  const FR = [
    ['Hola a todos, bienvenidos al canal.', 0.5, 3],
    ['Hoy subimos a la Maliciosa, que es una de las montañas más bonitas de la sierra de Guadarrama, y lo hacemos justo seis meses después de estrenarme en la roca. Veremos cómo responde.', 4, 15],
    ['Vamos.', 15.5, 15.9],
    ['Y así llegamos arriba.', 17, 19],
  ];
  const frases = FR.map(([t, d, h]) => ({ texto: t, desde: d, hasta: h, palabras: palabras(t, d, h) }));
  const f = path.join(salida, 'tx.json'); fs.writeFileSync(f, JSON.stringify({ idioma: 'es', modelo: 'large-v3', duracion: 20, desde: 0, frases }));
  return f;
}
const leerSrt = f => { const c = C(); return c.parseSrt(leer(f)); };

test('guardar_srt: respeta 42 caracteres por línea, 2 líneas como máximo y de 1 a 7 s, partiendo las frases largas y alargando las cortas', () => {
  const c = C(), tx = transcripcionSimulada(), ruta = path.join(salida, 'final.mp4');
  const r = c.callTool('guardar_srt', { ruta, transcripcion: tx });
  const f = path.join(salida, 'final.es.srt');
  expect(r).toContain(f); expect(r).toContain('42 caracteres por línea');
  const srt = leer(f), cues = leerSrt(f);
  expect(cues.length).toBeGreaterThanOrEqual(5);
  for (const b of srt.trim().split(/\n\n/)) { const lineas = b.split('\n').slice(2); expect(lineas.length).toBeLessThanOrEqual(2); for (const l of lineas) expect(l.length).toBeLessThanOrEqual(42); }
  cues.forEach((q, i) => { const d = q.hasta - q.desde; expect(d).toBeGreaterThanOrEqual(1 - 1e-6); expect(d).toBeLessThanOrEqual(7 + 1e-6); if (i) expect(q.desde).toBeGreaterThanOrEqual(cues[i - 1].hasta - 1e-6); });
  expect(c.reglasSrt(cues)).toEqual([]);
  expect(cues[0]).toMatchObject({ desde: 0.5, hasta: 3 }); // una frase que ya cabe conserva sus tiempos
  expect(cues.map(q => q.texto).join(' ')).toContain('Vamos.'); // la de 0,4 s sigue, alargada a 1 s
  expect(cues.find(q => q.texto.startsWith('Vamos'))).toMatchObject({ desde: 15.5, hasta: 16.5 });
  expect(cues.map(q => q.texto).join(' ').replace(/\s+/g, ' ')).toContain('estrenarme en la roca. Veremos cómo responde.'); // no se pierde texto
  expect(srt).toMatch(/^1\n00:00:00,500 --> 00:00:03,000\n/);
  // la lista numerada para traducir (y que cada subtítulo trae su número)
  expect(r).toContain('1 [0:00] Hola a todos, bienvenidos al canal.');
});

test('guardar_srt: traducciones con los tiempos del original, repartiendo en dos subtítulos lo que no cabe, y errores claros', () => {
  const c = C(), tx = transcripcionSimulada(), ruta = path.join(salida, 'final.mp4'), orig = leerSrt((c.callTool('guardar_srt', { ruta, transcripcion: tx }), path.join(salida, 'final.es.srt')));
  const n = orig.length;
  expect(() => c.callTool('guardar_srt', { ruta, transcripcion: tx, idioma: 'en', traducciones: ['a', 'b'] })).toThrow(`Hay ${n} subtítulos y has pasado 2 traducciones`);
  expect(() => c.callTool('guardar_srt', { ruta, transcripcion: tx, traducciones: orig.map(() => 'x') })).toThrow('pasa también «idioma»');
  expect(() => c.callTool('guardar_srt', { ruta, transcripcion: tx, idioma: 'inglés' })).toThrow('código');
  const trad = orig.map((q, i) => (i === 0 ? 'Hello everyone, welcome to the channel.' : i === 1 ? 'Today we climb the Maliciosa, one of the most beautiful mountains in the Guadarrama range, exactly six months after my first climb.' : `Line ${i + 1}`));
  const r = c.callTool('guardar_srt', { ruta, transcripcion: tx, idioma: 'en', traducciones: trad });
  const f = path.join(salida, 'final.en.srt'), cues = leerSrt(f);
  expect(r).toContain(f); expect(r).toContain('traducción con los tiempos del original');
  expect(cues[0]).toMatchObject({ desde: orig[0].desde, hasta: orig[0].hasta, texto: 'Hello everyone, welcome to the channel.' });
  // la traducción larga ocupa el mismo tiempo que el subtítulo original, repartida en 2 o más y sin pasarse de 2 líneas de 42
  const largo = cues.filter(q => q.desde >= orig[1].desde - 1e-6 && q.hasta <= orig[1].hasta + 1e-6 && /Guadarrama|Today|climb/.test(q.texto) || (q.desde >= orig[1].desde && q.hasta <= orig[1].hasta));
  expect(largo.length).toBeGreaterThanOrEqual(2); expect(largo[0].desde).toBeCloseTo(orig[1].desde, 2); expect(largo[largo.length - 1].hasta).toBeCloseTo(orig[1].hasta, 2);
  for (const b of leer(f).trim().split(/\n\n/)) for (const l of b.split('\n').slice(2)) expect(l.length).toBeLessThanOrEqual(42);
  // [{ n, texto }]: solo los indicados; el resto se omite con aviso
  const r2 = c.callTool('guardar_srt', { ruta, transcripcion: tx, idioma: 'ro', traducciones: [{ n: 1, texto: 'Salut tuturor!' }, { n: 2, texto: 'Astăzi urcăm.' }] });
  expect(leerSrt(path.join(salida, 'final.ro.srt')).map(q => q.texto)).toEqual(['Salut tuturor!', 'Astăzi urcăm.']); expect(r2).toContain('Sin traducción para el subtítulo 3');
  expect(() => c.callTool('guardar_srt', { ruta, transcripcion: tx, idioma: 'en', traducciones: [{ n: 99, texto: 'x' }] })).toThrow('fuera de rango');
  // un tramo
  c.callTool('guardar_srt', { ruta, transcripcion: tx, desde: 15.2, hasta: 20, nombre: 'final-tramo' });
  expect(leerSrt(path.join(salida, 'final-tramo.es.srt')).map(q => q.texto)).toEqual(['Vamos.', 'Y así llegamos arriba.']);
});

test('guardar_srt: sin transcripción da la instrucción de transcribir; trocearSub y envolverLineas por separado', () => {
  const c = C();
  expect(() => c.callTool('guardar_srt', { ruta: path.join(salida, 'nada.mp4') })).toThrow('transcribir_medio');
  expect(() => c.callTool('guardar_srt', {})).toThrow('Falta «ruta»');
  expect(c.envolverLineas('corto')).toEqual(['corto']);
  expect(c.envolverLineas('uno dos tres cuatro cinco seis siete ocho nueve diez once doce')).toHaveLength(2);
  expect(c.envolverLineas('x'.repeat(43))).toBeNull(); // una palabra que no cabe
  expect(c.envolverLineas('a '.repeat(50).trim())).toBeNull(); // más de 84 caracteres
  const partes = c.trocearSub('Primera idea que se dice con calma en el monte. Segunda idea que llega justo después sin parar.', 0, 6);
  expect(partes.length).toBeGreaterThanOrEqual(2); expect(partes[0].texto.endsWith('monte.')).toBe(true); // corta tras el punto
  expect(partes[0].desde).toBe(0); expect(partes[partes.length - 1].hasta).toBeCloseTo(6, 3);
});

/* ---------------- O.8: buscar_en_transcripciones y .sbv ---------------- */
test('el lector de .sbv entiende los tiempos de YouTube y findTranscript lo encuentra junto al vídeo', () => {
  const c = C(), sbv = '0:00:01.000,0:00:03.500\nHola a todos\n\n0:01:05.250,0:01:08.000\nme pesa la mochila\ny sigo\n\n';
  expect(c.parseSbv(sbv)).toEqual([{ desde: 1, hasta: 3.5, texto: 'Hola a todos' }, { desde: 65.25, hasta: 68, texto: 'me pesa la mochila y sigo' }]);
  const video = path.join(salida, 'mi video.mp4'); fs.writeFileSync(path.join(salida, 'mi video.sbv'), '\uFEFF' + sbv);
  const t = c.findTranscript(video, null);
  expect(t.file.endsWith('.sbv')).toBe(true); expect(t.frases).toHaveLength(2); expect(t.avisos.join(' ')).toContain('no trae el tiempo de cada palabra');
  expect(c.findTranscript(video, path.join(salida, 'mi video.sbv')).frases[1].desde).toBe(65.25);
});

test('buscar_en_transcripciones: recorre la caché de la app y las carpetas configuradas (.json, .srt, .vtt, .sbv, .txt), sin tildes ni mayúsculas, sin repetir', () => {
  const c = C(), cache = TR.dirDe(path.join(dir, 'app')), ext = path.join(dir, 'F-Transcripciones'), ext2 = path.join(dir, 'otra');
  fs.mkdirSync(cache, { recursive: true }); fs.mkdirSync(path.join(ext, 'viejos'), { recursive: true }); fs.mkdirSync(ext2);
  // la caché de la app: dos transcripciones del mismo vídeo que se pisan (la misma frase sale una vez)
  const guardada = (k, desde, frases) => fs.writeFileSync(path.join(cache, `final-${k}.json`), JSON.stringify({ archivo: 'C:\\Videos\\final.mp4', clave: k, tam: 1, mtime: 1, version: 3, idioma: 'es', modelo: 'large-v3', duracion: 100, desde, frases }));
  guardada('aaaaaaaaaa', 0, [P('Hoy toca hablar de la excursión.', 10, 13), P('Me pesa la MOCHILA desde ayer.', 125.5, 129), P('Vamos a seguir.', 130, 132)]);
  guardada('bbbbbbbbbb', 120, [P('Me pesa la MOCHILA desde ayer.', 125.5, 129)]);
  fs.writeFileSync(path.join(cache, 'final-aaaaaaaaaa.srt'), '1\n00:02:05,500 --> 00:02:09,000\nMe pesa la MOCHILA desde ayer.\n'); // el .srt de la caché no se lee dos veces
  fs.writeFileSync(path.join(ext, 'Ruta Penalara.sbv'), '0:03:00.000,0:03:04.000\nla mochila aguantó muy bien\n\n0:05:00.000,0:05:02.000\nllegamos a la laguna\n');
  fs.writeFileSync(path.join(ext, 'viejos', 'Lago.srt'), '1\n00:00:07,000 --> 00:00:09,000\nCon la mochila mojada.\n');
  fs.writeFileSync(path.join(ext, 'notas.txt'), 'primera línea\nOtra vez la mochila\n');
  fs.writeFileSync(path.join(ext2, 'Cumbre.vtt'), 'WEBVTT\n\n00:01.000 --> 00:03.000\nsin novedad\n');
  process.env.BEAGU_TRANSCRIPCIONES_DIR = [ext, ext2].join(';');
  const r = c.callTool('buscar_en_transcripciones', { texto: 'MOCHILA' });
  expect(r).toContain('4 coincidencias en 4 vídeos'); // final.mp4 (una vez), Ruta Penalara, Lago, notas
  expect(r.match(/2:05 \(125,5 s\)/g)).toHaveLength(1);
  expect(r).toContain('⟦Me pesa la MOCHILA desde ayer.⟧'); expect(r).toContain('Vamos a seguir.'); // con la frase siguiente como contexto
  expect(r).toContain('3:00 (180,0 s)'); expect(r).toContain('final.mp4'); expect(r).toContain('Ruta Penalara'); expect(r).toContain('Lago'); expect(r).toContain('línea 2');
  expect(c.callTool('buscar_en_transcripciones', { texto: 'excursion' })).toContain('1 coincidencia en 1 vídeo'); // sin tilde también encuentra «excursión»
  expect(c.callTool('buscar_en_transcripciones', { texto: 'mochila', max: 1 })).toContain('Se muestran las 1 primeras');
  expect(c.callTool('buscar_en_transcripciones', { texto: 'cascada' })).toContain('Sin resultados');
  expect(() => c.callTool('buscar_en_transcripciones', { texto: '  ' })).toThrow('Falta «texto»');
});

/* ---------------- O.8: Whisper (vocabulario, modelo rápido) ---------------- */
test('vocabulario: términos para --prompt, correcciones «mal => bien» y un hash que cambia con el contenido (y está vacío sin vocabulario)', () => {
  const v = W.leerVocabulario('# comentario\nAna\nCanal de prueba\n\nMaliciosa\nanna => Ana\nla maliciosa -> La Maliciosa\n');
  expect(v.terminos).toEqual(['Ana', 'Canal de prueba', 'Maliciosa']); expect(v.prompt).toBe('Ana, Canal de prueba, Maliciosa');
  expect(v.correcciones.map(x => x.de)).toEqual([['la', 'maliciosa'], ['anna']]); // la más larga primero
  expect(v.hash).toMatch(/^[0-9a-f]{8}$/);
  expect(W.leerVocabulario('Ana\nCanal de prueba\nMaliciosa\nanna => Ana\nla maliciosa -> La Maliciosa').hash).toBe(v.hash);
  expect(W.leerVocabulario('Ana\nCanal de prueba\nValmayor\nanna => Ana\nla maliciosa -> La Maliciosa').hash).not.toBe(v.hash);
  expect(W.leerVocabulario('Ana').hash).not.toBe(W.leerVocabulario('Ana\nanna => Ana').hash); // las correcciones también cuentan
  expect(W.leerVocabulario('').hash).toBe(''); expect(W.leerVocabulario('# nada\n\n').prompt).toBe('');
  // el archivo de ejemplo versionado trae lo pedido
  const ej = W.leerVocabulario(leer(path.join(__dirname, '..', 'servidor', 'vocabulario.ejemplo.txt')));
  expect(ej.terminos).toContain('Nombre del canal'); expect(ej.correcciones).toHaveLength(1);
  // vocabulario() lee herramientas/whisper/vocabulario.txt (o BEAGU_WHISPER_DIR)
  process.env.BEAGU_WHISPER_DIR = path.join(dir, 'w'); fs.mkdirSync(process.env.BEAGU_WHISPER_DIR);
  expect(W.vocabulario().hash).toBe(''); fs.writeFileSync(path.join(process.env.BEAGU_WHISPER_DIR, 'vocabulario.txt'), 'Ana\nanna => Ana\n');
  expect(W.vocabulario().prompt).toBe('Ana');
});

test('las correcciones se aplican palabra a palabra (sin mayúsculas ni puntuación al buscar) y unen varias palabras en una con sus tiempos', () => {
  const v = W.leerVocabulario('anna => Ana\ntransfagarasan => Transfăgărășan\nme llamo hanna => me llamo Ana');
  const ws = [P('Hola,', 0, 1), P('me', 1, 1.2), P('llamo', 1.2, 1.6), P('Hanna.', 1.6, 2.2), P('Soy', 2.5, 2.8), P('ANNA,', 2.8, 3.3), P('en', 3.4, 3.5), P('la', 3.5, 3.6), P('Transfagarasan', 3.6, 4.5)];
  const r = W.corregirPalabras(ws, v.correcciones);
  expect(r.map(w => w.texto)).toEqual(['Hola,', 'me llamo Ana.', 'Soy', 'Ana,', 'en', 'la', 'Transfăgărășan']);
  expect(r[1]).toMatchObject({ desde: 1, hasta: 2.2 });
  expect(W.corregirPalabras(ws, [])).toBe(ws);
});

test('la clave de caché lleva el hash del vocabulario; sin vocabulario es la de siempre', () => {
  const f = path.join(salida, 'v.bin'); fs.writeFileSync(f, 'x'); const id = TR.identidad(f);
  const base = { desde: 0, hasta: 10, idioma: 'es', modelo: 'large-v3', version: 3 };
  expect(TR.clave(id, { ...base, vocab: '' })).toBe(TR.clave(id, base));
  const k = TR.clave(id, { ...base, vocab: 'abcd1234' });
  expect(k).not.toBe(TR.clave(id, base)); expect(k).not.toBe(TR.clave(id, { ...base, vocab: 'abcd1235' })); expect(k).toBe(TR.clave(id, { ...base, vocab: 'abcd1234' }));
});

test('el modelo rápido: usa el turbo si está instalado; si no, avisa de cómo instalarlo y usa el normal', () => {
  const w = path.join(dir, 'w'); fs.mkdirSync(path.join(w, 'cpu'), { recursive: true }); process.env.BEAGU_WHISPER_DIR = w;
  fs.writeFileSync(path.join(w, 'cpu', process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'), '');
  const modelo = n => { fs.writeFileSync(path.join(w, n), ''); fs.truncateSync(path.join(w, n), 2e7); }; // archivo hueco: solo hace falta que pese
  modelo('ggml-large-v3.bin');
  expect(W.estado()).toMatchObject({ listo: true, modelo: 'large-v3' }); expect(W.estado().aviso).toBeUndefined();
  const sin = W.estado('rapido');
  expect(sin).toMatchObject({ listo: true, modelo: 'large-v3', rapido: false }); expect(sin.aviso).toContain('ggml-large-v3-turbo.bin'); expect(sin.aviso).toContain('herramientas');
  modelo('ggml-large-v3-turbo.bin');
  expect(W.estado('rapido')).toMatchObject({ listo: true, modelo: 'large-v3-turbo', rapido: true }); expect(W.estado('rapido').aviso).toBeUndefined();
  expect(W.estado().modelo).toBe('large-v3'); // sin pedirlo, sigue el normal
});

test('transcribir_medio con «modelo»: "rapido": avisa si falta el turbo y su caché va aparte de la del modelo normal', async () => {
  process.env.BEAGU_MOTOR_FALSO = path.join(__dirname, 'fixtures', 'motor-falso.cjs');
  const c = C(), f = path.join(salida, 'final.mp4'); fs.writeFileSync(f, 'x');
  const sinTurbo = await c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 5, modelo: 'rapido' });
  expect(sinTurbo).toContain('No tienes el modelo rápido (turbo)'); expect(sinTurbo).not.toContain('BORRADOR');
  process.env.FALSO_CON_TURBO = '1';
  const rap = await c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 5, modelo: 'rapido' });
  expect(rap).toContain('BORRADOR'); expect(rap).toContain('Whisper large-v3-turbo'); expect(rap).not.toContain('No tienes el modelo rápido');
  const normal = await c.callTool('transcribir_medio', { ruta: f, desde: 0, hasta: 5 });
  expect(normal).toContain('Whisper large-v3,'); expect(normal).not.toContain('BORRADOR');
  const modelos = TR.listar(TR.dirDe(path.join(dir, 'app')), TR.identidad(f)).map(e => e.modelo).sort();
  expect(modelos).toEqual(['large-v3', 'large-v3-turbo']);
});

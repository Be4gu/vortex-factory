// Fase P (04/11/2026), segunda tanda: P.3b afinado de las tomas falsas, P.4 «km · altitud» por clip con el GPX, P.9 avisos de privacidad, P.10 cifras que no cuadran.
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


/** palabras con tiempo: cada texto de `partes` es una frase; `pausa` segundos entre frases; `dur` por palabra */
function hablar(partes, { t0 = 0, dur = .35, pausa = 1 } = {}) {
  const ws = []; let t = t0;
  for (const p of partes) { for (const x of p.split(/\s+/).filter(Boolean)) { ws.push({ texto: x, desde: +t.toFixed(3), hasta: +(t + dur).toFixed(3) }); t += dur; } t += pausa; }
  return ws;
}
const comoTranscripcion = ws => ({ idioma: 'es', duracion: ws.length ? ws[ws.length - 1].hasta + 1 : 1, desde: 0,
  frases: ws.length ? [{ desde: ws[0].desde, hasta: ws[ws.length - 1].hasta, texto: ws.map(w => w.texto).join(' '), palabras: ws }] : [] });
const quedado = r => r.tramos.filter(t => t.accion === 'quedarse').map(t => t.texto).join(' ');
const quitado = r => r.tramos.filter(t => t.accion === 'quitar').map(t => t.texto).join(' ');

test.describe('P.3b · tomas falsas: nunca una frase entera que no se repite', () => {
  test('un arranque repetido no se lleva por delante la frase completa de en medio', () => {
    const r = TOM.detectarTomas(hablar([
      'Bueno, ya estamos de vuelta en la montañita.',
      'Han pasado tres meses y poco desde la compra de la mochila.',
      'Y ya estamos de vuelta en la montañita.', 'Hoy subimos despacio.']));
    expect(quedado(r)).toContain('tres meses y poco desde la compra');
    expect(quitado(r)).toContain('Bueno, ya estamos de vuelta');
    expect(quedado(r)).toContain('Y ya estamos de vuelta'); expect(quedado(r)).toContain('Hoy subimos despacio');
  });
  test('la frase que sí se repite después se sigue quitando (es un intento anterior)', () => {
    const r = TOM.detectarTomas(hablar([
      'Esta ruta tiene bastante agua por el camino.', 'Esta ruta tiene bastante agua por el camino y se puede rellenar la botella.', 'Seguimos.']));
    expect(quitado(r)).toContain('bastante agua por el camino.'); expect(quedado(r)).toContain('rellenar la botella'); expect(quitado(r)).not.toContain('rellenar');
  });
  test('«¿qué digo?» y compañía se quitan igual, aunque la frase de antes fuese completa', () => {
    const r = TOM.detectarTomas(hablar(['La caminata empezó tarde', 'el guía nos dio cita, que digo, el guía veterano nos dio cita pronto.'], { pausa: 1.5 }));
    expect(quitado(r)).toContain('que digo'); expect(quedado(r)).toContain('veterano nos dio cita pronto');
  });
  test('«Una hora y… cuarenta y ocho minutos»: una pausa a media frase no es una toma falsa', () => {
    const r = TOM.detectarTomas(hablar(['Estamos llegando, por fin, cuánto ha sido.', 'Una hora y', 'cuarenta y ocho minutos.', 'Vamos a ver.'], { pausa: 1.2 }));
    expect(r.tomas).toBe(0); expect(quedado(r)).toContain('Una hora y cuarenta y ocho minutos');
  });
});

test.describe('P.3b · conector: limpiar_tomas con vista previa', () => {
  let raiz, video;
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp3b-'));
    fs.mkdirSync(path.join(raiz, 'app', 'medios', 'transcripciones'), { recursive: true }); fs.writeFileSync(path.join(raiz, 'app', 'index.html'), '');
    process.env.BEAGU_STUDIO_DIR = raiz;
    video = path.join(raiz, 'bruto.mp4'); fs.writeFileSync(video, 'x');
    const id = TR.identidad(video), ws = hablar(['parte 2 de la excu...', 'parte 2 de la excursión de la montaña.', 'Y eso es todo por hoy.'], { pausa: 1.5 });
    TR.guardar(path.join(raiz, 'app', 'medios', 'transcripciones'), id, TR.clave(id, { version: 3, modelo: 'large-v3' }), { ...comoTranscripcion(ws), modelo: 'large-v3' }, { version: 3 });
  });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(raiz, { recursive: true, force: true }); });

  test('la vista previa lista lo que se quitaría (texto y tiempos); previsualizar:true no trae el resto', () => {
    const c = C(), txt = c.callTool('limpiar_tomas', { ruta: video });
    expect(txt).toContain('VISTA PREVIA — se quitaría'); expect(txt).toMatch(/\[[\d,]+–[\d,]+\] \(arranque repetido.*\) «parte 2 de la excu/); expect(txt).toContain('TODO EL BRUTO');
    const solo = c.callTool('limpiar_tomas', { ruta: video, previsualizar: true });
    expect(solo).toContain('VISTA PREVIA'); expect(solo).not.toContain('TODO EL BRUTO'); expect(solo).not.toContain('quedarse');
    const fuera = c.callTool('limpiar_tomas', { ruta: video, previsualizar: true, desde: 8 });
    expect(fuera).toContain('nada: no hay tomas falsas');
  });
  test('tomas:"limpias" avisa de qué texto quita, con sus tiempos', async () => {
    const c = C(), avisos = [];
    await c.quitarTomas([{ i: 0, desde: 0, hasta: 14, len: 14, off: 0, sil: null }], { file: video }, { tomas: 'limpias', tramos: [{}] }, avisos);
    expect(avisos.join(' ')).toMatch(/se quita \[[\d,]+–[\d,]+\] «parte 2 de la excu/);
  });
});

/* ---------- P.4 · «km · altitud» por clip ---------- */
const GPXL = require('../servidor/gpx.cjs');
/** un GPX sintético: sube hacia el norte 11,1 m cada 10 s y 0,5 m de altitud por punto, desde las 10:00:00Z; con `total` declarado opcional */
function gpxSintetico(n = 1000, total = '') {
  const pts = [];
  for (let i = 0; i < n; i++) pts.push(`<trkpt lat="${(40 + i * 0.0001).toFixed(4)}" lon="-3.9000"><ele>${(1400 + i * 0.5).toFixed(1)}</ele><time>${new Date(Date.UTC(2026, 10, 3, 10, 0, 0) + i * 10000).toISOString()}</time></trkpt>`);
  return `<?xml version="1.0"?><gpx version="1.0"><trk>${total ? `<extensions><totalDistance>${total}</totalDistance></extensions>` : ''}<trkseg>${pts.join('')}</trkseg></trk></gpx>`;
}

test.describe('P.4 · km y altitud de cada clip con el GPX', () => {
  test('horaDeNombre: VID_AAAAMMDD_HHMMSS con el huso del móvil; sin hora, null', () => {
    expect(new Date(GPXL.horaDeNombre('VID_20261103_120500_184.mp4', 2)).toISOString()).toBe('2026-11-03T10:05:00.000Z');
    expect(new Date(GPXL.horaDeNombre('D:\\Videos\\PXL_20261103_120500123.mp4', 0)).toISOString()).toBe('2026-11-03T12:05:00.000Z');
    expect(GPXL.horaDeNombre('bruto.mp4')).toBeNull(); expect(GPXL.horaDeNombre('VID_20261303_120500.mp4')).toBeNull();
  });
  test('posicionEn interpola km y altitud, y marca lo que cae fuera de la ruta', () => {
    const s = GPXL.serieRuta(gpxSintetico()), t0 = Date.UTC(2026, 10, 3, 10, 0, 0);
    const p = GPXL.posicionEn(s, t0 + 305000); // entre el punto 30 y el 31
    expect(p.km).toBeGreaterThan(0.33); expect(p.km).toBeLessThan(0.35); expect(p.alt).toBeCloseTo(1415.25, 0); expect(p.fuera).toBe(0);
    expect(GPXL.posicionEn(s, t0 - 60000)).toMatchObject({ km: 0, fuera: 60 });
    expect(GPXL.posicionEn(s, t0 + 999 * 10000 + 5000).fuera).toBe(5);
    expect(GPXL.rotuloKmAlt({ km: 4.8, alt: 1752 })).toBe('km 4,8 · 1.752 m'); expect(GPXL.rotuloKmAlt({ km: 0.04, alt: 987.4 })).toBe('km 0,0 · 987 m');
  });
  test('la distancia declarada por el reloj manda sobre la de los puntos (si se parece)', () => {
    const base = GPXL.serieRuta(gpxSintetico()), conTotal = GPXL.serieRuta(gpxSintetico(1000, String(base.km[999] * 1000 * 1.03)));
    expect(conTotal.escala).toBeCloseTo(1.03, 3); expect(conTotal.km[999]).toBeCloseTo(base.km[999] * 1.03, 3);
    expect(GPXL.serieRuta(gpxSintetico(1000, '99999999')).escala).toBe(1); // un total disparatado se ignora
    expect(() => GPXL.serieRuta(gpxSintetico().replace(/<time>[^<]*<\/time>/g, ''))).toThrow(/hora de cada punto/);
  });

  let raiz, gpx, carpeta;
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp4-')); carpeta = path.join(raiz, 'brutos'); fs.mkdirSync(carpeta);
    gpx = path.join(raiz, 'ruta.gpx'); fs.writeFileSync(gpx, gpxSintetico());
    for (const n of ['VID_20261103_120500_1.mp4', 'VID_20261103_123000_2.mp4', 'sin-hora.mp4']) fs.writeFileSync(path.join(carpeta, n), 'x');
  });
  test.afterEach(() => fs.rmSync(raiz, { recursive: true, force: true }));

  test('km_altitud: tabla por clip de una carpeta; los que no traen hora o caen fuera se avisan', () => {
    const txt = C().callTool('km_altitud', { gpx, carpeta });
    expect(txt).toMatch(/VID_20261103_120500_1\.mp4 {2}12:05:00 {2}km 0,3 · 1\.415 m/); expect(txt).toMatch(/VID_20261103_123000_2\.mp4 {2}12:30:00 {2}km 2,0 · 1\.490 m/);
    expect(txt).toContain('sin-hora.mp4: el nombre no trae la hora');
    const fuera = C().callTool('km_altitud', { gpx, carpeta, huso: -3 });
    expect(fuera).toContain('fuera de la ruta');
    expect(() => C().callTool('km_altitud', { gpx })).toThrow(/Falta «carpeta»/); expect(() => C().callTool('km_altitud', { carpeta })).toThrow(/Falta «ruta»/);
    expect(C().TOOLS.find(t => t.name === 'km_altitud').inputSchema.required).toEqual(['gpx']);
  });
  test('rotulosGpx: un rótulo «km · altitud» de 3 s al empezar cada vídeo del short, con el instante del tramo', () => {
    const c = C(), avisos = [], v1 = { file: path.join(carpeta, 'VID_20261103_120500_1.mp4') }, v2 = { file: path.join(carpeta, 'VID_20261103_123000_2.mp4') }, v3 = { file: path.join(carpeta, 'sin-hora.mp4') };
    const tr = [{ vid: v1, desde: 0, hasta: 20 }, { vid: v1, desde: 30, hasta: 40 }, { vid: v2, desde: 60, hasta: 70 }, { vid: v3, desde: 0, hasta: 5 }];
    const t = c.rotulosGpx({ gpx }, tr, avisos);
    expect(t.length).toBe(2); // v1 una vez, v2 una vez; v3 sin hora
    expect(t[0]).toMatchObject({ video: v1.file, desde: 0, hasta: 3, estilo: 'caja' }); expect(t[0].texto).toBe('km 0,3 · 1.415 m');
    expect(t[1]).toMatchObject({ video: v2.file, desde: 60, hasta: 63 }); expect(t[1].texto).toBe('km 2,1 · 1.493 m'); // 60 s después de las 12:30
    expect(avisos.join(' ')).toContain('sin-hora.mp4» no trae la hora');
    expect(c.rotulosGpx({ gpx: { ruta: gpx, segundos: 5, y: 0.3, estilo: 'rotulo' } }, tr, [])[0]).toMatchObject({ hasta: 5, y: 0.3, estilo: 'rotulo' });
    const av2 = []; expect(c.rotulosGpx({ gpx: 7 }, tr, av2)).toEqual([]); expect(av2.join(' ')).toContain('«gpx» tiene que ser');
    const av3 = []; expect(c.rotulosGpx({ gpx: path.join(raiz, 'no-existe.gpx') }, tr, av3)).toEqual([]); expect(av3.join(' ')).toContain('Se ignora');
  });
});

/* ---------- P.9 · avisos de privacidad ---------- */
const PRIV = require('../servidor/privacidad.cjs');
const CAR = require('../servidor/carpeta.cjs');
const fr = (desde, hasta, texto, extra = {}) => ({ desde, hasta, texto, ...extra });

test.describe('P.9 · avisos de privacidad en las transcripciones', () => {
  test('habla normal de una ruta: sin avisos (ni por «el móvil», «mi codo» o «la operación»)', () => {
    expect(PRIV.avisosPrivacidad([
      fr(0, 4, 'Estamos llegando a la cima, hace un viento que te mueres.'), fr(5, 9, 'Lo grabo con el móvil porque la cámara se ha quedado sin batería.'),
      fr(10, 14, 'El codo ahora mismo bastante bien, ya han pasado dos semanas desde la operación.'), fr(15, 19, 'Le dije que subiera por el otro lado.')])).toEqual([]);
  });
  test('conversación con alguien de fuera de cámara y mensajería', () => {
    const a = PRIV.avisosPrivacidad([fr(0, 3, 'Ahí está la roca.'), fr(10, 13, 'Me dice tu hermana que mires el WhatsApp.'), fr(30, 33, 'Sigo con la ruta.')]);
    expect(a.length).toBe(1); expect(a[0]).toMatchObject({ desde: 10, hasta: 13 });
    expect(a[0].motivos).toEqual(expect.arrayContaining(['conversación privada', 'mensajería o teléfono'])); expect(a[0].extracto).toContain('Me dice tu hermana');
  });
  test('salud de un tercero o de una mascota (con el pariente en la misma frase o cerca); la propia no', () => {
    const a = PRIV.avisosPrivacidad([fr(0, 3, 'Mi abuela está malísima del corazón, la han ingresado ayer.'), fr(60, 64, 'Mi tío está en el hospital.'), fr(100, 104, 'El perro está muy cansado y no ha querido comer.'), fr(200, 204, 'Yo ayer tuve fiebre y me dolía la cabeza.')]);
    expect(a.map(x => x.motivos.join())).toEqual([expect.stringContaining('salud'), expect.stringContaining('salud'), expect.stringContaining('salud')]);
    expect(a.every(x => x.desde < 200)).toBe(true);
    const cerca = PRIV.avisosPrivacidad([fr(0, 3, 'Mi gato lleva dos días sin comer.'), fr(5, 8, 'Esta tarde lo llevamos al veterinario.')]);
    expect(cerca.length).toBe(1); expect(cerca[0].motivos.join()).toContain('salud');
  });
  test('nombres de otras personas y datos de contacto', () => {
    const a = PRIV.avisosPrivacidad([fr(0, 3, 'He quedado con mi amigo Roberto para comer.'), fr(10, 14, 'Apunta el teléfono: 612 345 678.'), fr(20, 23, 'Mi correo es pepe arroba ejemplo punto com.')]);
    expect(a.length).toBe(3); expect(a[0].motivos).toContain('nombre de otra persona'); expect(a[1].motivos[0]).toContain('dato personal'); expect(a[2].motivos[0]).toContain('dato personal');
  });
  test('lo dudoso de Whisper no se avisa y los avisos seguidos se funden', () => {
    expect(PRIV.avisosPrivacidad([fr(0, 3, 'Me dice tu padre que mires el whatsapp.', { dudoso: true })])).toEqual([]);
    const a = PRIV.avisosPrivacidad([fr(0, 3, 'Tu padre me dice que mires el whatsapp.'), fr(4, 6, 'Dice que el perro está malo.'), fr(30, 33, 'Mi padre me ha escrito otra vez.')]);
    expect(a.length).toBe(2); expect(a[0]).toMatchObject({ desde: 0, hasta: 6 });
  });
  test('textoAvisos y el guion del día llevan el aviso; sin avisos no añaden nada', () => {
    const av = PRIV.avisosPrivacidad([fr(10, 13, 'Me dice tu hermana que mires el WhatsApp.')]);
    expect(PRIV.textoAvisos([])).toBe(''); expect(PRIV.textoAvisos(av)).toMatch(/AVISOS DE PRIVACIDAD \(avisos_privacidad: 1;.*\n {2}\[10–13 s\] conversación privada/);
    const md = CAR.guionDelDia([{ nombre: 'VID_20261103_132345_1.mp4', dur: 40, frases: [{ desde: 10, hasta: 13, texto: 'Hola.' }], tomas: null, dudosos: [], privacidad: av }]);
    expect(md).toContain('⚠ privacidad: 0:10–0:13 conversación privada');
    expect(CAR.guionDelDia([{ nombre: 'a.mp4', dur: 10, frases: [{ desde: 1, hasta: 2, texto: 'Hola.' }], tomas: null, dudosos: [] }])).not.toContain('privacidad');
  });
  test('el resultado de transcribir_medio lleva avisos_privacidad cuando hay algo, y nada si no', () => {
    const c = C(), base = { idioma: 'es', modelo: 'large-v3', dispositivo: 'cpu', segundosDeProceso: 1, dudosos: [] };
    const con = c.textoTranscripcion({ ...base, frases: [fr(0, 3, 'Hola.'), fr(10, 13, 'Me dice tu hermana que mires el WhatsApp.')] }, { detalle: 'frases', desde: 0, hasta: 0, jsonFile: 'a.json', srtFile: 'a.srt', dur: 20, cache: true });
    expect(con).toContain('avisos_privacidad: 1'); expect(con).toContain('[10–13 s]');
    const sin = c.textoTranscripcion({ ...base, frases: [fr(0, 3, 'Hola, buenas.')] }, { detalle: 'frases', desde: 0, hasta: 0, jsonFile: 'a.json', srtFile: 'a.srt', dur: 20, cache: true });
    expect(sin).not.toContain('avisos_privacidad');
  });
});

/* ---------- P.10 · cifras que no cuadran con el GPX ---------- */
const CIF = require('../servidor/cifras.cjs');
const ruta = (o = {}) => ({ km: 9.66, desnivel: [378, 347], duracionS: 13402, kmEn: t => 1.9 + t / 1000, transcurridoEn: t => 6535 + t, ...o });
const dichas = textos => textos.map((t, i) => fr(i * 10, i * 10 + 4, t));

test.describe('P.10 · cifras dichas que no cuadran con el GPX', () => {
  test('números en palabras y en dígitos: km, «y medio», decimales con «con», ida + vuelta, desnivel y horas', () => {
    const af = CIF.afirmaciones(dichas(['Unos seis kilómetros de ida y seis de vuelta.', 'Son diez kilómetros entre la ida y la vuelta.', 'Tiene 9,7 km en total.', 'Un kilómetro y medio en total.',
      'Dos con cinco kilómetros en total.', 'Un ascenso total de trescientos sesenta metros.', 'Son 1.200 metros de desnivel.', 'Una hora y cuarenta y ocho minutos.', 'Tres horas 43 minutos.', 'Una hora y media.']));
    const v = tipo => af.filter(a => a.tipo === tipo).map(a => a.valor);
    expect(v('total')).toEqual([12, 10, 9.7, 1.5, 2.5]);
    expect(v('desnivel')).toEqual([360, 1200]);
    expect(v('tiempo')).toEqual([108, 223, 90]);
  });
  test('no confunde: «una ruta», lo que queda, 10-15 minutos, porcentajes ni metros sueltos', () => {
    expect(CIF.afirmaciones(dichas(['Es una ruta chula.', 'Quedan dos kilómetros hasta el coche.', 'Calentaba 10-15 minutos en la bici.', 'Me queda un 7% de batería.', 'Son como 150 metros.', 'Llevamos tres meses de entreno.', 'Nos quedan 2,2 kilómetros de ida y cinco de vuelta.']))).toEqual([]);
  });
  test('seis de ida y seis de vuelta frente a 9,7 km: grave; diez frente a 9,7: leve; 9,7 y 9,5 cuadran', () => {
    const a = CIF.datosQueNoCuadran(dichas(['Son unos seis kilómetros deida y seis de vuelta.', 'Unos 10 kilómetros entre la ida y la vuelta.', 'Son 9,7 kilómetros en total.', 'Serán unos 9,5 km en total.']), ruta());
    expect(a.length).toBe(2);
    expect(a[0]).toMatchObject({ tipo: 'total', gravedad: 'grave', desde: 0 }); expect(a[0].aviso).toContain('6 de ida y 6 de vuelta'); expect(a[0].aviso).toContain('9,7 km'); expect(a[0].dicho).toContain('12 km');
    expect(a[1]).toMatchObject({ gravedad: 'leve', desde: 10, dicho: '10 km' });
  });
  test('«llevamos X km» se compara con el km del GPX en ese momento', () => {
    const a = CIF.datosQueNoCuadran([fr(0, 4, 'Ya llevamos dos kilómetros de ruta.'), fr(10, 14, 'Ya llevamos cinco kilómetros.')], ruta({ kmEn: () => 1.9 }));
    expect(a.length).toBe(1); expect(a[0]).toMatchObject({ tipo: 'recorrido', desde: 10 }); expect(a[0].aviso).toContain('1,9 km');
  });
  test('desnivel: 360 cuadra con 378 declarado o 347 calculado; 600 no', () => {
    expect(CIF.datosQueNoCuadran(dichas(['Son 360 de ascenso total.']), ruta())).toEqual([]);
    const a = CIF.datosQueNoCuadran(dichas(['Un desnivel de 600 metros.']), ruta()); expect(a.length).toBe(1); expect(a[0]).toMatchObject({ tipo: 'desnivel', gravedad: 'grave' });
  });
  test('horas: vale el total de la ruta o el tiempo desde la salida; si no es ninguno, avisa con los dos', () => {
    expect(CIF.datosQueNoCuadran(dichas(['Tres horas 43 minutos en total.']), ruta())).toEqual([]);
    expect(CIF.datosQueNoCuadran(dichas(['Una hora y cuarenta y ocho minutos.']), ruta({ transcurridoEn: () => 6510 }))).toEqual([]); // 1 h 48 min 30 s desde la salida
    const a = CIF.datosQueNoCuadran(dichas(['Hemos tardado dos horas y diez minutos.']), ruta({ transcurridoEn: () => 6510 }));
    expect(a.length).toBe(1); expect(a[0].tipo).toBe('tiempo'); expect(a[0].aviso).toContain('3 h 43 min');
  });
  test('sin ruta, sin frases o con frases dudosas: nada; textoDatos vacío si cuadra todo', () => {
    expect(CIF.datosQueNoCuadran(dichas(['Son 10 kilómetros en total.']), null)).toEqual([]); expect(CIF.datosQueNoCuadran([], ruta())).toEqual([]);
    expect(CIF.datosQueNoCuadran([fr(0, 4, 'Son 20 kilómetros en total.', { dudoso: true })], ruta())).toEqual([]); expect(CIF.textoDatos([])).toBe('');
    const txt = CIF.textoDatos(CIF.datosQueNoCuadran(dichas(['Son unos seis kilómetros de ida y seis de vuelta.']), ruta()));
    expect(txt).toMatch(/DATOS QUE NO CUADRAN \(datos_que_no_cuadran: 1;/); expect(txt).toContain('GRAVE');
  });

  let raiz, carpeta, gpxF;
  test.beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fp10-')); carpeta = path.join(raiz, 'brutos'); fs.mkdirSync(path.join(carpeta, 'Registro de la ruta'), { recursive: true });
    gpxF = path.join(carpeta, 'Registro de la ruta', 'ruta.gpx'); fs.writeFileSync(gpxF, gpxSintetico(1000, '12000'));
    fs.writeFileSync(path.join(carpeta, 'VID_20261103_120500_1.mp4'), 'x');
  });
  test.afterEach(() => fs.rmSync(raiz, { recursive: true, force: true }));
  test('conector: bloqueDatos con «gpx» explícito, o buscándolo en «Registro de la ruta» por la hora del clip', () => {
    const c = C(), video = path.join(carpeta, 'VID_20261103_120500_1.mp4'), frases = [fr(0, 4, 'Son unos seis kilómetros de ida y seis de vuelta.'), fr(10, 14, 'Ya llevamos cuatro kilómetros.')];
    const exp = c.bloqueDatos(frases, video, gpxF); // el reloj declara 12 km: «6 + 6» cuadra; a los 5 min el GPX marca ~0,3 km, no 4
    expect(exp).toContain('datos_que_no_cuadran: 1'); expect(exp).toContain('llevas 4 km'); expect(exp).not.toContain('de ida y 6');
    expect(c.bloqueDatos(frases, video, null)).toBe(exp); // lo encuentra solo
    fs.rmSync(path.join(carpeta, 'Registro de la ruta'), { recursive: true });
    expect(c.bloqueDatos(frases, video, null)).toBe(''); // sin GPX cerca, no hay nada que comparar
    expect(c.bloqueDatos(frases, video, path.join(raiz, 'no.gpx'))).toContain('Cifras del GPX');
    const lejos = path.join(carpeta, 'VID_20250101_120500_9.mp4'); fs.writeFileSync(lejos, 'x'); fs.mkdirSync(path.join(carpeta, 'Registro de la ruta')); fs.writeFileSync(gpxF, gpxSintetico(1000));
    expect(c.bloqueDatos(frases, lejos, null)).toBe(''); // la ruta es de otro día
  });
  test('el resultado de transcribir_medio y el guion del día llevan datos_que_no_cuadran', () => {
    const c = C(), video = path.join(carpeta, 'VID_20261103_120500_1.mp4'), r = { idioma: 'es', modelo: 'large-v3', dispositivo: 'cpu', segundosDeProceso: 1, dudosos: [], frases: [fr(0, 4, 'Ya llevamos cuatro kilómetros.')] };
    const t = c.textoTranscripcion(r, { detalle: 'frases', desde: 0, hasta: 0, jsonFile: 'a.json', srtFile: 'a.srt', dur: 20, cache: true });
    expect(t).not.toContain('datos_que_no_cuadran'); // textoTranscripcion no sabe de GPX: lo añade transcribir_medio con conDatos
    const md = CAR.guionDelDia([{ nombre: 'VID_20261103_120500_1.mp4', dur: 20, frases: r.frases, tomas: null, dudosos: [], datos: c.avisosDatos(r.frases, video, gpxF) }]);
    expect(md).toContain('⚠ datos que no cuadran con el GPX: 0:00 dices que llevas 4 km');
  });
});

test.describe('conector 3.17.0', () => {
  test('versión, km_altitud en TOOLS y manifest, y la guía cuenta las opciones nuevas', () => {
    const c = C(), manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
    expect(manifest.version).toBe('3.25.0'); expect(fs.readFileSync(path.join(__dirname, '..', 'conector', 'server', 'index.js'), 'utf8')).toContain("const VERSION = '3.25.0'");
    expect(manifest.tools.map(t => t.name)).toContain('km_altitud'); expect(c.TOOLS.map(t => t.name)).toContain('km_altitud');
    for (const n of ['analizar_video', 'transcribir_medio', 'transcribir_carpeta']) expect(Object.keys(c.TOOLS.find(t => t.name === n).inputSchema.properties), n).toEqual(expect.arrayContaining(['gpx', 'huso']));
    const tr = c.callTool('guia_beagu_studio', { seccion: 'transcripcion' }), sh = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
    for (const s of ['previsualizar', 'avisos_privacidad', 'datos_que_no_cuadran', 'km_altitud']) expect(tr, s).toContain(s);
    expect(sh).toContain('km 4,8 · 1.752 m');
  });
});

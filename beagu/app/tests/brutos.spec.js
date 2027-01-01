// El montador (22/12/2026): separador de brutos por planos, correcciones a mano, ganchos y guion con frases dichas, y la pestaña Brutos.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');
const F = require('./lib/brutos-falsos.cjs');

const APP = path.join(__dirname, '..');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const B = require('../servidor/brutos.cjs'), G = require('../servidor/guion.cjs');
const nueva = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-br-'))), app = path.join(d, 'app'); fs.mkdirSync(app, { recursive: true }); return { d, app, canal: path.join(d, 'Canal'), brutos: path.join(d, 'Canal', '2026-11 Ruta de prueba', '01 Brutos') }; };
const borrar = o => fs.rmSync(o.d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

test.describe('partir en planos', () => {
  const tipos = (partes, voz) => B.planosDeClip(F.medidas(partes), voz).map(p => p.tipo);
  test('cara y voz, voz sin cara, quieto, en movimiento y cara sin voz', () => {
    expect(tipos([[10, 'cara'], [10, 'fijo'], [10, 'andando']], [[0, 10]])).toEqual(['camara', 'fijo', 'movimiento']);
    expect(tipos([[10, 'fijo']], [[0, 10]])).toEqual(['voz']);
    expect(tipos([[10, 'cara']], [])).toEqual(['sinhablar']);
  });
  test('andar hacia delante es movimiento aunque la imagen no se desplace; girar la cámara y no reconocer la escena, también', () => {
    for (const k of ['andando', 'paneo', 'perdido']) expect(tipos([[10, k]], [])).toEqual(['movimiento']);
    expect(B.planosDeClip(F.medidas([[10, 'andando']]), [])[0].camara).toBe('andando');
  });
  test('una pausa al hablar no parte el plano; un trocito suelto se une al vecino', () => {
    expect(tipos([[20, 'cara']], [[0, 8], [11, 20]])).toEqual(['camara']);
    expect(tipos([[10, 'fijo'], [1, 'andando'], [10, 'fijo']], [])).toEqual(['fijo']);
  });
  test('un discurso largo se parte donde acaba una frase, y los planos cubren el clip entero sin huecos', () => {
    const P = B.planosDeClip(F.medidas([[60, 'cara']]), [[0, 14], [14.4, 30], [30.6, 44], [45, 60]], [14, 44]);
    expect(P.map(p => p.de)).toEqual([0, 14.2, 44.5]); expect(P[P.length - 1].a).toBe(60);
    for (let i = 1; i < P.length; i++) expect(P[i].de).toBe(P[i - 1].a);
  });
  test('sin transcribir, quien sale en cámara se da por hablando hasta saberlo', () => { expect(tipos([[10, 'cara']], null)).toEqual(['camara']); });
});

test.describe('ficha y correcciones', () => {
  let o, id; test.beforeEach(() => { o = nueva(); id = F.crear(o.app, o.brutos, F.RUTA).id; }); test.afterEach(() => borrar(o));
  test('lee los planos con lo que se dice, las tomas falsas y lo privado', () => {
    const f = B.leer(o.app, id);
    expect(f.nombre).toBe('2026-11 Ruta de prueba'); expect(f.clips.map(c => c.corto)).toEqual(['101', '102', '103']); expect(f.sinTranscribir).toEqual([]);
    const habla = f.planos.filter(p => p.corto === '101' && p.tipo === 'camara'); expect(habla.flatMap(p => p.frases).map(x => x.texto)[0]).toBe('Buenas a todos hoy vamos a la laguna.');
    expect(habla.flatMap(p => p.frases).find(x => x.de === 6).falsa).toBe(true); // la repite después: vale la última
    expect(f.planos.some(p => p.privado)).toBe(true);
  });
  test('grupo, favorito y descartado se guardan, son excluyentes y sobreviven a volver a separar', () => {
    const p = B.leer(o.app, id).planos.find(x => x.corto === '102'), c = { clip: p.clip, de: p.de, a: p.a };
    expect(B.cambiar(o.app, id, [{ ...c, tipo: 'fijo', fav: true }])).toBe(1);
    let q = B.leer(o.app, id).planos.find(x => x.id === p.id); expect(q).toMatchObject({ tipo: 'fijo', auto: 'movimiento', fav: true });
    B.cambiar(o.app, id, [{ ...c, fuera: true }]); q = B.leer(o.app, id).planos.find(x => x.id === p.id); expect(q.fuera).toBe(true); expect(q.fav).toBeUndefined(); expect(q.tipo).toBe('fijo');
    F.crear(o.app, o.brutos, [{ ...F.RUTA[1], partes: [[11, 'andando'], [9, 'paneo']] }, F.RUTA[0], F.RUTA[2]]); // medidas algo distintas
    expect(B.leer(o.app, id).planos.find(x => x.corto === '102').fuera).toBe(true);
    B.cambiar(o.app, id, [{ ...c, tipo: null, fuera: false }]); expect(B.leerJson(path.join(B.dirDe(o.app, id), 'cambios.json'))).toEqual([]);
  });
  test('no acepta clips, grupos ni fichas que no existen', () => {
    expect(B.cambiar(o.app, id, [{ clip: 'otro.mp4', de: 0, a: 5, fav: true }, { clip: F.RUTA[0].nombre, de: 0, a: 5, tipo: 'raro' }, { clip: F.RUTA[0].nombre, de: 5, a: 5, fav: true }])).toBe(0);
    expect(() => B.leer(o.app, '../../x')).toThrow('no existe'); expect(B.archivoDe(o.app, id, '../secreto.txt')).toBeNull();
  });
});

test.describe('trozos elegidos', () => {
  let o, id; const N = i => F.RUTA[i].nombre, trozos = () => B.leer(o.app, id).planos.filter(p => p.elegido); test.beforeEach(() => { o = nueva(); id = F.crear(o.app, o.brutos, F.RUTA).id; }); test.afterEach(() => borrar(o));
  test('es un plano más, favorito y con lo que se dice ahí; el resto de su plano no se usa y al quitarlo vuelve', () => {
    const antes = B.leer(o.app, id).planos, s = B.sello(o.app, id), [t] = B.trozo(o.app, id, { clip: N(2), de: 13.5, a: 20 }); expect(B.sello(o.app, id)).not.toBe(s);
    const f = B.leer(o.app, id), p = f.planos.find(x => x.elegido); expect(p).toMatchObject({ id: '103@135-200', clip: N(2), corto: '103', de: 13.5, a: 20, tipo: 'voz', fav: true, elegido: t.id }); expect(p.frases.map(x => x.texto)).toEqual(['Aquí se ve todo helado y no lleva nadie crampones.']);
    const r = f.planos.filter(x => x.resto); expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ clip: N(2), fuera: true }); expect(f.resumen.voz.seg).toBe(Math.round(antes.filter(x => x.tipo === 'voz' && x.id !== r[0].id).reduce((n, x) => n + x.a - x.de, 0) + 6.5)); expect(f.planos.filter(x => x.clip !== N(2))).toEqual(antes.filter(x => x.clip !== N(2)));
    expect(B.trozo(o.app, id, { id: t.id, quitar: true })).toEqual([]); expect(B.leer(o.app, id).planos).toEqual(antes);
  });
  test('vale en un plano descartado, varios en el mismo bruto, y se pueden cambiar', () => {
    const p = B.leer(o.app, id).planos.find(x => x.corto === '102'); B.cambiar(o.app, id, [{ clip: p.clip, de: p.de, a: p.a, fuera: true }]);
    B.trozo(o.app, id, { clip: N(1), de: 2, a: 6 }); const l = B.trozo(o.app, id, { clip: N(1), de: 8, a: 15, acorta: true }); expect(trozos().map(x => [x.de, x.a, !!x.acorta])).toEqual([[2, 6, false], [8, 15, true]]);
    B.trozo(o.app, id, { id: l[1].id, de: 9, a: 14 }); expect(trozos().map(x => [x.de, x.a, !!x.acorta])).toEqual([[2, 6, false], [9, 14, false]]);
    F.crear(o.app, o.brutos, F.RUTA); expect(trozos()).toHaveLength(2); // volver a separar no los pierde
  });
  test('no acepta trozos imposibles ni encima de otro', () => {
    B.trozo(o.app, id, { clip: N(1), de: 2, a: 6 }); for (const [x, e] of [[{ clip: 'otro.mp4', de: 0, a: 5 }, 'no existe'], [{ clip: N(1), de: 8, a: 8.2 }, 'medio segundo'], [{ clip: N(1), de: 'x', a: 5 }, 'medio segundo'], [{ clip: N(1), de: 5, a: 9 }, 'pisa otro'], [{ id: 'nada', de: 1, a: 5 }, 'ya no está']]) expect(() => B.trozo(o.app, id, x)).toThrow(e);
    expect(trozos()).toHaveLength(1); B.trozo(o.app, id, { clip: N(1), de: 10, a: 999 }); expect(trozos()[1].a).toBe(20); // hasta donde llega el bruto
  });
  test('un borde a mitad de una palabra se mueve unas décimas; de una frase a medias, solo lo que entra', () => {
    B.trozo(o.app, id, { clip: N(2), de: 1.4, a: 2.3 }); const [p] = trozos(); expect(p.de).toBeCloseTo(1.25, 2); expect(p.a).toBeCloseTo(2.54, 2); expect(p.frases.map(x => x.texto)).toEqual(['está la laguna por']);
  });
  test('un plano que solo se roza se recorta, no se descarta', () => {
    const [a, b] = B.leer(o.app, id).planos.filter(x => x.corto === '101'); B.trozo(o.app, id, { clip: N(0), de: a.de + 1, a: b.de + 1 }); const l = B.leer(o.app, id).planos.filter(x => x.corto === '101'), q = l.find(x => x.id === b.id);
    expect(l.find(x => x.id === a.id).resto).toBe(true); expect(q.fuera).toBeUndefined(); expect(q.de).toBeCloseTo(b.de + 1, 1); expect(q.a).toBe(b.a);
  });
  const guion = (ganchos, bloques) => G.resolver(o.app, id, { ganchos: ganchos.map(tramos => ({ titulo: 'x', tramos })), bloques: bloques.map(tramos => ({ titulo: 'y', tramos })) });
  test('sale siempre en el guion: si Claude lo olvida, se pone donde toca, y entero aunque pida menos', () => {
    B.trozo(o.app, id, { clip: N(1), de: 3, a: 9 }); const g = guion([[{ clip: '103', de: 0, a: 4 }]], [[{ clip: '101', de: 0, a: 4 }, { clip: '103', de: 8, a: 12 }]]); expect(g.errores).toEqual([]);
    expect(g.guion.bloques[0].tramos.map(t => [t.corto, t.de, t.a, !!t.elegido, !!t.puesto])).toEqual([['101', 0, 4, false, false], ['102', 3, 9, true, true], ['103', 8, 12, false, false]]); expect(g.guion.bloques[0].dur).toBe(14);
    const b = guion([], [[{ plano: '102@30-90', seg: 2, rotulo: 'Hola' }]]).guion.bloques[0].tramos; expect(b).toHaveLength(1); expect(b[0]).toMatchObject({ de: 3, a: 9, elegido: true, rotulo: 'Hola' }); expect(b[0].puesto).toBeUndefined();
  });
  test('si Claude usa solo una parte, pasa a ser el trozo entero sin repetirlo; en un solo gancho no basta', () => {
    B.trozo(o.app, id, { clip: N(1), de: 3, a: 9 }); const t = guion([], [[{ clip: '102', de: 4, a: 6, rotulo: 'Arriba', transicion: 'fundido' }, { clip: '102', de: 7, a: 9 }]]).guion.bloques[0].tramos;
    expect(t).toHaveLength(1); expect(t[0]).toMatchObject({ de: 3, a: 9, dur: 6, rotulo: 'Arriba', transicion: 'fundido' });
    const otro = [{ clip: '103', de: 0, a: 4 }], suyo = [{ plano: '102@30-90' }]; expect(guion([suyo, otro], [otro]).guion.bloques[0].tramos.some(x => x.puesto)).toBe(true); expect(guion([suyo, suyo], [otro]).guion.bloques[0].tramos).toHaveLength(1);
  });
  test('si se puede acortar, vale con una parte; encima de otro plano también cuenta', () => {
    B.trozo(o.app, id, { clip: N(1), de: 3, a: 9, acorta: true }); expect(guion([], [[{ plano: '102@30-90', seg: 3 }]]).guion.bloques[0].tramos).toHaveLength(1);
    const g = guion([], [[{ clip: '103', de: 0, a: 8, encima: [{ plano: '102@30-90', seg: 3 }] }]]).guion.bloques[0].tramos; expect(g).toHaveLength(1); expect(g[0].encima[0].dur).toBe(3);
  });
});

test.describe('shorts sueltos', () => {
  const C = require('../servidor/canal.cjs'), CL = require('../servidor/carpeta.cjs'), T = require('../servidor/transcripciones.cjs'), WH = require('../servidor/whisper.cjs');
  const escucha = (o, file, texto) => { const i = T.identidad(file), version = WH.VERSION || 1; T.guardar(T.dirDe(o.app), i, T.clave(i, { version, idioma: 'es', modelo: 'large-v3' }), { idioma: 'es', modelo: 'large-v3', duracion: 5, desde: 0, frases: [F.frase(.2, texto)], voz: [[.2, 3]] }, { version }); };
  let o, dir; test.beforeEach(() => { o = nueva(); dir = path.join(o.canal, 'Shorts', 'Cuánto pesa'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(o.canal, 'Shorts', '2026-12_otro_short.mp4'), 'x'); }); test.afterEach(() => borrar(o));
  test('cada carpeta de «Shorts» sale con sus brutos sueltos; los shorts terminados, no', () => {
    expect(CL.AUDIO_EXT).toContain('.m4a'); const l = C.listarShorts(o.canal); expect(l.map(v => v.nombre)).toEqual(['Shorts · Cuánto pesa']); expect(C.brutosDe(l[0])).toBe(dir); expect(C.listarVideos(o.canal)).toEqual([]);
    expect(C.brutosDe({ ruta: path.join(o.canal, '2026-11 Ruta') })).toBe(path.join(o.canal, '2026-11 Ruta', '01 Brutos')); expect(C.listarShorts(path.join(o.d, 'nada'))).toEqual([]);
  });
  test('su voz en off sale en la ficha, se escucha con los brutos y avisa si se graba más', () => {
    const uno = path.join(dir, 'Trozo1.m4a'); fs.writeFileSync(uno, 'AUDIO'); const { id } = F.crear(o.app, dir, [{ nombre: 'VID1.mp4', partes: [[5, 'fijo']], frases: [] }]), f = path.join(B.dirDe(o.app, id), 'medidas.json'), st = fs.statSync(uno);
    expect(B.leer(o.app, id).audios).toEqual([{ nombre: 'Trozo1.m4a', dur: 0, transcrito: false, frases: [], nuevo: true }]); expect(B.leer(o.app, id).sinTranscribir).toEqual([]); // aún no se ha separado
    B.escribir(f, { ...B.leerJson(f), audios: [{ nombre: 'Trozo1.m4a', tam: st.size, mtime: Math.round(st.mtimeMs), dur: 5 }] }); expect(B.leer(o.app, id).sinTranscribir).toEqual(['Trozo1.m4a']); expect(B.archivoDe(o.app, id, 'Trozo1.m4a')).toBe(uno);
    escucha(o, uno, 'Cuánto crees que pesa'); const a = B.leer(o.app, id); expect(a.sinTranscribir).toEqual([]); expect(a.audios[0]).toMatchObject({ dur: 5, transcrito: true, frases: [{ texto: 'Cuánto crees que pesa' }] }); expect(a.clips).toHaveLength(1);
    const s = B.sello(o.app, id); fs.writeFileSync(path.join(dir, 'Trozo2.m4a'), 'AUDIO'); expect(B.sello(o.app, id)).not.toBe(s); expect(B.leer(o.app, id).audios[1].nuevo).toBe(true);
  });
  test('en un vídeo largo los audios sueltos no cuentan: todo sigue igual', () => {
    const { id } = F.crear(o.app, o.brutos, F.RUTA), s = B.sello(o.app, id); fs.writeFileSync(path.join(o.brutos, 'nota.m4a'), 'AUDIO'); const f = B.leer(o.app, id); expect(f.audios).toBeUndefined(); expect(f.sinTranscribir).toEqual([]); expect(B.sello(o.app, id)).toBe(s);
  });
});

test.describe('gancho y guion', () => {
  let o, id; test.beforeEach(() => { o = nueva(); id = F.crear(o.app, o.brutos, F.RUTA).id; }); test.afterEach(() => borrar(o));
  const gancho = (tramos, mas = {}) => ({ ganchos: [{ titulo: 'Uno', porque: 'x', tramos }], ...mas });
  test('busca la frase, coge la toma buena y corta entre palabras', () => {
    const { guion: g, errores } = G.resolver(o.app, id, gancho([{ clip: '101', frase: 'no sé si voy a poder llegar arriba' }])); expect(errores).toEqual([]);
    const t = g.ganchos[0].tramos[0]; expect(t.de).toBeCloseTo(10.88, 2); expect(t.a).toBeCloseTo(11 + 7 * .3 + .26, 1); expect(t.texto).toBe('No sé si voy a poder llegar arriba');
  });
  test('«…» coge lo de en medio sin tomas falsas ni pausas largas; "entero" lo deja todo', () => {
    const t = x => G.resolver(o.app, id, gancho([{ clip: '101', frase: 'Buenas a todos … arriba hoy', ...x }])).guion.ganchos[0].tramos[0];
    expect(t({}).trozos).toHaveLength(2); expect(t({}).texto).toBe('Buenas a todos hoy vamos a la laguna. No sé si voy a poder llegar arriba hoy.');
    expect(t({ entero: true }).trozos).toHaveLength(1); expect(t({ entero: true }).dur).toBeGreaterThan(12);
  });
  test('avisa de un saludo, de la imagen parada, de lo privado y de un gancho largo', () => {
    const g = G.resolver(o.app, id, gancho([{ clip: '101', frase: 'Buenas a todos … arriba hoy', entero: true }, { clip: '103', de: 0, a: 25 }])).guion.ganchos[0], av = g.avisos.join(' ');
    expect(av).toContain('saludando'); expect(av).toContain('no cambia la imagen'); expect(av).toContain('Dura 3'); expect(g.tramos[1].avisos.join(' ')).toContain('privado');
  });
  test('un recurso encima cuenta como cambio de imagen y no se sale del tramo', () => {
    const { guion } = G.resolver(o.app, id, gancho([{ clip: '103', de: 0, a: 8, encima: [{ clip: '102', de: 0, a: 3, en: 4 }, { clip: '102', de: 5, a: 15, en: 7 }] }])), t = guion.ganchos[0].tramos[0];
    expect(t.encima.map(e => [e.en, e.dur])).toEqual([[4, 3], [7, 1]]); expect(guion.ganchos[0].avisos.join(' ')).not.toContain('no cambia');
  });
  test('con errores no guarda nada y dice cuál es; bien, guarda y Ana elige y quita', () => {
    const mal = G.guardar(o.app, id, gancho([{ clip: '101', frase: 'esto no se ha dicho nunca' }, { clip: '999', de: 0, a: 2 }, { plano: 'x@1' }]));
    expect(mal.errores.join(' ')).toMatch(/no encuentro «esto no se ha dicho nunca».*no existe el clip «999».*no existe el plano «x@1»/); expect(B.leer(o.app, id).guion).toBeNull();
    const p = gancho([{ clip: '103', frase: 'Ahí está la laguna' }], { bloques: [{ titulo: 'Subida', tramos: [{ clip: '102', de: 0, a: 4, transicion: 'fundido', efecto: 'acercar' }, { clip: '103', de: 14, a: 18 }] }] });
    expect(G.guardar(o.app, id, p).errores).toEqual([]); G.editar(o.app, id, { elegido: 'A', quitar: [{ bloque: 0, tramo: 1, fuera: true }] });
    expect(G.enOrden(B.leer(o.app, id).guion)).toHaveLength(2); expect(() => G.editar(o.app, id, { elegido: 'Z' })).toThrow('no existe');
    G.guardar(o.app, id, p); expect(B.leer(o.app, id).guion.elegido).toBe('A'); // el mismo gancho sigue elegido
    G.guardar(o.app, id, { ...p, ganchos: [{ titulo: 'Otro', tramos: [{ clip: '102', de: 1, a: 5 }] }] }); expect(B.leer(o.app, id).guion.elegido).toBeNull();
  });
});

test.describe('conector', () => {
  let o; test.beforeEach(() => { o = nueva(); fs.writeFileSync(path.join(o.app, 'index.html'), ''); F.crear(o.app, o.brutos, F.RUTA); process.env.BEAGU_STUDIO_DIR = o.d; process.env.BEAGU_CANAL_DIR = o.canal; });
  test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; delete process.env.BEAGU_CANAL_DIR; borrar(o); });
  test('separar, leer y proponer el guion; cambiar solo los ganchos conserva los bloques y lo que quitó Ana', async () => {
    const c = require('../conector/server/index.js'), id = B.fichaDe(o.brutos).id, v = { video: 'ruta de prueba' };
    expect(await c.callTool('separar_brutos', v)).toContain('No había vídeos nuevos'); // ya medidos: no hace falta Python
    B.cambiar(o.app, id, [{ clip: F.RUTA[1].nombre, de: 0, a: 20, fav: true }]);
    const t = await c.callTool('leer_brutos', v); expect(t).toContain('★'); expect(t).toContain('[falsa: No sé si voy a poder llegar arriba.]'); expect(t).toContain('PRIVADO');
    expect(await c.callTool('leer_brutos', { ...v, tipo: 'voz', texto: 'crampones' })).toContain('nadie crampones');
    await expect((async () => c.callTool('leer_brutos', { ...v, tipo: 'raro' }))()).rejects.toThrow('camara, voz');
    const bloques = [{ titulo: 'Llegada', tramos: [{ clip: '103', frase: 'Ahí está la laguna … hemos llegado' }, { clip: '102', de: 0, a: 4 }] }];
    expect(await c.callTool('guion_de_montaje', { ...v, ganchos: [{ titulo: 'Duda', tramos: [{ clip: '101', frase: 'voy a poder llegar arriba hoy' }] }], bloques, previsualizar: true })).toContain('no se ha guardado');
    expect(B.leer(o.app, id).guion).toBeNull();
    expect(await c.callTool('guion_de_montaje', { ...v, ganchos: JSON.stringify([{ titulo: 'Duda', tramos: [{ clip: '101', frase: 'voy a poder llegar arriba hoy' }] }]), bloques })).toContain('Guardado');
    G.editar(o.app, id, { elegido: 'A', quitar: [{ bloque: 0, tramo: 1, fuera: true }] }); expect(await c.callTool('guion_de_montaje', v)).toMatch(/ELEGIDO POR ANA[\s\S]*Ana lo ha quitado/);
    await c.callTool('guion_de_montaje', { ...v, ganchos: [{ titulo: 'Otro', tramos: [{ clip: '103', de: 14, a: 18 }] }] });
    const g = B.leer(o.app, id).guion; expect(g.ganchos[0].titulo).toBe('Otro'); expect(g.bloques[0].tramos.map(x => !!x.fuera)).toEqual([false, true]);
    expect(await c.callTool('guia_beagu_studio', { seccion: 'brutos' })).toContain('El gancho');
    await expect((async () => c.callTool('separar_brutos', { video: 'no existe' }))()).rejects.toThrow('En el canal hay: 2026-11 Ruta de prueba');
  });
});

test.describe('servidor', () => {
  test.describe.configure({ mode: 'serial' });
  const PUERTO = 47671, url = p => `http://127.0.0.1:${PUERTO}${p}`; let o, proc;
  const post = (r, c) => fetch(url('/api/brutos/' + r), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url('') }, body: JSON.stringify(c) });
  const fin = async id => { for (;;) { const t = await (await fetch(url('/api/trabajos/' + id))).json(); if (t.estado !== 'en curso') return t; await new Promise(r => setTimeout(r, 60)); } };
  test.beforeAll(async () => {
    o = nueva(); fs.mkdirSync(path.join(o.app, 'dist')); fs.mkdirSync(o.brutos, { recursive: true }); for (const n of ['VID_20261103_100000_101.mp4', 'VID_20261103_110000_102.mp4']) fs.writeFileSync(path.join(o.brutos, n), 'VIDEO ' + n); fs.writeFileSync(path.join(o.canal, 'secreto.txt'), 'NO');
    proc = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, BEAGU_CARPETA: o.app, BEAGU_PUERTO: String(PUERTO), BEAGU_SIN_NAVEGADOR: '1', BEAGU_CANAL_DIR: o.canal, BEAGU_MOTOR_FALSO: path.join(__dirname, 'fixtures', 'motor-falso.cjs') }, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) { try { if ((await fetch(url('/api/estado'))).ok) return; } catch (e) { /* aún no */ } await new Promise(r => setTimeout(r, 100)); } throw new Error('El servidor no arranca');
  });
  test.afterAll(() => { try { proc.kill(); } catch (e) { /* ya cerrado */ } borrar(o); });
  test('lista, separa, corrige, enseña el vídeo, escucha lo que falta y no sale de la carpeta', async () => {
    expect((await (await fetch(url('/api/estado'))).json()).brutos).toBe(true);
    expect(await (await fetch(url('/api/brutos'))).json()).toEqual({ raiz: o.canal, fichas: [], videos: [{ nombre: '2026-11 Ruta de prueba', brutos: 2, ficha: null, finales: 0 }] });
    const corto = path.join(o.canal, 'Shorts', 'Cuánto pesa'); fs.mkdirSync(corto, { recursive: true }); fs.writeFileSync(path.join(corto, 'VID1.mp4'), 'VIDEO 1'); expect((await (await fetch(url('/api/brutos'))).json()).videos[1]).toEqual({ nombre: 'Shorts · Cuánto pesa', brutos: 1, ficha: null, finales: 0 });
    expect((await fin((await (await post('separar', { video: 'Shorts · Cuánto pesa' })).json()).trabajo)).estado).toBe('listo'); expect((await (await fetch(url('/api/brutos'))).json()).videos[1].ficha).toMatch(/^cuanto-pesa-/);
    expect((await post('separar', { video: 'otro' })).status).toBe(404);
    const t = await fin((await (await post('separar', { video: '2026-11 Ruta de prueba' })).json()).trabajo); expect(t.estado).toBe('listo'); const id = t.resultado.id;
    const f = await (await fetch(url('/api/brutos/ficha?id=' + id))).json(); expect(f.planos.map(p => p.tipo)).toEqual(['camara', 'fijo', 'camara', 'fijo']); expect(f.sinTranscribir).toHaveLength(2); expect(f.tipos.camara).toBe('Hablando a cámara');
    const s0 = await (await fetch(url('/api/brutos/sello?id=' + id))).json(); expect((await (await post('cambiar', { id, cambios: [{ clip: f.planos[1].clip, de: f.planos[1].de, a: f.planos[1].a, fav: true }] })).json()).cambiados).toBe(1);
    expect(await (await fetch(url('/api/brutos/sello?id=' + id))).json()).not.toEqual(s0);
    const tz = await post('trozo', { id, trozo: { clip: f.planos[0].clip, de: 1, a: 3 } }), lt = (await tz.json()).trozos; expect(lt).toHaveLength(1); expect((await post('trozo', { id, trozo: { clip: f.planos[0].clip, de: 2, a: 4 } })).status).toBe(400); expect((await (await post('trozo', { id, trozo: { id: lt[0].id, quitar: true } })).json()).trozos).toEqual([]);
    const v = await fetch(url(`/api/brutos/video?id=${id}&clip=${f.planos[0].clip}`), { headers: { Range: 'bytes=0-4' } }); expect(v.status).toBe(206); expect(await v.text()).toBe('VIDEO'); expect(v.headers.get('content-type')).toBe('video/mp4');
    for (const q of [`id=${id}&clip=${encodeURIComponent('../../secreto.txt')}`, `id=${encodeURIComponent('../..')}&clip=x`, 'id=nada-1234&clip=x']) expect((await fetch(url('/api/brutos/video?' + q))).status).toBe(404);
    expect((await post('cambiar', { id: 'nada-1234', cambios: [] })).status).toBe(404); expect((await post('davinci', { id })).status).toBe(400); // sin guion
    const e = await fin((await (await post('transcribir', { id })).json()).trabajo); expect(e.resultado).toEqual({ hechos: 2, errores: [] }); expect((await (await fetch(url('/api/brutos/ficha?id=' + id))).json()).sinTranscribir).toEqual([]);
  });
});

test.describe('pestaña Brutos', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  /* la app de desarrollo con las respuestas del servidor hechas con la lógica de verdad sobre una carpeta temporal */
  async function abrir(page, o, { guion = null } = {}) {
    const { id } = F.crear(o.app, o.brutos, F.RUTA), json = (r, x, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(x) }), pedido = [];
    if (guion) expect(G.guardar(o.app, id, guion).errores).toEqual([]);
    await page.route(/\/api\/estado$/, r => json(r, { servidor: 'beagu-node', version: 1, ffmpeg: true, brutos: true, whisper: { listo: false } }));
    await page.route(/\/medios\/brutos\//, r => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="181"><rect width="320" height="181" fill="#345"/></svg>' }));
    await page.route(/\/api\/brutos/, r => {
      const u = new URL(r.request().url()), orden = u.pathname.split('/api/brutos')[1].slice(1), b = r.request().postDataJSON && r.request().method() === 'POST' ? r.request().postDataJSON() : null; if (b) pedido.push([orden, b]);
      if (!orden) return json(r, { fichas: B.fichas(o.app), videos: [{ nombre: '2026-11 Ruta de prueba', brutos: 3, ficha: id }, { nombre: '2026-12 Otra', brutos: 7, ficha: null }] });
      if (orden === 'ficha') return json(r, { ...B.leer(o.app, id), tipos: B.TIPOS, efectos: G.EFECTOS, transiciones: G.TRANSICIONES });
      if (orden === 'sello') return json(r, { sello: B.sello(o.app, id) });
      if (orden === 'cambiar') return json(r, { cambiados: B.cambiar(o.app, id, b.cambios) });
      if (orden === 'trozo') { try { return json(r, { trozos: B.trozo(o.app, id, b.trozo) }); } catch (e) { return json(r, { error: e.message }, 400); } }
      if (orden === 'guion') return json(r, { guion: G.editar(o.app, id, b) });
      return json(r, { error: 'no' }, 404);
    });
    await abrirApp(page, 'motion'); await page.locator('#tab-brutos').click(); await page.locator('.br-card').first().waitFor(); return { id, pedido };
  }
  test('sin el servidor del ordenador no hay pestaña', async ({ page }) => { await abrirApp(page, 'motion'); await expect(page.locator('nav.modtabs [data-mod]')).toHaveCount(2); });
  test('filtra por grupo, busca lo que se dice y corrige con el teclado', async ({ page }) => {
    const o = nueva();
    try {
      const { id } = await abrir(page, o), n = B.leer(o.app, id).planos.length; await expect(page.locator('.br-card')).toHaveCount(n);
      await page.locator('.br-grupo', { hasText: 'En movimiento' }).click(); await expect(page.locator('.br-card')).toHaveCount(1);
      await page.locator('.br-card').click(); await expect(page.locator('.br-info')).toContainText('Vídeo 102'); await page.keyboard.press('f'); await expect(page.locator('.br-fav')).toHaveCount(1);
      await page.keyboard.press('3'); await expect(page.locator('.br-card')).toHaveCount(0); // pasa a «Plano fijo» y sale de este grupo
      await page.locator('.br-grupo', { hasText: 'Favoritos' }).click(); await expect(page.locator('.br-card[data-tipo="fijo"]')).toHaveCount(1); await expect(page.locator('.br-card')).toContainText('corregido');
      const p = B.leer(o.app, id).planos.find(x => x.corto === '102'); expect(p).toMatchObject({ tipo: 'fijo', auto: 'movimiento', fav: true });
      await page.locator('.br-grupo', { hasText: 'Todos' }).click(); await page.getByRole('searchbox', { name: 'Buscar lo que dices' }).fill('crampones'); await expect(page.locator('.br-card')).toHaveCount(1);
      await page.locator('.br-card').click(); await page.keyboard.press('x'); await page.getByRole('searchbox').fill(''); await page.locator('.br-grupo', { hasText: 'Descartados' }).click(); await expect(page.locator('.br-card.fuera')).toHaveCount(1);
      await page.locator('#tab-motion').click(); expect(await page.evaluate(() => window.__CS.ACTIVE)).toBe('motion');
    } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); borrar(o); }
  });
  test('se elige un trozo con I y O o arrastrando, se guarda, se cambia y se quita', async ({ page }) => {
    const o = nueva();
    try {
      const { id } = await abrir(page, o), hay = () => B.leer(o.app, id).planos.filter(p => p.elegido), ir = t => page.evaluate(v => { const r = /** @type {HTMLInputElement} */ (document.querySelector('.br-mandos input')); r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); }, t);
      const card = page.locator('.br-card[data-tipo="movimiento"]'); await card.click(); await page.getByRole('button', { name: 'Elegir un trozo' }).click(); await expect(page.locator('.br-recorte .br-info')).toContainText('de 0:00,0 a 0:20,0');
      const ini = page.getByRole('slider', { name: 'Empieza' }), fin = page.getByRole('slider', { name: 'Acaba' }); await ini.focus(); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('ArrowRight'); await expect(ini).toHaveAttribute('aria-valuenow', '1.1');
      const q = await page.locator('.br-tira').boundingBox(), h = await fin.boundingBox(); await page.mouse.move(h.x + h.width / 2, h.y + 20); await page.mouse.down(); await page.mouse.move(q.x + q.width / 2, h.y + 20, { steps: 4 }); await page.mouse.up(); expect(Number(await fin.getAttribute('aria-valuenow'))).toBeCloseTo(10, 0);
      await page.getByRole('button', { name: 'Guardar el trozo' }).click(); await expect(page.locator('.br-card', { hasText: 'trozo elegido' })).toHaveCount(1); await expect(page.locator('.br-detalle')).toContainText('Sale siempre en el vídeo, entero'); expect(hay()[0].de).toBe(1.1);
      await page.locator('.br-grupo', { hasText: 'Descartados' }).click(); await page.locator('.br-card', { hasText: 'sale un trozo' }).click(); await expect(page.locator('.br-detalle')).toContainText('solo sale el trozo'); await page.keyboard.press('f'); expect(hay()).toHaveLength(1); // no se puede marcar lo que sobra
      await page.getByRole('button', { name: 'Ver el trozo elegido' }).click(); await page.getByRole('button', { name: 'Cambiar el trozo' }).click(); await page.getByLabel('Se puede acortar').check(); await ini.focus(); await page.keyboard.press('ArrowRight'); await page.getByRole('button', { name: 'Guardar el trozo' }).click(); await expect(page.locator('.br-detalle')).toContainText('se puede acortar'); expect(hay()).toHaveLength(1); expect(hay()[0]).toMatchObject({ de: 1.2, acorta: true });
      await page.getByRole('button', { name: 'Quitar el trozo' }).click(); await expect(page.locator('.br-card', { hasText: 'trozo elegido' })).toHaveCount(0); expect(hay()).toHaveLength(0);
      await page.locator('.br-grupo', { hasText: 'Todos' }).click(); await card.click(); await page.keyboard.press('i'); await expect(page.locator('.br-recorte')).toBeVisible(); await page.waitForTimeout(400); // que acabe de colocarse en su sitio
      await ir(5); await page.locator('.br-mandos input').focus(); await page.keyboard.press('i'); await ir(12); await page.keyboard.press('o'); await expect(page.locator('.br-recorte .br-info')).toContainText('de 0:05,0 a 0:12,0'); // parado y moviendo la barra
      await page.keyboard.press('Escape'); await expect(page.locator('.br-recorte')).toHaveCount(0);
    } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); borrar(o); }
  });
  test('la voz en off de un short suelto se lee encima de los planos y avisa de un audio nuevo', async ({ page }) => {
    const o = nueva(); o.brutos = path.join(o.canal, 'Shorts', 'Cuánto pesa'); fs.mkdirSync(o.brutos, { recursive: true }); fs.writeFileSync(path.join(o.brutos, 'Trozo1.m4a'), 'AUDIO');
    try { await abrir(page, o); await expect(page.locator('.br-off')).toContainText('Trozo1.m4a · nuevo'); await expect(page.locator('.br-aviso')).toContainText('Hay un audio nuevo de voz en off'); }
    finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); borrar(o); }
  });
  test('sin guion da la frase para Claude; con guion se elige el arranque y se quitan tramos; un vídeo sin separar lo ofrece', async ({ page }) => {
    const o = nueva();
    try {
      const { id } = await abrir(page, o); await page.locator('#br-tab-guion').click(); await expect(page.locator('.br-frase')).toContainText('propónme tres ganchos');
      // Claude lo escribe por su cuenta: la pantalla se entera sola
      G.guardar(o.app, id, { ganchos: ['Duda', 'Llegada'].map((titulo, i) => ({ titulo, porque: 'Porque sí', tramos: [i ? { clip: '103', frase: 'Ahí está la laguna' } : { clip: '101', frase: 'voy a poder llegar arriba hoy', encima: '102@0', rotulo: '¿Llego?' }] })), bloques: [{ titulo: 'Subida', tramos: [{ clip: '102', de: 0, a: 4, transicion: 'fundido' }] }] });
      await expect(page.locator('.br-gancho')).toHaveCount(2, { timeout: 9000 }); await expect(page.locator('.br-gancho').first()).toContainText('¿Llego?');
      await page.locator('.br-gancho').nth(1).getByRole('button', { name: 'Elegir' }).click(); await expect(page.locator('.br-gancho').nth(1)).toHaveAttribute('aria-pressed', 'true'); expect(B.leer(o.app, id).guion.elegido).toBe('B');
      await page.locator('.br-bloque').getByRole('button', { name: 'Quitar' }).click(); await expect(page.locator('.br-tramo.fuera')).toHaveCount(1); expect(B.leer(o.app, id).guion.bloques[0].tramos[0].fuera).toBe(true);
      await page.locator('.br-video select').selectOption('2026-12 Otra'); await expect(page.getByRole('button', { name: 'Separar los brutos' })).toBeVisible(); await expect(page.locator('.br-vacio')).toContainText('7 vídeos sin separar');
    } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); borrar(o); }
  });
});

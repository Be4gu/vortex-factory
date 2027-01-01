// Conector de Claude (conector/server/index.js): herramientas de escenas y de la biblioteca, sin navegador.
// Trabaja sobre una carpeta temporal (BEAGU_STUDIO_DIR), nunca sobre la app de verdad.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { test, expect } = require('@playwright/test');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1'; // al importarlo aquí no se pone a escuchar por stdio
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-conector-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
const C = () => require(SERVER);
const ICONO = { viewBox: '0 0 24 24', trazos: [{ d: 'M3 20 L12 4 L21 20 Z' }] };

test('crear_elemento guarda iconos y grupos, listar_elementos los enseña y borrar_elemento los quita', () => {
  const c = C();
  expect(c.callTool('listar_elementos')).toContain('vacía');
  expect(c.callTool('crear_elemento', { tipo: 'icono', nombre: 'Tienda de campaña', icono: ICONO })).toContain('Guardado en la biblioteca: «Tienda de campaña» (icono, id "tienda-de-campana")');
  expect(c.callTool('crear_elemento', { tipo: 'grupo', nombre: 'Rótulo', capas: [{ type: 'sticker', icon: 'tienda-de-campana' }, { type: 'text', text: 'HOLA' }] })).toContain('(grupo, id "rotulo")');
  // mismo nombre = se sustituye
  expect(c.callTool('crear_elemento', { tipo: 'icono', nombre: 'tienda de campaña', icono: ICONO })).toMatch(/^Actualizado/);
  const idx = JSON.parse(fs.readFileSync(path.join(dir, 'app', 'biblioteca', 'index.json'), 'utf8'));
  expect(idx.items.map(i => i.id).sort()).toEqual(['rotulo', 'tienda-de-campana']);
  expect(typeof idx.version).toBe('number');
  const lista = c.callTool('listar_elementos');
  expect(lista).toContain('{"type":"sticker","icon":"tienda-de-campana"');
  expect(lista).toContain('{"type":"elemento","nombre":"rotulo"');
  const guia = c.callTool('guia_beagu_studio');
  expect(guia).toContain('rotulo (grupo)'); expect(guia).toContain('tienda-de-campana (icono)');
  c.callTool('borrar_elemento', { nombre: 'Rótulo' });
  expect(fs.existsSync(path.join(dir, 'app', 'biblioteca', 'rotulo.json'))).toBe(false);
  expect(c.callTool('listar_elementos')).not.toContain('rotulo');
});

test('formas: una sola capa de tipo shape, y las escenas solo pueden usar formas que existen', () => {
  const c = C();
  const r = c.callTool('crear_elemento', { tipo: 'forma', nombre: 'Subrayado doble', forma: { viewBox: '0 0 400 60', trazos: [{ d: 'M5 20 Q200 5 395 18' }, { d: 'M60 48 Q210 36 360 45' }] } });
  expect(r).toContain('(forma, id "subrayado-doble")');
  expect(r).toContain('menú Forma');
  expect(r).toContain('{"type":"shape","shape":"subrayado-doble"');
  expect(c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'shape', shape: 'subrayado-doble', inAnim: 'draw' }, { type: 'shape', shape: 'ring' }] } })).toContain('Hecho');
  expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'shape', shape: 'garabato' }] } })).toThrow('la forma «garabato» no existe');
  expect(() => c.callTool('crear_elemento', { tipo: 'forma', nombre: 'Ring', forma: { trazos: ['M0 0 L1 1'] } })).toThrow('ya es una forma de la app');
  expect(c.callTool('guia_beagu_studio', { seccion: 'biblioteca' })).toContain('Nunca lo imites con muchas capas pequeñas');
});

test('crear_elemento rechaza lo que la app no podría usar', () => {
  const c = C();
  expect(() => c.callTool('crear_elemento', { tipo: 'icono', nombre: 'Rodilla', icono: ICONO })).toThrow('ya es un icono de la app');
  expect(() => c.callTool('crear_elemento', { tipo: 'icono', nombre: 'Malo', icono: { trazos: [{ d: '<script>' }] } })).toThrow('solo admite comandos de ruta SVG');
  expect(() => c.callTool('crear_elemento', { tipo: 'grupo', nombre: 'Vacío', capas: [] })).toThrow('al menos una capa');
  expect(() => c.callTool('crear_elemento', { tipo: 'grupo', nombre: 'Con icono raro', capas: [{ type: 'sticker', icon: 'no-existe' }] })).toThrow('el icono «no-existe» no existe');
  expect(() => c.callTool('crear_elemento', { tipo: 'video', nombre: 'X' })).toThrow('"icono", "forma" o "grupo"');
});

test('las escenas pueden usar elementos de la biblioteca y se avisa si no existen', () => {
  const c = C();
  c.callTool('crear_elemento', { tipo: 'grupo', nombre: 'Solo animación', para: 'animacion', capas: [{ type: 'text', text: 'HOLA' }] });
  expect(c.callTool('crear_animacion', { nombre: 'Prueba', escena: { layers: [{ type: 'elemento', nombre: 'solo-animacion', start: 1 }] } })).toContain('Hecho: «Prueba»');
  expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena: { layers: [{ type: 'elemento', nombre: 'solo-animacion' }] } })).toThrow('solo para animaciones');
  expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'elemento', nombre: 'nada' }] } })).toThrow('no hay ningún grupo «nada»');
  // el contrato de inbox/ no cambia: { id, tipo, nombre, creado, escena } y el índice
  const inbox = path.join(dir, 'app', 'inbox'), idx = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(inbox, idx.items[0].file), 'utf8'));
  expect(Object.keys(data)).toEqual(['id', 'tipo', 'nombre', 'creado', 'escena']);
  expect(data.tipo).toBe('animacion');
});

test('MCP por stdio: se llama Beagu Studio y ofrece sus herramientas', async () => {
  const { BEAGU_CONECTOR_PRUEBAS, ...env } = process.env; // como lo lanza Claude Desktop: sin la variable de las pruebas
  const p = spawn(process.execPath, [SERVER], { env: { ...env, BEAGU_STUDIO_DIR: dir } });
  const lines = [];
  p.stdout.on('data', d => lines.push(...d.toString().split('\n').filter(Boolean)));
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  await expect.poll(() => lines.length).toBe(2);
  p.stdin.end();
  const [init, list] = lines.map(l => JSON.parse(l));
  expect(init.result.serverInfo.name).toBe('beagu-studio');
  expect(list.result.tools.map(t => t.name)).toEqual(['guia_beagu_studio', 'crear_animacion', 'crear_miniatura', 'exportar_miniatura', 'editar_animacion', 'subtitular_pista', 'crear_elemento', 'ver_escena', 'listar_proyectos', 'leer_proyecto', 'ver_proyecto', 'explorar_videos', 'ordenar_carpetas', 'borrar_proyecto', 'listar_elementos', 'analizar_video', 'transcribir_medio', 'buscar_en_transcripciones', 'guardar_publicacion', 'guardar_srt', 'ver_short', 'montar_short', 'crear_short_proyecto', 'sacar_fotogramas', 'leer_gpx', 'borrar_elemento', 'kit_de_marca', 'km_altitud', 'carpeta_video', 'limpiar_tomas', 'exportar_animacion', 'transcribir_carpeta', 'separar_brutos', 'leer_brutos', 'guion_de_montaje', 'revisar_video']);
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
  expect(manifest.display_name).toBe('Beagu Studio');
  expect(manifest.tools.map(t => t.name)).toEqual(list.result.tools.map(t => t.name));
});

test('proyectos: borrar_proyecto deja una orden en la bandeja y listar_proyectos lee la lista que publica la app', () => {
  const c = C();
  expect(c.callTool('listar_proyectos')).toContain('Todavía no hay lista');
  expect(c.callTool('borrar_proyecto', { nombre: 'Prueba' })).toContain('borrará «Prueba» (animacion)');
  const inbox = path.join(dir, 'app', 'inbox'), idx = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8'));
  expect(JSON.parse(fs.readFileSync(path.join(inbox, idx.items[0].file), 'utf8'))).toMatchObject({ tipo: 'borrar', nombre: 'Prueba', modulo: 'animacion' });
  fs.writeFileSync(path.join(inbox, 'proyectos.json'), JSON.stringify({ actualizado: '2026-10-26T10:00:00Z', proyectos: [
    { tipo: 'animacion', nombre: 'Ruta', deClaude: true, actualizado: '2026-10-26T09:00:00Z' }, { tipo: 'miniatura', nombre: 'Mía', deClaude: false, actualizado: '2026-10-25T09:00:00Z' }] }));
  const t = c.callTool('listar_proyectos');
  expect(t).toContain('«Ruta» (animacion, creada por Claude');
  expect(t).toContain('Miniaturas (1):\n- «Mía» (miniatura;');
});

test('ver_escena devuelve una imagen pintada con el motor de la app (navegador sin ventana)', async () => {
  // con el navegador del sistema (Brave, Chrome o Edge), como en Claude Desktop; si no hay ninguno, se salta
  test.skip(!C().findBrowser(), 'No hay Brave, Chrome ni Edge instalados');
  process.env.BEAGU_STUDIO_DIR = path.join(__dirname, '..', '..'); // la app compilada de verdad (npm test compila antes)
  try {
    const c = C();
    const r = await c.callTool('ver_escena', { escena: { bg: 'solido', bgColor: '#000000', dur: 3, layers: [{ type: 'shape', shape: 'rect', x: 960, y: 540, w: 1920, h: 1080, fill: '#FF0000', inAnim: 'fade', inDur: 1 }] }, tiempos: [0, 2] });
    const img = r.content.find(x => x.type === 'image');
    expect(img.mimeType).toBe('image/jpeg');
    const buf = Buffer.from(img.data, 'base64');
    expect(buf.subarray(0, 2).toString('hex')).toBe('ffd8'); // JPEG
    expect(buf.length).toBeGreaterThan(5000);
    expect(r.content.find(x => x.type === 'text').text).toContain('1 capas, 3 s');
    await expect(c.callTool('ver_escena', { escena: { layers: [{ type: 'shape', shape: 'garabato' }] } })).rejects.toThrow('la forma «garabato» no existe');
  } finally { /* nada que limpiar */ }
});

test('avisos: lo que la app ignoraría se dice en la respuesta (sin impedir crearlo)', () => {
  const c = C();
  const r = c.callTool('crear_animacion', { nombre: 'X', escena: { fondo: 'azul', layers: [
    { type: 'text', text: 'HOLA', grosor: 3, inAnim: 'aparecer', fill: 'rojo' }, { type: 'shape', shape: 'rect', w: 100, h: 50 }] } });
  expect(r).toContain('Hecho: «X»');
  expect(r).toContain('escena: «fondo» no existe en una animación');
  expect(r).toContain('Capa 0 (text): «grosor» no existe en una capa text');
  expect(r).toContain('Capa 0 (text): «inAnim»: "aparecer" no vale');
  expect(r).toContain('Capa 0 (text): «fill»: "rojo" no es un color');
  expect(r).not.toContain('Capa 1');
  // en una miniatura no hay tiempos
  expect(c.callTool('crear_miniatura', { nombre: 'M', escena: { layers: [{ type: 'text', text: 'A', start: 1 }] } })).toContain('(en miniaturas no hay tiempos)');
  // trazos: ahusado como lista o {inicio, fin} vale; un campo inventado avisa
  const f = c.callTool('crear_elemento', { tipo: 'forma', nombre: 'Pincel', forma: { viewBox: '0 0 100 20', trazos: [{ d: 'M0 10 L100 10', ahusado: [0.9, 2, 4.6, 0] }, { d: 'M0 15 L100 15', ahusado: { inicio: 1, fin: 3 }, color: '#fff' }] } });
  expect(f).toContain('Trazo 1: «color» no existe');
  expect(f).not.toContain('Trazo 0');
  expect(c.callTool('crear_elemento', { tipo: 'icono', nombre: 'Ic', icono: { trazos: [{ d: 'M0 0 L1 1', ahusado: [1, 2] }] } })).toContain('en un icono (solo en formas)');
});

test('guía corta: un resumen por defecto y el detalle por secciones', () => {
  const c = C();
  const r = c.callTool('guia_beagu_studio', {});
  expect(r.split(/\s+/).length).toBeLessThan(400);
  expect(r).toContain('editar_animacion');
  expect(c.callTool('guia_beagu_studio', { seccion: 'timeline' })).toContain('"points"');
  expect(c.callTool('guia_beagu_studio', { seccion: 'editar' })).toContain('"eliminar":true');
  expect(c.callTool('guia_beagu_studio', { seccion: 'nada' })).toContain('No hay sección «nada»');
  const todo = c.callTool('guia_beagu_studio', { seccion: 'todo' });
  for (const s of ['## Escena de animación', '## Coordenadas', '## Macro: línea de tiempo', '## Estilo del canal', '## Biblioteca', '## Editar', '## Shorts']) expect(todo).toContain(s);
});

test('editar_animacion: deja una orden «editar», comprueba las capas con la lista y no toca proyectos hechos a mano', () => {
  const c = C(), inbox = path.join(dir, 'app', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'proyectos.json'), JSON.stringify({ proyectos: [
    { tipo: 'animacion', nombre: 'Ruta', deClaude: true, dur: 6, capas: [{ i: 0, tipo: 'text', nombre: 'TÍTULO', start: 0, end: 6 }, { i: 1, tipo: 'shape', nombre: 'Rectángulo' }, { i: 2, tipo: 'shape', nombre: 'Rectángulo' }] },
    { tipo: 'animacion', nombre: 'Mía', deClaude: false }] }));
  expect(c.callTool('listar_proyectos')).toContain('0 text «TÍTULO» 0–6 s');
  const r = c.callTool('editar_animacion', { nombre: 'Ruta', escena: { dur: 8 }, capas: [{ capa: 'título', start: 1, tamaño: 3 }, { capa: 'Rectángulo', fill: '#FF0000' }, { capa: 'Nada', start: 1 }] });
  expect(r).toContain('Orden enviada: la app editará «Ruta»');
  expect(r).toContain('capas[0] (text): «tamaño» no existe');
  expect(r).toContain('hay 2 capas «Rectángulo»: se cambian todas');
  expect(r).toContain('no hay ninguna capa «Nada»');
  const idx = JSON.parse(fs.readFileSync(path.join(inbox, 'index.json'), 'utf8'));
  expect(JSON.parse(fs.readFileSync(path.join(inbox, idx.items[0].file), 'utf8'))).toMatchObject({ tipo: 'editar', nombre: 'Ruta', modulo: 'animacion', cambios: { escena: { dur: 8 }, capas: [{ capa: 'título', start: 1 }, {}, {}] } });
  // O.9 (F-30): un proyecto hecho a mano ya no se rechaza: se avisa de la copia de seguridad previa y la orden lleva aMano
  expect(c.callTool('editar_animacion', { nombre: 'Mía', escena: { dur: 3 } })).toContain('la hizo Ana a mano: la app guardará antes una copia de seguridad');
  expect(() => c.callTool('editar_animacion', { nombre: 'Ruta' })).toThrow('No hay nada que cambiar');
});

test('I2.3 · fases y tabla en conector: permitidas en crear_animacion, rechazadas en crear_miniatura', () => {
  const c = C();
  const rFases = c.callTool('crear_animacion', {
    nombre: 'Prueba Fases',
    escena: {
      layers: [
        { type: 'fases', title: 'PREPARACIÓN', phases: [{ name: 'Fase 1', start: 0.5 }, { name: 'Fase 2', start: 2 }] },
      ],
    },
  });
  expect(rFases).toContain('Hecho: «Prueba Fases»');

  const rTabla = c.callTool('crear_animacion', {
    nombre: 'Prueba Tabla',
    escena: {
      layers: [
        { type: 'tabla', title: 'COMPARATIVA', rows: [{ name: 'Sentadilla', a: 100, b: 90, start: 1 }] },
      ],
    },
  });
  expect(rTabla).toContain('Hecho: «Prueba Tabla»');

  expect(() => c.callTool('crear_miniatura', {
    nombre: 'Miniatura Fases',
    escena: { layers: [{ type: 'fases' }] },
  })).toThrow('«fases» solo existe en animaciones');

  expect(() => c.callTool('crear_miniatura', {
    nombre: 'Miniatura Tabla',
    escena: { layers: [{ type: 'tabla' }] },
  })).toThrow('«tabla» solo existe en animaciones');
});

/* Mejora V.3 S0 · shorts: perfil de plataforma, márgenes simétricos y estilo de subtítulos (sin vídeos reales: solo el .ass) */
const PALABRAS = [{ w: 'hola', frase: 0, s: 0, e: 0.5 }, { w: 'mundo', frase: 0, s: 0.5, e: 1 }];
const estiloS = ass => ass.match(/^Style: S,(.*)$/m)[1].split(',');
test('S0 · plataforma: youtube por defecto con su perfil, y una desconocida da error claro', async () => {
  const c = C(), y = c.shortProfile(), a = c.shortProfile('YouTube');
  expect(y).toMatchObject({ nombre: 'youtube', arriba: 0.15, abajo: 0.15, derecha: 0.14, derechaDesde: 0.5, fgTop: 288, subBottom: 1632 });
  expect(a).toEqual(y);
  expect(c.shortProfile('tiktok')).toMatchObject({ arriba: 0.12, abajo: 0.25, derecha: 0.18 });
  expect(() => c.shortProfile('vimeo')).toThrow('«plataforma» "vimeo" no existe: usa youtube, tiktok, instagram');
  await expect((async () => c.callTool('ver_short', { guion: { plataforma: 'vimeo', video: 'x.mp4', tramos: [{ desde: 0, hasta: 5 }] } }))()).rejects.toThrow('«plataforma» "vimeo" no existe');
  const g = c.callTool('guia_beagu_studio', { seccion: 'shorts' });
  for (const t of ['"plataforma"', 'subtitulos_estilo', 'no vuelvas a revisar fotogramas', 'revisa como mucho una hoja por short']) expect(g).toContain(t);
});

test('S0 · el .ass sale centrado: MarginL == MarginR en los subtítulos y los rótulos, y sin contorno por defecto', () => {
  const c = C();
  for (const plat of ['youtube', 'tiktok', 'instagram']) {
    const ass = c.buildAss(PALABRAS, { prof: c.shortProfile(plat), textos: [{ texto: 'HOLA', s: 0, e: 1, x: 0.5, y: 0.2, size: 84, fill: '#FFFFFF', alinear: 'centro', borde: null, caja: null }] });
    const f = estiloS(ass); // Format: …, Outline(16), Shadow(17), Alignment(18), MarginL(19), MarginR(20), MarginV(21)
    expect(f[18]).toBe(f[19]);
    expect(+f[18]).toBeGreaterThan(0);
    expect(f[15]).toBe('0'); expect(+f[16]).toBeGreaterThan(0);
    expect(ass).toContain('{\\an5\\pos(540,');
    expect(ass).toContain('\\an8\\pos(540,384)');
    for (const l of ass.match(/^Style: [TC],.*$/gm)) { const q = l.split(','); expect(q[19]).toBe('0'); expect(q[20]).toBe('0'); }
  }
  // en youtube la columna de botones solo ocupa la mitad de abajo: los subtítulos de abajo se estrechan por igual (161 px a cada lado)
  expect(estiloS(c.buildAss(PALABRAS, { prof: c.shortProfile('youtube') }))[19]).toBe('161');
  // un subtítulo alto (encima de la columna) no se estrecha
  const alto = c.parseSubEstilo({ posicion: 0.2 }, c.shortProfile('youtube'));
  expect(estiloS(c.buildAss(PALABRAS, { prof: c.shortProfile('youtube'), estilo: alto }))[19]).toBe('60');
});

test('S0 · subtitulos_estilo: borde 0, caja, resaltado, posición y valores no válidos', () => {
  const c = C(), prof = c.shortProfile('youtube'), avisos = [];
  const e = c.parseSubEstilo({ tamano: 90, relleno: '#00FF00', borde: 0, sombra: 2, resaltado: 'caja', color_resaltado: '#FF0000', posicion: 0.7 }, prof, { avisos });
  expect(e).toMatchObject({ tamano: 90, relleno: '#00FF00', borde: 0, sombra: 2, resaltado: 'caja', posicion: 0.7 });
  expect(avisos).toEqual([]);
  const ass = c.buildAss(PALABRAS, { prof, estilo: e });
  const f = estiloS(ass);
  expect(f[1]).toBe('90'); expect(f[15]).toBe('0'); expect(f[16]).toBe('2'); expect(f[14]).toBe('1');
  expect(ass).toContain('\\an5\\pos(540,1344)');
  expect(ass).toContain('\\3c&H000000FF&\\bord14'); // la palabra que suena, enmarcada en rojo
  // con caja de fondo: BorderStyle 3 y sin sombra
  const caja = c.parseSubEstilo({ caja: '#000000', resaltado: 'ninguno' }, prof);
  const ass2 = c.buildAss(PALABRAS, { prof, estilo: caja }), f2 = estiloS(ass2);
  expect(f2[14]).toBe('3'); expect(f2[16]).toBe('0'); expect(ass2).not.toMatch(/Dialogue: 0.*\\c&H/);
  // por defecto: sin contorno
  expect(c.parseSubEstilo(null, prof)).toMatchObject({ borde: 0, sombra: 5, caja: null, resaltado: 'color', tamano: 104, relleno: '#FFFFFF' });
  // valores malos: avisos y se usan los de por defecto; una posición que invade la zona de abajo se corrige
  const av = [];
  const m = c.parseSubEstilo({ relleno: 'blanco', resaltado: 'brillo', posicion: 0.99 }, prof, { avisos: av });
  expect(m.relleno).toBe('#FFFFFF'); expect(m.resaltado).toBe('color'); expect(m.posicion).toBeLessThan(0.99);
  expect(av.join('\n')).toContain('no es un color'); expect(av.join('\n')).toContain('no vale'); expect(av.join('\n')).toContain('invade');
});

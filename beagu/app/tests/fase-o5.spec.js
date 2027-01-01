// Fase O.5 (conector 3.12.0): rutas GPS (F-20). Lector compartido servidor/gpx.cjs, herramienta leer_gpx y capa macro {"type":"ruta"}.
// GPX y TCX mínimos escritos aquí.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
const C = () => require(SERVER);
const gpx = require('../servidor/gpx.cjs');
const leer = f => fs.readFileSync(f, 'utf8');

/** GPX sintético: sube 0,01° de latitud (≈1112 m) con altitud 1000 → 1100 m, con un ±0,8 m de ruido por encima, y baja la mitad; con pulso */
function gpxMinimo(n = 60) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1), lat = 40 + 0.01 * f, ele = 1000 + 100 * f + (i % 2 ? .8 : -.8), hr = 100 + Math.round(60 * f);
    pts.push(`<trkpt lat="${lat}" lon="-3.9"><ele>${ele}</ele><time>${new Date(Date.UTC(2026, 10, 3, 9, 0, i * 30)).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  return `<?xml version="1.0"?><gpx version="1.1" creator="prueba"><trk><trkseg>${pts.join('')}</trkseg></trk></gpx>`;
}
const tcxMinimo = () => `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity><Lap><Track>${[0, 1, 2, 3].map(i => `<Trackpoint><Time>2026-11-03T09:00:0${i}Z</Time><Position><LatitudeDegrees>${40 + i * 0.001}</LatitudeDegrees><LongitudeDegrees>-3.9</LongitudeDegrees></Position><AltitudeMeters>${1000 + i * 10}</AltitudeMeters><HeartRateBpm><Value>${120 + i}</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-fo5-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

test('gpx.cjs: distancia, desnivel sin ruido, tiempos, ritmo y pulso de un GPX mínimo', () => {
  const r = gpx.leerRuta(gpxMinimo()), x = r.resumen;
  expect(r.formato).toBe('gpx');
  expect(x.distanciaM).toBeGreaterThan(1100); expect(x.distanciaM).toBeLessThan(1125); // 0,01° de latitud ≈ 1112 m
  expect(x.desnivelPos).toBeGreaterThan(80); expect(x.desnivelPos).toBeLessThan(110); // +100 m reales, sin sumar el ruido de ±0,8 m
  expect(x.desnivelNeg).toBeLessThan(5);
  expect(x.altMin).toBeGreaterThan(998); expect(x.altMax).toBeLessThan(1102);
  expect(x.duracionS).toBe(59 * 30); expect(x.movimientoS).toBe(59 * 30); // 18,8 m cada 30 s: más de 0,3 m/s
  expect(x.ritmoMinKm).toBeGreaterThan(25); expect(x.ritmoMinKm).toBeLessThan(28); // 1,77 h por 1,1 km... ≈ 26,5 min/km
  expect(x.fcMedia).toBeGreaterThan(125); expect(x.fcMedia).toBeLessThan(135); expect(x.fcMax).toBe(160);
  expect(r.perfil).toHaveLength(200); expect(r.subida).toHaveLength(200);
  expect(r.subida[199]).toBeCloseTo(x.desnivelPos, -1);
  expect(r.puntos.length).toBeLessThanOrEqual(400); expect(r.puntos[0]).toHaveLength(4);
});

test('gpx.cjs: simplifica a unos 400 puntos y una pausa larga no cuenta como movimiento; TCX y errores', () => {
  const n = 3000, pts = [];
  for (let i = 0; i < n; i++) { // zigzag suave de 3000 puntos, con una pausa de 1 h en medio
    const t = Date.UTC(2026, 10, 3, 9, 0, i * 5) + (i >= 1500 ? 3600000 : 0);
    pts.push(`<trkpt lat="${40 + i * 3e-5}" lon="${-3.9 + 4e-4 * Math.sin(i / 120)}"><ele>${1200 + 50 * Math.sin(i / 300)}</ele><time>${new Date(t).toISOString()}</time></trkpt>`);
  }
  const r = gpx.leerRuta(`<gpx><trk><trkseg>${pts.join('')}</trkseg></trk></gpx>`);
  expect(r.puntos.length).toBeLessThanOrEqual(400); expect(r.puntos.length).toBeGreaterThan(30);
  expect(r.resumen.puntosOriginales).toBe(n); expect(r.resumen.fcMedia).toBeUndefined();
  expect(r.resumen.duracionS).toBeGreaterThan(3600 + 14000); expect(r.resumen.movimientoS).toBeLessThan(r.resumen.duracionS - 3500);
  const t = gpx.leerRuta(tcxMinimo());
  expect(t.formato).toBe('tcx'); expect(t.resumen.distanciaM).toBeGreaterThan(330); expect(t.resumen.distanciaM).toBeLessThan(340);
  expect(t.resumen.desnivelPos).toBeLessThanOrEqual(30); expect(t.resumen.fcMax).toBe(123);
  expect(() => gpx.leerRuta('<gpx></gpx>')).toThrow(/al menos 2 puntos/);
  expect(() => gpx.leerRuta(path.join(dir, 'no-existe.gpx'))).toThrow(/No existe/);
});

test('conector 3.12.0: versión, leer_gpx en TOOLS y manifest, y guía corta de menos de 400 palabras', () => {
  const c = C(), manifest = JSON.parse(leer(path.join(__dirname, '..', 'conector', 'manifest.json')));
  expect(manifest.version).toBe('3.25.0'); expect(leer(SERVER)).toContain("const VERSION = '3.25.0'");
  expect(c.TOOLS.map(t => t.name)).toContain('leer_gpx'); expect(manifest.tools.map(t => t.name)).toContain('leer_gpx');
  const t = c.TOOLS.find(x => x.name === 'leer_gpx'); expect(Object.keys(t.inputSchema.properties)).toEqual(['ruta']); expect(t.inputSchema.required).toEqual(['ruta']);
  const resumen = c.callTool('guia_beagu_studio', {});
  expect(resumen).toContain('leer_gpx'); expect(resumen.split(/\s+/).length).toBeLessThan(400);
  const tl = c.callTool('guia_beagu_studio', { seccion: 'timeline' });
  expect(tl).toContain('"type":"ruta"'); expect(tl).toContain('perfil'); expect(tl).toContain('contadores');
});

test('leer_gpx: resumen sin los miles de puntos y errores claros', () => {
  const c = C(), f = path.join(dir, 'ruta.gpx'); fs.writeFileSync(f, gpxMinimo());
  const txt = c.callTool('leer_gpx', { ruta: f });
  expect(txt).toContain('1,1'); expect(txt).toContain('Altitud'); expect(txt).toContain('Frecuencia cardíaca: media'); expect(txt).toContain('"desnivelPos"');
  expect(txt).not.toContain('"puntos"'); expect(txt.length).toBeLessThan(2000);
  expect(() => c.callTool('leer_gpx', {})).toThrow(/Falta «ruta»/);
  expect(() => c.callTool('leer_gpx', { ruta: path.join(dir, 'no.gpx') })).toThrow(/No existe/);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x'); expect(() => c.callTool('leer_gpx', { ruta: path.join(dir, 'a.txt') })).toThrow(/no es un \.gpx/);
});

test('crear_animacion con {"type":"ruta","gpx"}: el conector mete los puntos en la capa; validación y editar_animacion', () => {
  const c = C(), f = path.join(dir, 'ruta.gpx'); fs.writeFileSync(f, gpxMinimo());
  // validación
  expect(c.checkLayers([{ type: 'ruta' }], { motion: true, items: [] }).join(' ')).toContain('necesita «gpx»');
  expect(c.checkLayers([{ type: 'ruta', gpx: f }], { motion: false, items: [] }).join(' ')).toContain('solo existe en animaciones');
  expect(c.checkLayers([{ type: 'ruta', gpx: f }], { motion: true, items: [] })).toEqual([]);
  const er = []; c.prepararRutas([{ type: 'ruta', gpx: path.join(dir, 'no.gpx') }], er); expect(er[0]).toContain('No existe');
  // de punta a punta
  const r = c.callTool('crear_animacion', { nombre: 'Ruta de prueba', escena: { dur: 12, layers: [{ type: 'ruta', gpx: f, title: 'Mi ruta' }] } });
  expect(String(r.content ? r.content[0].text : r)).toContain('Hecho');
  const inbox = path.join(dir, 'app', 'inbox'), lee = () => fs.readdirSync(inbox).filter(n => n !== 'index.json' && n.endsWith('.json')).map(n => JSON.parse(leer(path.join(inbox, n))));
  const L = lee()[0].escena.layers[0];
  expect(L.type).toBe('ruta'); expect(L.puntos.length).toBeGreaterThan(2); expect(L.alt).toHaveLength(200); expect(L.sub).toHaveLength(200); expect(L.datos.km).toBeGreaterThan(1);
  // editar_animacion: capa nueva
  c.callTool('editar_animacion', { nombre: 'Ruta de prueba', nuevas: [{ type: 'ruta', gpx: f, x: 500 }] });
  const ed = lee().find(d => d.tipo === 'editar'); expect(ed.cambios.nuevas[0].puntos.length).toBeGreaterThan(2);
  // una ruta que no existe no deja escribir nada
  expect(() => c.callTool('crear_animacion', { nombre: 'Mala', escena: { layers: [{ type: 'ruta', gpx: path.join(dir, 'no.gpx') }] } })).toThrow(/No existe/);
});

test('macro ruta en la app: trazado que se dibuja, punto con claves, perfil que se rellena y contadores sincronizados', async ({ page }) => {
  await abrirApp(page);
  const r = gpx.leerRuta(gpxMinimo());
  const out = await page.evaluate(async d => {
    const { normalizeScene, applyEdits } = await import('/src/model/scene.js');
    const doc = normalizeScene({ dur: 12, layers: [{ type: 'ruta', title: 'Mi ruta', start: 1, duration: 8, x: 600, y: 500, w: 800, h: 700, ...d }] }, 'motion');
    const sin = normalizeScene({ dur: 12, layers: [{ type: 'ruta', gpx: 'x.gpx' }] }, 'motion');
    const ed = applyEdits(normalizeScene({ dur: 12, layers: [{ type: 'text', text: 'Hola' }] }, 'motion'), { nuevas: [{ type: 'ruta', ...d }] }, 'motion');
    const nuevas = ed.doc.layers.filter(L => L.shape === 'ruta').length;
    return { layers: doc.layers.map(L => ({ type: L.type, name: L.name, shape: L.shape, inAnim: L.inAnim, inDur: L.inDur, start: L.start, end: L.end, x: L.x, y: L.y, w: L.w, h: L.h, pts: L.pts && L.pts.length, area: L.area, keys: L.keys && { x: L.keys.x.length, x0: L.keys.x[0], xN: L.keys.x[L.keys.x.length - 1], y0: L.keys.y[0], yN: L.keys.y[L.keys.y.length - 1] }, counter: L.counter, cfrom: L.cfrom, cto: L.cto, cdur: L.cdur, cease: L.cease, text: L.text })), dur: doc.dur, vacias: sin.layers.length, nuevas };
  }, { puntos: r.puntos, alt: r.perfil, sub: r.subida, datos: r.resumen });
  const por = n => out.layers.find(L => L.name === n), todas = p => out.layers.filter(L => (L.name || '').startsWith(p));
  const tr = por('Trazado');
  expect(tr).toMatchObject({ type: 'shape', shape: 'ruta', inAnim: 'draw', inDur: 8, start: 1 });
  expect(tr.pts).toBe(r.puntos.length);
  expect(tr.w).toBeLessThanOrEqual(800 + 1); expect(tr.h).toBeLessThanOrEqual(700 + 1); expect(Math.max(tr.w / 800, tr.h / 700)).toBeCloseTo(1, 1); // encajado en el rectángulo
  expect(tr.x).toBe(600); expect(tr.y).toBe(500);
  const p = por('Punto');
  expect(p.keys.x).toBeGreaterThan(50); expect(p.keys.x0.t).toBeCloseTo(1, 3); expect(p.keys.xN.t).toBeCloseTo(9, 3);
  expect(p.keys.y0.v).toBeGreaterThan(p.keys.yN.v); // la ruta sube hacia el norte: y baja en pantalla
  expect(Math.abs(p.keys.x0.v - tr.x)).toBeLessThan(2); // empieza en el primer punto (la ruta de prueba es una recta vertical)
  const perfil = por('Perfil de altitud'); expect(perfil).toMatchObject({ shape: 'ruta', area: true, inAnim: 'wipe', inDur: 8, pts: 200 });
  const km = por('Contador km'); expect(km).toMatchObject({ counter: true, cfrom: 0, cdur: 8, cease: 'inout', start: 1 }); expect(km.cto).toBeCloseTo(r.resumen.km, 2);
  const des = todas('Contador desnivel'); expect(des.length).toBeGreaterThan(5);
  expect(des[0].cfrom).toBe(0); expect(des[des.length - 1].cto).toBe(r.resumen.desnivelPos);
  for (let i = 1; i < des.length; i++) { expect(des[i].start).toBeCloseTo(des[i - 1].start + des[i - 1].cdur, 2); expect(des[i].cfrom).toBeCloseTo(des[i - 1].cto, 1); } // tramos seguidos, sin saltos
  expect(por('Título').text).toBe('Mi ruta');
  expect(out.nuevas).toBe(2); // editar_animacion: la ruta como capa nueva (trazado y perfil)
  expect(out.vacias).toBe(0); // sin puntos (la app no lee archivos): no inventa nada
});

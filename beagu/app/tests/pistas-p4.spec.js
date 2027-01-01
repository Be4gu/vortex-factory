// Pistas P4: el conector admite «pista» (V1, V2… / A1…) por capa en crear_animacion y editar_animacion, y la guía lo explica.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { abrirApp } = require('./app');

const SERVER = path.join(__dirname, '..', 'conector', 'server', 'index.js');
process.env.BEAGU_CONECTOR_PRUEBAS = '1';
let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-conector-'));
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'app', 'index.html'), '');
  process.env.BEAGU_STUDIO_DIR = dir;
});
test.afterEach(() => { delete process.env.BEAGU_STUDIO_DIR; fs.rmSync(dir, { recursive: true, force: true }); });
const C = () => require(SERVER);

test('conector: la versión del manifest y del servidor coinciden y la guía explica las pistas', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'conector', 'manifest.json'), 'utf8'));
  expect(manifest.version).toBe('3.25.0');
  expect(fs.readFileSync(SERVER, 'utf8')).toContain("const VERSION = '3.25.0'");
  const g = C().callTool('guia_beagu_studio', { seccion: 'capas' });
  expect(g).toContain('## Pistas'); expect(g).toContain('"pista":"V2"'); expect(g).toContain('V1 es la de abajo');
});

test('conector: crear_animacion y editar_animacion aceptan «pista» y rechazan las que no valen', () => {
  const c = C();
  const ok = c.callTool('crear_animacion', { nombre: 'Pistas', escena: { layers: [{ type: 'text', text: 'A', pista: 'V2', start: 0, end: 3 }, { type: 'text', text: 'B', pista: 'v2', start: 3, end: 6 }] } });
  expect(ok).toContain('Hecho'); expect(ok).not.toMatch(/pista.*no existe/i);
  expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'text', text: 'A', pista: 'X9' }] } })).toThrow('«pista» debe ser «V1»');
  expect(() => c.callTool('crear_animacion', { nombre: 'X', escena: { layers: [{ type: 'text', text: 'A', pista: 'A1' }] } })).toThrow('«pista» debe ser «V1»'); // el audio no se crea desde aquí
  expect(() => c.callTool('crear_miniatura', { nombre: 'X', escena: { layers: [{ type: 'text', text: 'A', pista: 'V1' }] } })).toThrow('solo existe en animaciones');
  expect(() => c.callTool('editar_animacion', { nombre: 'Pistas', capas: [{ capa: 0, pista: 'Z1' }] })).toThrow('«pista» debe ser');
  expect(c.callTool('editar_animacion', { nombre: 'Pistas', capas: [{ capa: 0, pista: 'A2' }, { capa: 1, pista: 'V3' }], nuevas: [{ type: 'text', text: 'C', pista: 'V1' }] })).toContain('Orden enviada');
});

test('app: pista por capa al crear y al editar; sin pista rige la regla de migración; los solapes no se pierden', async ({ page }) => {
  await abrirApp(page, 'motion');
  const r = await page.evaluate(async () => {
    const { normalizeScene } = window.__CS, { applyEdits } = await import('/src/model/scene.js');
    const nombre = (d, L) => d.tracks.find(t => t.id === L.track).name;
    const e = normalizeScene({ dur: 10, layers: [
      { type: 'text', text: 'A', pista: 'V2', start: 0, end: 3 }, { type: 'text', text: 'B', pista: 'V2', start: 3, end: 6 },   // seguidos en V2
      { type: 'text', text: 'C', pista: 'V2', start: 2, end: 4 },                                                              // se solapa en V2: pasa a su propia pista
      { type: 'text', text: 'D', start: 0, end: 5 }, { type: 'shape', shape: 'rect', pista: 'A1', start: 0, end: 5 }] }, 'motion'); // una forma no va en una pista de audio: pista propia
    const crear = e.layers.map(L => L.text || L.shape).map((n, i) => [n, nombre(e, e.layers[i]), e.layers[i].pista === undefined]);
    // editar: B pasa a V1 (libre), D a V2 (se solapa con A en 0–3: D pasa a una pista nueva y se avisa), y una capa nueva en V1 a continuación de B
    const ed = applyEdits(e, { capas: [{ capa: 'B', pista: 'V1' }, { capa: 'D', pista: 'V2' }], nuevas: [{ type: 'text', text: 'N', pista: 'V1', start: 6, end: 8 }] }, 'motion');
    const L = t => ed.doc.layers.find(l => l.text === t);
    const aud = applyEdits({ ...e, layers: [...e.layers, { id: 'au', type: 'audio', name: 'voz', src: 'm', from: 0, start: 0, end: 4 }] }, { capas: [{ capa: 'voz', pista: 'A2' }] }, 'motion');
    return { crear, B: nombre(ed.doc, L('B')), D: nombre(ed.doc, L('D')), N: nombre(ed.doc, L('N')), avisos: ed.avisos, sinCampo: ed.doc.layers.every(l => l.pista === undefined), aud: aud.doc.tracks.filter(t => t.kind === 'audio').map(t => t.name) };
  });
  expect(r.crear.map(x => x[1])).toEqual(['V2', 'V2', 'V5', 'V3', 'V4']); // C (solapa con A en V2) se aparta a una pista nueva al final; D y la forma, una propia cada una
  expect(r.crear.every(x => x[2])).toBe(true); // el campo temporal «pista» no queda en el documento
  expect(r.B).toBe('V1'); expect(r.N).toBe('V1');
  expect(r.D).not.toBe('V2'); expect(r.avisos.some(a => a.includes('se solapa'))).toBe(true);
  expect(r.sinCampo).toBe(true);
  expect(r.aud).toEqual(['A1', 'A2']); // un audio se puede mover a otra pista de audio (se crea A2)
});

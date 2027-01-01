// Con la app o los vídeos en una carpeta con tildes o eñes (C:\Users\José): OpenCV y whisper.cpp no abren esas rutas, así que se les dan de otra manera.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sinTildes } = require('../servidor/sintildes.cjs');
const APP = path.join(__dirname, '..');
let dir; test.beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beagu-tildes-')); }); test.afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

test('con rutas normales no cambia nada; con una eñe, se llega por un enlace y al quitarlo lo de detrás sigue ahí', () => {
  const W = path.join(dir, 'Iñaki', 'whisper'), tmp = path.join(dir, 'Iñaki', 'tmp'); fs.mkdirSync(W, { recursive: true }); fs.mkdirSync(tmp); fs.writeFileSync(path.join(W, 'm.bin'), 'modelo');
  expect(sinTildes('C:\\t', 'C:\\w', ['-m', 'C:\\w\\m.bin'], 'C:\\e')).toMatchObject({ args: ['-m', 'C:\\w\\m.bin'], cwd: 'C:\\e' });
  const o = sinTildes(tmp, W, ['-m', path.join(W, 'm.bin'), '-f', path.join(tmp, 'a.wav'), '-l', 'es']); expect(o).toMatchObject({ args: ['-m', 'w/m.bin', '-f', 'a.wav', '-l', 'es'], cwd: tmp });
  expect(fs.readFileSync(path.join(tmp, 'w', 'm.bin'), 'utf8')).toBe('modelo'); o.limpia(); expect(fs.existsSync(path.join(tmp, 'w'))).toBe(false); expect(fs.readFileSync(path.join(W, 'm.bin'), 'utf8')).toBe('modelo');
});
test('los programas de Python abren el modelo y las fotos de una carpeta con tildes', async () => {
  const B = require('../servidor/brutos.cjs'), d = await B.detector(APP); test.skip(!d, 'Falta Python con OpenCV o el modelo de caras'); const c = path.join(dir, 'José'), fotos = path.join(c, 'fotos'); fs.mkdirSync(fotos, { recursive: true });
  const modelo = path.join(c, 'yunet.onnx'); fs.copyFileSync(d.modelo, modelo); const py = (args, o) => spawnSync(d.exe, [...d.pre, ...args], { encoding: 'utf8', ...o });
  const h = py(['-c', "import cv2, numpy as np, sys\nfor n in (1, 2): cv2.imencode('.jpg', np.full((270, 480, 3), 90, np.uint8))[1].tofile(sys.argv[1] + '\\\\%05d.jpg' % n)", fotos]); expect(h.stderr).toBe('');
  const p = py([path.join(APP, 'servidor', 'planos.py'), modelo, path.join(c, 'min')], { input: JSON.stringify({ id: 'x', dir: fotos, t: [0, 1] }) + '\n' }); expect(p.status, p.stderr).toBe(0); expect(JSON.parse(p.stdout)).toMatchObject({ id: 'x', luz: [90, 90] }); expect(fs.existsSync(path.join(c, 'min', 'x'))).toBe(true);
  const s = py([path.join(APP, 'conector', 'server', 'sujeto.py'), fotos, modelo]); expect(s.status, s.stderr).toBe(0); expect(JSON.parse(s.stdout).frames).toHaveLength(2);
  for (const [f, a] of [['caras.py', [modelo, fotos, '00001.jpg']], ['revisar.py', ['caras', modelo, fotos, '00001.jpg']]]) { const r = py([path.join(APP, 'servidor', f), ...a]); expect(r.status, f + r.stderr).toBe(0); }
});

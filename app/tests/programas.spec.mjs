// Los programas que no van en el instalador: se bajan, se comprueba que son los buenos y se dejan en su sitio. Aquí son de mentira y los da un servidor local.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { test, expect } from './base.mjs';
import { dondeBeagu } from '../servidor/beagu.mjs';

const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), REAL = path.join(dondeBeagu(), 'servidor');
test.skip(!fs.existsSync(TAR) || !fs.existsSync(path.join(REAL, 'whisper.cjs')), 'Hace falta Windows y Beagu Studio');
test.use({ avisaProgramas: true });
const huella = b => crypto.createHash('sha256').update(b).digest('hex');
/** un servidor con esos archivos. `corta`: el primero se queda a medias la primera vez */
async function sirve(archivos, { corta = '' } = {}) {
  const pedidos = []; let cortado = false;
  const s = http.createServer((q, r) => {
    const n = decodeURIComponent(q.url.slice(1)), b = archivos[n]; pedidos.push(`${n} ${q.headers.range || ''}`.trim()); if (!b) { r.writeHead(404); return r.end(); }
    const de = +(/bytes=(\d+)-/.exec(q.headers.range || '')?.[1] || 0), t = b.subarray(de); r.writeHead(de ? 206 : 200, { 'content-length': t.length });
    if (n === corta && !cortado) { cortado = true; r.write(t.subarray(0, t.length >> 1)); return setTimeout(() => r.destroy(), 150); } r.end(t);
  });
  await new Promise(si => s.listen(0, '127.0.0.1', si)); return { pedidos, url: n => `http://127.0.0.1:${s.address().port}/${n}`, cierra: () => s.close() };
}
/** Beagu Studio de mentira, con los buscadores de verdad y sin nada instalado */
function prepara(mundo) { mundo.ponBeagu(); for (const f of ['whisper.cjs', 'sintildes.cjs', 'ffmpeg.cjs', 'ajustes.cjs']) fs.copyFileSync(path.join(REAL, f), path.join(mundo.beagu, 'servidor', f)); }
function zip(mundo, nombre, dentro) { const d = path.join(mundo.raiz, 'zip-' + nombre), f = path.join(mundo.raiz, nombre); for (const [n, t] of Object.entries(dentro)) { fs.mkdirSync(path.dirname(path.join(d, n)), { recursive: true }); fs.writeFileSync(path.join(d, n), t); } spawnSync(TAR, ['--format=zip', '-cf', f, '-C', d, '.']); return fs.readFileSync(f); }
const nada = m => ({ PATH: path.join(m.raiz, 'vacio'), LOCALAPPDATA: path.join(m.raiz, 'vacio'), ProgramFiles: path.join(m.raiz, 'vacio'), BEAGU_WHISPER_DIR: '', VORTEX_GRAFICA: '0' });

test('si falta alguno lo dice, lo baja, sigue donde se cortó y lo deja en su sitio', async ({ mundo, page }) => {
  prepara(mundo); const modelo = Buffer.alloc(11e6, 7), voz = Buffer.alloc(6e5, 3), w = zip(mundo, 'w.zip', { 'Release/whisper-cli.exe': 'x' }), hecho = path.join(mundo.raiz, 'vc-hecho'), vc = Buffer.from(`require('node:fs').writeFileSync(${JSON.stringify(hecho)}, 'si')`);
  const S = await sirve({ 'ggml-small.bin': modelo, 'voz.bin': voz, 'w.zip': w, 'vc.js': vc }, { corta: 'ggml-small.bin' }), f = path.join(mundo.raiz, 'piezas.json'), P = (n, b) => ({ url: S.url(n), bytes: b.length, sha: huella(b) });
  fs.writeFileSync(f, JSON.stringify({ ligero: P('ggml-small.bin', modelo), voz: { ...P('voz.bin', voz) }, whisper: P('w.zip', w), windows: { ...P('vc.js', vc), firma: '' } }));
  const { url } = await mundo.arranca({ ...nada(mundo), VORTEX_PIEZAS: f, VORTEX_SIN_VC: '1', VORTEX_SIN_VC_HECHO: hecho }); await page.goto(url); const v = page.getByRole('dialog', { name: 'Programas que usa' }), t = v.getByRole('listitem').filter({ hasText: 'Transcripción' });
  await expect(v).toBeVisible(); await expect(v.getByRole('listitem').filter({ hasText: 'Motor de vídeo' }).getByRole('button', { name: /Preparar/ })).toBeVisible(); await expect(v).toContainText('Windows te pedirá permiso');
  await t.getByRole('button', { name: /Preparar/ }).click(); await expect(t.getByRole('alert')).toContainText('sigue donde estaba', { timeout: 15000 }); // se ha cortado
  await t.getByRole('button', { name: /Preparar/ }).click(); await expect(t.getByText('Listo', { exact: true })).toBeVisible({ timeout: 15000 });
  const W = path.join(mundo.beagu, 'herramientas', 'whisper'); expect(fs.readFileSync(path.join(W, 'ggml-small.bin')).equals(modelo)).toBe(true); expect(fs.existsSync(path.join(W, 'cpu', 'Release', 'whisper-cli.exe'))).toBe(true); expect(fs.existsSync(path.join(W, 'voz.bin'))).toBe(true); expect(fs.existsSync(hecho)).toBe(true);
  expect(S.pedidos.filter(p => p.startsWith('ggml')).at(-1)).toMatch(/bytes=\d{6,}-/); expect(fs.readdirSync(path.join(mundo.beagu, 'herramientas', 'descargas'))).toEqual([]); S.cierra();
  await v.getByRole('button', { name: 'Seguir sin esperar' }).click(); await page.reload(); await expect(page.locator('.tarjeta')).toHaveCount(5); await expect(v).toHaveCount(0); await expect(page.getByRole('button', { name: 'Faltan programas' })).toBeVisible(); // ya no insiste, pero se ve
});
test('si no es el archivo oficial, lo borra y no lo usa', async ({ mundo }) => {
  prepara(mundo); const malo = Buffer.alloc(5e5, 1), S = await sirve({ 'm.bin': malo }), f = path.join(mundo.raiz, 'piezas.json'); fs.writeFileSync(f, JSON.stringify(Object.fromEntries(['whisper', 'voz', 'ligero'].map(k => [k, { url: S.url('m.bin'), bytes: malo.length, sha: 'a'.repeat(64) }]))));
  const { url } = await mundo.arranca({ ...nada(mundo), VORTEX_PIEZAS: f, VORTEX_SIN_VC: '0' }), api = (r, o) => fetch(url + 'api/' + r, o).then(x => x.json()), de = async () => (await api('programas')).lista.find(p => p.id === 'escuchar');
  await api('programas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lista: [{ id: 'escuchar' }] }) }); await expect.poll(async () => (await de()).mal, { timeout: 15000 }).toContain('no es el archivo oficial');
  expect(fs.readdirSync(path.join(mundo.beagu, 'herramientas'), { recursive: true }).filter(x => /\.(bin|part)$/.test(x))).toEqual([]); S.cierra();
  expect(await fetch(url + 'api/programas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lista: [{ id: '../x' }] }) }).then(r => r.status)).toBe(400);
});
test('una clave de API solo se usa si lo dice en «Ajustes»', async ({ mundo }) => {
  const f = path.join(mundo.datos, 'canales.json'), pide = async (url, mundo) => { await fetch(url + 'api/charla/prueba/ideas/habla', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: 'Hola' }) }); await expect.poll(() => mundo.llamadas().length).toBeGreaterThan(0); return mundo.llamadas().at(-1); };
  const sin = await mundo.arranca({ ANTHROPIC_API_KEY: 'de-mentira' }); expect((await pide(sin.url, mundo)).claves).not.toContain('ANTHROPIC_API_KEY'); sin.proceso.kill(); fs.rmSync(path.join(mundo.raiz, 'llamadas.jsonl'));
  fs.writeFileSync(f, JSON.stringify([{ ...JSON.parse(fs.readFileSync(f, 'utf8'))[0], clave: true }])); const con = await mundo.arranca({ ANTHROPIC_API_KEY: 'de-mentira' }); expect((await pide(con.url, mundo)).claves).toContain('ANTHROPIC_API_KEY');
});

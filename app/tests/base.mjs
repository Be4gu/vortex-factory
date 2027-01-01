// Cada prueba arranca su propia pizarra, con notas y datos de mentira en una carpeta temporal.
import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP = path.resolve(import.meta.dirname, '..');
const NOTAS = {
  'Canal.md': '---\ntipo: canal\nactualizado: 2026-12-20\n---\n\n# Canal\n\nVlogs de **naturaleza** y [[Pesca|pesca]].\n',
  'Datos/Largos.md': '---\r\ntipo: estadisticas\r\nactualizado: 2026-12-20\r\n---\r\n\r\n# Largos\r\n\r\nLa montaña funciona.\r\n\r\n| Vídeo | Vistas |\r\n| --- | --- |\r\n| [[Mal\\|La Maliciosa]] | 540 |\r\n',
  'Recetas/Guion a mi manera.md': '---\ntipo: receta\n---\n\n# Guion\n\nFrases clave, no texto literal.\n',
  'Recetas/Espectador impaciente.md': '---\ntipo: receta\n---\n\n# Espectador\n\nDi dónde te irías.\n',
  'Recetas/Ideas de shorts.md': '---\ntipo: receta\n---\n\n# Ideas de shorts\n\nDi a quién se lo mandarías.\n',
  'Recetas/Guion de short.md': '---\ntipo: receta\n---\n\n# Guion de short\n\nDe 3 a 6 tomas en vertical.\n',
  'Mi equipo y mis sitios.md': '---\ntipo: equipo\nactualizado: 2025-01-01\n---\n\n# Mi equipo\n\nBotas de Decathlon, `[__ €]`.\n',
  'Recetas/Ideas.md': '---\ntipo: receta\n---\n\n# Ideas\n\n1. Cada idea se apoya en un dato.\n',
  'Ideas/Ocho ideas.md': '---\ntipo: ideas\n---\n\n# Ideas\n\n- [ ] Pendiente\n\n<img src=x onerror="window.colado=1"><script>window.colado=1</script>\n\n[malo](javascript:window.colado=1) y [bueno](https://example.com/a)\n',
};
/** la pizarra de ideas con la que empiezan las pruebas */
const IDEAS = { version: 1, tarjetas: [
  { id: 'canal', clase: 'material', x: 0, y: 0, w: 320, nota: 'Canal.md' }, { id: 'largos', clase: 'material', x: 0, y: 300, w: 320, nota: 'Datos/Largos.md' },
  { id: 'receta', clase: 'receta', x: 500, y: 0, w: 320, nota: 'Recetas/Ideas.md' }, { id: 'enc', clase: 'encargo', x: 500, y: 330, w: 320, titulo: 'Dame 8 ideas', texto: '- En enero' },
  { id: 'res-1', clase: 'resultado', x: 1000, y: 0, w: 500, nota: 'Ideas/Ocho ideas.md', estado: 'espera', encargo: 'enc', ideas: [{ titulo: 'La Pedriza', estado: 'espera' }, { titulo: 'Ropa', estado: 'ok' }, { titulo: 'Bici', estado: 'no' }] },
], flechas: [['canal', 'enc'], ['receta', 'enc']], vista: null };

const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
/** una salida de tres brutos: uno a cámara, uno sin voz y otro con algo privado */
const plano = (corto, de, a, tipo, frases, mas) => ({ id: `${corto}@${de * 10}`, clip: `VID_${corto}.mp4`, corto, de, a, tipo, camara: 'fijo', mini: 0, frases: (frases || []).map(texto => ({ texto })), ...mas });
const PLANOS = [plano('101', 0, 12, 'camara', ['No sé si voy a poder llegar arriba.']), plano('101', 12, 30, 'camara', ['Me jodería darme la vuelta.', 'Vamos a ello.'], { fav: true }), plano('102', 0, 20, 'fijo'), plano('103', 0, 15, 'voz', ['Por fin hemos llegado a la laguna.']), plano('103', 15, 25, 'voz', ['Me ha escrito mi hermana por WhatsApp.'], { privado: ['mensajería o teléfono'] })];

export const test = base.extend({
  /** en el Beagu Studio de mentira no hay programas: sin esto, la ventana que los ofrece se abriría encima de todo */
  avisaProgramas: [false, { option: true }],
  context: async ({ context, avisaProgramas }, use) => { if (!avisaProgramas) await context.addInitScript(() => localStorage.setItem('programas-visto', '1')); await use(context); },
  mundo: async ({}, use) => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'pizarra-')), notas = path.join(raiz, 'Vault', 'Canal'), datos = path.join(raiz, 'datos'), procesos = [];
    fs.mkdirSync(path.join(raiz, 'Vault', '.obsidian'), { recursive: true }); for (const [f, t] of Object.entries(NOTAS)) { fs.mkdirSync(path.dirname(path.join(notas, f)), { recursive: true }); fs.writeFileSync(path.join(notas, f), t); }
    fs.mkdirSync(path.join(raiz, 'scripts')); fs.mkdirSync(path.join(datos, 'prueba'), { recursive: true }); fs.writeFileSync(path.join(datos, 'prueba', 'ideas.json'), JSON.stringify(IDEAS)); fs.writeFileSync(path.join(datos, 'canales.json'), JSON.stringify([{ id: 'prueba', nombre: 'Canal de prueba', notas, videos: path.join(raiz, 'disco') }]));
    for (const d of ['2026-03 Portugal/01 Brutos/dia 1', '2026-03 Portugal/03 Final', '_Recursos']) fs.mkdirSync(path.join(raiz, 'disco', d), { recursive: true }); fs.writeFileSync(path.join(raiz, 'disco', '2026-03 Portugal/01 Brutos/dia 1/a.mp4'), 'x');
    const beagu = path.join(raiz, 'Beagu');
    const m = {
      beagu, enBeagu: () => Object.fromEntries((fs.existsSync(path.join(beagu, 'medios')) ? fs.readdirSync(path.join(beagu, 'medios'), { recursive: true, withFileTypes: true }) : []).filter(d => d.isFile()).map(d => [path.relative(beagu, path.join(d.parentPath, d.name)).replaceAll('\\', '/'), fs.readFileSync(path.join(d.parentPath, d.name), 'latin1')])),
      ponBeagu: () => fs.cpSync(path.join(APP, 'tests', 'beagu-falso'), beagu, { recursive: true }),
      /** deja los brutos de un vídeo separados y escuchados en el Beagu Studio de mentira */
      graba: (nombre, { planos = PLANOS, sinTranscribir = [], carpeta = path.join(raiz, 'disco', nombre, '01 Brutos'), audios } = {}) => {
        if (!fs.existsSync(beagu)) m.ponBeagu(); const id = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), d = path.join(beagu, 'medios', 'brutos', id), cortos = [...new Set(planos.map(p => p.corto))]; fs.mkdirSync(carpeta, { recursive: true }); fs.rmSync(path.join(carpeta, 'dia 1'), { recursive: true, force: true });
        const clips = cortos.map(corto => { fs.writeFileSync(path.join(carpeta, `VID_${corto}.mp4`), 'x'); const min = `medios/brutos/${id}/min/VID_${corto}.mp4/`; fs.mkdirSync(path.join(beagu, min), { recursive: true }); fs.writeFileSync(path.join(beagu, min, '0.jpg'), JPG); return { nombre: `VID_${corto}.mp4`, corto, hora: '10:00', fecha: '2026-11-03', dur: Math.max(...planos.filter(p => p.corto === corto).map(p => p.a)), w: 1920, h: 1080, min }; });
        fs.writeFileSync(path.join(d, 'medidas.json'), JSON.stringify({ nombre, carpeta, clips, planos, sinTranscribir, audios })); return d; // «sello» mira también la fecha de este archivo
      },
      raiz, disco: path.join(raiz, 'disco'), notas, datos,
      modo: m => fs.writeFileSync(path.join(raiz, 'modo'), m), llamadas: () => { try { return fs.readFileSync(path.join(raiz, 'llamadas.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } },
      charla: () => JSON.parse(fs.readFileSync(path.join(datos, 'prueba', 'ideas.charla.json'), 'utf8')),
      nota: f => fs.readFileSync(path.join(notas, f), 'utf8'), escribe: (f, t) => fs.writeFileSync(path.join(notas, f), t),
      guardada: (id = 'ideas') => JSON.parse(fs.readFileSync(path.join(datos, 'prueba', `${id}.json`), 'utf8')),
      foto: () => Object.fromEntries(fs.readdirSync(notas, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => [path.relative(notas, path.join(d.parentPath, d.name)).replaceAll('\\', '/'), fs.readFileSync(path.join(d.parentPath, d.name), 'utf8')])),
      arranca: (env = {}) => new Promise((si, no) => {
        const p = spawn(process.execPath, [path.join(APP, 'servidor.mjs')], { env: { ...process.env, PIZARRA_DATOS: datos, PIZARRA_PUERTO: '0', PIZARRA_SIN_VENTANA: '1', PIZARRA_DIST: 'dist-pruebas', PIZARRA_CLAUDE: path.join(APP, 'tests', 'claude-falso.mjs'), PIZARRA_PRUEBA: raiz, PIZARRA_DISCO_CADA: '500', PIZARRA_BEAGU: beagu, PIZARRA_BEAGU_PUERTO: '1', PIZARRA_RESOLVE: '', BEAGU_DAVINCI_SCRIPTS: path.join(raiz, 'scripts'), ANTHROPIC_API_KEY: 'no-se-debe-usar', ...env } }); procesos.push(p); let s = '';
        p.stdout.on('data', d => { s += d; const u = /http:\/\/\S+/.exec(s); if (u) si({ url: u[0], proceso: p }); }); p.stderr.on('data', d => { s += d; }); p.on('exit', c => no(new Error(`salió con ${c}: ${s}`)));
      }),
    };
    await use(m);
    await Promise.all(procesos.map(p => p.exitCode !== null || p.signalCode ? null : new Promise(r => { p.on('exit', r); p.kill(); })));
    fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 5 });
  },
  pizarra: async ({ mundo, page }, use) => {
    const fallos = []; page.on('pageerror', e => fallos.push(e.message));
    const { url } = await mundo.arranca(); await page.goto(url); await expect(page.locator('.tarjeta')).toHaveCount(5); await expect(page.locator('.guardado')).toHaveText('Guardado');
    await use({ url, t: id => page.locator(`.tarjeta[data-id="${id}"]`) });
    expect(fallos).toEqual([]);
  },
});
export { expect };
export async function arrastra(page, de, a) {
  const c = async o => { if (Array.isArray(o)) return o; const b = await o.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = await c(de), [u, v] = await c(a);
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 4 }); await page.mouse.move(u, v, { steps: 4 }); await page.mouse.up();
}

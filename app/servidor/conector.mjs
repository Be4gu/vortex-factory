// Llama a una herramienta del conector de Beagu Studio (la misma que usa Claude en su app) en un programa aparte.
// Los borradores van a la carpeta que se le diga: con BEAGU_SHORTS_DIR no toca las del canal.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { Fallo } from './notas.mjs';

/** Cierra un programa y los que haya abierto él (ffmpeg, Python…). */
export function mata(p) { if (!p || p.exitCode !== null || p.signalCode) return; if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else p.kill('SIGKILL'); }

/** -> { fin: Promise<{ texto, imagenes: [{ tipo, datos }] }>, para() } */
export function pideConector({ app, videos, shorts, que, args, tope = 6 * 60000 }) {
  const f = path.join(app, 'conector', 'server', 'index.js'); if (!fs.existsSync(f)) throw new Fallo(404, 'No encuentro lo que monta los vídeos en Beagu Studio.');
  const p = spawn(process.execPath, [f], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, BEAGU_STUDIO_DIR: path.dirname(app), BEAGU_CANAL_DIR: videos, BEAGU_VIDEOS_DIR: videos, ...(shorts ? { BEAGU_SHORTS_DIR: shorts } : {}) } });
  let corte = null; const corta = e => { if (!corte) { corte = e; mata(p); } }, alSalir = () => mata(p); process.once('exit', alSalir);
  const fin = new Promise((si, no) => {
    const reloj = setTimeout(() => corta(new Fallo(504, 'Beagu Studio tarda demasiado en montarlo y lo he parado. Prueba otra vez.')), tope); let resto = '', mal = '', hecho = false;
    const acaba = (f, v) => { if (hecho) return; hecho = true; clearTimeout(reloj); process.off('exit', alSalir); f(v); mata(p); };
    const manda = o => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
    p.stdin.on('error', () => {}); p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { mal = (mal + d).slice(-1500); });
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => {
      resto += d; const l = resto.split('\n'); resto = l.pop();
      for (const x of l) {
        let m; try { m = JSON.parse(x); } catch { continue; }
        if (m.id === 1) manda({ id: 2, method: 'tools/call', params: { name: que, arguments: args } });
        else if (m.id === 2) {
          const c = m.result?.content || [], texto = c.filter(i => i.type === 'text').map(i => i.text).join('\n');
          if (m.error || m.result?.isError) { console.error(new Date().toISOString(), `Beagu Studio (${que}):`, (m.error?.message || texto).slice(0, 800)); acaba(no, Object.assign(new Fallo(502, 'Beagu Studio no ha podido montarlo.'), { motivo: m.error?.message || texto })); }
          else acaba(si, { texto, imagenes: c.filter(i => i.type === 'image').map(i => ({ tipo: i.mimeType, datos: i.data })) });
        }
      }
    });
    p.on('error', e => acaba(no, new Fallo(502, 'No he podido arrancar Beagu Studio para montarlo: ' + e.message)));
    p.on('close', () => { if (!corte && mal) console.error(new Date().toISOString(), `Beagu Studio (${que}):`, mal.trim()); acaba(no, corte || new Fallo(502, 'Beagu Studio se ha cerrado antes de terminar.')); });
    manda({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'pizarra', version: '1' } } });
  });
  return { fin, para: () => corta(new Fallo(499, 'Parado')) };
}

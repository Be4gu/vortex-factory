// Vortex Factory: la pizarra y Beagu Studio en una sola app (docs/adr/0004). Un servidor, una dirección y una ventana.
// La dirección es la de Beagu Studio, porque el navegador guarda los proyectos y las fotos por dirección: con otra, no saldrían. La pizarra va en /pizarra/.
// Cada parte sigue con su código y se puede arrancar sola (así van las pruebas).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const E = process.env, PUERTO = Number(E.VORTEX_PUERTO || 47615), DE_PRUEBA = E.VORTEX_PUERTO !== undefined, URL_APP = `http://localhost:${PUERTO}/`, INICIO = URL_APP + '#pizarra';
E.VORTEX = '1'; E.PIZARRA_BEAGU_PUERTO = String(PUERTO); E.BEAGU_PUERTO = String(PUERTO);
const AVISO = `<!doctype html><html lang="es"><meta charset="utf-8"><title>Vortex Factory</title><style>body{font:16px/1.5 "Segoe UI",system-ui,sans-serif;background:#0c1012;color:#e7eef0;display:grid;place-items:center;height:100vh;margin:0}main{max-width:46ch;padding:24px}h1{font-size:22px}</style>
<main><h1>Beagu Studio ya estaba abierto</h1><p>Cierra su ventana y la pequeña ventana negra que tiene minimizada en la barra de tareas. En cuanto la cierres, esto sigue solo.</p></main>
<script>setInterval(async()=>{if(await fetch('/listo').then(r=>r.json()).catch(()=>false))location.href='${INICIO}'},700)</script></html>`;
const espera = ms => new Promise(r => setTimeout(r, ms)), pregunta = (ruta, metodo = 'GET', puerto = PUERTO) => fetch(`http://127.0.0.1:${puerto}${ruta}`, { method: metodo, signal: AbortSignal.timeout(3000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);

const P = await import('./servidor.mjs'), app = P.beagu.app(P.canales[0]), suyo = path.join(app, 'servidor.mjs');
if (!fs.existsSync(suyo)) { console.log('No encuentro Beagu Studio: abro solo la pizarra.'); await P.sola(); } else { apunta(); await junta(); }

/** deja dicho dónde está Beagu Studio, y esta app, para el conector de Claude y el icono de antes, que van aparte */
function apunta() { if (DE_PRUEBA && !E.VORTEX_APUNTA) return; const f = path.join(E.USERPROFILE || '', '.vortex-factory.json'), t = JSON.stringify({ beagu: app, vortex: path.join(import.meta.dirname, 'vortex.mjs') }, null, 2) + '\n'; try { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== t) fs.writeFileSync(f, t); } catch (e) { console.error('No he podido apuntar dónde está Beagu Studio:', e.message); } }
/** cambia cuando se mejora cualquiera de las dos partes */
function version() {
  const l = [suyo, path.join(app, 'dist', 'index.html'), path.join(import.meta.dirname, 'vortex.mjs')]; try { for (const f of fs.readdirSync(path.join(app, 'servidor'))) l.push(path.join(app, 'servidor', f)); } catch { /* sin carpeta */ }
  return String(Math.max(Number(P.VERSION) || 0, ...l.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } })));
}
async function junta() {
  const VERSION = E.PIZARRA_VERSION || version(); E.BEAGU_VORTEX = VERSION; const B = await import(pathToFileURL(suyo).href);
  if (!B.alRecibir) { console.log('Este Beagu Studio es de antes de la unión: abro solo la pizarra.'); return P.sola(); }
  const json = (res, o, codigo = 200) => { res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  const libre = () => !P.trabajando() && !B.trabajando();
  const recibe = (req, res) => {
    const u = req.url;
    if (u === '/pizarra') { res.writeHead(302, { location: '/pizarra/' }); return res.end(); }
    if (u.startsWith('/pizarra/')) { req.url = u.slice('/pizarra'.length); return P.atiende(req, res); }
    if (u === '/api/vortex') { P.despierta(); return P.permitido(req) ? json(res, { app: 'vortex', version: VERSION, ventanas: P.abiertas() }) : json(res, {}, 403); }
    if (u === '/api/vortex/relevo' && req.method === 'POST') { // deja paso a una versión más nueva, si no hay nada a medias
      if (!P.permitido(req)) return json(res, {}, 403); if (!libre()) return json(res, { sale: false }); setTimeout(() => P.cierra(), 100); return json(res, { sale: true });
    }
    return B.alRecibir(req, res);
  };
  const crea = () => { const s = http.createServer(recibe); s.requestTimeout = 0; s.timeout = 0; s.keepAliveTimeout = 5000; return s; }; // subir un vídeo grande puede tardar
  /** en este ordenador y nada más: IPv4 y, si hay, IPv6. -> false si el puerto está ocupado */
  const escucha = () => new Promise((si, no) => { const s = crea(); s.once('error', e => (e.code === 'EADDRINUSE' || e.code === 'EACCES' ? si(false) : no(e))); s.listen(PUERTO, '127.0.0.1', () => { const v6 = crea(); v6.on('error', () => {}); v6.listen(PUERTO, '::1'); si(true); }); });
  const empieza = () => {
    P.prepara(PUERTO, { version: VERSION, base: '/pizarra', otros: B.trabajando });
    process.on('uncaughtException', e => console.error('Error:', e?.stack || e)); process.on('unhandledRejection', e => console.error('Error:', e?.stack || e)); // un fallo suelto no tira la app
    console.log('Vortex Factory en ' + INICIO);
  };
  if (!DE_PRUEBA) for (let p = 47640; p < 47650; p++) if ((await pregunta('/api/hola', 'GET', p))?.app === 'pizarra') await pregunta('/api/relevo', 'POST', p); // una pizarra de antes, sola: que no haya dos con los mismos datos
  if (await escucha()) { empieza(); return P.ventana(INICIO); }
  const otra = await pregunta('/api/vortex');
  if (otra?.app === 'vortex') {
    if (otra.version !== VERSION && (await pregunta('/api/vortex/relevo', 'POST'))?.sale) for (let i = 0; i < 60; i++) { await espera(100); if (await escucha()) { empieza(); for (let k = 0; k < 80 && otra.ventanas && !P.abiertas(); k++) await espera(100); return P.abiertas() ? undefined : P.ventana(INICIO); } } // la ventana que ya estaba vuelve sola
    P.ventana(INICIO); await espera(500); process.exit(0);
  }
  // lo ocupa un Beagu Studio de antes de la unión, abierto solo: se explica, y en cuanto se cierre se abre todo
  let listo = false; const aviso = http.createServer((req, res) => { if (req.url === '/listo') return json(res, listo); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(AVISO); }); await new Promise(r => aviso.listen(0, '127.0.0.1', r));
  const sitio = `http://127.0.0.1:${aviso.address().port}/`; console.log('El puerto está ocupado: espero en ' + sitio); P.ventana(sitio);
  for (let i = 0; i < 600; i++) { await espera(1000); if (await escucha()) { empieza(); listo = true; await espera(5000); aviso.close(); return; } } process.exit(1);
}

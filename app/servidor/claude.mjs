// Lanza el Claude Code del usuario, con su suscripción, solo para leer la carpeta del canal y buscar en internet.
// No tiene con qué escribir, borrar ni ejecutar nada: las notas las crea la pizarra.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Fallo } from './notas.mjs';
import { conAutor } from './autor.mjs';
import { mata as cierra } from './conector.mjs';

const HERRAMIENTAS = 'Read,Glob,Grep,WebSearch,WebFetch', TOPE = 15 * 60000;
let clave = false;
/** `si`: quien la usa ha dicho en «Ajustes» que paga por uso con su clave de API. Si no, nunca se gasta de una clave aunque la haya */
export function ponClave(si) { clave = si === true; }
export const hayClaude = () => { try { return !!programa(); } catch { return false; } };
function programa() {
  const f = process.env.PIZARRA_CLAUDE; if (f) return /\.mjs$/.test(f) ? [process.execPath, [f]] : [f, []];
  const c = [path.join(process.env.USERPROFILE || '', '.local', 'bin', 'claude.exe'), ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map(d => path.join(d, 'claude.exe'))].find(x => fs.existsSync(x));
  if (!c) throw new Fallo(500, 'No encuentro Claude Code en este ordenador. Hay que instalarlo para usar el chat.');
  return [c, []];
}
/** Sin ajustes de otra sesión y, si no lo ha pedido, sin claves de pago por uso: siempre la suscripción. */
function entorno() {
  const e = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k) || (clave && /^ANTHROPIC_(API_KEY|BASE_URL)$/i.test(k))));
  return { ...e, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
}
export const hora = s => new Date(s * 1000).toLocaleString('es-ES', { hour: '2-digit', minute: '2-digit', ...(s * 1000 - Date.now() > 20 * 3600e3 ? { weekday: 'long', day: 'numeric' } : {}) });
function explica(texto, limite) {
  if (/not logged in|\/login|authentication|oauth|401/i.test(texto)) return 'Claude no tiene tu sesión iniciada. Vuelve a iniciar sesión en Claude Code y prueba otra vez.';
  if (limite?.status === 'rejected' || /usage limit|limit reached|hit your .*limit|rate.?limit|429/i.test(texto)) return `Has llegado al límite de tu plan de Claude.${limite?.resetsAt ? ` Podrás seguir: ${hora(limite.resetsAt)}.` : ' Prueba más tarde.'}`;
  if (/connection|network|ENOTFOUND|ECONN|ETIMEDOUT|fetch failed|unable to connect/i.test(texto)) return 'No he podido conectar con Claude. Mira si tienes internet y prueba otra vez.';
  if (/overloaded|529|\b50\d\b/i.test(texto)) return 'Claude está saturado ahora mismo. Prueba dentro de unos minutos.';
  return 'Claude ha fallado y no ha terminado. Prueba otra vez.';
}
const sitio = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'una web'; } };
function pasoDe({ name, input = {} }) {
  if (name === 'Read') return `Leyendo «${path.basename(String(input.file_path || '')).replace(/\.md$/i, '')}»`;
  if (name === 'WebSearch') return `Buscando en internet: ${input.query || ''}`;
  if (name === 'WebFetch') return `Leyendo ${sitio(input.url)}`;
  if (name === 'Glob' || name === 'Grep') return 'Buscando entre tus notas';
  return name === 'StructuredOutput' ? 'Preparando la respuesta' : null;
}

/** el ‖ marca los silencios en lo grabado; no tiene que salir en ninguna nota ni en ningún rótulo */
const sinMarcas = d => (d === undefined ? d : JSON.parse(JSON.stringify(d).replace(/\s*‖\s*/g, ' ')));

/** -> { fin: Promise<{ texto, datos, sesion }>, para() } */
export function pide({ carpeta, texto, imagenes = [], sistema, sesion, esquema, modelo, conHerramientas = true, alPaso = () => {}, alTexto = () => {}, alLimite = () => {} }) {
  const [exe, previos] = programa(); [texto, sistema, esquema] = [texto, sistema, esquema].map(conAutor);
  const args = [...previos, '-p', ...(imagenes.length ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--restricted', '--tools', conHerramientas ? HERRAMIENTAS : '', ...(conHerramientas ? ['--allowedTools', 'WebSearch,WebFetch'] : []),
    '--permission-mode', 'dontAsk', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--model', modelo, '--system-prompt', sistema, ...(sesion ? ['--resume', sesion] : []), ...(esquema ? ['--json-schema', JSON.stringify(esquema)] : [])];
  let parado = null, p;
  const mata = () => cierra(p);
  const corta = f => { if (!parado) { parado = f; mata(); } };
  const fin = new Promise((si, no) => {
    p = spawn(exe, args, { cwd: carpeta, env: entorno(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const alSalir = () => mata(); process.once('exit', alSalir);
    const reloj = setTimeout(() => corta(new Fallo(504, 'Claude lleva 15 minutos con esto y lo he parado. Prueba con un encargo más pequeño.')), TOPE);
    let resto = '', errores = '', escrito = '', final = null, ses = null, limite = null;
    const lee = l => {
      let d; try { d = JSON.parse(l); } catch { return; }
      if (d.type === 'system' && d.subtype === 'init') { ses = d.session_id; if (!clave && d.apiKeySource && d.apiKeySource !== 'none') corta(new Fallo(500, 'Claude iba a usar una clave de pago en vez de tu suscripción, así que lo he parado. Si es lo que quieres, dilo en «Ajustes».')); }
      else if (d.type === 'rate_limit_event') { limite = d.rate_limit_info; if (limite?.isUsingOverage) corta(new Fallo(500, 'Claude iba a gastar fuera de tu plan, así que lo he parado.')); alLimite(limite); }
      else if (d.type === 'stream_event' && d.event?.type === 'message_start') escrito = '';
      else if (d.type === 'stream_event' && d.event?.delta?.type === 'text_delta') { escrito += d.event.delta.text; if (!esquema) alTexto(escrito); }
      else if (d.type === 'assistant') for (const b of d.message?.content || []) { const t = b.type === 'tool_use' && pasoDe(b); if (t) alPaso(t); }
      else if (d.type === 'result') final = d;
    };
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { resto += d; const l = resto.split('\n'); resto = l.pop(); l.forEach(lee); });
    p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { errores = (errores + d).slice(-4000); });
    p.on('error', e => { errores += e.message; });
    p.on('close', () => {
      clearTimeout(reloj); process.off('exit', alSalir); if (resto) lee(resto);
      if (parado) return no(parado);
      if (!final || final.is_error || (esquema && !final.structured_output)) { const t = `${final?.result || ''} ${(final?.errors || []).join(' ')} ${errores}`; console.error(new Date().toISOString(), 'Claude:', t.trim().slice(0, 600)); return no(Object.assign(new Fallo(502, explica(t, limite)), { sinSesion: /no conversation found/i.test(t) })); }
      si({ texto: final.result || escrito, datos: sinMarcas(final.structured_output), sesion: final.session_id || ses });
    });
    p.stdin.on('error', () => {}); p.stdin.end(imagenes.length ? JSON.stringify({ type: 'user', message: { role: 'user', content: [...imagenes.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.tipo, data: i.datos } })), { type: 'text', text: texto }] } }) + '\n' : texto);
  });
  return { fin, para: () => corta(new Fallo(499, 'Parado')) };
}

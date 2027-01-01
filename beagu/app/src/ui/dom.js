/* ---------- DOM: nodos sueltos, avisos y nombres de archivo ---------- */
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') e[k] = v;
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
let toastTimer = 0;
/* Avisos (L.6): una cola que apila los avisos en vez de pisarse (máximo 4 a la vez; el más antiguo que se va solo cede su sitio), con
   × para cerrar, tiempo propio, más largo en los errores (role="alert"), y el temporizador se detiene con el ratón o el foco encima.
   action opcional: { label, fn } añade un botón al aviso. Con ms = Infinity el aviso no se va solo (errores que hay que ver). */
const MAX_AVISOS = 4, MIN_ERROR_MS = 9000;
const ES_ERROR = /(no se ha podido|no se pudo|error|falló|fallo|dañad[oa]|no es (un|una)\b)/i;
/** @type {{ msg: string, node: HTMLElement, ms: number, timer: any, fn: (() => void) | null }[]} */
const AVISOS = [];
/** Frase clara para un error técnico (DOMException, red, cuota…): lo que el usuario ve nunca es el texto en inglés del navegador */
const NOMBRES = {
  QuotaExceededError: 'No queda espacio en el navegador para guardar esto. Borra proyectos que ya no uses o descarga copias (.json).',
  NotFoundError: 'No se ha encontrado el archivo: puede que se haya movido o borrado.',
  NotAllowedError: 'El navegador no ha dado permiso para hacerlo.',
  SecurityError: 'El navegador no ha dado permiso para hacerlo.',
  NotReadableError: 'No se ha podido leer el archivo: puede estar abierto en otro programa.',
  AbortError: 'Se ha cancelado.',
  EncodingError: 'No se ha podido leer el archivo: parece estar dañado o no es de un formato compatible.',
  DataError: 'Los datos no son válidos.', InvalidStateError: 'No se puede hacer eso ahora mismo.', NetworkError: 'Falta la conexión con el servidor local.',
};
function friendlyError(e, porDefecto = 'Ha ocurrido un error inesperado.') {
  const nombre = e && e.name, msg = String(e && e.message != null ? e.message : e || '').trim();
  if (nombre && NOMBRES[nombre]) return NOMBRES[nombre];
  if (/failed to fetch|networkerror|load failed|network request/i.test(msg)) return NOMBRES.NetworkError;
  if (!msg) return porDefecto;
  // un mensaje ya escrito para el usuario (en español) se deja tal cual; si parece técnico o en inglés, se cambia
  if (/[áéíóúñ¿¡]/i.test(msg) || /\b(el|la|los|las|no|se|un|una|de|del|que|con|para|en)\b/i.test(msg)) return msg;
  // un Error normal con un mensaje corto sin pinta de inglés ni de código (p. ej. «cuota llena») también se conserva
  if (e instanceof Error && msg.length <= 120 && !/\b(the|is|are|was|were|went|wrong|failed|fail|cannot|unable|error|undefined|null|not|to|in|of|and|or|invalid|unexpected|something|exceeded|denied)\b|[(){}\[\]=<>]/i.test(msg)) return msg;
  return porDefecto;
}
function toast(msg, ms = 3200, action = null, kind = null) {
  const cont = document.getElementById('toast'); if (!cont) return;
  const error = kind ? kind === 'error' : ES_ERROR.test(String(msg));
  if (error && Number.isFinite(ms)) ms = Math.max(ms, MIN_ERROR_MS);
  const igual = AVISOS.findIndex(a => a.msg === msg); if (igual >= 0) quitarAviso(AVISOS[igual]); // el mismo aviso otra vez: se renueva, no se duplica
  while (AVISOS.length >= MAX_AVISOS) { const v = AVISOS.find(a => Number.isFinite(a.ms)) || AVISOS[0]; quitarAviso(v); }
  const node = el('div', { class: 'aviso' + (error ? ' error' : ''), role: error ? 'alert' : 'status' }, el('span', {}, msg));
  const a = { msg, node, ms, timer: 0, fn: null };
  if (action) node.append(el('button', { class: 'btn small', type: 'button', onclick: () => { quitarAviso(a); action.fn(); } }, action.label));
  node.append(el('button', { class: 'avisox', type: 'button', 'aria-label': 'Cerrar', title: 'Cerrar el aviso', onclick: () => quitarAviso(a) }));
  const arrancar = () => { clearTimeout(a.timer); if (Number.isFinite(a.ms)) a.timer = setTimeout(() => quitarAviso(a), a.ms); };
  node.addEventListener('mouseenter', () => clearTimeout(a.timer)); node.addEventListener('focusin', () => clearTimeout(a.timer));
  node.addEventListener('mouseleave', arrancar); node.addEventListener('focusout', () => { if (!node.matches(':hover')) arrancar(); });
  AVISOS.push(a); cont.append(node); cont.hidden = false; arrancar();
  toastTimer = a.timer;
}
function quitarAviso(a) {
  clearTimeout(a.timer); a.node.remove();
  const i = AVISOS.indexOf(a); if (i >= 0) AVISOS.splice(i, 1);
  const cont = document.getElementById('toast'); if (cont && !AVISOS.length) cont.hidden = true;
}
/* N.3: indicador de «cargando» sobre toda la app (al abrir un proyecto con vídeos grandes). Sale a los 250 ms (una apertura rápida no parpadea);
   devuelve la función que lo quita */
function cargando(texto) {
  let nodo = null, hecho = false;
  const t = setTimeout(() => {
    if (hecho) return;
    nodo = el('div', { class: 'cargando', role: 'status', 'aria-live': 'polite' }, el('div', { class: 'cargando-caja' }, el('span', { class: 'cargando-giro', 'aria-hidden': 'true' }), el('span', { class: 'cargando-txt' }, texto)));
    document.body.append(nodo);
  }, 250);
  return () => { hecho = true; clearTimeout(t); if (nodo) nodo.remove(); };
}
/* nombre de archivo por defecto: AAAA-MM_<proyecto>_<tipo> */
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
function autoFileName(name, tipo) { const d = new Date(), s = slug(name); return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, s, s === tipo ? '' : tipo].filter(Boolean).join('_'); }
/* ¿pide el sistema reducir el movimiento? Se consulta cada vez, por si cambia con la app abierta */
const sinMovimiento = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const REDUCED_MOTION = sinMovimiento();

/* ¿se llegó a este control con el teclado (Tab…) y no con un clic? :focus-visible no vale: Chrome lo activa con cualquier tecla */
let ultimoPuntero = -1e9, focoTeclado = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { ultimoPuntero = performance.now(); }, true);
  document.addEventListener('focusin', e => { focoTeclado = performance.now() - ultimoPuntero > 500 ? e.target : null; }, true);
  document.addEventListener('focusout', e => { if (focoTeclado === e.target) focoTeclado = null; }, true);
}
const focoConTeclado = t => !!t && t === focoTeclado;

export { el, cargando, toastTimer, toast, friendlyError, slug, autoFileName, REDUCED_MOTION, sinMovimiento, focoConTeclado };

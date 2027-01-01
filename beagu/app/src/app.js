import { H, W } from './core/base.js';
import { stopAudio } from './services/audio.js';
import { stopVideos } from './services/media.js';
import { fontsReady } from './engine/fonts.js';
import { MEASURE_CACHE } from './engine/layers.js';
import { motionExample } from './model/motion-elements.js';
import { normalizeScene, str, withVariants } from './model/scene.js';
import { THUMB_TEMPLATES } from './model/thumb-templates.js';
import { TH, TW, motionBlankDoc } from './model/defaults.js';
import { onLibraryChange } from './model/library.js';
import { DB, LS, SAVE, SAVE_QUE, SCHEMA_VERSION } from './services/db.js';
import { refreshLibrary } from './services/library.js';
import { resolverFotos } from './services/fotos.js';
import { registerCanvas } from './services/images.js';
import { PROJECTS_CHANGED, publishProjects } from './services/projects.js';
import { iniciarCopias } from './services/copias.js';
import { DOWNLOADS, EXPORT_BUSY, LOCAL, saveFile, setDownloads } from './services/export.js';
import { OUTLINE_CACHE } from './engine/assets.js';
import { el, focoConTeclado, friendlyError, sinMovimiento, toast } from './ui/dom.js';
import { iconEl } from './ui/components/mount.jsx';
import { openHelp } from './ui/help.jsx';
import { MotionEditor } from './ui/editor/MotionEditor.jsx';
import { ThumbEditor } from './ui/editor/ThumbEditor.jsx';
import { BrutosModule } from './ui/brutos/Brutos.jsx';
import { servidorNode } from './services/servidor.js';
import { abrirRestaurarCopia } from './ui/editor/RestaurarCopia.jsx';
import { MOTION_TEMPLATES, migrateTemplates } from './model/tpl-migration.js';

/* ---------- bandeja de entrada (solo en la versión del ordenador) ---------- */
const INBOX = {
  timer: 0, busy: false,
  /** intentos fallidos por escena (en memoria): tras 5 se deja de insistir hasta recargar; y las escenas ya avisadas */
  fallos: /** @type {Map<string, number>} */ (new Map()), avisadas: /** @type {Set<string>} */ (new Set()),
  start() { if (!LOCAL) return; this.poll(); this.timer = setInterval(() => this.poll(), 3000); window.addEventListener('focus', () => this.poll()); document.addEventListener('visibilitychange', () => { if (!document.hidden) this.poll(); }); },
  async poll() {
    if (this.busy || EXPORT_BUSY) return; this.busy = true;
    try {
      await refreshLibrary(); // antes que las escenas: pueden usar elementos que Claude acaba de crear
      if (!this.listed) { this.listed = true; publishProjects(); } // la lista de proyectos para el conector, al abrir la app
      const r = await fetch('inbox/index.json', { cache: 'no-store' }); if (!r.ok) return;
      const idx = await r.json(), done = new Set(LS.get('beagu-inbox-done', [])), nuevos = [];
      for (const it of (idx.items || [])) {
        if (!it || done.has(it.id) || !/^[\w\-.]+\.json$/.test(it.file || '')) continue;
        const rr = await fetch('inbox/' + it.file, { cache: 'no-store' }); if (!rr.ok) continue;
        if ((this.fallos.get(it.id) || 0) >= 5) continue;
        try {
          const data = await rr.json();
          if (data.tipo === 'borrar') await this.remove(data);
          else if (data.tipo === 'editar') await this.edit(data);
          else if (data.tipo === 'carpetas') await this.carpetas(data);
          else nuevos.push(await this.store(data));
          // la escena se da por hecha SOLO cuando se ha guardado bien: si falla, se reintenta en la próxima vuelta
          done.add(it.id); LS.set('beagu-inbox-done', [...done].slice(-300));
        } catch (e) {
          this.fallos.set(it.id, (this.fallos.get(it.id) || 0) + 1);
          if (!this.avisadas.has(it.id)) { this.avisadas.add(it.id); toast(`No se ha podido guardar la escena «${it.nombre || it.file}» que mandó Claude: ${friendlyError(e, 'error al guardar')}. Se reintenta sola.`, 10000); }
        }
      }
      if (nuevos.length) this.notify(nuevos);
    } catch (e) { /* sin bandeja todavía */ } finally { this.busy = false; }
  },
  /* guarda la escena como proyecto sin cambiar de pantalla ni cerrar lo que está abierto
     (si Claude ya había creado uno con ese nombre, lo sustituye) */
  async store(data) {
    const kind = data.tipo === 'miniatura' ? 'thumb' : 'motion', name = str(data.nombre, kind === 'motion' ? 'Animación de Claude' : 'Miniatura de Claude').slice(0, 80);
    const ed = kind === 'motion' ? MODS.motion : MODS.miniaturas;
    const doc = kind === 'thumb' ? withVariants(normalizeScene(data.escena, kind), data.variantes).doc : normalizeScene(data.escena, kind);
    if (kind === 'thumb') { const av = await resolverFotos(doc); if (av.length) toast(`Miniatura «${name}»: ${av.join('; ')}.`, 12000); }
    const carpetaDe = v => (typeof v === 'string' ? v.trim().slice(0, 40).trim() : '');
    // «carpeta» del conector manda; «carpetaDefecto» (Shorts · tema del vídeo activo) solo si el proyecto no estaba ya en una
    const { id, replaced, abierta } = await ed.storeProject(doc, name, { carpeta: carpetaDe(data.carpeta), carpetaDefecto: carpetaDe(data.carpetaDefecto) });
    ed.addNew(1);
    return { ed, mod: kind === 'motion' ? 'motion' : 'miniaturas', id, name, replaced, abierta };
  },
  /* orden «borrar» del conector: { tipo: 'borrar', modulo: 'animacion' | 'miniatura', nombre } (solo proyectos de Claude) */
  async remove(data) {
    const ed = data.modulo === 'miniatura' ? MODS.miniaturas : MODS.motion, name = str(data.nombre, '').slice(0, 80);
    if (name && await ed.deleteClaudeProjects(name)) toast(`Claude ha borrado «${name}».`, 6000);
  },
  /* orden «editar» del conector: { tipo: 'editar', modulo, nombre, cambios: { escena?, capas?, nuevas? } } (solo proyectos de Claude) */
  async edit(data) {
    const motion = data.modulo !== 'miniatura', ed = motion ? MODS.motion : MODS.miniaturas, name = str(data.nombre, '').slice(0, 80);
    const r = name ? await ed.editClaudeProject(name, data.cambios, { aMano: data.aMano === true }) : null; if (!r) return;
    const sub = (r.avisos || []).filter(a => a.startsWith('subtitular:')).map(a => a.slice(11).trim()).join(' ');
    toast(`Claude ha editado «${name}»${data.aMano ? ' (hecho a mano; antes se guardó una copia de seguridad)' : ''}.${sub ? ' ' + sub : ''}`, sub ? 14000 : 8000, { label: 'Abrir', fn: () => this.openStored({ ed, mod: motion ? 'motion' : 'miniaturas', id: r.id }) });
  },
  /* orden «carpetas»: { tipo: 'carpetas', asignar: [{ modulo: 'animacion' | 'miniatura', nombre, carpeta }] }.
     Ordena proyectos en carpetas (también los hechos a mano: solo cambia la carpeta, nunca el contenido ni la fecha); carpeta '' = «Sin carpeta» */
  async carpetas(data) {
    let n = 0;
    for (const a of Array.isArray(data.asignar) ? data.asignar : []) {
      if (!a || typeof a !== 'object') continue;
      const ed = a.modulo === 'miniatura' ? MODS.miniaturas : MODS.motion, name = str(a.nombre, '').slice(0, 80);
      const carpeta = typeof a.carpeta === 'string' ? a.carpeta.trim().slice(0, 40).trim() : '';
      if (name) n += await ed.ponerEnCarpeta(name, carpeta);
    }
    if (n) { PROJECTS_CHANGED(); toast(`Claude ha ordenado ${n} ${n === 1 ? 'proyecto' : 'proyectos'} en carpetas.`, 8000); }
    return n;
  },
  /* un solo aviso por tanda, con un botón para abrir la última escena */
  notify(list) {
    const last = list[list.length - 1];
    const msg = list.length === 1 ? `Claude ha ${last.replaced ? 'actualizado' : 'creado'} «${last.name}».` : `Claude ha creado ${list.length} escenas nuevas.`;
    const abierta = list.find(s => s.abierta); // sustituyó el proyecto que el usuario tenía abierto: su Deshacer no lo recupera
    toast(abierta ? `Claude ha cambiado «${abierta.name}», que tienes abierta (Deshacer no lo recupera). ${msg}` : msg, 10000, { label: list.length === 1 ? 'Abrir' : 'Abrir la última', fn: () => this.openStored(last) });
  },
  async openStored({ ed, mod, id }) {
    if (EXPORT_BUSY) { toast('Espera a que termine la exportación.'); return; }
    if (!(await ed.openProjectById(id))) return;
    setModule(mod);
    if (ed.motion) { ed.T.t = 0; ed.T.setPlaying(!sinMovimiento()); } // con «reducir movimiento» no empieza a reproducir sola
  },
};

/* F-18: un fotograma de Motion (canvas) pasa a Miniaturas como capa de imagen: miniatura nueva, o añadido a la que está abierta (se pregunta si hay una con capas) */
async function enviarAMiniaturas(cv, nombre) {
  const ed = MODS.miniaturas;
  if (EXPORT_BUSY || ed.blockedByExport()) { toast('Espera a que termine la exportación.'); return false; }
  const id = registerCanvas(cv);
  const nueva = async () => {
    const doc = normalizeScene({ bg: 'solido', layers: [{ type: 'image', w: TW, h: TH }] }, 'thumb');
    doc.layers[0].src = id; doc.layers[0].hint = '';
    if (!(await ed.newProject(doc, nombre.slice(0, 80)))) return;
    setModule('miniaturas'); toast('Fotograma enviado: miniatura nueva en Miniaturas.');
  };
  const anadir = () => { setModule('miniaturas'); ed.placeImage(id); toast(`Fotograma añadido a «${ed.pname}».`); };
  if (!(ed.doc && ed.doc.layers && ed.doc.layers.length)) { await nueva(); return true; }
  const host = MODS[ACTIVE]; // el aviso sale donde está el usuario (Motion), no en el módulo que aún no ve
  const hecho = fn => () => { host.closeModal(); fn(); };
  host.showModal('Enviar este fotograma a Miniaturas', el('p', {}, `¿Dónde lo pongo? Ahora tienes abierta «${ed.pname}».`),
    el('div', { class: 'btnrow' },
      el('button', { class: 'btn primary', type: 'button', onclick: hecho(anadir) }, 'Añadir a la abierta'),
      el('button', { class: 'btn', type: 'button', onclick: hecho(nueva) }, 'Miniatura nueva')));
  return true;
}

/* ============================================================
   APP: pestañas, bucle de render, teclado
   ============================================================ */
const MODS = {};
let ACTIVE = 'miniaturas';
const $$ = sel => /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(sel));
/* si la tecla o el pegado van a un campo de texto (entonces no son para el editor) */
const typing = (e, tags) => { const t = /** @type {HTMLElement} */ (e.target); return tags.includes((t.tagName || '').toLowerCase()) || t.isContentEditable; };
/* el editor de animaciones (Motion) no sale entre las pestañas (29/12/2026): los cambios se piden escribiendo y los retoques finos se hacen en DaVinci. Aparece al abrir algo
   en él: «Retocar» desde la pizarra, lo que deja Claude o «Ver › Editor de animaciones» en Miniaturas. Se queda hasta cerrar la ventana */
const enseñaMotion = () => { const t = document.getElementById('tab-motion'); if (t) t.hidden = false; };
function setModule(name) {
  if (EXPORT_BUSY) { toast('Espera a que termine la exportación.'); return; }
  if (name === 'motion') enseñaMotion(); ACTIVE = name; stopAudio(); stopVideos(); // el sonido y los vídeos del Lienzo libre no siguen en otro módulo
  $$('.modtabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.mod === name ? 'true' : 'false'));
  $$('.module').forEach(s => s.hidden = s.dataset.mod !== name);
  const m = MODS[name]; if (m && m.dirty !== undefined) m.dirty = true;
  if (MODS.pizarra) MODS.pizarra.dile(name === 'pizarra' ? 'visible' : 'oculta');
  if (MODS.brutos) { if (name === 'brutos') MODS.brutos.abrir(); else if (MODS.brutos.parar) MODS.brutos.parar(); }
  try { history.replaceState(null, '', '#' + name); } catch (e) {}
}
/* un guardado que falla (sin espacio, base bloqueada…) no pasa en silencio: aviso que no se va solo */
SAVE.onError = (que, err) => toast(`No se ha podido guardar ${SAVE_QUE[que] || 'lo último'}: ${SAVE.motivo(err)}. Descarga una copia (.json) desde Archivo para no perder el trabajo.`, Infinity);
/* pide al navegador que no borre lo guardado si le falta espacio, y avisa si ya está casi lleno (más del 80 %) */
async function cuidarAlmacenamiento() {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
    const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    if (est && est.quota && (est.usage || 0) / est.quota > 0.8) toast(`El navegador tiene ocupado el ${Math.round((est.usage || 0) / est.quota * 100)} % del espacio de esta página. Elimina proyectos que ya no uses o descarga copias (.json): si se llena, no se podrá guardar.`, Infinity);
  } catch (e) { /* sin API de almacenamiento: nada que avisar */ }
}
/* arranca un módulo; si el último proyecto guardado está dañado y rompe el arranque (con él se quedaría sin dibujar en cada recarga),
   se olvida cuál era, se abre uno nuevo y se ofrece descargar el dañado (el registro se queda en el navegador) */
async function startSafe(m) {
  try { await m.start(); return; } catch (err) { console.error('El proyecto guardado no se puede abrir:', err); }
  const key = 'beagu-studio-last-' + m.kind, id = LS.get(key, null);
  const rec = id ? await DB.get('projects', id).catch(() => null) : null;
  LS.del(key);
  try { await m.newProject(m.defaultDoc(), m.firstProjectName); } catch (err) { console.error('Tampoco se puede abrir un proyecto nuevo:', err); toast('No se ha podido abrir el editor. Recarga la página.', Infinity); return; }
  const donde = m.kind === 'thumb' ? 'Miniaturas' : 'Animación';
  toast(`El último proyecto de ${donde}${rec && rec.name ? ' («' + rec.name + '»)' : ''} estaba dañado y no se ha podido abrir. Se ha abierto uno nuevo.`, Infinity, rec
    ? { label: 'Descargar el proyecto dañado (.json)', fn: () => saveFile(`${String(rec.name || 'proyecto').replace(/[\\/:*?"<>|]/g, '')}-dañado.json`, JSON.stringify({ app: 'beagu-studio', schemaVersion: rec.schemaVersion || SCHEMA_VERSION, kind: m.kind, name: rec.name, doc: rec.doc, images: {} })) }
    : null);
}
/* la pestaña Brutos solo existe con el servidor del ordenador (lee los vídeos de la carpeta del canal): se añade cuando contesta */
async function ponerBrutos() {
  const est = /** @type {any} */ (await servidorNode()); if (!est || !est.brutos || MODS.brutos) return;
  const sec = el('section', { class: 'module', id: 'mod-brutos', 'data-mod': 'brutos', role: 'tabpanel', 'aria-labelledby': 'tab-brutos', 'aria-label': 'Brutos', hidden: true });
  document.querySelector('main')?.prepend(sec);
  const tab = el('button', { role: 'tab', id: 'tab-brutos', 'aria-controls': 'mod-brutos', 'data-mod': 'brutos', 'aria-selected': 'false', onclick: () => setModule('brutos') }, 'Brutos');
  tab.prepend(iconEl('video', 15)); const nav = document.querySelector('.modtabs'); nav?.insertBefore(tab, document.getElementById('tab-miniaturas'));
  MODS.brutos = new BrutosModule(sec);
}
/* Vortex Factory: con la pizarra en el mismo servidor, sale como primera pestaña. Va en un marco con su propia página: su código y su estilo no se mezclan con los del editor */
const PIZARRA = { kind: 'pizarra', busyWork: false, frame() {}, flushSave() {}, key() { return false; }, marco: /** @type {HTMLIFrameElement | null} */ (null), dile(que) { this.marco?.contentWindow?.postMessage({ vortex: que }, location.origin); } };
function ponerPizarra() {
  if (MODS.pizarra) return;
  PIZARRA.marco = /** @type {HTMLIFrameElement} */ (el('iframe', { src: 'pizarra/', title: 'Pizarra' }));
  const sec = el('section', { class: 'module', id: 'mod-pizarra', 'data-mod': 'pizarra', role: 'tabpanel', 'aria-labelledby': 'tab-pizarra', 'aria-label': 'Pizarra', hidden: true }, PIZARRA.marco); document.querySelector('main')?.prepend(sec);
  const tab = el('button', { role: 'tab', id: 'tab-pizarra', 'aria-controls': 'mod-pizarra', 'data-mod': 'pizarra', 'aria-selected': 'false', onclick: () => setModule('pizarra') }, 'Pizarra'); tab.prepend(iconEl('template', 15)); document.querySelector('.modtabs')?.prepend(tab);
  document.title = 'Vortex Factory'; const h1 = document.querySelector('.brand h1'); if (h1) h1.replaceChildren(...['claro', 'oscuro'].map(m => el('img', { class: 'solo-' + m, src: `remolino-${m}-pequeno.svg`, alt: '', width: 24, height: 24 })), 'Vortex Factory');
  document.documentElement.style.setProperty('--marca-w', '178px'); // el nombre, con su logo, ocupa más
  MODS.pizarra = PIZARRA;
}
function quitarPizarra() { if (!MODS.pizarra) return; if (ACTIVE === 'pizarra') setModule('miniaturas'); document.getElementById('mod-pizarra')?.remove(); document.getElementById('tab-pizarra')?.remove(); delete MODS.pizarra; }
window.addEventListener('message', e => {
  if (e.origin !== location.origin || !PIZARRA.marco || e.source !== PIZARRA.marco.contentWindow || !e.data) return;
  if (e.data.vortex === 'abre' && MODS[e.data.donde]) setModule(e.data.donde); // «Abrir Brutos», «Retocar»…
  if (e.data.vortex === 'nueva') toast('Hay una versión nueva de la app.', Infinity, { label: 'Actualizar', fn: () => { flushAll(); location.reload(); } }, 'info');
});
(async function init() {
  const pedida = (location.hash || '').slice(1); // «#brutos» se abre cuando el servidor contesta
  const pageIcons = { miniaturas: 'image', motion: 'clapper' };
  $$('.modtabs button').forEach(b => {
    const ic = pageIcons[b.dataset.mod]; if (ic) b.prepend(iconEl(ic, 15));
    b.onclick = () => setModule(b.dataset.mod);
  });
  const thumbRoot = document.getElementById('mod-miniaturas'), freeRoot = document.getElementById('mod-motion');
  MODS.miniaturas = new ThumbEditor({ kind: 'thumb', DW: TW, DH: TH, root: thumbRoot, motion: false, defaultDoc: () => THUMB_TEMPLATES[1].build(), templates: THUMB_TEMPLATES });
  MODS.motion = new MotionEditor({ kind: 'motion', DW: W, DH: H, root: freeRoot, motion: true, defaultDoc: motionExample, blankDoc: motionBlankDoc, templates: MOTION_TEMPLATES });
  MODS.miniaturas.abreMotion = () => setModule('motion');
  MODS.motion.sendToThumbs = enviarAMiniaturas; // F-18: «Enviar este fotograma a Miniaturas»
  const rawH = (location.hash || '').slice(1);
  const h = rawH === 'plantillas' ? 'motion' : rawH;
  if (rawH === 'plantillas') {
    try { history.replaceState(null, '', '#motion'); } catch (e) { location.hash = '#motion'; }
  }
  if (pedida === 'pizarra') ponerPizarra(); // la abre así su icono: sin esperar a que conteste el servidor
  setModule(h === 'motion' ? 'motion' : pedida === 'pizarra' ? 'pizarra' : 'miniaturas');
  servidorNode().then(e => { if (/** @type {any} */ (e)?.vortex) ponerPizarra(); else quitarPizarra(); });
  ponerBrutos().then(() => { if (pedida === 'brutos' && MODS.brutos) setModule('brutos'); });
  await fontsReady; MEASURE_CACHE.clear();
  await DB.gcImages();
  if (LOCAL) await refreshLibrary();
  // si Claude crea o cambia un elemento, se redibuja y los paneles y menús muestran la biblioteca nueva
  onLibraryChange(() => { for (const m of [MODS.miniaturas, MODS.motion]) if (m.doc) m.refresh(false); });
  await startSafe(MODS.miniaturas); await startSafe(MODS.motion);
  try { await migrateTemplates(MODS.motion); } catch (err) { console.error('No se han podido migrar las plantillas antiguas:', err); }
  let last = performance.now();
  const loop = now => { const dt = Math.min(.1, (now - last) / 1000); last = now; try { MODS[ACTIVE].frame(dt); } catch (e) { console.error(e); } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  INBOX.start();
  cuidarAlmacenamiento();
  iniciarCopias({ todos: () => [MODS.miniaturas, MODS.motion], activo: () => (ACTIVE === 'brutos' || ACTIVE === 'pizarra' ? MODS.motion : MODS[ACTIVE]), abrir: abrirRestaurarCopia }); // copia de seguridad automática en disco (K.6)
  document.fonts && document.fonts.addEventListener && document.fonts.addEventListener('loadingdone', () => { OUTLINE_CACHE.clear(); MEASURE_CACHE.clear(); for (const m of Object.values(MODS)) m.dirty = true; });
  if (!LOCAL) { try { setDownloads(window.claude?.use ? await window.claude.use('downloads') : null); } catch (e) { setDownloads(null); } }
  if (DOWNLOADS && !LOCAL) { MODS.miniaturas.buildProps(); MODS.motion.buildProps(); }
})();
/* controles que no reciben texto (casilla, deslizador, color...): de ellos sí se sale con Espacio y J/K/L */
const NO_TEXT = new Set(['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image']);
const isTextField = t => { const n = (t.tagName || '').toLowerCase(); return n === 'textarea' || t.isContentEditable || (n === 'input' && !NO_TEXT.has((/** @type {HTMLInputElement} */ (t)).type)); };
const REPEAT_OK = e => /^Arrow(Left|Right|Up|Down)$|^Delete$|^Backspace$/.test(e.key) || e.code === 'Comma' || e.code === 'Period' || '+-=_'.includes(e.key) || ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase()));
/* pestañas (role=tab): ← → pasan a la anterior o siguiente y la activan; Inicio y Fin van a la primera y a la última */
document.addEventListener('keydown', e => {
  const t = e.target instanceof Element ? e.target.closest('[role=tab]') : null;
  if (!t || e.ctrlKey || e.metaKey || e.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const tabs = /** @type {HTMLElement[]} */ ([...(t.closest('[role=tablist]')?.querySelectorAll('[role=tab]:not([hidden])') || [])]);
  const t0 = /** @type {HTMLElement} */ (t); if (tabs.length < 2) return;
  const i = tabs.indexOf(t0), n = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1] : tabs[(i + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length];
  e.preventDefault(); e.stopPropagation();
  const clave = n.id || n.textContent; n.focus(); n.click();
  requestAnimationFrame(() => { // si la pestaña se repinta, el foco vuelve a la misma
    if (document.activeElement && document.activeElement.closest('[role=tab]')) return;
    /** @type {HTMLElement[]} */ ([...document.querySelectorAll('[role=tab]')]).find(x => (x.id || x.textContent) === clave)?.focus();
  });
}, true);
let playKeyDown = false; // Espacio atendido por el editor: se evita que el botón enfocado se pulse al soltarlo
document.addEventListener('keydown', e => {
  const t = /** @type {HTMLElement} */ (e.target);
  if (isTextField(t)) return;
  // un control al que se ha llegado con el teclado (Tab) hace lo suyo con Espacio: marcar la casilla, pulsar el botón, abrir el menú
  if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && t.matches && t.matches('button, input, summary, a[href], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=menuitem]') && focoConTeclado(t)) return;
  // la repetición automática de teclas solo vale para flechas, coma y punto, Supr, Retroceso, deshacer/rehacer y el zoom: Espacio, Ctrl+D, J, L, I, O… se atienden una vez
  if (e.repeat && !REPEAT_OK(e)) { if (e.code === 'Space' || e.ctrlKey || e.metaKey) e.preventDefault(); return; }
  if (document.querySelector('dialog[open]')) return; // con un diálogo abierto, las teclas son suyas (Escape lo cierra él)
  // en un select o un deslizador, el resto de teclas (flechas, letras) son del control; solo Espacio y J/K/L reproducen, e I/O marcan
  const tag = (t.tagName || '').toLowerCase(), own = tag === 'select' || (tag === 'input' && (/** @type {HTMLInputElement} */ (t)).type === 'range');
  if (own && !(e.code === 'Space' || (!e.ctrlKey && !e.metaKey && !e.altKey && ['j', 'k', 'l', 'i', 'o'].includes(e.key.toLowerCase())))) return;
  const m = MODS[ACTIVE];
  if (m && m.key && m.key(e) && e.code === 'Space') playKeyDown = true;
});
document.getElementById('helpbtn')?.addEventListener('click', openHelp);
{ // claro, oscuro o el de Windows: lo guarda y lo pinta public/tema.js, que la pizarra también lleva
  const T = /** @type {any} */ (window).vortexTema, s = /** @type {HTMLSelectElement | null} */ (document.getElementById('tema'));
  if (s && T) { s.value = T.lee(); s.onchange = () => { T.pon(s.value); for (const m of Object.values(MODS)) if (m && m.dirty !== undefined) m.dirty = true; }; window.addEventListener('storage', () => { s.value = T.lee(); }); } else s?.closest('.tema')?.remove();
}
/* lo pendiente se guarda al ocultar o cerrar la pestaña, sin esperar los 700 ms */
const flushAll = () => { for (const m of Object.values(MODS)) { try { m.flushSave(); } catch (e) { /* sin editor todavía */ } } };
window.addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
/* cerrar o recargar con una exportación, una transcripción o un guardado sin acabar: el navegador pregunta antes */
window.addEventListener('beforeunload', e => {
  const enMarcha = EXPORT_BUSY || Object.values(MODS).some(m => m && m.busyWork);
  if (!enMarcha) return;
  flushAll(); // por si el guardado pendiente aún llega
  e.preventDefault(); e.returnValue = '';
});
document.addEventListener('keyup', e => {
  if (e.code === 'Space' && playKeyDown) { playKeyDown = false; e.preventDefault(); }
});
document.addEventListener('paste', e => {
  if (typing(e, ['input', 'textarea'])) return;
  const m = MODS[ACTIVE]; if (m && m.paste && m.paste(e)) e.preventDefault();
});
window.addEventListener('hashchange', () => {
  const rawH = (location.hash || '').slice(1);
  const h = rawH === 'plantillas' ? 'motion' : rawH;
  if (rawH === 'plantillas') {
    try { history.replaceState(null, '', '#motion'); } catch (e) { location.hash = '#motion'; }
  }
  if (MODS[h] && h !== ACTIVE) setModule(h);
});
// Ctrl + rueda sobre el lienzo y la línea de tiempo no amplía la página: queda para el zoom propio; en el resto (inspector, diálogos, ayuda) sí la amplía
window.addEventListener('wheel', e => { if ((e.ctrlKey || e.metaKey) && e.target instanceof Element && e.target.closest('.stage, .tlscroll, .tlhdrs, canvas')) e.preventDefault(); }, { passive: false });
window.addEventListener('resize', () => { const m = MODS[ACTIVE]; if (m && m.dirty !== undefined) m.dirty = true; });

export { INBOX, MODS, ACTIVE, setModule };

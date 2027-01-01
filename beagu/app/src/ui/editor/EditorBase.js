import { h, render } from 'preact';
import { DEG, MAX_DUR, TAU, clamp, clone, newCanvas, uid } from '../../core/base.js';
import { fontCss } from '../../engine/fonts.js';
import { hitLayer, layerBox, layerLabel, layerSize, SHAPE_LIST } from '../../engine/layers.js';
import { renderScene } from '../../engine/render-scene.js';
import { phaseTiming, tableTiming } from '../../engine/templates.js';
import { editorDefaults } from '../../model/defaults.js';
import { normalizeCues } from '../../model/subtitles.js';
import { History } from '../../model/history.js';
import { LIBRARY, groupsFor } from '../../model/library.js';
import { QUICK_ELEMENTS, TRANSITIONS } from '../../model/motion-elements.js';
import { cleanLinks, linkMates, withLinked } from '../../model/links.js';
import { applyEdits, buildElement, normalizeScene } from '../../model/scene.js';
import { cutWithAlpha, previewWithAlpha, reviewMask } from '../../services/bgremoval.js';
import { DB, LS, SAVE, SCHEMA_VERSION, imageIdsOfDoc } from '../../services/db.js';
import { DOWNLOADS, EXPORT_BUSY, saveFile } from '../../services/export.js';
import { hacerCopia } from '../../services/copias.js';
import { PROJECTS_CHANGED } from '../../services/projects.js';
import { IMG } from '../../engine/assets.js';
import { ensureImages, loadImageFile, registerCanvas } from '../../services/images.js';
import { cargando, el, focoConTeclado, toast } from '../dom.js';
import { makePanes } from '../panes.js';
import { ConfirmButton } from '../components/ConfirmButton.jsx';
import { ContextMenu } from '../components/ContextMenu.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { openHelp } from '../help.jsx';
import { ProjectGallery } from './ProjectGallery.jsx';
import { Menu } from '../components/Menu.jsx';
import { DomNode, iconEl, mount } from '../components/mount.jsx';
import { CamposForm } from './CamposDialog.jsx';
import { abrirRestaurarCopia } from './RestaurarCopia.jsx';
import { abrirEspacioMedios } from './EspacioMedios.jsx';
import { abrirKitMarca } from './KitMarca.jsx';
import { KIT_DEFECTO, idValido, kitDeDoc, setKitActivo } from '../../model/marca.js';
import { libraryItems } from './LibraryMenu.jsx';
import { ElementsPanel, LayerList, PropsPanel } from './panels.jsx';
import { aabb, dragTo, grabHandle, handleCursor, handlePts, isBoxy } from './pointer-tools.js';
import { bounds, compactGroups, group, groupInfo, groupName, ungroup, withGroup } from './selection.js';

/* ============================================================
   EDITOR DE CAPAS — parte común de Miniaturas (ThumbEditor) y Lienzo libre (MotionEditor)
   Documento, selección, historial, capas, guardado, interacción en el lienzo y paneles.
   Lo propio de cada uno llega por los métodos «gancho» marcados con ⟶, que redefinen las subclases.
   ============================================================ */
class EditorBase {
  /** @param {{ kind: 'thumb' | 'motion', DW: number, DH: number, root: HTMLElement, motion: boolean, defaultDoc: () => any, blankDoc?: () => any, templates?: any[] }} o */
  constructor(o) {
    this.kind = o.kind; this.DW = o.DW; this.DH = o.DH; this.root = o.root; this.motion = o.motion;
    this.defaultDoc = o.defaultDoc; this.blankDoc = o.blankDoc; this.templates = o.templates || [];
    /** @type {boolean} Espacio pulsado (Miniaturas: mover la vista) */ this.spaceHeld = false;
    /** @type {Set<string>} capas seleccionadas además de la principal (this.sel) */ this.extra = new Set();
    this.doc = null; this.sel = null; this.history = new History(80); this.pid = null; this.pname = '';
    this.drag = null; this.guides = null; this.bgImage = null; this.view = { z: 1, x: 0, y: 0 }; this.review = null; this.dirty = true;
    /** guardado: temporizador de 700 ms, temporizador de las flechas (400 ms), guardados en curso y el último de ellos */
    this._sv = 0; this._nk = 0; this._nsave = 0; /** @type {Promise<boolean> | null} */ this._lastSave = null;
    /** @type {number} cuándo se guardó por última vez este proyecto (indicador de la barra de título) */ this.savedAt = 0;
    /** @type {any} transcripción en marcha (la pone el editor de animación) */ this.transc = null;
    window.addEventListener('beagu-imagen', () => { this.dirty = true; }); // N.5: una foto que se sacó de la caché ya se ha recargado: se repinta
    /** @type {any} importación de un archivo en marcha: { name, p, msg, ctl } (N.3) */ this.imp = null;
    /** @type {(() => void) | null} */ this.abreMotion = null;
    this._exportBusy = false; this._keepExportModal = false; /** @type {any} */ this.T = null; /** @type {any} */ this.marking = null;
    this.build();
  }

  /* ---------- ⟶ textos y ajustes propios de cada editor ---------- */
  get projLabel() { return 'Mis proyectos'; }
  get firstProjectName() { return 'Sin nombre'; }
  get newLabel() { return 'Nuevo'; }
  get stageClass() { return ''; }
  /** si la sección «Posición y orden» empieza abierta */
  get positionOpen() { return true; }
  showShortcuts() {
    openHelp(); // la lista de atajos y la ayuda viven en un solo modal (src/ui/help.jsx)
  }
  /** ⟶ diálogo de exportar (Ctrl+E y «Exportar › Exportar…») */
  openExport() {}
  /** ⟶ opciones de «Insertar › Elemento ▸» (Motion: rápidos, transiciones y biblioteca; Miniaturas: biblioteca)
   *  @returns {any[]} */
  elementMenuItems() { return libraryItems(this, this.kind); }
  /** ⟶ ganchos de los menús propios de cada editor */
  openTemplates(asNew) {}
  openReview() {}
  splitSel() {}
  addMarker(t) {}
  canMark() { return false; }
  startMarking() {}
  markNext() {}
  cancelMarking() {}
  exportCurrentFrame() {}
  /* F-18: el vídeo que hay bajo el cabezal y su envío a Miniaturas (solo Motion) */
  frameVideo(/** @type {any} */ _L = null) { return null; }
  enviarFotograma(/** @type {any} */ _L = null) {}
  canvasMenuExtra(_all = []) { return []; }
  /* opciones extra del menú de un clip (línea de tiempo): solo el editor de Motion las tiene */
  itemsClip(_L) { return []; }
  /** transición con el clip anterior (Motion) @param {any} _B @param {any} [_e] */
  menuTransicion(_B, _e) {}
  transicionItems() { return []; }

  /* ---------- ⟶ ganchos (valores por defecto: sin nada propio) ---------- */
  /** ⟶ deja el documento listo al abrirlo (Motion: pistas) */
  prepareDoc(doc) {}
  /** ⟶ añade una capa nueva al documento (Motion: en su pista) */
  placeNew(L) { this.doc.layers.push(L); }
  /** ⟶ añade varias capas nuevas, en el orden de dibujo */
  placeNewMany(ls) { ls.forEach(L => this.doc.layers.push(L)); }
  /** ⟶ añade las copias de la selección (Motion: en la pista de encima que esté libre); a = lista de capas, ls = originales */
  placeCopies(copies, ls) { const a = this.doc.layers; a.splice(Math.max(...ls.map(L => a.indexOf(L))) + 1, 0, ...copies); }
  /** ⟶ capas en el orden en que se dibujan y se seleccionan con un clic */
  drawn() { return this.doc.layers; }
  /** ⟶ el clip está en una pista bloqueada (Motion) */
  trackLocked(L) { return false; }
  /** ⟶ botón o menú propio al final del primer grupo de la barra (tool(icono, nombre, fn) = botón de icono, menu = componente Menu) */
  toolbarExtra(tool, menu) { return null; }
  /** ⟶ lo que va en el visor con el lienzo (zoom, variantes y miniatura de YouTube, o el reproductor);
   *  el panel de abajo a todo lo ancho (la línea de tiempo) se deja en this.bottomEl */
  buildStageExtras(stageCol) {}
  /** ⟶ eventos propios del lienzo, antes de los comunes (zoom y desplazamiento) */
  bindStageExtras(st) {}
  /** ⟶ redibuja el lienzo si hace falta; devuelve si ha dibujado */
  renderFrame(dt) { return false; }
  /** ⟶ guías propias del documento en la capa de superposición */
  drawDocGuides(c, px) {}
  /** ⟶ si la capa se ve ahora mismo (para seleccionarla con un clic) */
  visibleNow(L) { return !L.hidden; }
  /** ⟶ al empezar a editar una capa (seleccionarla o arrastrarla) */
  onEditStart() {}
  /** ⟶ teclas propias; devuelve si las ha usado */
  keyExtra(e) { return false; }
  /* el punto está dentro del recuadro que rodea a la selección múltiple */
  insideSelection(x, y, px) { const ls = this.selLayers().filter(S => !S.hidden); if (!ls.length) return false; const B = bounds(ls), m = 6 * px; return x >= B.x0 - m && x <= B.x1 + m && y >= B.y0 - m && y <= B.y1 + m; }
  /** ⟶ arrastre propio en el lienzo antes que las asas (Motion: puntos de la trayectoria).
   *  Devuelve { mode: 'custom', move(x, y, e), end?() } o null */
  grabExtra(x, y, px) { return null; }
  /** ⟶ dibujo propio en la capa de ayudas, debajo del marco de selección (Motion: trayectoria) */
  drawOverlayExtra(c, px) {}
  /** ⟶ secciones propias del panel cuando hay varias capas seleccionadas (Motion: escalonar) */
  multiPropsExtra(ls) { return null; }
  /** ⟶ tiempos de una capa nueva (solo motion) */
  layerTiming(_tipo) { return null; }
  /* Fase I (solo Lienzo libre): subtítulos de una pista que pide el conector, y transcripciones guardadas soltadas en el lienzo */
  async subtitularOrden(/** @type {any} */ doc, /** @type {any} */ orden, /** @type {string[]} */ avisos) {}
  placeTranscripcion(/** @type {any} */ rec, /** @type {any} */ o) { return null; }
  /** ⟶ instante que se usa para la vista previa del proyecto */
  thumbTime(doc) { return 0; }
  /** ⟶ secciones del panel de la capa que van antes que las de su tipo */
  layerPropsFirst(L, p, on) { return []; }
  /** ⟶ panel del documento (sin capa seleccionada): un vnode de Preact
   *  @returns {any} */
  docProps() { return null; }
  /** ⟶ tras refrescar la lista de capas y el panel */
  refreshExtra(structural) {}
  /** ⟶ tras reconstruir los paneles por un cambio en las propiedades */
  onRebuild() {}
  /** ⟶ «Nuevo» en la lista de proyectos */
  newFromProjects() {}
  /** ⟶ documento que sustituye al abierto si se elimina */
  freshDoc() { return this.defaultDoc(); }
  /** ⟶ tamaño del lienzo para `doc` ([ancho, alto]) si depende del documento (formato del Lienzo libre); null = fijo */
  sizeOf(doc) { return null; }
  /** ⟶ botón de la barra para traer archivos, qué archivos acepta y qué hacer con cada uno (Miniaturas: fotos) */
  get importLabel() { return 'Imagen'; }
  get importAccept() { return 'image/*'; }
  acceptsFile(f) { return f.type.startsWith('image/'); }
  /** ⟶ un archivo elegido, soltado o pegado; target = hueco de foto donde va; devuelve la capa nueva (o null) */
  async addFile(f, target) { return this.addImageFile(f, target); }
  /** ⟶ algo propio debajo de la lista de capas (Lienzo libre: el panel «Medios») */
  buildSideExtras(aside) {}
  /** ⟶ un medio del panel soltado en el lienzo, en (x, y) */
  dropMedia(id, x, y) {}
  /* ---------- montaje ----------
     Armazón (I1.1): `titlePart` (nombre del proyecto y deshacer/rehacer; a partir de 1280 px se ve en la barra de título),
     la barra fina de iconos y `.ed-main` con capas | visor | inspector y, si el editor la tiene, la línea de tiempo abajo
     a todo lo ancho (`bottomEl`). Entre los paneles, divisores arrastrables (panes.js). */
  build() {
    const add = (label, fn, cls = 'btn') => el('button', { class: cls, type: 'button', onclick: fn }, label);
    /* botón de icono de la barra fina: el nombre (y el atajo, si lo hay) va en aria-label y title */
    const tool = (icon, label, fn, title = label) => el('button', { class: 'btn tool', type: 'button', 'aria-label': label, title, onclick: fn }, iconEl(icon));
    this.fileIn = el('input', { type: 'file', accept: this.importAccept, multiple: true, hidden: true });
    this.fileIn.onchange = async () => { const files = [...this.fileIn.files]; this.fileIn.value = ''; for (const f of files) await this.addFile(f, this._fileTarget); this._fileTarget = null; };
    this.jsonIn = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    this.jsonIn.onchange = () => { const f = this.jsonIn.files[0]; this.jsonIn.value = ''; f && this.importProject(f); };
    /* menú desplegable (componente Menu): items = [{ label, onSelect }] o render(close) con contenido propio */
    const menu = opts => mount(h(Menu, opts));
    const shapeItems = () => [
      ...SHAPE_LIST.map(([v, l]) => ({ label: l, onSelect: () => this.addShape(v) })),
      // formas que ha creado Claude (biblioteca): una sola capa que se puede dibujar trazo a trazo
      ...(LIBRARY.shapes.length ? [{ head: 'Creadas por Claude' }, ...LIBRARY.shapes.map(s => ({ label: s.nombre, title: s.descripcion || undefined, onSelect: () => this.addShape(s.id) }))] : []),
    ];
    const shapeMenu = menu({ label: 'Forma', icon: 'shape', iconOnly: true, items: shapeItems });
    this.undoB = add(iconEl('undo'), () => this.undo()); this.undoB.classList.add('icon'); this.undoB.setAttribute('aria-label', 'Deshacer'); this.undoB.title = 'Deshacer (Ctrl+Z)';
    this.redoB = add(iconEl('redo'), () => this.redo()); this.redoB.classList.add('icon'); this.redoB.setAttribute('aria-label', 'Rehacer'); this.redoB.title = 'Rehacer (Ctrl+Y)';
    // M4: el nombre del proyecto se cambia desde la barra (Intro confirma, Escape deshace lo escrito)
    this.nameLabel = el('input', { class: 'projname', type: 'text', 'aria-label': 'Nombre del proyecto', title: 'Nombre del proyecto: haz clic para cambiarlo' });
    this.nameLabel.onchange = () => this.rename(this.nameLabel.value);
    this.nameLabel.onkeydown = e => { if (e.key === 'Enter') this.nameLabel.blur(); else if (e.key === 'Escape') { this.nameLabel.value = this.pname; this.nameLabel.blur(); } };
    this.projBadge = el('span', { class: 'badge', hidden: true });
    this.projBtn = add([this.projLabel, ' ', this.projBadge], () => this.openProjects());
    const topMenu = (label, items) => menu({ label, top: true, items });
    const triggerImport = () => { const L = this.selected(); this._fileTarget = L && L.type === 'image' && !L.src ? L.id : null; this.fileIn.click(); };
    const menubar = el('nav', { class: 'menubar', 'aria-label': 'Menús' },
      topMenu('Archivo', () => [
        { label: 'Nuevo proyecto', onSelect: () => this.newFromProjects() },
        { label: this.projLabel + '…', onSelect: () => this.openProjects() },
        ...(this.templates.length ? [{ label: 'Empezar desde plantilla…', onSelect: () => this.openTemplates() }] : []),
        { label: 'Cambiar nombre', onSelect: () => this.askText('Nombre del proyecto', this.pname, v => this.rename(v)) },
        { label: 'Guardar copia (.json)', disabled: !DOWNLOADS, onSelect: () => this.exportProject() },
        { label: 'Abrir copia (.json)', onSelect: () => this.jsonIn.click() },
        { label: 'Restaurar copia…', onSelect: () => abrirRestaurarCopia(this) },
        { label: 'Kit de marca…', onSelect: () => abrirKitMarca(this) },
        ...(this.motion ? [{ label: 'Espacio de medios…', onSelect: () => abrirEspacioMedios(this) }] : []),
      ]),
      topMenu('Editar', () => {
        const sel = this.selLayers();
        return [
          { label: 'Deshacer', kbd: 'Ctrl+Z', disabled: !this.history.canUndo, onSelect: () => this.undo() },
          { label: 'Rehacer', kbd: 'Ctrl+Y', disabled: !this.history.canRedo, onSelect: () => this.redo() },
          { label: 'Duplicar', kbd: 'Ctrl+D', disabled: !sel.length, onSelect: () => this.duplicateSel() },
          { label: 'Eliminar', kbd: 'Supr', disabled: !sel.length, onSelect: () => this.removeSel() },
          { label: 'Agrupar', kbd: 'Ctrl+G', disabled: sel.length < 2, onSelect: () => this.groupSel() },
          { label: 'Desagrupar', kbd: 'Ctrl+Mayús+G', disabled: !sel.some(L => L.group), onSelect: () => this.ungroupSel() },
          ...(this.motion ? [
            { label: 'Desvincular audio y vídeo', kbd: 'Ctrl+Alt+L', disabled: !this.canUnlink(), onSelect: () => this.unlinkSel() },
            { label: 'Vincular audio y vídeo', kbd: 'Ctrl+Alt+L', disabled: !this.canLink(), onSelect: () => this.linkSel() },
            { label: 'Cortar en el cabezal', kbd: 'C', disabled: !sel.length, onSelect: () => this.splitSel() },
            { label: 'Marcar tiempos…', disabled: !this.canMark(), onSelect: () => this.startMarking() },
          ] : []),
        ];
      }),
      topMenu('Insertar', () => {
        const elems = this.elementMenuItems();
        return [
          { label: 'Texto', onSelect: () => this.addText() },
          { label: this.motion ? 'Importar foto, vídeo o audio…' : 'Importar foto…', onSelect: triggerImport },
          { label: 'Forma', items: shapeItems },
          ...(this.motion ? [{ label: 'Subtítulos', onSelect: () => this.addSmart('subtitulos') }] : []),
          ...(this.motion ? [{ label: 'Transición entre clips', items: () => this.transicionItems() }] : []),
          ...(elems.length ? [{ label: 'Elemento', items: () => this.elementMenuItems() }] : []),
          ...(this.motion ? [{ label: 'Marca en el cabezal', kbd: 'M', onSelect: () => this.addMarker(this.T.t) }] : []),
        ];
      }),
      topMenu('Ver', () => [
        { label: 'Capas/Medios/Elementos', checked: this.panes.isVisible('left'), onSelect: () => this.panes.toggleVisible('left') },
        { label: 'Inspector', checked: this.panes.isVisible('right'), onSelect: () => this.panes.toggleVisible('right') },
        ...(this.motion ? [
          { label: 'Línea de tiempo', checked: this.panes.isVisible('tl'), onSelect: () => this.panes.toggleVisible('tl') },
          { label: 'Zonas que tapa el móvil', checked: this.doc?.showSafe !== false, onSelect: () => { this.doc.showSafe = this.doc.showSafe === false; this.on(true, true); } },
        ] : [
          { label: 'Guías', checked: !!(this.doc?.showSafe || this.doc?.showGrid), onSelect: () => { const next = !(this.doc.showSafe || this.doc.showGrid); this.doc.showSafe = next; this.doc.showGrid = next; this.on(true, true); } },
        ]),
        ...(this.motion ? [] : [{ label: 'Editor de animaciones', onSelect: () => this.abreMotion && this.abreMotion() }]),
        { label: 'Restablecer paneles', onSelect: () => this.panes.resetAll() },
      ]),
      topMenu('Exportar', () => [
        { label: 'Exportar…', kbd: 'Ctrl+E', onSelect: () => this.openExport() },
        ...(this.motion ? [
          { label: 'Exportar el fotograma actual en PNG', disabled: !DOWNLOADS, onSelect: () => this.exportCurrentFrame() },
          { label: 'Enviar este fotograma a Miniaturas', disabled: !this.frameVideo(), title: this.frameVideo() ? undefined : 'Pon el cabezal sobre un vídeo', onSelect: () => this.enviarFotograma() },
        ] : [
          { label: 'Revisar miniatura', onSelect: () => this.openReview() },
        ]),
      ]),
      topMenu('Ayuda', () => [
        { label: 'Atajos de teclado', kbd: '?', onSelect: () => this.showShortcuts() },
      ]));
    this.topProgBar = el('div', { style: 'width:0%' });
    this.topProg = el('div', { class: 'topprog', hidden: true, title: 'Exportando… haz clic para ver el progreso', onclick: () => this.openExport() },
      el('span', { class: 'topproglabel' }, 'Exportando…'),
      el('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Progreso de la exportación', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, this.topProgBar));
    this.saveEl = el('span', { class: 'savestate', hidden: true }); // «Guardado 12:30», «Guardando…» o «Sin guardar»
    SAVE.sub(() => this.updateSaveState());
    this.titlePart = el('div', { class: 'ed-titlepart' }, menubar, this.nameLabel, el('div', { class: 'tbgroup' }, this.saveEl, this.topProg, this.undoB, this.redoB));
    const toolbar = el('div', { class: 'ed-toolbar' },
      el('div', { class: 'tbgroup' },
        tool('text', 'Texto', () => this.addText()),
        tool('upload', this.importLabel, triggerImport),
        shapeMenu,
        this.toolbarExtra(tool, menu)),
      el('div', { class: 'tbgroup' }, this.projBtn),
      this.fileIn, this.jsonIn);
    this.canvas = el('canvas', { width: this.DW, height: this.DH, 'aria-label': 'Lienzo' });
    this.ctx = this.canvas.getContext('2d');
    this.over = el('canvas', { class: 'overlay', width: this.DW, height: this.DH, 'aria-hidden': 'true' });
    this.octx = this.over.getContext('2d');
    this.stage = el('div', { class: 'stage' + this.stageClass, tabindex: 0, 'aria-label': 'Lienzo de trabajo. Arrastra fotos aquí.' }, this.canvas, this.over);
    this.sideTabsEl = el('div', { class: 'propsstick' });
    this.layersEl = el('div', { class: 'layershost' }); // aquí se monta la lista de capas (LayerList)
    this.elemsEl = el('div', { class: 'elemshost', hidden: true }); // pestaña Elementos (I1.4)
    this.props = el('aside', { class: 'panel ed-props', 'aria-label': 'Propiedades' });
    // el visor: fitStage() ajusta el lienzo para que quepa entero en .stagebox manteniendo su proporción
    this.stageBox = el('div', { class: 'stagebox' }, this.stage);
    const stageCol = el('section', { class: 'ed-stagecol', 'aria-label': 'Visor' }, this.stageBox);
    if (window.ResizeObserver) new ResizeObserver(() => this.fitStage()).observe(this.stageBox);
    /** @type {HTMLElement | null} ⟶ panel de abajo a todo lo ancho (Lienzo libre: la línea de tiempo); lo pone buildStageExtras */
    this.bottomEl = this.bottomEl || null;
    /** @type {HTMLElement | null} ⟶ pestaña Medios (Lienzo libre); la pone buildSideExtras */
    this.poolEl = this.poolEl || null;
    this.buildStageExtras(stageCol);
    const side = el('aside', { class: 'ed-layers', 'aria-label': 'Capas, medios y elementos' }, this.sideTabsEl, this.layersEl, this.elemsEl);
    this.buildSideExtras(side);
    this.main = el('div', { class: 'ed-main' + (this.bottomEl ? ' has-bottom' : '') });
    this.panes = makePanes({ mod: this.root.dataset.mod || this.kind, host: this.main, onChange: () => { this.dirty = true; this.syncSideTabs(); if (this.doc) this.buildProps(); },
      targets: { left: side, right: this.props, ...(this.bottomEl ? { tl: this.bottomEl } : {}) } });
    this.syncSideTabs();
    const sp = this.panes.splitters;
    this.main.append(side, sp.left, stageCol, sp.right, this.props, ...(this.bottomEl ? [sp.tl, this.bottomEl] : []));
    this.root.append(this.titlePart, toolbar, this.main);
    this.modal = el('div', { class: 'dialoghost' }); // aquí se monta el componente Dialog
    this.ctxHost = el('div', { class: 'ctxhost' }); // y aquí el menú contextual de capas
    this.root.append(this.modal, this.ctxHost);
    this.bindStage();
  }
  /* escenas nuevas de Claude: insignia en el botón de proyectos hasta que se abre la lista */
  addNew(n) { this.newCount = (this.newCount || 0) + n; this.projBadge.textContent = String(this.newCount); this.projBadge.hidden = false; this.projBtn.setAttribute('aria-label', `${this.projLabel}: ${this.newCount} nuevas de Claude`); }
  clearNew() { this.newCount = 0; this.projBadge.hidden = true; this.projBtn.removeAttribute('aria-label'); }

  /* ---------- proyecto y guardado ---------- */
  async start() {
    const last = LS.get('beagu-studio-last-' + this.kind, null);
    let rec = last ? await DB.get('projects', last).catch(() => null) : null;
    if (rec) await this.loadRecord(rec);
    else await this.newProject(this.defaultDoc(), this.firstProjectName);
  }
  /* `guardar: false` cuando quien llama ya guardó lo pendiente y acaba de cambiar el registro en el disco (Claude): lo pendiente no debe pisarlo */
  async loadRecord(rec, { guardar = true } = {}) {
    if (this.blockedByExport()) return false;
    if (this.marking) this.cancelMarking();
    if (guardar) await this.flushSave(); // lo último que se tocó en el proyecto que se deja
    this._syncedT = NaN;
    this.prepareDoc(rec.doc); cleanLinks(rec.doc.layers || []); // antes de soltar el documento abierto: si el registro está dañado, esto falla sin tocar nada
    this.doc = rec.doc; this.pid = rec.id; this.pname = rec.name; this.doc.nombre = rec.name; this.pclaude = !!rec.claude; this.pfolder = rec.folder || ''; this.sel = null; this.history.reset(JSON.stringify(this.doc)); this.syncSize();
    if (this.motion) setKitActivo(kitDeDoc(this.doc)); // el kit de marca del proyecto pasa a ser el activo
    const finCarga = cargando(`Abriendo «${rec.name}»…`); // N.3: con vídeos grandes tarda; mientras, se ve que está trabajando
    try {
      await ensureImages([...imageIdsOfDoc(this.doc, { soloImagenes: true })]); // capas, originales sin recortar, fondo, medios y variantes
      await this.loadBgImage();
    } finally { finCarga(); }
    LS.set('beagu-studio-last-' + this.kind, this.pid); this.savedAt = rec.updated || 0; this.updateSaveState();
    this.refresh(true);
    return true;
  }
  /* con una exportación en marcha no se cambia de proyecto: el trabajo en vivo codifica desde el lienzo del editor */
  blockedByExport() {
    if (!EXPORT_BUSY) return false;
    toast('Espera a que termine la exportación.');
    return true;
  }
  async newProject(doc, name) {
    if (this.blockedByExport()) return false;
    if (this.marking) this.cancelMarking();
    await this.flushSave(); // sin esto, lo de los últimos 0,7 s se perdía y el temporizador guardaba el proyecto NUEVO
    this.prepareDoc(doc); cleanLinks(doc.layers || []); // antes de soltar el documento abierto
    this.doc = doc; this.pid = uid(); this.pname = name; this.doc.nombre = name; this.pclaude = false; this.pfolder = this._carpetaNueva || ''; this._carpetaNueva = undefined; this.sel = null; this.history.reset(JSON.stringify(doc)); this.syncSize();
    if (this.motion) setKitActivo(kitDeDoc(this.doc));
    await this.loadBgImage();
    await this.saveNow(); LS.set('beagu-studio-last-' + this.kind, this.pid); this.refresh(true);
    return true;
  }
  /* imagen de fondo propia del documento (I5): se guarda en IndexedDB y el documento solo lleva su id */
  async loadBgImage() {
    const id = this.doc && this.doc.bgImageId;
    if (id) await ensureImages([id]);
    this.syncBgImage();
  }
  /* el lienzo toma el tamaño del documento (16:9, vertical…); el escenario, su forma */
  syncSize() {
    const sz = this.doc && this.sizeOf(this.doc);
    if (sz) {
      const [w, h] = sz; this.stage.style.aspectRatio = `${w} / ${h}`; this.stage.classList.toggle('tall', h >= w);
      if (w !== this.DW || h !== this.DH) {
        this.DW = w; this.DH = h;
        for (const cv of [this.canvas, this.over]) { cv.width = w; cv.height = h; }
        this.dirty = true;
      }
    }
    this.fitStage();
  }
  /* a partir de 1280 px, ajusta el ancho y el alto de .stage al mayor rectángulo DW:DH que cabe en .stagebox */
  fitStage() {
    if (!this.stageBox) return;
    if (window.innerWidth < 1280) { this.stage.style.width = this.stage.style.height = ''; return; }
    const bw = this.stageBox.clientWidth, bh = this.stageBox.clientHeight;
    if (!bw || !bh) return;
    const ar = this.DW / this.DH, w = Math.min(bw, bh * ar), h = w / ar;
    this.stage.style.width = Math.round(w) + 'px';
    this.stage.style.height = Math.round(h) + 'px';
  }
  syncBgImage() { const id = this.doc && this.doc.bgImageId; this.bgImage = id && IMG.has(id) ? IMG.get(id).canvas : null; }
  scheduleSave() { clearTimeout(this._sv); this._sv = setTimeout(() => { this._sv = 0; this.saveNow(); }, 700); this.updateSaveState(); }
  /* el texto pequeño de la barra de título: en rojo «Sin guardar» si hubo un error; «Guardando…» con cambios por escribir; si no, la hora del último guardado */
  updateSaveState() {
    const e = this.saveEl; if (!e) return;
    let txt = '', error = false, tip = '';
    if (SAVE.errors.size) { txt = 'Sin guardar'; error = true; tip = 'No se ha podido guardar: ' + SAVE.motivo(SAVE.last); }
    else if (this.unsaved) txt = 'Guardando…';
    else if (this.savedAt) txt = 'Guardado ' + new Date(this.savedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    e.textContent = txt; e.hidden = !txt; e.classList.toggle('error', error); e.title = tip;
    if (error) e.setAttribute('role', 'alert'); else e.removeAttribute('role');
  }
  /* hay algo sin guardar del todo: un guardado a la espera, un cambio de las flechas por confirmar o un guardado en curso */
  get unsaved() { return !!(this._sv || this._nk || this._nsave); }
  /* hay trabajo en marcha que se perdería al cerrar la pestaña (un guardado pendiente o una transcripción) */
  get busyWork() { return this.unsaved || !!this.transc || !!this.imp; }
  /* guarda YA lo pendiente (sin esperar los 700 ms) y espera a que termine; hay que llamarlo antes de dejar el proyecto abierto */
  async flushSave() {
    if (this._nk) { clearTimeout(this._nk); this._nk = 0; if (this.doc) this.commit(); } // el cambio de las flechas, confirmado ya
    if (this._sv) { clearTimeout(this._sv); this._sv = 0; await this.saveNow(); }
    else if (this._lastSave) await this._lastSave;
  }
  thumbOf(doc = this.doc) {
    const [DW, DH] = this.sizeOf(doc) || [this.DW, this.DH], tw = 320, th = Math.round(tw * DH / DW), tc = newCanvas(tw, th), c = tc.getContext('2d');
    c.scale(tw / DW, th / DH); this.renderDoc(c, this.thumbTime(doc), false, doc);
    return tc.toDataURL('image/jpeg', .7);
  }
  /* la misma miniatura, esperando a lo que tarda en cargar (Motion: los vídeos) */
  async thumbOfAsync(doc) { return this.thumbOf(doc); }
  /* ¿la miniatura que se pinta ahora ya lleva todo (Motion: los vídeos cargados en su instante)? */
  thumbListo(doc) { return true; }
  /* rehace la miniatura de un proyecto guardado sin abrirlo (los de Claude llegan antes de que sus vídeos estén cargados) */
  async refrescarMiniatura(id, doc) {
    try {
      const thumb = await this.thumbOfAsync(doc);
      const p = await DB.cambiar('projects', id, r => (JSON.stringify(r.doc) === JSON.stringify(doc) ? Object.assign(r, { thumb, thumbVideo: true }) : null)); if (!p) return null; // ha cambiado mientras: lo pinta su propio guardado
      PROJECTS_CHANGED();
      return thumb;
    } catch (e) { return null; /* se queda la miniatura de antes */ }
  }
  async saveNow() {
    if (!this.doc) return;
    clearTimeout(this._sv); this._sv = 0; // lo que hubiera a la espera queda guardado con esto
    // en «Marcar tiempos» el documento vivo lleva Infinity (JSON lo guarda como null): se guarda la copia de antes de empezar a marcar
    const doc = this.marking ? this.marking.docBackup : this.doc;
    // N.5: si no ha cambiado nada desde el último guardado, no se renderiza la miniatura ni se escribe
    const texto = this.serialize(doc), clave = [this.pid, this.pname, this.pclaude ? 1 : 0, this.pfolder || '', texto].join('');
    if (clave === this._saveKey) return;
    const rec = { id: this.pid, schemaVersion: SCHEMA_VERSION, kind: this.kind, name: this.pname, updated: Date.now(), doc: JSON.parse(texto), thumb: this.thumbOf(doc), thumbVideo: this.thumbListo(doc), ...(this.pclaude ? { claude: true } : {}), ...(this.pfolder ? { folder: this.pfolder } : {}) };
    this._nsave++; this.updateSaveState();
    const p = DB.safe(DB.put('projects', rec), 'projects'); // si falla: aviso persistente y «Sin guardar» en rojo
    this._lastSave = p;
    const ok = await p;
    this._nsave--; if (ok) { this.savedAt = rec.updated; this._saveKey = clave; } this.updateSaveState();
    PROJECTS_CHANGED(ok ? rec : null);
  }
  /* guarda una escena de Claude sin abrirla; devuelve su id.
     Si Claude ya había creado un proyecto con ese nombre en este módulo, lo sustituye (mismo id);
     nunca toca los proyectos que no ha creado Claude. Si es el que está abierto, se recarga.
     carpeta: la que pide el conector; si no pide ninguna, se conserva la que tuviera el proyecto sustituido y, si no tenía, carpetaDefecto. */
  async storeProject(doc, name, { carpeta = '', carpetaDefecto = '' } = {}) {
    const prev = (await DB.all('projects').catch(() => [])).find(p => p.kind === this.kind && p.claude && p.name === name);
    const id = prev ? prev.id : uid();
    const abierta = !!prev && prev.id === this.pid, folder = carpeta || (prev && prev.folder) || carpetaDefecto || '';
    if (abierta && EXPORT_BUSY) throw new Error('hay una exportación en marcha'); // la bandeja lo reintenta
    if (abierta) { if (this.marking) this.cancelMarking(); await this.flushSave(); } // lo último del usuario, antes de sustituirlo (y que ningún guardado pendiente pise lo de Claude)
    await DB.put('projects', { id, schemaVersion: SCHEMA_VERSION, kind: this.kind, name, updated: Date.now(), doc: clone(doc), thumb: this.thumbOf(doc), claude: true, ...(folder ? { folder } : {}) });
    if (abierta) await this.loadRecord(await DB.get('projects', id), { guardar: false });
    PROJECTS_CHANGED();
    this.refrescarMiniatura(id, clone(doc)); // sin esperar: la bandeja sigue con la siguiente orden
    return { id, replaced: !!prev, abierta };
  }
  /* orden «carpetas» de la bandeja: pone en `carpeta` ('' = sin carpeta) todos los proyectos de este módulo con ese nombre,
     sin tocar su contenido ni su fecha. Si uno es el abierto, antes se guarda lo pendiente y su carpeta pasa también al editor. Devuelve cuántos */
  async ponerEnCarpeta(name, carpeta) {
    const todos = (await DB.all('projects').catch(() => [])).filter(p => p.kind === this.kind && p.name === name);
    for (const p of todos) {
      if (p.id === this.pid) { await this.flushSave(); Object.assign(p, await DB.get('projects', p.id)); this.pfolder = carpeta; }
      if (carpeta) p.folder = carpeta; else delete p.folder;
      await DB.put('projects', p);
    }
    return todos.length;
  }
  /* orden «editar» de la bandeja: cambia solo lo pedido en el proyecto de Claude con ese nombre (si está abierto, se recarga).
     Devuelve null si no lo encuentra, o { id, avisos } */
  async editClaudeProject(name, orden, { aMano = false } = {}) {
    // aMano (F-30): también los proyectos que hizo el usuario (el más reciente con ese nombre), pero siempre con una copia de seguridad antes
    const p = (await DB.all('projects').catch(() => [])).filter(r => r.kind === this.kind && r.name === name && (aMano || r.claude)).sort((a, b) => b.updated - a.updated)[0]; if (!p) return null;
    if (p.id === this.pid && EXPORT_BUSY) throw new Error('hay una exportación en marcha'); // la bandeja lo reintenta
    if (p.id === this.pid) { if (this.marking) this.cancelMarking(); await this.flushSave(); Object.assign(p, await DB.get('projects', p.id)); } // con lo último que haya tocado el usuario
    if (!p.claude) await this.copiaAntesDeEditar(); // sin copia no se toca un proyecto del usuario (la bandeja lo reintenta)
    const { doc, avisos } = applyEdits(p.doc, orden, this.kind);
    if (orden && orden.subtitular && typeof orden.subtitular === 'object' && this.subtitularOrden) await this.subtitularOrden(doc, orden.subtitular, avisos); // «subtitular_pista» del conector (Fase I.3)
    await DB.put('projects', Object.assign(p, { doc, updated: Date.now(), thumb: this.thumbOf(doc) }));
    if (p.id === this.pid) { await this.loadRecord(p, { guardar: false }); }
    PROJECTS_CHANGED();
    this.refrescarMiniatura(p.id, clone(doc));
    return { id: p.id, avisos };
  }
  /* copia de seguridad en disco (K.6) justo antes de que Claude edite un proyecto hecho a mano; espera si hay otra en curso y falla si no se puede hacer */
  async copiaAntesDeEditar() {
    let r = null;
    for (let i = 0; i < 20; i++) { r = await hacerCopia({ forzar: true }); if (!r.ocupada) break; await new Promise(f => setTimeout(f, 500)); }
    if (!r || !r.ok) throw new Error(r && r.sinServidor ? 'no hay servidor para guardar la copia de seguridad previa' : 'no se ha podido hacer la copia de seguridad previa');
  }
  /* quita los proyectos de Claude con ese nombre (orden «borrar» de la bandeja); devuelve cuántos */
  async deleteClaudeProjects(name) {
    await this.flushSave(); // lo pendiente se guarda ahora: si el proyecto abierto se borra, un guardado tardío no lo resucitaría
    const del = (await DB.all('projects').catch(() => [])).filter(p => p.kind === this.kind && p.claude && p.name === name);
    for (const p of del) await DB.del('projects', p.id);
    if (del.some(p => p.id === this.pid)) await this.newProject(this.freshDoc(), 'Sin nombre');
    if (del.length) PROJECTS_CHANGED();
    return del.length;
  }
  async openProjectById(id) {
    if (this.blockedByExport()) return false;
    if (this.marking) this.cancelMarking();
    await this.flushSave(); // antes de leer el registro: si es el mismo proyecto, que traiga lo último
    const rec = await DB.get('projects', id).catch(() => null); if (!rec) { toast('No se encuentra ese proyecto.'); return false; }
    return this.loadRecord(rec);
  }
  /* burst: una pulsación de ráfaga (↑/↓ en un campo numérico, flechas en un deslizador): las seguidas en menos de 400 ms cuentan como un solo paso de deshacer */
  commit(burst = false) {
    cleanLinks(this.doc.layers); // un vínculo solo vale entre dos capas de vídeo o audio
    compactGroups(this.doc); // las capas de un grupo, siempre seguidas (su carpeta en la lista)
    const snap = this.serialize(), now = performance.now();
    if (burst && this._bt != null && now - this._bt < 400 && this.history.past.length >= 2) this.history.replaceTop(snap); else this.history.push(snap);
    this._bt = burst ? now : null;
    this.updateUndo(); this.scheduleSave();
  }
  /* botón «Deshacer» de un aviso (L.6): solo deshace lo que el aviso anuncia; si se ha hecho otra cosa entre medias, no toca nada y lo dice */
  undoDeAviso() {
    const top = this.history.past[this.history.past.length - 1];
    return { label: 'Deshacer', fn: () => {
      if (this.history.past[this.history.past.length - 1] === top) this.undo();
      else toast('Ya has hecho otros cambios después: no se deshace nada. Usa Editar › Deshacer si aún quieres volver atrás.', 6000, null, 'info');
    } };
  }
  /* una ráfaga de flechas aún sin confirmar (400 ms) se confirma antes de deshacer o rehacer: así Ctrl+Z la deshace entera y no dos pasos */
  flushBurst() { if (this._nk) { clearTimeout(this._nk); this._nk = 0; this.commit(); } }
  undo() { this.flushBurst(); if (this.marking) this.cancelMarking(); const s = this.history.undo(); if (s === null) return; this.doc = JSON.parse(s); this.afterHist(); }
  redo() { this.flushBurst(); if (this.marking) this.cancelMarking(); const s = this.history.redo(); if (s === null) return; this.doc = JSON.parse(s); this.afterHist(); }
  afterHist() { this._syncedT = NaN; this.cancelReview(true); this.syncSize(); this.syncBgImage(); if (this.motion) setKitActivo(kitDeDoc(this.doc)); if (this.sel && !this.layer(this.sel)) this.sel = null;
    if (this.doc.nombre && this.doc.nombre !== this.pname) this.pname = this.doc.nombre; // el nombre del proyecto también se deshace
    this.refresh(true); this.scheduleSave(); }
  /* H.1: el kit de marca del proyecto abierto (y, con él, el activo); sin campo = Mi canal, así que ese se quita del documento */
  setKitProyecto(id) {
    if (!idValido(id)) return;
    if (this.motion && kitDeDoc(this.doc) !== id) { if (id === KIT_DEFECTO) delete this.doc.kit; else this.doc.kit = id; this.commit(); }
    setKitActivo(id);
  }
  updateUndo() { this.undoB.disabled = !this.history.canUndo; this.redoB.disabled = !this.history.canRedo; if (document.activeElement !== this.nameLabel) this.nameLabel.value = this.pname; }

  /* ---------- capas ---------- */
  layer(id) { return this.doc.layers.find(l => l.id === id); }
  /* capa principal de la selección (la de las asas y el panel cuando solo hay una) */
  selected() { return this.sel ? this.layer(this.sel) : null; }
  /* ---------- selección múltiple: la principal (sel) y las demás (extra). Cambiar sel deja solo esa ---------- */
  get sel() { return this._sel; }
  set sel(v) { this._sel = v; this.extra?.clear(); }
  /* lo que el usuario ha seleccionado (lo que cuenta el inspector: una capa o «N capas») */
  userSelIds() { return [...new Set([this.sel, ...this.extra])].filter(id => id && this.layer(id)); }
  /* sobre lo que actúan mover, recortar, cortar, duplicar y borrar: lo seleccionado y, con ello, lo que está vinculado (un vídeo y su audio) */
  selIds() {
    const base = this.userSelIds(); if (!this.doc || !base.some(id => this.layer(id).link)) return base;
    return withLinked(this.doc.layers, base.map(id => this.layer(id))).map(L => L.id);
  }
  selLayers() { return this.selIds().map(id => this.layer(id)); }
  /* seleccionada de verdad o por estar vinculada a una seleccionada */
  isSel(id) {
    if (id === this.sel || this.extra.has(id)) return true;
    const L = this.layer(id); return !!(L && L.link && this.userSelIds().some(i => this.layer(i).link === L.link));
  }
  linkMates(L) { return linkMates(this.doc.layers, L); }
  /* selecciona estas capas (la primera queda como principal), con sus grupos */
  setSelection(ids) {
    const ls = ids.map(id => this.layer(id)).filter(Boolean).flatMap(L => withGroup(this.doc.layers, L));
    const all = [...new Set(ls.map(L => L.id))];
    this.sel = all[0] ?? null; all.slice(1).forEach(id => this.extra.add(id));
  }
  /* la capa pasa a ser la principal sin perder el resto de la selección */
  makePrimary(id) { if (id === this._sel) return; if (!this.extra.has(id)) { this.sel = id; return; } /* solo estaba seleccionada por su vínculo */ this.extra.delete(id); if (this._sel) this.extra.add(this._sel); this._sel = id; }
  /* Mayús + clic: añade o quita la capa (y su grupo) */
  toggleSel(id) {
    const L = this.layer(id); if (!L) return;
    const mates = withGroup(this.doc.layers, L).map(o => o.id);
    if (this.isSel(id)) { const gone = withLinked(this.doc.layers, withGroup(this.doc.layers, L)).map(o => o.id), rest = this.userSelIds().filter(i => !gone.includes(i)); this.sel = rest[0] ?? null; rest.slice(1).forEach(i => this.extra.add(i)); }
    else this.setSelection([...this.userSelIds(), ...mates]);
  }
  selectAll() { this.setSelection([...this.doc.layers].reverse().filter(L => !L.hidden && !L.locked && !this.trackLocked(L)).map(L => L.id)); this.refresh(false); }
  groupSel() {
    const ls = this.selLayers(); if (ls.length < 2) return;
    const g = group(ls); this.commit(); this.refresh(true);
    toast(`Agrupadas ${ls.length} capas en «${groupName(this.doc, g)}»: en la lista son una carpeta y se mueven juntas.`);
  }
  ungroupSel() { const ls = this.selLayers(); if (!ls.some(L => L.group)) return; ungroup(ls); this.commit(); this.refresh(true); toast('Grupo deshecho.'); }
  /* ---------- vídeo y audio vinculados (Ctrl+Alt+L) ----------
     Un vídeo con sonido son dos capas con el mismo `link`: se mueven, recortan, cortan y borran juntas. Desvincular las separa. */
  canUnlink() { return this.selLayers().some(L => L.link); }
  canLink() { const ls = this.selLayers(); return ls.length >= 2 && ls.every(L => L.type === 'video' || L.type === 'audio') && ls.some(L => L.type === 'audio') && !ls.every(L => L.link && L.link === ls[0].link); }
  unlinkSel() {
    const ls = this.selLayers().filter(L => L.link); if (!ls.length) return;
    ls.forEach(L => { delete L.link; }); this.commit(); this.refresh(true);
    toast('Audio y vídeo desvinculados: ahora se mueven, se recortan y se cortan por separado. Ctrl+Alt+L los vuelve a vincular.', 6000);
  }
  linkSel() {
    if (!this.canLink()) { toast('Para vincular, selecciona un vídeo y un audio (Mayús + clic en la línea de tiempo).'); return; }
    const ls = this.selLayers(), link = uid(); ls.forEach(L => { L.link = link; });
    // un vídeo cuyo sonido está en una de estas capas de audio deja de sonar por su cuenta (no se oiría dos veces)
    for (const V of ls) if (V.type === 'video' && ls.some(A => A.type === 'audio' && A.src === V.src)) V.silent = true;
    this.commit(); this.refresh(true); toast('Audio y vídeo vinculados: se mueven, se recortan y se cortan juntos.', 5000);
  }
  toggleLink() { if (this.canUnlink()) this.unlinkSel(); else this.linkSel(); }
  /* separa el audio de un vídeo que suena por su cuenta (un proyecto de antes) en su propia capa vinculada */
  separateAudio(L, auto = false, placed = null) {}
  /* clic derecho en la barra de una capa de la línea de tiempo */
  showBarMenu(e, L) {
    e.preventDefault();
    if (!this.isSel(L.id)) { this.setSelection([L.id]); this.onEditStart(); this.refresh(false); }
    const close = refocus => { render(null, this.ctxHost); if (refocus) this.stage.focus({ preventScroll: true }); };
    const items = [
      ...(this.canUnlink() ? [{ label: 'Desvincular audio y vídeo', onSelect: () => this.unlinkSel() }] : []),
      ...(this.canLink() ? [{ label: 'Vincular audio y vídeo', onSelect: () => this.linkSel() }] : []),
      ...(L.type === 'video' && !L.silent && !L.link ? [{ label: 'Separar el audio del vídeo', onSelect: () => this.separateAudio(L) }] : []),
      ...this.itemsClip(L),
      { label: 'Cortar en el cabezal', onSelect: () => this.splitSel() },
      ...(this.motion ? [
        { label: L.hidden ? 'Mostrar el clip' : 'Ocultar el clip', onSelect: () => { const v = !L.hidden; this.selLayers().forEach(o => { o.hidden = v; }); this.commit(); this.refresh(true); } },
        { label: L.locked ? 'Desbloquear el clip' : 'Bloquear el clip', onSelect: () => { const v = !L.locked; this.selLayers().forEach(o => { o.locked = v; }); this.commit(); this.refresh(true); } },
      ] : []),
      ...(this.motion && L.type === 'video' ? [{ label: 'Enviar este fotograma a Miniaturas', disabled: !this.frameVideo(L), title: this.frameVideo(L) ? undefined : 'Pon el cabezal sobre este clip', onSelect: () => this.enviarFotograma(L) }] : []),
      { label: 'Duplicar', onSelect: () => this.duplicateSel() },
      { label: 'Eliminar', onSelect: () => this.removeSel() },
    ];
    render(h(ContextMenu, { x: e.clientX, y: e.clientY, title: layerLabel(L), onClose: close, items }), this.ctxHost);
  }
  /* carpeta de un grupo: seleccionar todas sus capas, plegarla, cambiarle el nombre, ocultarla o bloquearla entera */
  selectGroup(g) { const first = this.doc.layers.find(L => L.group === g); if (first) { this.setSelection([first.id]); this.onEditStart(); this.refresh(false); } }
  toggleFolder(g) { const info = groupInfo(this.doc, g); info.closed = !info.closed; this.commit(); this.buildLayers(); }
  renameGroup(g) { this.askText('Nombre de la carpeta', groupName(this.doc, g), v => { groupInfo(this.doc, g).name = v; this.commit(); this.buildLayers(); }); }
  renameLayer(L) { if (L) this.askText('Nombre de la capa', layerLabel(L), v => { L.name = v; this.commit(); this.refresh(true); }); }
  setGroupFlag(g, k) { const ls = this.doc.layers.filter(L => L.group === g), on = !ls.every(L => L[k]); ls.forEach(L => { L[k] = on; }); this.commit(); this.refresh(true); }
  /* pregunta un texto en un diálogo (Intro guarda) */
  askText(title, value, done) {
    const inp = /** @type {HTMLInputElement} */ (el('input', { type: 'text', value, 'aria-label': title, class: 'grow' }));
    const ok = () => { const v = inp.value.trim(); this.closeModal(); if (v) done(v); };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') ok(); };
    this.showModal(title, inp, el('div', { class: 'btnrow' }, el('button', { class: 'btn primary', type: 'button', onclick: ok }, 'Guardar')));
    requestAnimationFrame(() => { inp.focus(); inp.select(); });
  }
  baseLayer(extra) {
    return Object.assign(editorDefaults.base(this.DW, this.DH, this.layerTiming(extra && extra.type)), extra);
  }
  push(L) {
    if (this._dropAt) { const [x, y] = this._dropAt; this._dropAt = null; if (L.type !== 'audio') { L.x = Math.round(x); L.y = Math.round(y); } }
    this.placeNew(L); this.sel = L.id; this.commit(); this.refresh(true);
  }
  /* varias capas de golpe (elementos rápidos y de la biblioteca); queda seleccionada la última */
  addLayers(ls, asGroup = false, alColocar = null) {
    if (!ls.length) return;
    if (this._dropAt) {
      const [x, y] = this._dropAt; this._dropAt = null;
      const B = bounds(ls);
      if (Number.isFinite(B.x0)) {
        const dx = Math.round(x - (B.x0 + B.x1) / 2), dy = Math.round(y - (B.y0 + B.y1) / 2);
        for (const L of ls) {
          if (L.type === 'audio') continue;
          L.x = Math.round(L.x + dx); L.y = Math.round(L.y + dy);
          L.keys?.x?.forEach(k => { k.v = Math.round(k.v + dx); });
          L.keys?.y?.forEach(k => { k.v = Math.round(k.v + dy); });
        }
      }
    }
    this.placeNewMany(ls);
    if (alColocar) alColocar(ls); // p. ej. el fondo de marca baja a la pista más baja
    if (asGroup && ls.length > 1) group(ls);
    this.setSelection([ls[ls.length - 1].id]); this.commit(); this.refresh(true);
  }
  /* ⟶ grupo de la biblioteca (Miniaturas: donde se diseñó, escalado al lienzo) */
  addLibraryGroup(g) { this.withCampos(g, campos => this.insertLibraryGroup(g, campos)); }
  insertLibraryGroup(g, campos) { this.addLayers(buildElement(g, { motion: false, DW: this.DW, DH: this.DH, dur: 0, campos }), true); }
  /* un grupo con campos editables (J.4) pregunta sus valores antes de insertarse; sin campos, se inserta directamente */
  withCampos(g, run) {
    if (!g.campos || !g.campos.length) return run(undefined);
    const drop = this._dropAt;
    this.showVModal('Datos de «' + g.nombre + '»', h(CamposForm, { g, onCancel: () => this.closeModal(), onAccept: campos => { this.closeModal(); this._dropAt = drop; try { run(campos); } finally { this._dropAt = null; } } }));
  }
  addQuick(q) {}
  /* elemento de la pestaña Elementos soltado en el lienzo en (x, y) */
  dropElement(spec, x, y) {
    if (!spec) return;
    this._dropAt = [x, y];
    try {
      if (spec.kind === 'quick' && this.motion) {
        const q = [...QUICK_ELEMENTS, ...TRANSITIONS].find(it => it.name === spec.name);
        if (q) this.addQuick(q);
      } else if (spec.kind === 'smart') this.addSmart(spec.type);
      else if (spec.kind === 'shape') this.addShape(spec.id);
      else if (spec.kind === 'sticker') this.addSticker({ icon: spec.id });
      else if (spec.kind === 'group') {
        const g = groupsFor(this.kind).find(it => it.id === spec.id || it.nombre === spec.id);
        if (g) this.addLibraryGroup(g);
      }
    } finally {
      this._dropAt = null;
    }
  }
  addSmart(type) {
    if (type === 'subtitulos') { // una sola capa, con una frase de ejemplo que se edita en el inspector
      const L = this.baseLayer(editorDefaults.subtitulos(this.DW, this.DH, normalizeCues([{ desde: .3, hasta: 2.6, texto: 'Aquí van tus subtítulos' }]).cues));
      L.name = 'Subtítulos'; this.push(L); return L;
    }
    const L = this.baseLayer(type === 'fases' ? editorDefaults.fases() : editorDefaults.tabla());
    if (this.motion) {
      const td = type === 'fases' ? phaseTiming(L).dur : tableTiming(L).dur;
      const need = Math.ceil((L.start + td) * 10) / 10;
      L.end = need; // R.1: dura lo que dura su animación; la escena crece sola al confirmar
    }
    this.push(L);
    return L;
  }
  addText(p = {}) { this.push(this.baseLayer(Object.assign(editorDefaults.text(this.DW / 1280), p))); }
  addShape(shape) { this.push(this.baseLayer(editorDefaults.shape(shape, this.DW / 1280))); }
  addSticker(p) { this.push(this.baseLayer(Object.assign(editorDefaults.sticker(this.DW / 1280), p))); }
  async addImageFile(file, target) {
    if (!file || !file.type.startsWith('image/')) return null;
    try { return this.placeImage(await loadImageFile(file), target); }
    catch (e) { toast('No se ha podido abrir esa imagen.'); return null; }
  }
  /* una foto ya cargada (id del registro): en el hueco `target` o como capa nueva; devuelve la capa */
  placeImage(id, target) {
    const t = target ? this.layer(target) : null;
    if (t && t.type === 'image') { t.src = id; t.cutFrom = null; this.sel = t.id; this.commit(); this.refresh(true); return t; }
    const L = this.imageLayer(id); this.push(L); return L;
  }
  /* capa nueva con la foto (sin añadirla), a un tamaño que cabe en el lienzo */
  imageLayer(id) { const rec = IMG.get(id), w = Math.min(this.DW * .6, rec.w, this.DH * .8 * rec.w / rec.h); return this.baseLayer(editorDefaults.image(id, w)); }
  /* toda la selección: eliminar y duplicar (las copias de un grupo forman un grupo nuevo, encima de las originales) */
  /* una capa bloqueada (ella o su pista) no se mueve, no se gira ni se borra: se desbloquea antes */
  frozen(L) { return !!L.locked || this.trackLocked(L); }
  removeSel() {
    const ids = new Set(this.selIds()); if (!ids.size) return;
    const fijas = this.doc.layers.filter(L => ids.has(L.id) && this.frozen(L));
    if (fijas.length) { for (const L of fijas) ids.delete(L.id); toast(ids.size ? `Se han eliminado las capas libres; ${fijas.length === 1 ? 'una capa bloqueada se ha quedado' : fijas.length + ' capas bloqueadas se han quedado'}. Desbloquéalas para eliminarlas.` : (fijas.length === 1 ? 'Esa capa está bloqueada: desbloquéala para eliminarla.' : 'Esas capas están bloqueadas: desbloquéalas para eliminarlas.')); if (!ids.size) return; }
    this.doc.layers = this.doc.layers.filter(L => !ids.has(L.id)); this.sel = null; this.commit(); this.refresh(true);
  }
  duplicateSel() {
    const ls = this.selLayers(); if (!ls.length) return;
    const a = this.doc.layers, groups = new Map(), links = new Map(), copies = [], conts = new Map(ls.filter(L => L.cont).map(L => [L.cont, 'g' + uid().slice(0, 4)])); // la copia de un contenedor de grupo es otro contenedor
    for (const L of [...ls].sort((p, q) => a.indexOf(p) - a.indexOf(q))) {
      const c = clone(L); c.id = uid(); c.x += 30; c.y += 30;
      if (c.cont) { c.cont = conts.get(L.cont); c.px = (L.px ?? L.x) + 30; c.py = (L.py ?? L.y) + 30; } if (L.en && conts.has(L.en)) c.en = conts.get(L.en);
      if (L.group) { if (!groups.has(L.group)) groups.set(L.group, uid()); c.group = groups.get(L.group); }
      if (L.link) { if (!links.has(L.link)) links.set(L.link, uid()); c.link = links.get(L.link); } // la copia de un vídeo y su audio son otra pareja
      copies.push(c);
    }
    this.placeCopies(copies, ls);
    this.setSelection(this.firstOfEachLink(copies).map(c => c.id).reverse()); this.commit(); this.refresh(true);
  }
  /* de una lista de capas, solo la primera de cada vínculo (para seleccionar un vídeo y su audio como una sola cosa: el vínculo hace el resto) */
  firstOfEachLink(ls) { const seen = new Set(); return ls.filter(L => { if (!L.link) return true; if (seen.has(L.link)) return false; seen.add(L.link); return true; }); }
  remove(id) { const L = this.layer(id); if (!L) return; const gone = new Set([id, ...linkMates(this.doc.layers, L).map(o => o.id)]); this.doc.layers = this.doc.layers.filter(l => !gone.has(l.id)); this.sel = null; this.commit(); this.refresh(true); }
  duplicate(id) { const L = this.layer(id); if (!L) return; if (L.link) { this.setSelection([id]); this.duplicateSel(); return; } const c = clone(L); c.id = uid(); c.x += 30; c.y += 30; const i = this.doc.layers.indexOf(L); this.doc.layers.splice(i + 1, 0, c); this.sel = c.id; this.commit(); this.refresh(true); }
  move(id, dir) { const a = this.doc.layers, i = a.findIndex(l => l.id === id); if (i < 0) return; const j = dir === 'top' ? a.length - 1 : dir === 'bottom' ? 0 : clamp(i + dir, 0, a.length - 1); if (j === i) return; const [L] = a.splice(i, 1); a.splice(j, 0, L); this.commit(); this.refresh(true); }

  /* ---------- render ---------- */
  /* pinta `doc` (por defecto, el abierto) con los ajustes de este editor */
  renderDoc(c, t = 0, transparent = false, doc = this.doc, extra = {}) {
    const [DW, DH] = (doc !== this.doc && this.sizeOf(doc)) || [this.DW, this.DH];
    renderScene(c, doc, { motion: this.motion, DW, DH, t, bgImage: this.bgImage, transparent, ...extra });
  }
  /* píxeles del lienzo por unidad del documento (con el zoom de la vista) */
  viewK() { return this.canvas.width / this.DW * this.view.z; }
  drawOverlay() {
    const c = this.octx; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.over.width, this.over.height);
    const k = this.viewK(), v = this.view; c.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
    const r = this.over.getBoundingClientRect(); const px = (this.over.width / Math.max(1, r.width)) / k;
    this.drawDocGuides(c, px);
    this.drawOverlayExtra(c, px);
    if (this.guides) { c.strokeStyle = '#FF3DBE'; c.lineWidth = 1 * px; c.beginPath(); for (const gx of this.guides.xs) { c.moveTo(gx, 0); c.lineTo(gx, this.DH); } for (const gy of this.guides.ys) { c.moveTo(0, gy); c.lineTo(this.DW, gy); } c.stroke(); }
    if (this.drag && this.drag.mode === 'marquee') {
      const d = this.drag, rx = Math.min(d.x0, d.x1), ry = Math.min(d.y0, d.y1), rw = Math.abs(d.x1 - d.x0), rh = Math.abs(d.y1 - d.y0);
      c.fillStyle = 'rgba(245,165,36,.08)'; c.strokeStyle = '#F5A524'; c.lineWidth = 1 * px; c.setLineDash([6 * px, 4 * px]);
      c.fillRect(rx, ry, rw, rh); c.strokeRect(rx, ry, rw, rh); c.setLineDash([]);
    }
    // varias capas: un marco de trazos por capa y un recuadro alrededor de todas (se arrastra desde dentro)
    if (this.extra.size) {
      const ls = this.selLayers().filter(S => !S.hidden && S.type !== 'audio');
      c.strokeStyle = '#F5A524'; c.lineWidth = 1 * px; c.setLineDash([6 * px, 4 * px]);
      for (const S of ls) { const { w, h } = layerBox(S); c.save(); c.translate(S.x, S.y); c.rotate((S.rot || 0) * DEG); c.strokeRect(-w / 2, -h / 2, w, h); c.restore(); }
      c.setLineDash([]);
      if (ls.length) { const B = bounds(ls), m = 6 * px; c.lineWidth = 2 * px; c.strokeRect(B.x0 - m, B.y0 - m, B.x1 - B.x0 + m * 2, B.y1 - B.y0 + m * 2); }
      c.setTransform(1, 0, 0, 1, 0, 0); return;
    }
    const L = this.selected(); if (!L || L.hidden || L.type === 'audio') return;
    const { w, h } = layerBox(L), hs = 5.5 * px, RH = 26 * px; // M7: asas de 11 px (la zona para agarrarlas es de 24 px)
    c.save(); c.translate(L.x, L.y); c.rotate((L.rot || 0) * DEG);
    c.strokeStyle = '#F5A524'; c.lineWidth = 1 * px; c.strokeRect(-w / 2, -h / 2, w, h);
    c.beginPath(); c.moveTo(0, -h / 2); c.lineTo(0, -h / 2 - RH); c.stroke();
    c.fillStyle = '#fff'; c.strokeStyle = '#F5A524';
    for (const [x, y] of handlePts(L)) { c.beginPath(); c.rect(x - hs, y - hs, hs * 2, hs * 2); c.fill(); c.stroke(); }
    c.beginPath(); c.arc(0, -h / 2 - RH, hs * 1.15, 0, TAU); c.fill(); c.stroke();
    if (isBoxy(L)) { c.fillStyle = '#F5A524'; for (const [x, y] of [[w / 2, 0], [0, h / 2]]) { c.beginPath(); c.arc(x, y, hs * .85, 0, TAU); c.fill(); } }
    c.restore(); c.setTransform(1, 0, 0, 1, 0, 0);
  }
  /* solo se redibuja si cambia el tiempo o algo marca dirty; durante la exportación el bucle no toca el lienzo */
  frame(dt) {
    if (!this.doc) return;
    if (EXPORT_BUSY) { this.dirty = true; return; }
    if (!this.renderFrame(dt)) return;
    this.drawOverlay();
  }

  /* ---------- interacción en el lienzo ---------- */
  toDoc(e) { const r = this.canvas.getBoundingClientRect(), v = this.view, s = this.DW / Math.max(1, r.width) / v.z; return [v.x + (e.clientX - r.left) * s, v.y + (e.clientY - r.top) * s, s]; }
  /* capas que se pueden seleccionar bajo el punto (x, y), de la de delante a la de atrás */
  pickAll(x, y) { const out = [], ls = this.drawn(); for (let i = ls.length - 1; i >= 0; i--) { const L = ls[i]; if (!L.hidden && !L.locked && !this.trackLocked(L) && hitLayer(L, x, y) && (this.visibleNow(L) || L.id === this.sel)) out.push(L); } return out; }
  pick(x, y) { return this.pickAll(x, y)[0] || null; }
  /* I6: con Alt, la siguiente capa por debajo de la seleccionada (y vuelta a la de delante) */
  pickBelow(x, y) { const all = this.pickAll(x, y); if (!all.length) return null; const i = all.findIndex(l => l.id === this.sel); return all[(i + 1) % all.length]; }
  /* I6: clic derecho → menú con las capas que hay bajo el puntero */
  showLayerMenu(e) {
    const [x, y] = this.toDoc(e), all = this.pickAll(x, y), extra = this.canvasMenuExtra(all); if (!all.length && !extra.length) return;
    e.preventDefault();
    const close = refocus => { render(null, this.ctxHost); if (refocus) this.stage.focus({ preventScroll: true }); };
    render(h(ContextMenu, { x: e.clientX, y: e.clientY, title: 'Seleccionar capa', onClose: close,
      items: [...all.map(L => ({ label: layerLabel(L), current: L.id === this.sel, onSelect: () => { this.sel = L.id; this.onEditStart(); this.refresh(false); this.stage.focus({ preventScroll: true }); } })), ...extra] }), this.ctxHost);
  }
  /* M15: escribir el texto sobre el propio lienzo. Intro confirma, Mayús+Intro hace salto de línea, Escape deshace */
  editTextInline(L) {
    this.sel = L.id; this.onEditStart(); this.refresh(false);
    const r = this.canvas.getBoundingClientRect(), sr = this.stage.getBoundingClientRect(), v = this.view, s = r.width * v.z / this.DW;
    const { w, h } = layerSize(L), before = L.text;
    const ta = /** @type {HTMLTextAreaElement} */ (el('textarea', { class: 'inlineedit', 'aria-label': 'Texto de la capa', spellcheck: 'false' }));
    ta.value = L.text;
    Object.assign(ta.style, {
      left: (r.left - sr.left + (L.x - v.x) * s) + 'px', top: (r.top - sr.top + (L.y - v.y) * s) + 'px',
      width: Math.max(160, w * s + 24) + 'px', height: Math.max(40, h * s + 12) + 'px',
      transform: `translate(-50%, -50%) rotate(${L.rot || 0}deg)`,
      font: fontCss(L.font, Math.max(12, L.size * s), L.italic, L.weight), lineHeight: String(L.lh || 1.05),
      textAlign: L.align || 'center', textTransform: L.upper ? 'uppercase' : 'none', letterSpacing: (L.spacing || 0) * s + 'px',
    });
    let done = false;
    const finish = keep => {
      if (done) return; done = true;
      if (!keep) L.text = before;
      ta.remove(); this.dirty = true;
      if (keep && L.text !== before) this.on(true, true); else this.refresh(false);
      this.stage.focus({ preventScroll: true });
    };
    ta.oninput = () => { L.text = ta.value; this.dirty = true; this.buildLayers(); };
    ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
    ta.onblur = () => finish(true);
    this.stage.append(ta); ta.focus(); ta.select();
  }
  bindStage() {
    const st = this.stage;
    this.bindStageExtras(st);
    const inEditor = e => e.target instanceof Element && !!e.target.closest('.inlineedit'); // el cuadro de texto sobre el lienzo (M15)
    st.addEventListener('pointerdown', e => {
      if (e.button !== 0 || this.spaceHeld || inEditor(e) || this.marking || (e.target instanceof Element && e.target.closest('.markover'))) return;
      const [x, y, px] = this.toDoc(e); const L = this.selected();
      st.focus({ preventScroll: true });
      this.drag = e.altKey || e.shiftKey ? null : this.grabExtra(x, y, px);
      if (!this.drag && L && !this.frozen(L) && !e.altKey && !e.shiftKey && !this.extra.size) this.drag = grabHandle(L, x, y, px);
      if (!this.drag) {
        const hit = e.altKey ? this.pickBelow(x, y) : this.pick(x, y);
        if (hit) {
          let wasSel = this.isSel(hit.id);
          if (e.shiftKey) { this.toggleSel(hit.id); wasSel = false; if (!this.isSel(hit.id)) { this.refresh(false); return; } this.makePrimary(hit.id); }
          else if (e.altKey) this.sel = hit.id; // Alt: solo esa capa, aunque esté en un grupo
          else if (wasSel && this.extra.size) this.makePrimary(hit.id);
          else this.setSelection([hit.id]);
          // las demás capas seleccionadas se mueven con ella
          const others = this.selLayers().filter(o => o !== hit && !o.locked && o.type !== 'audio').map(o => ({ o, dx: o.x - hit.x, dy: o.y - hit.y }));
          this.drag = { mode: 'move', L: hit, ox: x - hit.x, oy: y - hit.y, others, narrowOnClick: wasSel && this.extra.size > 0 };
          this.refresh(false);
        } else if (!e.shiftKey && this.extra.size && this.insideSelection(x, y, px)) {
          // dentro del recuadro de varias capas (o de un grupo): se mueven todas
          const P = this.selected(), others = this.selLayers().filter(o => o !== P && !o.locked && o.type !== 'audio').map(o => ({ o, dx: o.x - P.x, dy: o.y - P.y }));
          this.drag = { mode: 'move', L: P, ox: x - P.x, oy: y - P.y, others };
        } else {
          // en un hueco: recuadro de selección (con Mayús, se suma a la que hay)
          const base = e.shiftKey ? this.userSelIds() : [];
          if (!e.shiftKey) this.sel = null;
          this.drag = { mode: 'marquee', x0: x, y0: y, x1: x, y1: y, base };
          this.refresh(false);
        }
      }
      this.onEditStart();
      st.setPointerCapture(e.pointerId); this.drag.moved = false; e.preventDefault();
    });
    st.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d) { const [x, y, px] = this.toDoc(e), L = this.selected(); st.style.cursor = (L && !L.hidden && handleCursor(L, x, y, px)) || (this.pick(x, y) ? 'move' : 'default'); return; }
      const [x, y, px] = this.toDoc(e); d.moved = true;
      if (d.mode === 'custom') { d.move(x, y, e, px); this.dirty = true; return; }
      if (d.mode === 'marquee') {
        d.x1 = x; d.y1 = y; this.dirty = true;
        // N.5: las cajas de las capas que se pueden coger se calculan una vez por arrastre (no en cada movimiento del ratón)
        if (!d.cand) d.cand = [...this.doc.layers].reverse().filter(L => !L.hidden && !L.locked && !this.trackLocked(L) && L.type !== 'audio' && this.visibleNow(L)).map(L => { const { hw, hh } = aabb(L); return { id: L.id, x0: L.x - hw, x1: L.x + hw, y0: L.y - hh, y1: L.y + hh }; });
        const x0 = Math.min(d.x0, x), x1 = Math.max(d.x0, x), y0 = Math.min(d.y0, y), y1 = Math.max(d.y0, y);
        const ids = []; for (const c of d.cand) if (c.x1 >= x0 && c.x0 <= x1 && c.y1 >= y0 && c.y0 <= y1) ids.push(c.id);
        const clave = ids.join('|');
        if (clave === d.clave) return; // la selección no ha cambiado: solo se repinta el recuadro
        d.clave = clave;
        this.setSelection([...d.base, ...ids]);
        // los paneles (lista de capas, inspector) se rehacen como mucho una vez por fotograma, no en cada movimiento
        if (!d.raf) d.raf = requestAnimationFrame(() => { d.raf = 0; if (this.drag !== d) return; this.buildLayers(); this.buildProps(); this.refreshExtra(false); });
        return;
      }
      const moving = d.mode === 'move' ? new Set([d.L, ...(d.others || []).map(m => m.o)]) : null;
      const others = d.mode === 'move' ? this.doc.layers.filter(o => !moving.has(o) && this.visibleNow(o)) : [];
      const guides = dragTo(d, x, y, e.shiftKey, { DW: this.DW, DH: this.DH, px, others });
      if (guides !== undefined) this.guides = guides;
      if (d.mode === 'move') for (const m of d.others || []) { m.o.x = d.L.x + m.dx; m.o.y = d.L.y + m.dy; }
      this.dirty = true; this.syncPropsLive();
    });
    const up = () => {
      const d = this.drag; if (!d) return;
      if (d.mode === 'marquee') { if (d.raf) cancelAnimationFrame(d.raf); this.drag = null; this.dirty = true; this.refresh(false); return; }
      if (d.mode === 'custom') { this.drag = null; if (d.moved) { d.end && d.end(); this.commit(); this.refresh(false); } this.dirty = true; return; }
      if (d.moved) { this.commit(); this.buildProps(); }
      else if (d.narrowOnClick) { this.setSelection([d.L.id]); this.refresh(false); } // clic sin mover en una capa de la selección: solo ella
      this.drag = null; this.guides = null; this.dirty = true;
    };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
    st.addEventListener('dblclick', e => {
      if (inEditor(e)) return;
      const [x, y] = this.toDoc(e); const L = this.pick(x, y); if (!L) return;
      if (L.type === 'image' && !L.src) { this._fileTarget = L.id; this.fileIn.click(); }
      else if (L.type === 'text') this.editTextInline(L);
    });
    st.addEventListener('contextmenu', e => { if (!inEditor(e)) this.showLayerMenu(e); });
    st.addEventListener('dragover', e => { e.preventDefault(); st.classList.add('dropping'); });
    st.addEventListener('dragleave', () => st.classList.remove('dropping'));
    st.addEventListener('drop', async e => {
      e.preventDefault(); st.classList.remove('dropping');
      const [x, y] = this.toDoc(e), media = e.dataTransfer?.getData('text/x-media');
      if (media) { this.dropMedia(media, x, y); return; } // desde el panel «Medios»
      const trans = e.dataTransfer?.getData('text/x-trans'), rec = trans && this.doc.transcripciones && this.doc.transcripciones.find(t => t.id === trans);
      if (rec) { this.placeTranscripcion(rec); return; } // una transcripción guardada del panel «Medios»: subtítulos desde el cabezal
      const elem = e.dataTransfer?.getData('text/x-element');
      if (elem) { try { this.dropElement(JSON.parse(elem), x, y); } catch (_) {} return; } // desde la pestaña «Elementos»
      const files = [...(e.dataTransfer?.files || [])].filter(f => this.acceptsFile(f)); if (!files.length) return;
      const hit = this.pick(x, y);
      const target = hit && hit.type === 'image' && !hit.src ? hit.id : null;
      // donde se suelta (salvo un vídeo que llena el lienzo o un audio, que no está en él)
      for (const f of files) { const L = await this.addFile(f, target); if (!target && L && L.type !== 'audio' && !(L.type === 'video' && L.frame)) { L.x = x; L.y = y; this.commit(); this.dirty = true; } }
    });
  }
  paste(e) {
    const items = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/'));
    if (!items.length) return false;
    const L = this.selected(); const target = L && L.type === 'image' && !L.src ? L.id : null;
    items.forEach(i => this.addFile(i.getAsFile(), target)); return true;
  }
  key(e) {
    const L = this.selected(), mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); this.openExport(); return true; }
    if (e.key === '?') { e.preventDefault(); this.showShortcuts(); return true; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return true; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return true; }
    if (mod && e.key.toLowerCase() === 'd' && L) { e.preventDefault(); this.duplicateSel(); return true; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); this.selectAll(); return true; }
    if (this.motion && mod && e.altKey && e.code === 'KeyL') { e.preventDefault(); this.toggleLink(); return true; } // Ctrl+Alt+L: vincular o desvincular audio y vídeo
    if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); e.shiftKey ? this.ungroupSel() : this.groupSel(); return true; }
    if (this.keyExtra(e)) return true;
    if (!L) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      // con el foco en una casilla, un color, un archivo o un botón (llegado con teclado), Supr y Retroceso son del control, no del editor
      const t = e.target instanceof Element ? e.target : null;
      if (t && (t.matches('input, select, textarea') || (t.matches('button, summary, [role=tab]') && focoConTeclado(t)))) return false;
      e.preventDefault(); this.removeSel(); return true;
    }
    if (e.key === 'Escape') {
      if (this.marking) { this.cancelMarking(); return true; }
      this.sel = null; this.refresh(false); return true;
    }
    const step = e.shiftKey ? 10 : 1, mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) { e.preventDefault(); const libres = this.selLayers().filter(S => !this.frozen(S)); if (!libres.length) return true; for (const S of libres) { S.x += mv[0]; S.y += mv[1]; } this.dirty = true; this.syncPropsLive(); clearTimeout(this._nk); this._nk = setTimeout(() => { this._nk = 0; this.commit(); }, 400); return true; }
    return false;
  }

  /* ---------- revisión del recorte ---------- */
  /* la máscara se procesa en otro hilo: si mientras tanto cambian el borde o «Invertir», o se cierra la revisión, el resultado se descarta */
  async updateReview() {
    const R = this.review; if (!R) return; const L = this.layer(R.layerId), o = IMG.get(R.orig); if (!L || !o) { this.review = null; return; }
    const key = R.edge + '|' + R.invert, n = R.seq = (R.seq || 0) + 1;
    const { alpha, preview } = await reviewMask(R.raw, { edge: R.edge, invert: R.invert });
    if (this.review !== R || R.seq !== n) return;
    R.alpha = alpha; R.alphaKey = key;
    const prev = previewWithAlpha(o.canvas, preview);
    IMG.set(R.tempId, { canvas: prev, w: prev.width, h: prev.height, orig: null });
    L.src = R.tempId; this.dirty = true;
  }
  async applyReview() {
    const R = this.review; if (!R) return; const L = this.layer(R.layerId), o = IMG.get(R.orig); if (!L || !o) return this.cancelReview();
    const a = R.alpha && R.alphaKey === R.edge + '|' + R.invert ? R.alpha : (await reviewMask(R.raw, { edge: R.edge, invert: R.invert })).alpha;
    if (this.review !== R) return;
    const cut = cutWithAlpha(o.canvas, a, !R.invert && !L.frame);
    const nid = registerCanvas(cut, uid(), R.orig);
    L.src = nid; L.cutFrom = R.orig; if (!L.frame) L.w = L.w * cut.width / o.canvas.width;
    IMG.delete(R.tempId); this.review = null; this.commit(); this.refresh(true);
    toast(R.invert ? 'Listo: has quitado a la persona y conservado el fondo.' : 'Fondo quitado. Prueba ahora el contorno blanco.');
  }
  cancelReview(silent) {
    const R = this.review; if (!R) return; const L = this.layer(R.layerId); if (L && L.src === R.tempId) L.src = R.orig;
    IMG.delete(R.tempId); this.review = null; this.dirty = true; if (!silent) this.refresh(false);
  }
  serialize(doc = this.doc) { const R = this.review; return JSON.stringify(doc, R ? (k, v) => (k === 'src' && v === R.tempId ? R.orig : v) : undefined); }

  /* ---------- panel de capas, medios y elementos (I1.4) ---------- */
  selectFromList(id, add = false) { if (add) this.toggleSel(id); else this.setSelection([id]); this.onEditStart(); this.refresh(false); }
  refresh(structural) { if (this.review && this.sel !== this.review.layerId) this.cancelReview(true); this.dirty = true; this.buildLayers(); this.buildProps(); this.refreshExtra(structural); this.updateUndo(); }
  syncSideTabs() {
    if (!this.sideTabsEl) return;
    // en Motion no hay pestaña «Capas»: hacen su papel las cabeceras de pista de la línea de tiempo
    const tabs = this.motion
      ? [['medios', 'Medios'], ['elementos', 'Elementos']]
      : [['capas', 'Capas'], ['elementos', 'Elementos']];
    let cur = this.panes?.getTab('left', tabs[0][0]) || tabs[0][0];
    if (!tabs.some(([id]) => id === cur)) cur = tabs[0][0];
    const pick = id => { this.panes?.setTab('left', id); this.syncSideTabs(); };
    render(
      h('div', { class: 'paneltabs', role: 'tablist', 'aria-label': 'Columna izquierda' },
        tabs.map(([id, label]) => h('button', {
          key: id, type: 'button', role: 'tab', class: 'ptab',
          'aria-selected': cur === id ? 'true' : 'false',
          onClick: () => pick(id),
        }, label))),
      this.sideTabsEl);
    this.layersEl.hidden = cur !== 'capas';
    if (this.poolEl) this.poolEl.hidden = cur !== 'medios';
    this.elemsEl.hidden = cur !== 'elementos';
    render(cur === 'elementos' ? h(ElementsPanel, { ed: this }) : null, this.elemsEl);
  }
  /* lista de capas y panel de propiedades: componentes Preact de panels.jsx (se repintan sin rehacer el DOM) */
  buildLayers() {
    if (!this.motion) render(h(LayerList, { ed: this, rev: this._rev = (this._rev || 0) + 1 }), this.layersEl);
    this.syncSideTabs();
  }

  /* ---------- panel de propiedades ---------- */
  syncPropsLive() {
    const L = this.selected(); if (!L) return;
    const set = (k, v) => { const i = /** @type {HTMLInputElement} */ (document.getElementById(`${this.kind}-p-${k}`)); if (i && document.activeElement !== i) i.value = String(Math.round(v * 10) / 10).replace('.', ','); };
    set('x', L.x); set('y', L.y); set('rot', L.rot || 0);
    set('kx', L.x); set('ky', L.y); set('krot', L.rot || 0); // los mismos campos en «Movimiento con fotogramas clave» (Motion)
  }
  buildProps() { render(h(PropsPanel, { ed: this, rev: this._rev = (this._rev || 0) + 1 }), this.props); }
  on = (commit, rebuild, burst) => { this.dirty = true; if (commit) this.commit(burst); if (rebuild) { this.buildLayers(); this.buildProps(); this.onRebuild(); } };
  rename(name) {
    const nuevo = (name || '').trim() || 'Sin nombre'; if (nuevo === this.pname) { this.updateUndo(); return; }
    this.pname = nuevo; this.doc.nombre = nuevo; this.commit(); this.saveNow(); // el nombre entra en el historial: Ctrl+Z lo devuelve
  }
  async exportProject() {
    const ids = [...imageIdsOfDoc(this.doc, { soloImagenes: true })]; // incluye las fotos de las variantes inactivas
    const images = {}; for (const id of ids) { const r = IMG.get(id); if (r) images[id] = r.canvas.toDataURL('image/png'); }
    await saveFile(`${(this.pname || 'proyecto').replace(/[\\/:*?"<>|]/g, '')}.json`, JSON.stringify({ app: 'beagu-studio', schemaVersion: SCHEMA_VERSION, kind: this.kind, name: this.pname, doc: JSON.parse(this.serialize()), images }));
    // los vídeos y audios pesan demasiado para la copia: hay que volver a importarlos en el otro ordenador
    if (this.doc.layers.some(L => L.type === 'video' || L.type === 'audio') || (this.doc.media || []).some(m => m.kind !== 'image')) toast('La copia .json no lleva los vídeos ni los audios: en otro ordenador tendrás que importarlos otra vez.', 8000);
  }
  /* ¿vale esta copia .json? Devuelve el motivo si no (nada se toca hasta que valga) o '' si se puede abrir */
  checkCopy(j) {
    if (!j || typeof j !== 'object' || j.app !== 'beagu-studio') return 'Ese archivo no es una copia de Beagu Studio.';
    if (j.kind !== this.kind) return j.kind ? 'Esa copia es de otro módulo. Ábrela desde su pestaña.' : 'Ese archivo no es una copia de Beagu Studio.';
    const v = j.schemaVersion === undefined ? 1 : j.schemaVersion; // las primeras copias no llevaban versión
    if (v !== SCHEMA_VERSION) return `Esa copia es de otra versión de Beagu Studio (formato ${v}; esta usa el ${SCHEMA_VERSION}) y no se puede abrir. El proyecto que tienes abierto no se ha tocado.`;
    const d = j.doc;
    if (!d || typeof d !== 'object' || !Array.isArray(d.layers)) return 'La copia está dañada: no trae las capas. El proyecto que tienes abierto no se ha tocado.';
    if (d.layers.some(L => !L || typeof L !== 'object' || typeof L.type !== 'string')) return 'La copia está dañada: alguna capa no se puede leer. El proyecto que tienes abierto no se ha tocado.';
    try { const probe = clone(d); this.prepareDoc(probe); cleanLinks(probe.layers); normalizeScene(clone(d), this.kind); }
    catch (e) { return 'La copia está dañada y no se puede abrir. El proyecto que tienes abierto no se ha tocado.'; }
    return '';
  }
  async importProject(file) {
    let j;
    try { j = JSON.parse(await file.text()); } catch (e) { toast('No se ha podido leer ese archivo: no es una copia de Beagu Studio.'); return; }
    const fallo = this.checkCopy(j); // ANTES de tocar el documento abierto
    if (fallo) { toast(fallo, 8000); return; }
    try {
      for (const [id, url] of Object.entries(j.images || {})) { const img = new Image(); img.src = url; await img.decode(); const cv = newCanvas(img.width, img.height); cv.getContext('2d').drawImage(img, 0, 0); registerCanvas(cv, id); }
      if (await this.newProject(j.doc, j.name || 'Importado')) toast('Proyecto importado.');
    } catch (e) { toast('No se ha podido abrir esa copia. El proyecto que tienes abierto no se ha tocado.', 8000); }
  }

  /* ---------- diálogos ---------- */
  /* diálogos con el componente Dialog; `body` son nodos DOM ya construidos */
  syncTopProg() {
    if (!this.topProg) return;
    const dlgOpen = !!this.modal?.querySelector('dialog[open]');
    this.topProg.hidden = !(this._exportBusy && !dlgOpen);
  }
  closeModal() {
    if (this._keepExportModal && this._exportBusy) {
      const d = this.modal?.querySelector('dialog');
      if (d?.open) d.close();
      this.syncTopProg();
      return;
    }
    this._keepExportModal = false;
    render(null, this.modal);
    this.syncTopProg();
  }
  showModal(title, ...body) {
    this._keepExportModal = false;
    render(null, this.modal);
    render(h(Dialog, { title, onClose: () => this.closeModal() }, ...body.filter(Boolean).map(node => h(DomNode, { node }))), this.modal);
    this.syncTopProg();
  }
  showVModal(title, vnode, keepOnBusy = false) {
    if (keepOnBusy && this._keepExportModal && this.modal?.querySelector('dialog')) {
      const d = /** @type {HTMLDialogElement} */ (this.modal.querySelector('dialog'));
      if (!d.open) d.showModal();
      this.syncTopProg();
      return;
    }
    this._keepExportModal = keepOnBusy;
    render(null, this.modal);
    render(h(Dialog, { title, onClose: () => this.closeModal() }, vnode), this.modal);
    this.syncTopProg();
  }
  async openProjects() {
    if (this.blockedByExport()) return;
    this.clearNew();
    this._carpetaNueva = undefined; // la carpeta de «Nueva animación» solo vale para el clic que la puso
    this.showVModal(this.projLabel, h(ProjectGallery, { ed: this }));
  }

}

export { EditorBase };

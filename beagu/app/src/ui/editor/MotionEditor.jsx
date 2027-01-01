import { MAX_DUR, clamp, clone, dec, newCanvas, uid } from '../../core/base.js';
import { useRef } from 'preact/hooks';
import { IMG } from '../../engine/assets.js';
import { EASE_LIST, IDLE_ANIMS, IN_ANIMS, OUT_ANIMS, fmtClock, parseClock } from '../../engine/anim.js';
import { layerLabel } from '../../engine/layers.js';
import { BZ_DEFAULT, KEY_EASES, KEY_EPS, animated, baseValue, keyAt, keyTimes, removeKey, setKey, shiftKeys, syncToTime, valueAt } from '../../engine/keys.js';
import { HL_STYLES, SPLIT_DELAY, SPLIT_LIST } from '../../engine/text-units.js';
import { ASPECT_LIST, aspectOf, docSize, exportSize, movFps, movScale, movSize, outScale, safeZones } from '../../model/formats.js';
import { QUICK_ELEMENTS, TRANSITIONS } from '../../model/motion-elements.js';
import { buildElement } from '../../model/scene.js';
import { LISTA, TRANS, cortes, normTrans, ponerEnTodos } from '../../model/transitions.js';
import { addTrack, clipsOn, drawOrder, ensureOrdinal, compactTracks as compact, ensureTracks, kindOf as trackKind, ordinalOf, overwriteSpan, removeTrack, placeCopies as putCopies, placeLayer, placeLayers, trackById, trackByRef, trackOf, tracksOf } from '../../model/tracks.js';
import { h, render } from 'preact';
import { editorDefaults } from '../../model/defaults.js';
import { AUD, AUDIO_EVENTS, detectBeats, ensureAudio, ensureWave, loadAudioFile, noSound, tieneSonido } from '../../services/audio.js';
import { EXPORT_BUSY, saveFile } from '../../services/export.js';
import { frameKey } from '../../engine/frame-key.js';
import { DB } from '../../services/db.js';
import { canvasFromSource, imagenGuardada } from '../../services/images.js';
import { PROJECTS_CHANGED } from '../../services/projects.js';
import { ExportQueue } from '../../services/export-queue.js';
import { MEDIA_EVENTS, checkMedia, ensureMedia, forgetMedia, hasSound, importMedia, kindOf, markFound, mediaMissing, mediaUses, mixDoc, prepareVideos, videosParaMiniatura, videoListo, syncSound, syncVideos, usarOriginales, videoClock, videoEl } from '../../services/media.js';
import { libraryItems } from './LibraryMenu.jsx';
import { MediaPool, TranscStatus } from './MediaPool.jsx';
import { TarjetaForm } from './TarjetaForm.jsx';
import { SfxSection, esSfx } from './SfxPicker.jsx';
import { makeTransport } from '../controls.js';
import { autoFileName, el, friendlyError, sinMovimiento, toast } from '../dom.js';
import { ContextMenu } from '../components/ContextMenu.jsx';
import { Check, Color, Field, FileBtn, Num, Range, Row, Section, Select, Text } from '../components/fields.jsx';
import { Icon } from '../components/Icon.jsx';
import { BgPicker, ExportPanel } from '../components/media.jsx';
import { FasesAnimFields, TablaAnimFields } from './TemplateFields.jsx';
import { ExtraAnimSection } from './ExtraSections.jsx';
import { ProjectSection } from './panels.jsx';
import { STAGGER_ORDER, stagger } from './selection.js';
import { subtitleLayer } from '../../model/subtitles.js';
import { aplicarSubtitulosPista, capaDePista, clipsDePista, recursoDeTranscripcion } from '../../model/subtitles-pista.js';
import { servidorNode, servidorUltimo } from '../../services/servidor.js';
import { separarCanales } from '../../services/canales.js';
import { usarSfx } from '../../services/sfx.js';
import { archivoEnServidor, borrarTranscripcion, leerTranscripcion, olvidarTomas, subtitularClips, transcribirArchivo } from '../../services/transcripcion.js';
import { adaptDoc, fitLayers } from './adapt.js';
import { MarcaForm } from './MarcaForm.jsx';
import { withLinked } from '../../model/links.js';
import { conKitActivo, kitDeDoc, kitJson } from '../../model/marca.js';
import { EditorBase } from './EditorBase.js';
import { Timeline } from './timeline.js';

/* ============================================================
   LIENZO LIBRE (1920×1080, o vertical, cuadrado y 4:5): reproducción, línea de tiempo, animación de
   cada capa, elementos rápidos y exportación de vídeo.
   ============================================================ */
/* R.1: lo que dura por defecto un elemento nuevo según su tipo (s); lo demás, 3 s. Un vídeo o audio dura lo que dura su archivo (lo pone placeMedia) */
const DUR_TIPO = { text: 3, shape: 3, sticker: 3, subtitulos: 3, image: 5, fases: 6, tabla: 6, video: 5, audio: 5 };
class MotionEditor extends EditorBase {
  /** @type {((cv: any, nombre: string) => Promise<any>) | null} F-18: lo conecta app.js */
  sendToThumbs = null;
  get projLabel() { return 'Mis animaciones'; }
  /* la cola de exportación (F.3) vive con el editor mientras la página esté abierta */
  get exportQueue() { return this._exportQueue || (this._exportQueue = new ExportQueue()); }
  get firstProjectName() { return 'Balance del mes'; }
  get newLabel() { return 'Nueva animación'; }
  get stageClass() { return ''; }
  get positionOpen() { return false; }

  /* un grupo de la biblioteca empieza en el cabezal; si no cabe, la animación se alarga */
  insertLibraryGroup(g, campos) {
    const start = Math.round(this.T.t * 10) / 10, need = Math.ceil(start + g.dur);
    if (this.doc.dur < need) this.doc.dur = Math.min(MAX_DUR, need);
    this.insertarConSfx(buildElement(g, { motion: true, DW: this.DW, DH: this.DH, dur: this.doc.dur, start, campos }), g.sfx, false); // g.sfx: el sonido que lleva el elemento (P.12)
  }
  buildStageExtras(stageCol) {
    const tr = el('div', { class: 'transport' });
    this.T = makeTransport(tr, { duration: () => this.doc.dur });
    this.markBtn = el('button', { class: 'btn small', type: 'button', title: 'Marcar tiempos en directo (Espacio o clic)', onclick: () => this.startMarking() }, 'Marcar tiempos');
    tr.append(this.markBtn);
    const tlRoot = el('div', { class: 'timeline', 'aria-label': 'Línea de tiempo' });
    this.timeline = new Timeline(this, tlRoot);
    // la animación se pausa mientras haya un diálogo abierto y sigue después si estaba sonando (L.7)
    let dlgs = 0, reanudar = false;
    document.addEventListener('cs-dialog', e => {
      if (/** @type {CustomEvent} */ (e).detail.open) { if (dlgs++ === 0) { reanudar = !!this.T.playing; if (reanudar) this.T.setPlaying(false); } }
      else if (dlgs > 0 && --dlgs === 0 && reanudar) { reanudar = false; this.T.setPlaying(true); }
    });
    // el reproductor, pegado debajo del lienzo; la línea de tiempo, abajo a todo lo ancho
    stageCol.append(tr); this.bottomEl = tlRoot;

    // Aviso de marcar tiempos sobre el visor
    this.markText = el('p', {}, '');
    this.markOver = el('div', { class: 'markover', hidden: true },
      this.markText,
      el('div', { class: 'btnrow' },
        el('button', { class: 'btn primary', type: 'button', onclick: e => { e.stopPropagation(); this.markNext(); } }, 'Ahora'),
        el('button', { class: 'btn', type: 'button', onclick: e => { e.stopPropagation(); this.cancelMarking(); } }, 'Cancelar')));
    this.stage.append(this.markOver);
  }
  bindStageExtras(st) {
    st.addEventListener('click', e => {
      if (this.marking && !(e.target instanceof Element && e.target.closest('.markover'))) {
        this.markNext();
      }
    });
  }

  /* ---------- pistas ---------- */
  prepareDoc(doc) { ensureTracks(doc, true); }
  placeNew(L) { placeLayer(this.doc, L); }
  placeNewMany(ls) { placeLayers(this.doc, ls); }
  placeCopies(copies) { putCopies(this.doc, copies); }
  drawn() { return drawOrder(this.doc); }
  trackLocked(L) { return !!trackOf(this.doc, L)?.locked; }
  /* clic en la cabecera de una pista: selecciona sus clips (Mayús suma) */
  selectTrack(t, add = false) {
    const ids = clipsOn(this.doc, t.id).filter(L => !L.locked).map(L => L.id); if (!ids.length) return;
    this.setSelection(add ? [...this.userSelIds(), ...ids] : ids); this.onEditStart(); this.refresh(false);
  }
  renameTrack(t) { this.askText('Nombre de la pista', t.name, v => { t.name = v.slice(0, 30); this.commit(); this.refresh(true); }); }
  /* ojo (oculta), candado (bloquea) o silencio (M) de una pista */
  toggleTrack(t, key) { if (t[key]) delete t[key]; else t[key] = true; this.commit(); this.refresh(true); }
  /* pista nueva: de vídeo, encima de la última (o en el lugar `ord`); de audio, debajo de la última */
  addTrackAt(kind, ord = Infinity) { const t = addTrack(this.doc, kind, ord); this.commit(); this.refresh(true); return t; }
  /* clic derecho en la cabecera de una pista: añadir pista encima o debajo, cambiar el nombre, eliminarla y compactar */
  showTrackMenu(e, t) {
    e.preventDefault();
    const d = this.doc, ord = ordinalOf(d, t), video = t.kind === 'video', n = clipsOn(d, t.id).length;
    const close = refocus => { render(null, this.ctxHost); if (refocus) this.stage.focus({ preventScroll: true }); };
    const del = () => {
      if (!n) { removeTrack(d, t.id); this.commit(); this.refresh(true); return; }
      const ok = el('button', { class: 'btn danger', type: 'button', onclick: () => { this.closeModal(); const ids = new Set(clipsOn(d, t.id).map(L => L.id)); d.layers = d.layers.filter(L => !ids.has(L.id)); removeTrack(d, t.id); this.sel = null; this.commit(); this.refresh(true); } }, `Eliminar la pista y ${n === 1 ? 'su clip' : 'sus ' + n + ' clips'}`);
      this.showModal('Eliminar ' + t.name, el('p', {}, `La pista ${t.name} tiene ${n === 1 ? '1 clip' : n + ' clips'}. Si la eliminas, se eliminan con ella (Ctrl+Z lo deshace).`), el('div', { class: 'btnrow' }, ok));
    };
    const items = [
      { label: 'Añadir pista encima', onSelect: () => this.addTrackAt(t.kind, video ? ord + 1 : ord) },
      { label: 'Añadir pista debajo', onSelect: () => this.addTrackAt(t.kind, video ? ord : ord + 1) },
      { label: 'Cambiar nombre…', onSelect: () => this.renameTrack(t) },
      { label: n ? `Eliminar pista y sus ${n} clips…` : 'Eliminar pista', onSelect: del },
      { label: 'Compactar pistas', onSelect: () => this.compactTracks() },
      // Fase I.2: con el servidor de Node, los subtítulos de lo que suena en la pista (siguen los cortes del montaje)
      ...(!video && servidorUltimo() && n ? [{ label: capaDePista(d, t.id) ? 'Actualizar subtítulos de la pista' : 'Subtitular pista', onSelect: () => this.subtitleTrack(t, { actualizar: !!capaDePista(d, t.id) }) }] : []),
    ];
    render(h(ContextMenu, { x: e.clientX, y: e.clientY, title: t.name, onClose: close, items }), this.ctxHost);
  }
  /* «Compactar pistas»: junta los clips que no se solapan en el menor número de pistas, sin cambiar lo que se ve */
  compactTracks() {
    const k = compact(this.doc); this.commit(); this.refresh(true);
    toast(k ? `Pistas compactadas: ${k === 1 ? 'se ha quitado 1 pista' : 'se han quitado ' + k + ' pistas'}.` : 'Las pistas ya están lo más juntas posible.', 4000);
  }
  /* al soltar clips tras arrastrarlos o recortarlos: [[clip, nº de pista o null]]. Cada uno pasa a su pista (se crean las que falten) y
     SOBRESCRIBE lo que haya debajo, como DaVinci: lo de debajo se recorta, se parte en dos o desaparece. El que llama hace el commit (un solo Deshacer) */
  dropClips(list) {
    const d = this.doc, ids = list.map(([o]) => o.id);
    for (const [o, ord] of list) if (ord != null) o.track = ensureOrdinal(d, trackKind(o), ord).id;
    let n = 0; for (const [o] of list) n += overwriteSpan(d, o.track, o.start, o.end, ids);
    return n;
  }
  /* los clips de una pista no se solapan. Lo que un cambio que no es un arrastre (el inspector, escalonar…) deja solapado pasa a una pista libre
     (la de encima si coinciden en el tiempo): no se pierde nada. Devuelve cuántos clips ha movido */
  settleOverlaps() {
    const d = this.doc; if (!d || !Array.isArray(d.layers)) return 0;
    ensureTracks(d, true);
    const by = new Map(), sel = new Set(this.selIds()), bumped = [];
    for (const L of d.layers) { if (!Number.isFinite(L.start) || !Number.isFinite(L.end)) continue; if (!by.has(L.track)) by.set(L.track, []); by.get(L.track).push(L); }
    for (const list of by.values()) {
      if (list.length < 2) continue;
      const kept = [];
      for (const C of list.sort((a, b) => a.start - b.start)) {
        const K = kept.find(k => k.start < C.end - 1e-6 && k.end > C.start + 1e-6);
        if (!K) kept.push(C);
        else if (sel.has(C.id) && !sel.has(K.id)) { bumped.push(K); kept[kept.indexOf(K)] = C; } else bumped.push(C);
      }
    }
    for (const B of bumped) { const o = ordinalOf(d, trackOf(d, B)); d.layers.splice(d.layers.indexOf(B), 1); placeLayer(d, B, { floor: o }); }
    return bumped.length;
  }

  /* ---------- tiempo ---------- */
  /* una capa nueva aparece donde está el cabezal y dura hasta el final */
  /* R.1: un elemento nuevo dura lo que le toca por su tipo (no hasta el final de la animación) y empieza en el cabezal, aunque esté pasado el final */
  layerTiming(tipo) {
    const start = Math.round(Math.max(0, this.T.t) * 10) / 10;
    return { start, end: Math.round((start + (DUR_TIPO[tipo] ?? 3)) * 10) / 10 };
  }
  /* final por defecto de un elemento rápido que se pone en t (≈ 3 s, o `s`) */
  defEnd(t, s = 3) { return Math.round((t + s) * 10) / 10; }
  thumbTime(doc) { return Math.min(doc.dur, 2.5); }
  /* miniatura con el fotograma de verdad: carga los vídeos del proyecto y espera a que estén en su instante */
  async thumbOfAsync(doc) {
    await ensureMedia(doc);
    const soltar = await videosParaMiniatura(doc, this.thumbTime(doc));
    try { return this.thumbOf(doc); } finally { soltar(); }
  }
  thumbListo(doc) {
    const t = this.thumbTime(doc);
    return doc.layers.every(L => L.type !== 'video' || L.hidden || !(t >= L.start && t <= L.end) || videoListo(L));
  }
  visibleNow(L) { return !L.hidden && this.T.t >= L.start && this.T.t <= L.end; }
  /* se edita sobre un fotograma quieto */
  onEditStart() { this.T.setPlaying(false); }
  keyExtra(e) {
    if (e.code === 'Space') {
      e.preventDefault();
      if (this.marking) { this.markNext(); return true; }
      this.T.toggle();
      return true;
    }
    if (e.code === 'Escape' && this.marking) {
      e.preventDefault();
      this.cancelMarking();
      return true;
    }
    if (this.marking) return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const T = this.T, d = this.doc, k = e.key.toLowerCase(), fr = 1 / (d.fps || 30), L = this.selected();
    // zoom de la línea de tiempo: Mayús+Z ajusta toda la animación (como en DaVinci), + acerca y - aleja
    if (e.shiftKey && e.code === 'KeyZ') { this.timeline.fit(); return true; }
    if (e.key === '+' || e.key === '=') { this.timeline.zoomBy(1.5); return true; }
    if (e.key === '-' || e.key === '_') { this.timeline.zoomBy(1 / 1.5); return true; }
    const seek = t => { T.setPlaying(false); T.t = clamp(Math.round(t / fr) * fr, 0, d.dur + Math.max(5, d.dur * .15)); this.dirty = true; };
    // J / K / L: como en los editores de vídeo; pulsar otra vez dobla la velocidad (hasta 4×)
    if (k === 'k') { T.setPlaying(false); return true; }
    if (k === 'l' || k === 'j') {
      const dir = k === 'l' ? 1 : -1, r = T.playing && Math.sign(T.rate) === dir ? Math.min(4, Math.abs(T.rate) * 2) : 1;
      T.setPlaying(true); T.rate = dir * r; return true;
    }
    const step = { Comma: -1, Period: 1, ...(L ? {} : { ArrowLeft: -1, ArrowRight: 1 }) }[e.code];
    if (step) { e.preventDefault(); seek(T.t + step * (e.shiftKey ? 1 : fr)); return true; }
    if ((k === 'q' || k === 'w') && L) {
      const s0 = L.start, e0 = L.end, f0 = L.from || 0;
      if (k === 'q') this.trimStart(L, T.t); else L.end = clamp(T.t, L.start + .1, this.maxEnd(L));
      this.mirrorClip(L, s0, e0, f0);
      this.commit(); this.refresh(); return true;
    }
    if (k === 'c') { this.splitSel(); return true; }
    if (k === 't') { const c = this.corteCerca(); if (c) this.menuTransicion(c.B); else this.avisoSinCorte(); return true; }
    if (k === 'v') { const on = this.timeline.toggleCut(); toast(on ? 'Ver lo cortado: activado. Alt + arrastrar la unión de dos clips del mismo archivo mueve el corte de los dos.' : 'Ver lo cortado: desactivado.', 3500, null, 'info'); return true; } // R.2
    if (k === 'i' || k === 'o') {
      const r = T.range || { a: 0, b: d.dur };
      if (k === 'i') r.a = Math.min(T.t, r.b - .1); else r.b = Math.max(T.t, r.a + .1);
      T.range = r; this.timeline.updatePlayhead(); toast(`Tramo I/O: ${dec(r.a, 2)} – ${dec(r.b, 2)} s. Se repite al reproducir y se puede exportar solo (Ctrl+E). X lo quita.`); return true;
    }
    if (k === 'm') { this.addMarker(T.t); return true; }
    if (k === 'x' && T.range) { T.range = null; this.timeline.updatePlayhead(); toast('Tramo I/O quitado.'); return true; }
    return false;
  }
  renderFrame(dt) {
    // reproduciendo, el cabezal va con el reloj de verdad: el sonido no espera a un fotograma lento, y con el tope de 0,1 s del bucle se quedaría atrás
    // (más de medio segundo sin pintar es que la pestaña estaba oculta: ahí no se recupera)
    const ahora = performance.now(), real = this._reloj ? (ahora - this._reloj) / 1000 : 0; this._reloj = ahora;
    if (this.T.playing && dt >= .1 && real > dt && real < .5) dt = real;
    const vt = this.T.playing && this.T.rate === 1 && !this.marking ? videoClock(this.doc, this.T.t) : null, t0 = this.T.t;
    if (this.marking) {
      this.T.tick(0);
      if (this.T.playing) {
        this.T.t += dt * this.T.rate;
        if (this.T.t > this.doc.dur) this.doc.dur = Math.min(MAX_DUR, Math.ceil(this.T.t * 10) / 10);
      }
    } else {
      this.T.tick(dt);
      if (this._verHasta != null && (!this.T.playing || this.T.t >= this._verHasta)) { this._verHasta = null; this.T.setPlaying(false); } // acaba la muestra de una transición
    }
    // un vídeo sonando marca el tiempo aunque el editor pinte lento (salvo si el bucle ha vuelto al principio)
    if (vt != null && this.T.playing && this.T.t >= t0 && vt > this.T.t - .05 && vt - this.T.t < 2) this.T.t = vt;
    if (!EXPORT_BUSY) usarOriginales(false); // N.4: terminada la exportación, vuelven las copias ligeras
    const live = this.T.playing && !EXPORT_BUSY, T = this.T;
    // en bucle (o con un tramo I/O), lo que se verá al volver al principio se prepara antes de llegar al final
    const vuelta = live && !this.marking && T.rate > 0 && (T.loop || T.range) ? { a: T.range ? T.range.a : 0, falta: ((T.range ? Math.min(T.range.b, this.doc.dur) : this.doc.dur) - T.t) / T.rate } : null;
    // el reloj que manda es el del sonido (lo que se oye no puede dar saltos): el cabezal se le acerca poco a poco y los vídeos siguen al cabezal
    const adelanto = syncSound(this.doc, this.T.t, live, this.T.rate);
    if (live && adelanto != null && vt == null && !this.marking) this.T.t += adelanto * .15;
    syncVideos(this.doc, this.T.t, live, this.T.rate, vuelta);
    if (!this.dirty && this.T.t === this._lt) return false;
    const moved = this.T.t !== this._lt, sucio = this.dirty;
    this._lt = this.T.t; this.dirty = false;
    if (this.T.t !== this._syncedT) this.syncKeys();
    // reproduciendo, un fotograma idéntico al que ya está en pantalla no se vuelve a pintar (menos gráfica y menos ventilador)
    const fk = this.T.playing ? frameKey(this.doc, this.T.t) : null;
    if (sucio || fk == null || fk !== this._fk) this.renderDoc(this.ctx, this.T.t, false, this.doc, { live: true });
    this._fk = fk; this.timeline.updatePlayhead();
    // parado en otro instante: el panel enseña los valores y las claves de ahí
    if (moved && !this.T.playing && this.selLayers().some(L => L.keys)) this.buildProps();
    return true;
  }

  /* ---------- fotogramas clave ----------
     Las capas con claves toman los valores del cabezal (para seleccionarlas, moverlas y ver sus números).
     Se apunta lo que se puso: al confirmar un cambio, lo que difiera en una propiedad animada pasa a ser una
     clave en ese instante (como el «auto-key» de los editores de vídeo). */
  syncKeys() {
    const t = this.T.t; this._syncedT = t; this._snap = new Map();
    for (const L of this.doc.layers) { if (!L.keys) continue; syncToTime(L, t); this._snap.set(L.id, Object.fromEntries(Object.keys(L.keys).map(p => [p, baseValue(L, p)]))); }
  }
  commit(burst = false) {
    this.settleOverlaps();
    if (!this.marking) this.fitDuration(); // R.1: la duración sigue al contenido en el mismo paso de deshacer
    let added = false;
    if (this._snap) for (const L of this.doc.layers) {
      const snap = this._snap.get(L.id); if (!snap || !L.keys) continue;
      // la clave va al instante del cabezal (aunque aún no se haya pintado el fotograma de ahí)
      for (const p in snap) if (L.keys[p] && Math.abs(baseValue(L, p) - snap[p]) > 1e-6) { setKey(L, p, this.T.t, baseValue(L, p)); snap[p] = baseValue(L, p); added = true; }
    }
    if (added) this._syncedT = NaN; // los demás valores, los del instante nuevo
    super.commit(burst);
    if (added) { this.timeline.build(); requestAnimationFrame(() => this.buildProps()); }
  }
  /* poner o quitar la clave de `p` en el cabezal */
  toggleKey(L, p) {
    const t = this.T.t; if (t !== this._syncedT) this.syncKeys();
    if (keyAt(L, p, t)) removeKey(L, p, t); else setKey(L, p, t, baseValue(L, p));
    this.syncKeys(); super.commit(); this.refresh(true);
  }
  seek(t) { this.T.setPlaying(false); this.T.t = clamp(t, 0, this.doc.dur + Math.max(5, this.doc.dur * .15)); this.dirty = true; } // R.1: el cabezal puede ir al espacio libre tras el final
  /* trayectoria de la capa seleccionada (si su posición tiene claves), con las claves como puntos que se arrastran */
  trajectory() {
    const L = this.selected(); if (!L || this.extra.size || L.hidden || !(animated(L, 'x') || animated(L, 'y'))) return null;
    const ts = keyTimes(L, ['x', 'y']), at = t => [animated(L, 'x') ? valueAt(L.keys.x, t) : L.x, animated(L, 'y') ? valueAt(L.keys.y, t) : L.y];
    return { L, ts, at };
  }
  drawOverlayExtra(c, px) {
    const tr = this.trajectory(); if (!tr) return;
    const { ts, at } = tr, t0 = ts[0], t1 = ts[ts.length - 1], fr = 1 / (this.doc.fps || 30);
    c.save(); c.strokeStyle = 'rgba(139,124,246,.9)'; c.lineWidth = 2 * px; c.setLineDash([2 * px, 5 * px]); c.lineCap = 'round';
    c.beginPath(); for (let t = t0; t <= t1 + 1e-9; t += fr) { const [x, y] = at(t); if (t === t0) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); c.setLineDash([]);
    for (const t of ts) {
      const [x, y] = at(t), r = 6 * px, here = Math.abs(t - this.T.t) < KEY_EPS;
      c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillStyle = here ? '#F5A524' : '#ffffff'; c.strokeStyle = '#1b1204'; c.lineWidth = 1.5 * px;
      c.fillRect(-r, -r, r * 2, r * 2); c.strokeRect(-r, -r, r * 2, r * 2); c.restore();
    }
    c.restore();
  }
  grabExtra(x, y, px) {
    const tr = this.trajectory(); if (!tr) return null;
    const kt = tr.ts.find(t => { const [kx, ky] = tr.at(t); return Math.hypot(kx - x, ky - y) < 10 * px; });
    if (kt == null) return null;
    const L = tr.L, [kx, ky] = tr.at(kt), dx = x - kx, dy = y - ky;
    return { mode: 'custom', move: (mx, my) => {
      if (animated(L, 'x') && keyAt(L, 'x', kt)) setKey(L, 'x', kt, Math.round((mx - dx) * 10) / 10);
      if (animated(L, 'y') && keyAt(L, 'y', kt)) setKey(L, 'y', kt, Math.round((my - dy) * 10) / 10);
      this.syncKeys(); this.syncPropsLive();
    }, end: () => this.syncKeys() };
  }
  refreshExtra(structural) { if (structural !== false || this.timeline.needsRebuild()) this.timeline.build(); else this.timeline.markSel(); if (structural !== false) this.renderPool(); }
  onRebuild() { this.timeline.build(); }
  /* ---------- marcar tiempos en directo (I2.2) ---------- */
  canMark() {
    if (!this.doc || EXPORT_BUSY) return false;
    const sel = this.selLayers();
    if (sel.length >= 2) return true;
    if (sel.length === 1) {
      const L = sel[0];
      if (L.type === 'fases') return Array.isArray(L.phases) && L.phases.length > 0;
      if (L.type === 'tabla') return Array.isArray(L.rows) && L.rows.length > 0;
    }
    return false;
  }
  startMarking() {
    if (EXPORT_BUSY) return;
    if (!this.canMark()) {
      toast('Selecciona dos o más capas, o una de Fases o Tabla, para marcar sus tiempos.');
      return;
    }
    const sel = this.selLayers();
    const docBackup = clone(this.doc);
    const t0 = this.T.t;

    if (sel.length === 1 && (sel[0].type === 'fases' || sel[0].type === 'tabla')) {
      const L = sel[0];
      const items = L.type === 'fases' ? L.phases : L.rows;
      items.forEach(it => { it.start = Infinity; });
      this.marking = { mode: 'template', L, items, idx: 0, docBackup, t0 };
    } else {
      const ordered = [...sel].sort((a, b) => (a.start - b.start) || (this.doc.layers.indexOf(b) - this.doc.layers.indexOf(a)));
      const items = ordered.map(L => ({
        L,
        len: Math.max(0.1, L.end - L.start),
        start0: L.start,
        keys0: L.keys ? clone(L.keys) : null,
      }));
      ordered.forEach(L => { L.start = Infinity; L.end = Infinity; });
      this.marking = { mode: 'layers', items, idx: 0, docBackup, t0 };
    }

    if (this.T.t >= this.doc.dur - 0.05) this.T.t = 0;
    this.T.setPlaying(true);
    if (this.markOver) this.markOver.hidden = false;
    this.updateMark();
    this.dirty = true;
    this.stage.focus({ preventScroll: true });
  }
  updateMark() {
    if (!this.marking || !this.markText) return;
    const { mode, idx } = this.marking;
    if (mode === 'template') {
      const it = this.marking.items[idx];
      const label = (it.name || it.label || ('FASE ' + (idx + 1))).toUpperCase();
      this.markText.textContent = `Pulsa Espacio cuando digas: ${label} (${idx + 1}/${this.marking.items.length})`;
    } else {
      const it = this.marking.items[idx];
      const label = layerLabel(it.L);
      this.markText.textContent = `Pulsa Espacio cuando digas: ${label} (${idx + 1}/${this.marking.items.length})`;
    }
  }
  markNext() {
    if (!this.marking) return;
    const t = Math.max(0, Math.round(this.T.t * 100) / 100);
    const { mode, idx } = this.marking;
    if (mode === 'template') {
      const L = this.marking.L;
      const it = this.marking.items[idx];
      it.start = Math.max(0, Math.round((t - L.start) * 100) / 100);
    } else {
      const item = this.marking.items[idx];
      const L = item.L;
      L.start = t;
      L.end = Math.round((t + item.len) * 100) / 100;
      if (item.keys0) {
        L.keys = clone(item.keys0);
        shiftKeys(L, L.start - item.start0);
      }
      if (L.end > this.doc.dur) {
        this.doc.dur = Math.min(MAX_DUR, Math.max(this.doc.dur, Math.ceil(L.end * 10) / 10));
      }
    }
    this.marking.idx++;
    if (this.marking.idx >= this.marking.items.length) {
      this.marking = null;
      if (this.markOver) this.markOver.hidden = true;
      this.T.setPlaying(false);
      this._syncedT = NaN;
      this.syncKeys();
      super.commit();
      this.refresh(true);
      toast('Tiempos guardados. Dale a «Volver al inicio» para verlo desde el principio.');
    } else {
      this.dirty = true;
      this.updateMark();
      this.timeline.build();
    }
  }
  cancelMarking() {
    if (!this.marking) return;
    this.doc = this.marking.docBackup;
    this.marking = null;
    if (this.markOver) this.markOver.hidden = true;
    this.T.setPlaying(false);
    this._syncedT = NaN;
    this.syncSize();
    this.syncBgImage();
    this.syncKeys();
    this.refresh(true);
    toast('Marcado de tiempos cancelado.');
  }

  /* ---------- marcas en la línea de tiempo: guía del ritmo (la voz, la música); las barras se imantan a ellas ---------- */
  addMarker(t) {
    const d = this.doc, fr = 1 / (d.fps || 30); t = Math.round(t / fr) * fr;
    const ms = d.markers || (d.markers = []);
    if (ms.some(m => Math.abs(m.t - t) < fr / 2)) return;
    ms.push({ t, name: 'Marca ' + (ms.length + 1) }); ms.sort((a, b) => a.t - b.t);
    this.commit(); this.timeline.build();
  }
  removeMarker(m) { this.doc.markers = (this.doc.markers || []).filter(x => x !== m); this.commit(); this.timeline.build(); }
  renameMarker(m) { this.askText('Nombre de la marca', m.name, v => { m.name = v; this.commit(); this.timeline.build(); }); }
  multiPropsExtra(ls) { const v = ls.find(L => L.type !== 'audio'); return [<StaggerSection key="stagger" ed={this} ls={ls} />, v && v.group && ls.every(L => L.group === v.group) && <SfxSection key="sfx" ed={this} L={v} />].filter(Boolean); } // un grupo seleccionado entero: el sonido del elemento
  /* los elementos rápidos están pensados en 16:9: en otro formato entran como una pieza recolocada */
  addQuick(q) {
    if (q.form === 'tarjeta') { // P.7: pregunta sus datos antes de insertarse (como los grupos con campos de la biblioteca)
      const drop = this._dropAt;
      this.showVModal(q.name, h(TarjetaForm, { ed: this, sfx: q.sfx, onCancel: () => this.closeModal(), onAccept: v => {
        this.closeModal(); this._dropAt = drop;
        try { this.insertarConSfx(q.build(this, v), v.sonido === undefined ? q.sfx : v.sonido ? { ...(q.sfx || {}), archivo: v.sonido } : null); } finally { this._dropAt = null; }
      } }));
      return;
    }
    if (q.form === 'marca') { // G.2: pregunta los campos de la pieza de marca antes de insertarla (en el formato del lienzo, sin adaptar)
      const drop = this._dropAt;
      this.showVModal(q.name, h(MarcaForm, { pieza: q.pieza, onCancel: () => this.closeModal(), onAccept: v => {
        this.closeModal(); this._dropAt = drop;
        try { this.insertarConSfx(q.build(this, v), null, false, q.pieza.abajo ? ls => this.enviarAlFondo(ls) : null); } finally { this._dropAt = null; }
      } }));
      return;
    }
    return this.insertarConSfx(q.build(this), q.sfx, !q.nativo, q.pieza && q.pieza.abajo ? ls => this.enviarAlFondo(ls) : null);
  }
  /* H.2 · el fondo de marca (rectángulo liso a lienzo completo) va en la pista de vídeo más baja, debajo del metraje: si V1 no es suya, se crea una pista nueva debajo de todo */
  enviarAlFondo(ls) {
    const d = this.doc, v1 = tracksOf(d, 'video')[0];
    for (const L of ls) {
      if (v1 && L.track === v1.id) continue;
      L.track = addTrack(d, 'video', 1).id;
    }
  }
  /* P.12 · un elemento con efecto(s) de sonido: cada uno se añade como una capa de audio del mismo grupo (se mueve y se borra con él).
     sfx = un efecto { archivo, at, dur, from?, vol?, nombre? } o una lista de ellos; si alguno falla, los demás entran igual.
     Sin el servidor de Node (que es quien tiene la biblioteca de sonidos) entra solo el elemento. Elemento y sonidos son un solo paso de Deshacer. */
  insertarConSfx(layers, sfx, ajustar = true, alColocar = null) {
    const ls = ajustar ? fitLayers(layers, aspectOf(this.doc)) : layers;
    const lista = (Array.isArray(sfx) ? sfx : sfx ? [sfx] : []).filter(x => x && x.archivo);
    if (!lista.length || !servidorUltimo()) { this.addLayers(ls, true, alColocar); return Promise.resolve(); }
    const drop = this._dropAt; this._dropAt = null; // el soltado en el lienzo se aplica al insertar, tras copiar los sonidos
    return (async () => {
      const As = [];
      for (const x of lista) { const A = await this.sfxLayer(x.archivo, ls, x); if (A) As.push(A); }
      this._dropAt = drop; try { this.addLayers([...As, ...ls], true); } finally { this._dropAt = null; }
    })();
  }
  /* capa de audio de un efecto de la biblioteca de Epidemic: lo copia a medios/ (el original no se toca), lo añade a los medios y lo decodifica.
     o = { at (s desde que entra el elemento), dur (s que suena), from, vol }; null si no se puede (con un aviso) */
  async sfxLayer(archivo, ls, o = {}) {
    let r; try { r = await usarSfx(archivo); } catch (e) { toast(friendlyError(e), 6000); return null; }
    const d = this.doc, lista = d.media || (d.media = []);
    let m = lista.find(x => x.id === r.id);
    if (!m) { m = { id: r.id, kind: 'audio', name: ('Efecto · ' + r.nombre).slice(0, 120), file: r.archivo, ...(r.dur ? { dur: r.dur } : {}) }; lista.push(m); }
    await ensureMedia(d);
    if (this.doc !== d) return null;
    const total = m.dur || (AUD.get(r.id) && Math.round(AUD.get(r.id).buffer.duration * 100) / 100) || 2; if (!m.dur) m.dur = total;
    const vis = ls.filter(L => L.type !== 'audio'), t0 = vis.length ? Math.min(...vis.map(L => L.start)) : this.T.t;
    const from = Math.min(o.from || 0, Math.max(0, total - .1)), start = Math.max(0, t0 + (o.at || 0));
    const A = this.baseLayer(editorDefaults.audio(r.id, m.name));
    if (o.nombre) A.name = String(o.nombre).slice(0, 40);
    return Object.assign(A, { start, end: start + Math.min(o.dur ?? 1.5, total - from), from, vol: o.vol ?? .8 });
  }
  /* inspector: pone, cambia o quita UN efecto de sonido del elemento (el grupo) al que pertenece L.
     `cual` = su capa de audio (por defecto, el primero que tenga); los demás no se tocan. */
  async setSfx(L, archivo, cual = undefined) {
    const d = this.doc, g = L.group, mates = g ? d.layers.filter(x => x.group === g) : [L], vis = mates.filter(x => x.type !== 'audio');
    const v = cual === undefined ? mates.find(esSfx) : cual;
    let A = null;
    if (archivo) {
      const t0 = Math.min(...vis.map(x => x.start));
      A = await this.sfxLayer(archivo, vis, v ? { at: v.start - t0, dur: v.end - v.start, vol: v.vol } : {});
      if (!A || this.doc !== d) return;
    }
    if (v) d.layers = d.layers.filter(x => x !== v);
    if (A) { A.group = g || (L.group = uid()); placeLayer(d, A); }
    this.commit(); this.refresh(true); this.renderPool();
  }
  /* inspector: un efecto más para el elemento (suena donde está el cabezal si cae dentro del elemento; si no, al entrar) */
  async addSfx(L, archivo) {
    const d = this.doc, g = L.group, mates = g ? d.layers.filter(x => x.group === g) : [L], vis = mates.filter(x => x.type !== 'audio');
    const t0 = Math.min(...vis.map(x => x.start)), t1 = Math.max(...vis.map(x => x.end)), t = this.T.t;
    const A = await this.sfxLayer(archivo, vis, { at: t > t0 && t < t1 ? Math.round((t - t0) * 100) / 100 : 0 });
    if (!A || this.doc !== d) return;
    A.group = g || (L.group = uid()); placeLayer(d, A);
    this.commit(); this.refresh(true); this.renderPool();
  }
  elementMenuItems() {
    return [
      { label: 'Subtítulos', onSelect: () => this.addSmart('subtitulos') },
      { head: 'Marca ' + kitJson(kitDeDoc(this.doc)).nombre },
      ...QUICK_ELEMENTS.filter(q => q.marca && q.kit === kitDeDoc(this.doc)).map(q => ({ label: q.name, title: q.desc || undefined, onSelect: () => this.addQuick(q) })),
      { head: 'Elementos rápidos' },
      ...QUICK_ELEMENTS.filter(q => !q.marca).map(q => ({ label: q.name, title: q.desc || undefined, onSelect: () => this.addQuick(q) })),
      { head: 'Transiciones' },
      ...TRANSITIONS.map(t => ({ label: t.name, title: t.desc || undefined, onSelect: () => this.addQuick(t) })),
      ...libraryItems(this, 'motion'),
    ];
  }
  /* F-18: el vídeo activo bajo el cabezal (el pedido, el seleccionado o el de más arriba) */
  frameVideo(L0) {
    const t = this.T.t, vivo = L => L && L.type === 'video' && !L.hidden && t >= L.start && t < L.end;
    if (L0) return vivo(L0) ? L0 : null;
    const sel = this.selLayers().find(vivo); if (sel) return sel;
    return [...this.doc.layers].reverse().find(vivo) || null;
  }
  canvasMenuExtra(all = []) {
    const L = this.frameVideo(), clip = all.find(o => o.type === 'video' || o.type === 'image') || null;
    return [...(L ? [{ label: 'Enviar este fotograma a Miniaturas', onSelect: () => this.enviarFotograma(L) }] : []), ...(clip ? this.itemsClip(clip) : [])];
  }
  /* ---------- transiciones entre dos clips seguidos (model/transitions.js) ---------- */
  /* el corte del que se habla: el del clip seleccionado (al empezar o, si no, al acabar) o el más cercano al cabezal */
  corteCerca() {
    const l = cortes(this.doc).filter(c => !this.trackLocked(c.B)), s = this.selected(); if (!l.length) return null;
    const t = this.T.t, cerca = x => Math.abs(x.at - t), suyos = s ? l.filter(c => c.B === s || c.A === s) : [];
    return (suyos.length ? suyos : l).reduce((b, c) => (cerca(c) < cerca(b) ? c : b));
  }
  avisoSinCorte() { toast('Una transición une dos vídeos o fotos seguidos de la misma pista: pégalos uno a otro y vuelve a probar.', 6000); }
  /* la pone (o la quita, con null) y enseña cómo queda */
  ponerTransicion(B, v, { todos = false } = {}) {
    const n = todos ? ponerEnTodos(this.doc, v, B.track) : 1; if (!todos) { if (v) B.trans = normTrans(v); else delete B.trans; }
    this.commit(); this.refresh(true);
    if (todos) toast(v ? `${TRANS.get(v.tipo).nombre} en ${n} cortes.` : `${n} cortes sin transición.`, 5000, this.undoDeAviso());
    if (B.trans && !sinMovimiento()) { this.T.t = Math.max(0, B.start - .7); this._verHasta = B.start + B.trans.dur + .6; this.T.setPlaying(true); }
  }
  transicionItems(B = null) {
    const c = B ? { B } : this.corteCerca(); if (!c) return [{ label: 'Pega dos clips en una pista para poder unirlos', disabled: true, onSelect: () => {} }];
    const x = c.B, tr = x.trans, seg = s => String(s).replace('.', ',') + ' s';
    return [
      ...LISTA.map(([id, nombre, desc]) => ({ label: nombre, title: desc, current: !!tr && tr.tipo === id, checked: !!tr && tr.tipo === id, onSelect: () => this.ponerTransicion(x, { tipo: id }) })),
      ...(tr ? [
        ...[...new Set([.3, TRANS.get(tr.tipo).dur, 1])].filter(s => Math.abs(s - tr.dur) > .01).map(s => ({ label: `Que dure ${seg(s)}`, onSelect: () => this.ponerTransicion(x, { tipo: tr.tipo, dur: s }) })),
        { label: 'Poner la misma en todos los cortes', onSelect: () => this.ponerTransicion(x, { ...tr }, { todos: true }) },
        { label: 'Quitar la transición', onSelect: () => this.ponerTransicion(x, null) },
      ] : []),
    ];
  }
  menuTransicion(B, e = null) {
    const boton = this.root.querySelector(`.tltrans[data-corte="${B.id}"]`), r = boton && boton.getBoundingClientRect(), p = e && e.clientX ? { x: e.clientX, y: e.clientY } : r ? { x: r.right, y: r.top } : { x: innerWidth / 2, y: innerHeight / 2 };
    const close = refocus => { render(null, this.ctxHost); if (refocus) this.stage.focus({ preventScroll: true }); };
    render(h(ContextMenu, { x: p.x, y: p.y, title: 'Transición entre los dos clips', onClose: close, items: this.transicionItems(B) }), this.ctxHost);
  }
  /* opciones del menú de un clip: la transición con el anterior */
  itemsClip(L) {
    const c = cortes(this.doc).find(x => x.B === L);
    const out = c ? [{ label: L.trans ? 'Cambiar la transición con el clip anterior…' : 'Transición con el clip anterior…', onSelect: () => this.menuTransicion(L) }] : [];
    return out;
  }
  /* el fotograma del vídeo (solo el vídeo, sin rótulos ni capas de encima) a su tamaño, con tope MAX_IMG */
  async fotogramaCanvas(L) {
    if (this.T.playing) this.T.setPlaying(false);
    await prepareVideos(this.doc, this.T.t);
    const v = videoEl(L); if (!v || !v.videoWidth) return null;
    return canvasFromSource(v);
  }
  /* «Enviar este fotograma a Miniaturas»: crea una miniatura nueva con el fotograma o lo añade a la abierta (lo decide app.js, que conoce los dos módulos) */
  async enviarFotograma(L) {
    if (this.T.playing) this.T.setPlaying(false); // el fotograma es el de ahora, no el de cuando termine de leerse
    L = this.frameVideo(L);
    if (!L) { toast('Pon el cabezal sobre un vídeo.'); return; }
    if (!this.sendToThumbs) { toast('Este módulo no está conectado a Miniaturas.'); return; }
    let cv = null;
    try { cv = await this.fotogramaCanvas(L); } catch (e) { cv = null; }
    if (!cv) { toast('No se ha podido leer el fotograma de ese vídeo.'); return; }
    await this.sendToThumbs(cv, `Fotograma · ${(L.name || L.file || 'vídeo').toString().replace(/\.[^.]+$/, '').slice(0, 40)} · ${this.T.t.toFixed(1).replace('.', ',')} s`);
  }
  async exportCurrentFrame() {
    const d = this.doc, t = this.T.t, [w, h] = [this.DW, this.DH], off = newCanvas(w, h), c = off.getContext('2d');
    await prepareVideos(d, t);
    this.renderDoc(c, t, !d.pngWithBg, d, { motionBlur: d.fps });
    const blob = await new Promise(r => off.toBlob(r, 'image/png'));
    const name = d.file || autoFileName(this.pname, 'animacion');
    await saveFile(`${name}_${t.toFixed(2).replace('.', ',')}s.png`, blob);
  }
  /* el trabajo de exportación (ver runExportJob): una copia del documento tal como está ahora, con sus ajustes.
     En la cola (queued) no se usa el lienzo del editor, que puede estar con otro proyecto cuando le toque */
  /* R.1: lo que dura la exportación sin rango: con la duración automática, hasta el final del contenido (no hasta una duración que ya sobra) */
  exportEnd(doc) {
    if (doc.durFija) return doc.dur;
    const ends = doc.layers.filter(L => Number.isFinite(L.end)).map(L => L.end); if (!ends.length) return doc.dur;
    const a = doc.audio && AUD.get(doc.audio.id), audio = a && a.buffer ? a.buffer.duration + (doc.audio.offset || 0) : 0;
    return Math.max(1, Math.min(doc.dur, Math.ceil(Math.max(...ends, audio) * 10 - 1e-6) / 10));
  }
  exportJob(kind, { filename, range = null, queued = false }) {
    const doc = clone(this.doc), [w, h] = exportSize(doc), scale = outScale(doc), bgImage = this.bgImage;
    const from = range ? clamp(range.a, 0, Math.max(0, doc.dur - .1)) : 0, to = range ? clamp(range.b, from + .05, doc.dur) : this.exportEnd(doc);
    const live = !queued && scale === 1;
    if (kind === 'mov') { // para DaVinci: a los fps exactos y al tamaño de los vídeos del usuario
      const fps = movFps(doc), sc = movScale(doc);
      return { kind, filename, fps, from, to, size: movSize(doc), scale: sc, withBg: !!doc.pngWithBg, doc,
        render: (c, t, transparent, s) => this.renderDoc(c, t, transparent, doc, { motionBlur: fps, scale: s, bgImage }),
        prepare: t => prepareVideos(doc, t), keyAt: t => frameKey(doc, t, { transparent: !doc.pngWithBg }) };
    }
    return {
      kind, filename, fps: doc.fps, from, to, size: [w, h], scale, withBg: !!doc.pngWithBg, doc,
      render: (c, t, transparent, sc) => this.renderDoc(c, t, transparent, doc, { motionBlur: doc.fps, scale: sc, bgImage }),
      prepare: t => prepareVideos(doc, t), audio: hasSound(doc) ? (dur, f) => mixDoc(doc, dur, f) : null,
      canvas: live ? this.canvas : null, afterFrame: live ? () => this.octx.clearRect(0, 0, this.DW, this.DH) : null,
    };
  }
  openExport() {
    const d = this.doc, p = this.kind + '-d-';
    this.showVModal('Exportar para DaVinci',
      <ExportPanel k={d} p={p} plain autoName={() => autoFileName(this.pname, 'animacion')} queue={this.exportQueue}
        makeJob={(kind, o) => this.exportJob(kind, o)} frameAt={() => this.T.t} getRange={() => this.T.range}
        onBusy={b => { this._exportBusy = b; this.syncTopProg(); }} onShow={() => this.openExport()} onChange={() => this.commit()}
        onProg={v => { if (this.topProgBar) { this.topProgBar.style.width = (v * 100).toFixed(1) + '%'; this.topProgBar.parentElement?.setAttribute('aria-valuenow', String(Math.round(v * 100))); } }} />,
      true);
  }

  /* ---------- medios del proyecto: importar, ponerlos en la escena, recortar y cortar ---------- */
  get importLabel() { return 'Importar'; }
  get importAccept() { return 'image/*,video/*,audio/*,.mov,.mkv,.m4a,.flac,.opus'; }
  acceptsFile(f) { return !!kindOf(f); }
  buildSideExtras(side) {
    // «Importar» del panel: solo al panel, sin ponerlo en la escena
    this.poolIn = /** @type {HTMLInputElement} */ (el('input', { type: 'file', accept: this.importAccept, multiple: true, hidden: true }));
    this.poolIn.onchange = () => { const files = [...this.poolIn.files]; this.poolIn.value = ''; this.importFiles(files); };
    this.poolEl = el('div', { class: 'poolhost' }); side.append(this.poolEl, this.poolIn);
    this.transcEl = el('div', { class: 'transchost' }); this.layersEl.before(this.transcEl); // el estado de la transcripción, bajo las pestañas
    // un vídeo que acaba de saltar a su fotograma o una vista previa que acaba de llegar
    MEDIA_EVENTS.onFrame = () => { this.dirty = true; };
    MEDIA_EVENTS.onChange = () => this.renderPool();
    MEDIA_EVENTS.onProxy = () => { toast('Copia ligera lista: el editor reproduce con ella; al exportar se usa el original.', 5000, null, 'info'); this.dirty = true; };
    MEDIA_EVENTS.onCopias = (faltan, hechas) => { // las que faltaban al abrir un proyecto: un aviso al empezar y otro al acabar
      if (faltan) toast(`Preparando ${faltan === 1 ? 'una copia ligera' : `${faltan} copias ligeras`} para que se vea fluido. Puedes seguir trabajando.`, 6000, null, 'info');
      else if (hechas) { toast('Vista previa ligera lista. Al exportar se usan los originales.', 5000, null, 'info'); this.dirty = true; }
    };
    AUDIO_EVENTS.onChange = () => { this.renderPool(); this.timeline && this.timeline.build(); }; // N.1: el sonido de un vídeo ya está leído (o no se ha podido)
    // si hay servidor de Node, salen los botones «Transcribir» (en el panel y en las capas de vídeo y audio)
    servidorNode().then(s => { if (s) { this.renderPool(); if (this.doc) this.buildProps(); } });
  }
  renderPool() { if (this.doc) { render(h(MediaPool, { ed: this, rev: this._prev = (this._prev || 0) + 1 }), this.poolEl); render(h(TranscStatus, { ed: this }), this.transcEl); } }
  mediaItem(id) { return (this.doc.media || []).find(m => m.id === id) || null; }
  pickImport() { this.poolIn.click(); }
  /* ---------- medio cuyo archivo falta (K.7) ---------- */
  /* ¿la capa usa un medio cuyo archivo ya no está? */
  isMissing(L) { return !!L && (L.type === 'video' || L.type === 'audio' || L.type === 'image') && !!L.src && mediaMissing(L.src); }
  /* al abrir el proyecto: ¿está el archivo de cada medio? (sin esperar: el proyecto se abre ya y los avisos salen cuando se sabe) */
  checkMissing() {
    checkMedia(this.doc).then(changed => { if (changed && this.doc) { this.renderPool(); this.buildProps(); this.timeline.build(); this.dirty = true; } }).catch(() => {});
  }
  /* «Buscar archivo…»: elige el archivo que sustituye al que falta */
  pickRelink(id) {
    const m = this.mediaItem(id); if (!m) return;
    const accept = m.kind === 'image' ? 'image/*' : m.kind === 'video' ? 'video/*,.mov,.mkv' : 'audio/*,.m4a,.flac,.opus';
    const inp = /** @type {HTMLInputElement} */ (el('input', { type: 'file', accept, hidden: true })); // uno por cada vez: un solo archivo, que sustituye al que falta
    inp.onchange = () => { const f = inp.files[0]; if (f) this.relinkMedia(id, f); };
    inp.click();
  }
  /* el archivo elegido pasa a ser el del medio: se reimporta con el MISMO id, así los clips que lo usan siguen donde estaban */
  async relinkMedia(id, file) {
    const m = this.mediaItem(id); if (!m) return;
    const que = { image: 'una foto', video: 'un vídeo', audio: 'un audio' }[m.kind];
    if (kindOf(file) !== m.kind) { toast(`«${file.name}» no es ${que}: elige el archivo de «${m.name}».`, 7000); return; }
    const pid = this.pid;
    if (m.kind === 'video') toast(`Cargando «${file.name}»…`, 3000);
    try {
      forgetMedia(this.doc, id);
      const n = await importMedia(file, txt => toast(txt, 4000), id);
      if (this.pid !== pid) { toast(`«${file.name}» se ha cargado, pero has cambiado de proyecto: vuelve a abrir el anterior para verlo.`, 7000); return; }
      const mm = this.mediaItem(id); if (!mm) return; // mientras tanto se ha quitado
      for (const k of ['w', 'h', 'dur']) if (n[k] != null) mm[k] = n[k];
      if (n.file) mm.file = n.file; else delete mm.file;
      await imagenGuardada(id); // la foto se guarda en segundo plano: que esté en disco antes de dar el medio por encontrado
      markFound(id);
      await ensureMedia(this.doc); // el sonido y las fotos que dependen de él
      this.commit(); this.refresh(true);
      toast(`«${mm.name}» vuelve a estar disponible.`, 4000);
    } catch (e) { toast(friendlyError(e), 9000); this.checkMissing(); }
  }
  /* «Quitar el medio»: lo quita del panel junto con los clips que lo usan (se puede deshacer) */
  removeMissingMedia(id) {
    const m = this.mediaItem(id); if (!m) return;
    const usadas = this.doc.layers.filter(L => L.src === id && (L.type === 'video' || L.type === 'audio' || L.type === 'image')).map(L => L.id);
    const gone = new Set(usadas);
    this.doc.layers = this.doc.layers.filter(L => !gone.has(L.id));
    this.doc.media = (this.doc.media || []).filter(x => x.id !== id);
    if (this.doc.transcripciones) { this.doc.transcripciones = this.doc.transcripciones.filter(t => t.medio !== id); if (!this.doc.transcripciones.length) delete this.doc.transcripciones; }
    this.sel = null; this.commit(); this.refresh(true); // sigue marcado como perdido: si se deshace, vuelve con su aviso
    toast(`«${m.name}» quitado${usadas.length ? ` con ${usadas.length} ${usadas.length === 1 ? 'clip' : 'clips'}` : ''}.`, 6000, this.undoDeAviso());
  }
  /* importa al panel sin ponerlo en la escena; devuelve el medio (o null, con un aviso) */
  async importFile(f) {
    if (kindOf(f) === 'video') toast(`Importando «${f.name}»…`, 3000);
    const pid = this.pid; // importar puede tardar minutos (ffmpeg): el medio es del proyecto donde se empezó, aunque se cambie mientras tanto
    const ctl = new AbortController(); this.imp = { name: f.name, p: 0, msg: 'Preparando…', ctl }; this.renderPool(); // N.3: barra de progreso con Cancelar
    try {
      const m = await importMedia(f, (txt, p) => { const i = this.imp; if (i) { i.msg = txt; if (p != null) i.p = p; this.renderPool(); } }, null, { signal: ctl.signal });
      if (this.pid !== pid) { // se ha cambiado de proyecto: el medio va al registro del proyecto donde se pidió, no al abierto ahora
        const ok = await this.mediaToProject(pid, m);
        toast(ok ? `«${f.name}» se ha importado al proyecto donde lo pediste, no a este.` : `«${f.name}» se ha importado, pero el proyecto donde lo pediste ya no existe.`, 8000);
        return null;
      }
      (this.doc.media || (this.doc.media = [])).push(m); this.commit(); this.renderPool();
      return m;
    } catch (e) { if (e.cancelado || ctl.signal.aborted) toast(`Importación de «${f.name}» cancelada: no se ha guardado nada.`, 5000, null, 'info'); else toast(friendlyError(e), 9000); return null; }
    finally { this.imp = null; this.renderPool(); }
  }
  cancelImport() { if (this.imp) { this.imp.ctl.abort(); this.imp.msg = 'Cancelando…'; this.renderPool(); } }
  /* añade un medio al registro guardado de un proyecto que no está abierto; false si ya no existe */
  async mediaToProject(pid, m) {
    const rec = await DB.get('projects', pid).catch(() => null); if (!rec || !rec.doc) return false;
    (rec.doc.media || (rec.doc.media = [])).push(m);
    if (!(await DB.safe(DB.put('projects', rec), 'projects'))) return false;
    PROJECTS_CHANGED();
    return true;
  }
  async importFiles(files) {
    const pid = this.pid;
    for (const f of files) {
      if (this.pid !== pid) { toast('Has cambiado de proyecto: se ha parado la importación del resto de archivos.', 7000); break; }
      await this.importFile(f);
    }
  }
  /* un archivo elegido, soltado o pegado: al panel y a la escena */
  async addFile(f, target) {
    const pid = this.pid, m = await this.importFile(f); if (!m) return null;
    if (m.kind === 'image' && target) return this.placeImage(m.id, target);
    if (m.kind === 'video') await ensureWave(m.id, m.file); // ¿tiene sonido? Si lo tiene, salen la capa de vídeo y la de audio vinculadas
    if (this.pid !== pid) return null; // se cambió de proyecto mientras se miraba el sonido: el medio ya está en el suyo
    return this.placeMedia(m);
  }
  dropMedia(id, x, y) { const m = this.mediaItem(id); if (m) this.placeMedia(m, { x, y }); }
  /* pone un medio en la escena en el instante t (por defecto, el cabezal); devuelve la capa.
     Un vídeo llena el lienzo y dura lo que dura (la animación se alarga si hace falta, hasta 10 min); un audio, hasta el final.
     track: la pista donde se ha soltado (del mismo tipo): se pone ahí y SOBRESCRIBE lo que haya debajo; sin ella, en la pista libre que toca */
  placeMedia(m, { t = null, x = null, y = null, track = null } = {}) {
    const par = m.kind === 'audio' && m.par ? this.mediaItem(m.par) : null; // P.5: un canal separado entra junto a su pareja, en dos pistas de audio vinculadas
    if (par) return this.placeCanales(m, par, t);
    const d = this.doc, fr = 1 / (d.fps || 30), start = Math.round(Math.max(0, t ?? this.T.t) / fr) * fr;
    let L, longer = 0;
    if (m.kind === 'image') { const rec = IMG.get(m.id); if (!rec) { toast('Esa foto no está cargada.'); return null; } L = this.imageLayer(m.id); if (x != null) { L.x = x; L.y = y; } }
    else if (m.kind === 'video') {
      L = this.baseLayer(editorDefaults.video(m.id, m.name, this.DW, m.h / m.w));
      Object.assign(L, { frame: true, fh: this.DH, zoom: 1, ox: 0, oy: 0 });
      const need = start + (m.dur || 5);
      if (need > d.dur) { const nd = Math.min(MAX_DUR, Math.ceil(need)); longer = need > nd ? need - nd : 0; if (nd > d.dur) { d.dur = nd; toast(`La animación pasa a durar ${nd} s para que quepa el vídeo.`, 5000); } }
    } else L = this.baseLayer(editorDefaults.audio(m.id, m.name));
    L.start = start; L.end = m.kind === 'image' ? start + 5 : start + (m.dur || 5); // R.1: una foto, 5 s; un vídeo o audio, su duración; la escena crece
    if (longer > 0) toast('El vídeo es más largo que el máximo de 10 min: se ha recortado el final.', 6000);
    // el vídeo va debajo de todo (es el metraje sobre el que van los textos); lo demás, encima.
    // Un vídeo con sonido son dos capas: la de vídeo (sin sonido propio) y, justo debajo, una de audio con el mismo tramo, vinculadas
    const row = track && trackById(d, track), onRow = row && row.kind === trackKind(L) ? row : null;
    if (onRow) { L.track = onRow.id; overwriteSpan(d, onRow.id, L.start, L.end, [L.id]); }
    if (m.kind === 'video' && onRow) {
      d.layers.push(L); const A = tieneSonido(m.id) ? this.soundLayer(L) : null; if (A) placeLayer(d, A);
      this.sel = L.id; this.commit(); this.refresh(true);
      if (!A && !noSound(m.id)) this.separateAudio(L, true, this.history.past[this.history.past.length - 1]);
    } else if (onRow) { d.layers.push(L); this.sel = L.id; this.commit(); this.refresh(true); }
    else if (m.kind === 'video') {
      const hasSnd = tieneSonido(m.id); placeLayer(this.doc, L, { mate: hasSnd ? this.soundLayer(L) : null }); // V1 (y A1) si están libres en ese tramo; si no, la pista de encima
      this.sel = L.id; this.commit(); this.refresh(true);
      // aún no sabemos si tiene sonido (el medio se puso desde el panel y no se había decodificado): se completa en cuanto se sepa, en el mismo paso de deshacer
      if (!hasSnd && !noSound(m.id)) this.separateAudio(L, true, this.history.past[this.history.past.length - 1]);
    } else this.push(L);
    this.renderPool();
    return L;
  }
  /* P.5: los dos canales separados de un micro de doble canal (L = el usuario, R = acompañante) como dos capas de audio vinculadas, cada una en su pista A; devuelve la del canal pedido */
  placeCanales(m, par, t = null) {
    const d = this.doc, fr = 1 / (d.fps || 30), start = Math.round(Math.max(0, t ?? this.T.t) / fr) * fr, link = uid();
    const [a, b] = m.canal === 'R' ? [par, m] : [m, par], dur = Math.min(a.dur || 5, b.dur || 5) || 5;
    const mk = x => Object.assign(this.baseLayer(editorDefaults.audio(x.id, x.name)), { start, end: start + (x.dur || dur), link });
    const A = mk(a), B = mk(b);
    placeLayer(d, A, { mate: B }); this.fitDuration();
    const L = m === a ? A : B; this.sel = L.id; this.commit(); this.refresh(true); this.renderPool();
    return L;
  }
  /* P.5 «Separar canales»: crea en medios/ un audio mono por cada canal del medio (L y R) y los añade al panel como pareja */
  async separarCanalesDe(m) {
    if (this._canales) return;
    const pid = this.pid; this._canales = true; toast(`Separando los canales de «${m.name}»…`, 4000);
    try {
      const archivo = await archivoEnServidor(m);
      const r = await separarCanales(archivo, { onProgreso: p => toast(`Separando los canales de «${m.name}»… ${Math.round(p * 100)} %`, 2500) });
      if (this.pid !== pid) { toast('Has cambiado de proyecto: los canales se han separado en la carpeta de medios, vuelve a pedirlo aquí.', 7000); return; }
      const base = m.name.replace(/\.[^.]+$/, '').slice(0, 90), lista = this.doc.media || (this.doc.media = []);
      for (const [x, canal, que, par] of [[r.izquierdo, 'L', 'canal izquierdo', r.derecho.id], [r.derecho, 'R', 'canal derecho', r.izquierdo.id]]) {
        const it = { id: x.id, kind: 'audio', name: `${base} · ${que}`, dur: Math.round((r.dur || m.dur || 0) * 100) / 100, file: x.archivo, canal, par };
        const i = lista.findIndex(q => q.id === x.id); if (i >= 0) lista[i] = it; else lista.push(it);
      }
      await ensureMedia(this.doc);
      this.commit(); this.renderPool();
      toast('Canales separados: «' + base + '» tiene ahora el canal izquierdo (tu voz) y el derecho. Al ponerlos en la línea de tiempo entran los dos, vinculados.', 8000);
    } catch (e) { toast(friendlyError(e), 9000); } finally { this._canales = false; }
  }
  /* la capa de audio de un vídeo: el mismo medio y el mismo tramo. Deja al vídeo sin sonido propio y a los dos vinculados */
  soundLayer(V) {
    const link = V.link || uid(), S = this.baseLayer(editorDefaults.audio(V.src, V.file));
    Object.assign(S, { start: V.start, end: V.end, from: V.from || 0, vol: V.vol ?? 1, link });
    if (V.muted) S.muted = true;
    V.link = link; V.silent = true;
    return S;
  }
  /* «Separar el audio del vídeo»: un vídeo que suena por su cuenta (de un proyecto de antes, o puesto antes de saber si tenía sonido)
     pasa a tener su audio en su propia capa vinculada. auto + placed: se hace sin avisar y se funde con el paso de deshacer de ponerlo */
  async separateAudio(L, auto = false, placed = null) {
    if (!L || L.type !== 'video' || L.link || L.silent) return;
    const id = L.id, A = AUD.get(L.src) || await ensureWave(L.src, this.mediaItem(L.src)?.file);
    if (!A) { if (!auto) toast('Ese vídeo no tiene sonido (o el navegador no puede leerlo).'); return; }
    const V = this.layer(id); if (!V || V.link || V.silent) return; // mientras tanto se ha borrado o cambiado
    placeLayer(this.doc, this.soundLayer(V), { floor: Math.max(0, ordinalOf(this.doc, trackOf(this.doc, V)) - 1) }); // en la pista A del mismo número si está libre
    if (!(auto && placed && this.history.amend(placed, this.serialize()))) this.commit(); else { this.updateUndo(); this.scheduleSave(); }
    this.refresh(true);
    if (!auto) toast('El audio ya está en su propia capa, vinculada al vídeo (Ctrl+Alt+L las separa).', 6000);
  }
  /* un clip de vídeo o audio cambia (inicio, final o trozo del archivo): lo mismo, en la misma medida, en lo que está vinculado a él.
     s0, e0, f0: lo que tenía L antes del cambio */
  mirrorClip(L, s0, e0, f0) {
    const mates = this.linkMates(L); if (!mates.length) return;
    const ds = L.start - s0, de = L.end - e0, df = (L.from || 0) - f0, dur = Math.max(this.doc.dur, L.end); if (!ds && !de && !df) return; // L puede pasar del final de la escena (la duración crece al soltar)
    for (const M of mates) { M.start = clamp(M.start + ds, 0, dur - .1); M.end = clamp(M.end + de, M.start + .1, dur); M.from = Math.max(0, (M.from || 0) + df); this.clampClip(M, dur); }
  }
  /* cambia el inicio, el final o el segundo del archivo (key: 'start' | 'end' | 'from') de un clip, con lo vinculado a él */
  setClip(L, key, x) {
    const s0 = L.start, e0 = L.end, f0 = L.from || 0;
    if (key === 'start') this.trimStart(L, x); else if (key === 'end') L.end = clamp(x, L.start + .1, this.maxEnd(L)); else L.from = x;
    this.clampClip(L); this.mirrorClip(L, s0, e0, f0);
  }
  removeMedia(id) {
    if (mediaUses(this.doc, id)) { toast('Ese medio se usa en la escena: elimina antes sus capas.'); return; }
    this.doc.media = (this.doc.media || []).filter(m => m.id !== id);
    if (this.doc.transcripciones) { this.doc.transcripciones = this.doc.transcripciones.filter(t => t.medio !== id); if (!this.doc.transcripciones.length) delete this.doc.transcripciones; } // sus transcripciones guardadas siguen en la carpeta
    this.commit(); this.renderPool();
  }
  /* ---------- transcribir (servidor de Node + Whisper): subtítulos en la línea de tiempo ---------- */
  /** Transcribe un medio (o el trozo que usa una capa) y crea los subtítulos, con la palabra que suena resaltada.
   *  `layer`: la capa de vídeo o audio (se transcribe lo que se oye en ella y los subtítulos van a su tiempo);
   *  si no, el medio entero, y los subtítulos empiezan en el cabezal. Sigue en segundo plano: se puede seguir trabajando.
   *  La transcripción queda guardada como recurso del medio (panel «Medios»): si ya estaba hecha (mismo archivo y tramo) se reutiliza.
   *  `forzar`: la hace otra vez; `crear: false` + `tramo`: solo rehace la guardada, sin poner subtítulos. */
  async transcribe(m, layer = null, { forzar = false, crear = true, tramo = null, etiqueta = '' } = {}) {
    if (this.transc) { toast('Ya se está transcribiendo otro archivo: espera a que acabe o cancélalo.', 5000); return; }
    // lo que se transcribe del archivo y dónde empiezan los subtítulos en la línea de tiempo (según el cabezal al pulsar el botón)
    const d = this.doc, pid = this.pid;
    const from = tramo ? tramo.desde : layer ? layer.from || 0 : 0, len = tramo ? tramo.dur : layer ? layer.end - layer.start : m.dur || Math.max(1, d.dur - this.T.t), at = layer ? layer.start : this.T.t;
    const srv = await servidorNode();
    if (!srv) return;
    if (!srv.whisper || !srv.whisper.listo) { toast(`Falta la transcripción (Whisper). Prepáralo en Pizarra › Ajustes › Programas que usa, o ejecuta «instalar-whisper.ps1» en la carpeta de la app.`, 10000); return; }
    const hasta = m.dur ? Math.min(m.dur, from + len) : from + len;
    const ctl = new AbortController();
    this.transc = { name: m.name, p: 0, msg: 'Preparando…', ctl, ...(etiqueta ? { etiqueta } : {}) };
    this.renderPool(); this.buildProps();
    try {
      const ruta = await archivoEnServidor(m);
      const res = await transcribirArchivo(ruta, { desde: from, hasta, forzar, signal: ctl.signal, onProgreso: (p, msg) => { const t = this.transc; if (t) { t.p = p; if (msg) t.msg = msg; this.renderPool(); } } });
      if (this.pid !== pid) { toast(`Se ha transcrito «${m.name}», pero has cambiado de proyecto: vuelve a pulsar Transcribir.`, 8000); return; } // deshacer crea otro objeto: se compara el proyecto, no el documento
      if (res.recurso) { olvidarTomas(res.recurso.archivo); this.addTranscripcion(m, res.recurso); }
      if (!crear) { this.commit(); if (!etiqueta) toast(`Transcripción rehecha (${res.recurso ? res.recurso.palabras : 0} palabras).`, 5000); return; }
      const how = res.cache ? 'transcripción guardada' : `${res.dispositivo}, ${res.segundosDeProceso < 90 ? res.segundosDeProceso + ' s' : Math.round(res.segundosDeProceso / 60) + ' min'}`;
      this.putSubtitles(m, res.frases, res.voz || [], { at, from, hasta, how });
    } catch (e) {
      toast(e.cancelado || ctl.signal.aborted ? 'Transcripción cancelada.' : friendlyError(e), e.cancelado ? 3200 : 10000);
    } finally { this.transc = null; this.renderPool(); this.buildProps(); }
  }
  /* la capa de subtítulos con las frases de un tramo [from, hasta] del archivo, a partir de `at` en la línea de tiempo; el commit y el aviso, aquí */
  putSubtitles(m, frasesTr, voz, { at, from, hasta, how }) {
    frasesTr = (frasesTr || []).filter(f => !f.dudoso); // P.2: ni los bucles de Whisper ni el texto sin voz van a los subtítulos
    const d = this.doc, { props, frases, palabras, recortado, fin } = subtitleLayer(frasesTr, { at, from, hasta, dur: MAX_DUR, W: this.DW, H: this.DH, voz });
    if (!frases) { this.commit(); this.renderPool(); toast('No se ha oído ninguna palabra en ese trozo.', 6000); return null; }
    // UNA sola capa con todas las frases: empieza donde empieza lo transcrito y los tiempos de cada frase van desde ahí
    const L = this.baseLayer(props); L.name = 'Subtítulos de ' + m.name; L.start = Math.max(0, Math.round(at * 100) / 100); L.end = Math.max(L.start + .1, L.start + fin + .2); // R.1: la escena crece para que quepa entera
    placeLayer(d, L); this.sel = L.id; this.commit(); this.refresh(true);
    toast(`Subtítulos listos: ${frases} frases (${palabras} palabras) en una sola capa (${how}).${recortado ? ' Eran demasiadas: se han puesto solo las primeras; transcribe por trozos.' : ''}`, 9000, this.undoDeAviso());
    return L;
  }
  /** «Transcribir todos» (P.1): uno tras otro, los vídeos y audios del proyecto que aún no tienen transcripción, sin poner subtítulos. Se puede cancelar. */
  async transcribeAll() {
    if (this.transc) { toast('Ya se está transcribiendo otro archivo: espera a que acabe o cancélalo.', 5000); return; }
    const faltan = (this.doc.media || []).filter(m => m.kind !== 'image' && !(this.doc.transcripciones || []).some(t => t.medio === m.id));
    if (!faltan.length) { toast('Todos los vídeos y audios ya tienen su transcripción guardada.', 5000); return; }
    let hechas = 0;
    for (let k = 0; k < faltan.length; k++) {
      const m = faltan[k], antes = (this.doc.transcripciones || []).length;
      await this.transcribe(m, null, { crear: false, tramo: { desde: 0, dur: m.dur || 0 }, etiqueta: `Transcribiendo ${k + 1} de ${faltan.length}: «${m.name}»` });
      if ((this.doc.transcripciones || []).length > antes) hechas++; else break; // falló o se canceló: se para
    }
    toast(`Transcritos ${hechas} de ${faltan.length} medios.`, 6000);
  }
  cancelTranscribe() { if (this.transc) { this.transc.ctl.abort(); this.transc.msg = 'Cancelando…'; this.renderPool(); } }
  /* ---------- transcripciones como recurso del panel «Medios» (Fase I.1) ---------- */
  /** apunta (o actualiza) la transcripción guardada de un medio en el proyecto; el que llama hace el commit */
  addTranscripcion(m, rec) {
    const r = recursoDeTranscripcion(rec, m.id), lista = this.doc.transcripciones || (this.doc.transcripciones = []), i = lista.findIndex(t => t.id === r.id);
    if (i >= 0) lista[i] = r; else lista.push(r);
    this.renderPool();
  }
  /** «Añadir a la línea de tiempo»: los subtítulos de una transcripción guardada, sin volver a transcribir (en el cabezal o en `t`) */
  async placeTranscripcion(rec, { t = null } = {}) {
    const m = this.mediaItem(rec.medio), pid = this.pid; if (!m) return null;
    const j = await leerTranscripcion(rec.archivo);
    if (!j) { toast('La transcripción guardada ya no está en la carpeta de medios: pulsa «Transcribir» para hacerla otra vez.', 9000); return null; }
    if (this.pid !== pid) { toast('Has cambiado de proyecto: vuelve a pulsar «Añadir a la línea de tiempo».', 6000); return null; }
    const at = Math.max(0, t ?? this.T.t);
    return this.putSubtitles(m, j.frases, j.voz || [], { at, from: rec.desde, hasta: rec.desde + rec.dur, how: 'transcripción guardada' });
  }
  /** «Volver a transcribir» el mismo tramo (sustituye la guardada; no pone subtítulos) */
  retranscribe(rec) { const m = this.mediaItem(rec.medio); if (m) this.transcribe(m, null, { forzar: true, crear: false, tramo: { desde: rec.desde, dur: rec.dur } }); }
  /** quitar el recurso del panel: pide confirmación porque también borra el archivo guardado (las capas de subtítulos ya creadas no se tocan) */
  askRemoveTranscripcion(rec) {
    const ok = el('button', { class: 'btn danger', type: 'button', onclick: async () => {
      this.closeModal();
      const lista = this.doc.transcripciones || []; this.doc.transcripciones = lista.filter(t => t.id !== rec.id); if (!this.doc.transcripciones.length) delete this.doc.transcripciones;
      await borrarTranscripcion(rec.id); this.commit(); this.renderPool();
    } }, 'Quitar la transcripción');
    this.showModal('Quitar la transcripción', el('p', {}, `Se borra la transcripción guardada de «${(this.mediaItem(rec.medio) || {}).name || 'este medio'}» (${rec.palabras} palabras). Los subtítulos que ya están en la línea de tiempo no cambian. Para tenerla otra vez habrá que transcribir de nuevo.`), el('div', { class: 'btnrow' }, ok));
  }
  /* ---------- subtítulos por pista (Fase I.2) ---------- */
  /** «Subtitular pista»: UNA capa de subtítulos con lo que se oye en los clips de la pista, siguiendo el montaje (cortes, movimientos, tramos).
   *  Parte siempre de las transcripciones de los medios originales (las guardadas, y transcribe solo lo que falte). Con `actualizar` (la capa que ya salió
   *  de esa pista) la recalcula conservando su estilo y las frases corregidas a mano. */
  async subtitleTrack(t, { actualizar = false } = {}) {
    if (this.transc) { toast('Ya se está transcribiendo otro archivo: espera a que acabe o cancélalo.', 5000); return null; }
    const pid = this.pid, srv = await servidorNode();
    if (!srv) return null;
    const { clips, omitidos } = clipsDePista(this.doc, t.id);
    if (!clips.length) { toast(omitidos.length ? `En ${t.name} no hay nada que subtitular: ${omitidos[0].nombre} ${omitidos[0].motivo}.` : `En ${t.name} no hay clips de audio ni de vídeo con sonido.`, 6000); return null; }
    const ctl = new AbortController();
    this.transc = { name: t.name, etiqueta: 'Subtitulando la pista ' + t.name, p: 0, msg: 'Preparando…', ctl };
    this.renderPool(); this.buildProps();
    try {
      const files = new Map(); for (const c of clips) if (!files.has(c.medio)) files.set(c.medio, await archivoEnServidor(this.mediaItem(c.medio)));
      const res = await subtitularClips(clips.map(c => ({ archivo: files.get(c.medio), from: c.from, start: c.start, end: c.end, speed: c.speed, dur: c.dur })),
        { signal: ctl.signal, onProgreso: (p, msg) => { const s = this.transc; if (s) { s.p = p; if (msg) s.msg = msg; this.renderPool(); } } });
      if (this.pid !== pid) { toast('Se han calculado los subtítulos, pero has cambiado de proyecto: vuelve a pulsar «Subtitular pista».', 8000); return null; }
      const d = this.doc; // el de ahora: deshacer crea un objeto nuevo
      for (const r of res.recursos || []) { const m = this.mediaItem(r.medio && [...files].find(([, f]) => f === r.medio)?.[0]); if (m) this.addTranscripcion(m, r); }
      const out = aplicarSubtitulosPista(d, t, res.cues);
      if (out.vacia) { this.commit(); toast('No se ha oído ninguna palabra en los clips de esa pista.', 6000); return null; }
      this.sel = out.L.id; this.commit(); this.refresh(true);
      const extra = [omitidos.length ? `${omitidos.length} sin sonido: no se subtitulan` : '', out.conservadas ? (out.conservadas === 1 ? '1 frase corregida a mano se conserva' : `${out.conservadas} frases corregidas a mano se conservan`) : '', ...(res.avisos || [])].filter(Boolean).join('; ');
      toast(`${actualizar ? 'Subtítulos actualizados' : 'Subtítulos de ' + t.name}: ${out.cues} ${out.cues === 1 ? 'frase' : 'frases'} (${out.palabras} palabras)${res.nuevas && res.nuevas.length ? ', con ' + res.nuevas.length + (res.nuevas.length === 1 ? ' trozo transcrito' : ' trozos transcritos') : ' con lo ya transcrito'}.${extra ? ' ' + extra + '.' : ''}`, 9000, this.undoDeAviso());
      return out.L;
    } catch (e) {
      toast(e.cancelado || ctl.signal.aborted ? 'Cancelado.' : friendlyError(e), e.cancelado ? 3200 : 10000);
      return null;
    } finally { this.transc = null; this.renderPool(); this.buildProps(); }
  }
  /** «Actualizar subtítulos» de una capa que salió de una pista */
  updateSubtitles(L) {
    const t = L.fuente && (trackById(this.doc, L.fuente.pista) || (this.doc.tracks || []).find(x => x.name === L.fuente.nombre));
    if (!t) { toast('La pista de la que salían estos subtítulos ya no existe.', 6000); return null; }
    return this.subtitleTrack(t, { actualizar: true });
  }
  /** orden «subtitular» del conector sobre un proyecto guardado (no abierto en el editor): `doc` se cambia aquí; devuelve un texto de lo hecho */
  async subtitularOrden(doc, orden, avisos) {
    const ref = String(orden.pista || ''), t = trackByRef(doc, ref) && trackById(doc, trackByRef(doc, ref));
    if (!t) { avisos.push(`subtitular: no hay ninguna pista «${ref}».`); return; }
    const { clips, omitidos } = clipsDePista(doc, t.id);
    if (!clips.length) { avisos.push(`subtitular: en ${t.name} no hay clips con sonido que subtitular${omitidos.length ? ` (${omitidos.map(o => `${o.nombre}: ${o.motivo}`).join('; ')})` : ''}.`); return; }
    const ctl = new AbortController(), medios = new Map(clips.map(c => [c.medio, (doc.media || []).find(m => m.id === c.medio)]));
    const ocupado = !this.transc; if (ocupado) { this.transc = { name: t.name, etiqueta: 'Subtitulando la pista ' + t.name, p: 0, msg: 'Preparando…', ctl }; this.renderPool(); }
    try {
      const res = await subtitularClips(clips.map(c => ({ archivo: medios.get(c.medio).file, from: c.from, start: c.start, end: c.end, speed: c.speed, dur: c.dur })), { idioma: orden.idioma || 'es', signal: ctl.signal,
        onProgreso: (p, msg) => { const s = this.transc; if (ocupado && s) { s.p = p; if (msg) s.msg = msg; this.renderPool(); } } });
      for (const r of res.recursos || []) { const m = [...medios.values()].find(x => x && x.file === r.medio); if (m) { const rr = recursoDeTranscripcion(r, m.id), l = doc.transcripciones || (doc.transcripciones = []), i = l.findIndex(x => x.id === rr.id); if (i >= 0) l[i] = rr; else l.push(rr); } }
      const out = aplicarSubtitulosPista(doc, t, res.cues);
      avisos.push(out.vacia ? `subtitular: no se ha oído ninguna palabra en los clips de ${t.name}.` : `subtitular: ${out.cues} ${out.cues === 1 ? 'frase' : 'frases'} (${out.palabras} palabras) en ${t.name}${res.nuevas && res.nuevas.length ? `, con ${res.nuevas.length} trozo(s) transcrito(s)` : ' con lo ya transcrito'}.`, ...(res.avisos || []).map(a => 'subtitular: ' + a));
    } catch (e) { avisos.push('subtitular: ' + (e.message || e)); }
    finally { if (ocupado) { this.transc = null; this.renderPool(); } }
  }
  /* duración del archivo de una capa de vídeo o audio (Infinity si no es de un archivo o no se sabe) */
  clipDur(L) { const m = (L.type === 'video' || L.type === 'audio') && this.mediaItem(L.src); return m && m.dur ? m.dur : Infinity; }
  /* donde puede acabar la capa: al final de la animación o del archivo */
  maxEnd(L, cap = this.doc.dur) { return Math.min(cap, L.start + this.clipDur(L) - (L.from || 0)); }
  /* R.1: la duración sigue al contenido. Siempre crece hasta el final de la última capa (`extra`: un final que aún no está en la lista). En modo automático
     (el de siempre, salvo que se fije a mano con el campo Duración) también se acorta al quitar capas. Nunca baja de lo que dura el
     audio de referencia. Devuelve si ha cambiado; quien llama hace commit (un solo Deshacer) */
  fitDuration(extra = 0) {
    const d = this.doc, ends = d.layers.filter(L => Number.isFinite(L.end)).map(L => L.end);
    const nd = Math.min(MAX_DUR, Math.ceil(Math.max(extra, ...ends, 0) * 10 - 1e-6) / 10);
    // solo se acorta justo después de quitar capas (si se acortara al recortar un clip, la escala de la línea de tiempo saltaría mientras se arrastra)
    const antes = this._nl && this._nl.doc === d ? this._nl.n : null; this._nl = { doc: d, n: d.layers.length };
    if (nd > d.dur) { d.dur = nd; return true; }
    if (d.durFija || !ends.length || !(nd < d.dur - 1e-6) || antes == null || d.layers.length >= antes) return false;
    const a = d.audio && AUD.get(d.audio.id), suelo = a && a.buffer ? Math.ceil((a.buffer.duration + (d.audio.offset || 0)) * 10) / 10 : 0;
    const fin = Math.max(1, nd, suelo); if (fin >= d.dur - 1e-6) return false;
    d.dur = fin; return true;
  }
  /* campo «Automática» de la duración */
  setDurAuto(auto) {
    if (auto) delete this.doc.durFija; else this.doc.durFija = true;
    if (auto) this.fitDuration();
    this.commit(); this.refresh(true);
  }
  /* recortar el principio de un vídeo o un audio: lo que se ve sigue en su sitio (avanza el segundo del archivo) */
  trimStart(L, t) {
    const media = L.type === 'video' || L.type === 'audio', lo = media ? L.start - (L.from || 0) : 0;
    const ns = clamp(t, Math.max(0, lo), L.end - .1);
    if (media) L.from = Math.max(0, (L.from || 0) + ns - L.start);
    L.start = ns;
  }
  /* tras cambiar «Empieza en el segundo»: el trozo no pasa del final del archivo */
  clampClip(L, cap = this.doc.dur) { L.from = clamp(L.from || 0, 0, Math.max(0, this.clipDur(L) - .1)); L.end = Math.max(L.start + .1, Math.min(L.end, this.maxEnd(L, cap))); }
  /* C: corta en dos las capas seleccionadas en el cabezal; la segunda mitad sigue donde iba */
  splitSel() {
    const t = this.T.t, ls = this.selLayers().filter(L => t > L.start + .05 && t < L.end - .05);
    if (!ls.length) { toast('Pon el cabezal dentro de la barra de la capa que quieres cortar.'); return; }
    const a = this.doc.layers, copies = [], links = new Map();
    for (const L of ls) {
      const c = clone(L); c.id = uid(); delete c.group;
      if (L.link) { if (!links.has(L.link)) links.set(L.link, uid()); c.link = links.get(L.link); } // las segundas mitades de un vídeo y su audio siguen vinculadas entre sí
      L.end = t; c.start = t; c.inAnim = 'none'; delete c.trans; // la transición es del principio del clip: se queda en la primera mitad
      if (c.type === 'video' || c.type === 'audio') c.from = (L.from || 0) + (t - L.start);
      a.splice(a.indexOf(L) + 1, 0, c); copies.push(c);
    }
    this.setSelection(this.firstOfEachLink(copies).map(c => c.id)); this.commit(); this.refresh(true);
  }
  /* «Llenar el lienzo» (recortando lo que sobra) o «Verlo entero» (sin recortar), centrado */
  fitVideo(L, fill) {
    if (fill) Object.assign(L, { frame: true, w: this.DW, fh: this.DH, zoom: 1, ox: 0, oy: 0 });
    else { L.frame = false; L.w = Math.min(this.DW, this.DH / (L.ph || .5625)); }
    L.x = this.DW / 2; L.y = this.DH / 2; this.commit(); this.refresh(true);
  }

  /* ---------- audio de referencia ---------- */
  async loadBgImage() { await super.loadBgImage(); if (this.doc.audio) await ensureAudio(this.doc.audio.id); await ensureMedia(this.doc); this.renderPool(); this.checkMissing(); }
  async setAudioFile(file) {
    try { this.doc.audio = await loadAudioFile(file); }
    catch (e) { toast('No se ha podido leer ese audio. Prueba con un MP3, WAV o M4A.'); return; }
    const need = Math.ceil(AUD.get(this.doc.audio.id).buffer.duration);
    this.commit(); this.refresh(true);
    if (need > this.doc.dur) toast(`El audio dura ${need} s y la animación ${this.doc.dur} s: alarga la duración si quieres usarlo entero.`, 6000);
  }
  removeAudio() { delete this.doc.audio; this.commit(); this.refresh(true); }
  /* marcas en los golpes del audio (sustituye las que puso antes esta misma función) */
  beatMarkers() {
    const ts = detectBeats(this.doc.audio, this.doc.dur), keep = (this.doc.markers || []).filter(m => !m.beat);
    this.doc.markers = [...keep, ...ts.map((t, i) => ({ t, name: 'Golpe ' + (i + 1), beat: true }))].sort((a, b) => a.t - b.t);
    this.commit(); this.timeline.build();
    toast(ts.length ? `${ts.length} marcas puestas en los golpes del audio.` : 'No se han encontrado golpes claros en el audio.');
  }

  /* ---------- formato ---------- */
  sizeOf(doc) { return docSize(doc); }
  /* cambia el formato sin recolocar: las capas se desplazan para seguir centradas */
  setAspect(v) {
    const [w0, h0] = docSize(this.doc); if (v === '16:9') delete this.doc.aspect; else this.doc.aspect = v;
    const [w, h] = docSize(this.doc), dx = (w - w0) / 2, dy = (h - h0) / 2;
    for (const L of this.doc.layers) { L.x += dx; L.y += dy; L.keys?.x?.forEach(q => { q.v += dx; }); L.keys?.y?.forEach(q => { q.v += dy; }); }
    this.syncSize(); this._syncedT = NaN; this.commit(); this.refresh(true);
  }
  /* copia de la escena en otro formato, con las capas centradas y apiladas como punto de partida */
  adaptCopy(v) {
    const d = adaptDoc(this.doc, v); if (v === '16:9') delete d.aspect;
    this.newProject(d, `${this.pname} (${v === '9:16' ? 'vertical' : v})`).then(ok => { if (ok) toast('Copia en ' + v + ' creada: revisa la colocación de las capas.'); });
  }
  /* zonas que tapa el móvil (Shorts y Reels) y margen seguro */
  drawDocGuides(c, px) {
    const a = aspectOf(this.doc); if (a === '16:9' || this.doc.showSafe === false) return;
    const Z = safeZones(a, this.DW, this.DH);
    c.save(); c.fillStyle = 'rgba(255,61,190,.13)';
    for (const z of Z.covered) c.fillRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    c.strokeStyle = 'rgba(255,61,190,.8)'; c.lineWidth = 1.5 * px; c.setLineDash([8 * px, 6 * px]);
    const S = Z.safe; c.strokeRect(S.x0, S.y0, S.x1 - S.x0, S.y1 - S.y0); c.setLineDash([]);
    c.fillStyle = 'rgba(255,255,255,.75)'; c.font = `600 ${13 * px}px Poppins, sans-serif`; c.textBaseline = 'top';
    for (const z of Z.covered) { // la zona pegada al borde derecho lleva su etiqueta alineada a la derecha para que no se corte
      const der = z.x1 >= this.DW - 1 && z.x1 - z.x0 < this.DW * .5; c.textAlign = der ? 'right' : 'left'; c.fillText(z.label, der ? z.x1 - 8 * px : z.x0 + 8 * px, z.y0 + 6 * px);
    }
    c.restore();
  }

  /* ---------- proyectos y plantillas ---------- */
  newFromProjects() { this.newProject(this.blankDoc(), 'Nueva animación'); }
  freshDoc() { return this.blankDoc(); }
  openTemplates(asNew) {
    if (this.blockedByExport()) return;
    const grid = el('div', { class: 'projgrid' });
    for (const tpl of (this.templates || [])) {
      const cv = el('canvas', { width: 320, height: 180 }); const c = cv.getContext('2d');
      const doc = tpl.build(), [dw, dh] = docSize(doc), k = Math.min(320 / dw, 180 / dh); // la plantilla puede ser vertical: se ve entera y centrada
      c.translate((320 - dw * k) / 2, (180 - dh * k) / 2); c.scale(k, k); this.renderDoc(c, 0, false, doc);
      grid.append(el('button', { class: 'projcard', type: 'button', onclick: () => { this.closeModal(); this.newProject(conKitActivo(tpl.build()), tpl.name); } }, cv, el('strong', {}, tpl.name), el('span', { class: 'hint' }, tpl.desc)));
    }
    this.showModal('Empezar desde una plantilla', grid);
  }

  /* ---------- paneles: pestaña Animación (I1.3) ---------- */
  layerPropsFirst(L, p, on) {
    if (L.type === 'audio') return [];
    return [<AnimSection key="anim" ed={this} L={L} p={p} on={on} />, <ExtraAnimSection key="extra" ed={this} L={L} p={p} on={on} />, L.type === 'text' && !L.counter && <HighlightSection key="hl" ed={this} L={L} p={p} on={on} />, <KeysSection key="keys" ed={this} L={L} p={p} on={on} />, <SfxSection key="sfx" ed={this} L={L} />].filter(Boolean); }
  docProps() { return <MotionDocProps ed={this} d={this.doc} p={this.kind + '-d-'} on={this.on} />; }
  /* I14: al reducir la duración, las capas que pasan del final se recortan, pero solo al confirmar (Intro o salir del campo):
     mientras se teclea («30» pasa por «3») solo cambia la duración y las capas siguen como estaban al empezar a teclear.
     Al confirmar, aviso con «Deshacer» */
  setDuration(commit) {
    const d = this.doc;
    d.dur = clamp(d.dur, 1, MAX_DUR); d.durFija = true; // R.1: tocada a mano, deja de seguir al último clip
    let n = 0;
    if (commit) d.layers.forEach(L => { if (L.end > d.dur || L.start > d.dur - .1) n++; L.end = Math.min(L.end, d.dur); L.start = Math.min(L.start, L.end - .1); });
    this.on(commit, commit);
    if (n) toast(n === 1 ? 'Se ha recortado 1 capa que pasaba del final.' : `Se han recortado ${n} capas que pasaban del final.`, 6000, this.undoDeAviso());
  }
}

/* campo de hora (10:30) que guarda minutos */
function Clock({ o, k, id, on }) {
  return <input type="text" id={id} inputmode="numeric" placeholder="10:30" value={Number.isFinite(o[k]) ? fmtClock(o[k]) : ''}
    onInput={e => { const v = parseClock(e.currentTarget.value); if (Number.isFinite(v)) { o[k] = v; on(false); } }} onChange={() => on(true)} />;
}

const secs = d => v => dec(v, d) + ' s';
const COUNTER_FMT = [['num', 'Número'], ['time', 'Hora (10:30)']];
const COUNTER_EASE = [['out', 'Frena al final'], ['inout', 'Suave al empezar y acabar'], ['linear', 'Constante']];
const DECIMALS = [[0, '0'], [1, '1'], [2, '2']];
/* campo con valor por defecto cuando la capa no lo tiene (curva «auto», intensidad 1): las capas antiguas no cambian */
const dflt = (L, k, d) => ({ get v() { return L[k] ?? d; }, set v(x) { L[k] = x; } });
const xFmt = v => (Math.round(v * 100) / 100).toString().replace('.', ',') + '×';

/* cuándo aparece y desaparece la capa, cómo entra, sale y se mueve, y el contador de los textos */
function AnimSection({ ed, L, p, on }) {
  const dur = ed.doc.dur, isTpl = L.type === 'fases' || L.type === 'tabla';
  // cambiar cuándo aparece recorta el principio (en un vídeo o un audio, lo que se ve y oye sigue en su sitio)
  const start = { get v() { return L.start; }, set v(x) { ed.trimStart(L, x); } };
  return (
    <Section key="anim" title="Animación" open>
      <Row cols={2}>
        <Field label="Aparece"><Num o={start} k="v" id={p + 'start'} min={0} max={dur} unit="s" step={.1} on={c => on(c, c)} /></Field>
        <Field label="Desaparece"><Num o={L} k="end" id={p + 'end'} min={0} max={dur} unit="s" step={.1} on={c => { L.end = clamp(L.end, L.start + .1, ed.maxEnd(L)); on(c, c); }} /></Field>
      </Row>
      {L.type === 'fases' && <FasesAnimFields k={L} p={p} on={on} />}
      {L.type === 'tabla' && <TablaAnimFields k={L} p={p} on={on} />}
      {isTpl && <>
        <Field label="Movimiento continuo" title="Movimiento mientras está"><Select o={L} k="idle" id={p + 'idle'} list={IDLE_ANIMS} on={on} aria-label="Movimiento mientras está" /></Field>
        <div class="btnrow" style="justify-content:flex-end;align-items:center">
          <button class="btn small" type="button" onClick={() => { ed.T.t = L.start; ed.T.setPlaying(true); }}>Ver desde aquí</button>
        </div>
      </>}
      {L.type !== 'audio' && !isTpl && <>
      <Row cols={2}>
        <Field label="Entrada"><Select o={L} k="inAnim" id={p + 'in'} list={IN_ANIMS} on={on} /></Field>
        <Field label="Duración"><Range o={L} k="inDur" id={p + 'ind'} min={.1} max={3} step={.05} fmt={secs(2)} on={on} /></Field>
      </Row>
      {L.type === 'text' && !L.counter && <Row cols={2}>
        <Field label="Animar por"><Select o={dflt(L, 'split', '')} k="v" id={p + 'split'} list={SPLIT_LIST} on={on} /></Field>
        {L.split
          ? <Field label="Retardo" title="Uno cada (retardo)"><Range o={dflt(L, 'splitDelay', SPLIT_DELAY[L.split])} k="v" id={p + 'splitd'} min={0} max={.5} step={.01} fmt={secs(2)} on={on} aria-label="Uno cada" /></Field>
          : <Field label="Movimiento continuo" title="Movimiento mientras está"><Select o={L} k="idle" id={p + 'idle'} list={IDLE_ANIMS} on={on} aria-label="Movimiento mientras está" /></Field>}
      </Row>}
      {!['none', 'type', 'draw', 'fade', 'wipe'].includes(L.inAnim) && <Row cols={2}>
        <Field label="Curva entrada" title="Curva de entrada"><Select o={dflt(L, 'inEase', 'auto')} k="v" id={p + 'inease'} list={EASE_LIST} on={on} aria-label="Curva de entrada" /></Field>
        <Field label="Intensidad"><Range o={dflt(L, 'inAmt', 1)} k="v" id={p + 'inamt'} min={0} max={3} step={.05} fmt={xFmt} on={on} /></Field>
      </Row>}
      <Row cols={2}>
        <Field label="Salida"><Select o={L} k="outAnim" id={p + 'out'} list={OUT_ANIMS} on={on} /></Field>
        <Field label="Duración"><Range o={L} k="outDur" id={p + 'outd'} min={.1} max={3} step={.05} fmt={secs(2)} on={on} /></Field>
      </Row>
      {!['none', 'fade'].includes(L.outAnim) && <Row cols={2}>
        <Field label="Curva salida" title="Curva de salida"><Select o={dflt(L, 'outEase', 'auto')} k="v" id={p + 'outease'} list={EASE_LIST} on={on} aria-label="Curva de salida" /></Field>
        <Field label="Intensidad"><Range o={dflt(L, 'outAmt', 1)} k="v" id={p + 'outamt'} min={0} max={3} step={.05} fmt={xFmt} on={on} /></Field>
      </Row>}
      {(L.type !== 'text' || L.counter || L.split) && <Field label="Movimiento continuo" title="Movimiento mientras está"><Select o={L} k="idle" id={p + 'idle'} list={IDLE_ANIMS} on={on} aria-label="Movimiento mientras está" /></Field>}
      <div class="btnrow" style="justify-content:space-between;align-items:center">
        {L.type === 'text' ? <Check o={L} k="counter" id={p + 'cnt'} label="Contador" title="Número que cuenta (contador)" aria-label="Número que cuenta (contador)" on={on} rebuild /> : <span />}
        <button class="btn small" type="button" onClick={() => { ed.T.t = L.start; ed.T.setPlaying(true); }}>Ver desde aquí</button>
      </div>
      {L.type === 'text' && L.counter && <>
        <Row cols={2}>
          <Field label="Formato"><Select o={L} k="cfmt" id={p + 'cfmt'} list={COUNTER_FMT} on={on} /></Field>
          <Field label="Ritmo"><Select o={L} k="cease" id={p + 'cease'} list={COUNTER_EASE} on={on} /></Field>
        </Row>
        {L.cfmt === 'time'
          ? <Row cols={2}>
            <Field label="Desde (hh:mm)"><Clock o={L} k="cfrom" id={p + 'cf'} on={on} /></Field>
            <Field label="Hasta (hh:mm)"><Clock o={L} k="cto" id={p + 'ctt'} on={on} /></Field>
          </Row>
          : <Row cols={3}>
            <Field label="Desde"><Num o={L} k="cfrom" id={p + 'cf'} on={on} /></Field>
            <Field label="Hasta"><Num o={L} k="cto" id={p + 'ctt'} on={on} /></Field>
            <Field label="Decimales"><Select o={L} k="cdec" id={p + 'cd'} list={DECIMALS} on={on} numeric /></Field>
          </Row>}
        <Field label="Duración conteo" title="Tiempo contando"><Range o={L} k="cdur" id={p + 'cdur'} min={.3} max={5} step={.1} fmt={secs(1)} on={on} aria-label="Tiempo contando" /></Field>
      </>}
      </>}
    </Section>
  );
}

/* palabra resaltada: cambia de color o le sale una caja detrás en un instante (el recurso de los subtítulos) */
function HighlightSection({ ed, L, p, on }) {
  const at = dflt(L, 'hlAt', Math.round((L.start + 1) * 100) / 100);
  return (
    <Section key="hl" title="Palabra resaltada" open={!!L.hlWord}>
      <Field label="Palabra" title="Palabra (tal como está en el texto)"><Text o={dflt(L, 'hlWord', '')} k="v" id={p + 'hlw'} on={c => on(c, c)} placeholder="Por ejemplo: rodilla" aria-label="Palabra (tal como está en el texto)" /></Field>
      {L.hlWord && <>
        <Row cols={2}>
          <Field label="Cómo"><Select o={dflt(L, 'hlStyle', 'color')} k="v" id={p + 'hls'} list={HL_STYLES} on={on} /></Field>
          <Field label="Color"><Color o={dflt(L, 'hlColor', L.hlStyle === 'box' ? '#E62117' : '#FFD400')} k="v" id={p + 'hlc'} on={on} /></Field>
        </Row>
        <Row cols={2}>
          <Field label="Tiempo" title="Se resalta a los (s)"><Num o={at} k="v" id={p + 'hla'} min={0} max={ed.doc.dur} step={.1} unit="s" on={on} aria-label="Se resalta a los" /></Field>
          <div class="btnrow"><button class="btn small" type="button" onClick={() => { L.hlAt = Math.round(ed.T.t * 100) / 100; on(true, true); }}>En el cabezal</button></div>
        </Row>
      </>}
    </Section>
  );
}

/* ---------- fotogramas clave en el panel ---------- */
const pctObj = (L, k, d) => ({ get v() { return Math.round((L[k] ?? d) * 1000) / 10; }, set v(x) { L[k] = x / 100; } });
/** @type {[string, string, string, (L: any) => any, string][]} campo, nombre, unidad, objeto que edita y su clave */
const KEY_FIELDS = [['x', 'X', 'px', L => L, 'x'], ['y', 'Y', 'px', L => L, 'y'], ['rot', 'Giro', '°', L => L, 'rot'], ['scale', 'Escala', '%', L => pctObj(L, 'scale', 1), 'v'], ['opacity', 'Opacidad', '%', L => pctObj(L, 'opacity', 1), 'v']];
const tLabel = t => t.toFixed(2).replace('.', ',') + ' s';
function KeyToggle({ ed, L, p, label }) {
  const here = !!keyAt(L, p, ed.T.t), anim = animated(L, p);
  return (
    <button type="button" class={'keybtn' + (here ? ' on' : anim ? ' anim' : '')} aria-pressed={here ? 'true' : 'false'}
      aria-label={(here ? 'Quitar la clave de ' : 'Poner una clave de ') + label + ' en ' + tLabel(ed.T.t)}
      title={here ? 'Quitar esta clave' : anim ? 'Poner una clave aquí con el valor actual' : 'Animar: primera clave aquí'} onClick={() => ed.toggleKey(L, p)}>
      <Icon name="key" size={14} />
    </button>
  );
}
/* curva propia (cubic-bezier): se arrastran los dos tiradores */
function BezierEditor({ bz, onChange, onDone }) {
  const svg = useRef(null), S = 150, P = 20, toX = x => P + x * S, toY = y => P + (1 - y) * S;
  const drag = i => e => {
    e.preventDefault(); const el2 = e.currentTarget; el2.setPointerCapture(e.pointerId);
    const mv = ev => { const r = svg.current.getBoundingClientRect(), k = (S + P * 2) / r.width;
      const x = clamp(((ev.clientX - r.left) * k - P) / S, 0, 1), y = clamp(1 - ((ev.clientY - r.top) * k - P) / S, -.6, 1.6);
      const n = [...bz]; n[i * 2] = Math.round(x * 100) / 100; n[i * 2 + 1] = Math.round(y * 100) / 100; onChange(n); };
    const up = () => { el2.removeEventListener('pointermove', mv); el2.removeEventListener('pointerup', up); onDone(); };
    el2.addEventListener('pointermove', mv); el2.addEventListener('pointerup', up);
  };
  const [x1, y1, x2, y2] = bz;
  return (
    <svg ref={svg} class="bezier" viewBox={`0 0 ${S + P * 2} ${S + P * 2}`} role="img" aria-label={`Curva propia: ${bz.join(', ')}`}>
      <rect x={P} y={P} width={S} height={S} class="bzbox" />
      <line x1={toX(0)} y1={toY(0)} x2={toX(x1)} y2={toY(y1)} class="bzarm" />
      <line x1={toX(1)} y1={toY(1)} x2={toX(x2)} y2={toY(y2)} class="bzarm" />
      <path d={`M${toX(0)} ${toY(0)} C${toX(x1)} ${toY(y1)} ${toX(x2)} ${toY(y2)} ${toX(1)} ${toY(1)}`} class="bzcurve" />
      <circle cx={toX(x1)} cy={toY(y1)} r="7" class="bzhandle" onPointerDown={drag(0)} />
      <circle cx={toX(x2)} cy={toY(y2)} r="7" class="bzhandle" onPointerDown={drag(1)} />
    </svg>
  );
}
function KeysSection({ ed, L, p, on }) {
  const t = ed.T.t, ts = keyTimes(L), prev = [...ts].reverse().find(k => k < t - KEY_EPS), next = ts.find(k => k > t + KEY_EPS);
  // claves en el cabezal que tienen una siguiente (las que llevan curva)
  const here = Object.keys(L.keys || {}).map(pp => { const list = L.keys[pp], i = list.findIndex(k => Math.abs(k.t - t) < KEY_EPS); return i >= 0 && i < list.length - 1 ? list[i] : null; }).filter(Boolean);
  const ease = here[0]?.ease || 'suave', bz = here[0]?.bz || BZ_DEFAULT;
  const setEase = v => { here.forEach(k => { k.ease = v; if (v === 'bezier' && !k.bz) k.bz = [...BZ_DEFAULT]; }); on(true, true); };
  return (
    <Section key="keys" title="Movimiento con fotogramas clave" open={!!L.keys}>
      {KEY_FIELDS.map(([k, label, unit, obj, kk]) => (
        <div class="keyfield">
          <Field label={label}><Num o={obj(L)} k={kk} id={p + 'k' + k} on={on} unit={unit} /></Field>
          <KeyToggle ed={ed} L={L} p={k} label={label} />
        </div>
      ))}
      <div class="btnrow keynav">
        <button class="btn small" type="button" disabled={prev == null} onClick={() => ed.seek(prev)} aria-label="Clave anterior"><Icon name="prev" size={14} />Anterior</button>
        <span class="hint">{ts.length ? `${ts.length} ${ts.length === 1 ? 'clave' : 'claves'}` : 'Sin claves'}</span>
        <button class="btn small" type="button" disabled={next == null} onClick={() => ed.seek(next)} aria-label="Clave siguiente">Siguiente<Icon name="next" size={14} /></button>
      </div>
      {here.length > 0 && <>
        <Field label="Curva siguiente" title={`Curva hasta la clave siguiente (desde ${tLabel(t)})`}><select id={p + 'kease'} value={ease} onChange={e => setEase(e.currentTarget.value)} aria-label={`Curva hasta la clave siguiente (desde ${tLabel(t)})`}>{KEY_EASES.map(([v, l]) => <option value={v}>{l}</option>)}</select></Field>
        {ease === 'bezier' && <BezierEditor bz={bz} onChange={n => { here.forEach(k => { k.bz = n; }); on(false, true); }} onDone={() => on(true)} />}
      </>}
      <Check o={L} k="mblur" id={p + 'mblur'} label="Desenfoque mov." title="Desenfoque de movimiento al exportar" aria-label="Desenfoque de movimiento al exportar" on={on} />
    </Section>
  );
}

/* varias capas: que entren una detrás de otra */
function StaggerSection({ ed, ls }) {
  const o = ed._stagger || (ed._stagger = { step: .15, order: 'x' });
  return (
    <Section key="stagger" title="Escalonar entradas" open>
      <Row cols={2}>
        <Field label="Cada"><Num o={o} k="step" id={ed.kind + '-p-stagstep'} min={0} max={5} step={.05} unit="s" on={() => {}} /></Field>
        <Field label="Orden"><Select o={o} k="order" id={ed.kind + '-p-stagorder'} list={STAGGER_ORDER} on={() => {}} /></Field>
      </Row>
      <div class="btnrow"><button class="btn small" type="button" onClick={() => { stagger(ls, o.step, o.order, ed.doc, ed.doc.dur); ed.commit(); ed.refresh(true); }}>Escalonar</button></div>
    </Section>
  );
}

/* formato del lienzo (16:9, vertical…) y copia adaptada a otro formato */
function FormatSection({ ed, d, p, on }) {
  const a = aspectOf(d), other = a === '9:16' ? '16:9' : '9:16';
  return (
    <Section key="formato" title="Formato" open={a !== '16:9'}>
      <Field label="Aspecto" title="Relación de aspecto"><select id={p + 'aspect'} value={a} aria-label="Relación de aspecto" onChange={e => ed.setAspect(e.currentTarget.value)}>{ASPECT_LIST.map(([v, l]) => <option value={v}>{l}</option>)}</select></Field>
      {a !== '16:9' && <Check o={{ get v() { return d.showSafe !== false; }, set v(x) { d.showSafe = x; } }} k="v" id={p + 'safe'} label="Guía móvil" title="Ver las zonas que tapa el móvil" aria-label="Ver las zonas que tapa el móvil" on={on} />}
      <div class="btnrow"><button class="btn small" type="button" onClick={() => ed.adaptCopy(other)}>{other === '9:16' ? 'Adaptar a vertical (copia 9:16)' : 'Adaptar a 16:9 (copia)'}</button></div>
    </Section>
  );
}

/* la voz o la música, para ajustar el ritmo: suena al reproducir y se ve su forma de onda bajo las barras */
function AudioSection({ ed, d, p, on }) {
  const a = d.audio, loaded = a && AUD.has(a.id);
  return (
    <Section key="audio" title="Audio de referencia" open={!!a}>
      <Field label="Audio referencia" title={a ? 'Cambiar el audio' : 'Voz o música (MP3, WAV, M4A…)'}>
        <FileBtn id={p + 'audio'} accept="audio/*" label={a ? 'Cambiar audio…' : 'Elegir audio…'} ariaLabel="Voz o música (MP3, WAV, M4A…)" onChange={e => { const f = e.currentTarget.files[0]; e.currentTarget.value = ''; if (f) ed.setAudioFile(f); }} />
      </Field>
      {a && <>
        <p class="hint">{loaded ? `${a.name} · ${AUD.get(a.id).buffer.duration.toFixed(1).replace('.', ',')} s` : `${a.name} (no se ha podido cargar)`}</p>
        <Row cols={2}>
          <Field label="Inicio" title="Empieza en"><Num o={a} k="offset" id={p + 'aoff'} min={-600} max={120} step={.1} unit="s" on={c => on(c, c)} aria-label="Empieza en" /></Field>
          <Field label="Volumen"><Range o={a} k="vol" id={p + 'avol'} min={0} max={1.5} step={.05} fmt={v => Math.round(v * 100) + '%'} on={on} /></Field>
        </Row>
        <Check o={{ get v() { return a.inExport !== false; }, set v(x) { a.inExport = x; } }} k="v" id={p + 'aexp'} label="Incluir en MP4" title="Incluirlo en el vídeo MP4" aria-label="Incluirlo en el vídeo MP4" on={on} />
        <div class="btnrow">
          <button class="btn small" type="button" disabled={!loaded} onClick={() => ed.beatMarkers()}>Poner marcas en los golpes</button>
          <button class="btn small danger" type="button" onClick={() => ed.removeAudio()}>Quitar el audio</button>
        </div>
      </>}
    </Section>
  );
}

/* panel de la escena cuando no hay capa seleccionada: fondo, formato, duración, audio de referencia y proyecto
   (la exportación va en su diálogo con Ctrl+E o desde el menú Exportar, I1.2) */
function MotionDocProps({ ed, d, p, on }) {
  return (
    <>
      <BgPicker k={d} p={p} on={on} images={ed} imgKey="bgImage" />
      <FormatSection ed={ed} d={d} p={p} on={on} />
      <Section key="duracion" title="Duración" open>
        <Field label="Duración" title="Duración total"><Num o={d} k="dur" id={p + 'dur'} min={1} max={MAX_DUR} unit="s" on={c => ed.setDuration(c)} aria-label="Duración total" /></Field>
        <label class="check" title="La duración sigue sola al final del último clip (crece al añadir y se acorta al quitar). Al escribirla a mano se queda fija."><input type="checkbox" id={p + 'durauto'} checked={!d.durFija} aria-label="Duración automática" onChange={e => ed.setDurAuto(e.currentTarget.checked)} />Automática (hasta el último clip)</label>
      </Section>
      <AudioSection ed={ed} d={d} p={p} on={on} />
      <ProjectSection ed={ed} />
    </>
  );
}

export { MotionEditor };

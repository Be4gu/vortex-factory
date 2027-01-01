import { AJUSTES } from '../../model/ajustes.js';
import { useState } from 'preact/hooks';
import { clamp, clone, dec, newCanvas } from '../../core/base.js';
import { ensureImages } from '../../services/images.js';
import { fontsReady } from '../../engine/fonts.js';
import { DOWNLOADS, saveFile } from '../../services/export.js';
import { CanalDestino } from '../components/canal.jsx';
import { autoFileName, el, toast } from '../dom.js';
import { Check, Color, Field, Range, Row, Section, Select, Text } from '../components/fields.jsx';
import { iconEl } from '../components/mount.jsx';
import { ProjectSection } from './panels.jsx';
import { EditorBase } from './EditorBase.js';
import { reviewThumb, stampBox } from './thumb-review.js';

/* ============================================================
   MINIATURAS (1280×720): zoom y desplazamiento, vista en tamaño de YouTube,
   guías de la duración y de tercios, plantillas y exportación a PNG/JPG.
   ============================================================ */
class ThumbEditor extends EditorBase {
  get projLabel() { return 'Mis miniaturas'; }
  get firstProjectName() { return 'Mi primera miniatura'; }
  get newLabel() { return 'Nueva miniatura'; }
  get stageClass() { return ' thumbstage'; }
  get positionOpen() { return true; }

  toolbarExtra(tool) { return tool('template', 'Empezar desde plantilla', () => this.openTemplates()); }
  buildStageExtras(stageCol) {
    this.mini = el('canvas', { class: 'mini', width: 336, height: 189, 'aria-label': 'Vista en tamaño de YouTube' });
    this.zoomLabel = el('button', { class: 'btn small zl', type: 'button', title: 'Volver a ver la miniatura entera', onclick: () => { this.view = { z: 1, x: 0, y: 0 }; this.dirty = true; this.updateZoomLabel(); } }, '100%');
    const zoomBar = el('div', { class: 'zoombar' },
      el('button', { class: 'btn small', type: 'button', 'aria-label': 'Alejar', title: 'Alejar (Ctrl + rueda)', onclick: () => this.zoomBy(1 / 1.25) }, iconEl('minus', 14)), this.zoomLabel,
      el('button', { class: 'btn small', type: 'button', 'aria-label': 'Acercar', title: 'Acercar (Ctrl + rueda)', onclick: () => this.zoomBy(1.25) }, iconEl('plus', 14)));
    this.reviewBtn = el('button', { class: 'btn', type: 'button', onclick: () => this.openReview() }, 'Revisar la miniatura');
    stageCol.append(zoomBar, el('div', { class: 'thumbfoot' }, el('div', { class: 'minibox' }, this.mini),
      el('div', { class: 'reviewbox' }, this.reviewBtn)));
    // variantes A/B/C (para «Probar y comparar» de YouTube), encima del lienzo
    this.varBar = el('div', { class: 'varbar', role: 'toolbar', 'aria-label': 'Variantes de la miniatura' });
    stageCol.prepend(this.varBar);
  }
  refreshExtra() { this.buildVariants(); }
  onRebuild() { this.buildVariants(); }

  /* ---------- variantes: la activa vive en el documento; las demás, guardadas en doc.variants[i].data ---------- */
  static VAR_SKIP = ['variants', 'vi'];
  /* la miniatura activa sin la lista de variantes */
  current() { const o = {}; for (const k in this.doc) if (!ThumbEditor.VAR_SKIP.includes(k)) o[k] = this.doc[k]; return clone(o); }
  variantDocs() {
    const d = this.doc; if (!d.variants) return [{ name: 'A', doc: this.current() }];
    return d.variants.map((v, i) => ({ name: v.name, doc: i === d.vi ? this.current() : v.data }));
  }
  async switchVariant(i) {
    const d = this.doc; if (!d.variants || i === d.vi || !d.variants[i]) return;
    d.variants[d.vi].data = this.current();
    const next = d.variants[i].data; d.variants[i].data = null;
    for (const k of Object.keys(d)) if (!ThumbEditor.VAR_SKIP.includes(k)) delete d[k];
    Object.assign(d, next); d.vi = i; this.sel = null;
    await ensureImages(d.layers.filter(l => l.type === 'image').flatMap(l => [l.src, l.cutFrom]).filter(Boolean));
    this.commit(); this.refresh(true);
  }
  /* nueva variante: copia de la que se está viendo, para cambiarle el texto, la foto o el color */
  addVariant() {
    const d = this.doc; if (!d.variants) { d.variants = [{ name: 'A', data: null }]; d.vi = 0; }
    if (d.variants.length >= 3) return;
    const name = 'ABC'[d.variants.length]; d.variants.push({ name, data: this.current() });
    this.switchVariant(d.variants.length - 1);
    toast(`Variante ${name}: es una copia de la anterior. Cambia el texto, la foto o el color para comparar.`);
  }
  removeVariant() {
    const d = this.doc; if (!d.variants || d.variants.length < 2) return;
    const gone = d.vi, keep = gone === 0 ? 1 : gone - 1, next = d.variants[keep].data;
    d.variants.splice(gone, 1); d.variants.forEach((v, i) => { v.name = 'ABC'[i]; });
    for (const k of Object.keys(d)) if (!ThumbEditor.VAR_SKIP.includes(k)) delete d[k];
    const nk = keep > gone ? keep - 1 : keep; Object.assign(d, next); d.variants[nk].data = null; d.vi = nk;
    if (d.variants.length === 1) { delete d.variants; delete d.vi; }
    this.sel = null; this.commit(); this.refresh(true);
  }
  buildVariants() {
    if (!this.varBar || !this.doc) return;
    const d = this.doc, vs = d.variants || [{ name: 'A' }], cur = d.variants ? d.vi : 0;
    this.varBar.replaceChildren(...[
      el('span', { class: 'varlabel' }, 'Variantes'),
      ...vs.map((v, i) => el('button', { class: 'btn small vartab', type: 'button', 'aria-pressed': i === cur ? 'true' : 'false', title: `Ver la variante ${v.name}`, onclick: () => this.switchVariant(i) }, v.name)),
      vs.length < 3 ? el('button', { class: 'btn small', type: 'button', title: 'Copia de la variante actual, para probar otro texto, foto o color', onclick: () => this.addVariant() }, iconEl('plus', 14), 'Variante') : null,
      vs.length > 1 ? el('button', { class: 'btn small danger', type: 'button', title: `Eliminar la variante ${vs[cur].name}`, onclick: () => this.removeVariant() }, 'Eliminar ' + vs[cur].name) : null].filter(Boolean));
  }

  /* ---------- revisión: vistas de YouTube y avisos ---------- */
  /* la miniatura a `w` px de ancho (a doble resolución), con la duración del vídeo encima como en YouTube */
  shot(w, doc = this.doc, filter = '') {
    const h = Math.round(w * this.DH / this.DW), cv = el('canvas', { width: w * 2, height: h * 2, style: `width:${w}px;height:${h}px` }), c = cv.getContext('2d');
    const off = newCanvas(w * 2, h * 2), o = off.getContext('2d'); o.scale(w * 2 / this.DW, h * 2 / this.DH); this.renderDoc(o, 0, false, doc);
    const S = stampBox(this.DW, this.DH); o.fillStyle = 'rgba(0,0,0,.8)'; o.beginPath(); o.roundRect(S.x0, S.y0, S.x1 - S.x0, S.y1 - S.y0, 6 * this.DW / 1280); o.fill();
    o.fillStyle = '#fff'; o.font = `600 ${18 * this.DW / 1280}px Poppins, sans-serif`; o.textAlign = 'center'; o.textBaseline = 'middle'; o.fillText('12:34', (S.x0 + S.x1) / 2, (S.y0 + S.y1) / 2);
    if (filter) c.filter = filter; c.drawImage(off, 0, 0);
    return cv;
  }
  openReview() {
    const title = this.pname || 'Título del vídeo', meta = (AJUSTES.canal || 'Mi canal') + ' · 12 mil visualizaciones · hace 2 días';
    const card = (label, w, cls) => el('figure', { class: 'ytcard ' + cls }, this.shot(w),
      el('div', { class: 'ytmeta' }, el('strong', {}, title), el('span', {}, meta)), el('figcaption', {}, label));
    const notes = reviewThumb(this.doc, this.DW, this.DH), avisos = notes.filter(n => n.level === 'aviso');
    const list = el('ul', { class: 'reviewlist' }, ...(notes.length ? notes : [{ level: 'ok', text: 'Todo bien: nada que avisar.' }]).map(n => el('li', { class: 'rv-' + n.level }, n.text)));
    this.showModal('Revisar la miniatura',
      el('p', { class: 'hint' }, avisos.length ? `${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'}.` : 'Así se verá en YouTube.'), list,
      el('h3', { class: 'rvhead' }, 'Así se ve en YouTube'),
      el('div', { class: 'ytgrid' }, card('Inicio · tema oscuro', 300, 'dark'), card('Inicio · tema claro', 300, 'light'), card('Sugeridos (al lado de un vídeo)', 168, 'dark row'), card('Móvil', 240, 'dark')),
      el('h3', { class: 'rvhead' }, 'Prueba de jerarquía'),
      el('div', { class: 'ytgrid' },
        el('figure', { class: 'ytcard plain' }, this.shot(220, this.doc, 'grayscale(1)'), el('figcaption', {}, 'En gris: ¿se sigue distinguiendo lo importante?')),
        el('figure', { class: 'ytcard plain' }, this.shot(220, this.doc, 'blur(4px)'), el('figcaption', {}, 'Desenfocada: ¿se entiende de un vistazo?'))));
  }

  /* ---------- vista: zoom y desplazamiento ---------- */
  syncSize() {
    this.fitStage();
    const dpr = Math.min(3, window.devicePixelRatio || 1), cw = Math.max(1, Math.round(this.stage.clientWidth * dpr)), ch = Math.max(1, Math.round(this.stage.clientHeight * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = this.over.width = cw; this.canvas.height = this.over.height = ch; this.dirty = true; }
  }
  clampView() { const v = this.view; v.z = clamp(v.z, 1, 8); v.x = clamp(v.x, 0, this.DW - this.DW / v.z); v.y = clamp(v.y, 0, this.DH - this.DH / v.z); }
  zoomAt(dx, dy, nz) {
    const v = this.view; nz = clamp(nz, 1, 8);
    v.x = dx - (dx - v.x) * v.z / nz; v.y = dy - (dy - v.y) * v.z / nz; v.z = nz; this.clampView(); this.dirty = true; this.updateZoomLabel();
  }
  zoomBy(f) { const v = this.view; this.zoomAt(v.x + this.DW / v.z / 2, v.y + this.DH / v.z / 2, v.z * f); }
  updateZoomLabel() { if (this.zoomLabel) this.zoomLabel.textContent = Math.round(this.view.z * 100) + '%'; if (this.stage) this.stage.classList.toggle('zoomed', this.view.z > 1.001); }
  bindStageExtras(st) {
    st.addEventListener('wheel', e => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); const [dx, dy] = this.toDoc(e); this.zoomAt(dx, dy, this.view.z * Math.exp(-e.deltaY * unit * .0018)); }
      else if (this.view.z > 1.001) { e.preventDefault(); const s = this.toDoc(e)[2]; let ddx = e.deltaX * unit, ddy = e.deltaY * unit; if (e.shiftKey && !ddx) { ddx = ddy; ddy = 0; } this.view.x += ddx * s; this.view.y += ddy * s; this.clampView(); this.dirty = true; }
    }, { passive: false });
    // arrastrar con la rueda pulsada o con Espacio + clic mueve la vista
    st.addEventListener('pointerdown', e => {
      if (!(e.button === 1 || (e.button === 0 && this.spaceHeld))) return;
      e.preventDefault(); e.stopImmediatePropagation(); st.setPointerCapture(e.pointerId);
      const s = this.toDoc(e)[2], x0 = e.clientX, y0 = e.clientY, vx = this.view.x, vy = this.view.y; st.classList.add('panning');
      const mv = ev => { this.view.x = vx - (ev.clientX - x0) * s; this.view.y = vy - (ev.clientY - y0) * s; this.clampView(); this.dirty = true; };
      const up = () => { st.classList.remove('panning'); st.removeEventListener('pointermove', mv, true); st.removeEventListener('pointerup', up, true); };
      st.addEventListener('pointermove', mv, true); st.addEventListener('pointerup', up, true);
    }, true);
    document.addEventListener('keyup', e => { if (e.code === 'Space') { this.spaceHeld = false; st.classList.remove('grabbable'); } });
    window.addEventListener('blur', () => { this.spaceHeld = false; st.classList.remove('grabbable'); });
  }
  keyExtra(e) {
    if (e.code === 'Space') { e.preventDefault(); this.spaceHeld = true; this.stage.classList.add('grabbable'); return true; }
    return false;
  }

  /* ---------- dibujo: lienzo con zoom y miniatura de YouTube ---------- */
  renderFrame() {
    this.syncSize();
    if (!this.dirty) return false;
    const c = this.ctx, k = this.viewK(), v = this.view;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(k, 0, 0, k, -v.x * k, -v.y * k); this.renderDoc(c, 0, false); c.setTransform(1, 0, 0, 1, 0, 0);
    const m = this.mini.getContext('2d'); m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, 336, 189); m.setTransform(336 / this.DW, 0, 0, 189 / this.DH, 0, 0); this.renderDoc(m, 0, false); m.setTransform(1, 0, 0, 1, 0, 0);
    this.dirty = false;
    return true;
  }
  /* duración del vídeo en la esquina (como en YouTube) y cuadrícula de tercios */
  drawDocGuides(c, px) {
    if (this.doc.showSafe) { c.fillStyle = 'rgba(0,0,0,.72)'; const w = 96 * this.DW / 1280, h = 34 * this.DW / 1280; c.beginPath(); c.roundRect(this.DW - w - 14 * px, this.DH - h - 14 * px, w, h, 6 * px); c.fill(); c.fillStyle = '#fff'; c.font = `600 ${18 * this.DW / 1280}px Poppins, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('12:34', this.DW - w / 2 - 14 * px, this.DH - h / 2 - 14 * px); }
    if (this.doc.showGrid) { c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = px; c.setLineDash([6 * px, 6 * px]); c.beginPath(); for (const f of [1 / 3, 2 / 3]) { c.moveTo(this.DW * f, 0); c.lineTo(this.DW * f, this.DH); c.moveTo(0, this.DH * f); c.lineTo(this.DW, this.DH * f); } c.stroke(); c.setLineDash([]); }
  }

  /* ---------- paneles ---------- */
  docProps() {
    const d = this.doc, p = this.kind + '-d-', on = this.on;
    return <ThumbDocProps ed={this} d={d} p={p} on={on} />;
  }
  openExport() {
    const d = this.doc, p = this.kind + '-d-';
    this.showVModal('Exportar miniatura', <ThumbExportDialog ed={this} d={d} p={p} on={this.on} />);
  }
  /* PNG o JPG (el JPG baja de calidad solo hasta pesar menos de 2 MB) de la miniatura activa o de `doc` */
  async imageBlob(fmt, doc = this.doc) {
    const S = parseInt(doc.outSize || '1280'), k = S / this.DW, cv = newCanvas(S, S * this.DH / this.DW), c = cv.getContext('2d');
    c.scale(k, k); this.renderDoc(c, 0, false, doc);
    let blob;
    // a 2K hace falta bajar más la calidad para quedar por debajo de 2 MB (el límite de YouTube)
    if (fmt === 'jpg') { for (const q of [.95, .9, .85, .8, .7, .6, .5]) { blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); if (blob.size < 1.95e6) break; } }
    else blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    return blob;
  }
  async exportImage(fmt, setStatus) {
    const blob = await this.imageBlob(fmt);
    setStatus(`Tamaño: ${dec(blob.size / 1e6, 2)} MB${blob.size > 2e6 ? ' · más de 2 MB, YouTube no lo aceptará' : ''}`);
    await saveFile(`${this.doc.file || autoFileName(this.pname, 'miniatura')}${this.doc.variants ? '_' + this.doc.variants[this.doc.vi].name : ''}.${fmt}`, blob, 'miniatura');
  }
  /* todas las variantes, una detrás de otra, con _A, _B y _C al final del nombre */
  async exportVariants(fmt, setStatus) {
    const vs = this.variantDocs(), base = this.doc.file || autoFileName(this.pname, 'miniatura'), sizes = [];
    await ensureImages(vs.flatMap(v => v.doc.layers.filter(l => l.type === 'image').map(l => l.src)).filter(Boolean));
    for (const v of vs) { const blob = await this.imageBlob(fmt, v.doc); sizes.push(`${v.name}: ${dec(blob.size / 1e6, 2)} MB`); if (!(await saveFile(`${base}_${v.name}.${fmt}`, blob, 'miniatura'))) break; }
    setStatus(sizes.join(' · '));
  }

  /* ---------- plantillas ---------- */
  newFromProjects() { this.openTemplates(true); }
  openTemplates(asNew) {
    if (this.blockedByExport()) return;
    const grid = el('div', { class: 'projgrid' });
    for (const tpl of this.templates) {
      const cv = el('canvas', { width: 320, height: 180 }); const c = cv.getContext('2d');
      const doc = tpl.build();
      fontsReady.then(() => { c.scale(320 / this.DW, 180 / this.DH); this.renderDoc(c, 0, false, doc); });
      grid.append(el('button', { class: 'projcard', type: 'button', onclick: () => { this.closeModal(); this.newProject(tpl.build(), tpl.name); } }, cv, el('strong', {}, tpl.name), el('span', { class: 'hint' }, tpl.desc)));
    }
    this.showModal('Empezar desde una plantilla', grid);
  }
}

/* diálogo de exportar de Miniaturas (Ctrl+E y «Exportar › Exportar…», I1.2) */
function ThumbExportDialog({ ed, d, p, on }) {
  const [status, setStatus] = useState('');
  return (
    <div class="secbody">
      <Row cols={2}>
        <Field label="Tamaño"><Select o={d} k="outSize" id={p + 'os'} list={[['1280', '1280 × 720 (YouTube)'], ['1920', '1920 × 1080'], ['2560', '2560 × 1440 (2K)']]} on={on} /></Field>
        <Field label="Nombre"><Text o={d} k="file" id={p + 'file'} on={on} placeholder={autoFileName(ed.pname, 'miniatura')} /></Field>
      </Row>
      <CanalDestino p={p} tipo="miniatura" />
      <div class="btnrow">
        <button class="btn primary" type="button" disabled={!DOWNLOADS} onClick={() => ed.exportImage('png', setStatus)}>Descargar PNG</button>
        <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => ed.exportImage('jpg', setStatus)}>Descargar JPG</button>
      </div>
      {d.variants && <div class="btnrow">
        <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => ed.exportVariants('jpg', setStatus)}>Las {d.variants.length} variantes (JPG)</button>
        <button class="btn" type="button" disabled={!DOWNLOADS} onClick={() => ed.exportVariants('png', setStatus)}>Las {d.variants.length} variantes (PNG)</button>
      </div>}
      <p class="status" role="status">{status}</p>
      {!DOWNLOADS && <p class="hint">Las descargas se activan al abrir esta página en claude.ai.</p>}
    </div>
  );
}

/* panel de la miniatura cuando no hay capa seleccionada: fondo, guías y proyecto
   (la exportación va en su diálogo con Ctrl+E o desde el menú Exportar, I1.2) */
function ThumbDocProps({ ed, d, p, on }) {
  return (
    <>
      <Section key="fondo" title="Fondo" open>
        <Field label="Tipo"><Select o={d} k="bgType" id={p + 'bgt'} list={[['color', 'Color liso'], ['gradient', 'Degradado']]} on={on} /></Field>
        <Row cols={2}>
          <Field label={d.bgType === 'gradient' ? 'Color 1' : 'Color'}><Color o={d} k="bg1" id={p + 'bg1'} on={on} /></Field>
          {d.bgType === 'gradient' ? <Field label="Color 2"><Color o={d} k="bg2" id={p + 'bg2'} on={on} /></Field> : <div />}
        </Row>
        {d.bgType === 'gradient' && <Field label="Ángulo"><Range o={d} k="bgAngle" id={p + 'bga'} min={0} max={360} step={5} fmt={v => v + '°'} on={on} /></Field>}
      </Section>
      <Section key="guias" title="Guías">
        <Check o={d} k="showSafe" id={p + 'safe'} label="Guía duración" title="Ver dónde cae la duración del vídeo" aria-label="Ver dónde cae la duración del vídeo" on={on} />
        <Check o={d} k="showGrid" id={p + 'grid'} label="Guía tercios" title="Cuadrícula de tercios" aria-label="Cuadrícula de tercios" on={on} />
      </Section>
      <ProjectSection ed={ed} />
    </>
  );
}

export { ThumbEditor };

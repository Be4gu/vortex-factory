import { A_LOS_LADOS, TRANS, cortes, duracion } from '../../model/transitions.js';
import { MAX_DUR, clamp } from '../../core/base.js';
import { KEY_EPS, KEY_PROPS, animated, keyTimes, moveKeys, removeKey, shiftKeys } from '../../engine/keys.js';
import { layerLabel } from '../../engine/layers.js';
import { AUD, ONDAS, ensureWave, tieneSonido, waveColumns } from '../../services/audio.js';
import { ensureTracks, kindOf, ordinalOf, trackOf, tracksOf } from '../../model/tracks.js';
const AUDIO_STRIP = 14, AUDIO_H_MIN = 42, AUDIO_H_MAX = 120; // franja del nombre en los clips de audio y límites de la altura de la pista A (L.5)
import { iconEl } from '../components/mount.jsx';
import { el } from '../dom.js';

/* tiempo que enseña la regla: la duración y, detrás, un espacio libre (el 15 % o 5 s) para arrastrar o alargar barras más allá del final */
const MAX_PPS = 300; // tope del zoom: 300 px por segundo (10 px por fotograma a 30 fps)
const spanOf = dur => dur + Math.max(5, dur * .15);
const TIPO = { video: 'vídeo', audio: 'audio', text: 'texto', image: 'imagen', sticker: 'sticker', shape: 'forma', subtitulos: 'subtítulos', fases: 'fases', tabla: 'tabla' };
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } }, lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const secLabel = s => String(Math.round(s * 100) / 100).replace('.', ',') + 's';

/* ---------- línea de tiempo del lienzo libre: cabeceras de pista a la izquierda (180 px), una barra por capa y el cabezal ----------
   El cabezal solo se mueve con un clic o arrastrando en la regla de segundos, o arrastrando el propio cabezal; un clic en un hueco de las pistas deselecciona (M.1).
   Ctrl + rueda acerca o aleja la línea de tiempo (zoom 1×–20×) y entonces se desplaza en horizontal. */
class Timeline {
  /** @param {import('./MotionEditor.jsx').MotionEditor} ed  @param {HTMLElement} root */
  constructor(ed, root) {
    this.ed = ed; this.root = root; this.track = null; this.head = null; this.ruler = null; this.marksEl = null; this.rangeEl = null; this.scroller = null; this.zoom = 1; this.waves = []; this._wp = 0;
    this.verCortado = lsGet('cs.verCortado') === '1'; this.ripple = lsGet('cs.ripple') === '1'; // R.2
    this.root.addEventListener('scroll', () => this.syncSticky());
  }
  get spanSeq() { return spanOf(this.ed.doc.dur); }
  /* tiempo que enseña la regla: el de la secuencia y, con «Ver lo cortado», lo que ocupan los bloques de material quitado intercalados */
  get span() { return this.spanSeq + (this.vista ? this.vista.total : 0); }
  /* R.4: de tiempo de la secuencia a posición en pantalla (en «segundos de pantalla»). lado 's': un principio (queda detrás de los bloques que empiezan justo ahí);
     lado 'e': un final (queda delante). Sin bloques, es la identidad */
  disp(t, lado = 's') {
    const V = this.vista; if (!V) return t;
    let x = t;
    for (const b of V.blocks) { if (b.at < t - 1e-6 || (lado === 's' && Math.abs(b.at - t) <= 1e-6)) x += b.w; else if (b.at > t) break; }
    return x;
  }
  px(t, lado = 's') { return this.disp(t, lado) / this.span * 100; }
  pw(a, b) { return Math.max(0, this.disp(b, 'e') - this.disp(a, 's')) / this.span * 100; }
  /* de posición en pantalla a tiempo de la secuencia (dentro de un bloque: el instante de la unión) */
  seqAt(x) {
    const V = this.vista; if (!V) return x;
    let acc = 0;
    for (const b of V.blocks) { const ds = b.at + acc; if (x < ds) break; if (x < ds + b.w) return b.at; acc += b.w; }
    return x - acc;
  }
  syncSticky() {
    const y = this.root.scrollTop || 0, t = y ? y + 'px' : '';
    if (this.ruler) this.ruler.style.top = t;
    if (this.marksEl) this.marksEl.style.top = t;
    if (this.rangeEl) this.rangeEl.style.top = t;
  }
  /* marcas de la regla: cada segundo sin zoom; con zoom, más finas si caben */
  buildRuler() {
    const d = this.ed.doc, z = this.zoom, sp = this.span, pps = (this.scroller?.clientWidth || 0) * z / sp;
    let step = z > 1 ? [1, .5, .25, .1].filter(s => s * pps >= 44).pop() || 1 : 1, coarse = 0;
    if (sp > 150 && step >= 1) { coarse = [1, 2, 5, 10, 15, 30, 60, 120, 300].find(v => v * pps >= 44) || 300; step = Math.max(step, coarse); } // escenas largas: marcas más separadas, todas con su hora
    const n = Math.floor(this.spanSeq / step + 1e-6), spans = [];
    for (let i = 0; i <= n; i++) {
      const s = i * step, label = coarse || step < 1 || d.dur <= 20 || (z > 1 && pps >= 44) || s % 5 === 0;
      spans.push(el('span', { style: `left:${this.px(s)}%` }, label ? secLabel(s) : ''));
    }
    for (const b of this.vista ? this.vista.blocks : []) spans.push(el('span', { class: 'tlrgap', title: 'Material quitado (no cuenta en la duración)', 'aria-hidden': 'true', style: `left:${this.px(b.at, 'e')}%;width:${b.w / sp * 100}%` })); // R.4: los tramos intercalados, en otro tono
    this.ruler.replaceChildren(...spans);
  }
  /* zoom alrededor del punto x (px dentro de la zona visible) */
  /* zoom máximo: el menor entre 20× y el que da MAX_PPS píxeles por segundo */
  maxZoom() { const w = this.scroller?.clientWidth || 0; return w ? clamp(MAX_PPS * this.span / w, 1, 20) : 20; }
  setZoom(nz, x) {
    const sc = this.scroller, z = this.zoom; nz = clamp(nz, 1, this.maxZoom()); if (!sc || nz === z) return;
    const at = (sc.scrollLeft + x) / z;
    this.zoom = nz; this.track.style.width = nz * 100 + '%'; sc.classList.toggle('zoomed', nz > 1); this.buildRuler();
    sc.scrollLeft = at * nz - x; this.syncXBar(); this.paintWaves(); // las ondas se vuelven a calcular para el zoom nuevo
  }
  /* acerca o aleja alrededor del cabezal (si se ve) o del centro */
  zoomBy(f) {
    const sc = this.scroller; if (!sc) return;
    const hx = clamp(this.disp(this.ed.T.t) / this.span) * sc.clientWidth * this.zoom - sc.scrollLeft;
    this.setZoom(this.zoom * f, hx >= 0 && hx <= sc.clientWidth ? hx : sc.clientWidth / 2);
  }
  /* «Ajustar» (Mayús+Z): toda la animación a lo ancho, como al abrir */
  fit() { const sc = this.scroller; if (!sc) return; this.setZoom(1, 0); sc.scrollLeft = 0; this.syncXBar(); }
  /* la barra horizontal propia: pegada al borde de abajo del panel para que se vea siempre, aunque las pistas lleguen más abajo */
  syncXBar() {
    const xb = this.xbar, sc = this.scroller; if (!xb || !sc) return;
    xb.hidden = this.zoom <= 1; xb.firstChild.style.width = this.zoom * 100 + '%';
    if (Math.abs(xb.scrollLeft - sc.scrollLeft) > 1) xb.scrollLeft = sc.scrollLeft;
  }
  /* desplaza (a páginas, como el «scroll continuo» de DaVinci) para que el instante t quede a la vista */
  reveal(t) {
    const sc = this.scroller; if (!sc || this.zoom <= 1) return;
    const w = sc.clientWidth, x = clamp(this.disp(t) / this.span) * w * this.zoom, l = sc.scrollLeft;
    if (x >= l + 8 && x <= l + w - 24) return;
    sc.scrollLeft = Math.max(0, x < l + 8 ? x - w * .9 : x - w * .1);
  }
  /* ---------- pistas (como DaVinci) ----------
     Arriba las pistas de vídeo (Vn arriba, V1 abajo), una línea separadora y debajo las de audio (A1…An). Cada pista tiene su cabecera a la
     izquierda y su fila a la derecha, y en la fila van los clips (las capas de siempre) con bordes rectos. Arrastrar un clip lo mueve en el
     tiempo y entre pistas del mismo tipo; soltarlo en la zona vacía de arriba (vídeo) o de abajo (audio) crea una pista nueva. */
  /* cabecera de una pista: nombre (doble clic: cambiarlo), ojo (vídeo) o silencio M (audio) y candado */
  buildTrackHeader(t) {
    const ed = this.ed, audio = t.kind === 'audio', sel = ed.selLayers().some(L => L.track === t.id);
    const nameBtn = el('button', {
      type: 'button', class: 'tlhmain', 'data-track-name': t.id, 'aria-pressed': sel ? 'true' : 'false',
      title: `${t.name} — Clic: seleccionar sus clips (Mayús suma). Doble clic: cambiar el nombre. Clic derecho: más opciones`,
      onclick: e => ed.selectTrack(t, e.shiftKey), ondblclick: () => ed.renameTrack(t),
    }, el('span', { class: 'tlhname' }, t.name));
    const lockBtn = el('button', {
      type: 'button', class: 'eye lock' + (t.locked ? ' on' : ''), 'aria-pressed': t.locked ? 'true' : 'false', 'aria-label': (t.locked ? 'Desbloquear ' : 'Bloquear ') + t.name,
      title: t.locked ? 'Desbloquear la pista' : 'Bloquear la pista (sus clips no se seleccionan ni se mueven)',
      onclick: () => ed.toggleTrack(t, 'locked'),
    }, iconEl(t.locked ? 'lock' : 'unlock', 14));
    const flagBtn = audio
      ? el('button', { type: 'button', class: 'eye mute' + (t.muted ? ' on' : ''), 'aria-pressed': t.muted ? 'true' : 'false', 'aria-label': (t.muted ? 'Dejar de silenciar ' : 'Silenciar ') + t.name, title: t.muted ? 'Quitar el silencio de la pista' : 'Silenciar la pista (no suena ni sale en el vídeo)', onclick: () => ed.toggleTrack(t, 'muted') }, 'M')
      : el('button', { type: 'button', class: 'eye vis', 'aria-pressed': t.hidden ? 'true' : 'false', 'aria-label': (t.hidden ? 'Mostrar ' : 'Ocultar ') + t.name, title: t.hidden ? 'Mostrar la pista' : 'Ocultar la pista (no se ve ni sale en el vídeo)', onclick: () => ed.toggleTrack(t, 'hidden') }, iconEl(t.hidden ? 'eyeOff' : 'eye', 14));
    const hdr = el('div', { class: 'tlhdr tk-' + t.kind + (sel ? ' sel' : '') + (t.hidden || t.muted ? ' off' : '') + (t.locked ? ' locked' : ''), 'data-track': t.id }, nameBtn, flagBtn, lockBtn);
    if (ed.showTrackMenu) hdr.addEventListener('contextmenu', e => ed.showTrackMenu(e, t));
    return [hdr, ...this.subHeaders(t)];
  }
  /* subfilas de claves de la capa principal (una por propiedad animada): van justo debajo de la pista de ese clip */
  subHeaders(t) {
    const L = this.ed.selected();
    return L && L.track === t.id && L.keys ? KEY_PROPS.filter(([p]) => animated(L, p)).map(([, label]) => el('div', { class: 'tlsubhdr', 'data-sub': L.id }, label)) : [];
  }
  /* zona vacía por encima de la última pista de vídeo (o por debajo de la última de audio): soltar un clip aquí crea una pista nueva */
  newZone(kind) { return el('div', { class: 'tlnew ' + (kind === 'video' ? 'v' : 'a'), 'data-new': kind, title: kind === 'video' ? 'Suelta aquí un clip para crear una pista de vídeo nueva' : 'Suelta aquí un clip de audio para crear una pista de audio nueva' }); }
  newHeader(kind) {
    const b = el('button', { type: 'button', class: 'tlnewbtn', title: kind === 'video' ? 'Añadir una pista de vídeo encima' : 'Añadir una pista de audio debajo', onclick: () => this.ed.addTrackAt(kind) }, el('span', { class: 'tlplus', 'aria-hidden': 'true' }, '+'), kind === 'video' ? 'Pista de vídeo' : 'Pista de audio');
    return el('div', { class: 'tlnewhdr ' + (kind === 'video' ? 'v' : 'a') }, b);
  }
  /* R.3: al soltar el movimiento de `moving` (un clip con lo vinculado y lo seleccionado), si algún borde cae cerca del borde de un vecino de su pista (solape o
     hueco de menos de max(0,3 s, `px` px)), todo el grupo se desplaza lo justo para quedar pegado. No toca nada si el desplazamiento crearía otro solape o saca algo
     de la escena. Devuelve lo que se ha movido (s) */
  pegar(moving, pxSeg) {
    const d = this.ed.doc, tol = Math.max(.3, pxSeg), EPSL = 1e-6;
    const fuera = d.layers.filter(o => !moving.includes(o) && Number.isFinite(o.start) && Number.isFinite(o.end));
    let mejor = null;
    for (const m of moving) for (const o of fuera) {
      if (o.track !== m.track) continue;
      // m acaba dentro de o por la izquierda (solape) o antes de él (hueco): el final de m al principio de o
      const dEnd = o.start - m.end, dStart = o.end - m.start;
      /** @type {[number, boolean][]} */ const casos = [[dEnd, m.end > o.start - tol && m.end < o.start + tol && m.start < o.start + EPSL], [dStart, m.start > o.end - tol && m.start < o.end + tol && m.end > o.end - EPSL]];
      for (const [dx, cae] of casos) {
        if (cae && Math.abs(dx) > EPSL && (!mejor || Math.abs(dx) < Math.abs(mejor))) mejor = dx;
      }
    }
    if (mejor == null) return 0;
    for (const m of moving) { // el desplazamiento no puede crear otro solape ni salirse por la izquierda
      if (m.start + mejor < -EPSL) return 0;
      if (fuera.some(o => o.track === m.track && m.start + mejor < o.end - EPSL && m.end + mejor > o.start + EPSL)) return 0;
    }
    for (const m of moving) { m.start += mejor; m.end += mejor; }
    return mejor;
  }
  /* ---------- R.2: ver lo cortado (como DaVinci) ----------
     Cada clip de vídeo o audio enseña, rayado, el material del archivo original que queda fuera de sus bordes (con su onda dibujada encima), y entre dos
     cortes seguidos del mismo archivo sale lo que se quitó. Arrastrar un borde hacia lo rayado recupera material; con «Ripple» los clips de detrás se
     desplazan; Alt + arrastrar la unión de dos clips seguidos del mismo archivo mueve el corte de los dos a la vez sin cambiar la duración. */
  toggleCut() { this.verCortado = !this.verCortado; lsSet('cs.verCortado', this.verCortado ? '1' : '0'); this.build(); return this.verCortado; }
  toggleRipple() { this.ripple = !this.ripple; lsSet('cs.ripple', this.ripple ? '1' : '0'); this.build(); return this.ripple; }
  /* ---------- R.4: lo cortado, intercalado ----------
     Con «Ver lo cortado» cada tramo de material quitado entre dos cortes seguidos del mismo archivo se intercala como su propio bloque rayado (con su onda y
     «✂ 0,4s») entre los dos clips, sin pisar nada; antes del primer corte y después del último salen hasta 10 s del original sin usar. Solo es la vista: el
     montaje no cambia. Todas las pistas abren el mismo ancho en ese punto (una columna apagada) para seguir alineadas. */
  calcVista() {
    const d = this.ed.doc, CAP = 10, crudos = [], porPista = new Map();
    for (const L of d.layers) if ((L.type === 'video' || L.type === 'audio') && L.src && Number.isFinite(L.start) && Number.isFinite(L.end)) { if (!porPista.has(L.track)) porPista.set(L.track, []); porPista.get(L.track).push(L); }
    for (const [track, ls] of porPista) {
      const porSrc = new Map();
      for (const L of ls.sort((a, b) => a.start - b.start)) { if (!porSrc.has(L.src)) porSrc.set(L.src, []); porSrc.get(L.src).push(L); }
      for (const lista of porSrc.values()) lista.forEach((L, i) => {
        const from = L.from || 0, len = L.end - L.start, total = this.ed.clipDur(L), A = lista[i - 1], B = lista[i + 1];
        const ady = (X, Y) => X && Y && Math.abs(Y.start - X.end) < .25;
        if (!(ady(A, L))) { if (from > .04) crudos.push({ tipo: 'pre', at: L.start, real: from, w: Math.min(from, CAP), s0: from - Math.min(from, CAP), L, track }); }
        if (ady(L, B)) {
          const quitado = (B.from || 0) - (from + len);
          if (quitado > .04) crudos.push({ tipo: 'mid', at: L.end, real: quitado, w: Math.min(quitado, CAP), s0: from + len, L, B, track, colapsado: quitado > CAP });
        } else {
          const post = Number.isFinite(total) ? total - from - len : 0;
          if (post > .04) crudos.push({ tipo: 'post', at: L.end, real: post, w: Math.min(post, CAP), s0: from + len, L, track });
        }
      });
    }
    // un mismo punto de la secuencia en varias pistas (vídeo y su audio): un solo hueco, del ancho del mayor
    const porAt = new Map();
    for (const b of crudos) { const k = Math.round(b.at * 1000); const g = porAt.get(k); if (g) g.w = Math.max(g.w, b.w); else porAt.set(k, { at: b.at, w: b.w }); }
    const blocks = [...porAt.values()].sort((a, b) => a.at - b.at);
    return { crudos, blocks, total: blocks.reduce((n, b) => n + b.w, 0) };
  }
  /* los bloques rayados de una pista, y (aparte) las columnas apagadas que ocupan en todas las pistas */
  bloques(track) {
    const sp = this.span, out = [];
    for (const b of this.vista.crudos.filter(c => c.track === track)) {
      const L = b.L, txt = b.colapsado ? `⋯ ${Math.floor(b.real / 60)}:${String(Math.round(b.real % 60)).padStart(2, '0')} quitados` : `✂ ${secLabel(b.real)}`;
      const g = el('div', { class: `tlghost ${b.tipo}`, 'data-ghost': L.id, 'data-cut': b.real.toFixed(2), style: `left:${this.px(b.at, 'e')}%;width:${b.w / sp * 100}%`, title: b.tipo === 'mid' ? `Entre estos dos cortes se quitaron ${secLabel(b.real)} del original` : `${secLabel(b.w)} del original sin usar ${b.tipo === 'pre' ? 'antes' : 'después'} de este corte` });
      const A = !(L.type === 'video' && L.silent) && (AUD.get(L.src) || ONDAS.get(L.src));
      if (A) { const cv = el('canvas', { class: 'tlbarwave tlghostwave', 'aria-hidden': 'true' }); g.append(cv); this.waves.push({ cv, A, L, color: '#9fb3bb', ghost: { s0: b.s0, s1: b.s0 + b.w } }); }
      g.append(el('span', { class: 'tlcut' + (b.tipo === 'mid' ? '' : ' fuera') }, txt));
      out.push(g);
    }
    return out;
  }
  columnasHueco() { return (this.vista ? this.vista.blocks : []).map(b => el('div', { class: 'tlgapcol', 'aria-hidden': 'true', style: `left:${this.px(b.at, 'e')}%;width:${b.w / this.span * 100}%` })); }
  /* los dos clips seguidos del mismo archivo (en la misma pista) que comparten la unión que se agarra por el borde `mode` ('l' o 'r') de L; null si no hay */
  parUnion(L, mode) {
    const d = this.ed.doc, o = d.layers.find(M => M !== L && M.track === L.track && M.type === L.type && M.src === L.src && Math.abs(mode === 'r' ? M.start - L.end : M.end - L.start) < .05);
    return o ? (mode === 'r' ? { X: L, Y: o } : { X: o, Y: L }) : null;
  }
  /* edición «roll»: la unión de X (a la izquierda) e Y (a la derecha) se mueve dt: X acaba dt después, Y empieza dt después y su archivo avanza dt (el
     contenido de lo que no se toca sigue donde estaba). Lo vinculado (el audio del vídeo) hace lo mismo. La duración total no cambia. */
  rollEdit({ X, Y }, track, w, x0, pointerId) {
    const ed = this.ed, d = ed.doc, sp = this.span, fps = d.fps || 30, q = v => Math.round(v * fps) / fps;
    const Xe0 = X.end, Ys0 = Y.start, Yf0 = Y.from || 0, Xf0 = X.from || 0;
    const mx = ed.linkMates(X).map(M => ({ M, e: M.end })), my = ed.linkMates(Y).map(M => ({ M, s: M.start, f: M.from || 0 }));
    const lo = Math.max(-(X.end - X.start - .1), -Yf0), hi = Math.min(Y.end - Y.start - .1, ed.clipDur(X) - (Xf0 + (X.end - X.start)));
    let dt = 0, frame = 0;
    this.busy = true; track.classList.add('dragging');
    const barOf = o => track.querySelector(`.tlbar[data-id="${o.id}"]`);
    const pinta = () => {
      for (const o of [X, Y, ...mx.map(k => k.M), ...my.map(k => k.M)]) { const b = barOf(o); if (b) { b.style.left = `${this.px(o.start)}%`; b.style.width = `${this.pw(o.start, o.end)}%`; } }
      this.schedulePaint();
    };
    const mv = ev => {
      dt = clamp(q((ev.clientX - x0) / w * sp), lo, hi); // (en pantalla; dentro del bloque de al lado, 1 s de pantalla = 1 s de original)
      X.end = Xe0 + dt; Y.start = Ys0 + dt; Y.from = Yf0 + dt;
      for (const k of mx) k.M.end = k.e + dt;
      for (const k of my) { k.M.start = k.s + dt; k.M.from = k.f + dt; }
      this.guide(Ys0 + dt);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; pinta(); });
      ed.T.setPlaying(false);
    };
    const up = () => {
      track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up);
      if (frame) cancelAnimationFrame(frame);
      this.guide(null); this.busy = false; track.classList.remove('dragging');
      ed.commit(); ed.buildLayers(); ed.buildProps(); this.build();
    };
    track.addEventListener('pointermove', mv); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  }
  /* transiciones: en cada corte entre dos clips seguidos, un botón (＋, o el lazo de la que haya con lo que dura) que abre la lista */
  uniones(t) {
    const ed = this.ed, d = ed.doc;
    return cortes(d).filter(c => c.B.track === t.id).flatMap(({ A, B, at }) => {
      const tr = B.trans, info = tr && TRANS.get(tr.tipo), dur = tr ? duracion(A, B) : 0, ini = tr && A_LOS_LADOS.has(tr.tipo) ? at - dur / 2 : at;
      const b = el('button', { type: 'button', class: 'tltrans' + (tr ? ' on' : ''), 'data-corte': B.id, tabindex: '-1', disabled: !!t.locked, style: `left:${this.px(at)}%`,
        title: tr ? `${info.nombre}, ${secLabel(dur)}. Pulsa para cambiarla o quitarla.` : 'Poner una transición en este corte (T)', 'aria-label': tr ? `Transición ${info.nombre} en ${secLabel(at)}` : `Poner una transición en ${secLabel(at)}`, onclick: e => ed.menuTransicion(B, e) }, tr ? '' : '+');
      b.addEventListener('pointerdown', e => e.stopPropagation());
      return [...(tr ? [el('span', { class: 'tltransdur', 'aria-hidden': 'true', style: `left:${this.px(ini)}%;width:${this.pw(ini, ini + dur)}%` })] : []), b];
    });
  }
  /* la barra (clip) de una capa, con todo lo que se hace con ella */
  buildBar(L, track) {
    const ed = this.ed, d = ed.doc, sp = this.span, cap = Math.min(this.spanSeq, MAX_DUR), media = L.type === 'video' || L.type === 'audio';
    const falta = ed.isMissing && ed.isMissing(L); // su medio no tiene el archivo (K.7): clip rayado en rojo, con ⚠
    const barStyle = Number.isFinite(L.start) && Number.isFinite(L.end)
      ? `left:${this.px(L.start)}%;width:${Math.max(.5, this.pw(L.start, L.end))}%`
      : 'display:none';
    const title = falta ? `${layerLabel(L)}
⚠ Falta el archivo de este clip: selecciónalo y usa «Buscar archivo…» en el inspector.` : layerLabel(L);
    const nombre = `${layerLabel(L)}, ${TIPO[L.type] || L.type}, de ${secLabel(L.start)} a ${secLabel(L.end)}${L.hidden ? ', oculto' : ''}${falta ? ', falta el archivo' : ''}`;
    const bar = el('div', { class: 'tlbar t-' + L.type + (L.link ? ' linked' : '') + (ed.isSel(L.id) ? ' sel' : '') + (L.hidden ? ' off' : '') + (falta ? ' missing' : ''), style: barStyle, 'data-id': L.id, title,
      role: 'button', tabindex: '-1', 'aria-pressed': ed.isSel(L.id) ? 'true' : 'false', 'aria-label': nombre },
      ...this.barWave(L), ...this.barStepMarks(L), el('span', { class: 'grip l' }), ...(L.link ? [el('span', { class: 'tllink', 'aria-label': 'Vinculado' }, iconEl('link', 11))] : []),
      ...(falta ? [el('span', { class: 'tlwarn', 'aria-label': 'Falta el archivo' }, '⚠')] : []), el('span', { class: 'tlname' }, layerLabel(L)), el('span', { class: 'grip r' }));
    bar.addEventListener('focus', () => this.rove(bar));
    bar.addEventListener('keydown', e => this.barKey(e, L, bar));
    bar.addEventListener('contextmenu', e => ed.showBarMenu(e, L)); // menú del clip: vincular, cortar, duplicar, eliminar
    bar.addEventListener('dblclick', e => { e.stopPropagation(); ed.renameLayer(L); });
    bar.addEventListener('pointerdown', e => {
      e.stopPropagation();
      if (e.button !== 0) return; // el botón derecho abre el menú, no arrastra
      ed.T.setPlaying(false); ed.dirty = true;
      // Mayús + clic: añade o quita el clip (y su grupo) de la selección, sin arrastrar
      if (e.shiftKey) { ed.toggleSel(L.id); ed.refresh(false); return; }
      if (ed.isSel(L.id)) ed.makePrimary(L.id); else ed.setSelection([L.id]);
      this._noReveal = true; ed.buildLayers(); this.markSel();
      if (ed.trackLocked(L)) return; // en una pista bloqueada se selecciona, pero no se mueve
      const mode = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm';
      const w = track.getBoundingClientRect().width, x0 = e.clientX, s0 = L.start, e0 = L.end, f0 = L.from || 0; track.setPointerCapture(e.pointerId);
      // R.2: Alt + arrastrar la unión de dos clips seguidos del mismo archivo: el corte se mueve en los dos a la vez y la duración total no cambia
      const par = e.altKey && media && mode !== 'm' ? this.parUnion(L, mode) : null;
      if (par) { this.rollEdit(par, track, w, x0, e.pointerId); return; }
      // al mover, los demás clips seleccionados (y lo vinculado) van con este (sin salirse de la animación)
      const group = mode === 'm' ? ed.selLayers().filter(o => o !== L && !ed.trackLocked(o)).map(o => ({ o, s: o.start, e: o.end })) : [];
      const lo = Math.min(0, ...group.map(g => g.s - s0)), hi = Math.max(0, ...group.map(g => g.e - e0));
      // al recortar un borde, lo vinculado (el audio de un vídeo, o al revés) se recorta en la misma medida; al mover ya va en `group`
      const mates = mode === 'm' ? [] : ed.linkMates(L).map(M => ({ M, s: M.start, e: M.end, f: M.from || 0 }));
      // R.2 «Ripple»: lo que va detrás en la misma pista (y en la de lo vinculado) se desplaza lo que cambia la duración del clip
      const pistas = new Set([L.track, ...mates.map(k => k.M.track)]);
      const rip = (this.ripple || this.verCortado) && media && mode !== 'm'; // en «Ver lo cortado», recuperar material empuja a lo de detrás (el bloque se encoge)
      const seg = rip ? d.layers.filter(o => o !== L && !mates.some(k => k.M === o) && pistas.has(o.track) && !ed.frozen(o) && Number.isFinite(o.start) && o.start >= e0 - 1e-6).map(o => ({ o, s: o.start, e: o.end })) : [];
      // vertical: el clip y los que van con él suben o bajan el mismo número de pistas dentro de su tipo (el audio de un vídeo, a la A del mismo número)
      const moving = [L, ...group.map(g => g.o)], ord0 = new Map(moving.map(o => [o, ordinalOf(d, trackOf(d, o)) || 1]));
      const minOrd = Math.min(...ord0.values()), kind = kindOf(L);
      let dOrd = 0, shifted = 0; // pistas que se ha movido y lo que ya se han desplazado las claves (van con su barra)
      // imán (salvo con Mayús): al principio y al final, al cabezal y a los bordes de los demás clips; si no, a fotogramas
      const fps = d.fps || 30, q = v => Math.round(v * fps) / fps, tol = 8 / w * sp;
      const targets = [0, d.dur, ed.T.t, ...(d.markers || []).map(m => m.t), ...(ed.T.range ? [ed.T.range.a, ed.T.range.b] : []), ...d.layers.filter(o => o !== L && !group.some(g => g.o === o)).flatMap(o => [o.start, o.end])];
      // R.3: los bordes de los vecinos de la misma pista (los de cada clip que se mueve) mandan sobre el cabezal, las marcas y los bordes de otras pistas:
      // así un borde de otra pista a unos píxeles no impide pegarse al clip de al lado
      const vecinos = d.layers.filter(o => !moving.includes(o) && moving.some(m => m.track === o.track) && Number.isFinite(o.start) && Number.isFinite(o.end)).flatMap(o => [o.start, o.end]);
      const cerca = (lista, v) => lista.reduce((b, t) => Math.abs(t - v) < tol && (b == null || Math.abs(t - v) < Math.abs(b - v)) ? t : b, null);
      const near = v => cerca(vecinos, v) ?? cerca(targets, v);
      const snap = (v, free) => { const n = free ? null : near(v); this.guide(n); return n ?? q(v); };
      this.busy = true; // mientras se arrastra no se reconstruye la línea de tiempo (llegan ondas y transcripciones)
      track.classList.add('dragging');
      const barOf = o => o === L ? bar : track.querySelector(`.tlbar[data-id="${o.id}"]`);
      // pista a la que apunta el puntero: la fila sobre la que está; por encima de la de más arriba (vídeo) o por debajo de la última (audio), una nueva
      const ordAt = y => {
        const rows = [...track.querySelectorAll(`.tlrow.tk-${kind}[data-track]`)]; if (!rows.length) return 1;
        const rs = rows.map(r => r.getBoundingClientRect()), n = rows.length;
        if (kind === 'video') { if (y < rs[0].top) return n + 1; const i = rs.findIndex(r => y < r.bottom); return i < 0 ? 1 : n - i; }
        if (y >= rs[n - 1].bottom) return n + 1; const i = rs.findIndex(r => y < r.bottom); return i < 0 ? n : Math.max(1, i + 1);
      };
      // pone la barra (aún sin soltar) en la fila de la pista a la que irá, o en la zona de pista nueva
      const show = () => {
        track.querySelectorAll('.tlnew.hot').forEach(z => z.classList.remove('hot'));
        for (const o of moving) {
          const t = ord0.get(o) + dOrd, k = kindOf(o), tr = tracksOf(d, k)[t - 1], b = barOf(o); if (!b) continue;
          const host = tr ? track.querySelector(`.tlrow[data-track="${tr.id}"]`) : track.querySelector(`.tlnew[data-new="${k}"]`);
          if (host && b.parentElement !== host) host.appendChild(b);
          if (!tr && host) host.classList.add('hot');
        }
      };
      let libre = false; // con Mayús el imán (y el pegado al soltar) se apagan
      const mv = ev => { const dt0 = (ev.clientX - x0) / w * sp, free = ev.shiftKey; libre = free;
        const dt = mode === 'm' && this.vista ? this.seqAt(this.disp(s0) + dt0) - s0 : dt0; // R.4: al mover, de pantalla a secuencia (los bloques intercalados no cuentan)
        if (mode === 'm') {
          const len = e0 - s0, ns = clamp(s0 + dt, 0, cap - len), a = free ? null : near(ns), b = free ? null : near(ns + len);
          const st = a != null && (b == null || Math.abs(a - ns) <= Math.abs(b - ns - len)) ? a : b != null ? b - len : q(ns);
          L.start = clamp(st, -lo, cap - len - hi); L.end = L.start + len;
          if (!free && b != null && st === b - len && L.start === st) L.end = b; // pegado por el final: el final es EXACTAMENTE el borde del vecino (sin decimales de más)
          this.guide(!free && (a != null || b != null) && Math.abs(L.start - st) < 1e-9 ? (a != null && st === a ? a : b != null && st === b - len ? b : null) : null);
          for (const g of group) { g.o.start = g.s + (L.start - s0); g.o.end = g.e + (L.start - s0); }
          const dk = (L.start - s0) - shifted; if (dk) { moving.forEach(o => shiftKeys(o, dk)); shifted += dk; ed._syncedT = NaN; }
          group.forEach(g => { const gb = barOf(g.o); if (gb) gb.style.left = `${this.px(g.o.start)}%`; });
          const nd = Math.max(1 - minOrd, ordAt(ev.clientY) - ord0.get(L)); if (nd !== dOrd) { dOrd = nd; show(); }
        }
        // un vídeo o un audio se recorta: lo que se ve y oye sigue en su sitio, y el final no pasa del archivo
        else if (mode === 'l') { if (media) { L.start = s0; L.end = e0; L.from = f0; ed.trimStart(L, snap(s0 + dt, free)); } else L.start = clamp(snap(s0 + dt, free), 0, L.end - .1); }
        else L.end = clamp(snap(e0 + dt, free), L.start + .1, media ? ed.maxEnd(L, cap) : cap); // un vídeo o un audio solo se alarga hasta el final de su archivo
        for (const k of mates) { Object.assign(k.M, { start: k.s, end: k.e, from: k.f }); } if (mates.length) ed.mirrorClip(L, s0, e0, f0);
        if (rip) { // con Ripple, el principio no se mueve: lo que se gana o se pierde en la cabeza cambia la duración del clip y empuja a los de detrás
          if (mode === 'l') for (const o of [L, ...mates.map(k => k.M)]) { const base = o === L ? s0 : mates.find(k => k.M === o).s, len = o.end - o.start; o.start = base; o.end = base + len; }
          const dl = (L.end - L.start) - (e0 - s0);
          for (const g of seg) { g.o.start = Math.max(0, g.s + dl); g.o.end = g.o.start + (g.e - g.s); const gb = barOf(g.o); if (gb) gb.style.left = `${this.px(g.o.start)}%`; }
        }
        for (const o of [L, ...mates.map(k => k.M)]) { const ob = barOf(o); if (ob) { ob.style.left = `${this.px(o.start)}%`; ob.style.width = `${this.pw(o.start, o.end)}%`; } }
        if (media && mode !== 'm') this.schedulePaint(); ed.T.setPlaying(false); }; // el cabezal no se mueve: solo lo mueven la regla y el propio cabezal
      const upf = () => {
        track.removeEventListener('pointermove', mv); track.removeEventListener('pointerup', upf); track.removeEventListener('pointercancel', upf);
        this.guide(null); this.busy = false; track.classList.remove('dragging');
        for (const g of seg) { const dk = g.o.start - g.s; if (dk) { shiftKeys(g.o, dk); ed._syncedT = NaN; } } // las claves de lo desplazado van con su barra
        if (mode === 'm' && !libre && (L.start !== s0 || dOrd !== 0)) { // R.3: soltado a menos de 0,3 s (o 10 px) del borde de un vecino de la pista: se pega, no lo pisa ni deja hueco
          const salto = this.pegar(moving, 10 / w * sp);
          if (salto) for (const o of moving) { shiftKeys(o, salto); ed._syncedT = NaN; }
        }
        const changed = dOrd !== 0 || L.start !== s0 || L.end !== e0 || mates.some(k => k.M.start !== k.s || k.M.end !== k.e);
        if (changed) ed.dropClips(mode === 'm' ? moving.map(o => [o, ord0.get(o) + dOrd]) : [L, ...mates.map(k => k.M)].map(o => [o, null]));
        const grew = ed.fitDuration(); ed.commit(); ed.buildLayers(); ed.buildProps();
        if (changed || grew || (media && mode !== 'm') || this._pendingBuild) this.build(); else { this.markSel(); this.paintWaves(); }
      };
      track.addEventListener('pointermove', mv); track.addEventListener('pointerup', upf); track.addEventListener('pointercancel', upf);
    });
    return bar;
  }
  /* ---------- clips con el teclado (V-4): un solo clip en el orden de Tab y el foco "rueda" entre ellos ---------- */
  rove(bar) { this.track?.querySelectorAll('.tlbar').forEach(b => { b.tabIndex = b === bar ? 0 : -1; }); }
  initRove() {
    const bars = [...(this.track?.querySelectorAll('.tlbar') || [])], cur = bars.find(b => b.classList.contains('sel')) || bars[0];
    bars.forEach(b => { b.tabIndex = b === cur ? 0 : -1; });
  }
  focusBar(id) { const b = this.track?.querySelector(`.tlbar[data-id="${id}"]`); if (b) { this.rove(b); b.focus(); } }
  /* ← → pasan al clip de al lado en la pista; ↑ ↓ cambian de pista; Intro lo selecciona (Mayús suma); Alt+← → lo mueve un fotograma (Mayús: un segundo) */
  barKey(e, L, bar) {
    if (e.ctrlKey || e.metaKey || e.target !== bar) return;
    const ed = this.ed, k = e.key, d = ed.doc, fr = 1 / (d.fps || 30), startOf = b => { const o = ed.layer(b.getAttribute('data-id')); return o ? o.start : 0; };
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.altKey) {
      if (k === 'ArrowLeft' || k === 'ArrowRight') { stop(); this.nudge(L, (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : fr)); }
      return;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      stop();
      const sib = [...(bar.parentElement?.querySelectorAll(':scope > .tlbar') || [])].sort((a, b) => startOf(a) - startOf(b)), n = sib[sib.indexOf(bar) + (k === 'ArrowLeft' ? -1 : 1)];
      if (n) { this.rove(n); n.focus(); }
    } else if (k === 'ArrowUp' || k === 'ArrowDown') {
      stop();
      const rows = [...this.track.querySelectorAll('.tlrow[data-track]')], i = rows.indexOf(bar.parentElement), step = k === 'ArrowUp' ? -1 : 1;
      for (let j = i + step; j >= 0 && j < rows.length; j += step) {
        const bars = [...rows[j].querySelectorAll(':scope > .tlbar')]; if (!bars.length) continue;
        const n = bars.reduce((m, b) => Math.abs(startOf(b) - L.start) < Math.abs(startOf(m) - L.start) ? b : m);
        this.rove(n); n.focus(); break;
      }
    } else if (k === 'Enter') {
      stop();
      ed.T.setPlaying(false); ed.dirty = true;
      if (e.shiftKey) { ed.toggleSel(L.id); ed.refresh(false); } else { if (ed.isSel(L.id)) ed.makePrimary(L.id); else ed.setSelection([L.id]); ed.buildLayers(); this._noReveal = true; this.markSel(); ed.buildProps(); }
      this.focusBar(L.id);
    }
  }
  /* mueve el clip (y los seleccionados que van con él) dt segundos sin salirse de 0 ni de la animación; las pistas bloqueadas no se tocan */
  nudge(L, dt) {
    const ed = this.ed, set = ed.isSel(L.id) ? ed.selLayers() : [L], ls = set.filter(o => !ed.frozen(o) && Number.isFinite(o.start) && Number.isFinite(o.end));
    if (!ls.length || ed.frozen(L)) return;
    const cap = Math.min(this.spanSeq, MAX_DUR);
    dt = Math.max(dt, -Math.min(...ls.map(o => o.start))); dt = Math.min(dt, cap - Math.max(...ls.map(o => o.end)));
    if (Math.abs(dt) < 1e-9) return;
    for (const o of ls) { o.start += dt; o.end += dt; shiftKeys(o, dt); }
    ed._syncedT = NaN; ed.dropClips(ls.map(o => [o, null])); ed.fitDuration(); ed.commit(true); ed.buildLayers(); ed.buildProps(); this.build(); this.focusBar(L.id);
  }
  audioH() { const v = Number(this._audioH ?? (() => { try { return localStorage.getItem('cs.audioH'); } catch { return null; } })()); return Number.isFinite(v) && v >= AUDIO_H_MIN ? Math.min(AUDIO_H_MAX, v) : AUDIO_H_MIN; }
  setAudioH(v, body) {
    this._audioH = Math.round(Math.max(AUDIO_H_MIN, Math.min(AUDIO_H_MAX, v)));
    try { localStorage.setItem('cs.audioH', String(this._audioH)); } catch { /* sin almacenamiento: vale solo en esta sesión */ }
    if (body) body.style.setProperty('--ah', this._audioH + 'px');
    this.schedulePaint();
  }
  /* guía fina en el instante al que se imanta un clip al arrastrarlo (null: la quita) */
  guide(t) {
    if (t == null || !this.track) { this._guide?.remove(); this._guide = null; return; }
    if (!this._guide || !this._guide.isConnected) this._guide = el('div', { class: 'tlguide', 'aria-hidden': 'true' });
    this._guide.style.left = this.px(t) + '%'; if (!this._guide.parentNode) this.track.append(this._guide);
  }
  build() {
    if (this.busy) { this._pendingBuild = true; return; } // en pleno arrastre se pospone
    this._pendingBuild = false;
    this.vista = this.verCortado ? this.calcVista() : null; // R.4
    const ed = this.ed, d = ed.doc, top = this.root.scrollTop || 0, sp = this.span;
    this.waves = [];
    ensureTracks(d, true);
    const ruler = this.ruler = el('div', { class: 'ruler' });
    const head = el('div', { class: 'playhead', title: 'Arrastra para moverte por la animación. Con el teclado: ← → un fotograma (Mayús: un segundo)', role: 'slider', tabindex: '0', 'aria-label': 'Cabezal', 'aria-valuemin': '0', 'aria-valuemax': String(d.dur), 'aria-valuenow': String(ed.T.t) });
    head.addEventListener('keydown', e => {
      const fps = d.fps || 30, dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (dir) { e.preventDefault(); e.stopPropagation(); ed.seek(Math.round((ed.T.t + dir * (e.shiftKey ? 1 : 1 / fps)) * fps) / fps); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); ed.seek(e.key === 'Home' ? 0 : d.dur); }
    });
    const range = this.rangeEl = el('div', { class: 'tlrange', hidden: true, title: 'Tramo I/O: se repite al reproducir y se puede exportar solo (I entrada, O salida; X lo quita)' });
    const marks = this.marksEl = this.buildMarkers();
    const vt = tracksOf(d, 'video').reverse(), at = tracksOf(d, 'audio'); // Vn arriba y V1 abajo; A1 y siguientes debajo de la línea
    const aRows = this.audioRow();
    const hdrsCol = el('div', { class: 'tlhdrs' },
      el('div', { class: 'tlhead' }, el('strong', { title: 'Arrastra los clips para moverlos (en el tiempo y entre pistas) o recortarlos; se imantan. Ctrl + rueda: zoom.' }, 'Línea de tiempo'),
        el('span', { class: 'tlzoom' },
          el('button', { type: 'button', 'data-zoom': 'out', 'aria-label': 'Alejar la línea de tiempo', title: 'Alejar (tecla -)', onclick: () => this.zoomBy(1 / 1.5) }, '−'),
          el('button', { type: 'button', 'data-zoom': 'in', 'aria-label': 'Acercar la línea de tiempo', title: 'Acercar (tecla +)', onclick: () => this.zoomBy(1.5) }, '+'),
          el('button', { type: 'button', 'data-zoom': 'fit', 'aria-label': 'Ajustar la línea de tiempo a la ventana', title: 'Ajustar toda la animación a lo ancho (Mayús+Z)', onclick: () => this.fit() }, 'Ajustar')),
        el('span', { class: 'tltools' },
          el('button', { type: 'button', 'data-cut': 'toggle', class: 'tltool' + (this.verCortado ? ' on' : ''), 'aria-label': 'Ver lo cortado', 'aria-pressed': this.verCortado ? 'true' : 'false', title: 'Ver lo cortado (V): entre cada dos cortes del mismo archivo se intercala, rayado y con su onda, lo que se quitó (solo es la vista); antes y después, hasta 10 s sin usar', onclick: () => this.toggleCut() }, '✂'),
          el('button', { type: 'button', 'data-ripple': 'toggle', class: 'tltool' + (this.ripple ? ' on' : ''), 'aria-label': 'Ripple', 'aria-pressed': this.ripple ? 'true' : 'false', title: 'Ripple: al alargar o acortar un clip por un borde, los de detrás se desplazan (así no se pisan ni queda hueco)', onclick: () => this.toggleRipple() }, 'R'))),
      this.newHeader('video'), ...vt.flatMap(t => this.buildTrackHeader(t)), el('div', { class: 'tlsephdr' }), ...at.flatMap(t => this.buildTrackHeader(t)), this.newHeader('audio'),
      ...(aRows.length ? [el('div', { class: 'tlhdr tlaudiohdr', title: d.audio?.name || 'Audio' }, el('span', { class: 'tlhname' }, 'Audio'))] : []));
    const track = el('div', { class: 'tltracks', style: this.zoom > 1 ? `width:${this.zoom * 100}%` : '' });
    const trackRow = t => {
      const clips = d.layers.filter(L => L.track === t.id);
      const r = el('div', { class: 'tlrow tk-' + t.kind + (t.hidden || t.muted ? ' off' : '') + (t.locked ? ' locked' : ''), 'data-track': t.id }, ...clips.map(L => this.buildBar(L, track)), ...(this.vista ? this.bloques(t.id) : []), ...clips.flatMap(L => this.keyMarks(L, null)), ...(t.kind === 'video' ? this.uniones(t) : []));
      const L = ed.selected();
      return [r, ...(L && L.track === t.id ? this.subRows(L) : [])];
    };
    track.append(ruler, ...this.columnasHueco(), el('div', { class: 'tlfree', style: `left:${this.px(d.dur, 'e')}%`, title: 'Espacio libre tras el final: arrastra o alarga un clip hasta aquí y la duración crece sola' }),
      this.newZone('video'), ...vt.flatMap(trackRow), el('div', { class: 'tlsep' }), ...at.flatMap(trackRow), this.newZone('audio'), ...aRows, range, marks, head);
    // clic o arrastre en la regla de segundos o sobre el propio cabezal: mueve el cabezal. Un clic en un hueco de las pistas (filas vacías, separadores,
    // zonas de pista nueva) solo deselecciona, como DaVinci, y no mueve nada
    track.addEventListener('pointerdown', e => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.button !== 0 || !t || t.closest('.tlbar, .tlsub, .tlkey')) return;
      if (!t.closest('.ruler, .playhead')) {
        if (!e.shiftKey && ed.userSelIds().length) { ed.sel = null; ed.refresh(false); }
        e.preventDefault(); return;
      }
      const fps = d.fps || 30, seek = ev => { const rr = track.getBoundingClientRect(); ed.T.t = Math.min(this.spanSeq, Math.round(this.seqAt(clamp((ev.clientX - rr.left) / rr.width) * sp) * fps) / fps); ed.T.setPlaying(false); }; // el cabezal cae en fotogramas exactos
      seek(e); track.setPointerCapture(e.pointerId); track.classList.add('scrubbing'); e.preventDefault();
      const up = () => { track.classList.remove('scrubbing'); track.removeEventListener('pointermove', seek); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
      track.addEventListener('pointermove', seek); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
    });
    // un medio del panel soltado en la línea de tiempo: empieza donde se suelta
    track.addEventListener('dragover', e => { if ([...e.dataTransfer.types].some(t => t === 'text/x-media' || t === 'text/x-trans')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; track.classList.add('dropping'); } });
    track.addEventListener('dragleave', () => track.classList.remove('dropping'));
    track.addEventListener('drop', e => {
      // una transcripción guardada (Fase I.1): sus subtítulos empiezan donde se suelta, sin volver a transcribir
      const tid = e.dataTransfer.getData('text/x-trans'), rec = tid && ed.doc.transcripciones && ed.doc.transcripciones.find(x => x.id === tid);
      if (rec) { e.preventDefault(); track.classList.remove('dropping'); const rr = track.getBoundingClientRect(); ed.placeTranscripcion(rec, { t: Math.min(this.spanSeq, this.seqAt(clamp((e.clientX - rr.left) / rr.width) * sp)) }); return; }
      const id = e.dataTransfer.getData('text/x-media'), m = id && ed.mediaItem(id); track.classList.remove('dropping'); if (!m) return;
      e.preventDefault(); const rr = track.getBoundingClientRect(), row = e.target instanceof Element ? e.target.closest('.tlrow[data-track]') : null;
      ed.placeMedia(m, { t: Math.min(this.spanSeq, this.seqAt(clamp((e.clientX - rr.left) / rr.width) * sp)), track: row ? row.getAttribute('data-track') : null }); // soltado en una fila: va a esa pista y sobrescribe
    });
    const left = this.scroller ? this.scroller.scrollLeft : 0;
    const scroller = this.scroller = el('div', { class: 'tlscroll' + (this.zoom > 1 ? ' zoomed' : '') }, track);
    scroller.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      this.setZoom(this.zoom * Math.exp(-e.deltaY * unit * .0018), e.clientX - scroller.getBoundingClientRect().left);
    }, { passive: false });
    scroller.addEventListener('scroll', () => { this.syncXBar(); this.schedulePaint(); });
    const xbar = this.xbar = el('div', { class: 'tlxbar', hidden: this.zoom <= 1, 'aria-hidden': 'true' }, el('div', { class: 'tlxsp', style: `width:${this.zoom * 100}%` }));
    xbar.addEventListener('scroll', () => { if (Math.abs(scroller.scrollLeft - xbar.scrollLeft) > 1) scroller.scrollLeft = xbar.scrollLeft; });
    if (window.ResizeObserver) new ResizeObserver(() => this.schedulePaint()).observe(scroller);
    this.head = head; this.track = track;
    // la altura de las pistas de audio se cambia con Ctrl + rueda sobre la cabecera de una pista A (como en Resolve): de 42 a 120 px
    const body = el('div', { class: 'tlbody', style: `--ah:${this.audioH()}px` }, hdrsCol, scroller);
    hdrsCol.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey) || !(e.target instanceof Element) || !e.target.closest('.tlhdr.tk-audio')) return;
      e.preventDefault();
      this.setAudioH(this.audioH() * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1) * .0018), body);
    }, { passive: false });
    this.root.replaceChildren(body, xbar);
    this.buildRuler(); scroller.scrollLeft = left; this.syncXBar(); this.root.scrollTop = top; this.syncSticky(); this.paintWaves(); this.syncReveal(); this.initRove();
  }
  /* rombos de las claves de la capa (props = null: todos los instantes con alguna clave, en su fila).
     Arrastrar: mover las claves de ese instante (cae en fotogramas); clic: ir a ese instante; Alt + clic: quitarlas */
  keyMarks(L, props) {
    const ed = this.ed, d = ed.doc, ps = props || KEY_PROPS.map(k => k[0]);
    return keyTimes(L, ps).map(kt => {
      const k = el('span', { class: 'tlkey' + (Math.abs(kt - ed.T.t) < KEY_EPS ? ' here' : ''), role: 'button', tabindex: '0', 'aria-label': `Clave en ${secLabel(kt)}. Intro: ir ahí; Supr: quitarla`, style: `left:${this.px(kt)}%`, title: `Clave en ${String(Math.round(kt * 100) / 100).replace('.', ',')} s. Arrastra para moverla; Alt + clic: quitar` });
      k.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ed.seek(kt); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); ps.forEach(p => removeKey(L, p, kt)); ed._syncedT = NaN; ed.commit(); ed.refresh(true); }
        else if (e.key.startsWith('Arrow')) e.stopPropagation(); // que el editor no mueva la capa
      });
      k.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault(); k.setPointerCapture(e.pointerId); this.busy = true;
        const w = this.track.getBoundingClientRect().width, sp = this.span, x0 = e.clientX, fr = 1 / (d.fps || 30); let cur = kt, moved = false;
        // R.3: la clave se imanta (a unos 8 px, salvo con Mayús) a los bordes de cualquier clip, las marcas, el tramo I/O y el principio y final; si no, a fotogramas exactos
        const tol = 8 / w * sp, puntos = [0, d.dur, ...(d.markers || []).map(m => m.t), ...(ed.T.range ? [ed.T.range.a, ed.T.range.b] : []), ...d.layers.flatMap(o => [o.start, o.end])].filter(Number.isFinite);
        const mv = ev => {
          const crudo = Math.max(0, Math.min(d.dur, kt + (ev.clientX - x0) / w * sp)), pegado = ev.shiftKey ? null : puntos.reduce((b, t) => Math.abs(t - crudo) < tol && (b == null || Math.abs(t - crudo) < Math.abs(b - crudo)) ? t : b, null);
          const nt = pegado ?? Math.round(crudo / fr) * fr;
          this.guide(pegado);
          if (Math.abs(nt - cur) < KEY_EPS) return;
          moveKeys(L, cur, nt, ps); cur = nt; moved = true; k.style.left = `${this.px(nt)}%`; ed.seek(nt); ed._syncedT = NaN;
        };
        const up = ev => {
          k.removeEventListener('pointermove', mv); k.removeEventListener('pointerup', up); this.busy = false; this.guide(null);
          if (moved) { ed.commit(); this.build(); ed.buildProps(); return; }
          if (ev.altKey) { ps.forEach(p => removeKey(L, p, kt)); ed._syncedT = NaN; ed.commit(); ed.refresh(true); return; }
          ed.seek(kt);
        };
        k.addEventListener('pointermove', mv); k.addEventListener('pointerup', up);
      });
      return k;
    });
  }
  /* la capa principal de la selección con claves: una subfila por propiedad animada, con sus rombos */
  subRows(L) {
    if (L.id !== this.ed.sel || !L.keys) return [];
    return KEY_PROPS.filter(([p]) => animated(L, p)).map(([p, label]) => el('div', { class: 'tlrow tlsub', 'data-sub': L.id }, el('span', { class: 'tlsublabel' }, label), ...this.keyMarks(L, [p])));
  }
  /* hay que rehacer la línea de tiempo si cambian las subfilas de claves (otra capa principal) */
  needsRebuild() {
    const L = this.ed.selected(), want = L && L.keys ? L.id : null, have = this.track?.querySelector('.tlsub')?.getAttribute('data-sub') || null;
    return want !== have;
  }
  /* marcas finas en el inicio de cada fase o fila dentro de la barra de una capa inteligente (3.1) */
  barStepMarks(L) {
    if (L.type === 'subtitulos') { // cada frase, como una marca dentro de la barra de la capa
      const len = Math.max(.1, L.end - L.start);
      return (L.cues || []).filter(c => c.desde < len).map(c => el('span', { class: 'tlcue', style: `left:${c.desde / len * 100}%;width:${Math.max(.15, (Math.min(c.hasta, len) - c.desde) / len * 100)}%`, title: `${c.texto} · ${secLabel(L.start + c.desde)}` }));
    }
    const its = L.type === 'fases' ? L.phases : L.type === 'tabla' ? L.rows : null;
    if (!its) return [];
    const len = Math.max(.1, L.end - L.start);
    return its.filter(it => Number.isFinite(it.start) && it.start >= 0 && it.start <= len).map(it =>
      el('span', { class: 'tlstep', style: `left:${it.start / len * 100}%`, title: `${it.name || it.label || ''} · ${secLabel(L.start + it.start)}` })
    );
  }
  /* pide la onda del sonido de un vídeo (una vez por medio); cuando llega redibuja la línea de tiempo */
  askWave(L) {
    const ask = this.waveAsked || (this.waveAsked = new Set());
    if (ask.has(L.src)) return; ask.add(L.src);
    ensureWave(L.src, this.ed.mediaItem?.(L.src)?.file).then(A => { if (A && this.track) this.build(); }).catch(() => {});
  }
  /* forma de onda del trozo de archivo que suena, dentro de la barra de una capa de audio (o de un vídeo con sonido).
     El lienzo se crea vacío: paintWaves lo dibuja a la resolución real de la pantalla cuando ya está colocado */
  barWave(L) {
    if (L.type === 'video' && L.silent) return []; // su sonido (y su onda) están en la capa de audio vinculada
    if (L.type === 'video' && !tieneSonido(L.src)) this.askWave(L); // el sonido del vídeo se decodifica aparte; al llegar, se redibuja
    const A = (L.type === 'audio' || L.type === 'video') && (AUD.get(L.src) || ONDAS.get(L.src)); if (!A) return [];
    const cv = el('canvas', { class: 'tlbarwave' + (L.type === 'video' ? ' vid' : ''), 'aria-hidden': 'true' });
    this.waves.push({ cv, A, L, color: L.type === 'video' ? '#dcecf3' : '#d4f2dd' });
    return [cv];
  }
  /* forma de onda del audio de referencia, en su sitio de la línea de tiempo */
  audioRow() {
    const d = this.ed.doc, a = d.audio, A = a && AUD.get(a.id); if (!A) return [];
    const cv = el('canvas', { class: 'tlwave', 'aria-hidden': 'true' });
    this.waves.push({ cv, A, ref: a, color: '#3D9CC0' });
    return [el('div', { class: 'tlrow tlaudio', title: a.name }, el('span', { class: 'tlsublabel' }, 'Audio'), cv)];
  }
  schedulePaint() { if (!this._wp) this._wp = requestAnimationFrame(() => { this._wp = 0; this.paintWaves(); }); }
  /* Dibuja las ondas a la resolución real de la pantalla (devicePixelRatio): cada columna de píxeles FÍSICOS es el mínimo y el máximo de
     las muestras que le tocan (no se estira ninguna imagen). Cada lienzo cubre solo lo que se ve de su barra (con un margen), así que a
     cualquier zoom tiene un tamaño razonable; se rehace al hacer zoom, desplazarse, recortar o cambiar el tamaño de la ventana. */
  paintWaves() {
    const sc = this.scroller, tr = this.track; if (!sc || !tr || !this.waves.length) return;
    const d = this.ed.doc, dpr = window.devicePixelRatio || 1, trR = tr.getBoundingClientRect(), scR = sc.getBoundingClientRect();
    const v0 = scR.left - trR.left - 40, v1 = scR.right - trR.left + 40; // lo visible (y un margen) en píxeles de la pista
    const geo = this.waves.map(w => { const host = w.cv.parentElement; if (!host) return null; const r = host.getBoundingClientRect(); return { r, h: host.clientHeight }; });
    this.waves.forEach((w, i) => {
      const g = geo[i], cv = w.cv; if (!g) return;
      const top = w.L && w.L.type === 'audio' ? AUDIO_STRIP : 0; g.h = Math.max(0, g.h - top); // en un clip de audio, el nombre va en una franja arriba y la onda debajo (L.5)
      const width = g.r.width, left = g.r.left - trR.left;
      const from = w.ghost ? w.ghost.s0 : w.L ? w.L.from || 0 : -(w.ref.offset || 0), len = w.ghost ? w.ghost.s1 - w.ghost.s0 : w.L ? w.L.end - w.L.start : this.span;
      let x0 = Math.max(0, v0 - left), x1 = Math.min(width, v1 - left);
      if (!(x1 - x0 >= 1) || !(len > 0) || !(g.h > 0)) { cv.style.display = 'none'; return; }
      // el lienzo cae justo en píxeles físicos: así cada columna dibujada es un píxel de la pantalla, sin remuestrear
      x0 = Math.round((g.r.left + x0) * dpr) / dpr - g.r.left;
      const cols = Math.max(1, Math.round((x1 - x0) * dpr)), rows = Math.max(1, Math.round(g.h * dpr));
      cv.style.cssText = `display:block;position:absolute;top:${top}px;bottom:auto;right:auto;left:${x0}px;width:${cols / dpr}px;height:${rows / dpr}px`;
      if (cv.width !== cols) cv.width = cols; if (cv.height !== rows) cv.height = rows;
      const c = cv.getContext('2d'); c.clearRect(0, 0, cols, rows);
      const mm = waveColumns(w.A, from + x0 / width * len, from + (x0 + cols / dpr) / width * len, cols), mid = rows / 2, amp = (rows - 2) / 2;
      c.fillStyle = w.color;
      for (let j = 0; j < cols; j++) {
        const lo = mm[j * 2], hi = mm[j * 2 + 1]; if (lo === 0 && hi === 0) continue;
        const y0 = Math.round(mid - hi * amp), y1 = Math.round(mid - lo * amp);
        c.fillRect(j, y0, 1, Math.max(1, y1 - y0));
      }
    });
  }
  /* marcas (tecla M) sobre la regla: clic = ir; doble clic = cambiar el nombre; Alt + clic = quitar */
  buildMarkers() {
    const ed = this.ed, d = ed.doc;
    return el('div', { class: 'tlmarks' }, ...(d.markers || []).map(m => {
      const b = el('button', { type: 'button', class: 'tlmark', style: `left:${this.px(m.t)}%`, title: `${m.name} (${secLabel(m.t)}). Doble clic: nombre; Alt + clic: quitar`, 'aria-label': m.name });
      b.addEventListener('pointerdown', e => e.stopPropagation()); // que no mueva el cabezal por debajo
      b.addEventListener('click', e => { if (e.altKey) { ed.removeMarker(m); return; } ed.T.setPlaying(false); ed.T.t = m.t; ed.dirty = true; });
      b.addEventListener('dblclick', () => ed.renameMarker(m));
      return b;
    }));
  }
  /* al elegir un clip desde fuera de la línea de tiempo (lienzo, lista), se desplaza hasta verlo, en horizontal y en vertical */
  revealSel() {
    const id = this.ed.sel, bar = id && this.root.querySelector(`.tlbar[data-id="${id}"]`); if (!bar) return;
    const br = bar.getBoundingClientRect(); if (!br.width && !br.height) return;
    const sc = this.scroller;
    if (sc && this.zoom > 1) { const s = sc.getBoundingClientRect(); if (br.right < s.left || br.left > s.right) sc.scrollLeft += br.left - s.left - 24; }
    const rr = this.root.getBoundingClientRect();
    if (br.top < rr.top + 24) this.root.scrollTop -= rr.top + 24 - br.top; else if (br.bottom > rr.bottom - 14) this.root.scrollTop += br.bottom - rr.bottom + 14;
  }
  syncReveal() {
    if (this._revSel !== this.ed.sel) { this._revSel = this.ed.sel; if (!this._noReveal) this.revealSel(); }
    this._noReveal = false;
  }
  markSel() {
    if (!this.root) return;
    this.syncReveal();
    this.root.querySelectorAll('.tlbar[data-id]').forEach(b => { const s = this.ed.isSel(b.getAttribute('data-id')); b.classList.toggle('sel', s); b.setAttribute('aria-pressed', s ? 'true' : 'false'); });
    if (!document.activeElement || !document.activeElement.classList.contains('tlbar')) this.initRove();
    const tr = new Set(this.ed.selLayers().map(L => L.track));
    this.root.querySelectorAll('.tlhdr[data-track]').forEach(h => {
      const sel = tr.has(h.getAttribute('data-track'));
      h.classList.toggle('sel', sel);
      const btn = h.querySelector('.tlhmain'); if (btn) btn.setAttribute('aria-pressed', sel ? 'true' : 'false');
    });
  }
  updatePlayhead() {
    const T = this.ed.T, dur = this.span;
    if (this.head) { this.head.style.left = (clamp(this.disp(T.t) / dur) * 100) + '%'; this.head.setAttribute('aria-valuenow', String(Math.round(T.t * 100) / 100)); this.head.setAttribute('aria-valuetext', secLabel(T.t)); }
    if (T.t !== this._rt) { this._rt = T.t; if (!this.track?.classList.contains('scrubbing')) this.reveal(T.t); } // el cabezal se sigue al reproducir y al saltar
    if (this.rangeEl) {
      const r = T.range; this.rangeEl.hidden = !r;
      if (r) { this.rangeEl.style.left = clamp(this.disp(r.a) / dur) * 100 + '%'; this.rangeEl.style.width = (clamp(this.disp(r.b, 'e') / dur) - clamp(this.disp(r.a) / dur)) * 100 + '%'; }
    }
  }
}

export { Timeline };

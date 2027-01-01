import { DEG, TAU, W, clamp, darken, eIB, eIC, eIO, eOB, eOC, fmtNum, lerp, lighten, mix, prog, rgba } from '../core/base.js';
import { glow } from './backgrounds.js';
import { fitFont, setFont, spacing } from './fonts.js';
import { ICONS, fillW } from './icons.js';

/* ============================================================
   MOTION · PLANTILLAS (fases de la recuperación y tabla)
   ============================================================ */
const finiteStarts = arr => arr.map(x => x.start).filter(Number.isFinite);
function phaseTiming(cfg) {
  const entry = .55 / cfg.speed, st = finiteStarts(cfg.phases), maxS = st.length ? Math.max(...st) : 1;
  const outT = cfg.outro ? maxS + entry + cfg.hold : Infinity;
  return { entry, outT, dur: cfg.outro ? maxS + entry + cfg.hold + 1.4 : maxS + entry + cfg.hold };
}
function rise(c, t, t0, d, outT, rect, amt, fn) {
  const a = eOC(prog(t, t0, d)), o = 1 - eIC(prog(t, outT, .4));
  if (a <= 0 || o <= 0) return;
  c.save(); c.beginPath(); c.rect(rect[0], rect[1], rect[2], rect[3]); c.clip();
  c.translate(0, (1 - a) * amt + (1 - o) * amt); c.globalAlpha *= Math.min(a, o); fn(); c.restore();
}
function nodeShapePath(c, shape, R) {
  c.beginPath();
  if (shape === 'hexagono') { for (let k = 0; k < 6; k++) { const an = -Math.PI / 2 + k * Math.PI / 3; const x = Math.cos(an) * R * 1.1, y = Math.sin(an) * R * 1.1; k ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); }
  else if (shape === 'rombo') { const r = R * 1.18; c.moveTo(0, -r); c.lineTo(r, 0); c.lineTo(0, r); c.lineTo(-r, 0); c.closePath(); }
  else if (shape === 'cuadrado') c.roundRect(-R * .9, -R * .9, R * 1.8, R * 1.8, R * .3);
  else c.arc(0, 0, R, 0, TAU);
}
const NODE_SHAPES = [['esfera', 'Esfera 3D'], ['moneda', 'Moneda 3D'], ['hexagono', 'Hexágono 3D'], ['rombo', 'Rombo 3D'], ['cuadrado', 'Cuadrado 3D']];
const ORX = 1.5, ORY = .37, OTILT = -18 * DEG;
function orbitPt(th, R) { const x = R * ORX * Math.cos(th), y = R * ORY * Math.sin(th); const ct = Math.cos(OTILT), st = Math.sin(OTILT); return [x * ct - y * st, x * st + y * ct]; }
function drawOrbit(c, col, a, front, theta, R) {
  c.strokeStyle = rgba(col, a * (front ? .85 : .3)); c.lineWidth = 3; c.beginPath();
  const [s, e] = front ? [0, Math.PI] : [Math.PI, TAU];
  for (let i = 0; i <= 60; i++) { const [x, y] = orbitPt(s + (e - s) * i / 60, R); i ? c.lineTo(x, y) : c.moveTo(x, y); }
  c.stroke();
  const th = ((theta % TAU) + TAU) % TAU;
  if ((th < Math.PI) === front) { const [x, y] = orbitPt(th, R), d = .75 + .25 * Math.sin(th); glow(c, x, y, 18 * d, col, a * .9); fillW(c, a); c.beginPath(); c.arc(x, y, 7 * d, 0, TAU); c.fill(); }
}
function drawNode(c, t, i, cfg, layout, tm) {
  const ph = cfg.phases[i], t0 = ph.start, x = prog(t, t0, tm.entry);
  if (x <= 0) return;
  const R = layout.R, col = ph.color, dk = darken(col, .5), hi = lighten(col, .62);
  let sc = eOB(x, 2.2);
  const out = prog(t, tm.outT + .08 * (cfg.phases.length - 1 - i), .45);
  if (out > 0) sc *= 1 - eIB(out, 2);
  const a = clamp(x * 3) * (1 - out), lt = t - t0;
  const cx = layout.xs[i], fl = 6 * Math.sin(lt * 1.6 + i * 1.3), cy = layout.LY + fl, sphere = ph.shape === 'esfera';
  if (sc > .01) { c.save(); c.translate(cx, layout.LY + R + 34); c.scale(sc * (1 - fl / 120), sc * .22); const sg = c.createRadialGradient(0, 0, 0, 0, 0, R * .9); sg.addColorStop(0, `rgba(0,0,0,${.45 * a})`); sg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = sg; c.beginPath(); c.arc(0, 0, R * .9, 0, TAU); c.fill(); c.restore(); }
  if (sc <= .001) return;
  c.save(); const baseA = c.globalAlpha; c.translate(cx, cy); c.scale(sc, sc);
  if (!sphere) c.rotate((1 - eOC(x)) * -.9 + (out > 0 ? eIC(out) * .6 : 0));
  const theta = lt * 2.1 + i * 2 - .6, oa = a * clamp((lt - .25) / .5);
  if (cfg.orbit) drawOrbit(c, col, oa, false, theta, R);
  glow(c, 0, 0, R * 1.75, col, .5 * a);
  if (ph.icon === 'rayo' && lt > .4) for (let k = 0; k < 2; k++) { const rr = (lt * .9 + k * .5) % 1; c.strokeStyle = rgba(col, a * (1 - rr) * .8); c.lineWidth = 4 * (1 - rr) + 1; c.beginPath(); c.arc(0, 0, R + 6 + rr * 90, 0, TAU); c.stroke(); }
  c.globalAlpha = baseA * a;
  if (sphere) {
    const g = c.createRadialGradient(-R * .38, -R * .42, 0, -R * .38, -R * .42, R * 1.55); g.addColorStop(0, hi); g.addColorStop(.42, col); g.addColorStop(1, dk); c.fillStyle = g; c.beginPath(); c.arc(0, 0, R, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 3; c.beginPath(); c.arc(0, 0, R - 1.5, 0, TAU); c.stroke();
    const sp = c.createRadialGradient(-R * .33, -R * .48, 0, -R * .33, -R * .48, R * .46); sp.addColorStop(0, 'rgba(255,255,255,.6)'); sp.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = sp; c.beginPath(); c.arc(-R * .33, -R * .48, R * .46, 0, TAU); c.fill();
  } else {
    const depth = Math.round(R * .17); c.fillStyle = darken(col, .62);
    for (let k = depth; k >= 1; k -= 2) { c.save(); c.translate(0, k); nodeShapePath(c, ph.shape, R); c.fill(); c.restore(); }
    const g = c.createLinearGradient(-R, -R, R, R); g.addColorStop(0, hi); g.addColorStop(.45, col); g.addColorStop(1, mix(col, dk, .55)); c.fillStyle = g; nodeShapePath(c, ph.shape, R); c.fill();
    c.save(); nodeShapePath(c, ph.shape, R); c.clip(); const sh = c.createLinearGradient(0, -R * 1.2, 0, R * .2); sh.addColorStop(0, 'rgba(255,255,255,.35)'); sh.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = sh; c.beginPath(); c.ellipse(-R * .2, -R * .75, R * 1.1, R * .7, -.3, 0, TAU); c.fill(); c.restore();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 3; nodeShapePath(c, ph.shape, R - 1.5); c.stroke();
  }
  c.globalAlpha = baseA;
  const ia = eOB(prog(t, t0 + .2 / cfg.speed, .45 / cfg.speed), 2.5);
  if (ia > 0) { c.save(); c.scale(ia * R / 92, ia * R / 92); (ICONS[ph.icon] || ICONS.ninguno)(c, lt, a, col, i, cfg.font); c.restore(); }
  if (cfg.orbit) drawOrbit(c, col, oa, true, theta, R);
  c.restore();
  const s = layout.ts, LY = layout.LY, maxW = layout.gap - 30, labY = LY + R + 92, nameY = labY + 66 * s, detY = nameY + 52 * s, od = .05 * i;
  rise(c, t, t0 + .3 / cfg.speed, .5, tm.outT + od, [cx - maxW / 2, labY - 34, maxW, 44], 45, () => { setFont(c, 26 * s, 'label'); spacing(c, 6); c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(ph.label, cx, labY); spacing(c, 0); });
  rise(c, t, t0 + .38 / cfg.speed, .55, tm.outT + od, [cx - maxW / 2 - 20, labY + 12, maxW + 40, nameY - labY + 14], 75, () => { spacing(c, 2); fitFont(c, ph.name, 54 * s, maxW, z => setFont(c, z, 'display', cfg.font)); fillW(c, 1); c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(ph.name, cx, nameY); spacing(c, 0); });
  if (ph.detail) rise(c, t, t0 + .5 / cfg.speed, .55, tm.outT + od, [cx - maxW / 2, nameY + 12, maxW, detY - nameY + 10], 40, () => { fitFont(c, ph.detail, 27 * s, maxW, z => setFont(c, z, 'body')); c.fillStyle = 'rgba(214,224,240,.8)'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(ph.detail, cx, detY); });
  const u = eOC(prog(t, t0 + .55 / cfg.speed, .5)) * (1 - eIC(prog(t, tm.outT + od, .35)));
  if (u > 0) { c.strokeStyle = col; c.lineWidth = 5; c.lineCap = 'round'; const y = (ph.detail ? detY : nameY) + 26; c.beginPath(); c.moveTo(cx - 34 * u, y); c.lineTo(cx + 34 * u, y); c.stroke(); }
}
function renderFases(c, t, cfg) {
  const tm = phaseTiming(cfg), n = cfg.phases.length;
  const gap = Math.min(480, 1560 / n), R = n <= 3 ? 92 : n === 4 ? 80 : 68;
  const xs = cfg.phases.map((_, i) => W / 2 + (i - (n - 1) / 2) * gap), LY = cfg.showTitle ? 520 : 450;
  const layout = { xs, gap, R, LY, ts: n <= 3 ? 1 : n === 4 ? .88 : .78 };
  const cols = cfg.phases.map(p => p.color);
  if (cfg.showTitle) {
    const y = 240, words = (cfg.title || '').trim().split(/\s+/).filter(Boolean);
    let fs = 92; setFont(c, fs, 'display', cfg.font); const gapW = 30;
    let widths = words.map(w => c.measureText(w).width), total = widths.reduce((s, v) => s + v, 0) + gapW * (words.length - 1);
    if (total > 1700) { fs *= 1700 / total; setFont(c, fs, 'display', cfg.font); widths = words.map(w => c.measureText(w).width); total = widths.reduce((s, v) => s + v, 0) + gapW * (words.length - 1); }
    let x = W / 2 - total / 2;
    words.forEach((w, i) => {
      const ww = widths[i], x0 = x;
      rise(c, t, .15 + i * .12, .6, tm.outT + .25 + i * .05, [0, y - fs * 1.2, W, fs * 1.5], 120, () => {
        setFont(c, fs, 'display', cfg.font); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
        if (cfg.highlightLast && i === words.length - 1 && words.length > 1) { const g = c.createLinearGradient(x0, 0, x0 + ww, 0); cols.forEach((cc, k) => g.addColorStop(cols.length === 1 ? 0 : k / (cols.length - 1), cc)); c.fillStyle = g; } else fillW(c, 1);
        c.fillText(w, x0, y);
      });
      x += ww + gapW;
    });
    if (cfg.subtitle) rise(c, t, .6, .6, tm.outT + .2, [0, y + 20, W, 70], 60, () => { setFont(c, 34, 'body'); spacing(c, 1.5); c.fillStyle = 'rgba(190,200,225,.9)'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(cfg.subtitle, W / 2, y + 70); spacing(c, 0); });
  }
  const fin = finiteStarts(cfg.phases), first = fin.length ? Math.min(...fin) : Infinity;
  const L0 = Math.max(120, xs[0] - 180), L1 = Math.min(W - 120, xs[n - 1] + 180);
  const grow = eIO(prog(t, first - .5, .9)), shrink = eIO(prog(t, tm.outT + .35, .6));
  if (grow > 0 && shrink < 1) {
    let x0 = lerp(W / 2, L0, grow), x1 = lerp(W / 2, L1, grow); x0 = lerp(x0, W / 2, shrink); x1 = lerp(x1, W / 2, shrink);
    c.lineCap = 'round'; c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 6; c.beginPath(); c.moveTo(x0, LY); c.lineTo(x1, LY); c.stroke();
    const keys = [[first - .35, L0]]; cfg.phases.forEach((p, i) => { if (Number.isFinite(p.start)) keys.push([p.start, xs[i]]); });
    if (fin.length === n) keys.push([Math.max(...fin) + .5, L1]);
    keys.sort((a, b) => a[0] - b[0]);
    let fx = L0; for (let k = 0; k < keys.length - 1; k++) { const [ta, xa] = keys[k], [tb, xb] = keys[k + 1]; if (t >= ta) fx = lerp(xa, xb, eIO(prog(t, ta, Math.max(.05, tb - ta)))); }
    fx = Math.min(fx, x1);
    if (t >= keys[0][0] && fx > x0) {
      const g = c.createLinearGradient(xs[0], 0, xs[n - 1] + 1, 0); cols.forEach((cc, i) => g.addColorStop(n === 1 ? 0 : i / (n - 1), cc));
      // halo con trazos anchos y transparentes en lugar de filter: blur (mucho más barato en cada fotograma)
      c.save(); const baseA = c.globalAlpha; c.strokeStyle = g; for (const [lw, a] of [[36, .08], [26, .13], [17, .2]]) { c.globalAlpha = baseA * a; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, LY); c.lineTo(fx, LY); c.stroke(); } c.restore();
      c.strokeStyle = g; c.lineWidth = 6; c.beginPath(); c.moveTo(x0, LY); c.lineTo(fx, LY); c.stroke();
      if (fx < x1 - 2 && shrink === 0) { glow(c, fx, LY, 18, '#ffffff', .9); fillW(c, 1); c.beginPath(); c.arc(fx, LY, 5, 0, TAU); c.fill(); }
    }
  }
  for (let i = 0; i < n; i++) drawNode(c, t, i, cfg, layout, tm);
}
function tableTiming(cfg) {
  const st = finiteStarts(cfg.rows), last = st.length ? Math.max(...st) : 1, sumAt = last + 2.6;
  const end = (cfg.summary ? sumAt + 1 : last + 1.6) + cfg.hold;
  return { last, sumAt, outT: cfg.outro ? end : Infinity, dur: cfg.outro ? end + .9 : end };
}
const pctOf = r => Number.isFinite(r.pct) ? r.pct : (r.a > 0 ? Math.round(r.b / r.a * 100) : 0);
function drawCheck(c, ok, x, y, s, col) { c.strokeStyle = col; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); if (ok) { c.moveTo(x - s * .5, y); c.lineTo(x - s * .12, y + s * .38); c.lineTo(x + s * .55, y - s * .4); } else { c.moveTo(x - s * .4, y - s * .4); c.lineTo(x + s * .4, y + s * .4); c.moveTo(x + s * .4, y - s * .4); c.lineTo(x - s * .4, y + s * .4); } c.stroke(); }
function renderTabla(c, t, cfg) {
  const tm = tableTiming(cfg), rows = cfg.rows, n = rows.length, outA = 1 - eIC(prog(t, tm.outT, .7));
  if (outA <= 0) return;
  c.save(); c.globalAlpha *= outA;
  const X0 = 120, X1 = W - 120;
  rise(c, t, .1, .6, Infinity, [0, 60, W, 140], 110, () => { setFont(c, 84, 'display', cfg.font); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; spacing(c, 1); fillW(c, 1); c.fillText(cfg.title, X0, 160); spacing(c, 0); });
  rise(c, t, .35, .6, Infinity, [0, 172, W, 50], 50, () => { setFont(c, 30, 'body'); c.fillStyle = 'rgba(200,212,225,.85)'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillText(cfg.subtitle, X0, 210); });
  const lg = eOC(prog(t, .5, .6));
  if (lg > 0) {
    c.save(); c.globalAlpha *= lg; c.translate((1 - lg) * 40, 0); setFont(c, 24, 'label'); c.textAlign = 'right'; c.textBaseline = 'middle';
    let x = X1; for (const [txt, col] of [[cfg.colB, cfg.colorB], [cfg.colA, cfg.colorA]]) { fillW(c, .9); c.fillText(txt, x, 130); const w = c.measureText(txt).width; c.fillStyle = col; c.beginPath(); c.roundRect(x - w - 44, 121, 30, 18, 5); c.fill(); x -= w + 80; }
    setFont(c, 22, 'body'); c.fillStyle = 'rgba(200,212,225,.75)'; c.textAlign = 'right'; c.fillText(`Objetivo: operada ≥ ${cfg.threshold}% de la sana`, X1, 190); c.restore();
  }
  const top = 290, rowH = Math.min(118, (960 - top) / Math.max(1, n)), nameX = X0 + 36, barX = 700, barMax = 680, pctCX = X1 - 150;
  const hdr = eOC(prog(t, .7, .5));
  if (hdr > 0) { c.save(); c.globalAlpha *= hdr * .7; setFont(c, 19, 'semi'); spacing(c, 3); c.fillStyle = '#C8D3E0'; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillText('EJERCICIO', nameX, top - 18); c.fillText(`FUERZA (${cfg.unit})`.toUpperCase(), barX, top - 18); c.textAlign = 'center'; c.fillText('OPERADA / SANA', pctCX, top - 18); spacing(c, 0); c.restore(); }
  const maxV = Math.max(1, ...rows.map(r => Math.max(r.a || 0, r.b || 0))) * 1.05;
  let current = -1; rows.forEach((r, i) => { if (Number.isFinite(r.start) && t >= r.start) current = i; });
  const focusEnd = cfg.summary ? tm.sumAt : tm.last + 1.6, focusOn = cfg.focus && t < focusEnd;
  rows.forEach((r, i) => {
    if (!(t >= r.start)) return;
    const lt = t - r.start, inA = eOC(prog(lt, 0, .45)), y = top + i * rowH, mid = y + rowH / 2 - 6;
    let rowA = inA;
    if (focusOn && i !== current) rowA *= .42; else if (!focusOn && cfg.focus) rowA *= lerp(.42, 1, eOC(prog(t, focusEnd, .5)));
    c.save(); c.globalAlpha *= rowA; c.translate((1 - inA) * -60, 0);
    const isCur = focusOn && i === current;
    c.fillStyle = isCur ? 'rgba(255,255,255,.085)' : 'rgba(255,255,255,.04)'; c.beginPath(); c.roundRect(X0, y + 4, X1 - X0, rowH - 14, 18); c.fill();
    if (isCur) { c.strokeStyle = rgba(cfg.colorB, .55); c.lineWidth = 2; c.stroke(); }
    fitFont(c, r.name, Math.min(36, rowH * .32), barX - nameX - 40, z => setFont(c, z, 'semi'));
    fillW(c, 1); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(r.name, nameX, mid);
    const bh = Math.max(10, Math.min(16, rowH * .14)), gapB = bh * 1.15;
    [[r.a, cfg.colorA, .15, mid - gapB / 2 - bh], [r.b, cfg.colorB, .45, mid + gapB / 2]].forEach(([v, col, d, by]) => {
      const p = eOC(prog(lt, d, .7)), w = barMax * (v || 0) / maxV * p;
      c.fillStyle = 'rgba(255,255,255,.06)'; c.beginPath(); c.roundRect(barX, by, barMax, bh, bh / 2); c.fill();
      if (w > 1) { c.fillStyle = col; c.beginPath(); c.roundRect(barX, by, Math.max(bh, w), bh, bh / 2); c.fill(); }
      if (p > 0) { setFont(c, bh * 1.3, 'semi'); c.fillStyle = rgba(col, Math.min(1, p * 2)); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(fmtNum((v || 0) * p), barX + Math.max(bh, w) + 14, by + bh / 2 + 1); }
    });
    const pc = pctOf(r), ok = pc >= cfg.threshold, col = ok ? cfg.colorOk : cfg.colorBad, bp = prog(lt, .95, .55);
    if (bp > 0) {
      const sc = eOB(bp, 2.4), ph = Math.min(64, rowH * .62), pw = 230;
      c.save(); c.translate(pctCX, mid); c.scale(sc, sc);
      c.fillStyle = rgba(col, .16); c.strokeStyle = rgba(col, .9); c.lineWidth = 2.5; c.beginPath(); c.roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2); c.fill(); c.stroke();
      setFont(c, ph * .56, 'display', 'Poppins'); fillW(c, 1); c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(Math.round(pc * eOC(prog(lt, .95, .8))) + '%', pw / 2 - 26, 2);
      const ck = prog(lt, 1.5, .3); if (ck > 0) { c.globalAlpha *= ck; drawCheck(c, ok, -pw / 2 + 40, 0, ph * .34, col); }
      c.restore();
    }
    c.restore();
  });
  if (cfg.summary) {
    const okN = rows.filter(r => pctOf(r) >= cfg.threshold).length;
    rise(c, t, tm.sumAt, .6, Infinity, [0, 968, W, 90], 70, () => {
      setFont(c, 40, 'display', cfg.font); c.textBaseline = 'alphabetic';
      const a1 = `${okN} de ${n}`, a2 = ` ejercicios llegan al ${cfg.threshold}%`; const w1 = c.measureText(a1).width; setFont(c, 34, 'body'); const w2 = c.measureText(a2).width; const x = W / 2 - (w1 + w2) / 2;
      setFont(c, 40, 'display', cfg.font); c.fillStyle = okN === n ? cfg.colorOk : cfg.colorB; c.textAlign = 'left'; c.fillText(a1, x, 1030);
      setFont(c, 34, 'body'); fillW(c, .92); c.fillText(a2, x + w1, 1030);
    });
  }
  c.restore();
}

export { finiteStarts, phaseTiming, rise, nodeShapePath, NODE_SHAPES, ORX, ORY, OTILT, orbitPt, drawOrbit, drawNode, renderFases, tableTiming, pctOf, drawCheck, renderTabla };

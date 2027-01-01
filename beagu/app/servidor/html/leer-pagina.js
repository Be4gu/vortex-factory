/* Lector de la página (se carga después del reloj): deja el escenario del HTML a 0,0 con su tamaño de lienzo, y en cada instante devuelve,
   solo con lo que ha cambiado, el estado de cada elemento: caja SIN transformaciones (la del maquetado), su matriz de transformación y su origen,
   opacidad, fondo, borde, esquinas, sombras, líneas de texto (con su línea base y su ancho medido con el mismo canvas que el motor) e icono SVG. */
(() => {
  const ASPECTOS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
  const r3 = v => Math.round(v * 1000) / 1000;
  const ids = new WeakMap(), nodos = new Map(), ultimo = new Map(); let nid = 0, presentes = new Set(), raiz = null, W = 1920, H = 1080;
  const SALTAR = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'HEAD', 'TEMPLATE', 'NOSCRIPT', 'BR', 'WBR']);
  const cv = document.createElement('canvas').getContext('2d');

  /* ---------- preparar el escenario ---------- */
  window.__detectar = (cfg = {}) => {
    const rel = (w, h) => { const q = w / h; return Object.entries(ASPECTOS).find(([, [a, b]]) => Math.abs(q - a / b) < .02 * (a / b)); };
    let el = null, asp = cfg.lienzo || null;
    if (cfg.raiz) el = document.querySelector(cfg.raiz);
    else {
      let mejor = 0;
      for (const e of document.body.querySelectorAll('*')) {
        if (SALTAR.has(e.tagName) || e.closest('svg') && e.tagName.toLowerCase() !== 'svg') continue;
        const r = e.getBoundingClientRect(); if (r.width < 300 || r.height < 300) continue;
        const a = rel(r.width, r.height); if (!a || (asp && a[0] !== asp)) continue;
        if (r.width * r.height > mejor) { mejor = r.width * r.height; el = e; asp = a[0]; }
      }
    }
    if (el && !asp) { const r = el.getBoundingClientRect(); const a = rel(r.width, r.height); asp = a ? a[0] : '16:9'; }
    return { hay: !!el, aspecto: asp || '16:9', selector: el ? window.__selector(el) : null };
  };
  window.__preparar = (cfg = {}) => {
    const asp = cfg.lienzo && ASPECTOS[cfg.lienzo] ? cfg.lienzo : '16:9';
    [W, H] = ASPECTOS[asp];
    raiz = cfg.raiz ? document.querySelector(cfg.raiz) : null;
    if (!raiz) {
      let mejor = 0;
      for (const e of document.body.querySelectorAll('*')) {
        if (SALTAR.has(e.tagName) || e.closest('svg') && e.tagName.toLowerCase() !== 'svg') continue;
        const r = e.getBoundingClientRect(); if (r.width < 300 || r.height < 300) continue;
        const q = r.width / r.height; if (Math.abs(q - W / H) > .02 * (W / H)) continue;
        if (r.width * r.height > mejor) { mejor = r.width * r.height; raiz = e; }
      }
    }
    if (!raiz) raiz = document.body;
    const fondo = cfg.fondo || '#00b140';
    raiz.setAttribute('data-beagu-raiz', '');
    let css = `html,body{background:${fondo}!important;margin:0!important;padding:0!important;overflow:hidden!important}\n`;
    if (raiz !== document.body) {
      css += `[data-beagu-raiz]{position:fixed!important;left:0!important;top:0!important;width:${W}px!important;height:${H}px!important;max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;border:0!important;border-radius:0!important;aspect-ratio:auto!important;margin:0!important;padding:0!important;background:${fondo}!important;box-shadow:none!important;transform:none!important;inset:auto!important;left:0!important;top:0!important}\n`;
      for (let p = raiz.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        p.setAttribute('data-beagu-pad', '');
        if (p !== document.body) for (const s of p.parentElement.children) if (s !== p && !SALTAR.has(s.tagName)) s.setAttribute('data-beagu-oculto', '');
      }
      for (const s of document.body.children) if (!s.contains(raiz) && !SALTAR.has(s.tagName)) s.setAttribute('data-beagu-oculto', '');
      css += '[data-beagu-pad]{display:block!important;padding:0!important;margin:0!important;max-width:none!important;border:0!important;transform:none!important;filter:none!important}\n[data-beagu-oculto]{display:none!important}\n';
    } else css += `body{width:${W}px!important;height:${H}px!important}\n`;
    for (const s of cfg.ocultar || []) css += `${s}{display:none!important}\n`;
    const st = document.createElement('style'); st.id = '__beagu'; st.textContent = css; document.head.appendChild(st);
    document.body.offsetWidth;
    return { ancho: W, alto: H, raiz: window.__selector(raiz) };
  };

  /* ---------- lectura ---------- */
  const NEUTRO = document.createElement('style'); NEUTRO.textContent = '*,*::before,*::after{transform:none!important;translate:none!important;rotate:none!important;scale:none!important}';
  const rgba = s => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [p[0] || 0, p[1] || 0, p[2] || 0, p[3] === undefined || Number.isNaN(p[3]) ? 1 : p[3]]; };
  const px = (v, ref = 0) => { v = String(v || '').trim(); if (!v || v === 'none' || v === 'auto' || v === 'normal') return 0; if (v.endsWith('%')) return parseFloat(v) / 100 * ref; return parseFloat(v) || 0; };
  const sombras = txt => {
    if (!txt || txt === 'none') return [];
    const out = []; let nivel = 0, cur = '';
    for (const ch of txt + ',') { if (ch === '(') nivel++; if (ch === ')') nivel--; if (ch === ',' && !nivel) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    return out.filter(Boolean).map(s => {
      const c = /rgba?\([^)]*\)/.exec(s), rest = s.replace(c ? c[0] : '', ''), n = (rest.match(/-?[\d.]+(?:e-?\d+)?px/g) || []).map(parseFloat);
      return { c: rgba(c && c[0]), x: n[0] || 0, y: n[1] || 0, b: n[2] || 0, s: n[3] || 0, i: /inset/.test(s) };
    });
  };
  const TIPOS_AVISO = [['filter', 'filter', 'none'], ['mixBlendMode', 'mix-blend-mode', 'normal'], ['clipPath', 'clip-path', 'none'], ['maskImage', 'mask', 'none'], ['backdropFilter', 'backdrop-filter', 'none'], ['textShadow', 'text-shadow', 'none'], ['webkitTextStrokeWidth', '-webkit-text-stroke', '0px'], ['perspective', 'perspective', 'none'], ['writingMode', 'writing-mode', 'horizontal-tb']];
  const fuente = cs => {
    const fam = (cs.fontFamily || '').split(',')[0].trim().replace(/^["']|["']$/g, '');
    return { fam, size: parseFloat(cs.fontSize), w: +cs.fontWeight || 400, sp: cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing) || 0, up: cs.textTransform === 'uppercase', it: cs.fontStyle === 'italic', c: rgba(cs.color) };
  };
  const cssFuente = f => `${f.it ? 'italic ' : ''}${f.w} ${f.size}px "${f.fam}", Poppins, "Segoe UI", sans-serif`;
  /* distancia de la línea base al borde de arriba del texto, medida en un bloque de prueba con la misma tipografía (para textos dentro de flex o grid, donde una sonda no sirve) */
  const ASC = new Map();
  const ascenso = el => {
    const cs = getComputedStyle(el), k = [cs.fontFamily, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.fontVariationSettings, cs.fontOpticalSizing].join('|');
    if (ASC.has(k)) return ASC.get(k);
    const d = document.createElement('div'); d.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;display:block;font-family:' + cs.fontFamily + ';font-size:' + cs.fontSize + ';font-weight:' + cs.fontWeight + ';font-style:' + cs.fontStyle + ';font-variation-settings:' + cs.fontVariationSettings + ';font-optical-sizing:' + cs.fontOpticalSizing;
    const t = document.createTextNode('Hxg'); d.appendChild(t); const pr = document.createElement('i'); pr.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'; d.appendChild(pr); document.body.appendChild(d);
    const r = document.createRange(); r.selectNodeContents(t); const v = pr.getBoundingClientRect().bottom - r.getClientRects()[0].top; d.remove(); ASC.set(k, v); return v;
  };
  /* líneas de texto de un elemento (cajas en el maquetado sin transformar) */
  const lineas = (el, f, inv) => {
    const pt = (x, y) => { const q = new DOMPoint(x, y).matrixTransform(inv); return [q.x, q.y]; };
    const out = [];
    cv.font = cssFuente(f); cv.letterSpacing = f.sp + 'px'; cv.textBaseline = 'middle';
    const mH = cv.measureText('H'), asc = Math.round(mH.fontBoundingBoxAscent), mb = -mH.alphabeticBaseline;
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const txt = n.textContent; let cur = null; const ls = [];
      // la línea base se mide con una sonda en línea (como el navegador la pone de verdad)
      const rg = document.createRange(); rg.selectNodeContents(n); const rects = [...rg.getClientRects()];
      const probe = document.createElement('i'); probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      n.parentNode.insertBefore(probe, n.nextSibling); const pr0 = probe.getBoundingClientRect(), pb = pt(pr0.left, pr0.bottom)[1]; probe.remove();
      const dsp = getComputedStyle(n.parentNode).display, enFlex = /flex|grid/.test(dsp), ult = rects[rects.length - 1];
      const off = !rects.length ? asc : enFlex ? ascenso(n.parentNode) : pb - pt(ult.left, ult.top)[1];
      for (let i = 0; i < txt.length; i++) {
        const r2 = document.createRange(); r2.setStart(n, i); r2.setEnd(n, i + 1); const rr = r2.getClientRects(); if (!rr.length) continue;
        const q = rr[0], [qx, qy] = pt(q.left, q.top), top = r3(qy);
        if (!cur || Math.abs(cur.top - top) > 2) { cur = { top, s: '', x0: qx, h: q.height }; ls.push(cur); }
        if (!cur.s && /\s/.test(txt[i])) continue; // el espacio entre dos líneas no cuenta
        if (!cur.s) cur.x0 = qx;
        cur.s += txt[i];
      }
      for (const l of ls) {
        l.s = l.s.replace(/\s+$/, ''); if (!l.s) continue;
        const s2 = f.up ? l.s.toLocaleUpperCase('es-ES') : l.s;
        out.push({ s: l.s, x0: r3(l.x0), bl: r3(l.top + off), w: r3(cv.measureText(s2).width), mb: r3(mb) });
      }
    }
    return out;
  };
  const maquetado = el => { const r = el.getBoundingClientRect(); return [r3(r.left), r3(r.top), r3(r.width), r3(r.height)]; };

  const estatico = (el, id, pid, cs) => {
    const tag = el.tagName.toLowerCase(), st = { tag, sel: window.__selector(el), av: [] };
    for (const [prop, nombre, nulo] of TIPOS_AVISO) { const v = cs[prop]; if (v && v !== nulo && v !== 'normal') st.av.push(`${nombre}: ${String(v).slice(0, 40)}`); }
    for (const pseudo of ['::before', '::after']) { const c = getComputedStyle(el, pseudo).content; if (c && c !== 'none' && c !== 'normal') st.av.push(`pseudo-elemento ${pseudo} (${String(c).slice(0, 30)})`); }
    if (tag === 'img') st.img = { nw: el.naturalWidth, nh: el.naturalHeight, fit: cs.objectFit };
    if (tag === 'canvas' || tag === 'video' || tag === 'iframe') st.av.push(`<${tag}>: no se traduce`);
    if (tag === 'svg') {
      const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat), r = el.getBoundingClientRect();
      st.svg = { vb: vb.length === 4 && vb.every(Number.isFinite) ? vb : [0, 0, r.width || 24, r.height || 24], par: el.getAttribute('preserveAspectRatio') || 'xMidYMid meet', formas: [] };
      for (const s of el.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon')) {
        if (s.closest('defs,mask,clipPath,symbol')) continue;
        if (s.hasAttribute('transform') || (s.parentElement !== el && s.parentElement.hasAttribute && s.parentElement.hasAttribute('transform'))) st.av.push('transform dentro de un SVG: se ignora');
        st.svg.formas.push(s.tagName.toLowerCase() + '|' + (s.getAttribute('d') || ['x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points'].map(a => s.getAttribute(a)).join(',')));
        (st.svg.def || (st.svg.def = [])).push(svgForma(s));
      }
      if (el.querySelector('image,text,foreignObject,linearGradient,radialGradient,filter')) st.av.push('SVG con imagen, texto, degradado o filtro: solo se traducen sus trazos');
    }
    return st;
  };
  const fmt = v => String(Math.round(v * 1000) / 1000);
  const svgForma = s => {
    const g = a => parseFloat(s.getAttribute(a)) || 0, t = s.tagName.toLowerCase(); let d = '';
    if (t === 'path') d = s.getAttribute('d') || '';
    else if (t === 'rect') { const x = g('x'), y = g('y'), w = g('width'), h = g('height'); let rx = g('rx'), ry = s.hasAttribute('ry') ? g('ry') : rx; if (!s.hasAttribute('rx')) rx = ry; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2); d = rx || ry ? `M${fmt(x + rx)} ${fmt(y)}H${fmt(x + w - rx)}A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w)} ${fmt(y + ry)}V${fmt(y + h - ry)}A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w - rx)} ${fmt(y + h)}H${fmt(x + rx)}A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(y + h - ry)}V${fmt(y + ry)}A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + rx)} ${fmt(y)}Z` : `M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`; }
    else if (t === 'circle' || t === 'ellipse') { const cx = g('cx'), cy = g('cy'), rx = t === 'circle' ? g('r') : g('rx'), ry = t === 'circle' ? g('r') : g('ry'); d = `M${fmt(cx - rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx + rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx - rx)} ${fmt(cy)}Z`; }
    else if (t === 'line') d = `M${fmt(g('x1'))} ${fmt(g('y1'))}L${fmt(g('x2'))} ${fmt(g('y2'))}`;
    else { const p = (s.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat); let o = ''; for (let i = 0; i + 1 < p.length; i += 2) o += (i ? 'L' : 'M') + fmt(p[i]) + ' ' + fmt(p[i + 1]); d = o + (t === 'polygon' ? 'Z' : ''); }
    return { d, ln: t === 'line' || t === 'polyline' || (t === 'path' && !/z/i.test(d) && false) };
  };
  const colorSvg = el => [...el.querySelectorAll('path,circle,ellipse,rect,line,polyline,polygon')].filter(s => !s.closest('defs,mask,clipPath,symbol')).map(s => {
    const c = getComputedStyle(s); return [rgba(c.fill === 'none' ? 'x' : c.fill), rgba(c.stroke === 'none' ? 'x' : c.stroke), r3(parseFloat(c.strokeWidth) || 0), r3(parseFloat(c.opacity)), c.fill === 'none' ? 1 : 0, c.stroke === 'none' ? 1 : 0, r3(parseFloat(c.fillOpacity)), r3(parseFloat(c.strokeOpacity))];
  });

  window.__leer = T => {
    if (!raiz) throw new Error('falta __preparar');
    const els = [raiz]; (function rec(p) { for (const c of p.children) { if (SALTAR.has(c.tagName)) continue; els.push(c); if (c.tagName.toLowerCase() !== 'svg') rec(c); } })(raiz);
    // 1. lo que no depende del maquetado: estilos calculados (con las transformaciones puestas)
    const lec = els.map(el => {
      let id = ids.get(el); const nuevo = id === undefined; if (nuevo) { id = ++nid; ids.set(el, id); nodos.set(id, el); }
      const cs = getComputedStyle(el), pe = el.parentElement, pid = el === raiz ? 0 : ids.get(pe);
      return { el, id, nuevo, pid, cs, st: nuevo ? estatico(el, id, pid, cs) : null,
        tr: cs.transform, tp: cs.translate, rp: cs.rotate, sp: cs.scale, to: cs.transformOrigin,
        op: parseFloat(cs.opacity), vis: cs.display !== 'none' && cs.visibility !== 'hidden' && cs.display !== 'contents',
        bg: rgba(cs.backgroundColor), bgi: cs.backgroundImage !== 'none', bw: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(parseFloat), bs: [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle],
        bc: [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].map(rgba), rad: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
        sh: sombras(cs.boxShadow), z: cs.zIndex === 'auto' ? 0 : parseInt(cs.zIndex) || 0, pos: cs.position, f: fuente(cs), ov: cs.overflow !== 'visible', ctx: el.tagName.toLowerCase() === 'svg' ? colorSvg(el) : null };
    });
    // 2. y 3. la caja SIN transformaciones se deduce de la caja que ve el navegador y de las matrices de los elementos de arriba
    // (no se tocan los estilos: cambiarlos cancelaría las transiciones en marcha). A = matriz acumulada: de coordenadas sin transformar a las de pantalla.
    const rr = raiz.getBoundingClientRect(), ox = rr.left, oy = rr.top, d = [], ahora = new Set(), I = new DOMMatrix(), geom = window.__geom || (window.__geom = new Map());
    const nums = s => (s && s !== 'none' ? s.split(/s+/) : []);
    for (const L of lec) {
      const prev = geom.get(L.id), pe = L.el.parentElement, par = el0 => geom.get(ids.get(el0)), pg = L.el === raiz ? null : par(pe), Ap = pg ? pg.A : I;
      const ob = L.el.getBoundingClientRect(), bx = ob.left - ox, by = ob.top - oy, bw = ob.width, bh = ob.height;
      let [ox2, oy2] = L.to.split(/s+/).map(parseFloat); ox2 = ox2 || 0; oy2 = oy2 || 0;
      const w0 = prev ? prev.w : bw, h0 = prev ? prev.h : bh, m = new DOMMatrix();
      const tp = nums(L.tp); if (tp.length) m.translateSelf(px(tp[0], w0), px(tp[1] || '0', h0));
      if (L.rp && L.rp !== 'none') m.rotateSelf(parseFloat(L.rp));
      const sp = nums(L.sp); if (sp.length) m.scaleSelf(parseFloat(sp[0]), parseFloat(sp[1] ?? sp[0]));
      if (L.tr && L.tr !== 'none') m.multiplySelf(new DOMMatrix(L.tr));
      // tamaño sin transformar: la caja de pantalla es |L|·(w, h) con L la parte lineal de A·M
      const Lt = new DOMMatrix().multiplySelf(Ap).multiplySelf(m), sa = Math.abs(Lt.a), sc = Math.abs(Lt.c), sb = Math.abs(Lt.b), sd = Math.abs(Lt.d), det = sa * sd - sc * sb;
      let w, h, Px, Py, ok = L.vis && (bw > 0 || bh > 0) && Math.abs(Lt.a * Lt.d - Lt.b * Lt.c) > 1e-6 && Math.abs(det) > 1e-9;
      if (ok) {
        w = (bw * sd - sc * bh) / det; h = (sa * bh - sb * bw) / det;
        const Ai = Ap.inverse(), cpt = new DOMPoint(bx + bw / 2, by + bh / 2).matrixTransform(Ai);
        const lx = m.a * (w / 2 - ox2) + m.c * (h / 2 - oy2), ly = m.b * (w / 2 - ox2) + m.d * (h / 2 - oy2);
        Px = cpt.x - ox2 - lx - m.e; Py = cpt.y - oy2 - ly - m.f;
        if (![w, h, Px, Py].every(Number.isFinite)) ok = false;
      }
      if (!ok) { if (prev) { ({ w, h, Px, Py } = prev); } else { w = bw; h = bh; Px = bx; Py = by; } }
      const Ox = Px + ox2, Oy = Py + oy2, A = new DOMMatrix().multiplySelf(Ap).translateSelf(Ox, Oy).multiplySelf(m).translateSelf(-Ox, -Oy);
      geom.set(L.id, { A, w, h, Px, Py });
      L.r = [r3(Px), r3(Py), r3(w), r3(h)]; L.A = A; L.m = m; L.o = [r3(Ox), r3(Oy)];
      const tieneTexto = [...L.el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (L.vis && tieneTexto) {
        const sig = L.el.textContent + '|' + L.r.join(',') + '|' + [A.a, A.b, A.c, A.d, A.e, A.f].map(r3).join(','), c = ultimo.get(L.id);
        if (c && c.sigT === sig) L.tx = c.tx; else if (Math.abs(A.a * A.d - A.b * A.c) < 1e-6) L.tx = c && c.tx; /* escala 0: no se puede medir, vale lo último */ else L.tx = lineas(L.el, L.f, A.inverse());
        L.sigT = sig;
      }
    }
    for (const L of lec) {
      const m = L.m;
      const rad = L.rad.map(v => { const [a] = String(v).split(/s+/); return r3(px(a, L.r[2])); });
      const rec = { vis: L.vis && L.r[2] > 0 && L.r[3] > 0, r: L.r, m: [r3(m.a), r3(m.b), r3(m.c), r3(m.d), r3(m.e), r3(m.f)], o: L.o, op: r3(L.op), bg: L.bg, bw: L.bw.map((v, i) => (L.bs[i] === 'none' || L.bs[i] === 'hidden' ? 0 : r3(v))), bc: L.bc, rad, sh: L.sh, z: L.z, ov: L.ov, bgi: L.bgi };
      if (L.tx) rec.tx = L.tx; if (L.tx || L.f) rec.f = L.f; if (L.ctx) rec.sc = L.ctx;
      const ant = ultimo.get(L.id) || { claves: {} }, claves = {}, out = { id: L.id }; let cambio = L.nuevo;
      for (const [k, v] of Object.entries(rec)) { const s = JSON.stringify(v); claves[k] = s; if (ant.claves[k] !== s) { out[k] = v; cambio = true; } }
      for (const k of Object.keys(ant.claves)) if (!(k in rec) && k !== 'sigT') { out[k] = null; cambio = true; }
      if (L.nuevo) { out.pid = L.pid; out.st = L.st; out.orden = d.length; }
      ultimo.set(L.id, { claves, tx: L.tx, sigT: L.sigT });
      ahora.add(L.id); if (cambio || !presentes.has(L.id)) d.push(out);
    }
    const g = [...presentes].filter(i => !ahora.has(i)); presentes = ahora;
    const orden = lec.map(L => L.id); // orden del documento (para el apilado)
    return { t: T, d, g, orden: d.some(o => o.st) || g.length ? orden : undefined };
  };

  /* ---------- imágenes y SVG ---------- */
  window.__imagen = (id, maxLado = 640) => {
    const el = nodos.get(id); if (!el || el.tagName !== 'IMG') return null;
    const w = el.naturalWidth, h = el.naturalHeight; if (!w || !h) return null;
    const k = Math.min(1, maxLado / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d'); x.drawImage(el, 0, 0, c.width, c.height);
    const png = c.toDataURL('image/png'); let alfa = false;
    try { const dd = x.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < dd.length; i += 4) if (dd[i] < 250) { alfa = true; break; } } catch (e) {}
    return alfa ? { data: png, alfa } : { data: c.toDataURL('image/jpeg', .88), alfa };
  };
})();

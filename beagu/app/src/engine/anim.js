import { TAU, clamp, eBounce, eIB, eIC, eIO, eOB, eOC, fmtNum, lerp, prog } from '../core/base.js';
import { BZ_DEFAULT, cubicBezier, keyedState } from './keys.js';
import { layerSize, stageW, textLines } from './layers.js';
import { CUSTOM_SHAPES } from './vector.js';

const IN_ANIMS = [['pop', 'Pop'], ['fade', 'Aparecer'], ['up', 'Subir'], ['down', 'Bajar'], ['left', 'Desde la izquierda'], ['right', 'Desde la derecha'], ['zoom', 'Zoom'], ['spin', 'Giro'], ['drop', 'Caer con rebote'], ['wipe', 'Barrido'], ['rise', 'Subir suave (marca)'], ['type', 'Máquina de escribir'], ['draw', 'Se dibuja (formas)'], ['blur', 'Desenfoque a nítido'], ['mask', 'Sale de detrás (máscara)'], ['stretch', 'Estirar'], ['flip', 'Girar en 3D'], ['flash', 'Destello'], ['grow', 'Crecer desde cero (sin fundido)'], ['slide', 'Deslizar desde la izquierda (su propio ancho)'], ['none', 'Sin animación']];
const OUT_ANIMS = [['pop', 'Pop'], ['fade', 'Desvanecer'], ['up', 'Salir por arriba'], ['down', 'Salir por abajo'], ['left', 'Salir a la izquierda'], ['right', 'Salir a la derecha'], ['zoom', 'Zoom'], ['wipe', 'Barrido'], ['blur', 'Desenfocar'], ['mask', 'Esconderse (máscara)'], ['flip', 'Girar en 3D'], ['sink', 'Bajar y desvanecer (30 % de su alto)'], ['none', 'Sin animación']];
const IDLE_ANIMS = [['none', 'Ninguno'], ['float', 'Flotar'], ['pulse', 'Latir'], ['wiggle', 'Temblar'], ['sway', 'Balanceo'], ['spin', 'Girar'], ['blink', 'Parpadear (cursor de texto)']];

/* curvas de suavizado: [entrada (frena al llegar), salida (acelera al irse)]; 'auto' = la propia de cada animación */
const eOExpo = x => x >= 1 ? 1 : 1 - 2 ** (-10 * x), eIExpo = x => x <= 0 ? 0 : 2 ** (10 * x - 10);
const eOElastic = x => x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - .75) * TAU / 3) + 1;
const EASES = {
  linear: [x => x, x => x], suave: [eOC, eIC], expo: [eOExpo, eIExpo], back: [x => eOB(x, 1.9), x => eIB(x, 1.7)],
  elastic: [eOElastic, x => 1 - eOElastic(1 - x)], bounce: [eBounce, x => 1 - eBounce(1 - x)],
  bezier: [x => x, x => x], // «curva propia»: la de cada capa (inBz / outBz) como cubic-bezier de CSS; esto es solo por si falta
};
const EASE_LIST = [['auto', 'La de la animación'], ['suave', 'Suave'], ['expo', 'Enérgica (exponencial)'], ['back', 'Se pasa y vuelve'], ['elastic', 'Elástica'], ['bounce', 'Rebote'], ['linear', 'Constante'], ['bezier', 'Curva propia (cubic-bezier)']];

/* curva propia: cubic-bezier(x1, y1, x2, y2) como en CSS (puede pasarse de 0–1: rebote); la misma para entrar y para salir */
const BZ_E = new Map();
const bzOf = bz => { const b = Array.isArray(bz) && bz.length === 4 && bz.every(Number.isFinite) ? bz : BZ_DEFAULT, id = b.join(','); let f = BZ_E.get(id); if (!f) { f = cubicBezier(...b); BZ_E.set(id, f); } return f; };
const easeIn = L => (L.inEase === 'bezier' ? bzOf(L.inBz) : EASES[L.inEase]?.[0]);
const easeOut = L => (L.outEase === 'bezier' ? bzOf(L.outBz) : EASES[L.outEase]?.[1]);

/* efectos puntuales (L.fx = [{ tipo, at, dur?, rep?, amt? }]): una animación breve que se dispara `at` segundos después de que aparezca la capa,
   dura `dur` s, se repite `rep` veces (0 = sin fin) y se suma al movimiento de la capa. `amt` = intensidad (cada efecto la entiende a su modo) */
const FX_LIST = [['press', 'Pulsar (se encoge y vuelve)'], ['ring', 'Campanilla (balanceo que se apaga)'], ['popgiro', 'Pop con giro'], ['bob', 'Saltito']];
const FX_DEF = { press: { dur: .25, amt: .2 }, ring: { dur: .9, amt: 1 }, popgiro: { dur: .5, amt: 1 }, bob: { dur: 1, amt: 12 } }; // press: cuánto se encoge (0,2 = 20 %); ring y popgiro: multiplicador de los grados; bob: altura en px
const FX_EASE = { press: bzOf([.25, .1, .25, 1]), ring: bzOf([.42, 0, .58, 1]), popgiro: bzOf([.3, 1.8, .5, 1]), bob: bzOf([.25, .1, .25, 1]) }; // las curvas por defecto de CSS (ease, ease-in-out…), una por tramo entre claves
const RING_KEYS = [0, 18, -16, 10, -6, 0];
function applyFx(A, f, u) {
  const def = FX_DEF[f && f.tipo]; if (!def || u < 0) return;
  const dur = f.dur > 0 ? f.dur : def.dur, amt = f.amt ?? def.amt, rep = f.rep == null ? 1 : f.rep, n = u / dur;
  if (rep > 0 && n >= rep - 1e-9) return;
  const p = n - Math.floor(n), E = FX_EASE[f.tipo];
  switch (f.tipo) {
    case 'press': A.s *= p < .5 ? 1 - amt * E(p * 2) : 1 - amt * (1 - E((p - .5) * 2)); break;
    case 'ring': { const i = Math.min(4, Math.floor(p / .2)), q = (p - i * .2) / .2; A.rot += lerp(RING_KEYS[i], RING_KEYS[i + 1], E(q)) * amt; break; }
    case 'popgiro': if (p < .4) { const e = E(p / .4); A.s *= lerp(1, 1 + .6 * amt, e); A.rot += lerp(0, -14, e) * amt; } else { const e = E((p - .4) / .6); A.s *= lerp(1 + .6 * amt, 1, e); A.rot += lerp(-14, 0, e) * amt; } break;
    case 'bob': A.dy -= amt * (p < .5 ? E(p * 2) : 1 - E((p - .5) * 2)); break;
  }
}

/* estado de la capa en el instante t. inAmt / outAmt multiplican la distancia, el zoom o el giro (1 = normal).
   Además de dx, dy, s, rot, alpha…: sx, sy (escala por ejes), blur (px), mask (desplazamiento dentro de la
   máscara, en fracción del alto) y flash (0–1, blanco encima) */
const KEY5 = new Set(['x', 'y', 'rot', 'scale', 'opacity']);
function animState(L, t, live = false) {
  // R.3: con un pelo de margen por los dos lados (un decimal de más en la unión de dos clips seguidos no deja un fotograma sin ninguno: sería negro). El final cuenta (acaba su salida)
  if (!(t + 1e-6 >= L.start) || t - 1e-6 > L.end) return null;
  const A = { dx: 0, dy: 0, s: 1, sx: 1, sy: 1, rot: 0, alpha: 1, reveal: 1, chars: Infinity, draw: 1, blur: 0, mask: 0, flash: 0 };
  const ti = t - L.start, pi = prog(ti, 0, L.inDur ?? .6);
  const ein = easeIn(L), e = (ein || eOC)(pi), ea = clamp(e), k = L.inAmt ?? 1;
  switch (L.inAnim) {
    case 'pop': A.s *= ein ? lerp(1 - .8 * Math.min(k, 1.25), 1, e) : lerp(1, eOB(pi, 2.2), k); A.alpha *= clamp(pi * 3); break;
    case 'fade': A.alpha *= ea; break;
    case 'up': A.dy += (1 - e) * 140 * k; A.alpha *= ea; break;
    case 'down': A.dy -= (1 - e) * 140 * k; A.alpha *= ea; break;
    case 'left': A.dx -= (1 - e) * 280 * k; A.alpha *= ea; break;
    case 'right': A.dx += (1 - e) * 280 * k; A.alpha *= ea; break;
    case 'zoom': A.s *= lerp(1 + .8 * k, 1, e); A.alpha *= ea; break;
    case 'spin': A.rot -= (1 - e) * 200 * k; A.s *= Math.max(0, e); break;
    case 'drop': A.dy -= (1 - (ein || eBounce)(pi)) * 520 * k; A.alpha *= clamp(pi * 4); break;
    case 'blur': A.blur = (1 - ea) * 24 * k; A.alpha *= clamp(pi * 2.5); break;
    case 'mask': A.mask = (1 - e) * k; break;
    case 'stretch': A.sx *= lerp(1 + .9 * k, 1, e); A.sy *= lerp(Math.max(.1, 1 - .6 * k), 1, e); A.alpha *= clamp(pi * 3); break;
    case 'flip': A.sx *= Math.cos((1 - e) * Math.PI / 2 * Math.min(k, 1.9)); A.alpha *= clamp(pi * 4); break;
    case 'flash': A.flash = clamp(1 - pi * 1.6) * Math.min(1, k); A.s *= lerp(1 + .12 * k, 1, e); A.alpha *= clamp(pi * 10); break;
    case 'grow': A.s *= Math.max(0, (ein || (x => eOB(x, 1.9)))(pi)); break;
    case 'slide': A.dx -= (1 - e) * 1.2 * layerSize(L).w * k; A.alpha *= clamp(e); break;
    case 'wipe': A.reveal = eIO(pi); break;
    // k-rise del kit de marca: sube .35 em (L.riseY en píxeles, o .35 × el tamaño del texto) mientras aparece; con inEase 'bezier' [0, 0, .58, 1] es el ease-out de CSS
    case 'rise': A.dy += (1 - e) * (L.riseY ?? .35 * (L.size || layerSize(L).h)) * k; A.alpha *= ea; break;
    // trazo a trazo (formas de Claude); en las demás capas se ve como un barrido
    case 'draw': if (L.type === 'shape') A.draw = eIO(pi); else A.reveal = eIO(pi); break;
    // transiciones entre dos clips (model/transitions.js): la mitad del que entra
    case 't:fundido': A.alpha *= pi; break;
    case 't:negro': A.negro = 1 - pi; break;
    case 't:destello': A.flash = (1 - pi) ** 2; break;
    case 't:zoom': A.s *= lerp(1.45, 1, eOC(pi)); A.blur = (1 - eOC(pi)) * 14; break;
    case 't:empuje': A.dx += (1 - eIO(pi)) * stageW(); break;
    case 't:latigazo': { const m = Math.sin(pi * Math.PI); A.dx += (1 - eIO(pi)) * stageW(); A.blur = m * 26; A.s *= 1 + .14 * m; break; } // algo más grande: el borde borroso no deja ver el fondo
    case 't:barrido': A.reveal = eIO(pi); break;
    case 't:circulo': A.iris = eIO(pi); break;
    case 'type': { const n = textLines(L).join('').length; A.chars = Math.floor(n * pi + .0001); break; }
  }
  const po = 1 - prog(L.end - t, 0, L.outDur ?? .5), eout = easeOut(L), eo = (eout || eIC)(po), ko = L.outAmt ?? 1;
  if (po > 0) switch (L.outAnim) {
    case 'pop': A.s *= eout ? Math.max(0, 1 - eo * Math.min(ko, 1)) : 1 - eIB(po, 2); break;
    case 'fade': A.alpha *= 1 - po; break;
    case 'up': A.dy -= eo * 160 * ko; A.alpha *= 1 - po; break;
    case 'down': A.dy += eo * 160 * ko; A.alpha *= 1 - po; break;
    case 'left': A.dx -= eo * 300 * ko; A.alpha *= 1 - po; break;
    case 'right': A.dx += eo * 300 * ko; A.alpha *= 1 - po; break;
    case 'zoom': A.s *= lerp(1, 1 + .6 * ko, eo); A.alpha *= 1 - po; break;
    case 'wipe': A.reveal *= 1 - (eout || eIO)(po); break;
    case 'blur': A.blur += clamp(eo) * 24 * ko; A.alpha *= 1 - po; break;
    case 'mask': A.mask -= eo * ko; break;
    case 'flip': A.sx *= Math.cos(clamp(eo) * Math.PI / 2); break;
    case 't:negro': A.negro = po; break; // y la del que sale (en fundido, barrido y círculo se queda quieto debajo)
    case 't:destello': A.flash = Math.max(A.flash, po ** 2); break;
    case 't:zoom': A.s *= lerp(1, 1.7, eIC(po)); A.blur += eIC(po) * 14; break;
    case 't:empuje': A.dx -= eIO(po) * stageW(); break;
    case 't:latigazo': { const m = Math.sin(po * Math.PI); A.dx -= eIO(po) * stageW(); A.blur += m * 26; A.s *= 1 + .14 * m; break; }
    case 'sink': A.dy += eo * .3 * layerSize(L).h * ko; A.alpha *= 1 - clamp(eo); break;
  }
  switch (L.idle) {
    case 'float': A.dy += Math.sin(ti * 2) * 9; break;
    case 'pulse': A.s *= 1 + .045 * Math.sin(ti * 4); break;
    case 'wiggle': A.rot += Math.sin(ti * 7) * 3.5; break;
    case 'sway': A.dx += Math.sin(ti * 1.5) * 14; A.rot += Math.sin(ti * 1.5) * 1.5; break;
    case 'spin': A.rot += ti * 90; break;
    case 'blink': A.alpha *= (ti % .8) < .4 ? 1 : 0; break; // 0,4 s visible y 0,4 s oculto, como el cursor de un campo de texto
  }
  if (L.fx) for (const f of L.fx) applyFx(A, f, ti - (f.at || 0));
  // fotogramas clave: la posición, el giro y la opacidad de base salen de ellos (bx, by, brot, op); la escala multiplica
  const K = live ? null : keyedState(L, t); // live: el editor ya dejó en la capa los valores de este instante
  if (K) {
    if (K.x != null) A.bx = K.x; if (K.y != null) A.by = K.y; if (K.rot != null) A.brot = K.rot; if (K.opacity != null) A.op = K.opacity;
    for (const p in K) if (!KEY5.has(p)) { if (p === 'chars') A.chars = Math.max(0, Math.floor(K.chars + 1e-6)); else (A.ex || (A.ex = {}))[p] = K[p]; } // propiedades extra: la capa se dibuja con estos valores
  } else if (live && L.keys && L.keys.chars && L.chars != null) A.chars = Math.max(0, Math.floor(L.chars + 1e-6));
  const sc = K && K.scale != null ? K.scale : L.scale;
  if (sc != null && sc !== 1) A.s *= K && K.scale != null ? sc : Math.max(0, sc); // con claves la escala puede pasar de 0 a negativo (curvas que se pasan, como en CSS: la capa se voltea)
  return A;
}
const fmtClock = m => { m = Math.round(m); m = ((m % 1440) + 1440) % 1440; return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const parseClock = s => { const m = String(s).trim().match(/^(\d{1,2})(?:[:.h](\d{1,2}))?$/); return m ? +m[1] * 60 + (+(m[2] || 0)) : NaN; };
const COUNTER_EASE = { out: eOC, inout: eIO, linear: x => x };
function withCounter(L, t) {
  if (L.type !== 'text' || !L.counter) return L;
  const p = (COUNTER_EASE[L.cease] || eOC)(prog(t, (L.start || 0) + (L.cdelay || 0), L.cdur ?? 1.5));
  const raw = lerp(L.cfrom ?? 0, L.cto ?? 100, p);
  const v = L.cfmt === 'time' ? fmtClock(raw) : fmtNum(raw, L.cdec ?? 0);
  const s = (L.text || '').includes('#') ? L.text.replace('#', v) : v;
  return Object.assign({}, L, { text: s });
}

export { IN_ANIMS, OUT_ANIMS, IDLE_ANIMS, FX_LIST, FX_DEF, EASES, EASE_LIST, bzOf, animState, fmtClock, parseClock, COUNTER_EASE, withCounter };

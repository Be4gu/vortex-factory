import { EXPORT_BUSY } from '../services/export.js';
import { iconEl } from './components/mount.jsx';
import { dec } from '../core/base.js';
import { el, sinMovimiento } from './dom.js';

/* reproductor común (play/pausa/scrub)
 * @param {HTMLElement} root
 * @param {{ duration: () => number, onTime?: (t: number) => void }} opts */
function makeTransport(root, { duration, onTime = undefined }) {
  const play = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Pausa' }, iconEl('pause'));
  const restart = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Volver al inicio' }, iconEl('restart'));
  const scrub = el('input', { type: 'range', min: 0, max: 10, step: .01, value: 0, 'aria-label': 'Posición de reproducción' });
  const tc = el('span', { class: 'tc' }, '0,0 / 0,0 s');
  const loopI = el('input', { type: 'checkbox', checked: true });
  /* rate: velocidad y sentido (J/K/L); range: tramo { a, b } que se repite en bucle (I/O), o null */
  const T = { t: 0, rate: 1, range: null, playing: !sinMovimiento(), loop: true, setPlaying(p) { T.playing = p; if (!p) T.rate = 1; play.replaceChildren(iconEl(p ? 'pause' : 'play')); play.setAttribute('aria-label', p ? 'Pausa' : 'Reproducir'); } };
  play.onclick = () => { if (!T.playing && T.t >= (T.range ? T.range.b : duration())) T.t = T.range ? T.range.a : 0; T.setPlaying(!T.playing); };
  restart.onclick = () => { T.t = 0; T.setPlaying(true); };
  scrub.oninput = () => { T.t = parseFloat(scrub.value) || 0; scrub.style.setProperty('--p', +scrub.value / (+scrub.max || 1)); T.setPlaying(false); onTime && onTime(T.t); };
  loopI.onchange = () => T.loop = loopI.checked;
  root.append(play, restart, scrub, tc, el('label', { class: 'check' }, loopI, 'Bucle'));
  T.setPlaying(T.playing);
  T.tick = dt => {
    const d = duration();
    if (T.playing && !EXPORT_BUSY) {
      const a = T.range ? T.range.a : 0, b = T.range ? Math.min(T.range.b, d) : d;
      T.t += dt * T.rate;
      if (T.t > b) { if (T.loop || T.range) T.t = a; else { T.t = b; T.setPlaying(false); } }
      else if (T.t < a) { if (T.loop || T.range) T.t = b; else { T.t = a; T.setPlaying(false); } }
    }
    scrub.max = d.toFixed(2); if (document.activeElement !== scrub) scrub.value = Math.min(T.t, d);
    scrub.style.setProperty('--p', d > 0 ? Math.min(1, Math.max(0, +scrub.value / d)) : 0);
    tc.textContent = `${dec(T.t, 1)} / ${dec(d, 1)} s`;
  };
  T.toggle = () => play.click();
  return T;
}

export { makeTransport };

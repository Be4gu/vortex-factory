/* ---------- historial de deshacer y rehacer ----------
   Guarda instantáneas del documento como texto JSON. Lo usan los editores;
   en la Fase 5 lo usarán también los gráficos guiados. */
class History {
  constructor(limit = 80) { this.limit = limit; this.past = []; this.future = []; }
  /** empieza de cero con `snapshot` como estado actual */
  reset(snapshot) { this.past = [snapshot]; this.future = []; }
  /** añade un estado nuevo si es distinto del actual; devuelve si se añadió */
  push(snapshot) {
    if (this.past[this.past.length - 1] === snapshot) return false;
    this.past.push(snapshot); if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return true;
  }
  /** sustituye el último estado por `snapshot` (una ráfaga de teclas seguidas cuenta como un solo paso); devuelve si cambió algo */
  replaceTop(snapshot) { if (!this.past.length) return false; const i = this.past.length - 1; if (this.past[i] === snapshot) return false; this.past[i] = snapshot; this.future = []; return true; }
  /** cambia el último estado (si sigue siendo `from`) por `to`: un solo paso de deshacer para lo que se completa después (p. ej. el audio de un vídeo recién puesto) */
  amend(from, to) { if (this.past[this.past.length - 1] !== from) return false; this.past[this.past.length - 1] = to; return true; }
  get canUndo() { return this.past.length >= 2; }
  get canRedo() { return this.future.length > 0; }
  /** vuelve al estado anterior y lo devuelve (null si no hay) */
  undo() { if (!this.canUndo) return null; this.future.push(this.past.pop()); return this.past[this.past.length - 1]; }
  /** rehace el último estado deshecho y lo devuelve (null si no hay) */
  redo() { if (!this.canRedo) return null; const s = this.future.pop(); this.past.push(s); return s; }
}

export { History };

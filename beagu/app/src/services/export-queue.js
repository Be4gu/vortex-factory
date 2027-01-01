import { holdExport, runExportJob } from './export.js';
import { ensureMedia } from './media.js';

/* Cola de exportación (F.3): varios trabajos (animaciones o variantes, cada uno con sus ajustes) que se exportan uno detrás de otro.
   Cada elemento lleva una copia del documento tal como estaba al añadirlo, así que se puede seguir editando, cambiar de formato
   o abrir otro proyecto y añadir más. Vive mientras la página esté abierta, en el editor que la creó. */

/** @typedef {'pendiente' | 'exportando' | 'hecho' | 'error' | 'cancelado'} QueueState */
/** @typedef {{ id: number, label: string, detail: string, state: QueueState, job: any, doc: any }} QueueItem */

class ExportQueue {
  constructor() {
    /** @type {QueueItem[]} */ this.items = [];
    this.running = false; this.seq = 0;
    /** @type {Set<() => void>} */ this.listeners = new Set();
  }
  /** avisa de cada cambio (el diálogo se vuelve a pintar); devuelve la función que deja de escuchar */
  subscribe(fn) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  emit() { for (const fn of [...this.listeners]) fn(); }
  /** @param {{ label: string, detail: string, job: any, doc?: any }} o */
  add({ label, detail, job, doc = null }) { const it = { id: ++this.seq, label, detail, state: /** @type {QueueState} */ ('pendiente'), job, doc }; this.items.push(it); this.emit(); return it; }
  remove(id) { if (this.running) return; this.items = this.items.filter(i => i.id !== id); this.emit(); }
  /** quita los que ya están hechos (o todos, si all) */
  clear(all = false) { if (this.running) return; this.items = all ? [] : this.items.filter(i => i.state === 'pendiente'); this.emit(); }
  get pending() { return this.items.filter(i => i.state === 'pendiente').length; }
  /** exporta los pendientes en orden. io = { onStatus, onProgress, cancel }: el progreso es el de toda la cola.
      Si se cancela, el elemento en curso queda «cancelado» y el resto sigue pendiente. */
  async run({ onStatus, onProgress, cancel }) {
    if (this.running) return false;
    const todo = this.items.filter(i => i.state === 'pendiente'), n = todo.length;
    if (!n) return false;
    this.running = true; holdExport(true); this.emit();
    let hechos = 0;
    try {
      for (let i = 0; i < n; i++) {
        const it = todo[i];
        if (cancel.requested) break;
        it.state = 'exportando'; this.emit();
        const pre = `Cola ${i + 1} de ${n}: «${it.label}». `;
        onStatus(pre + 'Preparando…'); onProgress(i / n);
        let ok = false;
        try {
          if (it.doc) await ensureMedia(it.doc); // los vídeos y audios de ese proyecto (el editor puede haber soltado los de otro)
          ok = await runExportJob(it.job, { cancel, onStatus: s => onStatus(pre + s), onProgress: p => onProgress((i + p) / n) });
        } catch (e) { onStatus(pre + 'Error: ' + (e?.message || e)); ok = false; }
        it.state = cancel.requested ? 'cancelado' : ok ? 'hecho' : 'error';
        if (ok) hechos++;
        this.emit();
        if (cancel.requested) break;
      }
    } finally { holdExport(false); this.running = false; this.emit(); }
    onProgress(cancel.requested ? 0 : 1);
    onStatus(cancel.requested ? 'Cola cancelada.' : hechos === n ? `Cola terminada: ${n} ${n === 1 ? 'archivo' : 'archivos'}.` : `Cola terminada: ${hechos} de ${n} (mira los que han fallado).`);
    return hechos === n;
  }
}

export { ExportQueue };

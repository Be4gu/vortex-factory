/* ---------- guardado en el navegador (IndexedDB) ---------- */
// versión del formato de los proyectos guardados (sin migraciones: los datos antiguos no se leen)
const SCHEMA_VERSION = 1;
/** todos los ids del almacén de imágenes que usa un documento: capas (src y cutFrom), fondo, medios, audio y las
 *  variantes inactivas de una miniatura (doc.variants[i].data). Con `soloImagenes` salen solo las fotos (para cargarlas
 *  o meterlas en una copia .json): sin los vídeos ni los audios, que pesan y no se leen como imagen. */
function imageIdsOfDoc(doc, { soloImagenes = false } = {}, out = new Set()) {
  if (!doc) return out;
  if (doc.bgImageId) out.add(doc.bgImageId); // imagen de fondo del lienzo libre
  if (!soloImagenes && doc.audio && doc.audio.id) out.add(doc.audio.id); // audio de referencia (mismo almacén)
  for (const L of doc.layers || []) {
    if (!L || !(L.type === 'image' || (!soloImagenes && (L.type === 'video' || L.type === 'audio')))) continue;
    if (L.src) out.add(L.src);
    if (L.cutFrom) out.add(L.cutFrom);
  }
  for (const m of doc.media || []) if (m && m.id && (!soloImagenes || m.kind === 'image')) out.add(m.id); // medios del proyecto
  for (const v of doc.variants || []) if (v && v.data) imageIdsOfDoc(v.data, { soloImagenes }, out); // miniaturas B y C
  return out;
}
/* ---------- estado del guardado ----------
   Lo que enseña el indicador de la barra de título y lo que dispara el aviso persistente cuando algo no se guarda.
   Un fallo queda «sin resolver» hasta que otra escritura del mismo tipo sale bien. */
const SAVE_QUE = /** @type {Record<string, string>} */ ({ projects: 'el proyecto', images: 'una foto o un audio', ajustes: 'los ajustes' });
const SAVE = {
  /** @type {Set<string>} tipos de escritura con un fallo sin resolver */ errors: new Set(),
  /** @type {any} */ last: null,
  /** @type {Set<() => void>} */ subs: new Set(),
  /** @type {((que: string, err: any) => void) | null} la pone la app: muestra el aviso persistente */ onError: null,
  sub(fn) { this.subs.add(fn); return () => this.subs.delete(fn); },
  emit() { for (const f of this.subs) { try { f(); } catch (e) { /* un suscriptor roto no frena a los demás */ } } },
  fail(que, err) {
    const nuevo = !this.errors.has(que); this.errors.add(que); this.last = err; this.emit();
    if (nuevo && this.onError) { try { this.onError(que, err); } catch (e) { /* sin avisos todavía */ } }
  },
  ok(que) { if (this.errors.delete(que)) this.emit(); },
  /** texto corto del motivo de un fallo de escritura */
  motivo(err) { return err && (err.name === 'QuotaExceededError' || err.code === 22) ? 'el navegador se ha quedado sin espacio' : (err && err.message) || 'error desconocido'; },
};
const DB = {
  _db: null,
  open() {
    if (this._db) return this._db;
    const p = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('beagu-studio', 1);
        r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' }); if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' }); };
        r.onsuccess = () => {
          const db = r.result;
          db.onversionchange = () => { db.close(); if (this._db === p) this._db = null; }; // otra pestaña actualiza la base: se vuelve a abrir al necesitarla
          db.onclose = () => { if (this._db === p) this._db = null; };
          res(db);
        };
        r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('La base de datos está bloqueada por otra pestaña.'));
      } catch (e) { rej(e); }
    });
    this._db = p;
    p.catch(() => { if (this._db === p) this._db = null; }); // un fallo al abrir no se queda guardado: el próximo intento vuelve a probar
    return p;
  },
  async tx(store, mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store); const r = fn(s);
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new DOMException('La escritura se ha cancelado.', 'AbortError')); // p. ej. sin espacio al confirmar: sin onabort la promesa se quedaba colgada
    });
  },
  /** espera una escritura y apunta cómo ha ido (indicador y aviso persistente); nunca rechaza: devuelve si salió bien */
  async safe(promesa, que = 'projects') {
    try { await promesa; SAVE.ok(que); return true; } catch (e) { SAVE.fail(que, e); return false; }
  },
  put(store, v) { return this.tx(store, 'readwrite', s => s.put(v)); },
  /** lee y guarda en la misma transacción: `fn(registro)` devuelve el registro cambiado, o null para dejarlo como está. Con get y put por separado, lo que
   *  se guardara entre medias se perdía (así se deshacía la segunda de dos órdenes seguidas de Claude). Devuelve lo guardado, o null */
  cambiar(store, id, fn) { let out = null; return this.tx(store, 'readwrite', s => { const r = s.get(id); r.onsuccess = () => { out = r.result ? fn(r.result) || null : null; if (out) s.put(out); }; return r; }).then(() => out); },
  get(store, k) { return this.tx(store, 'readonly', s => s.get(k)); },
  del(store, k) { return this.tx(store, 'readwrite', s => s.delete(k)); },
  all(store) { return this.tx(store, 'readonly', s => s.getAll()); },
  async saveImage(id, cv, orig = null) { const blob = await new Promise(r => cv.toBlob(r, 'image/png')); return this.put('images', { id, blob, orig }); },
  /* borra las imágenes que ya no usa ningún proyecto; se llama al arrancar, antes de abrir nada */
  async gcImages() {
    try {
      const keep = new Set();
      for (const p of await this.all('projects')) imageIdsOfDoc(p.doc, {}, keep);
      // imágenes de fondo de los gráficos guiados (se guardan en localStorage, no como proyecto)
      const tpl = LS.get('beagu-studio-tpl', null);
      for (const s of ['fases', 'tabla']) if (tpl && tpl[s] && tpl[s].bgImageId) keep.add(tpl[s].bgImageId);
      const keys = await this.tx('images', 'readonly', s => s.getAllKeys());
      for (const k of keys || []) if (!keep.has(k)) await this.del('images', k);
    } catch (e) { /* si falla, se reintenta en el próximo arranque */ }
  },
};
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); SAVE.ok('ajustes'); } catch (e) { SAVE.fail('ajustes', e); } }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };

export { DB, LS, SAVE, SAVE_QUE, SCHEMA_VERSION, imageIdsOfDoc };

/* ---------- efectos de sonido de Epidemic Sound (P.12) ----------
   El servidor de Node lista los de app/musica/Epidemic (solo lectura), los deja escuchar y, al elegir uno, lo copia a medios/ como un audio más. */
/** @typedef {{ archivo: string, nombre: string, ext: string }} Efecto */

/** efectos cuyo nombre contiene todas las palabras de `q`; { efectos, hay } (hay = existe la carpeta de efectos) */
async function listarSfx(q = '', signal = null) {
  try {
    const r = await fetch('api/sfx?q=' + encodeURIComponent(q), { cache: 'no-store', ...(signal ? { signal } : {}) });
    const j = r.ok && /json/.test(r.headers.get('content-type') || '') ? await r.json() : null;
    return j && Array.isArray(j.efectos) ? j : { efectos: [], hay: false };
  } catch (e) { return { efectos: [], hay: false }; }
}
/** dirección para escucharlo */
const urlSfx = archivo => 'api/sfx/oir?archivo=' + encodeURIComponent(archivo);
/** copia el efecto a medios/: { id, archivo: 'medios/…', nombre, dur? }; lanza un error con un texto si no se puede */
async function usarSfx(archivo) {
  let r;
  try { r = await fetch('api/sfx/usar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archivo }) }); }
  catch (e) { throw new Error('No se ha podido hablar con el servidor de Beagu Studio.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se ha podido usar ese efecto.');
  return j;
}

export { listarSfx, urlSfx, usarSfx };

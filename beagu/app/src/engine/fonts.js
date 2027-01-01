/* ---------- tipografías ---------- */
const FONT_W = { 'Anton': 400, 'Bebas Neue': 400, 'Archivo Black': 400, 'Montserrat': 900, 'Poppins': 800, 'Bangers': 400, 'Luckiest Guy': 400, 'Permanent Marker': 400, 'Oswald': 700, 'Space Mono': 700, 'Xmind': 800, 'Bricolage Grotesque': 800, 'Figtree': 700, 'IBM Plex Mono': 600, 'Nunito': 800 };
const FONT_LIST = Object.keys(FONT_W).map(f => [f, f]);
/* pesos que ofrece cada familia con varios (el panel de la capa los lista); las demás solo tienen el suyo */
const FONT_WEIGHTS = { 'Bricolage Grotesque': [400, 500, 600, 700, 800], 'IBM Plex Mono': [500, 600], 'Nunito': [700, 800, 900], 'Figtree': [400, 500, 600, 700, 800], 'Poppins': [400, 500, 600, 700, 800], 'Montserrat': [600, 800, 900] };
/* weight: peso propio de la capa (100–900); sin él, el de la familia (FONT_W) */
const fontCss = (fam, size, italic, weight) => `${italic ? 'italic ' : ''}${weight || FONT_W[fam] || 700} ${size}px "${fam}", Poppins, "Segoe UI", sans-serif`;
function setFont(c, size, role, family) {
  if (role === 'display') c.font = fontCss(family || 'Poppins', size);
  else if (role === 'label') c.font = `500 ${size}px Poppins, sans-serif`;
  else if (role === 'semi') c.font = `600 ${size}px Poppins, sans-serif`;
  else c.font = `400 ${size}px Poppins, sans-serif`;
}
function spacing(c, px) { if ('letterSpacing' in c) c.letterSpacing = px + 'px'; }
/* pone la letra a `size` y la reduce si `text` no cabe en `maxW`; apply(size) aplica la fuente al contexto. Devuelve el tamaño final */
function fitFont(c, text, size, maxW, apply) {
  apply(size);
  const w = c.measureText(text).width;
  if (w > maxW) { size *= maxW / w; apply(size); }
  return size;
}
const fontsReady = document.fonts ? Promise.all(Object.keys(FONT_W).map(f => document.fonts.load(fontCss(f, 60)).catch(() => {})).concat(['400 30px Poppins', '500 30px Poppins', '600 30px Poppins', '700 30px Poppins'].map(f => document.fonts.load(f).catch(() => {})))
  .concat(Object.entries(FONT_WEIGHTS).flatMap(([f, ws]) => ws.map(w => document.fonts.load(fontCss(f, 60, false, w)).catch(() => {}))))) : Promise.resolve();

/** tipografías que usa el documento y no se han podido cargar (nombres). El navegador no avisa: pinta con la de Windows, y así salió
 *  publicado un vídeo (Segoe UI y Consolas en vez de Bricolage Grotesque e IBM Plex Mono). Se mira antes de exportar.
 * @param {any} doc @returns {Promise<string[]>} */
async function fuentesQueFaltan(doc) {
  if (!document.fonts) return [];
  const usadas = new Map();
  for (const L of doc?.layers || []) if ((L.type === 'text' || L.type === 'subtitulos') && !L.hidden && L.font) usadas.set(`${L.weight || FONT_W[L.font] || 700} 60px "${L.font}"`, L.font);
  const faltan = new Set();
  await Promise.all([...usadas].map(async ([css, f]) => { let ok = false; try { ok = (await document.fonts.load(css, 'Añ1')).length > 0; } catch (e) { /* no ha cargado */ } if (!ok) faltan.add(f); }));
  return [...faltan];
}

export { fuentesQueFaltan, FONT_W, FONT_WEIGHTS, FONT_LIST, fontCss, setFont, spacing, fitFont, fontsReady };

/* ---------- vínculo entre capas de vídeo y de audio (como en DaVinci) ----------
   Un vídeo con sonido son dos capas: la de vídeo (con `silent: true`: no suena por su cuenta) y una de audio con el mismo medio y el mismo
   tramo. Las dos llevan el mismo `link` (un id): mover, recortar, cortar o borrar una afecta a la otra. `link` y `silent` son opcionales:
   una capa de vídeo sin ellos (un proyecto de antes) suena por sí misma, igual que siempre. */

/** las otras capas que comparten el vínculo de L (vacío si no tiene) */
const linkMates = (layers, L) => (L && L.link ? layers.filter(o => o !== L && o.link === L.link) : []);

/** las capas dadas y todas las que están vinculadas a alguna de ellas, sin repetir y en el orden de la lista */
const withLinked = (layers, ls) => { const links = new Set(ls.map(L => L.link).filter(Boolean)); return layers.filter(L => ls.includes(L) || (L.link && links.has(L.link))); };

/** deja los vínculos en orden: solo valen entre capas de vídeo o audio y con al menos dos capas; el resto de vínculos se quita.
 *  Devuelve si ha cambiado algo. */
function cleanLinks(layers) {
  const count = new Map(); let changed = false;
  for (const L of layers) if (L.link) { if (L.type === 'video' || L.type === 'audio') count.set(L.link, (count.get(L.link) || 0) + 1); }
  for (const L of layers) if (L.link && !(count.get(L.link) >= 2 && (L.type === 'video' || L.type === 'audio'))) { delete L.link; changed = true; }
  return changed;
}

/** el vídeo suena por su cuenta (con su volumen, salvo que esté en silencio): sin `silent`, como en los proyectos de antes */
const ownSound = L => L.type === 'video' && !L.silent;

export { linkMates, withLinked, cleanLinks, ownSound };

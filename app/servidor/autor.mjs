// Cómo se llama quien usa la app. En lo que se le dice a Claude va {{autor}}, y aquí se cambia por su nombre (el de «Ajustes»); sin nombre, «el usuario».
let autor = '';
export function ponAutor(n) { autor = String(n || '').trim(); }
/** el nombre, puesto en un texto o en todos los textos que haya dentro de un objeto */
export function conAutor(x) {
  if (typeof x === 'string') {
    if (!x.includes('{{autor}}')) return x; if (autor) return x.replaceAll('{{autor}}', autor);
    return x.replace(/\b([dD])e \{\{autor\}\}/g, '$1el usuario').replace(/\b([aA]) \{\{autor\}\}/g, '$1l usuario').replace(/(^|[.!?:»\n]\s*)\{\{autor\}\}/g, '$1El usuario').replaceAll('{{autor}}', 'el usuario');
  }
  if (Array.isArray(x)) return x.map(conAutor);
  return x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, conAutor(v)])) : x;
}

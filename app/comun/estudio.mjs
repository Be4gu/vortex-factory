// Los estudios: vídeos de YouTube de otros canales de los que Claude saca cómo están montados (.scratch/estudios/spec.md).
// Lo usan el servidor y la pantalla, para que los dos digan lo mismo.

export const MAX_VIDEOS = 5;
/** los vídeos de YouTube que hay en un texto, por su código y sin repetir */
export const enlaces = t => [...new Set([...String(t || '').matchAll(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s#"<>]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/gi)].map(m => m[1]))];

/** un vídeo del usuario con su línea de tiempo de DaVinci, escrito en el encargo; y al revés */
export const lineaMio = v => `- ${v.video} (proyecto «${v.proyecto}», línea «${v.linea}»)`;
export const mios = t => [...String(t || '').replace(/\r/g, '').matchAll(/^- (.+?) \(proyecto «(.+?)», línea «(.+?)»\)[ ]*$/gm)].map(([, video, proyecto, linea]) => ({ video, proyecto, linea }));

/** los apartados de la nota que luego usa la pizarra. Se pueden cambiar a mano; lo que no puede cambiar es el título */
export const APARTADOS = { largos: 'Para mis vídeos largos', shorts: 'Para mis shorts', grabar: 'Al grabar' };
/** el texto de un apartado «## Título», hasta el siguiente */
export function apartado(texto, titulo) {
  const l = String(texto).replace(/\r/g, '').split('\n'), i = l.findIndex(x => /^##\s/.test(x) && x.replace(/^##\s+/, '').trim().toLowerCase() === titulo.toLowerCase()); if (i < 0) return '';
  const f = l.findIndex((x, k) => k > i && /^#{1,2}\s/.test(x)); return l.slice(i + 1, f < 0 ? undefined : f).join('\n').trim();
}

// Lo que une la pizarra con Beagu Studio: cómo se llama lo grabado, qué recetas usa y qué toca hacer con cada vídeo.
// Lo usan el servidor y la pantalla, para que los dos digan lo mismo.

/** lo grabado hace de nota, aunque no está en Obsidian: «beagu:2026-11 Vuelta a la montaña» */
const PREFIJO = 'beagu:';
export const esGrabado = nota => typeof nota === 'string' && nota.startsWith(PREFIJO);
export const rutaGrabado = video => PREFIJO + video;
export const videoGrabado = nota => nota.slice(PREFIJO.length);

/** las recetas que crea la pizarra la primera vez que hacen falta; el repaso y el guion de montaje se reconocen por la suya */
export const RECETAS = { repaso: 'Qué tengo y qué me falta', montaje: 'Guion de montaje', grabado: 'Shorts de lo ya grabado', corto: 'Cómo monto los shorts', estudio: 'Aprender de otros vídeos', mios: 'Aprender de mis vídeos' };

/** las generales, para quien empieza: se crean al poner un canal nuevo y luego son suyas. Si ya tiene una con ese nombre, vale la suya */
export const GENERALES = { guion: 'Guion a mi manera', revision: 'Espectador impaciente', short: 'Guion de short', ideas: 'Ideas de shorts', datos: 'Ideas desde mis datos' };

/** hasta cuántos segundos se ha probado la exportación de Beagu Studio a MP4. Junta el vídeo entero en la memoria, así que con uno muy largo puede fallar */
export const TOPE_EXPORTA = 1200;
export const minutos = s => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const cuantos = (n, uno, varios) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** Por dónde va un vídeo en Beagu Studio. `v`: el vídeo de la lista, con lo que se ha leído en `beagu`. -> { paso, texto } o null si no hay nada que decir */
export function fase(v) {
  const b = v?.beagu; if (!b || v.estado === 'publicado') return null;
  if (b.fallo) return v.estado === 'idea' || v.estado === 'guion' ? null : { paso: 'fallo', texto: 'No consigo leer lo grabado. La pizarra funciona igual.' };
  const f = b.final;
  if (f) return !f.revisado ? { paso: 'revisar', texto: 'Ya hay un vídeo final, sin revisar. En Brutos, pulsa «Revisar el final».' }
    : f.arreglar ? { paso: 'arreglar', texto: `Vídeo final revisado: ${cuantos(f.arreglar, 'cosa que arreglar', 'cosas que arreglar')}${f.mirar ? ` y ${f.mirar} que mirar` : ''}.` }
      : { paso: 'publicar', texto: 'Vídeo final revisado y sin nada que arreglar. Toca publicarlo.' };
  if (!b.ficha) return b.brutos ? { paso: 'separar', texto: `Hay ${cuantos(b.brutos, 'bruto', 'brutos')} sin separar. En Brutos, pulsa «Separar los brutos».` }
    : v.estado === 'grabado' ? { paso: 'subcarpetas', texto: 'Los brutos están dentro de subcarpetas. Aquí solo se ven los que están sueltos en «01 Brutos».' } : null;
  const nuevos = b.brutos - b.clips, hay = `${cuantos(b.clips, 'bruto', 'brutos')}, ${minutos(b.dur)}`;
  if (nuevos > 0) return { paso: 'nuevos', texto: `Hay ${cuantos(nuevos, 'bruto nuevo', 'brutos nuevos')} sin separar. En Brutos, pulsa «Buscar vídeos nuevos».` };
  if (b.leido && !b.hayVoz && b.sinEscuchar) return { paso: 'escuchar', texto: `${hay}. Falta escucharlos para saber qué dices. En Brutos, pulsa «Escucharlos ahora».` };
  if (b.montaje) return b.montaje.elegido ? { paso: 'montar', texto: `Guion de montaje listo, con el gancho «${b.montaje.elegido}». En Brutos, pulsa «Montar en DaVinci».` }
    : { paso: 'elegir', texto: 'El guion de montaje está en Brutos. Móntalo aquí para verlo, o elige allí el gancho.' };
  if (!b.leido) return { paso: 'leyendo', texto: `${hay}. Leyendo lo que has grabado…` };
  return { paso: 'listo', texto: `${hay}. Ya sé lo que has grabado${b.sinEscuchar ? `, menos ${cuantos(b.sinEscuchar, 'bruto sin escuchar', 'brutos sin escuchar')}` : ''}.` };
}

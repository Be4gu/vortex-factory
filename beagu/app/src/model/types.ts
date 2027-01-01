// Tipos del modelo de Beagu Studio: capas y documentos.
// Los módulos .js los usan con JSDoc: /** @typedef {import('../model/types').Layer} Layer */

export type ShadowProps = {
  shadow?: boolean;
  shadowColor?: string;
  shadowA?: number;
  shadowBlur?: number;
  shadowX?: number;
  shadowY?: number;
};

/** Tiempos y animación de una capa del lienzo libre (solo en motion). */
export type MotionTiming = {
  start: number;
  end: number;
  inAnim: string;
  inDur: number;
  outAnim: string;
  outDur: number;
  idle: string;
  inEase?: string;
  outEase?: string;
  inAmt?: number;
  outAmt?: number;
};

/** Fotograma clave: valor v en el instante t (s de la escena); ease = curva hasta la clave siguiente. */
export type Key = { t: number; v: number; ease?: 'suave' | 'linear' | 'expo' | 'back' | 'hold' | 'bezier'; bz?: [number, number, number, number] };
export type KeyProp = 'x' | 'y' | 'rot' | 'scale' | 'opacity';

type LayerBase = ShadowProps & Partial<MotionTiming> & {
  id: string;
  name?: string;
  x: number;
  y: number;
  rot?: number;
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;
  blend?: GlobalCompositeOperation | 'normal';
  /** grupo (marca compartida por las capas que se seleccionan y mueven juntas) */
  group?: string;
  /** motion: escala que multiplica el tamaño (con o sin fotogramas clave) */
  scale?: number;
  /** motion: fotogramas clave por propiedad */
  keys?: Partial<Record<KeyProp, Key[]>>;
  /** motion: desenfoque de movimiento al exportar */
  mblur?: boolean;
  /** motion: id de la pista (doc.tracks) donde está este clip; los clips de una misma pista no se solapan */
  track?: string;
  /** máscara: la capa solo se ve dentro (alpha) o fuera (inverse) de la de debajo, que deja de pintarse sola */
  matte?: 'alpha' | 'inverse';
};

export type TextLayer = LayerBase & {
  type: 'text';
  text: string;
  font: string;
  size: number;
  fill: string;
  fill2?: string;
  grad?: boolean;
  stroke?: string;
  strokeW?: number;
  upper?: boolean;
  italic?: boolean;
  lh?: number;
  align?: 'center' | 'left' | 'right';
  spacing?: number;
  box?: boolean;
  boxColor?: string;
  boxPad?: number;
  boxRadius?: number;
  // texto por trozos y palabra resaltada (solo motion)
  split?: '' | 'letter' | 'word' | 'line';
  splitDelay?: number;
  hlWord?: string;
  hlColor?: string;
  hlAt?: number;
  hlStyle?: 'color' | 'box';
  hlDur?: number;
  /** posición (0, 1, 2…) de la palabra resaltada, en lugar de buscarla por su texto (la usan los subtítulos) */
  hlIdx?: number;
  // contador (solo motion)
  counter?: boolean;
  cfmt?: 'num' | 'time';
  cease?: 'out' | 'inout' | 'linear';
  cfrom?: number;
  cto?: number;
  cdur?: number;
  cdelay?: number;
  cdec?: number;
};

export type ShapeName = 'rect' | 'circle' | 'ring' | 'arrow' | 'curve' | 'underline' | 'burst' | 'badge';

export type ShapeLayer = LayerBase & {
  type: 'shape';
  shape: ShapeName;
  w: number;
  h: number;
  fill: string;
  fill2?: string;
  grad?: boolean;
  fade?: boolean;
  stroke?: string;
  strokeW?: number;
  radius?: number;
};

export type StickerLayer = LayerBase & {
  type: 'sticker';
  size: number;
  fill?: string;
  icon?: string;
  /** solo en proyectos antiguos: la app ya no crea stickers con emoji */
  emoji?: string;
};

export type ImageLayer = LayerBase & {
  type: 'image';
  /** id en el registro de imágenes; null = hueco para foto */
  src: string | null;
  /** id de la foto original cuando la actual es un recorte */
  cutFrom?: string | null;
  w: number;
  /** proporción alto/ancho del hueco mientras no hay foto */
  ph?: number;
  hint?: string;
  // marco: la foto se recorta a w×fh y se encuadra con zoom/ox/oy
  frame?: boolean;
  fh?: number;
  zoom?: number;
  ox?: number;
  oy?: number;
  // recorte con contorno
  outline?: boolean;
  outlineColor?: string;
  outlineW?: number;
  flip?: boolean;
  /** contorno doble (recortes): el de fuera */
  outline2W?: number;
  outline2Color?: string;
  /** halo de color alrededor (rim light) */
  glow?: boolean;
  glowColor?: string;
  glowSize?: number;
  /** «look» de color y viñeta */
  look?: '' | 'calido' | 'frio' | 'contraste' | 'cine' | 'bn';
  vignette?: number;
  bright?: number;
  contrast?: number;
  sat?: number;
};

/** Vídeo del proyecto (solo motion): se pinta como una foto con el fotograma de su instante.
 *  Suena el segundo `from + (t - start)` del archivo. */
export type VideoLayer = Omit<ImageLayer, 'type' | 'src'> & {
  type: 'video';
  /** id del medio (archivo en IndexedDB) */
  src: string;
  /** nombre del archivo, para la lista de capas */
  file?: string;
  /** proporción alto/ancho del vídeo */
  ph: number;
  /** segundo del archivo que se ve cuando la capa aparece */
  from: number;
  vol?: number;
  muted?: boolean;
  /** el vídeo no suena por su cuenta: su sonido va en la capa de audio vinculada (sin esto, suena como siempre) */
  silent?: boolean;
  /** shorts S3: copia del mismo vídeo detrás, a pantalla completa, desenfocada y oscurecida */
  fondoBorroso?: boolean;
  /** shorts S3: rectángulos [x, y, w, h] (0–1 del plano original) que se desenfocan */
  tapar?: [number, number, number, number][];
  /** id que comparten el vídeo y su audio: se mueven, recortan, cortan y borran juntos */
  link?: string;
};

/** Audio en la línea de tiempo (solo motion): no se pinta; suena entre start y end desde el segundo `from` del archivo. */
export type AudioLayer = LayerBase & {
  type: 'audio';
  src: string;
  file?: string;
  from: number;
  vol?: number;
  muted?: boolean;
  /** id que comparten el audio y su vídeo (ver VideoLayer.link) */
  link?: string;
};

export type FasesItem = {
  label: string;
  name: string;
  detail: string;
  color: string;
  shape: string;
  icon: string;
  start: number;
};

export type FasesLayer = LayerBase & {
  type: 'fases';
  font: string;
  title: string;
  subtitle: string;
  showTitle: boolean;
  highlightLast: boolean;
  orbit: boolean;
  speed: number;
  hold: number;
  outro: boolean;
  phases: FasesItem[];
};

export type TablaRow = {
  name: string;
  a: number;
  b: number;
  pct: number;
  start: number;
};

export type TablaLayer = LayerBase & {
  type: 'tabla';
  font: string;
  title: string;
  subtitle: string;
  colA: string;
  colB: string;
  colorA: string;
  colorB: string;
  colorOk: string;
  colorBad: string;
  unit: string;
  threshold: number;
  focus: boolean;
  summary: boolean;
  hold: number;
  outro: boolean;
  rows: TablaRow[];
};

/** Una palabra de una frase de subtítulos; tiempos en segundos desde el principio de la capa. */
export type SubtitleWord = { texto: string; desde: number; hasta: number };
/** Una frase de subtítulos: se ve entre desde y hasta (nada en los silencios) con la palabra que suena resaltada. */
export type SubtitleCue = { desde: number; hasta: number; texto: string; palabras: SubtitleWord[]; /** «Subtitular pista»: de qué palabra del medio sale la frase */ ref?: string; /** el texto que puso la transcripción (si `texto` es otro, lo corrigió el usuario) */ auto?: string };

/** Todos los subtítulos de un vídeo en UNA sola capa. Se estila como un texto (tipografía, tamaño, colores, caja, sombra). */
export type SubtitulosLayer = LayerBase & {
  type: 'subtitulos';
  cues: SubtitleCue[];
  /** tramos con voz [desde, hasta] (de Whisper), para «Ajustar a la voz»; mismos segundos que las frases */
  voz?: [number, number][];
  /** «Subtitular pista»: la pista (id y nombre) de cuyos clips salen las frases */
  fuente?: { pista: string; nombre?: string };
  font: string;
  size: number;
  fill: string;
  fill2?: string;
  grad?: boolean;
  stroke?: string;
  strokeW?: number;
  upper?: boolean;
  italic?: boolean;
  lh?: number;
  align?: 'center' | 'left' | 'right';
  spacing?: number;
  box?: boolean;
  boxColor?: string;
  boxPad?: number;
  boxRadius?: number;
  /** ancho a partir del cual una frase se parte en líneas (px del lienzo); 0 = una línea */
  wrapW?: number;
  hlStyle?: 'color' | 'box' | 'none';
  hlColor?: string;
};

export type Layer = SubtitulosLayer | TextLayer | ShapeLayer | StickerLayer | ImageLayer | VideoLayer | AudioLayer | FasesLayer | TablaLayer;

/** Medio importado en el proyecto (panel «Medios»): el archivo va en IndexedDB con ese id. */
/** `file`: ruta en la carpeta medios/ del servidor de Node (los vídeos y audios importados con él; las fotos y el resto, en el navegador) */
export type MediaItem = { id: string; kind: 'image' | 'video' | 'audio'; name: string; w?: number; h?: number; dur?: number; file?: string; canal?: 'L' | 'R'; par?: string };

/** Transcripción guardada (Fase I.1): un recurso del panel «Medios» que cuelga de un medio. `archivo`: el .json en medios/transcripciones/; `id`: su clave. */
export type Transcripcion = { id: string; medio: string; archivo: string; desde: number; dur: number; palabras: number; frases: number; idioma?: string };

/** Miniatura (1280×720). */
export type ThumbDoc = {
  bgType: 'color' | 'gradient';
  bg1: string;
  bg2: string;
  bgAngle: number;
  showSafe: boolean;
  showGrid: boolean;
  outSize: '1280' | '1920';
  file: string;
  layers: Layer[];
};

/** Animación del lienzo libre (1920×1080 o el formato de `aspect`). */
/** Pista de la línea de tiempo del Lienzo libre: V1…Vn (vídeo y gráficos; Vn dibuja encima) y A1…An (audio). */
export type Track = { id: string; kind: 'video' | 'audio'; name: string; hidden?: boolean; locked?: boolean; muted?: boolean };

export type MotionDoc = {
  /** relación de aspecto; sin ella, 16:9 */
  aspect?: '16:9' | '9:16' | '1:1' | '4:5';
  /** salida en 4K (el lado corto mide 2160); sin ella, el tamaño del lienzo */
  outRes?: '4k';
  /** ver las zonas que tapa el móvil (formatos verticales); sin ella, sí */
  showSafe?: boolean;
  bg: string;
  dim: number;
  bgColor: string;
  dur: number;
  fps: number;
  file: string;
  pngWithBg?: boolean;
  /** marcas de la línea de tiempo (tecla M) */
  markers?: { t: number; name: string; beat?: boolean }[];
  /** audio de referencia (archivo guardado en IndexedDB con ese id) */
  audio?: { id: string; name: string; offset: number; vol: number; inExport?: boolean };
  /** medios importados (fotos, vídeos y audios) */
  media?: MediaItem[];
  /** transcripciones guardadas de los medios (recursos del panel «Medios») */
  transcripciones?: Transcripcion[];
  /** pistas, primero las de vídeo (V1 abajo) y luego las de audio (A1…); sin ellas (proyectos de antes) se crean al abrir */
  tracks?: Track[];
  layers: Layer[];
};

export type SceneDoc = ThumbDoc | MotionDoc;

/** Registro de un proyecto en IndexedDB. */
export type ProjectRecord = {
  id: string;
  schemaVersion: 1;
  kind: 'thumb' | 'motion';
  name: string;
  updated: number;
  doc: SceneDoc;
  /** vista previa en JPEG (data URL) */
  thumb: string;
};

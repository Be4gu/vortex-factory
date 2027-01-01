/* Empaquetador WebM mínimo para VP9 con transparencia (F.3).
   Chrome no sabe codificar VP9 con alfa («Alpha encoding is not currently supported»), así que el color y el alfa se
   codifican por separado, cada uno con un VideoEncoder normal, y aquí se juntan como lo hace ffmpeg con yuva420p:
   el fotograma de color va en el Block y el de alfa (una imagen en grises, también VP9) en un BlockAdditional con
   BlockAddID 1; la pista lleva AlphaMode = 1. DaVinci, Premiere, ffmpeg y los navegadores lo leen así.
   Todo en memoria (como mp4-muxer con fastStart: 'in-memory'); sin dependencias. */

const TEXT = new TextEncoder();
const idBytes = id => { const b = []; for (let v = id; v > 0; v = Math.floor(v / 256)) b.unshift(v % 256); return Uint8Array.from(b); };
/* tamaño de un elemento EBML: el menor número de bytes que lo cabe (la marca de longitud va en el primer byte) */
function sizeBytes(n) {
  let len = 1; while (n >= 2 ** (7 * len) - 1) len++;
  const out = new Uint8Array(len); let v = n;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 1 << (8 - len);
  return out;
}
function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** elemento = id + tamaño + contenido */
const el = (id, ...parts) => { const body = concat(parts); return concat([idBytes(id), sizeBytes(body.length), body]); };
function uintBytes(v, fixed = 0) {
  const b = []; let x = v; while (x > 0) { b.unshift(x % 256); x = Math.floor(x / 256); }
  while (b.length < Math.max(1, fixed)) b.unshift(0);
  return Uint8Array.from(b);
}
const uint = (id, v, fixed = 0) => el(id, uintBytes(v, fixed));
const sint16 = (id, v) => el(id, Uint8Array.from([(v >> 8) & 255, v & 255]));
const f64 = (id, v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return el(id, b); };
const str = (id, s) => el(id, TEXT.encode(s));

const ID = {
  EBML: 0x1A45DFA3, Version: 0x4286, ReadVersion: 0x42F7, MaxIdLen: 0x42F2, MaxSizeLen: 0x42F3, DocType: 0x4282, DocTypeVersion: 0x4287, DocTypeReadVersion: 0x4285,
  Segment: 0x18538067, Info: 0x1549A966, TimecodeScale: 0x2AD7B1, Duration: 0x4489, Muxing: 0x4D80, Writing: 0x5741,
  Tracks: 0x1654AE6B, TrackEntry: 0xAE, TrackNumber: 0xD7, TrackUID: 0x73C5, TrackType: 0x83, FlagLacing: 0x9C, DefaultDuration: 0x23E383, CodecID: 0x86,
  Video: 0xE0, PixelWidth: 0xB0, PixelHeight: 0xBA, AlphaMode: 0x53C0,
  Cluster: 0x1F43B675, Timecode: 0xE7, BlockGroup: 0xA0, Block: 0xA1, BlockDuration: 0x9B, ReferenceBlock: 0xFB, BlockAdditions: 0x75A1, BlockMore: 0xA6, BlockAddID: 0xEE, BlockAdditional: 0xA5,
  Cues: 0x1C53BB6B, CuePoint: 0xBB, CueTime: 0xB3, CueTrackPositions: 0xB7, CueTrack: 0xF7, CueClusterPosition: 0xF1,
};

class WebmMuxer {
  /** @param {{ width: number, height: number, frameRate: number, alpha?: boolean }} o */
  constructor({ width, height, frameRate, alpha = false }) {
    this.width = width; this.height = height; this.frameRate = frameRate; this.alpha = alpha;
    /** @type {{ ms: number, key: boolean, data: Uint8Array, alpha: Uint8Array | null }[]} */ this.frames = [];
  }
  /** @param {Uint8Array} data fotograma VP9 de color; @param {boolean} key  @param {number} us instante en microsegundos; @param {Uint8Array | null} alphaData fotograma VP9 del alfa */
  addFrame(data, key, us, alphaData = null) {
    if (this.alpha && !alphaData) throw new Error('Falta el fotograma de alfa.');
    this.frames.push({ ms: Math.round(us / 1000), key, data, alpha: this.alpha ? alphaData : null });
  }
  /** @returns {Uint8Array} el archivo .webm completo */
  finalize() {
    const fd = Math.max(1, Math.round(1000 / this.frameRate));
    const header = el(ID.EBML, uint(ID.Version, 1), uint(ID.ReadVersion, 1), uint(ID.MaxIdLen, 4), uint(ID.MaxSizeLen, 8), str(ID.DocType, 'webm'), uint(ID.DocTypeVersion, 4), uint(ID.DocTypeReadVersion, 2));
    const last = this.frames.length ? this.frames[this.frames.length - 1].ms + fd : 0;
    const info = el(ID.Info, uint(ID.TimecodeScale, 1000000), f64(ID.Duration, last), str(ID.Muxing, 'Beagu Studio'), str(ID.Writing, 'Beagu Studio'));
    const tracks = el(ID.Tracks, el(ID.TrackEntry, uint(ID.TrackNumber, 1), uint(ID.TrackUID, 1), uint(ID.TrackType, 1), uint(ID.FlagLacing, 0),
      uint(ID.DefaultDuration, Math.round(1e9 / this.frameRate)), str(ID.CodecID, 'V_VP9'),
      el(ID.Video, uint(ID.PixelWidth, this.width), uint(ID.PixelHeight, this.height), ...(this.alpha ? [uint(ID.AlphaMode, 1)] : []))));
    // clusters: uno por fotograma clave (el tiempo relativo de un bloque cabe en 16 bits con signo)
    /** @type {{ ms: number, bytes: Uint8Array }[]} */ const clusters = [];
    let cur = null;
    const flush = () => { if (cur) clusters.push({ ms: cur.ms, bytes: el(ID.Cluster, uint(ID.Timecode, cur.ms), ...cur.blocks) }); cur = null; };
    for (const f of this.frames) {
      if (!cur || f.key || f.ms - cur.ms > 30000) { flush(); cur = { ms: f.ms, blocks: [] }; }
      const block = concat([Uint8Array.from([0x81, ((f.ms - cur.ms) >> 8) & 255, (f.ms - cur.ms) & 255, 0]), f.data]);
      cur.blocks.push(el(ID.BlockGroup, el(ID.Block, block), uint(ID.BlockDuration, fd),
        ...(f.key ? [] : [sint16(ID.ReferenceBlock, -fd)]), // sin ReferenceBlock, el bloque es un fotograma clave
        ...(f.alpha ? [el(ID.BlockAdditions, el(ID.BlockMore, uint(ID.BlockAddID, 1), el(ID.BlockAdditional, f.alpha)))] : [])));
    }
    flush();
    // índice (para saltar en el vídeo): delante de los clusters, con números de ancho fijo para saber su tamaño antes de conocer las posiciones
    const cues = pos => el(ID.Cues, ...clusters.map((c, i) => el(ID.CuePoint, uint(ID.CueTime, c.ms, 4), el(ID.CueTrackPositions, uint(ID.CueTrack, 1), uint(ID.CueClusterPosition, pos[i], 4)))));
    const base = info.length + tracks.length + cues(clusters.map(() => 0)).length;
    const pos = []; let o = base; for (const c of clusters) { pos.push(o); o += c.bytes.length; }
    const body = concat([info, tracks, cues(pos), ...clusters.map(c => c.bytes)]);
    return concat([header, idBytes(ID.Segment), sizeBytes(body.length), body]);
  }
}

export { WebmMuxer };

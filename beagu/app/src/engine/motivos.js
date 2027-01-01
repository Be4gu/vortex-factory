import { rgba } from '../core/base.js';

/* ============================================================
   MOTIVOS DE LA MARCA (kit de Mi canal): los dibujos de fondo del artefacto del kit, como formas del motor.
   Cada uno se dibuja centrado en (0, 0) con el tamaño w × h de la capa y el color de relleno (L.fill) de la capa.
   - ruta-track: la ruta discontinua con su punto de salida y su meta (viewBox 200 × 120, «contain»): detrás de la portada y de las partes
   - perfil-mini: el perfil de montaña pequeño del panel «lugar» (viewBox 100 × 20 estirado a la capa; grosor = strokeW)
   - cumbre: el triangulito de cumbre
   - piquito: el piquito de un bocadillo de chat (triángulo rectángulo con el cateto largo a la izquierda: arriba-izquierda, arriba-derecha y abajo-izquierda); kit de Burbujas
   - linea-disc: la línea discontinua que separa las dos fotos de «antes / después» (a lo largo de su lado más largo)
   ============================================================ */
const RUTA = new Path2D('M8 104C46 108 38 52 86 58S150 96 192 16');
const PERFIL = [[0, 18], [12, 14], [20, 16], [32, 8], [42, 11], [55, 3], [66, 9], [78, 12], [90, 15], [100, 16]];

const MOTIVOS = {
  'ruta-track'(c, L, w, h) {
    const k = Math.min(w / 200, h / 120), col = L.fill || '#6FE7F2';
    c.save(); c.translate(-100 * k, -60 * k); c.scale(k, k);
    c.lineCap = 'round'; c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2.4;
    c.save(); c.globalAlpha *= .85; c.setLineDash([6, 5]); c.stroke(RUTA); c.restore();
    c.beginPath(); c.arc(8, 104, 4.5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(192, 16, 5.5, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(192, 16, 2, 0, Math.PI * 2); c.fill();
    c.restore();
  },
  'perfil-mini'(c, L, w, h) {
    c.save(); c.strokeStyle = rgba(L.fill || '#6FE7F2', .65); c.lineJoin = 'round'; c.lineWidth = L.strokeW || 2;
    c.beginPath(); PERFIL.forEach(([x, y], i) => { const px = -w / 2 + x / 100 * w, py = -h / 2 + y / 20 * h; i ? c.lineTo(px, py) : c.moveTo(px, py); });
    c.stroke(); c.restore();
  },
  cumbre(c, L, w, h) {
    c.fillStyle = L.fill || '#6FE7F2';
    c.beginPath(); c.moveTo(0, -h / 2); c.lineTo(w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.closePath(); c.fill();
  },
  piquito(c, L, w, h) {
    c.fillStyle = L.fill || '#F3EEFF';
    c.beginPath(); c.moveTo(-w / 2, -h / 2); c.lineTo(w / 2, -h / 2); c.lineTo(-w / 2, h / 2); c.closePath(); c.fill();
  },
  'linea-disc'(c, L, w, h) {
    const horiz = w >= h, len = horiz ? w : h, th = horiz ? h : w, dash = L.dash || th * 3, gap = L.gap ?? dash * .8;
    c.save(); c.strokeStyle = L.fill || '#6FE7F2'; c.lineWidth = th; c.lineCap = 'butt'; c.setLineDash([dash, gap]);
    c.beginPath();
    if (horiz) { c.moveTo(-len / 2, 0); c.lineTo(len / 2, 0); } else { c.moveTo(0, -len / 2); c.lineTo(0, len / 2); }
    c.stroke(); c.restore();
  },
};
const MOTIVO_LIST = Object.keys(MOTIVOS);

export { MOTIVOS, MOTIVO_LIST };

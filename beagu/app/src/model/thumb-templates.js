import { FUENTE_TITULOS, kit } from './marca.js';
import { tFrame, tPhoto, tShape, tSticker, tText, thumbDoc } from './defaults.js';

/* ============================================================
   MINIATURAS: plantillas
   ============================================================ */

const THUMB_TEMPLATES = [
  { name: 'Antes y después', desc: 'Dos fotos enfrentadas y un título grande', build: () => thumbDoc([
    tFrame(320, 360, 640, 720, 'Foto de ANTES'),
    tFrame(960, 360, 640, 720, 'Foto de DESPUÉS'),
    tShape('rect', 640, 360, 12, 720, { fill: '#FFFFFF', radius: 0, shadow: true, shadowBlur: 24, shadowY: 0 }),
    tShape('rect', 640, 600, 1280, 260, { fill: '#000000', fade: true, radius: 0, opacity: .85 }),
    tText('ANTES', 165, 82, { font: FUENTE_TITULOS, size: 46, strokeW: 0, box: true, boxColor: kit().cianOscuro, boxPad: 14, boxRadius: 8, rot: -3, shadowBlur: 18, shadowX: 0, shadowY: 6, shadowA: .5 }),
    tText('DESPUÉS', 1095, 82, { font: FUENTE_TITULOS, size: 46, strokeW: 0, box: true, boxColor: '#1F9D55', boxPad: 14, boxRadius: 8, rot: 3, shadowBlur: 18, shadowX: 0, shadowY: 6, shadowA: .5 }),
    tShape('curve', 640, 300, 250, 150, { fill: kit().cianClaro, strokeW: 14, shadow: true, shadowBlur: 0, shadowX: 4, shadowY: 5, shadowA: .8 }),
    tText('DEL SOFÁ', 640, 560, { size: 92 }),
    tText('A LA MONTAÑA', 640, 662, { size: 118, fill: kit().cianClaro, strokeW: 10 }),
  ]) },
  { name: 'Foto y dato', desc: 'Tu foto recortada con un título y un dato', build: () => thumbDoc([
    tShape('circle', 930, 400, 640, 640, { fill: '#22D3C5', fill2: '#0B2A2F', grad: true, opacity: .45, shadow: true, shadowColor: '#22D3C5', shadowA: .9, shadowBlur: 80, shadowY: 0 }),
    tPhoto(930, 410, 560, 1.15, 'Tu foto: luego pulsa «Quitar fondo»'),
    tText('DÍA 2', 330, 300, { size: 230, fill: kit().cianClaro, strokeW: 12, rot: -4 }),
    tText('RETO DE 30 DÍAS', 330, 468, { font: FUENTE_TITULOS, size: 44, strokeW: 0, box: true, boxColor: kit().cianOscuro, boxPad: 14, boxRadius: 8, shadowBlur: 16, shadowX: 0, shadowY: 6, shadowA: .5 }),
    tSticker(150, 610, 130, { icon: 'bota', fill: '#22D3C5' }),
    tText('8 km', 360, 612, { size: 104, fill: '#3DDC84', strokeW: 9 }),
  ], { bgType: 'gradient', bg1: '#0E3B40', bg2: '#05080C', bgAngle: 120 }) },
  { name: 'Ruta de montaña', desc: 'Foto a pantalla completa y título abajo', build: () => thumbDoc([
    tFrame(640, 360, 1280, 720, 'Foto de la ruta'),
    tShape('rect', 640, 560, 1280, 320, { fill: '#000000', fade: true, radius: 0, opacity: .9 }),
    tShape('ring', 960, 290, 300, 210, { fill: '#FF2B2B', strokeW: 14, shadow: true, shadowBlur: 0, shadowX: 3, shadowY: 4, shadowA: .7 }),
    tSticker(110, 105, 120, { icon: 'montana', fill: '#1F7A4D' }),
    tText('RUTA FÁCIL', 360, 105, { font: FUENTE_TITULOS, size: 42, strokeW: 0, box: true, boxColor: '#1F7A4D', boxPad: 14, boxRadius: 40, shadowBlur: 16, shadowX: 0, shadowY: 6, shadowA: .5 }),
    tText('LLEGUÉ\nARRIBA', 420, 575, { size: 120, strokeW: 10, lh: .98 }),
  ]) },
  { name: 'Día de pesca', desc: 'Pregunta con gancho, icono y flecha', build: () => thumbDoc([
    tFrame(640, 360, 1280, 720, 'Foto del día de pesca'),
    tText('¿PICARÁ\nALGO?', 360, 220, { font: 'Luckiest Guy', size: 118, fill: '#FFE14D', fill2: '#FF4D1A', grad: true, stroke: '#2B0A00', strokeW: 9, rot: -4, lh: .95 }),
    tSticker(1140, 110, 150, { icon: 'pez', fill: '#0E6BA8' }),
    tShape('arrow', 800, 470, 260, 90, { fill: kit().cianClaro, rot: 25, stroke: '#000000', strokeW: 5, shadow: true }),
    tText('EN EL EMBALSE', 250, 650, { font: FUENTE_TITULOS, size: 46, strokeW: 0, box: true, boxColor: '#0E6BA8', boxPad: 14, boxRadius: 8, shadowBlur: 16, shadowX: 0, shadowY: 6, shadowA: .5 }),
  ]) },
  { name: 'Cara y texto', desc: 'Tu cara recortada con halo, y dos líneas de texto al lado', build: () => thumbDoc([
    tShape('circle', 900, 420, 720, 720, { fill: '#FF4D1A', fill2: '#2B0A00', grad: true, opacity: .35, shadow: true, shadowColor: '#FF4D1A', shadowA: .8, shadowBlur: 90, shadowY: 0 }),
    tPhoto(900, 430, 560, 1.15, 'Tu cara: luego pulsa «Quitar fondo»', { glow: true, glowColor: '#FFB020', glowSize: 50 }),
    tText('NO HAGAS\nESTO', 330, 300, { size: 150, fill: '#FFFFFF', strokeW: 12, lh: .95, rot: -3 }),
    tText('EN TU PRIMERA RUTA', 330, 505, { font: FUENTE_TITULOS, size: 46, strokeW: 0, box: true, boxColor: kit().cianOscuro, boxPad: 14, boxRadius: 8, shadowBlur: 16, shadowX: 0, shadowY: 6, shadowA: .5 }),
    tShape('arrow', 600, 600, 200, 80, { fill: kit().cianClaro, rot: -12, stroke: '#000000', strokeW: 5, shadow: true }),
  ], { bgType: 'gradient', bg1: '#1A0F0A', bg2: '#05080C', bgAngle: 135 }) },
  { name: 'Número grande', desc: 'Un dato enorme que se lee de lejos y la foto al lado', build: () => thumbDoc([
    tFrame(960, 360, 640, 720, 'Tu foto'),
    tShape('rect', 640, 360, 14, 720, { fill: kit().cianClaro, radius: 0 }),
    tText('10K', 320, 330, { size: 260, fill: '#3DDC84', strokeW: 14 }),
    tText('EN UN DÍA', 320, 510, { font: FUENTE_TITULOS, size: 52, strokeW: 0, box: true, boxColor: '#000000', boxPad: 16, boxRadius: 10 }),
    tText('DÍA 3', 320, 110, { font: 'Bebas Neue', size: 90, fill: kit().cianClaro, strokeW: 0 }),
  ], { bg1: '#0B1F14' }) },
  { name: 'Detalle señalado', desc: 'Foto entera, un círculo sobre lo importante y una flecha', build: () => thumbDoc([
    tFrame(640, 360, 1280, 720, 'Foto con el detalle'),
    tShape('ring', 820, 330, 280, 220, { fill: '#FF2B2B', strokeW: 14, shadow: true, shadowBlur: 0, shadowX: 3, shadowY: 4, shadowA: .7 }),
    tShape('curve', 470, 250, 260, 160, { fill: kit().cianClaro, strokeW: 14, rot: 10, shadow: true, shadowBlur: 0, shadowX: 4, shadowY: 5, shadowA: .8 }),
    tText('¿VES ESTO?', 300, 140, { size: 120, fill: kit().cianClaro, strokeW: 10, rot: -4 }),
    tShape('rect', 640, 640, 1280, 200, { fill: '#000000', fade: true, radius: 0, opacity: .8 }),
  ]) },
  { name: 'Top / lista', desc: 'Título de lista y tres puntos con icono', build: () => thumbDoc([
    tFrame(980, 360, 600, 720, 'Foto de fondo'),
    tShape('rect', 340, 360, 680, 720, { fill: '#0B2A2F', radius: 0, opacity: .95 }),
    tText('TOP 3', 340, 120, { size: 150, fill: kit().cianClaro, strokeW: 10 }),
    tSticker(110, 300, 100, { icon: 'bota', fill: '#22D3C5' }),
    tText('PASEO', 380, 300, { size: 70 }),
    tSticker(110, 440, 100, { icon: 'mancuerna', fill: '#FFB020' }),
    tText('FUERZA', 380, 440, { size: 70 }),
    tSticker(110, 580, 100, { icon: 'bici', fill: '#FF4D6D' }),
    tText('CARDIO', 380, 580, { size: 70 }),
  ]) },
  { name: 'Mal y bien', desc: 'Comparativa en dos mitades: lo que no y lo que sí', build: () => thumbDoc([
    tFrame(320, 420, 640, 600, 'Foto: lo que NO'),
    tFrame(960, 420, 640, 600, 'Foto: lo que SÍ'),
    tShape('rect', 320, 60, 640, 120, { fill: kit().cianOscuro, radius: 0 }),
    tShape('rect', 960, 60, 640, 120, { fill: '#1F9D55', radius: 0 }),
    tText('MAL', 320, 62, { size: 86, strokeW: 0, shadowX: 0, shadowY: 4, shadowBlur: 10, shadowA: .4 }),
    tText('BIEN', 960, 62, { size: 86, strokeW: 0, shadowX: 0, shadowY: 4, shadowBlur: 10, shadowA: .4 }),
    tShape('rect', 640, 420, 12, 600, { fill: '#FFFFFF', radius: 0 }),
  ]) },
  { name: 'En blanco', desc: 'Lienzo vacío con fondo oscuro', build: () => thumbDoc([]) },
];

export { THUMB_TEMPLATES };

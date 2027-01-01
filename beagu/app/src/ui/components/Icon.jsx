import { Captions, ChartColumn, Check, ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Diamond, Eye, Film, Folder, EyeOff, Image, LayoutTemplate, Link2, Lock, LockOpen, Minus, Music, Pause, Play, Plus, Redo2, RotateCcw, Shapes, Sticker, TriangleAlert, Type, Undo2, Upload, X } from 'lucide-preact';

/* Una sola familia de iconos (Lucide, trazo uniforme) para toda la app (M6).
   Los iconos son decorativos: el nombre accesible lo pone el botón (texto o aria-label). */
const ICONS = {
  plus: Plus, minus: Minus, undo: Undo2, redo: Redo2, close: X, check: Check,
  play: Play, pause: Pause, restart: RotateCcw, chevron: ChevronDown, prev: ChevronLeft, next: ChevronRight, key: Diamond, folder: Folder,
  link: Link2, eye: Eye, eyeOff: EyeOff, lock: Lock, unlock: LockOpen,
  text: Type, image: Image, shape: Shapes, sticker: Sticker, video: Film, audio: Music, fases: ChartColumn, tabla: ChartColumn, subtitulos: Captions,
  alert: TriangleAlert, captions: Captions, upload: Upload, template: LayoutTemplate, chart: ChartColumn, clapper: Clapperboard,
};

/** @param {{ name: keyof typeof ICONS, size?: number }} props */
function Icon({ name, size = 16 }) {
  const C = ICONS[name];
  return <C size={size} strokeWidth={2} aria-hidden="true" focusable="false" class="ico" />;
}

export { Icon, ICONS };

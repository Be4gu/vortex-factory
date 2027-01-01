// Qué programas hay en el ordenador donde se pasan las pruebas: las que necesitan uno que no está se saltan.
const hayFfmpeg = () => { try { require('../../servidor/ffmpeg.cjs').findFfmpeg(); return true; } catch (e) { return false; } };
module.exports = { hayFfmpeg, SIN_FFMPEG: 'Hace falta ffmpeg' };

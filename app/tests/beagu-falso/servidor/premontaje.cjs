exports.sondear = async file => ({ file, nombre: require('node:path').basename(file), dur: 30, fps: 30, w: 320, h: 180, audio: { canales: 1 } });

const path = require('node:path');
/* Lo justo de servidor/davinci.cjs para que la pizarra pueda preparar el montaje; el de verdad se prueba en davinci-monta.spec.mjs */
exports.SCRIPT = 'Beagu Studio.lua'; exports.carpetaScripts = () => process.env.BEAGU_DAVINCI_SCRIPTS || null; exports.carasDe = async () => new Map(); exports.lua = v => JSON.stringify(v);
exports.planear = (tramos, infos, { titulo }) => { const fps = 30000 / 1001, v1 = []; let en = 0; for (const t of tramos) for (const [a, b] of t.trozos) { const c = { info: infos.get(t.clip), src: Math.round(a * fps), dur: Math.round((b - a) * fps), en }; v1.push(c); en += c.dur; } return { titulo, fps, v1, v2: tramos.flatMap(t => t.encima || []), trans: [], rotulos: tramos.filter(t => t.rotulo).map(t => ({ texto: t.rotulo })), marcas: tramos.filter(t => t.bloque).map(t => t.bloque), avisos: [] }; };
exports.otio = p => JSON.stringify({ titulo: p.titulo, v1: p.v1.map(c => [path.basename(c.info.file), c.en, c.dur]), marcas: p.marcas });
exports.script = (p, otio) => `local D = ${JSON.stringify({ otio, rotulos: p.rotulos })}\n\nlocal function montar()\n  tl:SetCurrentTimecode(tl:GetStartTimecode())\nend\n`;

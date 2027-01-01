import { kit } from '../../model/marca.js';

/* ============================================================
   EDITOR DE CAPAS (compartido por Miniaturas y Motion libre)
   ============================================================ */
/* Los estilos rápidos salen del kit de marca (marca.js) y se calculan al abrirse el panel: cambiar un color en «Kit de marca» cambia estos estilos */
const textStyles = () => {
  const K = kit(), F = K.titulos, S = (x, y, b, a) => ({ shadow: true, shadowColor: '#000000', shadowA: a, shadowBlur: b, shadowX: x, shadowY: y });
  return [
    { name: 'Cian claro', p: { font: F, fill: K.cianClaro, grad: false, stroke: '#000000', strokeW: 9, ...S(6, 8, 0, .7), box: false, upper: true } },
    { name: 'Blanco con borde', p: { font: F, fill: K.blanco, grad: false, stroke: '#000000', strokeW: 9, ...S(0, 6, 18, .6), box: false, upper: true } },
    { name: 'Caja cian', p: { font: F, fill: K.textoCaja, grad: false, strokeW: 0, ...S(0, 8, 20, .5), box: true, boxColor: K.cianOscuro, boxPad: 18, boxRadius: 10, upper: true } },
    { name: 'Marca suave', p: { font: F, weight: 700, fill: K.blanco, grad: false, strokeW: 0, ...S(0, 3, 24, .6), box: false, upper: false } },
    { name: 'Neón cian', p: { font: 'Bebas Neue', fill: K.papel, grad: false, stroke: K.cianClaro, strokeW: 3, ...S(0, 0, 34, 1), shadowColor: K.cianClaro, box: false, upper: true } },
    { name: 'Panel de mapa', p: { font: F, fill: K.tinta, grad: false, strokeW: 0, ...S(0, 6, 16, .45), box: true, boxColor: K.papel, boxPad: 16, boxRadius: 14, upper: false } },
  ];
};
export { textStyles };

const TPL_DEFAULTS = {
  fases: {
    bg: 'montana', dim: .1, bgColor: '#12232B', font: 'Poppins',
    title: 'TÍTULO', subtitle: 'Las 3 fases de un proceso', showTitle: true, highlightLast: true,
    orbit: true, speed: 1, hold: 4, outro: true, fps: 30, file: '',
    phases: [
      { label: 'FASE 01', name: 'PREPARAR', detail: 'Semana 1', color: '#22D3C5', shape: 'esfera', icon: 'bota', start: 1.0 },
      { label: 'FASE 02', name: 'AVANZAR', detail: 'Semanas 2 a 4', color: '#FFB020', shape: 'esfera', icon: 'mancuerna', start: 1.75 },
      { label: 'FASE 03', name: 'LLEGAR', detail: 'Últimas 2 semanas', color: '#FF4D6D', shape: 'esfera', icon: 'rayo', start: 2.5 },
    ],
  },
  tabla: {
    bg: 'topo', dim: .15, bgColor: '#12232B', font: 'Poppins',
    title: 'COMPARATIVA', subtitle: 'Dos medidas, frente a frente',
    colA: 'A', colB: 'B', colorA: '#B9C6CF', colorB: '#F5A524', colorOk: '#3DDC84', colorBad: '#FF5A5F',
    unit: 'N', threshold: 80, focus: true, summary: true, hold: 3, outro: true, fps: 30, file: '',
    rows: [
      { name: 'Dato 1', a: 100, b: 95, pct: 95, start: 1.2 },
      { name: 'Dato 2', a: 100, b: 73, pct: 73, start: 4.2 },
      { name: 'Dato 3', a: 100, b: 82, pct: 82, start: 7.2 },
      { name: 'Dato 4', a: 100, b: 99, pct: 99, start: 10.2 },
      { name: 'Dato 5', a: 100, b: 77, pct: 77, start: 13.2 },
      { name: 'Dato 6', a: 100, b: 79, pct: 79, start: 16.2 },
    ],
  },
};

export { TPL_DEFAULTS };

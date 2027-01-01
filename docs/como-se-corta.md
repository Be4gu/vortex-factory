# Cómo se transcribe y dónde se corta

El camino desde que se graba una frase hasta que sale en un vídeo.

| Paso | Quién | Qué hace | Archivo |
| --- | --- | --- | --- |
| 1. Oír | Whisper | escribe lo que se dice y en qué segundo va cada palabra | `beagu/app/servidor/whisper.cjs` |
| 2. Limpiar | el editor | marca lo que se inventa Whisper, las tomas falsas y las muletillas | `alucinaciones.cjs` y `tomas.cjs`, allí |
| 3. Marcar las pausas | la pizarra | pone un ‖ donde hay un silencio de verdad | `app/servidor/voz.mjs` y `beagu.mjs` |
| 4. Elegir | Claude | elige frases leyendo el texto y mirando un fotograma de cada plano. No oye nada | `app/servidor/charla.mjs` y `montados.mjs` |
| 5. Buscar la frase | el editor | la encuentra en la transcripción y da el segundo en que empieza y acaba | `resolverTramo`, en `beagu/app/servidor/guion.cjs` |
| 6. Ajustar el corte | la pizarra | lleva cada corte al silencio más cercano | `afina`, en `app/servidor/voz.mjs` |
| 7. Montar | los shorts, el editor; los largos, la pizarra | corta, une y suaviza el sonido en cada corte | `beagu/app/conector/server/index.js` y `app/servidor/pelicula.mjs` |

## Por qué no basta con lo que dice Whisper

Los segundos de cada palabra son una estimación, y tienen tres fallos conocidos:

1. **El final de la palabra se apunta antes de tiempo.** Al aire libre, la última sílaba queda por debajo del viento.
2. **Una palabra se queda colgada de la frase anterior** aunque se diga dos segundos después. Pasa poco, pero siempre junto a un corte.
3. **Hay palabras encadenadas,** sin silencio en medio. Ningún ajuste lo arregla: hay que alargar la frase o acabarla antes.

## Qué se hace

- **`vozDe`** pasa un detector de voz por el bruto entero y guarda el resultado.
- **`repara`** alarga la última palabra de cada frase hasta donde acaba la voz y devuelve a su sitio las colgadas.
- **`afina`** lleva cada corte al silencio: 0,18 s después de la voz y 0,08 s antes. Busca hasta 0,6 s hacia delante y 0,35 s hacia atrás, y nunca acorta lo que ya se dejaba.
- **Si no hay silencio cerca,** se le dice a Claude qué viene pegado para que cambie la frase. Tiene una oportunidad. Si sigue igual, se corta con un fundido de 0,02 s.

La misma lógica está en `beagu/app/servidor/voz.cjs`. Si se toca en un sitio, hay que tocarla en el otro.

## Para cambiarlo

- Márgenes y hasta dónde se busca el silencio: `CORTO`, al principio de `app/servidor/voz.mjs`.
- Cuánto silencio se quita dentro de un short: `pausa: .35`, en `app/servidor/beagu.mjs`.
- Pruebas: `app/tests/voz.spec.mjs` y `beagu/app/tests/voz.spec.js`.

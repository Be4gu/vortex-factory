# Medidas de un vídeo terminado (Beagu Studio, revisor). Lo llama servidor/revisar.cjs con Python y OpenCV: sin internet.
# python revisar.py imagen ANCHO ALTO FPS < fotogramas en gris, uno detrás de otro
#   -> {"n", "cortes": [[segundo, "plano" | "salto" | "zoom"]], "negro": [[a, b, antes, después]], "parado": [[a, b]], "igual": [0–1 cada medio segundo], "marco": [[segundo, arriba, abajo, izquierda, derecha]]}
#      cortes: «plano» = imagen nueva; «salto» = el mismo encuadre tras quitar un trozo; «zoom» = el mismo sitio, más cerca o más lejos; «apoyo» = aparece o se va algo en una parte.
#      suelto: [[a, b]] planos de 5 fotogramas o menos entre dos cortes secos (ni destellos ni una mano que pasa: por dentro están quietos).
#      igual: 1 = se sigue viendo lo mismo que hace un segundo; marco: franjas negras en los bordes, en fracciones.
#      negro: además, el brillo de justo antes y justo después (0–255): si ya estaba oscuro es un fundido hecho a propósito.
# python revisar.py sonido HERCIOS < muestras s16le estéreo -> {"paso": .1, "nivel": [dB cada 0,1 s], "voz": [dB de 300 a 3400 Hz], "izq", "der": dB medios de cada lado}
# python revisar.py caras MODELO_YUNET.onnx CARPETA foto1.jpg… -> [[[x, y, ancho, alto], …] por foto], en fracciones
import json
import math
import os
import sys

import numpy as np


def leer_todo(n):
    f = sys.stdin.buffer
    while True:
        b = f.read(n)
        if len(b) < n:
            return
        yield b


def mismo_sitio(orb, a, b, cv2):
    """compara dos fotogramas: (se ve lo mismo, desplazamiento / ancho, ampliación)"""
    ka, da = orb.detectAndCompute(a, None)
    kb, db = orb.detectAndCompute(b, None)
    if da is None or db is None or len(ka) < 12 or len(kb) < 12:
        return None
    m = [q[0] for q in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2) if len(q) == 2 and q[0].distance < .78 * q[1].distance]
    if len(m) < 10:
        return False, 1, 1
    M, ok = cv2.estimateAffinePartial2D(np.float32([ka[q.queryIdx].pt for q in m]), np.float32([kb[q.trainIdx].pt for q in m]), ransacReprojThreshold=4)
    if M is None or int(ok.sum()) < 10:
        return False, 1, 1
    h, w = a.shape
    c = M @ np.array([w / 2, h / 2, 1])
    return True, math.hypot(c[0] - w / 2, c[1] - h / 2) / w, math.hypot(M[0, 0], M[1, 0]) or 1


def imagen(w, h, fps):
    import cv2
    orb = cv2.ORB_create(500)
    VEC = 8  # fotogramas a cada lado para saber cuánto se mueve la imagen de por sí
    dif, luz, cola, ant = [], [], [], None  # cola: los últimos fotogramas enteros
    r = {'cortes': [], 'suelto': [], 'negro': [], 'parado': [], 'igual': [], 'marco': []}
    paso = max(1, round(fps / 2))
    medios, quieto, negro, i = [], None, None, 0
    trozos = []  # cuánto cambia cada parte de la imagen (12 × 7), de los últimos fotogramas

    def cerrar(lista, desde, hasta, minimo):
        if desde is not None and (hasta - desde) / fps >= minimo:
            lista.append([round(desde / fps, 2), round(hasta / fps, 2)])

    def mirar(k):  # ¿hay un corte en el fotograma k?
        d = dif[k]
        if d < 2 or d < max(dif[max(0, k - 2):k + 3]):
            return
        v = dif[max(1, k - VEC):max(1, k - 1)] + dif[k + 2:k + VEC + 1]
        if not v or d / (float(np.median(v)) + .8) < 2.6:
            return
        z = trozos[k - (i - len(trozos) + 1)] if 0 <= k - (i - len(trozos) + 1) < len(trozos) else None
        if z is not None and d < 30 and .04 < float((z > 18).mean()) < .5 and float(np.median(z)) < 3:  # cambia un trozo y el resto sigue igual
            r['cortes'].append([round(k / fps, 3), 'apoyo'])
            return
        if d < 8:
            return
        base = i - len(cola) + 1  # número del primero de la cola
        a, b = cola[max(0, k - 1 - base)], cola[min(len(cola) - 1, k + 1 - base)]
        q = mismo_sitio(orb, a, b, cv2)
        tipo = 'plano' if q is None or not q[0] else 'zoom' if abs(math.log(q[2])) > .07 else 'salto'
        if q is None and d < 14:  # sin detalle que comparar (cielo, agua): solo si el cambio es claro
            return
        if tipo == 'salto' and q[1] < .012:  # la misma imagen: un brillo, una mano que pasa
            return
        r['cortes'].append([round(k / fps, 3), tipo] + ([round(q[2], 2)] if tipo == 'zoom' else []))

    for bruto in leer_todo(w * h):
        g = np.frombuffer(bruto, np.uint8).reshape(h, w)
        p = cv2.resize(g, (96, max(2, round(96 * h / w))), interpolation=cv2.INTER_AREA).astype(np.int16)
        q = np.abs(p - ant) if ant is not None else None
        dif.append(0.0 if q is None else float(q.mean()))
        ant = p
        trozos.append(None if q is None else cv2.resize(q.astype(np.float32), (12, 7), interpolation=cv2.INTER_AREA))
        if len(trozos) > VEC * 2 + 4:
            trozos.pop(0)
        luz.append(float(p.mean()))
        cola.append(g)
        if len(cola) > VEC * 2 + 4:
            cola.pop(0)
        es_negro = float(p.max()) < 24
        if es_negro and negro is None:
            negro = i
        elif not es_negro and negro is not None:
            cerrar(r['negro'], negro, i, 2 / fps)
            negro = None
        es_igual = q is not None and int(q.max()) <= 2
        if es_igual and quieto is None:
            quieto = i - 1
        elif not es_igual and quieto is not None:
            cerrar(r['parado'], quieto, i, 1)
            quieto = None
        if i >= VEC:
            mirar(i - VEC)
        if i % paso == 0:
            medios.append(orb.detectAndCompute(g, None))
            if len(medios) > 2:
                (ka, da), (kb, db) = medios[-3], medios[-1]
                n = 0
                if da is not None and db is not None and len(ka) > 11 and len(kb) > 11:
                    n = sum(1 for z in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2) if len(z) == 2 and z[0].distance < .78 * z[1].distance)
                    r['igual'].append(round(min(1, n / 40), 2))
                else:
                    r['igual'].append(1 if not es_negro else 0)
                medios.pop(0)
            # una franja es negra del todo y acaba de golpe; un sitio a oscuras, no
            fil, col = np.percentile(g, 99, axis=1), np.percentile(g, 99, axis=0)
            f = [int(np.argmax(x > 9)) if (x > 9).any() else 0 for x in (fil, fil[::-1], col, col[::-1])]
            f = [n if n and x[min(len(x) - 1, n + 3)] > 45 else 0 for n, x in zip(f, (fil, fil[::-1], col, col[::-1]))]
            if max(f[0] / h, f[1] / h, f[2] / w, f[3] / w) > .008 and not es_negro:
                r['marco'].append([round(i / fps, 2), round(f[0] / h, 3), round(f[1] / h, 3), round(f[2] / w, 3), round(f[3] / w, 3)])
        i += 1
    for k in range(max(1, i - VEC), i):
        mirar(k)
    cerrar(r['negro'], negro, i, 2 / fps)
    cerrar(r['parado'], quieto, i, 1)
    p = [round(c[0] * fps) for c in r['cortes'] if c[1] != 'apoyo']
    for a, b in zip(p, p[1:]):
        if 0 < b - a <= 5 and max(luz[a:b]) > 24 and max(dif[a + 1:b] or [0]) < .25 * min(dif[a], dif[b]):
            r['suelto'].append([round(a / fps, 3), round(b / fps, 3)])
    for z in r['negro']:
        a, b = round(z[0] * fps), round(z[1] * fps)
        z += [round(luz[a - 1]) if a > 0 else 0, round(luz[b]) if b < i else 0]
    r['n'] = i
    return r


def sonido(hz):
    x = np.frombuffer(sys.stdin.buffer.read(), np.int16)
    x = x[:len(x) // 2 * 2].reshape(-1, 2).astype(np.float32) / 32768
    db = lambda e: round(10 * math.log10(e + 1e-10), 1)
    paso, n = hz // 10, len(x) // (hz // 10)
    m = x.mean(axis=1)
    fr = np.fft.rfftfreq(paso, 1 / hz)
    voz, ven = (fr >= 300) & (fr <= 3400), np.hanning(paso)
    nivel, habla = [], []
    for k in range(n):
        t = m[k * paso:(k + 1) * paso]
        nivel.append(db(float((x[k * paso:(k + 1) * paso] ** 2).mean())))
        e = np.abs(np.fft.rfft(t * ven)) ** 2
        habla.append(db(float(e[voz].sum()) / (paso * paso * .19)))
    lado = lambda c: db(float((x[:, c] ** 2).mean())) if len(x) else -100
    return {'paso': .1, 'nivel': nivel, 'voz': habla, 'izq': lado(0), 'der': lado(1)}


def caras(modelo, carpeta, fotos):
    import cv2
    yunet = cv2.FaceDetectorYN.create('onnx', np.fromfile(modelo, np.uint8), np.empty(0, np.uint8), (320, 320), 0.7, 0.3, 50)
    out = []
    for f in fotos:
        try:  # np.fromfile: cv2.imread no abre rutas con tildes en Windows
            im = cv2.imdecode(np.fromfile(os.path.join(carpeta, f), np.uint8), cv2.IMREAD_COLOR)
        except OSError:
            im = None
        if im is None:
            out.append([])
            continue
        im = cv2.resize(im, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)
        h, w = im.shape[:2]
        yunet.setInputSize((w, h))
        _, c = yunet.detect(im)
        out.append([[round(float(k[0]) / w, 3), round(float(k[1]) / h, 3), round(float(k[2]) / w, 3), round(float(k[3]) / h, 3)] for k in c] if c is not None else [])
    return out


a = sys.argv
print(json.dumps(imagen(int(a[2]), int(a[3]), float(a[4])) if a[1] == 'imagen' else sonido(int(a[2])) if a[1] == 'sonido' else caras(a[2], a[3], a[4:])))

# Medidas de los fotogramas de unos brutos (Beagu Studio, separador de brutos). Lo llama servidor/brutos.cjs con Python y OpenCV: sin GPU y sin internet.
# Uso: python planos.py MODELO_YUNET.onnx CARPETA_DE_MINIATURAS
# Entrada (stdin, una línea JSON por clip, según se van leyendo los vídeos; al cerrarse stdin, acaba):
#   { "id": "...", "dir": carpeta con 00001.jpg…, "t": [segundos de cada fotograma] }
# Salida (una línea JSON por clip, según acaba): {"id", "cara": [alto de la cara mayor / alto], "mov": [desplazamiento en ~2 s / ancho, null = no se reconoce la escena],
#   "esc": [|ln(ampliación)| en ~2 s], "nit": [nitidez], "luz": [0–255], "min": [fotogramas con miniatura]}. Guarda además una miniatura cada ~2 s en min/<id>/<n>.jpg (320 px).
# Movimiento: se mide con el fotograma de ~2 s DESPUÉS, no con el siguiente: andando hacia delante la imagen casi no se desplaza, pero crece.
import json
import math
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

import cv2
import numpy as np

PASO = 2.1  # segundos entre los dos fotogramas que se comparan
MINI = 2.0  # segundos entre miniaturas


def leer(f):  # OpenCV no abre los archivos que están en carpetas con tildes o eñes (C:\\Users\\José)
    try:
        return cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
    except (OSError, cv2.error):
        return None


def comparar(a, b, ancho, alto):
    (ka, da), (kb, db) = a, b
    if da is None or db is None or len(ka) < 12 or len(kb) < 12:
        return None, None
    m = [p[0] for p in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2) if len(p) == 2 and p[0].distance < .78 * p[1].distance]
    if len(m) < 12:
        return None, None
    A = np.float32([ka[q.queryIdx].pt for q in m])
    B = np.float32([kb[q.trainIdx].pt for q in m])
    M, ok = cv2.estimateAffinePartial2D(A, B, ransacReprojThreshold=3)
    if M is None or int(ok.sum()) < 10:
        return None, None
    c = M @ np.array([ancho / 2, alto / 2, 1])
    s = math.hypot(M[0, 0], M[1, 0]) or 1
    return round(math.hypot(c[0] - ancho / 2, c[1] - alto / 2) / ancho, 4), round(abs(math.log(s)), 4)


def clip(c, modelo, raiz):
    t = c['t']
    yunet = cv2.FaceDetectorYN.create('onnx', np.fromfile(modelo, np.uint8), np.empty(0, np.uint8), (320, 320), 0.6, 0.3, 50)
    orb = cv2.ORB_create(700)
    r = {'id': c['id'], 'cara': [], 'mov': [], 'esc': [], 'nit': [], 'luz': [], 'min': []}
    des, dims = [], []
    mini = os.path.join(raiz, c['id'])
    os.makedirs(mini, exist_ok=True)
    ultima = -99
    for i in range(len(t)):
        im = leer(os.path.join(c['dir'], '%05d.jpg' % (i + 1)))
        if im is None:
            r['cara'].append(0); r['nit'].append(0); r['luz'].append(0); des.append(((), None)); dims.append((1, 1))
            continue
        h, w = im.shape[:2]
        yunet.setInputSize((w, h))
        _, caras = yunet.detect(im)
        r['cara'].append(round(max([float(k[3]) / h for k in caras], default=0), 3) if caras is not None else 0)
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        r['nit'].append(round(float(cv2.Laplacian(g, cv2.CV_64F).var()), 1))
        r['luz'].append(round(float(g.mean()), 1))
        des.append(orb.detectAndCompute(g, None))
        dims.append((w, h))
        if t[i] - ultima >= MINI - .05:
            k = 320 / max(w, h)
            cv2.imencode('.jpg', cv2.resize(im, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 72])[1].tofile(os.path.join(mini, '%d.jpg' % i))
            ultima = t[i]
            r['min'].append(i)
    for i in range(len(t)):
        j = next((k for k in range(i + 1, len(t)) if t[k] - t[i] >= PASO), None)
        if j is None:  # al final del clip se repite la última medida (o se compara con el último fotograma si es muy corto)
            if r['mov']:
                r['mov'].append(r['mov'][-1]); r['esc'].append(r['esc'][-1])
                continue
            j = len(t) - 1
        m, e = (0.0, 0.0) if j == i else comparar(des[i], des[j], *dims[i])
        r['mov'].append(m)
        r['esc'].append(e)
    return r


def main():
    modelo, raiz = sys.argv[1], sys.argv[2]
    try:
        cv2.setLogLevel(2)
    except AttributeError:
        pass
    cv2.setNumThreads(1)  # el reparto lo hace el grupo de hilos: un clip por hilo
    cerrojo = Lock()

    def uno(c):
        r = json.dumps(clip(c, modelo, raiz))
        with cerrojo:
            sys.stdout.write(r + '\n')
            sys.stdout.flush()

    with ThreadPoolExecutor(max(2, min(6, (os.cpu_count() or 4) - 2))) as ex:
        tareas = [ex.submit(uno, json.loads(linea)) for linea in sys.stdin.buffer if linea.strip()]
        for t in tareas:
            t.result()


if __name__ == '__main__':
    main()

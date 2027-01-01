# Dónde está la cara en unas miniaturas de los brutos (Beagu Studio). Lo llama servidor/davinci.cjs para que el acercamiento vaya a la cara y no al centro.
# Uso: python caras.py MODELO_YUNET.onnx CARPETA foto1.jpg foto2.jpg…   (rutas relativas a CARPETA)
# Salida (JSON): [[x, y] del centro de la cara mayor, en fracciones del fotograma, o null si no hay ninguna, …]
import json
import os
import sys

import cv2
import numpy as np


def main():
    yunet = cv2.FaceDetectorYN.create('onnx', np.fromfile(sys.argv[1], np.uint8), np.empty(0, np.uint8), (320, 320), 0.6, 0.3, 50)
    out = []
    for f in sys.argv[3:]:
        try:  # np.fromfile: cv2.imread no abre rutas con tildes en Windows
            im = cv2.imdecode(np.fromfile(os.path.join(sys.argv[2], f), np.uint8), cv2.IMREAD_COLOR)
        except OSError:
            im = None
        if im is None:
            out.append(None)
            continue
        im = cv2.resize(im, None, fx=2, fy=2, interpolation=cv2.INTER_LINEAR)  # las miniaturas son de 320 px y las caras lejanas se quedan en nada
        h, w = im.shape[:2]
        yunet.setInputSize((w, h))
        _, caras = yunet.detect(im)
        if caras is None or not len(caras):
            out.append(None)
            continue
        c = max(caras, key=lambda k: k[2] * k[3])
        out.append([round(min(1, max(0, float(c[0] + c[2] / 2) / w)), 3), round(min(1, max(0, float(c[1] + c[3] / 2) / h)), 3)])
    print(json.dumps(out))


main()

# Detector del sujeto de un plano (Beagu Studio, fase O.7). Lo llama el conector con Python y OpenCV (opencv-python-headless): sin GPU y sin internet.
# Uso: python sujeto.py CARPETA_DE_FOTOGRAMAS MODELO_YUNET.onnx
#   CARPETA: f_00001.jpg, f_00002.jpg… (ya reducidos y girados por ffmpeg).
# Salida (JSON por stdout): {"motor": "...", "frames": [[{"k": "cara"|"persona", "x", "y", "w", "h", "p"}, ...], ...]}
#   Las cajas van en fracciones del fotograma y SIN recortar al borde (pueden salirse de 0–1: es la señal de que la cara está cortada).
# Orden: primero YuNet (caras: casco, gorra y gafas valen); donde no hay cara, el detector de personas HOG de OpenCV (cuerpo entero), si lo trae: OpenCV 5
# lo quitó, y entonces se queda solo con las caras.
import json
import os
import sys

import cv2
import numpy as np


def leer(f):  # OpenCV no abre los archivos que están en carpetas con tildes o eñes (C:\\Users\\José)
    try:
        return cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)
    except (OSError, cv2.error):
        return None


def main():
    carpeta, modelo = sys.argv[1], sys.argv[2]
    archivos = sorted(f for f in os.listdir(carpeta) if f.lower().endswith('.jpg'))
    yunet = cv2.FaceDetectorYN.create('onnx', np.fromfile(modelo, np.uint8), np.empty(0, np.uint8), (320, 320), 0.6, 0.3, 5000)
    hog = cv2.HOGDescriptor() if hasattr(cv2, 'HOGDescriptor') else None
    if hog is not None:
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
    frames = []
    for nombre in archivos:
        img = leer(os.path.join(carpeta, nombre))
        if img is None:
            frames.append([])
            continue
        h, w = img.shape[:2]
        cajas = []
        yunet.setInputSize((w, h))
        _, caras = yunet.detect(img)
        for c in (caras if caras is not None else []):
            x, y, bw, bh, p = float(c[0]), float(c[1]), float(c[2]), float(c[3]), float(c[14])
            cajas.append({'k': 'cara', 'x': x / w, 'y': y / h, 'w': bw / w, 'h': bh / h, 'p': round(p, 3)})
        if not cajas and hog is not None:
            rects, pesos = hog.detectMultiScale(img, winStride=(8, 8), padding=(8, 8), scale=1.06)
            for (x, y, bw, bh), p in zip(rects, pesos):
                if float(p) >= 0.5:
                    cajas.append({'k': 'persona', 'x': x / w, 'y': y / h, 'w': bw / w, 'h': bh / h, 'p': round(float(p), 3)})
        frames.append(cajas)
    sys.stdout.write(json.dumps({'motor': ('yunet+hog' if hog is not None else 'yunet') + ' opencv ' + cv2.__version__, 'frames': frames}))


if __name__ == '__main__':
    main()

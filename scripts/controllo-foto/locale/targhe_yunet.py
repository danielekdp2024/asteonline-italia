"""Targhe con OpenCV YuNet LPD (Apache 2.0, opencv_zoo). Uso: python targhe_yunet.py <lista.tsv> <uscita.jsonl>
Foto intera + 4 parti sovrapposte ingrandite x2. Il modello sta in ~/Library/Application Support/AsteControlloFoto/modelli/yunet_lpd/."""
import sys, os, json, time
import cv2 as cv, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from lpd_yunet import LPD_YuNet
MOD = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/modelli/yunet_lpd/lpd_yunet_2023mar.onnx")
m = LPD_YuNet(MOD, confThreshold=0.5)
def _priori_veloci(self):
    # stessa griglia di LPD_YuNet._priorGen, calcolata con numpy (l'originale in Python puro è molto lento)
    w, h = self.input_size
    f2 = [int(int((h + 1) / 2) / 2), int(int((w + 1) / 2) / 2)]
    fm = [[f2[0] // 2, f2[1] // 2]]
    for _ in range(3): fm.append([fm[-1][0] // 2, fm[-1][1] // 2])
    out = []
    for k, f in enumerate(fm):
        ii, jj = np.meshgrid(np.arange(f[0]), np.arange(f[1]), indexing='ij')
        cx = ((jj.ravel() + 0.5) * self.steps[k] / w); cy = ((ii.ravel() + 0.5) * self.steps[k] / h)
        ms = np.array(self.min_sizes[k], dtype=np.float64)
        n = cx.size; nm = len(ms)
        out.append(np.stack([np.repeat(cx, nm), np.repeat(cy, nm), np.tile(ms / w, n), np.tile(ms / h, n)], 1))
    self.priors = np.concatenate(out).astype(np.float32)
LPD_YuNet._priorGen = _priori_veloci
LATO = int(os.environ.get("LATO", 1024))
def rileva(img):
    h, w = img.shape[:2]
    m.setInputSize([w, h])
    d = m.infer(img)
    return [[float(v) for v in x] for x in d]
fatte = set()
if os.path.exists(sys.argv[2]):
    fatte = {json.loads(l)['id'] for l in open(sys.argv[2]) if l.strip()}
out = open(sys.argv[2], 'a')
for riga in open(sys.argv[1]):
    if not riga.strip(): continue
    id_, p = riga.rstrip('\n').split('\t')[:2]
    if id_ in fatte: continue
    t0 = time.time(); img = cv.imread(p)
    if img is None: out.write(json.dumps({'id': id_, 'errore': 'non leggibile'}) + '\n'); continue
    H, W = img.shape[:2]
    if max(H, W) > LATO:  # foto grandi: si riducono prima (le targhe restano leggibili nelle 4 parti ingrandite)
        k = LATO / max(H, W); img = cv.resize(img, (int(W*k), int(H*k)), interpolation=cv.INTER_AREA); H, W = img.shape[:2]
    res = []
    for x in rileva(img): res.append({'parte': 'intera', 'score': x[8], 'box': [x[0]/W, x[1]/H, x[4]/W, x[5]/H]})
    cw, ch = int(W*0.6), int(H*0.6)
    for i, j in [(0, 0), (1, 0), (0, 1), (1, 1)]:
        x0, y0 = i*(W-cw), j*(H-ch)
        t = cv.resize(img[y0:y0+ch, x0:x0+cw], (cw*2, ch*2), interpolation=cv.INTER_CUBIC)
        for x in rileva(t):
            res.append({'parte': f'{i}{j}', 'score': x[8], 'box': [(x0+x[0]/2)/W, (y0+x[1]/2)/H, (x0+x[4]/2)/W, (y0+x[5]/2)/H]})
    out.write(json.dumps({'id': id_, 'targhe': res, 'sec': time.time()-t0}) + '\n'); out.flush()

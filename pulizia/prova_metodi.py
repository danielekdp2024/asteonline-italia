"""Prova dei metodi di pulizia su immagini finte (nessun file dei portali): stampa «ok» oppure l'errore.
Usata da test/foto-pulite.test.ts sul Mac mini."""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import metodi  # noqa: E402


def foto_finta(h=600, w=800, seme=1):
    r = np.random.default_rng(seme)
    base = cv2.resize(r.uniform(40, 200, (h // 40, w // 40, 3)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
    return np.clip(base + r.normal(0, 3, base.shape), 0, 255).astype(np.uint8)


def con_watermark_fallco(a):
    alpha, _ = metodi._modello()
    h, w, _ = a.shape
    hh, ww = alpha.shape[:2]
    y, x = h // 2 - hh // 2 - (1 if h % 2 == 0 else 0), w // 2 - ww // 2
    out = a.astype(np.float32)
    out[y:y + hh, x:x + ww] = alpha * 255 + (1 - alpha) * out[y:y + hh, x:x + ww]
    out = np.clip(out + 0.5, 0, 255).astype(np.uint8)
    out[5:73, 5:105] = (220, 30, 30)        # logo: pillola rossa opaca
    out[h - 18:h - 6, w - 300:w - 10] = 235  # «È vietata la riproduzione…»
    return out, (y, x)


def main():
    a = foto_finta()
    w_a, (y, x) = con_watermark_fallco(a)
    out, esito, det = metodi.pulisci_fallco(w_a)
    assert esito == "pulita", (esito, det)
    assert out.shape == (600 - metodi.FALLCO_TOP - metodi.FALLCO_BOT, 800, 3), out.shape
    assert not (out == np.array([220, 30, 30], np.uint8)).all(-1).any(), "resta il logo"
    yy = y - metodi.FALLCO_TOP
    diff = np.abs(out[yy:yy + 90, x:x + 440].astype(int) - a[y:y + 90, x:x + 440].astype(int)).mean()
    assert diff < 1.5, f"scritta centrale non tolta (differenza media {diff:.2f})"
    assert np.array_equal(out[-10:], a[600 - metodi.FALLCO_BOT - 10:600 - metodi.FALLCO_BOT]), "taglio in basso sbagliato"
    senza, esito, _ = metodi.pulisci_fallco(foto_finta(seme=2))
    assert esito == "invariata", esito
    # astalegale: riga bianca di testo a circa il 90% dell'altezza
    b = foto_finta(seme=3)
    for k in range(0, 470, 9):
        cv2.putText(b, "A", (5 + k, 552), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
    out, esito, det = metodi.pulisci_astalegale_foto(b)
    assert esito == "pulita" and out.shape[0] < 540, (esito, det, out.shape)
    # controllo delle scritte: un marchio di un sito fa scartare la foto, una foto senza scritte passa
    c = foto_finta(seme=4)
    cv2.putText(c, "www.esempioaste.it", (120, 320), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (255, 255, 255), 3, cv2.LINE_AA)
    from PIL import Image
    assert metodi.scritte_vietate(Image.fromarray(c)) == "marchio o scritta di un sito"
    assert metodi.scritte_vietate(Image.fromarray(foto_finta(seme=5))) is None
    # planimetria: foglio bianco con linee sottili → disegno; una foto finta no
    foglio = np.full((1000, 800, 3), 255, np.uint8)
    for x in range(60, 700, 50):
        foglio[80:900, x:x + 3] = 0
    assert metodi.disegno(foglio)
    assert not metodi.disegno(foto_finta())
    print("ok")


if __name__ == "__main__":
    main()

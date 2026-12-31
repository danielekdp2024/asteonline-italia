"""Prove dei ritocchi alla prima pulizia (31/12/2026): nomi più larghi, tutte le pagine, foto fuori.

    "$HOME/Library/Application Support/AstePulizia/venv/bin/python" -m unittest pulizia/test_planimetrie_pvp.py -v

Non usano i lettori veri: la lettura è finta, così girano ovunque ci siano numpy e Pillow.
"""
import csv
import os
import sys
import tempfile
import unittest

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planimetrie_pvp as P  # noqa: E402
import planimetrie_pvp_tutte as T  # noqa: E402


def disegno():
    im = Image.new("RGB", (800, 1000), "white")
    d = ImageDraw.Draw(im)
    d.rectangle((150, 200, 650, 700), outline="black", width=6)
    d.line((400, 200, 400, 700), fill="black", width=6)
    return im


def foto(seme=1):
    rng = np.random.default_rng(seme)
    return Image.fromarray(rng.integers(40, 190, (1000, 800, 3), dtype=np.uint8))


class Nomi(unittest.TestCase):
    def test_i_nomi_che_sono_planimetrie(self):
        for n in ("Planimetria SUB 3.pdf", "planimetrie.pdf", "Foto e plan..pdf", "Plan L.2.pdf", "Foto e Piantine.pdf",
                  "piantina.jpg", "Foto e planimetrie.pdf", "B.5 Plan. catastale - Box.pdf", "PLN_12.pdf",
                  "LOTTO 33 FOTO E PLAN-page-00009.jpg", "pianta piano terra.pdf", "All. 10 - Planimetria catastale.pdf"):
            self.assertTrue(T.sembra_planimetria(n), n)

    def test_i_nomi_che_non_lo_sono(self):
        for n in ("Elaborato planimetrico.pdf", "Estratto di mappa.pdf", "PERIZIA E.I. 212-2019.pdf", "Avviso di vendita.pdf",
                  "Piano di riparto.pdf", "planning.pdf", "impianto elettrico.pdf", "Visura catastale.pdf", "", None):
            self.assertFalse(T.sembra_planimetria(n), n)

    def test_scegli_tiene_solo_le_planimetrie_e_i_formati_che_si_aprono(self):
        with tempfile.TemporaryDirectory() as c:
            a, e = os.path.join(c, "allegati.tsv"), os.path.join(c, "elenco.tsv")
            with open(a, "w", newline="") as f:
                w = csv.writer(f, delimiter="\t")
                w.writerow(["id", "asta", "prov", "regione", "drive", "ext", "nome"])
                w.writerow(["1", "100", "RM", "Lazio", "x", "pdf", "Foto e plan..pdf"])
                w.writerow(["2", "100", "RM", "Lazio", "x", "pdf", "Perizia.pdf"])
                w.writerow(["3", "101", "LT", "Lazio", "x", "zip", "Planimetrie.zip"])
                w.writerow(["4", "102", "MI", "Lombardia", "x", "jpg", "piantina.jpg"])
            self.assertEqual(T.scegli(a, e), 2)
            righe = list(csv.DictReader(open(e, newline=""), delimiter="\t"))
            self.assertEqual([r["id"] for r in righe], ["1", "4"])
            self.assertNotIn("nome", righe[0])


class Pagine(unittest.TestCase):
    def setUp(self):
        self.vecchi = (P.pagine_di, P._righe, P.zone, P.controllo)
        P._righe = lambda im: []
        P.zone = lambda im, righe, pag: ([], [])
        P.controllo = lambda im: None

    def tearDown(self):
        P.pagine_di, P._righe, P.zone, P.controllo = self.vecchi

    def fascicolo(self, pagine):
        P.pagine_di = lambda percorso: ((i, im.copy(), None) for i, im in enumerate(pagine))

    def test_una_foto_non_e_un_disegno(self):
        self.assertTrue(P.e_foto(foto()))
        self.assertFalse(P.e_foto(disegno()))

    def test_la_pianta_dopo_quattordici_foto_si_trova(self):
        self.fascicolo([foto(k) for k in range(14)] + [disegno(), disegno()])   # Pomezia: «Foto e plan.», pianta a pagina 15
        esito, dettaglio, tenute = P.pulisci("finto.pdf")
        self.assertEqual(esito, "pulita")
        self.assertEqual(len(tenute), 2, "le due piante, e nessuna foto")
        self.assertIn("14 pagine di foto", dettaglio)

    def test_solo_foto_e_scartata(self):
        self.fascicolo([foto(k) for k in range(3)])
        esito, dettaglio, tenute = P.pulisci("finto.pdf")
        self.assertEqual((esito, tenute), ("scartata", []))
        self.assertIn("3 pagine di foto", dettaglio)

    def test_solo_le_pagine_chieste(self):
        self.fascicolo([disegno(), disegno(), disegno(), disegno()])
        self.assertEqual(len(P.pulisci("finto.pdf", {2, 4})[2]), 2)
        self.assertEqual(len(P.pulisci("finto.pdf")[2]), 4)

    def test_restano_un_tetto_alle_pagine_tenute_e_uno_a_quelle_guardate(self):
        self.fascicolo([disegno()] * 30)
        self.assertEqual(len(P.pulisci("finto.pdf")[2]), P.MAX_PAGINE)
        self.fascicolo([foto()] * (P.MAX_VISTE + 5) + [disegno()])
        self.assertEqual(P.pulisci("finto.pdf")[0], "scartata")


if __name__ == "__main__":
    unittest.main()

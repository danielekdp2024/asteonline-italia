"""Prove automatiche della regola sui visi (scelta di Daniele del 30/12/2026, dopo la prova con le foto difficili).

Uso (dalla cartella del programma, con il Python della pulizia):
  "$HOME/Library/Application Support/AstePulizia/venv/bin/python" -m unittest test_correzione_v4 -v
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import correzione_v4 as V  # noqa: E402


def esito(persone):
    return {"tipo": "foto", "marchi": [], "persone": persone, "targhe": [], "nomi": [], "dubbio": True, "nota": ""}


class Visi(unittest.TestCase):
    def test_1773_primo_controllo_si_ritaglio_no_si_sfoca(self):
        # 4659004/1773: uomo di profilo; il primo controllo lo dà riconoscibile, il ritaglio ingrandito (sfocato) no
        p = {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": False, "viso": [0, 677, 70, 823], "zoom": False}
        self.assertTrue(V.viso_da_coprire(p))
        self.assertTrue(any(x.startswith("viso ancora") for x in V.problemi(esito([p]))))

    def test_1773_ricontrollo_sicuro_ritaglio_no_resta_problema(self):
        # nel ricontrollo del DOPO lo stesso viso dato riconoscibile e sicuro: la foto non si approva
        p = {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [0, 687, 70, 833], "zoom": False}
        self.assertTrue(V.problemi(esito([p])))

    def test_16468_foto_di_bambini_al_muro_si_sfocano(self):
        # 4637499/16468: due foto di bambini appese al muro, più un poster che resta com'è
        pp = [{"tipo": "foto_di_famiglia", "viso_riconoscibile": True, "sicuro": True, "viso": [10, 455, 40, 505], "zoom": False},
              {"tipo": "foto_di_famiglia", "viso_riconoscibile": True, "sicuro": True, "viso": [100, 435, 130, 480], "zoom": False},
              {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": False, "sicuro": False, "viso": [0, 310, 50, 370]}]
        self.assertEqual([V.viso_da_coprire(p) for p in pp], [True, True, False])
        self.assertIn("viso ancora riconoscibile o dubbio (2)", V.problemi(esito(pp)))

    def test_dubbio_sul_viso_si_sfoca(self):
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [795, 380, 880, 530]}
        self.assertTrue(V.viso_da_coprire(p))

    def test_restano_come_sono(self):
        # persona di spalle (non riconoscibile, controllo sicuro), TV, quadri, statue: niente sfocatura, nessun problema
        pp = [{"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True, "viso": [1, 1, 2, 2]},
              {"tipo": "in_tv_o_schermo", "viso_riconoscibile": True, "sicuro": True, "viso": [1, 1, 2, 2]},
              {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "sicuro": False, "viso": [1, 1, 2, 2]}]
        self.assertFalse(any(V.viso_da_coprire(p) for p in pp))
        self.assertEqual(V.problemi(esito(pp)), [])


class Marchi(unittest.TestCase):
    def test_alone_senza_lettere_va_bene(self):
        e = esito([])
        e["zoom_marchi"] = [{"resta": False, "cosa_resta": "solo un alone chiaro"}]
        self.assertEqual(V.problemi(e), [])

    def test_lettere_leggibili_fermano(self):
        e = esito([])
        e["zoom_marchi"] = [{"resta": True, "cosa_resta": "si leggono una e e una t"}]
        self.assertTrue(V.problemi(e))


if __name__ == "__main__":
    unittest.main()

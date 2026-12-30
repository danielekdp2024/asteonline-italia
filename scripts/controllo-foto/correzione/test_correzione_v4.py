"""Prove automatiche delle regole su visi, marchi, targhe e rilevatori locali (scelte di Daniele del 30/12/2026).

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


class RilevatoriLocali(unittest.TestCase):
    """Daniele, 30/12 sera, dopo la prova da 36: rilevatori locali su ogni foto e sul DOPO."""

    def test_schema_delle_targhe(self):
        import rilevatori as R
        for t in ("BT 191XN", "BT 191XNFR", "CH 003LF", "EL 150DX", "AB123CD"):
            self.assertTrue(R.e_targa(t), t)
        # scritte che non sono targhe (falsi positivi visti sulle 36 foto)
        for t in ("foto 1", "Civ. 14", "Foglio: 11", "GIUDIZIA", "Giustizia PDG 21/07/09", "Giustiziaivg.it",
                  "Istituto Vendite Giudiziarie", "0100000010", "Manesseno, Liguria"):
            self.assertFalse(R.e_targa(t), t)

    def test_scritta_vietata(self):
        import rilevatori as R
        for t in ("È vietata la riproduzione in qualsiasi forma", "E vietata la riproduzione in qualsia si forma",
                  "oduzione in qualsiasi forma"):
            self.assertTrue(R.VIETATA.search(t), t)
        self.assertFalse(R.VIETATA.search("Vietato fumare"))

    def test_16421_viso_gia_sfocato_ricontrollo_in_dubbio_vision_niente_si_approva(self):
        # il riquadro del viso cade su una zona sfocata in questo tentativo, il ricontrollo è solo in dubbio e Apple
        # Vision non trova più un viso sul DOPO → si approva
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [700, 420, 760, 500]}
        niente = {"volti": [], "targhe": [], "vietata": []}
        sfocato = [[690, 400, 780, 520]]
        self.assertTrue(V.problemi(esito([p])))                                   # senza rilevatori: dubbio
        self.assertEqual(V.problemi(esito([p]), None, niente, sfocato), [])
        # se Vision trova ancora un viso sul DOPO, no
        self.assertTrue(V.problemi(esito([p]), None, {"volti": [{"box": (1, 1, 5, 5)}], "targhe": [], "vietata": []}, sfocato))
        # e un viso dato riconoscibile dal ricontrollo resta un problema anche se Vision non lo trova
        q = dict(p, viso_riconoscibile=True)
        self.assertTrue(V.problemi(esito([q]), None, niente, sfocato))

    def test_viso_in_dubbio_mai_sfocato_non_si_approva(self):
        # Daniele, 30/12 sera: viso dato in dubbio dal ricontrollo dove in quel tentativo non si è sfocato niente →
        # resta un problema anche se Vision non trova visi sul DOPO; il secondo tentativo lo sfoca
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [700, 420, 760, 500]}
        niente = {"volti": [], "targhe": [], "vietata": []}
        self.assertTrue(V.problemi(esito([p]), None, niente, []))
        self.assertTrue(V.problemi(esito([p]), None, niente, None))
        self.assertTrue(V.problemi(esito([p]), None, niente, [[0, 0, 100, 100]]))      # sfocato altrove

    def test_zone_dei_visi_sfocati_registrate(self):
        import numpy as np
        a = np.full((400, 400, 3), 120, np.uint8)
        sf = []
        V.togli_persone(a, esito([]), False, [], [{"box": (200, 200, 30, 40), "conf": 0.7}], sf)
        self.assertEqual(len(sf), 1)
        z = V.millesimi(sf, 400, 400)[0]
        self.assertTrue(V.gia_sfocato([510, 520, 560, 590], [z]))        # centro del viso dentro la zona
        self.assertFalse(V.gia_sfocato([0, 0, 50, 50], [z]))

    def test_sul_dopo_i_rilevatori_fermano_la_foto(self):
        for loc in ({"volti": [{"box": (1, 1, 5, 5)}], "targhe": [], "vietata": []},
                    {"volti": [], "targhe": [[1, 1, 20, 5]], "vietata": []},
                    {"volti": [], "targhe": [], "vietata": [[1, 1, 200, 10]]}):
            self.assertTrue(V.problemi(esito([]), None, loc), loc)
        self.assertTrue(V.problemi(esito([]), None, {"volti": [], "targhe": [], "vietata": [], "targhe_rilevatore": [[1, 1, 20, 6]]}))

    def test_ovale_limitato_alla_testa(self):
        # 1773, 7892, 8714: riquadro di Haiku grande (testa e corpo) → quadrato in alto, al massimo il 30% del lato corto
        H, W = 480, 640
        x, y, w, h = V.testa([0, 300, 200, 1000], H, W)
        self.assertLessEqual(w, 0.30 * H + 1)
        self.assertEqual(w, h)
        self.assertLess(y, 0.3 * 1000 * H / 1000 + w)

    def test_viso_visibile_dato_non_riconoscibile_si_sfoca(self):
        # 4680433/41627: persona vera data «non riconoscibile, sicuro», ma Apple Vision trova il viso → si sfoca
        import numpy as np
        a = np.full((450, 600, 3), 120, np.uint8)
        a[400:430, 510:530] = 200
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True, "viso": [840, 870, 915, 1000]}
        fatto = []
        b = V.togli_persone(a, esito([p]), False, fatto, [{"box": (510, 400, 20, 30), "conf": 0.6}])
        self.assertIn("viso coperto (sfocatura)", fatto)
        self.assertFalse(np.array_equal(a, b))

    def test_quadro_sicuro_non_si_tocca_anche_se_vision_vede_un_viso(self):
        import numpy as np
        a = np.full((400, 400, 3), 120, np.uint8)
        p = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "sicuro": True, "viso": [100, 100, 300, 300]}
        fatto = []
        b = V.togli_persone(a, esito([p]), False, fatto, [{"box": (60, 60, 40, 40), "conf": 0.7}])
        self.assertTrue(np.array_equal(a, b))
        self.assertIn("persone non toccate: quadro, poster o statua", fatto)

    def test_viso_trovato_solo_da_vision_si_sfoca(self):
        import numpy as np
        a = np.full((400, 400, 3), 120, np.uint8)
        a[200:240, 200:230] = 220
        fatto = []
        b = V.togli_persone(a, esito([]), False, fatto, [{"box": (200, 200, 30, 40), "conf": 0.7}])
        self.assertIn("viso trovato da Apple Vision e sfocato (1)", fatto)
        self.assertFalse(np.array_equal(a, b))

    def test_targa_data_non_leggibile_si_sfoca(self):
        # 4656992/186: Haiku vede la targa ma la dà non leggibile → si sfoca lo stesso
        import numpy as np
        a = np.random.default_rng(0).integers(0, 255, (443, 338, 3), dtype=np.uint8)
        e = esito([])
        e["targhe"] = [{"targa_leggibile": False, "dove_veicolo": [83, 639, 390, 813], "dove_targa": [281, 752, 331, 768]}]
        fatto = []
        from unittest import mock
        with mock.patch.object(V, "trova_targa", lambda a, b: None):     # niente OCR né rilevatore in questa prova
            b = V.togli_targhe(a, e, False, fatto)
        self.assertEqual(fatto, ["targa piccola: sfocata la fascia del paraurti"])
        self.assertFalse(np.array_equal(a, b))


class RilevatoreTarghe(unittest.TestCase):
    """open-image-models (yolo-v9-t-640-license-plate-end2end), Daniele 30/12 sera."""

    def test_targa_sfocata_sul_dopo_non_conta(self):
        import rilevatori as R
        from unittest import mock
        import numpy as np
        a = np.zeros((300, 400, 3), np.uint8)
        with mock.patch.object(R, "targhe_yolo", lambda a: [(100, 100, 40, 15, 0.8)]), \
             mock.patch.object(R, "ocr_a_pezzi", lambda a: []), mock.patch.object(R, "volti", lambda a: []):
            self.assertEqual(len(R.rileva(a)["targhe_rilevatore"]), 1)
            self.assertEqual(R.rileva(a, gia_sfocate=[(90, 95, 60, 25)])["targhe_rilevatore"], [])

    def test_modello_e_soglia(self):
        import rilevatori as R
        self.assertEqual(R.MODELLO_TARGHE, "yolo-v9-t-640-license-plate-end2end")
        self.assertLessEqual(R.CONF_TARGA, 0.36)          # la targa mezza coperta di 4647914/9453 ha 0,36


class PorteEFinestre(unittest.TestCase):
    """Linee della casa interrotte dalla pulizia dei marchi: dal 30/12 sera solo una nota nel resoconto (Daniele)."""

    def _muro(self):
        import numpy as np
        a = np.full((400, 400, 3), 170, np.uint8)
        a[100:320, 120:180] = 60                   # porta scura alta 220 px
        return a

    def test_porta_accorciata_si_trova(self):
        import rilevatori as R
        a = self._muro()
        b = a.copy()
        b[100:180, 110:190] = 170                  # la pulizia del marchio cancella la parte alta della porta
        self.assertTrue(R.strutture_perse(a, b, [[90, 80, 220, 180]]))

    def test_alone_sul_muro_va_bene(self):
        import rilevatori as R
        a = self._muro()
        b = a.copy()
        b[40:90, 200:300] = 150                    # alone sul muro, lontano dalla porta
        self.assertEqual(R.strutture_perse(a, b, [[190, 30, 320, 100]]), [])

    def test_linee_perse_sono_solo_una_nota(self):
        # Daniele, 30/12 sera: porte e finestre cambiate non fermano la foto
        loc = {"volti": [], "targhe": [], "targhe_rilevatore": [], "vietata": [], "strutture": [[120, 100, 120, 320, 80]]}
        self.assertEqual(V.problemi(esito([]), None, loc), [])


class ZoneDeiMarchi(unittest.TestCase):
    """Daniele, 30/12 sera: si ricontrollano tutte le zone dei marchi, non solo le 4 più grandi (4664382/6898: 10)."""

    def _dieci(self):
        # 10 zone come in 4664382/6898 (856 x 662): loghi, scritte e le due righe in basso
        return [[184, 394, 316, 440], [495, 272, 640, 323], [167, 504, 681, 595], [97, 0, 390, 91], [185, 602, 714, 653],
                [600, 100, 700, 140], [20, 200, 90, 240], [400, 150, 470, 190], [760, 300, 840, 340], [300, 300, 360, 330]]

    def test_dieci_zone_tutte_coperte(self):
        zone = self._dieci()
        gg = V.gruppi_zone(zone, 662, 856)
        self.assertLess(len(gg), 10)               # le vicine si uniscono
        for z in zone:
            self.assertTrue(any(g[0] <= z[0] and g[1] <= z[1] and g[2] >= min(z[2], 856) and g[3] >= min(z[3], 662) for g in gg), z)

    def test_zona_non_ricontrollata_ferma_la_foto(self):
        gg = V.gruppi_zone(self._dieci(), 662, 856)
        e = esito([])
        e["zoom_marchi"] = [{"resta": False, "cosa_resta": ""} for _ in gg[:-1]]
        self.assertTrue(any("non ricontrollate" in p for p in V.problemi(e, zone_zoom=gg)))
        e["zoom_marchi"].append({"resta": False, "cosa_resta": ""})
        self.assertEqual(V.problemi(e, zone_zoom=gg), [])
        e["zoom_marchi"][-1] = {"resta": None, "cosa_resta": "zona non controllata"}
        self.assertTrue(V.problemi(e, zone_zoom=gg))


class TargaSulPuntoSbagliato(unittest.TestCase):
    def test_4596143_fascia_su_tutto_il_veicolo(self):
        # 4596143/14302 ritaglio 2: Haiku mette la targa sul fianco del furgone, la targa vera è sul muso (a destra)
        import numpy as np
        from unittest import mock
        a = np.random.default_rng(1).integers(0, 255, (331, 541, 3), dtype=np.uint8)
        e = esito([])
        e["targhe"] = [{"targa_leggibile": False, "dove_veicolo": [200, 640, 330, 750], "dove_targa": [215, 695, 255, 730]}]
        zone = []
        with mock.patch.object(V, "trova_targa", lambda a, b: None):
            V.togli_targhe(a, e, False, [], sfocate=zone)
        x, y, w, h = zone[0]
        self.assertLessEqual(x, 162)
        self.assertGreaterEqual(x + w, 175)       # il muso del furgone (targa vera verso x 162-173)
        self.assertTrue(y <= 236 <= y + h)


if __name__ == "__main__":
    unittest.main()

"""Prove automatiche delle regole su visi, marchi, targhe e rilevatori locali (scelte di Daniele del 30/12/2026).

Uso (dalla cartella del programma, con il Python della pulizia):
  "$HOME/Library/Application Support/AstePulizia/venv/bin/python" -m unittest test_correzione_v4 -v
"""
import os
import sys
import unittest

import numpy as np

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
        pp = [{"tipo": "persona_vera", "viso_riconoscibile": False, "di_spalle": True, "sicuro": True, "viso": [1, 1, 2, 2]},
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
        # dal 31/12/2026 (Daniele, punto 5) solo se il controllo è sicuro che sia un dipinto: aspetto «no»
        p = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "sicuro": True, "aspetto_fotografico": "no",
             "viso": [100, 100, 300, 300]}
        fatto = []
        vv = [{"box": (60, 60, 40, 40), "conf": 0.7}]
        esc = V.escludi_volti(esito([p]), 400, 400)
        vv = [v for v in vv if not any(V.R.dentro(v["box"], r) for r in esc)]      # come R.rileva(a, esc)
        b = V.togli_persone(a, esito([p]), False, fatto, vv)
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

    def test_targa_data_non_leggibile_non_si_tocca(self):
        # Daniele, 1/1/2027 ore 22:23: supera la regola del 30/12 (4656992/186): targa non leggibile, niente fascia
        import numpy as np
        a = np.random.default_rng(0).integers(0, 255, (443, 338, 3), dtype=np.uint8)
        e = esito([])
        e["targhe"] = [{"targa_leggibile": False, "dove_veicolo": [83, 639, 390, 813], "dove_targa": [281, 752, 331, 768]}]
        fatto = []
        from unittest import mock
        with mock.patch.object(V, "trova_targa", lambda a, b: None):
            b = V.togli_targhe(a, e, False, fatto)
        self.assertEqual(fatto, [])
        self.assertTrue(np.array_equal(a, b))



class RilevatoreTarghe(unittest.TestCase):
    """open-image-models (yolo-v9-t-640-license-plate-end2end), Daniele 30/12 sera."""

    def test_targa_sfocata_sul_dopo_non_conta(self):
        import rilevatori as R
        from unittest import mock
        import numpy as np
        a = np.full((300, 400, 3), 120, np.uint8)      # non nera: una zona nera è una targa già coperta dal perito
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
    def test_4596143_niente_fascia_del_paraurti(self):
        # 1/1/2027 ore 22:23: targa non leggibile e non trovata: il veicolo non si copre (niente fascia)
        import numpy as np
        from unittest import mock
        a = np.random.default_rng(1).integers(0, 255, (331, 541, 3), dtype=np.uint8)
        e = esito([])
        e["targhe"] = [{"targa_leggibile": False, "dove_veicolo": [200, 640, 330, 750], "dove_targa": [215, 695, 255, 730]}]
        zone = []
        with mock.patch.object(V, "trova_targa", lambda a, b: None):
            V.togli_targhe(a, e, False, [], sfocate=zone)
        self.assertEqual(zone, [])



FOTO_4658261 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova5_giro3/prima/4658261_32206.jpg")
# risposta di Haiku salvata nel giro 3: la filigrana indicata copre solo «fallcoaste.it», non «www.»
MARCHI_4658261 = [{"portale": "fallco", "descrizione": "logo FALLCO ASTE in alto a sinistra", "dove": [10, 8, 240, 120]},
                  {"portale": "fallco", "descrizione": "filigrana semitrasparente con sito del portale a destra", "dove": [400, 460, 905, 545]},
                  {"portale": "fallco", "descrizione": "scritta di copyright in basso al centro", "dove": [271, 965, 757, 995]}]


class RigaFallco(unittest.TestCase):
    def test_quale_marchio_e_la_filigrana(self):
        f = [V.filigrana_fallco(k) for k in MARCHI_4658261]
        self.assertEqual(f, [False, True, False])
        self.assertTrue(V.filigrana_fallco({"portale": "fallco", "descrizione": "Scritta semitrasparente falco.net.it al centro a destra"}))
        self.assertFalse(V.filigrana_fallco({"portale": "ivg", "descrizione": "scritta www.ivg.it"}))

    def test_riga_intera_dallo_specchio(self):
        # 4658261 (443 px): Haiku indica x 177-401; la scritta è centrata, quindi la riga va almeno da 42 a 401
        x0, y0, x1, y1 = V.riga_fallco((177, 277, 401, 328), 443)
        self.assertLessEqual(x0, 42)
        self.assertGreaterEqual(x1, 401)
        self.assertEqual((y0, y1), (277, 328))

    def test_scritta_finta_tolta_tutta(self):
        # scritta chiara semitrasparente al centro su un fondo a righe; Haiku ne indica solo la metà destra
        import numpy as np
        import cv2 as cv
        H, W = 500, 700
        g = np.random.default_rng(2).normal(150, 12, (H, W)).astype(np.float32)
        g[:, ::40] -= 40
        T = V._modello_www()
        s = 370 / T.shape[1]
        t = cv.resize(T, None, fx=s, fy=s, interpolation=cv.INTER_AREA) / 255.0
        y, x = 230, (W - t.shape[1]) // 2
        a = np.repeat(g[..., None], 3, 2)
        a[y:y + t.shape[0], x:x + t.shape[1]] += (255 - a[y:y + t.shape[0], x:x + t.shape[1]]) * 0.45 * t[..., None]
        a = np.clip(a, 0, 255).astype(np.uint8)
        e = esito([])
        e["marchi"] = [{"portale": "fallco", "descrizione": "scritta fallcoaste.it", "dove": [500, 455, 780, 545]}]
        zone, fatto = [], []
        b, _ = V.togli_marchi(a, e, False, fatto, zone)
        self.assertTrue(any(z[0] <= x and z[2] >= x + t.shape[1] for z in zone), zone)
        # dove c'erano le «www» (primo quarto della scritta) la scritta non c'è più
        q = (slice(y, y + t.shape[0]), slice(x, x + t.shape[1] // 4))
        dentro = t[:, : t.shape[1] // 4] > 0.5
        prima = a[q].mean(2)[dentro].mean() - a[q].mean(2)[~dentro].mean()
        dopo = b[q].mean(2)[dentro].mean() - b[q].mean(2)[~dentro].mean()
        self.assertGreater(prima, 25)
        self.assertLess(abs(dopo), 6)

    @unittest.skipUnless(os.path.exists(FOTO_4658261), "foto della prova da 45 non presente su questo Mac")
    def test_4658261_zona_contiene_www(self):
        # Daniele 30/12 sera: la «w» rimasta sta a sinistra del riquadro di Haiku; la zona pulita e ricontrollata deve
        # coprire tutta la riga «www.fallcoaste.it»
        a = V.C.carica(FOTO_4658261)
        e = esito([])
        e["marchi"] = MARCHI_4658261
        zone, fatto = [], []
        V.togli_marchi(a, e, False, fatto, zone)
        riga = [z for z in zone if z[1] < 300 < z[3]]
        self.assertTrue(riga, zone)
        self.assertLessEqual(min(z[0] for z in riga), 60)      # le «www» (dalla x 60 circa)
        self.assertGreaterEqual(max(z[2] for z in riga), 405)  # fino a «.it»
        self.assertTrue(any("www.fallcoaste.it" in f for f in fatto))
        zz = V.gruppi_zone(zone, *a.shape[:2])
        self.assertTrue(any(R[0] <= 60 and R[2] >= 405 and R[1] <= 290 and R[3] >= 320 for R in zz), zz)


D = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
FOTO_8714 = f"{D}/prova6_giro2/prima/4664139_8714.jpg"
FOTO_4662563 = f"{D}/prova6_giro2/prima/4662563_23369.jpg"
FOTO_4658476 = f"{D}/prova6_giro2/ritagli/4658476_11684_r1.jpg"
TESTA_8714 = (229, 75, 242, 90)          # testa vera, misurata a occhio (foto 250x187)


class VisoFuoriPosto(unittest.TestCase):
    """Daniele, 31/12, punto 1: 4664139/8714, giro 5. Haiku mette il riquadro sopra la testa (sul muro); Vision non trova
    il viso. La testa si prende dalla sagoma; «viso coperto» solo se la zona copre davvero la testa."""

    def test_viso_non_verificato_ferma_la_foto(self):
        self.assertTrue(any("non trovato con certezza" in x for x in V.problemi(esito([]), visi_non_verificati=1)))

    def test_ricontrollo_viso_ingrandito(self):
        e = esito([])
        vz = [[1, 1, 10, 10]]
        self.assertTrue(V.problemi(e, visi_zoom=vz))                                   # nessuna risposta
        e["zoom_visi"] = [{"si_vede": False, "sicuro": False, "cosa_vedi": "confuso"}]
        self.assertTrue(V.problemi(e, visi_zoom=vz))                                   # in dubbio: non approvata
        e["zoom_visi"] = [{"si_vede": True, "sicuro": True, "cosa_vedi": "viso"}]
        self.assertTrue(V.problemi(e, visi_zoom=vz))
        e["zoom_visi"] = [{"si_vede": False, "sicuro": True, "cosa_vedi": "sfocato"}]
        self.assertEqual(V.problemi(e, visi_zoom=vz), [])

    def test_testa_dalla_sagoma(self):
        import numpy as np
        s = np.zeros((200, 200), bool)
        s[50:62, 95:107] = True           # testa 12x12
        s[62:150, 80:122] = True          # corpo
        x, y, w, h = V.testa_della_sagoma(s)
        self.assertTrue(x <= 95 and x + w >= 107 and y <= 50 and y + h >= 62, (x, y, w, h))
        self.assertLess(h, 40)

    @unittest.skipUnless(os.path.exists(FOTO_8714), "foto della prova da 45 non presente su questo Mac")
    def test_8714_riquadro_sopra_la_testa(self):
        import numpy as np
        a = V.C.carica(FOTO_8714)
        H, W = a.shape[:2]
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [860, 200, 925, 330]}
        for larga in (False, True):
            fatto, sf, sv = [], [], []
            V.togli_persone(a, esito([p]), larga, fatto, [], sf, sv)
            if any(f.startswith("viso coperto") for f in fatto):
                m = np.zeros((H, W), bool)
                k = 1.4 if larga else 1.25
                for t in sv:
                    m |= V.C.ellisse((H, W), t, k)
                x0, y0, x1, y1 = TESTA_8714
                self.assertGreaterEqual(m[y0:y1, x0:x1].mean(), 0.8, (larga, sv))
                return
            # 2/1/2027 ore 09:12: foto di 250 px, viso sotto la soglia al primo tentativo: non si tocca
            self.assertIn("persone non toccate: viso troppo piccolo per riconoscere la persona", fatto)
        self.fail("testa non coperta nemmeno al tentativo largo")


FOTO_30687 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova7_giro2/prima/4666744_30687.jpg")
TARGA_30687 = (3160, 2565, 185, 50)     # targa intera dell'auto bianca (x, y, w, h), misurata a occhio sull'originale


class VisoETargaAMeta(unittest.TestCase):
    """Daniele, 31/12 sera: viso di 8714 (giro 6) e targa a metà di 4666744 foto 6 (giro 7)."""

    def test_persona_vera_sicura_non_riconoscibile_si_copre(self):
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True, "viso": [800, 390, 880, 500]}
        self.assertTrue(V.viso_da_coprire(p))
        self.assertFalse(V.viso_ancora(p))                     # sul DOPO non è un problema da sola
        self.assertFalse(V.viso_da_coprire(dict(p, di_spalle=True)))
        self.assertFalse(V.viso_da_coprire(dict(p, dal_dopo=True)))
        self.assertFalse(V.viso_da_coprire(dict(p, tipo="foto_di_famiglia")))

    def test_persona_di_spalle_non_si_tocca(self):
        import numpy as np
        a = np.full((300, 400, 3), 120, np.uint8)
        a[100:250, 300:340] = 40                                # sagoma scura
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "di_spalle": True, "sicuro": True, "viso": [740, 330, 860, 500]}
        fatto, sf, sv = [], [], []
        b = V.togli_persone(a, esito([p]), False, fatto, [], sf, sv)
        self.assertTrue(np.array_equal(a, b))
        self.assertEqual(sv, [])
        self.assertIn("persone non toccate: di spalle o viso già coperto", fatto)

    def test_foto_appesa_senza_viso_non_si_copre(self):
        # Daniele, 2/1/2027 ore 09:12: nella foto appesa si copre solo il viso trovato; mai il riquadro di Haiku
        import numpy as np
        a = np.full((300, 400, 3), 150, np.uint8)
        p = {"tipo": "foto_di_famiglia", "viso_riconoscibile": False, "sicuro": False, "viso": [500, 200, 560, 300]}
        fatto, sf, sv, la = [], [], [], []
        b = V.togli_persone(a, esito([p]), False, fatto, [], sf, sv, [], la)
        self.assertTrue(np.array_equal(a, b))
        self.assertEqual((sf, sv, len(la)), ([], [], 1))
        self.assertEqual(V.problemi(esito([p]), visi_perito=V.millesimi(la, 300, 400), forma=(300, 400)), [])

    # Daniele, 2/1/2027, «VISI, UN BUCO DA CHIUDERE»: un viso riconoscibile per un solo controllo, da 15 px in su
    # (anche solo il riquadro di Haiku), che non si copre perché né Apple Vision né la sagoma lo trovano → da guardare
    def _giudica(self, p, H=800, W=1000):
        a = np.full((H, W, 3), 150, np.uint8)
        fatto, sf, sv, pe, la, av = [], [], [], [], [], []
        b = V.togli_persone(a, esito([p]), False, fatto, [], sf, sv, pe, la, av)
        passo = {"visi_perito": V.millesimi(pe, H, W), "visi_lasciati": V.millesimi(la, H, W), "forma": [H, W],
                 "visi_non_verificati": sum(1 for t in sv if t is None), "scartati_scoperti": av}
        return np.array_equal(a, b), V.problemi_passo(esito([p]), passo)

    def test_buco_viso_100px_sicuro_riconoscibile_senza_vision_ne_sagoma(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True,
                                     "viso": [400, 300, 500, 420]})
        self.assertTrue(intatta)                       # niente copertura alla cieca
        self.assertTrue(any(x.startswith("viso riconoscibile non coperto") for x in pr), pr)

    def test_buco_viso_20px_solo_haiku_riconoscibile(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True,
                                     "viso": [400, 300, 420, 330]})
        self.assertTrue(intatta)
        self.assertTrue(any(x.startswith("viso riconoscibile non coperto") for x in pr), pr)

    def test_buco_viso_20px_zoom_riconoscibile(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": False, "zoom": True, "sicuro": True,
                                     "viso": [400, 300, 420, 330]})
        self.assertTrue(any(x.startswith("viso riconoscibile non coperto") for x in pr), pr)

    def test_buco_viso_20px_non_riconoscibile_resta_approvata(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True,
                                     "viso": [400, 300, 420, 330]})
        self.assertTrue(intatta)
        self.assertEqual(pr, [])

    def test_buco_viso_12px_riconoscibile_sotto_la_soglia(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True,
                                     "viso": [400, 300, 412, 320]})
        self.assertTrue(intatta)
        self.assertEqual(pr, [])

    def test_buco_foto_appesa_20px_riconoscibile(self):
        intatta, pr = self._giudica({"tipo": "foto_di_famiglia", "viso_riconoscibile": True, "sicuro": True,
                                     "viso": [400, 300, 420, 330]})
        self.assertTrue(intatta)
        self.assertTrue(any(x.startswith("viso riconoscibile non coperto") for x in pr), pr)

    def test_buco_foto_appesa_40px_riconoscibile(self):
        intatta, pr = self._giudica({"tipo": "foto_di_famiglia", "viso_riconoscibile": True, "sicuro": True,
                                     "viso": [400, 300, 440, 350]})
        self.assertTrue(intatta)
        self.assertTrue(any(x.startswith("viso non trovato con certezza") for x in pr), pr)

    def test_buco_dipinto_riconoscibile_non_conta(self):
        for extra in ({"aspetto_fotografico": "no"}, {"statuetta": True}):
            p = dict({"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "sicuro": True,
                      "viso": [400, 300, 500, 420]}, **extra)
            intatta, pr = self._giudica(p)
            self.assertTrue(intatta)
            self.assertEqual(pr, [], extra)

    def test_buco_viso_gia_coperto_di_spalle_non_conta(self):
        intatta, pr = self._giudica({"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True,
                                     "di_spalle": True, "viso": [400, 300, 500, 420]})
        self.assertTrue(intatta)
        self.assertEqual(pr, [])

    def test_buco_giudizio_sul_dopo_conta_da_15px_se_riconoscibile(self):
        # ricontrollo sul DOPO: riquadro di Haiku di 20 px, riconoscibile, dove non si è coperto niente
        p = {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [400, 300, 420, 330]}
        self.assertIn("viso ancora riconoscibile o dubbio (1)", V.problemi(esito([p]), forma=(800, 1000)))
        q = dict(p, viso_riconoscibile=False, sicuro=False)   # solo in dubbio, sotto i 30 px: non conta
        self.assertEqual(V.problemi(esito([q]), forma=(800, 1000)), [])

    # Daniele, 2/1/2027 sera («VISI VICINI»): un viso trovato da Vision vale per una persona sola; ogni viso
    # riconoscibile ha la sua copertura sul suo riquadro, altrimenti la foto va «da guardare»
    def _vicini(self, d, sul_ritaglio):
        H, W = 800, 1000
        a = np.full((H, W, 3), 150, np.uint8)
        p1 = {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [300, 300, 400, 425]}
        p2 = dict(p1, viso=[400 + d, 300, 500 + d, 425])
        v2 = (410 + d, 250, 80, 80)                 # il viso della seconda persona, l'unico che Vision trova
        orig = V.volti_nel_riquadro
        V.volti_nel_riquadro = (lambda a_, b: [v2] if b[0] <= v2[0] and v2[0] + v2[2] <= b[2] else []) \
            if sul_ritaglio else (lambda a_, b: [])
        try:
            fatto, sf, sv, pe, la, av = [], [], [], [], [], []
            V.togli_persone(a, esito([p1, p2]), False, fatto, [] if sul_ritaglio else [{"box": v2}], sf, sv, pe, la, av)
        finally:
            V.volti_nel_riquadro = orig
        passo = {"visi_perito": V.millesimi(pe, H, W), "visi_lasciati": V.millesimi(la, H, W), "forma": [H, W],
                 "visi_non_verificati": sum(1 for t in sv if t is None), "scartati_scoperti": av,
                 "zone_visi": V.millesimi(sf, H, W)}
        return sf, V.problemi_passo(esito([]), passo)

    def test_visi_vicini_vision_vale_per_una_persona(self):
        for sul_ritaglio in (False, True):
            for d in (0, 20, 40):
                sf, pr = self._vicini(d, sul_ritaglio)
                self.assertEqual(len(sf), 1, (d, sul_ritaglio, sf))           # solo il viso trovato, una volta
                x = sf[0][0] + sf[0][2] / 2
                self.assertGreater(x, 400 + d, (d, sul_ritaglio))               # cade sulla seconda persona
                self.assertTrue(pr, (d, sul_ritaglio))                          # la prima: da guardare
                self.assertTrue(any("viso" in q for q in pr), pr)

    def test_42142_stessa_persona_da_due_controlli_un_solo_viso(self):
        # primo controllo e ricontrollo descrivono la stessa signora: il viso di Vision vale per tutte e due
        H, W = 800, 1000
        a = np.full((H, W, 3), 150, np.uint8)
        pp = [{"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [475, 410, 497, 438]},
              {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [468, 405, 500, 445],
               "dal_dopo": True, "_controllo": "r1"}]
        fatto, sf, sv, pe, la, av = [], [], [], [], [], []
        V.togli_persone(a, esito(pp), False, fatto, [{"box": (475, 330, 20, 22)}], sf, sv, pe, la, av)
        self.assertEqual(len(sf), 1)
        self.assertEqual((sv, av), ([], []))

    def _uno(self, pp, volti, H=800, W=1000, ritaglio=None):
        a = np.full((H, W, 3), 150, np.uint8)
        orig = V.volti_nel_riquadro
        V.volti_nel_riquadro = ritaglio or (lambda a_, b: [])
        try:
            e = esito(pp)
            V.annota_persone(e)
            fatto, sf, sv, pe, la, av = [], [], [], [], [], []
            b = V.togli_persone(a, e, False, fatto, [{"box": v} for v in volti], sf, sv, pe, la, av)
        finally:
            V.volti_nel_riquadro = orig
        passo = {"visi_perito": V.millesimi(pe, H, W), "visi_lasciati": V.millesimi(la, H, W), "forma": [H, W],
                 "visi_non_verificati": sum(1 for t in sv if t is None), "scartati_scoperti": av,
                 "zone_visi": V.millesimi(sf, H, W)}
        return a, b, fatto, sf, av, V.problemi_passo(esito([]), passo)

    def test_27702_forse_sacra_da_guardare_senza_copertura(self):
        # Daniele, 2/1/2027 notte, punto 1c: «forse un'immagine sacra» → da guardare, con il motivo, senza copertura
        pp = [{"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "aspetto_fotografico": "si", "sicuro": False,
               "viso": [550, 715, 615, 745], "zoom_foto": "dubbio",
               "zoom_foto_nota": "Un viso femminile velato su un foglio stampato, forse un'immagine sacra o santino"},
              {"tipo": "foto_di_famiglia", "viso_riconoscibile": False, "aspetto_fotografico": "dubbio",
               "sicuro": False, "viso": [557, 708, 608, 753], "dal_dopo": True, "_controllo": "r1"}]
        a, b, fatto, sf, av, pr = self._uno(pp, [(560, 540, 60, 60)])
        self.assertTrue(np.array_equal(a, b))
        self.assertEqual(sf, [])
        self.assertTrue(av and all("sacra" in x for x in av), av)
        self.assertTrue(pr)
        self.assertTrue(any("sacra" in x for x in V.problemi(esito(pp), forma=(800, 1000))))

    def test_santino_certo_non_si_copre(self):
        pp = [{"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "aspetto_fotografico": "no", "sicuro": True,
               "viso": [300, 300, 400, 425], "zoom_foto_nota": "santino con la Madonna"}]
        a, b, fatto, sf, av, pr = self._uno(pp, [(320, 260, 60, 60)])
        self.assertEqual((sf, av, pr), ([], [], []))
        self.assertEqual(V.problemi(esito(pp), forma=(800, 1000)), [])

    def test_persone_vere_con_parole_sacre_si_coprono(self):
        # Daniele, 2/1/2027 notte, punto 1a e 1b: viso di 100 px riconoscibile, Vision lo trova
        casi = [("persona_vera", "alle spalle un crocifisso"),
                ("foto_di_famiglia", "non è un santino né un'immagine sacra"),
                ("foto_di_famiglia", "prima comunione, bambina con abito religioso"),
                ("foto_di_famiglia", "un signore accanto a una statua della Madonna")]
        for tipo, nota in casi:
            pp = [{"tipo": tipo, "viso_riconoscibile": True, "sicuro": True, "aspetto_fotografico": "si",
                   "viso": [300, 300, 400, 425], "zoom_foto_nota": nota, "nota": nota}]
            a, b, fatto, sf, av, pr = self._uno(pp, [(310, 250, 80, 80)])
            self.assertEqual(len(sf), 1, (tipo, nota, fatto))
            self.assertFalse(np.array_equal(a, b), nota)
            self.assertEqual(V.problemi(esito(pp), forma=(800, 1000)) != [], True, nota)   # sul PRIMA: si vede

    def test_santino_con_persona_vera_accanto(self):
        # riquadri a 20 pixel: il santino resta, la persona vera si copre
        pp = [{"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "aspetto_fotografico": "no", "sicuro": True,
               "viso": [300, 300, 400, 425], "zoom_foto_nota": "santino di padre Pio"},
              {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [420, 300, 520, 425]}]
        self.assertEqual(V.escludi_volti(esito(pp), 800, 1000)[0][2] < 420, True)
        a, b, fatto, sf, av, pr = self._uno(pp, [(320, 250, 60, 60), (430, 250, 80, 80)])
        self.assertEqual(len(sf), 1, fatto)
        self.assertGreater(sf[0][0], 415)                 # la copertura cade sulla persona vera
        self.assertEqual((av, pr), ([], []))

    def test_segno_sacro_solo_allo_stesso_viso_di_un_altro_controllo(self):
        # punto 1d: il segno non passa alla persona vicina dello stesso controllo; passa allo stesso viso del ricontrollo
        santo = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "aspetto_fotografico": "no",
                 "sicuro": True, "viso": [300, 300, 400, 425], "zoom_foto_nota": "immagine della Madonna"}
        vicina = {"tipo": "foto_di_famiglia", "viso_riconoscibile": True, "sicuro": True, "aspetto_fotografico": "si",
                  "viso": [420, 300, 520, 425]}
        e = V.annota_persone(esito([dict(santo), dict(vicina)]))
        self.assertTrue(V.immagine_sacra(e["persone"][0]))
        self.assertFalse(e["persone"][1].get("sacro") or e["persone"][1].get("sacro_dubbio"))
        e = V.annota_persone(esito([dict(santo), dict(vicina, viso=[305, 300, 405, 425], dal_dopo=True, _controllo="r1")]))
        self.assertTrue(V.sacro_in_dubbio(e["persone"][1]))      # foto di famiglia data per sacra: si guarda
        e = V.annota_persone(esito([dict(santo), dict(santo, zoom_foto_nota="", dal_dopo=True, _controllo="r1")]))
        self.assertTrue(V.immagine_sacra(e["persone"][1]))
        e = V.annota_persone(esito([dict(santo), dict(vicina, tipo="persona_vera", viso=[305, 300, 405, 425],
                                                      dal_dopo=True, _controllo="r1")]))
        self.assertFalse(e["persone"][1].get("sacro") or e["persone"][1].get("sacro_dubbio"))

    def test_nota_sacra(self):
        self.assertEqual(V.sacro_dalla_nota("santino con la Madonna"), "si")
        self.assertEqual(V.sacro_dalla_nota("forse un'immagine sacra"), "dubbio")
        self.assertEqual(V.sacro_dalla_nota("potrebbe essere un santino"), "dubbio")
        self.assertIsNone(V.sacro_dalla_nota("non è un santino né un'immagine sacra"))
        self.assertIsNone(V.sacro_dalla_nota("un signore accanto a una statua della Madonna"))
        self.assertIsNone(V.sacro_dalla_nota("alle spalle un crocifisso"))
        self.assertIsNone(V.sacro_dalla_nota("prima comunione, bambina con abito religioso"))

    def test_due_visi_sovrapposti(self):
        # Daniele, 2/1/2027 notte, punto 2: visi di 100 px spostati di 30 e 50, Vision ne trova uno
        for sp in (30, 50):
            for ritaglio in (False, True):
                p1 = {"tipo": "persona_vera", "viso_riconoscibile": True, "sicuro": True, "viso": [300, 300, 400, 400]}
                p2 = dict(p1, viso=[300 + sp, 300, 400 + sp, 400])
                v = (300 + sp + 10, 245, 80, 70)          # solo il viso della seconda (y in pixel: 240-320)
                rit = (lambda a_, b: [v] if b[0] <= v[0] and v[0] + v[2] <= b[2] else []) if ritaglio else None
                volti = [] if ritaglio else [v]
                # stesso controllo: sono due persone, la prima resta scoperta → da guardare
                a, b, fatto, sf, av, pr = self._uno([p1, dict(p2)], volti, ritaglio=rit)
                self.assertTrue(pr, (sp, ritaglio, fatto))
                # controlli diversi: è la stessa persona, un viso basta
                a, b, fatto, sf, av, pr = self._uno([p1, dict(p2, dal_dopo=True, _controllo="r1")], volti, ritaglio=rit)
                self.assertEqual(len(sf), 1, (sp, ritaglio, fatto))
                self.assertEqual(pr, [], (sp, ritaglio, fatto))

    def test_targa_senza_veicolo_non_si_copre(self):
        loc = {"oggetti": {"veicoli": []}}
        self.assertEqual(V.targhe_yolo_valide([(100, 100, 120, 30)], loc, esito([]), (800, 1000)), [])
        loc = {"oggetti": {"veicoli": [{"box": (50, 60, 300, 200)}]}}
        self.assertEqual(len(V.targhe_yolo_valide([(100, 100, 120, 30)], loc, esito([]), (800, 1000))), 1)

    def test_9453_etichetta_della_cassetta_accanto_all_auto(self):
        loc = {"oggetti": {"veicoli": [{"box": (300, 2450, 700, 500)}]}}
        self.assertEqual(V.targhe_yolo_valide([(92, 2479, 37, 16)], loc, esito([]), (4000, 3000)), [])
        self.assertEqual(len(V.targhe_yolo_valide([(500, 2800, 90, 22)], loc, esito([]), (4000, 3000))), 1)

    def test_42142_decide_l_ocr_fra_due_riquadri(self):
        # YOLO: targa vera quasi quadrata (884, 2060, 158, 113) e striscia della griglia sopra (858, 2054, 189, 25)
        a = np.full((2400, 3200, 3), 150, np.uint8)
        tt = [(884, 2060, 158, 113, "y"), (858, 2054, 189, 25, "y")]
        orig = V.trova_targa
        V.trova_targa = lambda a_, b: [[(900, 2095), (1040, 2095), (1040, 2160), (900, 2160)]]   # scritta della targa
        try:
            out = V.scegli_targhe(a, tt)
        finally:
            V.trova_targa = orig
        self.assertEqual(len(out), 1)
        x, y, w, h = out[0][:4]
        self.assertTrue(x < 900 and x + w > 1040 and y < 2095 and y + h > 2160, out)   # tutta la scritta
        self.assertLessEqual(w * h, 1.6 * 140 * 65, out)                                # grande quanto la targa
        V.trova_targa = lambda a_, b: None
        try:
            self.assertEqual(len(V.scegli_targhe(a, tt)), 2)        # senza scritta letta restano tutti e due
        finally:
            V.trova_targa = orig

    def test_copertura_grande_quanto_la_targa(self):
        a = np.full((800, 1000, 3), 150, np.uint8)
        for larga in (False, True):
            fatto, sf = [], []
            V.togli_targhe(a, esito([]), larga, fatto, [(400, 400, 100, 25)], sf, [])
            self.assertEqual(len(sf), 1)
            x, y, w, h = sf[0]
            self.assertLessEqual(w, 100 * 1.31, larga)
            self.assertLessEqual(h, 25 * 1.71, larga)

    def test_persona_in_dubbio_senza_sagoma_non_si_copre(self):
        # 4659004/1773 (ringhiera) e 4681646/42665 ritaglio 2 (bottiglie): persona o oggetto? Senza una sagoma di
        # persona che lo confermi non si copre (punto 2e)
        import numpy as np
        a = np.full((300, 400, 3), 150, np.uint8)
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [510, 755, 555, 845]}
        fatto, sf, sv = [], [], []
        b = V.togli_persone(a, esito([p]), False, fatto, [], sf, sv)
        self.assertTrue(np.array_equal(a, b))
        self.assertIn("persona non confermata", " ".join(fatto))

    @unittest.skipUnless(os.path.exists(FOTO_8714), "foto della prova da 45 non presente su questo Mac")
    def test_8714_risposta_del_giro_6(self):
        import numpy as np
        a = V.C.carica(FOTO_8714)
        H, W = a.shape[:2]
        p = {"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": True, "viso": [800, 390, 880, 500]}
        for larga in (False, True):
            fatto, sf, sv = [], [], []
            V.togli_persone(a, esito([p]), larga, fatto, [], sf, sv)
            self.assertFalse(any(f.startswith("persone non toccate") for f in fatto), fatto)
            if any(f.startswith("viso coperto") for f in fatto):
                m = np.zeros((H, W), bool)
                for t in sv:
                    m |= V.C.ellisse((H, W), t, 1.4 if larga else 1.25)
                x0, y0, x1, y1 = TESTA_8714
                self.assertGreaterEqual(m[y0:y1, x0:x1].mean(), 0.8, (larga, sv))
                return
        self.fail("testa di 8714 non coperta nemmeno al tentativo largo")

    def test_targa_coperta_a_meta_non_conta(self):
        R = V.R
        self.assertFalse(R.coperta((100, 100, 100, 20), [(150, 90, 210, 130)]))       # metà destra
        self.assertFalse(R.coperta((100, 100, 100, 20), [(108, 90, 210, 130)]))       # 92%
        self.assertTrue(R.coperta((100, 100, 100, 20), [(104, 90, 210, 130)]))        # 96%
        self.assertTrue(R.coperta((100, 100, 100, 20), [(90, 90, 150, 130), (150, 95, 205, 125)]))

    def test_pezzo_di_targa_unito_al_riquadro_di_haiku(self):
        pezzo = [[(3225, 2576), (3344, 2575), (3345, 2612), (3225, 2614)]]
        u = V.unione_targa(pezzo, (2989, 2520, 3287, 2612), [], 4624, 3468)
        self.assertIsNotNone(u)
        self.assertTrue(u[0] <= 2989 and u[2] >= 3345, u)
        intera = [[(100, 100), (290, 100), (290, 140), (100, 140)]]
        self.assertIsNone(V.unione_targa(intera, (110, 95, 280, 145), [], 1000, 1000))

    @unittest.skipUnless(os.path.exists(FOTO_30687), "foto della prova 44 non presente su questo Mac")
    def test_30687_risposta_del_giro_7(self):
        a = V.C.carica(FOTO_30687)
        e = esito([])
        e["targhe"] = [{"targa_leggibile": True, "dove_veicolo": [800, 470, 995, 580], "dove_targa": [862, 545, 948, 565]}]
        fatto, sf = [], []
        V.togli_targhe(a, e, False, fatto, [], sf)
        x, y, w, h = TARGA_30687
        self.assertTrue(V.R.coperta(TARGA_30687, [(zx, zy, zx + zw, zy + zh) for zx, zy, zw, zh in sf]), (fatto, sf))


class LogoFallco(unittest.TestCase):
    """Daniele, 31/12, punti 3 e 4."""

    def test_segno_fallco_basta_per_la_scritta(self):
        # 4658261, giro 4: Haiku dà la filigrana come «altro» («vianca…e.it»)
        k = {"portale": "altro", "descrizione": "Filigrana semitrasparente del sito a destra", "dove": [460, 460, 905, 535]}
        self.assertFalse(V.filigrana_fallco(k))
        self.assertTrue(V.filigrana_fallco(k, True))
        e = esito([])
        e["marchi"] = [{"portale": "fallco", "descrizione": "Logo Fallco Aste in alto a sinistra", "dove": [10, 8, 240, 120]}, k]
        self.assertTrue(V.segni_fallco(e))
        self.assertTrue(V.segni_fallco(esito([]), {"vietata": [(1, 1, 5, 5)]}))
        self.assertFalse(V.segni_fallco(esito([]), {"vietata": []}))
        self.assertFalse(V.filigrana_fallco({"portale": "altro", "descrizione": "logo in alto"}, True))

    @unittest.skipUnless(os.path.exists(FOTO_4658261), "foto della prova da 45 non presente su questo Mac")
    def test_4658261_altro_e_logo(self):
        a = V.C.carica(FOTO_4658261)
        e = esito([])
        e["marchi"] = [{"portale": "fallco", "descrizione": "Logo Fallco Aste in alto a sinistra", "dove": [10, 8, 240, 120]},
                       {"portale": "altro", "descrizione": "Filigrana semitrasparente del sito a destra", "dove": [460, 460, 905, 535]}]
        fatto, zone, info = [], [], {}
        b, _ = V.togli_marchi(a, e, False, fatto, zone, None, info)
        self.assertTrue(any("www.fallcoaste.it" in f for f in fatto), fatto)
        self.assertTrue(info["logo_fallco"])
        self.assertFalse(V.logo_resta(b, info["logo_fallco"]))

    def test_logo_trovato_e_pulito(self):
        for f in (FOTO_4662563, FOTO_4658476, FOTO_4658261):
            if not os.path.exists(f):
                continue
            a = V.C.carica(f)
            c = V.trova_logo_fallco(a)
            self.assertTrue(c, f)
            self.assertTrue(V.logo_resta(a, c), f)               # prima della pulizia il logo c'è
            b, _ = V.togli_logo_fallco(a, c, False)
            self.assertFalse(V.logo_resta(b, c), f)
            self.assertIsNone(V.trova_logo_fallco(b), f)

    def test_niente_logo_su_muro_azzurro_e_tetto_rosso(self):
        import numpy as np
        a = np.zeros((300, 400, 3), np.uint8)
        a[:] = (40, 150, 210)
        a[60:80, 20:120] = (180, 60, 60)        # fascia rossa senza martelletto né lettere
        self.assertIsNone(V.trova_logo_fallco(a))


PROVA9 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova8_giro2")


def _foto(nome):
    from PIL import Image
    import numpy as np
    return np.asarray(Image.open(f"{PROVA9}/prima/{nome}.jpg").convert("RGB")).copy()


def _cambiata_in(a, b, box):
    """La zona in millesimi è cambiata (sfocata) tra a e b?"""
    import numpy as np
    H, W = a.shape[:2]
    x0, y0, x1, y1 = V.box_px(box, H, W)
    return not np.array_equal(a[y0:y1, x0:x1], b[y0:y1, x0:x1])


@unittest.skipUnless(os.path.exists(f"{PROVA9}/prima/4678296_38900.jpg"), "foto della prova 9 non presenti")
class RitrattiInCornice(unittest.TestCase):
    """Daniele, 31/12/2026: ritratti in cornice. Un viso con aspetto fotografico si copre sempre, anche stampa d'epoca;
    nel dubbio si copre; dipinti, disegni, santini e statue no. Basta che lo dica un controllo. Vision dentro una
    cornice si esclude solo se il controllo è sicuro che sia un dipinto, un disegno, un santino o una statua.
    Riquadri presi dalle risposte vere di Haiku nei giri 8 e 9."""

    # 4678296/38900: stampa in bianco e nero a sinistra (giro 9: «quadro», sicuro, e lasciata scoperta)
    P38900 = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "di_spalle": False, "sicuro": True, "viso": [368, 284, 405, 349]}
    # 4670301/13258: ritratto di donna in cornice
    P13258 = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": True, "di_spalle": False, "sicuro": False, "viso": [110, 399, 158, 486]}
    # 4647431/7892: quadro dipinto sopra il camino
    P7892 = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": False, "di_spalle": False, "sicuro": True, "viso": [519, 342, 569, 400]}
    # 4650894/8777: statua della Madonna
    P8777 = {"tipo": "quadro_poster_o_statua", "viso_riconoscibile": False, "di_spalle": False, "sicuro": True, "viso": [88, 628, 158, 790]}

    def test_38900_stampa_d_epoca_fotografica_si_copre(self):
        a = _foto("4678296_38900")
        p = dict(self.P38900, aspetto_fotografico="si")
        self.assertTrue(V.foto_in_cornice(p) and V.viso_da_coprire(p))
        fatto, sf, sv = [], [], []
        b = V.togli_persone(a, esito([p]), False, fatto, [], sf, sv)
        self.assertTrue(_cambiata_in(a, b, p["viso"]))
        self.assertIn("viso del ritratto fotografico in cornice coperto", " ".join(fatto))
        self.assertEqual(len(sf), 1)                             # il viso trovato da Vision ingrandendo, non la cornice
        self.assertEqual(V.escludi_volti(esito([p]), *a.shape[:2]), [])

    def test_38900_basta_uno_dei_controlli(self):
        # primo controllo «no», ritaglio ingrandito «dubbio» → si copre; primo «no» e ricontrollo «si» → la foto si ferma
        a = _foto("4678296_38900")
        p = dict(self.P38900, aspetto_fotografico="no", zoom_foto="dubbio")
        b = V.togli_persone(a, esito([p]), False, [], [], [], [])
        self.assertTrue(_cambiata_in(a, b, p["viso"]))
        r = dict(self.P38900, viso_riconoscibile=True, aspetto_fotografico="si", viso=[365, 255, 410, 340])
        self.assertIn("ritratto fotografico in cornice non coperto (1)", V.problemi(esito([r])))
        # 2/1/2027 ore 09:12: se nessun controllo lo dà riconoscibile o dubbio, il ritratto non coperto non ferma la foto
        self.assertEqual(V.problemi(esito([dict(r, viso_riconoscibile=False)])), [])
        # ... ma non se in quel tentativo il ritratto è già stato coperto
        self.assertEqual(V.problemi(esito([r]), zone_visi=[[350, 240, 420, 360]]), [])
        # al secondo tentativo primo «no» sicuro e ricontrollo «si» nello stesso punto: Vision non si esclude
        primo = dict(self.P38900, aspetto_fotografico="no")
        self.assertEqual(V.escludi_volti(esito([primo, dict(r, dal_dopo=True)]), *a.shape[:2]), [])
        b = V.togli_persone(a, esito([primo, dict(r, dal_dopo=True)]), True, [], [], [], [])
        self.assertTrue(_cambiata_in(a, b, p["viso"]))

    def test_13258_ritratto_in_dubbio_si_copre_e_vision_non_si_esclude(self):
        a = _foto("4670301_13258")
        p = dict(self.P13258, aspetto_fotografico="dubbio")
        self.assertTrue(V.foto_in_cornice(p))
        self.assertEqual(V.escludi_volti(esito([p]), *a.shape[:2]), [])
        b = V.togli_persone(a, esito([p]), False, [], [], [], [])
        self.assertTrue(_cambiata_in(a, b, p["viso"]))
        # anche sicuro «no» ma non sicuro (sicuro: false): il viso trovato da Vision non si esclude
        self.assertEqual(V.escludi_volti(esito([dict(self.P13258, aspetto_fotografico="no")]), *a.shape[:2]), [])

    def test_7892_quadro_dipinto_non_si_tocca(self):
        a = _foto("4647431_7892")
        p = dict(self.P7892, aspetto_fotografico="no", zoom_foto="no")
        self.assertFalse(V.foto_in_cornice(p) or V.viso_da_coprire(p))
        H, W = a.shape[:2]
        esc = V.escludi_volti(esito([p]), H, W)
        self.assertEqual(len(esc), 1)
        x0, y0, x1, y1 = V.box_px(p["viso"], H, W)
        vv = [{"box": (x0, y0, x1 - x0, y1 - y0), "conf": 0.7}]             # viso del dipinto trovato da Vision
        vv = [v for v in vv if not any(V.R.dentro(v["box"], r) for r in esc)]
        fatto = []
        b = V.togli_persone(a, esito([p]), False, fatto, vv)
        self.assertIs(b, a)
        self.assertIn("persone non toccate: quadro, poster o statua", fatto)
        self.assertEqual(V.problemi(esito([p])), [])

    def test_8777_statua_non_si_tocca(self):
        a = _foto("4650894_8777")
        p = dict(self.P8777, aspetto_fotografico="no")
        self.assertFalse(V.viso_da_coprire(p))
        self.assertEqual(len(V.escludi_volti(esito([p]), *a.shape[:2])), 1)
        b = V.togli_persone(a, esito([p]), False, [], [])
        self.assertIs(b, a)
        # il ritaglio ingrandito dice «dubbio»: nel dubbio si copre
        self.assertTrue(V.viso_da_coprire(dict(p, zoom_foto="dubbio")))
        # controllo non sicuro che sia una statua: Vision non si esclude (punto 5)
        self.assertEqual(V.escludi_volti(esito([dict(p, sicuro=False)]), *a.shape[:2]), [])

    def test_ritaglio_ritratto_e_risposta_mancante(self):
        # zoom() prepara un ritaglio «ritratto» per ogni quadro, poster o statua; applica() scrive zoom_foto, e una
        # risposta mancante (errore, tetto) vale «dubbio»
        import json
        import shutil
        import tempfile
        d = tempfile.mkdtemp()
        try:
            os.makedirs(f"{d}/prima")
            shutil.copy(f"{PROVA9}/prima/4678296_38900.jpg", f"{d}/prima/{V.nome_f('4678296/38900')}.jpg")
            shutil.copy(f"{PROVA9}/prima/4647431_7892.jpg", f"{d}/prima/{V.nome_f('4647431/7892')}.jpg")
            righe = [{"id": "4678296/38900", "esito": esito([dict(self.P38900, aspetto_fotografico="no")])},
                     {"id": "4647431/7892", "esito": esito([dict(self.P7892, aspetto_fotografico="no")])}]
            open(f"{d}/controllo_prima.jsonl", "w").write("".join(json.dumps(r) + "\n" for r in righe))
            V.zoom(d, "prima")
            lista = json.load(open(f"{d}/lista_zoom_prima.json"))
            self.assertEqual(sorted(x["chiave"] for x in lista if x["tipo"] == "ritratto"), ["4647431/7892|r0", "4678296/38900|r0"])
            open(f"{d}/zoom_prima.jsonl", "w").write(json.dumps({"chiave": "4678296/38900|r0", "tipo": "ritratto", "stop": "end_turn",
                                                                 "esito": {"aspetto_fotografico": "si", "cosa_e": "foto d'epoca"}}) + "\n")
            V.applica(d, "prima")
            E = {r["id"]: r["esito"] for r in V.leggi_jsonl(f"{d}/controllo_prima.jsonl")}
            self.assertEqual(E["4678296/38900"]["persone"][0]["zoom_foto"], "si")
            self.assertEqual(E["4647431/7892"]["persone"][0]["zoom_foto"], "dubbio")
            self.assertTrue(V.foto_in_cornice(E["4678296/38900"]["persone"][0]))
        finally:
            shutil.rmtree(d)



PROVA11 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova11_giro11")


def _carica(p):
    from PIL import Image
    import numpy as np
    return np.asarray(Image.open(p).convert("RGB")).copy()


NIENTE = {"volti": [], "targhe": [], "targhe_rilevatore": [], "vietata": []}


@unittest.skipUnless(os.path.exists(f"{PROVA11}/prima/4681926_42710.jpg"), "foto del giro 11 non presenti")
class CartelliETarghe(unittest.TestCase):
    """Daniele, 1/1/2027, punti 1 e 2: i cartelli di agenzia si sfocano interi (logo, nome, telefono), anche quello
    piccolo accanto alla porta; una targa che si vede si copre anche se non si legge, in tutti i ritagli della scena.
    Risposte vere di Haiku del giro 11 (controllo e ricontrollo)."""

    # 4681926/42710, controllo del PRIMA: i due cartelli MetriCA dati come marchi «altro», e il ritaglio ingrandito li
    # aveva dati «insegna vera del posto» (zoom false): la foto era passata con i cartelli interi
    MARCHI_42710 = [{"portale": "altro", "descrizione": "Cartello agenzia MetriCA sul muro, sinistra", "dove": [245, 334, 290, 452], "zoom": False},
                    {"portale": "altro", "descrizione": "Cartello agenzia MetriCA con logo e testo VENDE", "dove": [559, 266, 643, 436], "zoom": False}]
    # ricontrollo del DOPO nel giro 11: solo il logo dei due cartelli
    RIC_42710 = [{"portale": "altro", "descrizione": "Logo agenzia MetriCA sul cartello VENDE a destra", "dove": [561, 268, 628, 298], "zoom": False},
                 {"portale": "altro", "descrizione": "Logo agenzia MetriCA sul cartello VENDE a sinistra", "dove": [248, 338, 267, 356], "zoom": False}]
    # 4681811/42753 ritaglio 1: il primo controllo non vede targhe, il ricontrollo sì (due, non leggibili)
    TARGHE_42753_1 = [{"targa_leggibile": False, "dove_veicolo": [277, 723, 341, 797], "dove_targa": [299, 765, 354, 797]},
                      {"targa_leggibile": False, "dove_veicolo": [308, 804, 393, 914], "dove_targa": [325, 870, 380, 905]}]

    def _e(self, **k):
        e = esito([])
        e.update(k)
        return e

    def test_42710_cartelli_non_fermano_la_foto(self):
        # Daniele, 2/1/2027 ore 09:12: cartelli di agenzia, nomi e cassette non si coprono e non fermano la foto
        self.assertEqual(V.problemi(self._e(marchi=self.MARCHI_42710)), [])

    def test_42710_i_cartelli_restano(self):
        a = _carica(f"{PROVA11}/prima/4681926_42710.jpg")
        sf = {"visi": [], "targhe": [], "cartelli": []}
        b, fatto, _, _ = V.correggi(a, self._e(marchi=self.MARCHI_42710), locali=NIENTE, sfocati=sf)
        self.assertFalse(any("cartello" in f for f in fatto), fatto)
        for m in self.MARCHI_42710:
            self.assertFalse(_cambiata_in(a, b, m["dove"]))
        self.assertEqual(sf["cartelli"], [])

    def test_cartello_piccolo_accanto_alla_porta(self):
        a = _carica(f"{PROVA11}/prima/4681926_42710.jpg")
        e = self._e(cartelli=[{"descrizione": "cartellino AFFITTASI con telefono accanto alla porta", "dove": [700, 500, 730, 530]}])
        self.assertEqual(V.problemi(e), [])
        b, _, _, _ = V.correggi(a, e, locali=NIENTE, sfocati={"visi": [], "targhe": [], "cartelli": []})
        self.assertFalse(_cambiata_in(a, b, [700, 500, 730, 530]))

    def test_42702_targa_quadrata_senza_veicolo_non_conta(self):
        # 2/1/2027: YOLO prende il fogliame scuro per una targa di moto (22x17 px): senza veicolo vicino non vale
        loc = {"oggetti": {"veicoli": []}}
        self.assertEqual(V.targhe_yolo_valide([[174, 1439, 22, 17]], loc, self._e(), (1879, 2642)), [])
        # 2/1/2027 sera (punto 2a): anche la targa larga vale solo su un veicolo
        self.assertEqual(len(V.targhe_yolo_valide([[174, 1439, 40, 12]], loc, self._e(), (1879, 2642))), 0)
        loc = {"oggetti": {"veicoli": [{"box": (150, 1380, 80, 120)}]}}
        self.assertEqual(len(V.targhe_yolo_valide([[174, 1439, 22, 17]], loc, self._e(), (1879, 2642))), 1)
        # sul DOPO (foto non cambiata) la stessa falsa targa non manda la foto «da guardare»
        d = V.filtra_dopo({"oggetti": {"veicoli": []}, "targhe_rilevatore": [[174, 1439, 22, 17]]},
                          {"targhe_rilevatore": [[174, 1439, 22, 17]], "volti": []}, [], self._e(), (1879, 2642))
        self.assertEqual(d["targhe_rilevatore"], [])

    def test_cognome_sul_citofono_da_guardare(self):
        # punto 5: cognome leggibile su citofono, porta o cassetta: non si copre, la foto va «da guardare»; i soli nomi
        # di battesimo (4681646/42668: «BECCA», «COLO» sugli adesivi della porta) non contano
        self.assertTrue(any(p.startswith("cognome leggibile") for p in V.problemi(self._e(nomi=[{"testo": "ROSSI sul citofono"}]))))
        for n in ("BECCA", "COLO", "MANUELA", "Possibile targhetta accanto alla porta, testo non leggibile"):
            self.assertEqual(V.problemi(self._e(nomi=[{"testo": n}])), [], n)

    def test_insegna_vera_non_e_un_cartello(self):
        self.assertFalse(V.marchio_cartello({"portale": "altro", "descrizione": "insegna del bar sulla facciata", "dove": [1, 1, 2, 2]}))
        self.assertFalse(V.marchio_cartello({"portale": "ivg", "descrizione": "logo IVG", "dove": [1, 1, 2, 2]}))

    def test_42753_targhe_non_leggibili_non_fermano_il_ritaglio(self):
        # 1/1/2027 ore 22:23: tolto il blocco «targa visibile non coperta, anche se non si legge»
        e = self._e(targhe=self.TARGHE_42753_1)
        self.assertEqual([p for p in V.problemi(e, zone_targhe=[]) if "targa" in p or "veicolo" in p], [])

    def test_42753_targa_leggibile_non_trovata_da_guardare(self):
        # punto 3: si legge (un controllo) ma il punto esatto non si trova: foto «da guardare», niente coperto
        from unittest import mock
        a = _carica(f"{PROVA11}/ritagli/4681811_42753_r1.jpg")
        e = self._e(targhe=[dict(self.TARGHE_42753_1[0], targa_leggibile=True)])
        zone, avvisi = [], []
        with mock.patch.object(V, "trova_targa", lambda a, b: None):
            b = V.togli_targhe(a, e, False, [], sfocate=zone, avvisi=avvisi)
        self.assertEqual(zone, [])
        # 2/1/2027: riquadro di Haiku di 50 px (sotto i 60): non si legge davvero, nessun avviso (4681646/42664)
        self.assertEqual(avvisi, [])
        e = self._e(targhe=[dict(self.TARGHE_42753_1[0], targa_leggibile=True, dove_targa=[250, 740, 380, 800])])
        with mock.patch.object(V, "trova_targa", lambda a, b: None):
            V.togli_targhe(a, e, False, [], sfocate=zone, avvisi=avvisi)
        self.assertEqual((zone, len(avvisi)), ([], 1))

    def test_42753_stessa_scena_nota_con_veicoli(self):
        self.assertTrue(V.VEICOLI.search("Foto da balcone di strada con auto parcheggiate"))
        self.assertTrue(V.VEICOLI.search("Vista dal balcone su strada con auto e scooter"))
        self.assertFalse(V.VEICOLI.search("Foto dal balcone su strada e alberi"))


# ---------------------------------------------------------------- veicoli e foto appese (oggetti.py), 1/1/2027 sera
PROVA12 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova12_giro12")
VUOTO = {"tipo": "foto", "marchi": [], "persone": [], "targhe": [], "nomi": [], "cartelli": []}


def _coperto(centro, zone):
    x, y = centro
    return any(z[0] <= x <= z[0] + z[2] and z[1] <= y <= z[1] + z[3] for z in zone)


G9 = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova8_giro2")


def _haiku(cart, i, f="controllo_ritagli.jsonl"):
    for d in V.leggi_jsonl(f"{cart}/{f}"):
        if d["id"] == i:
            return d["esito"]
    for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl"):
        if d["id"] == i:
            return d["esito"]


def _correggi(path, e):
    a = V.C.carica(path)
    sf = {"visi": [], "targhe": [], "cartelli": []}
    b, fatto, _, zone = V.correggi(a, e, sfocati=sf)
    return a, b, fatto, sf, zone


@unittest.skipUnless(os.path.exists(f"{PROVA12}/perizia/4619893_42819_r1.jpg"), "foto del giro 12 non presenti")
class RegoleDelle2223FotoVere(unittest.TestCase):
    """Daniele, 1/1/2027 ore 22:23 («VEICOLI: SOLO LA TARGA LEGGIBILE»), punto 9: risultati attesi sulle foto vere."""

    def test_42819_foto_pulita_nessun_intervento(self):
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/perizia/4619893_42819_r1.jpg", VUOTO)
        self.assertEqual([k for k, v in sf.items() if v and k not in V.NON_ZONE], [], fatto)

    def test_42749_solo_le_targhe_dei_tre_scooter(self):
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/ritagli/4681811_42749_r1.jpg", _haiku(PROVA12, "4681811/42749#1"))
        for c in [(171, 953), (276, 907), (311, 872)]:
            self.assertTrue(_coperto(c, sf["targhe"]), (c, sf["targhe"]))
        self.assertEqual(sf.get("veicoli", []), [])
        self.assertEqual(len(sf["targhe"]), 3)

    def test_42753_r2_solo_la_targa_dell_auto_scura(self):
        # Daniele, 2/1/2027: la targa del SUV bianco non si legge, resta scoperta e non va «da guardare»
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/ritagli/4681811_42753_r2.jpg", _haiku(PROVA12, "4681811/42753#2"))
        self.assertEqual(len(sf["targhe"]), 1, sf["targhe"])
        self.assertEqual(sf.get("avvisi", []), [])

    def test_42750_solo_visi_sopra_la_soglia(self):
        # 2/1/2027 ore 09:12: niente più foto appese coperte intere; il ritrattino vicino alla finestra ha un viso
        # troppo piccolo (Vision non lo trova nemmeno ingrandendo): non si copre niente
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/ritagli/4681811_42750_r1.jpg", _haiku(PROVA12, "4681811/42750#1"))
        self.assertEqual(sf.get("appese", []) + sf["visi"], [])
        self.assertTrue(np.array_equal(a, b))

    def test_38900_ritratto_coperto_manifesto_resta(self):
        a, b, fatto, sf, zone = _correggi(f"{G9}/prima/4678296_38900.jpg", _haiku(G9, "4678296/38900"))
        self.assertTrue(_coperto((388, 236), sf.get("appese", []) + sf["visi"]))
        self.assertFalse(_coperto((664, 136), sf.get("appese", []) + sf["visi"]), "il manifesto a destra resta")

    def test_42768_testa_coperta_dal_perito_non_si_tocca(self):
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/ritagli/4681618_42768_r2.jpg", _haiku(PROVA12, "4681618/42768#2"))
        self.assertTrue(np.array_equal(a, b), fatto)

    def test_42853_targa_gia_coperta_non_si_tocca(self):
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/prima/4681666_42853.jpg", _haiku(PROVA12, "4681666/42853"))
        self.assertTrue(np.array_equal(a, b), fatto)

    def test_42805_riflesso_senza_viso_non_si_tocca(self):
        e = _haiku(PROVA12, "4681812/42805", "ricontrollo1.jsonl")
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/prima/4681812_42805.jpg", e)
        self.assertTrue(np.array_equal(a, b), fatto)

    def test_42814_statuetta_non_si_tocca(self):
        e = _haiku(PROVA12, "4619893/42814#1", "ricontrollo1.jsonl")
        a, b, fatto, sf, zone = _correggi(f"{PROVA12}/ritagli/4619893_42814_r1.jpg", e)
        self.assertTrue(np.array_equal(a, b), fatto)


class RegoleDelle2223(unittest.TestCase):
    def _o(self, box=(10, 10, 50, 50), **k):
        t = {q: 0.0 for q in V.O.DOMANDE}
        t.update(k)
        return {"domanda": max(t, key=t.get), "punteggio": max(t.values()), "box": list(box), "punteggi": t}

    def test_soglia_di_leggibilita(self):
        R = V.R
        self.assertEqual(R.LARGHEZZA_TARGA, 30)
        self.assertFalse(R.leggibile((0, 0, 29, 10)))
        self.assertTrue(R.leggibile((0, 0, 30, 10)))
        self.assertTrue(R.leggibile((0, 0, 14, 16)))      # targa di scooter, quasi quadrata (42749, terzo scooter)
        self.assertFalse(R.leggibile((0, 0, 12, 9)))

    def test_gia_coperta(self):
        a = np.random.default_rng(2).integers(0, 255, (100, 100, 3), dtype=np.uint8)
        a[10:40, 10:60] = 0
        self.assertTrue(V.R.gia_coperta(a, (10, 10, 50, 30)))
        self.assertFalse(V.R.gia_coperta(a, (50, 50, 40, 40)))

    def test_riflesso_e_statuetta(self):
        e = {"nota": "Balcone; possibile sagoma riflessa nel vetro", "persone": [
            {"tipo": "persona_vera", "viso_riconoscibile": False, "di_spalle": True, "sicuro": False, "viso": [510, 281, 550, 325]}]}
        V.annota_persone(e)
        self.assertFalse(V.viso_da_coprire(e["persone"][0]))
        self.assertFalse(V.viso_ancora(e["persone"][0]))
        e = {"nota": "Corridoio. Statuina di legno sul mobile", "persone": [
            {"tipo": "quadro_poster_o_statua", "aspetto_fotografico": "no", "zoom_foto": "dubbio", "sicuro": False, "viso": [1, 1, 5, 5]}]}
        V.annota_persone(e)
        self.assertFalse(V.foto_in_cornice(e["persone"][0]))
        # un viso riconoscibile nel riflesso si copre come prima
        e = {"nota": "riflesso nel vetro", "persone": [{"tipo": "persona_vera", "viso_riconoscibile": True, "viso": [1, 1, 5, 5]}]}
        V.annota_persone(e)
        self.assertTrue(V.viso_da_coprire(e["persone"][0]))

    def test_foto_appese_solo_con_persone(self):
        A = V.O.appese
        self.assertEqual(len(A([self._o(**{"a photograph stuck on a fridge": 0.45})], 1000, 1000)), 1)
        self.assertEqual(A([self._o(**{"a painting": 0.49, "a portrait": 0.29})], 1000, 1000), [])          # quadro certo
        self.assertEqual(len(A([self._o(**{"a painting": 0.39, "a portrait": 0.28})], 1000, 1000)), 1)      # nel dubbio
        self.assertEqual(A([self._o((0, 0, 200, 200), **{"a painting": 0.29, "a portrait": 0.25})], 1000, 1000), [])  # manifesto
        self.assertEqual(A([self._o((0, 0, 20, 190), **{"a framed photograph": 0.38})], 1000, 1000), [])     # striscia
        self.assertEqual(A([self._o((0, 0, 900, 900), **{"a black and white photograph": 0.15})], 1000, 1000), [])
        self.assertEqual(A([self._o(**{"a photograph stuck on a fridge": 0.21})], 1000, 1000, con_veicoli=True), [])
        self.assertEqual(A([self._o(**{"a framed photograph": 0.2, "a curtain": 0.4})], 1000, 1000), [])     # tenda
        sc = []
        self.assertEqual(A([self._o((0, 0, 490, 490), **{"a portrait": 0.9})], 1000, 1000, sc), [])
        self.assertEqual(len(sc), 1)
        # 2/1/2027 ore 09:12: i ritratti scartati non mandano più la foto «da guardare»
        self.assertEqual(V.scartati_scoperti({"scartati": sc}, {"visi": []}), [])

    def test_cassetta_solo_con_etichetta(self):
        a = np.full((400, 400, 3), 30, np.uint8)
        o = self._o((100, 100, 80, 100), **{"a mailbox": 0.5})
        self.assertEqual(V.O.targhette([o], a), [])
        a[130:140, 120:150] = 240                                           # etichetta chiara
        self.assertEqual(len(V.O.targhette([o], a)), 1)
        self.assertEqual(V.O.targhette([self._o((100, 100, 30, 30), **{"a mailbox": 0.5})], a), [])   # troppo piccola

    def test_il_veicolo_non_si_copre_mai(self):
        a = np.random.default_rng(3).integers(0, 255, (600, 1000, 3), dtype=np.uint8)
        vv = [{"box": [100, 200, 300, 150], "tipo": "auto", "da": "Apple Vision", "s": 0.8},
              {"box": [250, 210, 300, 150], "tipo": "auto", "da": "OWLv2", "s": 0.7}]
        sf = {"visi": [], "targhe": [], "cartelli": []}
        b = V.togli_oggetti(a, {"veicoli": vv}, False, [], sf)
        self.assertTrue(np.array_equal(a, b))
        # due veicoli nello stesso riquadro, una targa trovata: si copre solo la targa
        from unittest import mock
        with mock.patch.object(V.R, "targhe_nel_veicolo", lambda a, b: []):
            b = V.togli_targhe(a, VUOTO, False, [], [(300, 320, 40, 12)], sf["targhe"], vv)
        self.assertEqual(len(sf["targhe"]), 1)
        x, y, w, h = sf["targhe"][0]
        self.assertLess(w * h, 60 * 30)

    def test_persona_vera_non_e_una_foto_appesa(self):
        e = {"persone": [{"tipo": "persona_vera", "viso": [500, 100, 560, 200]}]}
        self.assertTrue(V._persona_dentro((480, 180, 120, 400), e, [], 1000, 1000))
        self.assertFalse(V._persona_dentro((100, 100, 50, 50), e, [], 1000, 1000))

    def test_apple_vision_chiuso_foto_da_guardare(self):
        import subprocess
        from unittest import mock
        finto = subprocess.CompletedProcess([], -4, stdout="", stderr="")
        with mock.patch.object(V.O.subprocess, "run", return_value=finto):
            with self.assertRaises(V.O.OggettiErrore):
                V.O.oggetti_vision(np.zeros((50, 50, 3), np.uint8))

    def test_rete_di_sicurezza(self):
        self.assertTrue(any(p.startswith("coperture oltre") for p in V.problemi(VUOTO, copertura=0.3)))
        self.assertFalse(any(p.startswith("coperture oltre") for p in V.problemi(VUOTO, copertura=0.2)))
        e = dict(VUOTO, targhe=[{"targa_leggibile": False, "dove_targa": [100, 500, 120, 520], "dove_veicolo": [50, 400, 300, 600]}])
        self.assertEqual(V.problemi(e, zone_targhe=[]), [])     # non leggibile e veicolo scoperto: va bene
        self.assertTrue(V.problemi_passo(VUOTO, {"scartati_scoperti": ["targa leggibile per un controllo, ma il punto esatto non si trova"]}))
        # testa del perito rivista dal ricontrollo: non conta
        e = dict(VUOTO, persone=[{"tipo": "persona_vera", "viso_riconoscibile": False, "sicuro": False, "viso": [770, 380, 920, 590]}])
        self.assertTrue(V.problemi(e))
        self.assertFalse(V.problemi(e, visi_perito=[[776, 380, 923, 590]]))


if __name__ == "__main__":
    unittest.main()

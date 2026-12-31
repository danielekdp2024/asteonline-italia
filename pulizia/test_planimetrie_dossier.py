"""Prove di pulizia/planimetrie_dossier.py: una per regola.

    "$HOME/Library/Application Support/AstePulizia/venv/bin/python" -m unittest pulizia/test_planimetrie_dossier.py -v

Le prove delle regole girano ovunque ci siano numpy, Pillow e OpenCV. Quelle che leggono davvero un'immagine (classe
ConILettori) hanno bisogno di Vision, cioè di un Mac: altrove si saltano da sole.
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planimetrie_dossier as D  # noqa: E402


def carattere(px):
    return ImageFont.load_default(size=px)


def pianta(W=1200, H=1700, etichette=True):
    """Una pagina da modulo catastale: cornice, striscia a sinistra con il tecnico, disegno di due stanze al centro."""
    im = Image.new("L", (W, H), 255)
    d = ImageDraw.Draw(im)
    d.rectangle((40, 40, W - 40, H - 40), outline=0, width=2)                 # cornice
    d.rectangle((90, 150, W - 80, H - 90), outline=0, width=2)                # riquadro del disegno
    d.line((180, 150, 180, H - 90), fill=0, width=2)                          # striscia del modulo
    d.text((100, 60), "Compilata da: ROSSI MARIO", fill=0, font=carattere(26))
    d.rectangle((400, 500, 900, 1000), outline=0, width=8)                    # la casa
    d.line((650, 500, 650, 1000), fill=0, width=8)
    d.line((400, 760, 650, 760), fill=0, width=8)
    if etichette:
        d.text((455, 600), "CUCINA", fill=0, font=carattere(30))
        d.text((700, 720), "CAMERA", fill=0, font=carattere(30))
        d.text((470, 860), "BAGNO", fill=0, font=carattere(30))
        d.text((520, 1040), "PIANO PRIMO", fill=0, font=carattere(30))
    return im


class CodiceFiscale(unittest.TestCase):
    def test_intero_spaziato_e_letto_male(self):
        self.assertTrue(D.codice_fiscale("RSSMRA80A01H501U"))
        self.assertTrue(D.codice_fiscale("Richiedente: R S S M R A 8 0 A 0 1 H 5 0 1 U"))
        self.assertTrue(D.codice_fiscale("rssmra80a01h501u"))
        self.assertTrue(D.codice_fiscale("RSSMRA8OA01H5O1U"), "la lettera O al posto dello zero")
        self.assertTrue(D.codice_fiscale("RSS MRA 80A01"), "anche solo il primo pezzo")

    def test_le_scritte_di_una_pianta_non_sono_codici_fiscali(self):
        for t in ("PIANO PRIMO H = 2.70", "Foglio 31 Particella 288 Subalterno 3", "TERRAZZO NON PRATICABILE MA ACCESSIBILE",
                  "CUC./SOGG./PRANZO mq 29,87", "Dichiarazione protocollo n. LT0025319 del 08/02/2005", "SCALA 1:100"):
            self.assertFalse(D.codice_fiscale(t), t)


class Segnali(unittest.TestCase):
    def test_richiedente_tecnico_firma_marchio_telefono(self):
        self.assertIn("richiedente", D.segnale("Richiedente: BIANCHI"))
        self.assertIn("richiedente", D.segnale("Riuhiedente GENTILE"), "anche con una lettera letta male")
        self.assertIn("richiedente", D.segnale("Ditta intestata"))
        self.assertEqual(D.segnale("Compilata da:"), "tecnico, firma o timbro")
        self.assertEqual(D.segnale("firma e timbro"), "tecnico, firma o timbro")
        self.assertEqual(D.segnale("Iscritto all'albo dei geometri"), "tecnico, firma o timbro")
        self.assertEqual(D.segnale("Firmato Da: ROSSI MARIO Emesso Da: ARUBAPEC"), "firma digitale")
        self.assertEqual(D.segnale("www.astegiudiziarie.it"), "marchio o scritta di un sito")
        self.assertEqual(D.segnale("TRIBUNALE DI MILANO"), "marchio o scritta di un sito")
        self.assertEqual(D.segnale("tel. 0773 123456"), "telefono")
        self.assertEqual(D.segnale("studio@esempio.it"), "marchio o scritta di un sito")

    def test_titolo_e_proprieta_solo_con_un_nome(self):
        self.assertEqual(D.segnale("Geom. Mario Rossi"), "titolo seguito da un nome")
        self.assertEqual(D.segnale("ARCH. BIANCHI"), "titolo seguito da un nome")
        self.assertIsNone(D.segnale("ING. CUCINA"), "ING. su una pianta è l'ingresso")
        self.assertEqual(D.segnale("proprietà Bianchi"), "proprietà seguita da un nome")
        self.assertEqual(D.segnale("proprieta' di Verdi Luigi"), "proprietà seguita da un nome")
        self.assertIsNotNone(D.segnale("proprieta' dei sigg. Verdi"))
        self.assertIsNone(D.segnale("altra proprietà"))
        self.assertIsNone(D.segnale("proprietà condominiale"))

    def test_il_motivo_non_riporta_mai_il_testo_letto(self):
        for t in ("Geom. Mario Rossi", "RSSMRA80A01H501U", "Richiedente: BIANCHI LUCA", "proprietà Verdi"):
            m = D.segnale(t)
            for parola in ("rossi", "mario", "rssmra", "bianchi", "luca", "verdi"):
                self.assertNotIn(parola, m.lower())


class Parole(unittest.TestCase):
    def test_le_voci_da_planimetria_passano_anche_lette_male(self):
        for t in ("CUCINA", "Letto 2 mq 15,30", "TERRAZZO NON PRATICABILE", "Leito", "PANNELUI SOLARI", "Uisimpegno",
                  "PIANTA PIANO FUORI TERRA", "locale di sgombero", "H = mt. 2.70", "W.C.", "vano ispezionabile"):
            self.assertEqual(D.parole_ignote(t), [], t)
            self.assertTrue(D.innocua(t), t)

    def test_un_nome_non_passa(self):
        for t in ("ROSSI MARIO", "Bianchi", "Giuseppe Verdi", "Esposito"):
            self.assertTrue(D.parole_ignote(t), t)
            self.assertFalse(D.innocua(t), t)
        self.assertEqual(D.motivo_riga("ROSSI MARIO"), "scritta che non è una parola da planimetria")

    def test_strade_e_paese_dell_asta_non_sono_nomi_di_persone(self):
        self.assertEqual(D.parole_ignote("VIA GIUSEPPE GARIBALDI"), [])
        self.assertEqual(D.parole_ignote("Comune di Sezze"), [])
        self.assertTrue(D.parole_ignote("Sezze"), "senza sapere che è il paese dell'asta, nel dubbio è ignota")
        self.assertEqual(D.parole_ignote("Sezze", D.luoghi_di("LT", "Sezze")), [])
        self.assertEqual(D.parole_ignote("Ufficio provinciale di Latina", D.luoghi_di("LT", "")), [])
        self.assertEqual(D.luoghi_di("RC", "Sant'Agata del Bianco"), ("agata", "bianco", "calabria", "reggio", "sant"))

    def test_una_lettura_di_sole_letterine_non_spiega_niente(self):
        self.assertFalse(D.innocua("II"))
        self.assertFalse(D.innocua(""))
        self.assertTrue(D.innocua("3.30"))
        self.assertTrue(D.innocua("mq 12"))

    def test_una_parola_letta_a_pezzi_si_riunisce(self):
        self.assertEqual(D.parole_ignote("cu cina"), [])
        self.assertEqual(D.parole_ignote("sc he da 0831498"), [])
        self.assertTrue(D.parole_ignote("ros si mario"))

    def test_le_parole_a_lettere_staccate_si_riuniscono(self):
        self.assertEqual(D.parole_ignote("b a g n o"), [])
        self.assertEqual(D.voci_di_casa([("c u c i n a",), ("b a g n o",)]), 2)
        self.assertEqual(D.parole_ignote("R O S S I"), ["rossi"])
        self.assertEqual(D.segnale("R I C H I E D E N T E"), "la parola richiedente, intestatario o ditta")

    def test_tra_piu_pagine_vince_quella_con_le_stanze(self):
        lastrico = [("TERRAZZO NON PRATICABILE", 1.0, "vision", (0, 0, 1, 1), 0), ("PIANTA PIANO 10", 1.0, "vision", (0, 0, 1, 1), 0)]
        casa = [("LETTO mq 17,79", 1.0, "vision", (0, 0, 1, 1), 0), ("CUC./SOGG./PRANZO", 1.0, "vision", (0, 0, 1, 1), 0), ("WC", 1.0, "vision", (0, 0, 1, 1), 0)]
        self.assertEqual(D.stanze_nominate(lastrico), 0)
        self.assertEqual(D.stanze_nominate(casa), 4)

    def test_voci_di_casa(self):
        self.assertEqual(D.voci_di_casa([("CUCINA",), ("Bagno",), ("camera",), ("Camere",), ("12.90",)]), 3)
        self.assertEqual(D.voci_di_casa([("Foglio 12",), ("3",)]), 0)


class Geometria(unittest.TestCase):
    def test_indietro_riporta_i_riquadri_sull_immagine_dritta(self):
        W, H = 300, 200
        im = Image.new("L", (W, H), 255)
        ImageDraw.Draw(im).rectangle((40, 20, 99, 49), fill=0)
        for rot in (0, 90, 180, 270):
            a = np.asarray(im.rotate(rot, expand=True)) < 128
            ys, xs = np.where(a)
            box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
            x0, y0, x1, y1 = D._indietro(box, rot, W, H)
            self.assertTrue(abs(x0 - 40) <= 1 and abs(y0 - 20) <= 1 and abs(x1 - 100) <= 1 and abs(y1 - 50) <= 1, (rot, x0, y0, x1, y1))

    def test_il_ritaglio_tiene_il_disegno_e_lascia_fuori_cornice_striscia_e_intestazione(self):
        x0, y0, x1, y1 = D.riquadro(pianta())
        self.assertLessEqual(x0, 400)
        self.assertLessEqual(y0, 500)
        self.assertGreaterEqual(x1, 900)
        self.assertGreaterEqual(y1, 1000)
        self.assertGreater(x0, 185, "la striscia del modulo resta fuori")
        self.assertGreater(y0, 155, "l'intestazione con il tecnico resta fuori")
        self.assertLess(x1, 1115)
        self.assertGreaterEqual(y1, 1065, "la scritta PIANO PRIMO sotto il disegno entra")

    def test_un_pezzo_di_cornice_non_e_il_disegno(self):
        im = Image.new("L", (1200, 1700), 255)
        d = ImageDraw.Draw(im)
        for y in range(200, 1500, 14):                                         # cornice tratteggiata: le righe lunghe non la prendono
            d.line((150, y, 150, y + 8), fill=0, width=2)
            d.line((1050, y, 1050, y + 8), fill=0, width=2)
        d.line((150, 200, 600, 200), fill=0, width=2)
        d.rectangle((500, 700, 760, 900), outline=0, width=6)                  # il disegno, piccolo, al centro
        d.line((630, 700, 630, 900), fill=0, width=6)
        x0, y0, x1, y1 = D.riquadro(im)
        self.assertTrue(x0 > 300 and x1 < 950 and y0 > 500 and y1 < 1100, (x0, y0, x1, y1))

    def test_il_ritaglio_regge_una_scansione_storta(self):
        storta = pianta().rotate(3, expand=False, fillcolor=255)
        x0, y0, x1, y1 = D.riquadro(storta)
        self.assertGreater(x0, 150)
        self.assertGreater(y0, 150)
        self.assertLess(x1 - x0, 800)
        self.assertLess(y1 - y0, 900)

    def test_senza_disegno_non_c_e_ritaglio(self):
        self.assertIsNone(D.riquadro(Image.new("L", (1000, 1400), 255)))
        solo_testo = Image.new("L", (1000, 1400), 255)
        d = ImageDraw.Draw(solo_testo)
        for k in range(30):
            d.text((80, 80 + 40 * k), "Visura storica per immobile, situazione degli atti", fill=0, font=carattere(22))
        self.assertIsNone(D.riquadro(solo_testo))

    def test_stanze_chiuse_una_pianta_si_una_cornice_aperta_no(self):
        quante, quota = D.stanze(pianta().crop((380, 480, 920, 1100)))
        self.assertEqual(quante, 3)
        self.assertGreater(quota, 0.5)
        aperta = Image.new("L", (800, 1000), 255)                              # il caso di Caltagirone: pezzo di cornice e due scritte
        d = ImageDraw.Draw(aperta)
        d.line((100, 60, 700, 60), fill=0, width=3)
        d.line((700, 60, 700, 950), fill=0, width=3)
        d.text((150, 300), "PLANIMETRIA PIANO TERRA", fill=0, font=carattere(30))
        self.assertEqual(D.stanze(aperta)[0], 0)
        minuscola = Image.new("L", (1000, 1000), 255)
        ImageDraw.Draw(minuscola).rectangle((450, 450, 560, 560), outline=0, width=4)
        self.assertLess(D.stanze(minuscola)[1], 0.12)

    def test_una_foto_non_e_un_disegno(self):
        rng = np.random.default_rng(1)
        foto = Image.fromarray(rng.integers(40, 180, (600, 800), dtype=np.uint8))
        self.assertIn("non è un disegno", D.non_disegno(foto))
        self.assertIsNone(D.non_disegno(pianta().crop((380, 480, 920, 1090))))
        self.assertEqual(D.non_disegno(Image.new("L", (600, 600), 255)), "ritaglio quasi vuoto")

    def test_coperture_senza_originale_i_blocchi_neri_si_i_muri_no(self):
        im = pianta()
        ImageDraw.Draw(im).rectangle((300, 60, 560, 95), fill=0)              # la copertura sul nome
        m = D.coperture(im)
        self.assertTrue(m[70:90, 320:540].all())
        self.assertFalse(m[500:1000, 400:900].any(), "i muri del disegno non sono coperture")

    def test_in_grande_riporta_le_coperture_sull_originale_piu_nitido(self):
        originale = pianta(2400, 3400).convert("RGB")                          # con «ROSSI MARIO» in chiaro
        pulita = pianta(2400, 3400)
        ImageDraw.Draw(pulita).rectangle((190, 110, 800, 190), fill=0)         # la prima pulizia lo ha coperto
        pulita = pulita.resize((1100, round(3400 * 1100 / 2400)), Image.LANCZOS).convert("RGB")
        fatta, coperto, px_mm, origine = D.in_grande(pulita, [(originale, 2400 / 210)])
        self.assertEqual(origine, "originale")
        self.assertEqual(fatta.size, (2400, 3400))
        zona = np.asarray(fatta.convert("L"))[115:185, 200:790]
        self.assertLess(zona.max(), 60, "sotto la copertura non deve restare niente di leggibile")
        self.assertTrue(coperto[150, 500])
        self.assertGreater(np.asarray(fatta.convert("L"))[300:400, 300:1000].min(), 200, "fuori dalla copertura niente nero in più")

    def test_in_grande_se_l_originale_e_un_altra_pagina_resta_la_pagina_pulita(self):
        pulita = pianta().convert("RGB")
        altra = Image.new("RGB", (2400, 3400), "white")
        ImageDraw.Draw(altra).ellipse((500, 500, 1900, 1900), outline="black", width=12)
        fatta, _, _, origine = D.in_grande(pulita, [(altra, 2400 / 210)])
        self.assertEqual(origine, "pagina pulita")
        self.assertEqual(fatta.size, pulita.size)
        self.assertEqual(D.in_grande(pulita, [])[3], "pagina pulita")

    def test_per_il_dossier_misura_e_proporzione(self):
        larga = D.per_il_dossier(Image.new("RGB", (3000, 1500), "white"))
        self.assertEqual(larga.size, (1600, 800))
        alta = D.per_il_dossier(Image.new("RGB", (800, 2400), "white"))
        self.assertLessEqual(alta.size[1] / alta.size[0], D.PROPORZIONE_MAX + 0.01)
        self.assertEqual(alta.mode, "L")


class Scritte(unittest.TestCase):
    MM = 6.0

    def riga(self, testo="ROSSI MARIO"):
        im = Image.new("L", (900, 600), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((100, 100, 800, 500), outline=0, width=6)                  # un muro: non è una scritta
        d.text((300, 280), testo, fill=0, font=carattere(28))
        return im

    def test_una_riga_di_lettere_si_vede_i_muri_no(self):
        trovate = D.scritte(self.riga(), self.MM)                           # due parole: una o due zone, tutte «riga»
        self.assertIn(len(trovate), (1, 2))
        self.assertEqual({tipo for _, tipo in trovate}, {"riga"})
        x0, y0 = min(b[0] for b, _ in trovate), min(b[1] for b, _ in trovate)
        x1 = max(b[2] for b, _ in trovate)
        self.assertTrue(280 <= x0 <= 310 and 440 <= x1 <= 520 and 270 <= y0 <= 295, (x0, y0, x1))
        self.assertEqual(D.scritte(self.riga(""), self.MM), [])

    def test_scritta_che_nessuno_ha_letto_scarta(self):
        vecchio, D.rileggi = D.rileggi, lambda pezzo: []
        try:
            self.assertEqual(D.controlla(self.riga(), self.MM, []), "scritta che i lettori non leggono")
        finally:
            D.rileggi = vecchio

    def test_scritta_letta_come_nome_scarta_letta_come_voce_passa(self):
        im = self.riga()
        zone = [b for b, _ in D.scritte(im, self.MM)]
        box = (min(b[0] for b in zone), min(b[1] for b in zone), max(b[2] for b in zone), max(b[3] for b in zone))
        self.assertIn("può essere un nome", D.controlla(im, self.MM, [("ROSSI MARIO", 1.0, "vision", box, 0)]))
        self.assertIsNone(D.controlla(im, self.MM, [("SOGGIORNO", 1.0, "vision", box, 0)]))
        # una lettura buona e due sbagliate dello stesso punto: nel dubbio si scarta
        self.assertIsNotNone(D.controlla(im, self.MM, [("SOGGIORNO", 1.0, "vision", box, 0), ("ROSSI", 1.0, "vision", box, 90), ("MARIO", 1.0, "vision", box, 180)]))

    def test_il_nome_della_strada_accanto_a_via_non_e_un_nome_di_persona(self):
        via, nome = (340, 1195, 405, 1222), (430, 1193, 560, 1222)             # «VIA» e il nome sulla stessa riga
        righe = [("VIA", 1.0, "vision", via, 0), ("PIREO", 1.0, "vision", nome, 0)]
        self.assertEqual(D.nomi_di_strada(righe), {1})
        in_piedi = [("VIA", 1.0, "vision", (66, 763, 92, 830), 270), ("LITORANEA", 1.0, "vision", (60, 458, 92, 702), 270)]
        self.assertEqual(D.nomi_di_strada(in_piedi), {1})
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("ROSSI", 1.0, "vision", (430, 700, 560, 730), 0)]), set(), "su un'altra riga")
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("ROSSI", 1.0, "vision", (1400, 1193, 1530, 1222), 0)]), set(), "troppo lontano")
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("ROSSI", 1.0, "vision", nome, 270)]), set(), "in un altro verso")
        self.assertEqual(D.nomi_di_strada([("ROSSI", 1.0, "vision", nome, 0)]), set(), "senza «via» resta un nome")
        im = Image.new("L", (900, 600), 255)                                   # e nel controllo: «VIA» e il nome sulla stessa riga
        d = ImageDraw.Draw(im)
        d.text((200, 280), "VIA", fill=0, font=carattere(28))
        d.text((300, 280), "PIREO", fill=0, font=carattere(28))
        b_via, b_nome = d.textbbox((200, 280), "VIA", font=carattere(28)), d.textbbox((300, 280), "PIREO", font=carattere(28))
        self.assertIsNone(D.controlla(im, self.MM, [("VIA", 1.0, "vision", b_via, 0), ("PIREO", 1.0, "vision", b_nome, 0)]))
        self.assertIsNotNone(D.controlla(im, self.MM, [("12", 1.0, "vision", b_via, 0), ("PIREO", 1.0, "vision", b_nome, 0)]))

    def test_due_scritte_affiancate_si_giudicano_una_per_una(self):
        im = Image.new("L", (900, 600), 255)
        d = ImageDraw.Draw(im)
        d.text((200, 280), "SOGGIORNO", fill=0, font=carattere(28))
        d.text((380, 280), "ROSSI", fill=0, font=carattere(28))
        a, b = d.textbbox((200, 280), "SOGGIORNO", font=carattere(28)), d.textbbox((380, 280), "ROSSI", font=carattere(28))
        buona, nome = ("SOGGIORNO", 1.0, "vision", a, 0), ("ROSSI", 1.0, "vision", b, 0)
        self.assertIsNotNone(D.controlla(im, self.MM, [buona, buona, buona, nome]), "tre letture buone non coprono un nome lì accanto")
        self.assertIsNone(D.controlla(im, self.MM, [buona, buona, ("OMROIGGOS", 0.6, "vision", a, 180), ("CAMERA", 1.0, "vision", b, 0)]),
                          "la lettura a rovescio dello stesso punto perde a maggioranza")

    def test_rifila_toglie_la_fetta_nera_dal_bordo(self):
        cop = np.zeros((1000, 800), bool)
        cop[100:130, 100:700] = True                                           # resto di un'intestazione coperta, in alto
        x0, y0, x1, y1 = D.rifila((100, 100, 700, 900), cop)
        self.assertEqual((x0, x1, y1), (100, 700, 900))
        self.assertTrue(130 <= y0 <= 140, y0)
        self.assertEqual(D.rifila((100, 300, 700, 900), cop), (100, 300, 700, 900))

    def test_un_segnale_forte_scarta_da_qualunque_lettore_e_verso(self):
        im = Image.new("L", (900, 600), 255)
        for lettore, verso in (("vision", 0), ("vision", 270), ("tesseract", 90)):
            self.assertEqual(D.controlla(im, self.MM, [("RSSMRA80A01H501U", 0.3, lettore, (0, 0, 10, 10), verso)]), "codice fiscale")
        self.assertIsNone(D.controlla(im, self.MM, [("CUCINA", 1.0, "vision", (0, 0, 10, 10), 0)]))

    def test_timbro_cerchio_con_le_letterine_attorno(self):
        im = Image.new("L", (900, 900), 255)
        d = ImageDraw.Draw(im)
        d.ellipse((330, 330, 570, 570), outline=0, width=3)
        for k in range(24):
            a = 2 * np.pi * k / 24
            x, y = 450 + 100 * np.cos(a), 450 + 100 * np.sin(a)
            d.rectangle((x - 5, y - 7, x + 5, y + 7), fill=0)
        self.assertTrue(D.timbro(im, self.MM))
        rosa = Image.new("L", (900, 900), 255)
        d = ImageDraw.Draw(rosa)
        d.ellipse((330, 330, 570, 570), outline=0, width=3)
        d.line((380, 520, 540, 360), fill=0, width=3)                          # rosa dei venti: cerchio e freccia
        self.assertFalse(D.timbro(rosa, self.MM))


class Catena(unittest.TestCase):
    """Dall'asta alla candidata, con letture finte al posto dei lettori."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.pulite = self.base / "pulite"
        (self.pulite / "pvp" / "LT" / "111").mkdir(parents=True)
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s1.jpg", quality=80)
        self.uscita = self.base / "planimetrie_dossier"
        self.vecchio = D.leggi

    def tearDown(self):
        D.leggi = self.vecchio
        self.tmp.cleanup()

    def letture(self, ovunque, prima=None):
        """Lettore finto: ogni scritta del ritaglio viene «letta» come `ovunque`; la prima dall'alto come `prima`."""
        def finto(im, tesseract=True):
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            return [(prima if prima and k == 0 else ovunque, 1.0, "vision", b, 0) for k, b in enumerate(zone)]
        D.leggi = finto

    def test_pronta_scrive_il_png_solo_nella_cartella_delle_candidate(self):
        self.letture("CUCINA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertEqual(riga["file"], "111.png")
        im = Image.open(self.uscita / "111.png")
        self.assertEqual(im.mode, "L")
        self.assertLess(im.size[0], 1200, "è il ritaglio, non la pagina")
        self.assertEqual(sorted(p.name for p in self.uscita.iterdir()), ["111.png"])

    def test_scartata_non_scrive_niente_e_dice_il_motivo_senza_il_nome(self):
        self.letture("CUCINA", prima="ROSSI MARIO")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("può essere un nome", riga["motivo"])
        self.assertNotIn("ROSSI", riga["motivo"].upper())
        self.assertFalse((self.uscita / "111.png").exists())

    def test_senza_voci_di_casa_non_e_una_pianta(self):
        self.letture("12.50")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("nessuna scritta da pianta di casa", riga["motivo"])

    def test_asta_senza_planimetrie_pulite_e_asta_scartata_alla_prima_pulizia(self):
        self.assertEqual(D.prepara("222", [], self.uscita, self.pulite)["esito"], "mancante")
        reg = [{"id": "9", "asta": "333", "esito": "scartata", "dettaglio": "p1: possibile nome ancora leggibile", "file": ""}]
        riga = D.prepara("333", reg, self.uscita, self.pulite)
        self.assertEqual(riga["esito"], "mancante")
        self.assertIn("possibile nome ancora leggibile", riga["motivo"])

    def test_mai_nella_cartella_che_legge_il_dossier(self):
        vietata = self.base / "AsteServizioProva" / "planimetrie_approvate"
        with self.assertRaises(PermissionError):
            D.salva(Image.new("L", (50, 50), 255), vietata / "111.png")
        self.assertFalse(vietata.exists())
        self.assertEqual(D.main(["--uscita", str(vietata), "111"]), 2)
        self.assertFalse(vietata.exists())

    def test_una_copertura_grande_sul_disegno_scarta(self):
        im = pianta().convert("RGB")
        ImageDraw.Draw(im).rectangle((700, 780, 900, 1000), fill="black")
        im.save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s1.jpg", quality=80)
        self.letture("CUCINA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("copertura nera grande", riga["motivo"])


def _vision_c_e():
    try:
        import Vision  # noqa: F401
        return sys.platform == "darwin"
    except Exception:
        return False


@unittest.skipUnless(_vision_c_e(), "serve Vision (macOS)")
class ConILettori(unittest.TestCase):
    """Letture vere: il codice fiscale si trova anche di fianco e capovolto."""

    def casa(self, scritta=None, giro=0):
        im = pianta(etichette=True).crop((330, 430, 1000, 1110)).convert("RGB")
        if scritta:
            pezzo = Image.new("RGB", (420, 46), "white")
            ImageDraw.Draw(pezzo).text((4, 4), scritta, fill="black", font=carattere(30))
            pezzo = pezzo.rotate(giro, expand=True, fillcolor="white")
            im.paste(pezzo, (im.size[0] - pezzo.size[0] - 8, 8) if giro in (90, 270) else (120, 12))
        return im

    def test_pianta_pulita_passa(self):
        im = self.casa()
        self.assertIsNone(D.controlla(im, 6.0, D.leggi(im)))

    def test_codice_fiscale_dritto_di_fianco_e_capovolto(self):
        for giro in (0, 90, 180, 270):
            im = self.casa("RSSMRA80A01H501U", giro)
            self.assertEqual(D.controlla(im, 6.0, D.leggi(im)), "codice fiscale", "girato di %d gradi" % giro)

    def test_senza_tesseract_il_codice_capovolto_scarta_lo_stesso(self):
        im = self.casa("RSSMRA80A01H501U", 180)                                # Vision da sola lo legge male: resta ignoto
        self.assertIsNotNone(D.controlla(im, 6.0, D.leggi(im, tesseract=False)))

    def test_nome_e_richiedente_di_fianco(self):
        im = self.casa("Richiedente: BIANCHI", 90)
        self.assertIn("richiedente", D.controlla(im, 6.0, D.leggi(im)))
        im = self.casa("ROSSI MARIO", 270)
        self.assertIsNotNone(D.controlla(im, 6.0, D.leggi(im)))

    def test_il_verso_delle_scritte_raddrizza_una_pagina_di_fianco(self):
        im = self.casa().rotate(-90, expand=True)                              # girata di 90 gradi in senso orario
        self.assertEqual(D.verso_delle_scritte(D.leggi(im, tesseract=False)), 90)
        self.assertEqual(D.verso_delle_scritte(D.leggi(self.casa(), tesseract=False)), 0)


if __name__ == "__main__":
    unittest.main()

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

    def test_il_nome_della_via_finisce_a_prop_ditta_eredi_fam_sig(self):
        """Daniele, 02/01/2027: quello che segue «prop.», «propr.», «proprietà», «ditta», «eredi», «fam.», «sig.» non è
        più il nome della via: si controlla come ogni altra scritta."""
        self.assertEqual(D.parole_ignote("Via Roma prop. Rossi Mario"), ["rossi", "mario"])
        self.assertEqual(D.parole_ignote("Via Roma propr. Rossi Mario"), ["rossi", "mario"])
        self.assertEqual(D.parole_ignote("Via Roma proprietà Rossi Mario"), ["rossi", "mario"])
        for t in ("Via Roma ditta Rossi Mario", "Via Roma eredi Rossi Mario", "Via Roma fam. Rossi", "Via Roma famiglia Rossi",
                  "Via Roma sig. Rossi Mario", "Via Roma Sig.ra Rossi", "Via Roma sigg. Rossi"):
            self.assertIn("rossi", D.parole_ignote(t), t)
        for t in ("Via Roma prop. Rossi Mario", "Via Roma fam. Rossi"):
            self.assertFalse(D.innocua(t), t)
            self.assertEqual(D.motivo_riga(t), "scritta che non è una parola da planimetria")
        self.assertEqual(D.parole_ignote("Via Roma altra proprietà"), [], "le voci da planimetria dopo la via passano come prima")

    def test_il_nome_della_via_finisce_al_numero_civico(self):
        self.assertEqual(D.parole_ignote("Via Roma 3 Ferrari Luigi"), ["ferrari", "luigi"])
        self.assertEqual(D.parole_ignote("Via Roma n. 3 Ferrari Luigi"), ["ferrari", "luigi"])
        self.assertEqual(D.parole_ignote("VIA GIUSEPPE GARIBALDI 14/A BIANCHI"), ["bianchi"])
        self.assertFalse(D.innocua("Via Roma 3 Ferrari Luigi"))
        for t in ("Via Roma 3", "Via Roma, 3 - Piano primo", "Via Giuseppe Garibaldi n. 14 int. 2"):
            self.assertEqual(D.parole_ignote(t), [], t)

    def test_via_4_novembre_e_via_xxv_aprile_passano(self):
        """Il numero subito dopo la parola di luogo è del nome della via, non un numero civico."""
        for t in ("Via 4 Novembre", "Via XXV Aprile", "VIA IV NOVEMBRE 12", "Piazza del 25 Aprile", "Via 4 Novembre n. 7 piano terra"):
            self.assertEqual(D.parole_ignote(t), [], t)
            self.assertTrue(D.innocua(t), t)
        self.assertEqual(D.parole_ignote("Via 4 Novembre 7 Rossi"), ["rossi"], "dopo il civico si controlla anche qui")

    def test_dopo_vico_salita_rione_passa_solo_la_via_dell_avviso(self):
        """Daniele, 02/01/2027: la scritta non fa scartare la pagina, ma la pianta è «da guardare» se il nome non è
        quello della via della casa scritto nell'avviso."""
        riga = lambda t: [(t, 1.0, "vision", (0, 0, 100, 30), 0)]
        senza = D.luoghi_di("NA", "Napoli")
        for t in ("Vico Rossi Mario", "Salita Rossi Mario", "Rione Esposito Anna Maria", "Discesa Rossi", "Piazzetta Rossi", "Stradone Rossi"):
            self.assertEqual(D.parole_ignote(t, senza), [], t)
            self.assertTrue(D.via_da_guardare(riga(t), senza), t)
            self.assertTrue(D.via_da_guardare(riga(t)), t)
        casa = D.luoghi_di("NA", "Napoli", "Vico Rossi Mario n. 12")
        self.assertEqual(casa, ("napoli",), "resta l'elenco di prima: la via sta a parte")
        self.assertFalse(D.via_da_guardare(riga("Vico Rossi Mario"), casa), "è la via della casa")
        self.assertFalse(D.via_da_guardare(riga("VICO ROSSI"), casa))
        self.assertTrue(D.via_da_guardare(riga("Salita Esposito Anna"), casa), "un altro nome")
        self.assertTrue(D.via_da_guardare(riga("Vico Rossi Mario Bianchi"), casa), "una parola in più")
        for t in ("Via Rossi Mario", "Vico Napoli", "Salita al piano primo", "Rione 167", "vico", "PIANO PRIMO"):
            self.assertFalse(D.via_da_guardare(riga(t), senza), t)
        self.assertEqual(D.parole_ignote("Vico Rossi prop. Bianchi", casa), ["bianchi"], "la regola di «prop.» vale anche qui")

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


class Didascalia(unittest.TestCase):
    def test_solo_pertinenza(self):
        r = lambda *t: [(x, 1.0, "vision", (0, 0, 1, 1), 0) for x in t]
        self.assertTrue(D.solo_pertinenza(r("DEPOSITO", "TERRAZZA", "h = 2,65")))
        self.assertTrue(D.solo_pertinenza(r("Box auto", "PIANO INTERRATO")))
        self.assertFalse(D.solo_pertinenza(r("CUCINA", "CANTINA")), "c'è anche una stanza di casa")
        self.assertFalse(D.solo_pertinenza(r("H = 2,70", "PIANO TERRA")), "senza nomi non si sa")
        self.assertFalse(D.solo_pertinenza(r("locale")))
        self.assertTrue(D.solo_pertinenza(r("ripostiglio", "fienile", "PIANO TERRA")), "Grosio: ripostiglio e fienile non sono la casa")
        self.assertFalse(D.solo_pertinenza(r("ripostiglio", "fienile", "camera")))
        self.assertFalse(D.solo_pertinenza(r("stalla", "w.c.", "rip.")), "c'è un bagno: lì si abita")
        self.assertFalse(D.solo_pertinenza(r("ripostiglio", "disimpegno")), "senza il nome di una pertinenza non si sa")
        # Assoro 4636764: un appartamento vero, dove sono scritti solo «terrazza», «w.c.», «rip.» e «k»
        self.assertFalse(D.solo_pertinenza(r("terrazza mq 14,00", "w.c.", "rip.", "k", "P. 1°", "h = 280")))
        self.assertFalse(D.solo_pertinenza(r("CANTINA", "ingr.", "dis.")), "appartamento con la cantina disegnata accanto")

    """I dati che il Dossier scrive sotto la planimetria."""

    def test_piani(self):
        self.assertEqual(D.piani_letti(["PIANTA PIANO TERRA"]), ["terra"])
        self.assertEqual(D.piani_letti(["Piano II°", "P.1", "PIANO S1", "primo piano"]), ["interrato", "primo", "secondo"])
        self.assertEqual(D.piani_letti(["PIANO NONO H.2.70MT.", "PIANTA PIANO 10"]), ["nono", "decimo"])
        self.assertEqual(D.piani_letti(["PIANTA PIANO FUORI TERRA", "PIANO SEMINTERRATO"]), ["seminterrato", "fuori terra"])
        self.assertEqual(D.piani_letti([("Pianta Piano Primo", 1.0, "vision", (0, 0, 1, 1), 0)]), ["primo"], "anche dalle righe dei lettori")
        self.assertEqual(D.piani_letti(["pianoforte", "ripiano", "CUCINA", "piano di calpestio"]), [])
        self.assertEqual(D.piani_letti(["Interno 7 Piano 2"]), ["secondo"], "il 7 è l'interno, non il piano")
        self.assertEqual(D.piani_letti(["2° piano", "3^ piano"]), ["secondo", "terzo"])
        # Daniele, 02/01/2027: sottostrada, primo interrato, primo seminterrato e S1 sono piani sotto terra
        self.assertEqual(D.piani_letti(["PIANO TERRA", "PIANO PRIMO SOTTOSTRADA"]), ["interrato", "terra"], "Lissone 4650203: usciva «primo»")
        self.assertEqual(D.piani_letti(["PIANO PRIMO INTERRATO", "1° piano interrato", "primo piano sottostrada"]), ["interrato"])
        self.assertEqual(D.piani_letti(["PIANO PRIMO SEMINTERRATO"]), ["seminterrato"])
        self.assertEqual(D.piani_letti(["Piano secondo sotto strada", "PIANO SOTTO STRADA"]), ["interrato"])
        self.assertEqual(D.piani_letti(["PIANO PRIMO", "PIANO INTERRATO"]), ["interrato", "primo"], "due titoli: due piani")
        self.assertEqual(D.piani_letti(["PIANTA S1 H=2,20m", "PIANO TERRA H=2,75m", "PIANO PRIMO"]), ["interrato", "terra", "primo"], "Zoppola 4677508: «PIANTA S1» non si leggeva")
        r1 = lambda t, x=0: (t, 1.0, "vision", (x, 0, x + 300, 40), 0)
        self.assertEqual(D.piani_letti([r1("PIANTA S1 H=2,20m")]), [], "una sigla letta una volta sola non basta, come «PIANO S1»")
        self.assertEqual(D.piani_letti([r1("PIANTA S1 H=2,20m"), r1("PIANTA S1 H=2,20m", 3)]), ["interrato"])
        self.assertEqual(D.piani_letti([r1("PIANO PRIMO SOTTOSTRADA")]), ["interrato"], "a parole è certo anche letto una volta")
        self.assertTrue(all(v in D.SOTTO for v in D.piani_letti(["PIANO PRIMO SOTTOSTRADA", "PIANTA S1", "PIANO PRIMO SEMINTERRATO"])))

    def test_castel_sant_angelo_il_titolo_scritto_largo_arriva_in_due_pezzi(self):
        """4657566: «PIANO      PRIMO» letto come due scritte, e il piano restava vuoto."""
        due = [("PIANO", 1.0, "vision", (666, 361, 793, 396), 0), ("PRIMO", 1.0, "vision", (847, 362, 968, 396), 0)]
        self.assertEqual(D.piani_letti(due), ["primo"])
        in_piedi = [("PIANO", 1.0, "vision", (100, 300, 135, 430), 90), ("TERRA", 1.0, "vision", (101, 480, 136, 600), 90)]
        self.assertEqual(D.piani_letti(in_piedi), ["terra"])
        lontane = [("PIANO", 1.0, "vision", (666, 361, 793, 396), 0), ("PRIMO", 1.0, "vision", (1200, 362, 1320, 396), 0)]
        self.assertEqual(D.piani_letti(lontane), [], "troppo staccate: non è lo stesso titolo")
        sotto = [("PIANO", 1.0, "vision", (666, 361, 793, 396), 0), ("TERRA", 1.0, "vision", (666, 420, 793, 455), 0)]
        self.assertEqual(D.piani_letti(sotto), [], "una sotto l'altra: non si uniscono")
        # a numero vale la regola di sempre: due letture uguali e nessuna diversa
        numero = [("PIANO", 1.0, "vision", (666, 361, 793, 396), 0), ("2", 1.0, "vision", (830, 362, 850, 396), 0)]
        self.assertEqual(D.piani_letti(numero), [])
        self.assertEqual(D.piani_letti(numero + [(t, c, "tesseract", b, g) for t, c, _, b, g in numero]), ["secondo"])

    def test_il_titolo_del_disegno_dice_di_quale_subalterno_e_la_pagina(self):
        """4653897 e 4653904: stessa perizia, una pagina per subalterno («Pianta sub 4 piano primo»); per l'asta del
        sub 3 usciva la pianta del sub 4."""
        self.assertEqual(D.sub_del_titolo(["Pianta sub 4 piano primo - scala 1:100", "sub 3", "Letto"]), {"4"})
        self.assertEqual(D.sub_del_titolo(["SUB. 25", "PIANO TERRA"]), set(), "Trino: il sub è scritto dentro il disegno, non nel titolo")
        self.assertEqual(D.sub_del_titolo([("Pianta sub 4 piano primo", 0.3, "vision", (0, 0, 9, 9), 0)]), set(), "lettura incerta")
        avviso = {"catasto": {("21", "337", "3")}}
        self.assertEqual(D.certezza({"catasto": set(), "sub_titolo": ["4"], "sub_disegno": ["3", "4"]}, avviso)[0], "altra")
        self.assertEqual(D.certezza({"catasto": set(), "sub_titolo": ["3"], "sub_disegno": ["3", "4"]}, avviso)[0], "incerta")
        self.assertEqual(D.certezza({"catasto": set(), "sub_titolo": ["3", "4"]}, avviso)[0], "incerta", "due titoli: non si sa")
        self.assertEqual(D.certezza({"catasto": set(), "sub_titolo": ["4"]}, {"catasto": {("21", "337", "")}})[0], "incerta",
                         "l'avviso non dà il subalterno: il titolo non basta a dire che è un altro immobile")

    def test_locali_di_casa(self):
        r = lambda *t: [(x, 1.0, "vision", (0, 0, 9, 9), 0) for x in t]
        self.assertTrue(D.locali_di_casa(r("K", "W.C.", "R", "PIANTA PIANO PRIMO")), "Corleone: solo sigle")
        self.assertTrue(D.locali_di_casa(r("wc", "balc.", "h=240")))
        self.assertTrue(D.locali_di_casa(r("rip.", "dis.")))
        self.assertFalse(D.locali_di_casa(r("piano terra", "h. 2.35")), "San Nazzaro Sesia: nessun locale scritto")
        self.assertFalse(D.locali_di_casa(r("PIANO TERRA", "H = 3,00", "N")))

    def test_cura_carpignano_la_descrizione_non_elenca_tutte_le_particelle(self):
        """4675162: il PVP non dà i dati catastali nei suoi campi; nel testo si legge la particella 693 (un'area
        accanto), la casa è sulla 702. Non è «un altro immobile»: la guarda una persona."""
        pagina = {"catasto": {("1", "702", "2")}}
        self.assertEqual(D.certezza(pagina, {"catasto": {("1", "693", "")}, "fonte": "testo"})[0], "incerta")
        self.assertEqual(D.certezza(pagina, {"catasto": {("1", "693", "")}, "fonte": "pvp"})[0], "altra", "l'elenco del PVP è quello del lotto")
        self.assertEqual(D.certezza(pagina, {"catasto": {("1", "693", "")}})[0], "altra", "file degli avvisi vecchio, senza la fonte")
        self.assertEqual(D.certezza(pagina, {"catasto": {("1", "702", "5")}, "fonte": "testo"})[0], "altra", "stessa particella, altro subalterno")
        self.assertEqual(D.certezza(pagina, {"catasto": {("1", "702", "2")}, "fonte": "testo"})[0], "certa")

    def test_oliveto_citra_un_piano_a_numero_letto_in_modi_diversi_resta_vuoto(self):
        """Oliveto Citra 4671814: «Piano II°» a mano, letto «II», «Il», «I» secondo la rotazione, finiva nel registro
        come «primo». Se il numero non è certo il campo resta vuoto."""
        r = lambda t, y=100: (t, 1.0, "vision", (500, y, 760, y + 40), 0)
        self.assertEqual(D.piani_letti([r("Piano II°"), r("Piano Il°", 102), r("Piano II°", 98)]), [], "una lettura non è un numero")
        self.assertEqual(D.piani_letti([r("Piano II°"), r("Piano I°", 102), r("Piano II°", 98)]), [], "due numeri diversi")
        self.assertEqual(D.piani_letti([r("Piano II°")]), [], "una lettura sola non basta")
        self.assertEqual(D.piani_letti([r("Piano II°"), r("Piano II°", 103)]), ["secondo"], "due letture uguali, nessuna contraria")
        self.assertEqual(D.piani_letti([r("Piano II°"), r("Piano II°", 103), r("PIANO 3", 900), r("PIANO 3", 902)]), ["secondo", "terzo"], "due scritte in due punti")
        self.assertEqual(D.piani_letti([r("Piano Primo")]), ["primo"], "a parole è certo anche letto una volta")
        self.assertEqual(D.piani_letti(["Piano Il°", "piano ill"]), [], "un numero romano letto male non è un piano")
        self.assertEqual(D.piani_letti([r("PIANO S1"), r("PIANO S1", 101), r("P.T", 700), r("P.T", 702)]), ["interrato", "terra"])

    def test_foglio_particella_e_subalterno_da_un_testo(self):
        t = D.identificativi
        self.assertEqual(t("Identificato al catasto Fabbricati - Fg. 31, Part. 288, Sub. 3, Categoria A7"), {("31", "288", "3")})
        self.assertEqual(t("NCEU: Foglio 16, particella 299, sub 4, cat. A/2, classe 4, vani 7"), {("16", "299", "4")})
        self.assertEqual(t("foglio 19 mappale 197 subalterni 14 e 15, mappale 200 sub. 4"), {("19", "197", "14"), ("19", "197", "15"), ("19", "200", "4")})
        self.assertEqual(t("(particella n.288 del Fg 31 nel Comune di Sezze)"), {("31", "288", "")})
        self.assertEqual(t("al foglio 90, particella 864, il tutto confinante con via Roma"), {("90", "864", "")})
        self.assertEqual(t("Catasto dei Fabbricati - < Foglio 0031 - Particella 288 - Subalterno 3 >"), {("31", "288", "3")}, "gli zeri davanti non contano")
        self.assertEqual(t("Foglio 5 particella 10 sub 2, e di nuovo foglio 5 particella 10"), {("5", "10", "2")}, "lo stesso immobile scritto due volte")
        self.assertEqual(t("Foglio 12. Appartamento di cinque vani al piano terzo con cantina e box auto, in buono stato, libero, "
                           "riscaldamento autonomo; particella 77"), set(), "un numero lontano è di un'altra frase")
        self.assertEqual(t("il mappale 694 sub 1 è bene comune"), set(), "senza foglio non è un immobile")
        self.assertEqual(t("appartamento al piano 2, interno 7, via Roma 12"), set())

    def test_i_dati_catastali_del_pvp(self):
        pvp = [{"textFoglio": "31", "textParticella": "288", "textSubalterno": "3", "textGraffato": "4", "textSezione": None},
               {"textFoglio": "8", "textParticella": "91", "textSubalterno": None, "textSubParticella": "5"},
               {"textFoglio": "", "textParticella": "12"}, {"textFoglio": "2", "textParticella": "1204", "textSubalterno": ""}]
        self.assertEqual(D.identificativi_del_pvp(pvp), {("31", "288", "3"), ("31", "288", "4"), ("8", "91", "5"), ("2", "1204", "")})
        self.assertEqual(D.identificativi_del_pvp(None), set())
        self.assertEqual(D.leggi_catasto(D.scrivi_catasto({("31", "288", "3"), ("2", "1204", "")})), {("31", "288", "3"), ("2", "1204", "")})

    def test_la_scheda_e_della_casa_in_vendita(self):
        c = D.confronta_catasto
        self.assertEqual(c({("31", "288", "3")}, {("31", "288", "3"), ("31", "288", "4")}), "uguali")
        self.assertEqual(c({("32", "4240", "7")}, {("32", "4240", "12")}), "diversi", "Bucchianico: stesso palazzo, un altro subalterno")
        self.assertEqual(c({("16", "299", "36")}, {("16", "299", "4")}), "diversi", "Oliveto Citra")
        self.assertEqual(c({("5", "77", "1")}, {("5", "78", "1")}), "diversi", "un'altra particella")
        self.assertEqual(c(set(), {("31", "288", "3")}), "incerto", "sulla pianta non si leggono")
        self.assertEqual(c({("31", "288", "3")}, set()), "incerto", "l'avviso non li dà")
        self.assertEqual(c({("90", "864", "2")}, {("90", "864", "")}), "incerto", "il subalterno è scritto da una parte sola")
        self.assertEqual(c({("18", "299", "4")}, {("16", "299", "4")}), "incerto", "cambia solo il foglio: può essere una cifra letta male")
        self.assertEqual(c({("90", "864", "")}, {("90", "864", "")}), "uguali", "un fabbricato senza subalterni")
        self.assertEqual(c({("31", "288", "3"), ("31", "288", "")}, {("31", "288", "4")}), "diversi", "il doppione senza subalterno non confonde")

    def test_sulla_scheda_un_immobile_vale_se_due_letture_concordano(self):
        r = lambda t: (t, 1.0, "vision", (0, 0, 10, 10), 270)
        margine = "Catasto dei Fabbricati - Situazione al 22/07/2025 - < Foglio 31 - Particella %s - Subalterno 3 >"
        self.assertEqual(D.catasto_letto([r(margine % "288"), r(margine % "188"), r(margine % "288"), r(margine % "28")]), {("31", "288", "3")},
                         "le letture con una cifra sbagliata non contano")
        self.assertEqual(D.catasto_letto([r(margine % "288")]), set(), "una lettura sola non basta")
        intestazione = [r("Identificativi Catastali:"), r("Sezione:"), r("Foglio: 32"), r("Particella: 4240"), r("Subalterno: 7")]
        self.assertEqual(D.catasto_letto(intestazione * 2), {("32", "4240", "7")}, "l'intestazione arriva una riga per voce")
        self.assertEqual(D.catasto_letto([r("CUCINA"), r("PIANO TERRA"), r("H = 2,70")] * 4), set())

    def test_il_subalterno_scritto_nel_disegno_e_del_vicino(self):
        # Posta Fibreno 4668132 (Daniele, 02/01/2027): i riquadri sono quelli letti sulla pagina vera
        r = lambda t, b, verso=0: (t, 1.0, "vision", b, verso)
        disegno = (362, 1493, 2169, 2480)
        pagina = [r("Foglio: 1", (900, 436, 1105, 487)), r("Particella: 582", (817, 491, 1150, 537)), r("Subalterno: 5", (817, 536, 1105, 583)),
                  r("Sub. 6", (1286, 1748, 1392, 1786)), r("Sub. 6", (2013, 2096, 2111, 2126)),
                  r("Particella 582 - Subalterno 5 >", (2338, 1415, 2406, 1703), 270)] * 2
        self.assertEqual(D.catasto_letto(pagina, disegno), {("1", "582", "5")}, "vale l'intestazione, non il «Sub. 6» del disegno")
        self.assertEqual(D.righe_dell_intestazione(pagina, disegno)[1], {"6"}, "il 6 del disegno; la riga sul margine, con particella e subalterno, è della casa")
        self.assertEqual(D.catasto_letto(pagina), {("1", "582", "5")}, "anche senza riquadro: «Sub. 6» non sta accanto alla particella")
        avviso = {"catasto": {("1", "582", "6")}}
        e = {"catasto": D.catasto_letto(pagina, disegno), "sub_disegno": ["6"]}
        self.assertEqual(D.certezza(e, avviso)[0], "altra", "l'intestazione dà un altro subalterno: è un altro immobile")
        # l'intestazione non si legge, e il subalterno dell'avviso c'è solo nel disegno: non si sa da dove viene
        solo_disegno = [x for x in pagina if x[0].startswith("Sub.")]
        e = {"catasto": D.catasto_letto(solo_disegno, disegno), "sub_disegno": ["6"]}
        self.assertEqual(e["catasto"], set())
        c, perche = D.certezza(e, avviso)
        self.assertEqual(c, "incerta")
        self.assertIn("solo nel disegno o lontano dall'intestazione", perche)
        # l'intestazione dà foglio e particella, il subalterno si legge solo nel disegno: lo stesso
        e = {"catasto": {("1", "582", "")}, "sub_disegno": ["6"]}
        self.assertIn("solo nel disegno", D.certezza(e, avviso)[1])
        # un subalterno da solo, fuori dal disegno ma lontano dall'intestazione, non si attacca alla particella
        lontano = [r("Foglio: 1", (900, 436, 1105, 487)), r("Particella: 582", (817, 491, 1150, 537)), r("Sub. 6", (300, 3300, 400, 3340))] * 2
        self.assertEqual(D.catasto_letto(lontano, disegno), {("1", "582", "")})
        # la stessa intestazione scritta di fianco (pagina girata): le voci stanno una accanto all'altra
        girata = [r("Foglio: 1", (436, 900, 487, 1105), 90), r("Particella: 582", (380, 817, 430, 1150), 90), r("Subalterno: 5", (330, 817, 378, 1105), 90)] * 2
        self.assertEqual(D.catasto_letto(girata, (1493, 362, 2480, 2169)), {("1", "582", "5")})
        # una riga dentro il disegno con foglio e mappale è del confinante (Legnano: «altra u.i.u. foglio 37 mapp. 1»)
        vicino = [r("Foglio: 36", (900, 436, 1105, 487)), r("Particella: 10", (817, 491, 1150, 537)), r("Subalterno: 710", (817, 536, 1105, 583)),
                  r("ALTRA U.I.U. FOGLIO 37 MAPP. 1", (500, 1800, 900, 1840))] * 2
        self.assertEqual(D.catasto_letto(vicino, disegno), {("36", "10", "710")})
        # una particella scritta da sola a lato del disegno, fuori dal riquadro, è di un confinante (4659779)
        perito = [r("Foglio 61 - Part. 316 - Sub. 3", (1610, 541, 2467, 646)), r("Part. 560", (1004, 1530, 1113, 1992), 270),
                  r("Part. 734", (1800, 2388, 2272, 2519))] * 2
        self.assertEqual(D.catasto_letto(perito, (1078, 971, 3027, 2394)), {("61", "316", "3")})
        # il titolo del perito su due righe: la seconda, senza foglio, sta sotto la prima (4667726)
        due_righe = [r("FOGLIO 22 PART. 76 SUB 9", (794, 506, 1701, 597)), r("PART.LLA 183 - SUB. 1", (877, 710, 1610, 802))] * 2
        self.assertEqual(D.catasto_letto(due_righe, (465, 917, 1973, 2656)), {("22", "76", "9"), ("22", "183", "1")})
        self.assertEqual(D.identificativi("foglio 22 part. lla 183 sub. 1"), {("22", "183", "1")})
        # il ritaglio venuto largo prende dentro la riga sul margine: dice tutto, conta lo stesso (4658301)
        largo = [r("Catasto dei Fabbricati - Comune di X - < Foglio 102 - Particella 1148 - Subalterno 4 >", (2316, 1245, 2391, 2954), 270)] * 2
        self.assertEqual(D.catasto_letto(largo, (764, 74, 2439, 2961)), {("102", "1148", "4")})
        self.assertEqual(D.righe_dell_intestazione(largo, (764, 74, 2439, 2961))[1], set())
        # la riga sul margine con «Foglio» letto male, fuori dal disegno: particella e subalterno insieme non sono
        # di un vicino (4666007)
        male = [r("11/11/2022 - comune di x - < lioglio 27 - particella 69 - subalterno 500 >", (2336, 1542, 2366, 2722), 270)] * 2
        self.assertEqual(D.righe_dell_intestazione(male, (168, 994, 2267, 2588))[1], set())
        # la stessa cosa scritta dentro il disegno, senza foglio, resta di un vicino
        dentro = [r("particella 69 - subalterno 500", (600, 1500, 1200, 1540))] * 2
        self.assertEqual(D.righe_dell_intestazione(dentro, (168, 994, 2267, 2588)), ([], {"500"}))
        # un pezzo della riga sul margine letto senza il foglio non conta: resta l'intestazione
        pezzo = [r("582 - Subalterno 7 >", (2338, 1415, 2406, 1703), 270)] * 2
        self.assertEqual(D.catasto_letto(pagina[:3] * 2 + pezzo, disegno), {("1", "582", "5")})

    def test_le_quattro_parole_recuperate(self):
        for parola in ("MONOLOCALE", "rilevato", "Ricovero", "passo"):
            self.assertTrue(D.nota(D.piano(parola)), parola)
        self.assertEqual(D.parole_ignote("monolocale stato rilevato ricovero passo carraio"), [])

    def test_interno_solo_se_scritto_con_il_piano(self):
        self.assertEqual(D.interno_letto(["INT. 6", "INT. 8", "Piano Secondo int.7"]), "7")
        self.assertEqual(D.interno_letto(["INT. 6"]), "", "da solo accanto a un muro è l'appartamento del vicino")
        self.assertEqual(D.interno_letto(["piano 2 interno 3", "piano 2 int. 4"]), "", "due interni diversi: non è certo")
        self.assertEqual(D.interno_letto(["PIANO TERZO - INTERNO 12A"]), "12a")

    def test_il_piano_scritto_con_l_interno_e_quello_della_casa(self):
        pagina = ["Piano Secondo int.7", "Interno 7 Piano 2", "PIANO S1", "cantina", "piano terra"]
        self.assertEqual(D.piano_dell_interno(pagina), "secondo")
        self.assertEqual(D.piano_dell_interno(["PIANO TERRA", "INT. 6"]), "", "interno non certo: niente piano")
        self.assertEqual(D.piano_dell_interno(["piano 2 int. 3", "piano 3 int. 3"]), "", "due piani per lo stesso interno")

    def test_lo_schema_del_piano_non_e_la_pianta_della_casa(self):
        self.assertTrue(D.schema_del_piano(["Catasto dei Fabbricati - Situazione al 21/07/2011 - Elaborato planimetrico"]))
        self.assertTrue(D.schema_del_piano(["- Elnborato planimetrico"]), "anche letto male")
        self.assertTrue(D.schema_del_piano(["Elaborato planimetrico (piano secondo) con individuazione dell'appartamento sub 14"]))
        self.assertTrue(D.schema_del_piano(["PIANO SECONDO", "schema con individuazione dell'unità immobiliare"]))
        self.assertFalse(D.schema_del_piano(["PLANIMETRIA", "Ultima planimetria in atti", "elaborato grafico", "CUCINA"]))

    def test_tipo_catastale_o_disegno_del_perito(self):
        self.assertEqual(D.tipo_di_pianta(["Agenzia del Territorio", "CATASTO FABBRICATI"]), "catastale")
        self.assertEqual(D.tipo_di_pianta(["NUOVO CATASTO EDILIZIO URBANO"]), "catastale")
        self.assertEqual(D.tipo_di_pianta(["Ultima planimetria in atti"]), "catastale")
        self.assertEqual(D.tipo_di_pianta(["RILIEVO DELLO STATO DI FATTO"]), "disegno del perito")
        self.assertEqual(D.tipo_di_pianta(["ALLEGATO 4 - elaborato grafico"]), "disegno del perito")
        self.assertEqual(D.tipo_di_pianta(["PIANTA PIANO TERRA", "CUCINA"]), "", "se non è certo non si dice")
        # Fara in Sabina 4629471: il rilievo del perito riporta i dati catastali, ma resta un disegno del perito
        self.assertEqual(D.tipo_di_pianta(["Stato rilevato - Pianta piano terra", "Dati catastali: foglio 8 part. 87"]), "disegno del perito")
        self.assertEqual(D.tipo_di_pianta(["Agenzia delle Entrate", "Catasto dei Fabbricati", "Allegato 3 alla perizia"]), "catastale")
        self.assertEqual(D.tipo_di_pianta(["Allegato 2", "N.C.E.U. foglio 8"]), "catastale")

    def test_piu_unita_cucine_e_subalterni(self):
        def r(t, x):
            return (t, 1.0, "vision", (x, 100, x + 120, 130), 0)
        self.assertIn("più cucine", D.piu_unita([r("CUC./SOGG./PRANZO", 100), r("LETTO", 300), r("CUC./SOGG./PRANZO", 600)]))
        self.assertIn("più cucine", D.piu_unita([r("Cucina", 100), r("angolo cottura", 600)]))
        self.assertIsNone(D.piu_unita([r("CUCINA", 100), r("CUCINA", 104), r("cucina", 98), r("BAGNO", 600)]), "la stessa scritta letta più volte è una cucina sola")
        self.assertIsNone(D.piu_unita([r("CUCINA", 100), ("CUCINA", 0.3, "vision", (600, 100, 720, 130), 0), ("CUCINA", 1.0, "tesseract", (900, 100, 1020, 130), 0)]))
        self.assertIn("subalterni", D.piu_unita([r("SUB. 39", 100), r("SUB. 40", 400), r("sub 41", 700)]))
        self.assertIsNone(D.piu_unita([r("sub. 3", 100), r("sub. 5", 700), r("bagno", 400)]), "due subalterni possono essere i vicini")


class Simboli(unittest.TestCase):
    """Il sigillo grigio della firma digitale e le schegge sul bordo."""
    MM = 6.0

    def disco(self, im, cx, cy, raggio=24, tono=150):
        ImageDraw.Draw(im).ellipse((cx - raggio, cy - raggio, cx + raggio, cy + raggio), fill=tono)
        return im

    def test_il_sigillo_grigio_si_riconosce(self):
        im = self.disco(pianta(), 1080, 1180)
        trovati = D.sigilli(im, self.MM)
        self.assertEqual(len(trovati), 1)
        x0, y0, x1, y1 = trovati[0]
        self.assertTrue(1050 <= x0 <= 1062 and 1098 <= x1 <= 1110 and 1150 <= y0 <= 1162, trovati)
        self.assertEqual(D.sigilli(pianta(), self.MM), [], "una pianta nera su bianco non ha sigilli")

    def test_non_sono_sigilli_un_pilastro_grigio_col_suo_contorno_ne_le_scritte_grigie(self):
        im = pianta()
        d = ImageDraw.Draw(im)
        d.rectangle((500, 600, 545, 645), fill=150, outline=0, width=3)        # pilastro campito
        d.text((300, 1300), "Scala 1:100 - scansione sbiadita", fill=150, font=carattere(40))
        self.assertEqual(D.sigilli(im, self.MM), [])

    def test_accanto_a_una_copertura_nera_il_sigillo_si_vede_lo_stesso(self):
        im = self.disco(pianta(), 1080, 1180)
        ImageDraw.Draw(im).rectangle((1060, 900, 1100, 1150), fill=0)          # la fascia nera sopra la coccarda (Latina)
        cop = np.zeros((im.size[1], im.size[0]), bool)
        cop[900:1151, 1060:1101] = True
        self.assertEqual(len(D.sigilli(im, self.MM, cop)), 1)

    def test_il_ritaglio_si_stringe_per_lasciare_fuori_il_sigillo(self):
        im = self.disco(pianta(), 1080, 1180)
        box = D.senza_sigilli((350, 450, 1150, 1250), im, self.MM)
        self.assertIsNotNone(box)
        x0, y0, x1, y1 = box
        self.assertTrue(x1 <= 1056 or y1 <= 1156, box)
        self.assertTrue(x0 <= 400 and y0 <= 500 and x1 >= 900 and y1 >= 1000, "il disegno resta tutto: %s" % (box,))
        self.assertEqual(D.sigilli(im.crop(box), self.MM), [])
        self.assertEqual(D.senza_sigilli((350, 450, 1150, 1250), pianta(), self.MM), (350, 450, 1150, 1250))

    def test_un_sigillo_in_mezzo_al_disegno_scarta(self):
        im = self.disco(pianta(), 780, 640)                                    # dentro una stanza: tagliarlo via rovina la pianta
        self.assertIsNone(D.senza_sigilli((350, 450, 950, 1100), im, self.MM))

    def test_la_scheggia_sul_bordo_si_toglie(self):
        im = Image.new("L", (1000, 1000), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((200, 200, 800, 800), outline=0, width=6)
        d.line((500, 200, 500, 800), fill=0, width=6)
        d.line((100, 4, 900, 4), fill=0, width=3)                              # il resto di una tabella, in alto
        x0, y0, x1, y1 = D.senza_schegge((0, 0, 1000, 1000), im)
        self.assertTrue(7 <= y0 <= 30, y0)
        self.assertEqual((x0, x1, y1), (0, 1000, 1000))

    def test_la_fascia_del_modulo_con_una_copertura_resta_fuori(self):
        im = pianta()                                                          # disegno da y 500 a y 1050 circa
        d = ImageDraw.Draw(im)
        d.rectangle((420, 1120, 760, 1160), fill=0)                            # il nome coperto nel piè di pagina
        d.text((780, 1125), "Formato stampa richiesto: A4", fill=0, font=carattere(26))   # il resto del piè di pagina
        cop = np.zeros((im.size[1], im.size[0]), bool)
        cop[1120:1161, 420:761] = True
        x0, y0, x1, y1 = D.senza_fasce_coperte((350, 450, 1150, 1175), im, cop)
        self.assertTrue(1075 <= y1 < 1120, y1)
        self.assertEqual((x0, y0, x1), (350, 450, 1150))
        self.assertEqual(D.senza_fasce_coperte((350, 450, 1150, 1175), im, np.zeros_like(cop)), (350, 450, 1150, 1175))

    def test_una_copertura_in_mezzo_al_disegno_non_si_taglia_via(self):
        im = pianta()
        cop = np.zeros((im.size[1], im.size[0]), bool)
        cop[700:740, 600:800] = True                                           # in mezzo a una stanza
        self.assertEqual(D.senza_fasce_coperte((350, 450, 1150, 1100), im, cop), (350, 450, 1150, 1100))
        bassa = np.zeros_like(cop)
        bassa[985:1015, 420:760] = True                                        # sul muro in basso: toglierla taglia la pianta
        self.assertEqual(D.senza_fasce_coperte((350, 450, 1150, 1030), im, bassa), (350, 450, 1150, 1030))

    def test_trino_il_quadrato_nero_nell_angolo_diventa_bianco(self):
        """Trino 4669051: nell'angolo del ritaglio restava il quadrato nero che copriva un nome del cartiglio."""
        im = pianta().convert("RGB").crop((350, 450, 1150, 1250))              # il disegno, con il bordo attorno
        d = ImageDraw.Draw(im)
        d.rectangle((0, 700, 70, 799), fill="black")                           # la copertura, in basso a sinistra
        cop = np.zeros((800, 800), bool)
        cop[700:800, 0:71] = True
        fatta = np.asarray(D.senza_toppe(im, cop, 6.0).convert("L"))
        self.assertGreater(int(fatta[705:795, 5:65].min()), 240, "il nero nell'angolo non c'è più")
        self.assertTrue((fatta[50:150, 50:550] < 100).any(), "il disegno è rimasto")
        self.assertIs(D.senza_toppe(im, np.zeros_like(cop), 6.0), im, "senza coperture non cambia niente")

    def test_una_copertura_contro_il_disegno_resta_nera(self):
        im = pianta().convert("RGB").crop((350, 450, 1150, 1250))              # la casa va da (50, 50) a (550, 550)
        d = ImageDraw.Draw(im)
        d.rectangle((0, 250, 60, 330), fill="black")                           # sul bordo, ma tocca il muro di sinistra
        cop = np.zeros((800, 800), bool)
        cop[250:331, 0:61] = True
        fatta = np.asarray(D.senza_toppe(im, cop, 6.0).convert("L"))
        self.assertLess(int(fatta[260:320, 5:40].max()), 30, "lì manca un pezzo di disegno: il nero deve restare")
        grande = np.zeros((800, 800), bool)
        grande[600:800, 0:300] = True                                          # troppo grande per essere una toppa
        d.rectangle((0, 600, 299, 799), fill="black")
        self.assertLess(int(np.asarray(D.senza_toppe(im, grande, 6.0).convert("L"))[650:750, 50:250].max()), 30)

    def test_grosio_una_scritta_tagliata_dal_bordo_entra_tutta(self):
        """Grosio 4581810: il bordo del ritaglio tagliava a metà il titolo «PIANO TERRA» e ne restavano dei pezzi."""
        im = Image.new("L", (1000, 1000), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((200, 300, 800, 800), outline=0, width=6)
        d.line((500, 300, 500, 800), fill=0, width=6)
        d.text((380, 215), "PIANO TERRA", fill=0, font=carattere(40))          # il titolo, da y 220 a y 255 circa
        x0, y0, x1, y1 = D.scritte_intere((150, 240, 850, 850), im, 6.0)       # il bordo in alto passa in mezzo alle lettere
        self.assertTrue(200 <= y0 <= 222, y0)
        self.assertEqual((x0, x1, y1), (150, 850, 850), "gli altri bordi non tagliano niente")
        self.assertFalse(D._inchiostro(np.asarray(im))[y0, 150:850].any(), "sul bordo nuovo non c'è tratto")
        # un muro che esce dal ritaglio non è una scritta: il bordo resta dov'era
        d.line((700, 0, 700, 300), fill=0, width=6)
        self.assertEqual(D.scritte_intere((150, 280, 850, 850), im, 6.0)[1], 280)
        self.assertEqual(D.scritte_intere((150, 270, 850, 850), Image.new("L", (1000, 1000), 255), 6.0), (150, 270, 850, 850))

    def test_pomezia_due_puntini_sul_bordo_non_allargano_il_ritaglio(self):
        """Pomezia 4651124: due puntini della scansione sul bordo destro, e il ritaglio si allargava fino alla cornice."""
        im = Image.new("L", (1000, 1000), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((200, 200, 700, 800), outline=0, width=6)
        d.line((450, 200, 450, 800), fill=0, width=6)
        for y in (330, 610):
            d.rectangle((798, y, 803, y + 2), fill=0)                          # i puntini, a cavallo del bordo
        d.line((835, 0, 835, 1000), fill=0, width=5)                           # la cornice del foglio, poco più in là
        self.assertEqual(D.scritte_intere((150, 150, 800, 850), im, 6.0), (150, 150, 800, 850))
        # e una scritta tagliata sul lato destro si riprende come sugli altri lati, senza arrivare alla cornice
        d.text((770, 480), "h=m.3", fill=0, font=carattere(34))
        x1 = D.scritte_intere((150, 150, 800, 850), im, 6.0)[2]
        self.assertTrue(800 < x1 < 833, x1)

    def test_sotto_la_scheggia_non_resta_l_alone(self):
        im = Image.new("L", (1000, 1000), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((200, 200, 800, 800), outline=0, width=6)
        d.line((500, 200, 500, 800), fill=0, width=6)
        d.line((100, 4, 900, 4), fill=0, width=3)                              # la scheggia…
        d.line((100, 7, 900, 7), fill=200, width=3)                            # …e sotto il grigio chiaro che lascia
        x0, y0, x1, y1 = D.senza_schegge((0, 0, 1000, 1000), im)
        self.assertGreater(int(np.asarray(im)[y0:y0 + 40].min()), 230, "sul bordo nuovo non resta niente: %d" % y0)
        self.assertLess(y0, 40)

    def test_il_muro_sul_bordo_non_e_una_scheggia(self):
        im = Image.new("L", (1000, 1000), 255)
        d = ImageDraw.Draw(im)
        d.rectangle((200, 200, 800, 800), outline=0, width=2)
        d.line((500, 200, 500, 800), fill=0, width=2)
        self.assertEqual(D.senza_schegge((190, 190, 810, 810), im), (190, 190, 810, 810))


class CedeIlPasso(unittest.TestCase):
    def test_non_aspetta_se_stesso_ne_chi_lo_ha_lanciato(self):
        import subprocess
        # il nome cercato sta nel comando della shell che lancia il giro: non deve restare ad aspettare se stesso
        codice = "import sys; sys.path.insert(0, %r); import planimetrie_dossier as D; print(D.in_attesa('segnale-di-prova-xyz', pausa=1))" % str(Path(D.__file__).parent)
        r = subprocess.run("%s -c %s # segnale-di-prova-xyz" % (__import__("shlex").quote(sys.executable), __import__("shlex").quote(codice)), shell=True, capture_output=True, text=True, timeout=120)
        self.assertEqual(r.stdout.strip(), "0", r.stderr[-300:])

    def test_aspetta_un_altro_giro_e_riparte_quando_finisce(self):
        import subprocess
        altro = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(3)  # altro-giro-di-prova-xyz"])
        try:
            self.assertGreaterEqual(D.in_attesa("altro-giro-di-prova-xyz", pausa=1), 1)
        finally:
            altro.wait()
        self.assertEqual(D.in_attesa("altro-giro-di-prova-xyz", pausa=1), 0)
        self.assertEqual(D.in_attesa(""), 0)

    def test_cede_il_passo_a_piu_lavori(self):
        import subprocess
        altro = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(3)  # secondo-lavoro-di-prova-xyz"])
        try:
            self.assertGreaterEqual(D.in_attesa(["un-lavoro-che-non-c-e-xyz", "secondo-lavoro-di-prova-xyz"], pausa=1), 1)
        finally:
            altro.wait()
        self.assertEqual(D.in_attesa(["un-lavoro-che-non-c-e-xyz", "secondo-lavoro-di-prova-xyz"], pausa=1), 0)
        self.assertEqual(D.in_attesa([]), 0)


class DentroUnPdf(unittest.TestCase):
    def test_le_pagine_con_una_pianta_dentro_una_perizia(self):
        testo = Image.new("L", (1000, 1400), 255)
        d = ImageDraw.Draw(testo)
        for k in range(30):
            d.text((80, 80 + 40 * k), "Il bene oggetto di stima risulta composto da ingresso e", fill=0, font=carattere(22))
        rng = np.random.default_rng(2)
        foto = Image.fromarray(rng.integers(40, 180, (1400, 1000), dtype=np.uint8))
        with tempfile.TemporaryDirectory() as c:
            f = Path(c) / "perizia.pdf"
            testo.convert("RGB").save(f, save_all=True, append_images=[foto.convert("RGB"), pianta().convert("RGB"), testo.convert("RGB")])
            self.assertEqual(D.pagine_con_pianta(f), [3])
            self.assertEqual(D.main(["--cerca-in-pdf", str(f)]), 0)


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

    def test_la_pianta_tagliata_dal_bordo(self):
        """Daniele, 02/01/2027: una linea o una scritta tagliata dal bordo, o un pezzo di testata. La bussola no."""
        mm = 8.0                                            # pixel per millimetro
        box = (400, 300, 1400, 1100)

        def pagina(*segni):
            im = Image.new("L", (2000, 1500), 255)
            d = ImageDraw.Draw(im)
            d.rectangle((500, 400, 1300, 1000), outline=0, width=6)      # la casa, tutta dentro il ritaglio
            d.line((900, 400, 900, 1000), fill=0, width=6)
            for s in segni:
                s(d)
            return im

        taglia = lambda im, **k: D.tagliata(k.pop("box", box), im, k.pop("coperto", None), mm, **k)
        self.assertIsNone(taglia(pagina()), "una pianta intera")
        muro = lambda d: d.line((1300, 700, 1600, 700), fill=0, width=6)
        self.assertEqual(taglia(pagina(muro)), "una linea del disegno è tagliata dal bordo", "un muro esce a destra")
        sbieco = lambda d: d.line((700, 1000, 820, 1300), fill=0, width=5)
        self.assertEqual(taglia(pagina(sbieco)), "una linea del disegno è tagliata dal bordo", "anche di sbieco, in basso")
        fine = lambda d: d.line((1300, 700, 1395, 700), fill=0, width=6)
        self.assertIsNone(taglia(pagina(fine)), "finisce prima del bordo")
        sul_bordo = lambda d: d.line((300, 300, 1500, 300), fill=0, width=3)
        self.assertIsNone(taglia(pagina(sul_bordo)), "una riga che corre lungo il bordo è la cornice")
        cornice = lambda d: d.line((460, 100, 460, 1400), fill=0, width=3)
        self.assertIsNone(taglia(pagina(cornice)), "nell'angolo passa la cornice del modulo")
        coperto = np.zeros((1500, 2000), bool)
        coperto[650:750, 1350:1500] = True
        self.assertIsNone(taglia(pagina(muro), coperto=coperto), "sotto una copertura nera non si conta")
        # la bussola tagliata non conta: la rosa dei venti (un cerchio tracciato) o la freccia con «N» accanto
        rosa = lambda d: (d.ellipse((1352, 652, 1448, 748), outline=0, width=3), d.line((1400, 640, 1400, 760), fill=0, width=3),
                          d.line((1340, 700, 1460, 700), fill=0, width=3))
        self.assertIsNone(taglia(pagina(rosa)), "la rosa dei venti a cavallo del bordo")
        freccia = lambda d: d.line((1320, 500, 1500, 500), fill=0, width=4)
        self.assertEqual(taglia(pagina(freccia)), "una linea del disegno è tagliata dal bordo",
                         "un pezzo staccato dalla casa è disegno lo stesso (la scala di Roma 4672005)")
        nord = [("N", 1.0, "vision", (1430, 440, 1460, 480), 0)]
        self.assertIsNone(taglia(pagina(freccia), intera=nord), "la freccia del nord, con «N» letto accanto")
        lontano = [("Nord", 1.0, "vision", (1260, 400, 1320, 430), 0)]
        self.assertIsNone(taglia(pagina(freccia), intera=lontano), "«Nord» scritto a due centimetri")
        # la scritta a cavallo del bordo, con il tratto che passa davvero
        lettere = lambda d: [d.rectangle((x, 1085, x + 14, 1115), fill=0) for x in range(800, 1000, 24)]
        titolo = [("PIANO PRIMO", 1.0, "vision", (795, 1083, 1000, 1117), 0)]
        self.assertEqual(taglia(pagina(lettere), intera=titolo), "una scritta è tagliata dal bordo")
        self.assertIsNone(taglia(pagina(), intera=titolo), "il riquadro letto sporge, ma il tratto non passa il bordo")
        dentro = [("PIANO PRIMO", 1.0, "vision", (795, 1040, 1000, 1074), 0)]
        self.assertIsNone(taglia(pagina(), intera=dentro), "una scritta tutta dentro")
        # un pezzo della testata del modulo nel ritaglio; la riga sul margine con i dati catastali no
        testata = [("alla dichiarazione presentata all'Ufficio Tecnico Erariale", 0.9, "vision", (10, 10, 600, 40), 0)]
        self.assertEqual(taglia(pagina(), righe=testata), "nel ritaglio resta un pezzo della testata del modulo")
        sulla_pagina = [("Planimetria dell'immobile situato nel Comune di", 0.9, "vision", (450, 320, 1200, 350), 0)]
        self.assertEqual(taglia(pagina(), intera=sulla_pagina), "nel ritaglio resta un pezzo della testata del modulo")
        fuori = [("Agenzia del Territorio", 0.9, "vision", (450, 100, 1200, 140), 0)]
        self.assertIsNone(taglia(pagina(), intera=fuori), "la testata fuori dal ritaglio non conta")
        margine = [("Catasto dei Fabbricati - Situazione al 02/10/2025 - Foglio 1 - Particella 2 - Subalterno 3", 0.9, "vision", (10, 10, 900, 40), 0)]
        self.assertIsNone(taglia(pagina(), righe=margine), "la riga sul margine non è la testata")
        # il bordo del ritaglio è il bordo della pagina: conta il tratto che ci arriva
        al_bordo = lambda d: d.line((1300, 700, 1999, 700), fill=0, width=6)
        self.assertEqual(taglia(pagina(al_bordo), box=(400, 300, 2000, 1100)), "una linea del disegno è tagliata dal bordo")
        self.assertIsNone(taglia(pagina(), box=(400, 300, 2000, 1100)))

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

    def test_il_titolo_di_un_piano_porta_dentro_il_suo_disegno(self):
        def due_piani(titolo):
            im = Image.new("L", (1200, 1700), 255)
            d = ImageDraw.Draw(im)
            for alto in (200, 820):                                            # due piani uguali, lontani 220 px
                d.rectangle((300, alto, 800, alto + 400), outline=0, width=8)
                d.line((550, alto, 550, alto + 400), fill=0, width=8)
            d.text((390, 215), "CUCINA", fill=0, font=carattere(30))
            if titolo:
                d.text((400, 690), "PIANO SOTTOTETTO", fill=0, font=carattere(30))
            return im
        con = D.riquadro(due_piani(True))
        self.assertLessEqual(con[1], 200)
        self.assertGreaterEqual(con[3], 1220, "titolo dentro e disegno fuori: mancherebbe un piano")
        senza = D.riquadro(due_piani(False))                                   # senza titolo il pezzo lontano resta fuori, come prima
        self.assertTrue(senza[3] < 800 or senza[1] > 650, senza)

    def test_i_piani_lontani_nella_stessa_cornice_stanno_insieme(self):
        def scheda(cornice):
            im = Image.new("L", (1200, 1700), 255)
            d = ImageDraw.Draw(im)
            for alto in (250, 950):                                            # due piani lontani 300 px, senza titoli
                d.rectangle((350, alto, 850, alto + 400), outline=0, width=8)
                d.line((600, alto, 600, alto + 400), fill=0, width=8)
            d.text((390, 265), "CUCINA", fill=0, font=carattere(30))
            if cornice:                                                        # il riquadro del disegno, come sulle schede del catasto
                d.rectangle((100, 120, 1100, 1580), outline=0, width=3)
            return im
        con = D.riquadro(scheda(True))
        self.assertLessEqual(con[1], 250)
        self.assertGreaterEqual(con[3], 1350, "stessa cornice: i due piani vanno insieme")
        self.assertGreater(con[0], 100, "la cornice non entra nel ritaglio")
        senza = D.riquadro(scheda(False))                                      # senza cornice non si sa se è la stessa unità: resta fuori
        self.assertTrue(senza[3] < 950 or senza[1] > 650, senza)

    def test_la_pianta_che_finisce_sotto_una_copertura_e_monca(self):
        mm = 300 / 25.4
        im = pianta()                                                          # la casa: x 400-900, y 500-1000, muri a x 400, 650, 900
        ImageDraw.Draw(im).rectangle((300, 900, 1000, 1100), fill=0)           # la copertura mangia il fondo della casa
        cop = np.zeros((im.size[1], im.size[0]), bool)
        cop[900:1101, 300:1001] = True
        self.assertTrue(D.monca((380, 480, 920, 898), im, cop, mm))
        intera = pianta()                                                      # la stessa copertura, ma sotto la casa
        ImageDraw.Draw(intera).rectangle((300, 1100, 1000, 1300), fill=0)
        sotto = np.zeros_like(cop)
        sotto[1100:1301, 300:1001] = True
        self.assertFalse(D.monca((380, 480, 920, 1090), intera, sotto, mm))
        piccola = np.zeros_like(cop)                                           # la barretta su un nome, anche se tocca un muro
        piccola[990:1010, 380:460] = True
        self.assertFalse(D.monca((380, 480, 920, 1020), pianta(), piccola, mm))
        self.assertFalse(D.monca((380, 480, 920, 1020), pianta(), np.zeros_like(cop), mm))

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

    def test_l_originale_si_legge_una_pagina_alla_volta(self):
        altra = Image.new("RGB", (1240, 1754), "white")
        ImageDraw.Draw(altra).ellipse((300, 300, 900, 900), outline="black", width=8)
        buona = pianta(1240, 1754).convert("RGB")
        pulita = pianta(1240, 1754)
        ImageDraw.Draw(pulita).rectangle((100, 55, 420, 100), fill=0)          # la prima pulizia ha coperto il nome
        pulita = pulita.resize((550, 778), Image.LANCZOS).convert("RGB")
        with tempfile.TemporaryDirectory() as c:
            f = Path(c) / "9.pdf"
            altra.save(f, save_all=True, append_images=[altra, buona, altra], resolution=150)
            o = D.Originale(f)
            self.assertEqual(len(o.piccole()), 4)
            fatta, coperto, px_mm, origine = D.in_grande(pulita, o)
            self.assertEqual(origine, "originale")
            self.assertGreater(fatta.size[0], 2000, "riletta a 300 punti")
            self.assertEqual(list(o._grandi), [2], "in grande si legge solo la pagina giusta")
            self.assertTrue(coperto.any())
            self.assertEqual(D.in_grande(altra.resize((550, 778)).convert("RGB"), D.Originale(Path(c) / "manca.pdf") if False else [])[3], "pagina pulita")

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
        # dopo «prop.» o dopo il numero civico non è più il nome della strada (Daniele, 02/01/2027)
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("PROP. ROSSI", 1.0, "vision", nome, 0)]), set())
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("PIREO 3 ROSSI", 1.0, "vision", nome, 0)]), set())
        self.assertEqual(D.nomi_di_strada([("VIA", 1.0, "vision", via, 0), ("PIREO 3", 1.0, "vision", nome, 0)]), {1})
        # «VICO» e il nome letti come due scritte: passa, ma la pianta è «da guardare» se non è la via dell'avviso
        vico = [("VICO", 1.0, "vision", via, 0), ("ROSSI", 1.0, "vision", nome, 0)]
        self.assertEqual(D.nomi_di_strada(vico), {1})
        self.assertTrue(D.via_da_guardare(vico))
        self.assertFalse(D.via_da_guardare(vico, D.luoghi_di("NA", "Napoli", "Vico Rossi, 4")))
        self.assertFalse(D.via_da_guardare(righe))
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

    def test_falsi_allarmi_il_cerchio_visto_tra_le_scritte(self):
        """Prova del 02/01/2027: se la circonferenza non è tracciata, contano solo le letterine che nessuna scritta
        letta spiega. Un cerchio tracciato con le letterine attorno resta un timbro, qualunque cosa si legga."""
        def disegno(anello_intero, raggio=120, lettere=24, mezza=(4, 6)):
            im = Image.new("L", (900, 900), 255)
            d = ImageDraw.Draw(im)
            q = (450 - raggio, 450 - raggio, 450 + raggio, 450 + raggio)
            if anello_intero:
                d.ellipse(q, outline=0, width=3)
            else:
                for g in range(0, 360, 30):                                    # archi staccati: metà circonferenza
                    d.arc(q, g, g + 16, fill=0, width=3)
            for k in range(lettere):
                a = 2 * np.pi * k / lettere
                x, y = 450 + 0.8 * raggio * np.cos(a), 450 + 0.8 * raggio * np.sin(a)
                d.rectangle((x - mezza[0], y - mezza[1], x + mezza[0], y + mezza[1]), fill=0)
            return im
        tutto = [(300, 300, 600, 600)]
        a_pezzi = disegno(False)
        self.assertLess(D._anello((np.asarray(a_pezzi) < 128).astype(np.uint8), 450, 450, 120, self.MM), D.ANELLO_VERO)
        self.assertTrue(D.timbro(a_pezzi, self.MM), "nessuna scritta letta spiega le letterine: resta un timbro")
        self.assertFalse(D.timbro(a_pezzi, self.MM, spiegate=tutto), "le letterine sono i nomi delle stanze e le misure")
        self.assertTrue(D.timbro(a_pezzi, self.MM, spiegate=[(410, 340, 490, 370)]), "ne spiega solo un paio")
        self.assertTrue(D.timbro(disegno(True), self.MM, spiegate=tutto), "il cerchio è tracciato: è un timbro comunque")
        # la rosa dei venti: piccola, tracciata, con «N» scritto accanto
        piccola = disegno(True, raggio=66, lettere=18, mezza=(3, 4))
        self.assertTrue(D.timbro(piccola, self.MM), "senza il nord accanto non si sa che cosa sia")
        self.assertFalse(D.timbro(piccola, self.MM, nord=[(450, 370)]))
        self.assertTrue(D.timbro(disegno(True), self.MM, nord=[(450, 300)]), "un cerchio grande non è una rosa dei venti")

    def test_falsi_allarmi_quale_lettura_spiega_le_letterine(self):
        riga = (0, 0, 300, 30)
        self.assertTrue(D.spiega("soggiorno", 1.0, riga, self.MM))
        self.assertTrue(D.spiega("H = 2,70", 1.0, riga, self.MM))
        self.assertTrue(D.spiega("3.40", 0.9, riga, self.MM))
        self.assertFalse(D.spiega("ROSSI", 1.0, riga, self.MM), "una parola ignota non spiega niente")
        self.assertFalse(D.spiega("0 0 1 0", 1.0, riga, self.MM), "cifre a caso: così un lettore legge un testo in curva")
        self.assertFalse(D.spiega("soggiorno", 0.4, riga, self.MM), "letta male")
        self.assertFalse(D.spiega("comune ufficio tecnico", 1.0, (0, 0, 300, 120), self.MM), "alta come un testo in curva")
        self.assertFalse(D.spiega("il tecnico", 1.0, riga, self.MM), "un segnale forte non è mai innocuo")

    def test_falsi_allarmi_la_pianta_si_riconosce_dalle_scritte(self):
        v = lambda t, f=1.0, lettore="vision": (t, f, lettore, (0, 0, 10, 10), 0)
        self.assertTrue(D.pianta_dalle_scritte([v("CUCINA"), v("BAGNO")]))
        self.assertTrue(D.pianta_dalle_scritte([v("cuc."), v("rip.")]))
        self.assertFalse(D.pianta_dalle_scritte([v("CUCINA")]), "una stanza sola non basta")
        self.assertFalse(D.pianta_dalle_scritte([v("CUCINA"), v("BAGNO", 0.3)]), "letta male")
        self.assertFalse(D.pianta_dalle_scritte([v("CUCINA"), v("BAGNO", 1.0, "tesseract")]))
        self.assertFalse(D.pianta_dalle_scritte([v("CUCINA"), v("BAGNO"), v("NUOVO CATASTO EDILIZIO URBANO")]), "c'è la testata del modulo")
        self.assertFalse(D.pianta_dalle_scritte([v("CUCINA"), v("BAGNO"), v("Agenzia delle Entrate")]))
        self.assertFalse(D.pianta_dalle_scritte([v("Foglio 12"), v("mappale 44")]), "una mappa")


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

    SCHEDA = "Catasto dei Fabbricati - < Foglio 31 - Particella 288 - Subalterno 3 >"
    AVVISO = {"catasto": {("31", "288", "3")}, "perizia": "", "piani": []}       # l'avviso vende proprio quell'immobile

    def letture(self, ovunque, prima=None, scheda=SCHEDA):
        """Lettore finto: ogni scritta del ritaglio viene «letta» come `ovunque`; la prima dall'alto come `prima`.
        scheda: la riga con foglio, particella e subalterno, letta due volte come fanno i lettori veri (None: la
        pagina non li porta)."""
        def finto(im, tesseract=True, vision=True, fuori_tempo=None):
            if not vision:                                  # la seconda lettura (solo Tesseract): qui non aggiunge niente
                return []
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            return [(prima if prima and k == 0 else ovunque, 1.0, "vision", b, 0) for k, b in enumerate(zone)] + self.intestazione(scheda)
        D.leggi = finto

    @staticmethod
    def intestazione(scheda=SCHEDA):
        return [(scheda, 1.0, "vision", (0, 0, 10, 10), 270)] * 2 if scheda else []

    def test_pronta_scrive_il_png_solo_nella_cartella_delle_candidate(self):
        self.letture("CAMERA", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertEqual(riga["file"], "111.png")
        self.assertEqual((riga["catasto_pianta"], riga["catasto_avviso"]), ("31/288/3", "31/288/3"))
        self.assertIn("uguali a quelli dell'avviso", riga["certezza"])
        im = Image.open(self.uscita / "111.png")
        self.assertEqual(im.mode, "L")
        self.assertLess(im.size[0], 1200, "è il ritaglio, non la pagina")
        self.assertEqual(sorted(p.name for p in self.uscita.iterdir()), ["111.png"])

    # ------------------------------------------------------------ tre esiti: pronta solo se è certo che sia la casa in vendita
    def test_senza_i_dati_dell_avviso_non_e_pronta_e_da_guardare(self):
        self.letture("CAMERA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual((riga["esito"], riga["file"]), ("da guardare", "da_guardare/111.png"), riga)
        self.assertIn("l'avviso non dà foglio, particella e subalterno", riga["motivo"])
        self.assertTrue((self.uscita / "da_guardare" / "111.png").is_file())
        self.assertFalse((self.uscita / "111.png").exists(), "tra le pronte non c'è")

    def test_se_sulla_pianta_i_dati_non_si_leggono_e_da_guardare(self):
        self.letture("CAMERA", scheda=None)                                    # un disegno del perito: niente intestazione
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("non si leggono sulla pianta", riga["motivo"])

    def test_oliveto_citra_la_scheda_di_un_altro_subalterno_non_passa(self):
        """Oliveto Citra 4671814: l'avviso vende il sub 4, la pagina che passava era di un altro interno."""
        self.letture("CAMERA", scheda="Foglio: 16 | Particella: 299 | Subalterno: 36")
        avviso = {"catasto": {("16", "299", "4")}, "perizia": "", "piani": ["seminterrato", "terra", "primo"]}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual(riga["esito"], "scartata", riga)
        self.assertIn("è un altro immobile", riga["motivo"])
        self.assertEqual(list(self.uscita.glob("**/*.png")), [])

    def test_bucchianico_avviso_e_perizia_che_non_concordano(self):
        """Bucchianico 4668709: l'avviso descrive l'autorimessa (sub 12), la pianta che passava è l'appartamento (sub 7)."""
        self.letture("CAMERA", scheda="Foglio: 32 | Particella: 4240 | Subalterno: 7")
        autorimessa = {"catasto": {("32", "4240", "12")}, "perizia": "", "piani": []}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=autorimessa)
        self.assertEqual(riga["esito"], "scartata", riga)
        # stesso subalterno, ma l'analisi della perizia dice che il lotto non è quello dell'avviso: serve una persona
        discordi = {"catasto": {("32", "4240", "7")}, "perizia": "non concorda", "piani": []}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=discordi)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("avviso e perizia non concordano", riga["motivo"])

    def test_trino_i_subalterni_scritti_nel_disegno_non_sono_quelli_dell_avviso(self):
        """Trino 4669051: il disegno del perito dice «SUB. 25», l'avviso vende i sub 27 e 28."""
        self.letture("CAMERA", prima="SUB. 25", scheda=None)
        avviso = {"catasto": {("69", "784", "27"), ("69", "784", "28")}, "perizia": "", "piani": []}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("i subalterni scritti nel disegno non sono quelli dell'avviso", riga["motivo"])

    def test_trino_accanto_solo_le_piante_dello_stesso_subalterno(self):
        """Trino: tra le «altre piante» era finita quella di un'altra unità."""
        altra = pianta().convert("RGB").transpose(Image.FLIP_LEFT_RIGHT)
        altra.save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        pagine = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # la seconda pagina è la scheda del sub 9
            if not vision:
                return []
            pagine.append(1)
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            scheda = self.SCHEDA if len(pagine) <= 2 else self.SCHEDA.replace("Subalterno 3", "Subalterno 9")
            return [("PIANO TERRA" if k == 0 else "CAMERA", 1.0, "vision", b, 0) for k, b in enumerate(zone)] + self.intestazione(scheda)
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual((riga["esito"], riga["pagina"], riga["altre_piante"]), ("pronta", "planimetria-1_s1.jpg", ""), riga)
        self.assertFalse((self.uscita / "111_2.png").exists())
        self.assertEqual(riga["pagine_non_mostrate"], 1)

    def test_al_massimo_tre_piante(self):
        for k in (2, 3, 4, 5):                                                 # cinque pagine diverse dello stesso subalterno
            im = pianta().convert("RGB")
            d = ImageDraw.Draw(im)
            d.rectangle((400, 1000, 400 + 110 * k, 1000 + 60 * k), outline=0, width=8)     # ogni pianta ha una stanza in più, diversa
            d.line((650, 1000, 650, 1000 + 60 * k), fill=0, width=8)
            im.save(self.pulite / "pvp" / "LT" / "111" / ("planimetria-1_s%d.jpg" % k), quality=80)
        self.letture("CAMERA", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertEqual(sorted(p.name for p in self.uscita.glob("*.png")), ["111.png", "111_2.png", "111_3.png"])
        # Ferentino 4650020 (Daniele, 02/01/2027): con la decisione «solo la prima» le altre non escono
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO, decisione={"esito": "solo la prima"})
        self.assertEqual((riga["esito"], riga["altre_piante"]), ("pronta", ""), riga)
        self.assertEqual(sorted(p.name for p in self.uscita.glob("*.png")), ["111.png"])

    def test_doues_solo_l_interrato_di_una_casa_che_ha_altri_piani(self):
        """Doues 4659381: passava la pianta del solo interrato; la casa è anche a piano terra e primo."""
        self.letture("CAMERA", prima="PIANO INTERRATO")
        avviso = dict(self.AVVISO, piani=["interrato", "terra", "primo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual(riga["esito"], "scartata", riga)
        self.assertIn("si vede solo il piano interrato: la casa ha altri piani (terra, primo)", riga["motivo"])
        self.assertEqual(list(self.uscita.glob("**/*.png")), [])
        # se l'avviso non dice i piani della casa non si può sapere: la guarda una persona
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("non si sa se la casa ha altri piani", riga["motivo"])
        # una casa che sta tutta al seminterrato, invece, è la casa
        self.letture("CAMERA", prima="PIANO SEMINTERRATO")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["seminterrato"]))
        self.assertEqual(riga["esito"], "pronta", riga)

    def test_san_nazzaro_sesia_senza_il_nome_di_un_locale_puo_essere_il_box(self):
        """San Nazzaro Sesia 4643883: l'avviso vende la casa e l'autorimessa; il subalterno della pianta è giusto, ma
        è quello dell'autorimessa, scritta a mano e non letta. Senza il nome di un locale di casa non è «pronta»."""
        self.letture("h = 2,35", prima="PIANO TERRA")                          # nessun locale di casa scritto
        due = dict(self.AVVISO, catasto={("31", "288", "3"), ("31", "288", "4")})
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=due)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("può essere il box o la cantina", riga["motivo"])
        # con un immobile solo nell'avviso la pianta di quel subalterno è la cosa in vendita
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "pronta", riga)
        # e con un locale di casa scritto è la casa, anche se l'avviso vende due immobili
        self.letture("W.C.", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=due)
        self.assertEqual(riga["esito"], "pronta", riga)

    def test_villaricca_tra_piu_pagine_viene_prima_il_piano_dove_si_abita(self):
        """Villaricca 4644673: villa su quattro livelli, passava la pianta del seminterrato."""
        pianta().convert("RGB").transpose(Image.FLIP_LEFT_RIGHT).save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        pagine = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # prima pagina: il seminterrato; seconda: il primo piano
            if not vision:
                return []
            pagine.append(1)
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            titolo = "PIANO SEMINTERRATO" if len(pagine) <= 2 else "PIANO PRIMO"
            return [(titolo if k == 0 else "CAMERA", 1.0, "vision", b, 0) for k, b in enumerate(zone)] + self.intestazione()
        D.leggi = finto
        avviso = dict(self.AVVISO, piani=["seminterrato", "primo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual((riga["esito"], riga["pagina"], riga["piano"]), ("pronta", "planimetria-1_s2.jpg", "primo"), riga)
        self.assertEqual(riga["altre_piante"], "111_2.png (piano seminterrato)", "il seminterrato dello stesso subalterno sta accanto")
        self.assertEqual(riga["piani_mancanti"], "")
        # la villa vera ha quattro livelli: rialzato e secondo non si vedono, e allora non è «pronta»
        pagine.clear()
        avviso = dict(self.AVVISO, piani=["seminterrato", "rialzato", "primo", "secondo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual((riga["esito"], riga["pagina"], riga["piano"]), ("da guardare", "planimetria-1_s2.jpg", "primo"), riga)
        self.assertEqual(riga["piani_mancanti"], "rialzato, secondo")
        self.assertIn("l'avviso nomina anche il piano rialzato, secondo", riga["motivo"])
        self.assertEqual(sorted(p.name for p in self.uscita.glob("**/*.png")), ["111.png"], "una sola immagine, tra le «da guardare»")
        self.assertTrue((self.uscita / "da_guardare" / "111.png").is_file())

    # ------------------------------------------------------------ i piani che mancano (Daniele, 01/01/2027, secondo messaggio)
    def test_corleone_l_avviso_nomina_piani_della_casa_che_non_si_vedono(self):
        """Corleone 4467171: la casa è a piano terra, primo e secondo; la pianta che passava mostra un piano solo."""
        self.letture("CAMERA", prima="PIANO PRIMO")
        avviso = dict(self.AVVISO, piani=["terra", "primo", "secondo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual((riga["esito"], riga["file"]), ("da guardare", "da_guardare/111.png"), riga)
        self.assertEqual(riga["piani_mancanti"], "terra, secondo")
        self.assertIn("l'avviso nomina anche il piano terra, secondo, che qui non si vede", riga["motivo"])
        self.assertIn("uguali a quelli dell'avviso", riga["certezza"], "che sia la casa in vendita resta scritto")
        self.assertFalse((self.uscita / "111.png").exists(), "tra le pronte non c'è")
        # se l'avviso nomina solo il piano che si vede, è pronta
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["primo"]))
        self.assertEqual((riga["esito"], riga["piani_mancanti"]), ("pronta", ""), riga)
        # «rialzato» nell'avviso e «terra» sulla pianta sono lo stesso piano
        self.letture("CAMERA", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["rialzato"]))
        self.assertEqual(riga["esito"], "pronta", riga)

    def test_piraino_i_piani_si_contano_su_tutte_le_piante_mostrate(self):
        """Piraino 4659165: villa su più livelli, si vedeva solo il primo. Se le piante accanto mostrano gli altri
        piani della casa, invece, non manca niente."""
        pianta().convert("RGB").transpose(Image.FLIP_LEFT_RIGHT).save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        pagine = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # prima pagina: piano terra; seconda: primo
            if not vision:
                return []
            pagine.append(1)
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            titolo = "PIANO TERRA" if len(pagine) <= 2 else "PIANO PRIMO"
            return [(titolo if k == 0 else "CAMERA", 1.0, "vision", b, 0) for k, b in enumerate(zone)] + self.intestazione()
        D.leggi = finto
        villa = dict(self.AVVISO, piani=["seminterrato", "terra", "primo", "secondo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=villa)
        self.assertEqual((riga["esito"], riga["piani_mancanti"], riga["altre_piante"]), ("da guardare", "secondo", ""), riga)
        self.assertEqual(sorted(p.name for p in self.uscita.glob("*.png")), [], "niente tra le pronte, nemmeno le piante accanto")
        pagine.clear()
        due_piani = dict(self.AVVISO, piani=["seminterrato", "terra", "primo"])    # il seminterrato che manca non conta
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=due_piani)
        self.assertEqual((riga["esito"], riga["piani_mancanti"]), ("pronta", ""), riga)
        self.assertEqual(sorted(p.name for p in self.uscita.glob("*.png")), ["111.png", "111_2.png"])

    def test_fonte_se_il_piano_non_e_certo_non_e_pronta(self):
        """Fonte 4643551: sulla pianta il piano non si legge (o è scritto a numero e le letture non concordano)."""
        self.letture("CAMERA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["seminterrato", "primo"]))
        self.assertEqual((riga["esito"], riga["piano"]), ("da guardare", ""), riga)
        self.assertIn("il piano della pianta non è certo", riga["motivo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "da guardare", "anche quando l'avviso non dice i piani")
        self.letture("CAMERA", prima="Piano Il°")                             # un numero romano letto male: non è certo
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual((riga["esito"], riga["piano"]), ("da guardare", ""), riga)

    def test_cantina_soffitta_e_box_che_mancano_non_contano(self):
        self.letture("CAMERA", prima="PIANO SECONDO")
        avviso = dict(self.AVVISO, piani=["terra", "secondo", "quarto"], piani_pertinenze=["terra", "quarto"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        self.assertEqual((riga["esito"], riga["piani_mancanti"]), ("pronta", ""), riga)
        # lo stesso piano, se l'avviso non dice che è solo della cantina, è un piano della casa
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(avviso, piani_pertinenze=["quarto"]))
        self.assertEqual((riga["esito"], riga["piani_mancanti"]), ("da guardare", "terra"), riga)
        # interrato e seminterrato non contano mai
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["interrato", "seminterrato", "secondo"]))
        self.assertEqual(riga["esito"], "pronta", riga)

    def test_i_piani_delle_pertinenze_nel_testo_dell_avviso(self):
        p = D.piani_delle_pertinenze
        self.assertEqual(p(["Appartamento al piano secondo con cantina al piano terra e soffitta al piano quarto."]), ["terra", "quarto"])
        self.assertEqual(p(["Appartamento al piano 2, box auto posto al piano S1, posto auto al piano terra"]), ["interrato", "terra"])
        self.assertEqual(p(["Alloggio al primo piano e autorimessa al piano terreno"]), ["terra"])
        self.assertEqual(p(["Villa con cantina e zona giorno al piano terra, camere al piano primo"]), [], "a piano terra c'è anche la casa")
        self.assertEqual(p(["Box e appartamento al piano primo"]), [], "in mezzo c'è la casa")
        self.assertEqual(p(["Cantina al piano terra.", "Negozio al piano terra"]), [], "un'altra volta lo stesso piano è della casa")
        self.assertEqual(p(["Garage. Al piano terra ingresso e cucina"]), [], "un'altra frase")
        self.assertEqual(p(["Appartamento al piano terzo"]), [])
        self.assertEqual(p(["Un'abitazione e una piccola rimessa, collegate internamente, poste al piano terra"]), [],
                         "a piano terra c'è anche l'abitazione")
        self.assertEqual(p(["il piano terra adibito ad autorimesse pertinenziali e corti esterne, il piano primo ad abitazione"]), [])
        self.assertEqual(p(["locale ad uso cantina di circa 50 mq, posto al piano terra. Cat A/3"]), ["terra"])
        self.assertEqual(p(["una soffitta/ripostiglio al piano quarto e un posto auto in uso esclusivo sulla corte condominiale al piano terra"]),
                         ["terra", "quarto"])

    def test_chiusdino_una_decisione_di_daniele_la_tiene_tra_le_da_guardare(self):
        """Chiusdino 4663372: per il programma è «pronta»; Daniele l'ha guardata e resta «da guardare»."""
        self.letture("CAMERA", prima="PIANO PRIMO")
        avviso = dict(self.AVVISO, piani=["primo"])
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)["esito"], "pronta")
        f = self.base / "decisioni.tsv"
        f.write_text("asta\tesito\tnota\n# una riga di commento\n111\tda guardare\tDaniele\n")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso, decisione=D.leggi_decisioni(f).get("111"))
        self.assertEqual((riga["esito"], riga["file"]), ("da guardare", "da_guardare/111.png"), riga)
        self.assertIn("decisione di Daniele", riga["motivo"])
        self.assertFalse((self.uscita / "111.png").exists())
        self.assertEqual(D.leggi_decisioni(self.base / "non_c_e.tsv"), {})
        self.assertEqual(D.leggi_decisioni()["4663372"]["esito"], "da guardare", "il file accanto al programma")
        decise = D.leggi_decisioni()
        for asta in ("4668132", "4673947", "4664200", "4666013", "4665414", "4676834"):    # Daniele, 02/01/2027
            self.assertEqual(decise[asta]["esito"], "da guardare", asta)
        self.assertEqual(decise["4650020"]["esito"], "solo la prima")

    def test_una_pianta_tagliata_e_da_guardare(self):
        """Daniele, 02/01/2027: linea o scritta tagliata dal bordo, o un pezzo di testata, e la pianta non è «pronta»."""
        self.letture("CAMERA", prima="PIANO PRIMO")
        avviso = dict(self.AVVISO, piani=["primo"])
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)["esito"], "pronta")
        vera = D.tagliata
        D.tagliata = lambda *a, **k: "una linea del disegno è tagliata dal bordo"
        try:
            riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=avviso)
        finally:
            D.tagliata = vera
        self.assertEqual((riga["esito"], riga["file"]), ("da guardare", "da_guardare/111.png"), riga)
        self.assertIn("pianta tagliata: una linea del disegno è tagliata dal bordo", riga["motivo"])
        self.assertIn("uguali a quelli dell'avviso", riga["certezza"], "che sia la casa in vendita resta scritto")
        self.assertFalse((self.uscita / "111.png").exists())

    def test_una_pianta_tagliata_resta_pronta_se_lo_decide_daniele(self):
        """Daniele, 02/01/2027: le sei approvate in cui il bordo taglia qualcosa fuori dalla casa restano «pronta»."""
        self.letture("CAMERA", prima="PIANO PRIMO")
        avviso = dict(self.AVVISO, piani=["primo"])
        vera = D.tagliata
        D.tagliata = lambda *a, **k: "una linea del disegno è tagliata dal bordo"
        try:
            args = ("111", [], self.uscita, self.pulite, self.base / "atti")
            riga = D.prepara(*args, avviso=avviso, decisione={"esito": "pronta"})
            self.assertEqual((riga["esito"], riga["file"]), ("pronta", "111.png"), riga)
            self.assertIn("decisione di Daniele: pronta anche se tagliata (una linea del disegno è tagliata dal bordo)", riga["motivo"])
            # la decisione vale solo per il taglio: se manca un piano, o la casa non è certa, resta «da guardare»
            manca = D.prepara(*args, avviso=dict(avviso, piani=["primo", "secondo"]), decisione={"esito": "pronta"})
            self.assertEqual(manca["esito"], "da guardare", manca)
            incerta = D.prepara(*args, avviso=dict(avviso, catasto=set()), decisione={"esito": "pronta"})
            self.assertEqual(incerta["esito"], "da guardare", incerta)
        finally:
            D.tagliata = vera
        decise = D.leggi_decisioni()
        for asta in ("4654266", "4661965", "4664705", "4667758", "4669696", "4672005"):
            self.assertEqual(decise[asta]["esito"], "pronta", asta)
        # Manfredonia 4661965: il ritaglio stretto per togliere la riga del modulo (su 4669696 non si può)
        self.assertRegex(decise["4661965"]["pagina"], r"^planimetria-\d+_s\d+\.jpg$")
        self.assertEqual(len([float(v) for v in decise["4661965"]["riquadro"].split(",")]), 4)
        self.assertFalse(decise["4669696"].get("riquadro"))
        self.assertFalse(decise["4654266"].get("riquadro"))
        # Ferentino 4650008: le due piante erano lo stesso piano; resta la prima, con il ritaglio deciso
        self.assertEqual(decise["4650008"]["esito"], "solo la prima")
        self.assertEqual(len([float(v) for v in decise["4650008"]["riquadro"].split(",")]), 4)

    def test_il_ritaglio_deciso_da_daniele_cambia_solo_dove_si_taglia(self):
        self.letture("CAMERA", prima="PIANO PRIMO")
        avviso = dict(self.AVVISO, piani=["primo"])
        args = ("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(D.prepara(*args, avviso=avviso)["esito"], "pronta")
        with Image.open(self.uscita / "111.png") as im:
            da_solo = im.size
        deciso = {"esito": "pronta", "pagina": "planimetria-1_s1.jpg", "riquadro": "0.30,0.27,0.78,0.65"}
        riga = D.prepara(*args, avviso=avviso, decisione=deciso)
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertIn("uguali a quelli dell'avviso", riga["certezza"], "non è un'indicazione: la casa in vendita la dice ancora il catasto")
        self.assertEqual(riga["indicazione"], "")
        with Image.open(self.uscita / "111.png") as im:
            self.assertNotEqual(im.size, da_solo)
            self.assertLessEqual(im.size[0], int(0.48 * 1200 * 300 / 72) + 2)
        D.prepara(*args, avviso=avviso, decisione=dict(deciso, pagina="planimetria-9_s9.jpg"))
        with Image.open(self.uscita / "111.png") as im:
            self.assertEqual(im.size, da_solo, "il riquadro vale solo per la pagina scritta nella decisione")
        male = D.prepara(*args, avviso=avviso, decisione=dict(deciso, riquadro="in basso"))
        self.assertEqual(male["esito"], "scartata", male)
        self.assertIn("decisione scritta male", male["motivo"])
        # un nome dentro il ritaglio deciso ferma la pagina come sempre
        self.letture("ROSSI MARIO")
        self.assertEqual(D.prepara(*args, avviso=avviso, decisione=deciso)["esito"], "scartata")

    def test_un_nome_dopo_vico_che_non_e_la_via_dell_avviso_e_da_guardare(self):
        """Daniele, 02/01/2027: dopo «vico», «salita» e «rione» passa solo la via della casa scritta nell'avviso."""
        self.letture("CAMERA", prima="PIANO PRIMO - VICO ROSSI MARIO")
        avviso = dict(self.AVVISO, piani=["primo"])
        args = ("111", [], self.uscita, self.pulite, self.base / "atti")
        riga = D.prepara(*args, avviso=avviso)
        self.assertEqual((riga["esito"], riga["file"]), ("da guardare", "da_guardare/111.png"), riga)
        self.assertIn("non è quello della via della casa scritta nell'avviso", riga["motivo"])
        self.assertNotIn("rossi", riga["motivo"].lower(), "il motivo non riporta mai il testo letto")
        self.assertFalse((self.uscita / "111.png").exists())
        self.assertEqual(D.prepara(*args, avviso=avviso, decisione={"esito": "pronta"})["esito"], "da guardare", "la decisione «pronta» vale solo per il taglio")
        riga = D.prepara(*args, avviso=dict(avviso, via="Vico Rossi Mario n. 3"))
        self.assertEqual((riga["esito"], riga["file"]), ("pronta", "111.png"), riga)
        self.letture("CAMERA", prima="PIANO PRIMO - VIA ROSSI MARIO")
        self.assertEqual(D.prepara(*args, avviso=avviso)["esito"], "pronta", "dopo «via» resta com'era")

    def test_una_pagina_indicata_a_mano_resta_pronta_con_la_nota(self):
        """Latina 4649239: la pagina l'ha scelta una persona; il piano decimo (il lastrico) resta una nota."""
        self.letture("CAMERA")
        ind = {("111", "planimetria-1_s1.jpg"): {"riquadro": "0.30,0.27,0.78,0.62", "piano": "nono", "interno": "17", "fonte": "avviso"}}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=ind, avviso=dict(self.AVVISO, piani=["nono", "decimo"]))
        self.assertEqual((riga["esito"], riga["piani_mancanti"]), ("pronta", "decimo"), riga)
        self.assertIn("l'avviso nomina anche il piano decimo", riga["motivo"])

    def test_un_asta_rifatta_non_lascia_in_giro_la_pianta_di_prima(self):
        self.letture("CAMERA", prima="PIANO TERRA")
        D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertTrue((self.uscita / "111.png").is_file())
        (self.uscita / "1110.png").write_bytes(b"un'altra asta")                # non è sua: resta
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")   # oggi non è più certa
        self.assertEqual(riga["esito"], "da guardare")
        self.assertFalse((self.uscita / "111.png").exists())
        self.letture("CAMERA", prima="ROSSI MARIO")
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")["esito"], "scartata")
        self.assertEqual(sorted(p.name for p in self.uscita.glob("**/*.png")), ["1110.png"])

    def test_il_file_degli_avvisi(self):
        f = self.base / "avvisi.tsv"
        f.write_text("asta\tcomune\tcatasto\tperizia\tpiani\n111\tSezze\t31/288/3; 31/288/4\tconcorda\tseminterrato, primo\n222\tLatina\t\t\t\n")
        avvisi = D.leggi_avvisi(f)
        self.assertEqual(avvisi["111"], {"catasto": {("31", "288", "3"), ("31", "288", "4")}, "perizia": "concorda", "piani": ["seminterrato", "primo"],
                                         "piani_pertinenze": [], "comune": "Sezze", "fonte": "", "via": ""})
        f.write_text("asta\tcomune\tcatasto\tperizia\tpiani\ttermine\tfonte\tpiani_pertinenze\n111\tSezze\t31/288/3\t\tterra, secondo\t2027-01-11\ttesto\tterra\n")
        self.assertEqual(D.leggi_avvisi(f)["111"]["fonte"], "testo")
        self.assertEqual(D.leggi_avvisi(f)["111"]["piani_pertinenze"], ["terra"])
        self.assertEqual(avvisi["222"]["catasto"], set())
        self.assertEqual(D.leggi_avvisi(self.base / "non_c_e.tsv"), {})

    # ------------------------------------------------------------ un processo per ogni asta
    def test_un_processo_per_asta_consegna_la_riga_e_un_processo_caduto_scarta(self):
        import io
        import subprocess
        from contextlib import redirect_stdout
        fuori = io.StringIO()
        with redirect_stdout(fuori):                                           # quello che fa il processo di un'asta
            self.assertEqual(D.main(["--una", "222", "--uscita", str(self.uscita)]), 0)
        linea = fuori.getvalue().strip().splitlines()[-1]
        self.assertTrue(linea.startswith("RIGA\t"), linea)
        vero = subprocess.run
        try:
            subprocess.run = lambda *a, **k: subprocess.CompletedProcess(a, 0, stdout="rumore\n" + linea + "\n", stderr="")
            riga = D.in_un_processo("222", [])
            self.assertEqual((riga["asta"], riga["esito"]), ("222", "mancante"))
            self.assertEqual(set(riga), set(D.CAMPI))
            # il processo si ferma prima della riga: si riprova una volta, poi «da guardare», mai «scartata»
            chiamate = []
            subprocess.run = lambda *a, **k: (chiamate.append(1), subprocess.CompletedProcess(a, -4, stdout="", stderr="abort"))[1]
            (self.uscita / "da_guardare").mkdir(parents=True, exist_ok=True)
            (self.uscita / "222.png").write_bytes(b"x")                        # un'immagine rimasta a metà
            riga = D.in_un_processo("222", ["--uscita", str(self.uscita)])
            self.assertEqual(len(chiamate), 2)
            self.assertEqual(riga["esito"], "da guardare")
            self.assertIn("errore: il processo dell'asta si è fermato", riga["motivo"])
            self.assertFalse((self.uscita / "222.png").exists(), "senza la riga l'immagine non è controllata: via")
            # cade la prima volta e arriva la seconda: vale la riga
            esiti = [subprocess.CompletedProcess((), -4, stdout="", stderr=""), subprocess.CompletedProcess((), 0, stdout=linea + "\n", stderr="")]
            subprocess.run = lambda *a, **k: esiti.pop(0)
            self.assertEqual(D.in_un_processo("222", [])["esito"], "mancante")
            # non finisce in un'ora: non si riprova, «da guardare»
            chiamate.clear()

            def lenta(*a, **k):
                chiamate.append(1)
                raise subprocess.TimeoutExpired(a, 1)
            subprocess.run = lenta
            riga = D.in_un_processo("222", [])
            self.assertEqual((len(chiamate), riga["esito"]), (1, "da guardare"))
            self.assertIn("non è finita in un'ora", riga["motivo"])
        finally:
            subprocess.run = vero

    def test_il_processo_di_un_asta_consegna_la_riga_e_si_chiude_di_netto(self):
        import os
        import subprocess
        r = subprocess.run([sys.executable, D.__file__, "--una", "222", "--uscita", str(self.uscita)], capture_output=True, text=True,
                           env=dict(os.environ, ASTE_PULIZIA=str(self.base)), timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr[-300:])
        self.assertTrue(r.stdout.strip().splitlines()[-1].startswith("RIGA\t"), r.stdout[-200:])
        self.assertIn("os._exit(codice)", Path(D.__file__).read_text())

    def test_scartata_non_scrive_niente_e_dice_il_motivo_senza_il_nome(self):
        self.letture("CAMERA", prima="ROSSI MARIO")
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

    def test_piu_cucine_nella_stessa_pianta_scarta(self):
        self.letture("CUCINA")                                                 # ogni scritta letta come una cucina: più appartamenti
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("più cucine", riga["motivo"])
        self.assertFalse((self.uscita / "111.png").exists())

    def test_con_un_indicazione_certa_si_ritaglia_solo_la_casa_in_vendita(self):
        self.letture("CUCINA", scheda=None)
        ind = {("111", "planimetria-1_s1.jpg"): {"riquadro": "0.30,0.27,0.78,0.62", "piano": "nono", "interno": "17", "fonte": "catastale del sub in vendita"}}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=ind)
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertEqual((riga["piano"], riga["interno"], riga["indicazione"]), ("nono", "17", "catastale del sub in vendita"))
        im = Image.open(self.uscita / "111.png")
        self.assertLess(im.size[0], 700, "è il riquadro indicato, non tutto il disegno")
        self.assertEqual(riga["tipo"], "", "sulla pagina il tipo non si legge")
        ind[("111", "planimetria-1_s1.jpg")]["tipo"] = "disegno del perito"
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=ind)["tipo"], "disegno del perito")
        ind[("111", "planimetria-1_s1.jpg")]["tipo"] = "bella"
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=ind)["tipo"], "", "un tipo inventato non passa")
        scritta_male = {("111", "planimetria-1_s1.jpg"): {"riquadro": "a sinistra"}}
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=scritta_male)["esito"], "scartata")

    def test_il_file_delle_indicazioni(self):
        f = self.base / "indicazioni.tsv"
        f.write_text("asta\tpagina\triquadro\tpiano\tinterno\tfonte\n111\tplanimetria-1_s1.jpg\t0.1,0.2,0.5,0.9\tnono\t17\tavviso\n# riga di commento\t\t\t\t\t\n")
        ind = D.leggi_indicazioni(f)
        self.assertEqual(list(ind), [("111", "planimetria-1_s1.jpg")])
        self.assertEqual(ind[("111", "planimetria-1_s1.jpg")]["interno"], "17")
        self.assertEqual(D.leggi_indicazioni(self.base / "non_c_e.tsv"), {})

    def test_il_piano_va_nel_registro_e_le_altre_piante_si_salvano(self):
        altra = pianta().convert("RGB").transpose(Image.FLIP_LEFT_RIGHT)        # un'altra pianta, non la stessa
        altra.save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        self.letture("CAMERA", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "pronta", riga)
        self.assertEqual(riga["piano"], "terra")
        self.assertEqual(riga["altre_piante"], "111_2.png (piano terra)")
        self.assertEqual(riga["pagine_non_mostrate"], 1)
        self.assertTrue((self.uscita / "111_2.png").is_file())
        self.assertEqual(set(riga), set(D.CAMPI))

    def test_la_stessa_pianta_due_volte_si_salva_una_volta_sola(self):
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s3.jpg", quality=80)
        self.letture("CAMERA", prima="PIANO TERRA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual((riga["esito"], riga["altre_piante"]), ("pronta", ""))
        self.assertFalse((self.uscita / "111_2.png").exists())

    def test_con_un_indicazione_le_altre_piante_sono_solo_quelle_indicate(self):
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        self.letture("CAMERA", prima="PIANO DECIMO")
        ind = {("111", "planimetria-1_s1.jpg"): {"riquadro": "0.30,0.27,0.78,0.62", "piano": "nono", "interno": "17", "fonte": "avviso"}}
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", indicazioni=ind)
        self.assertEqual((riga["esito"], riga["pagina"], riga["altre_piante"]), ("pronta", "planimetria-1_s1.jpg", ""))

    def test_uno_schema_del_piano_e_scartato(self):
        viste = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # la scritta sta sulla pagina, fuori dal ritaglio
            if not vision:
                return []
            viste.append(1)
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            if len(viste) == 2:                                                # la seconda lettura è quella della pagina intera
                return [("Elaborato planimetrico con individuazione dell'appartamento sub 14", 1.0, "vision", (0, 0, 10, 10), 0)]
            return [("CAMERA", 1.0, "vision", b, 0) for b in zone]
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("schema del piano", riga["motivo"])

    def test_una_pagina_di_pianta_scartata_conta_tra_le_non_mostrate(self):
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        primo = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # la prima pagina letta ha un nome, la seconda no
            if not vision:
                return []
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            if not primo:
                primo.append(1)
                return [("ROSSI MARIO", 1.0, "vision", b, 0) for b in zone]
            return [("PIANO TERRA" if k == 0 else "CAMERA", 1.0, "vision", b, 0) for k, b in enumerate(zone)] + self.intestazione()
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual((riga["esito"], riga["pagina"], riga["pagine_non_mostrate"], riga["altre_piante"]), ("pronta", "planimetria-1_s2.jpg", 1, ""))

    def test_il_secondo_lettore_si_chiama_solo_se_la_pagina_e_ancora_in_corsa(self):
        chiamate = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):
            chiamate.append("vision" if vision else "tesseract")
            if not vision:
                return []
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            return [("ROSSI MARIO", 1.0, "vision", b, 0) for b in zone]
        D.leggi = finto
        self.assertEqual(D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")["esito"], "scartata")
        self.assertEqual(chiamate, ["vision"], "una pagina già scartata non paga il lettore lento")

    def test_un_segnale_letto_solo_dal_secondo_lettore_scarta(self):
        def finto(im, tesseract=True, vision=True, fuori_tempo=None):
            if not vision:
                return [("Il richiedente", 0.9, "tesseract", (0, 0, 10, 10), 0)]
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            return [("CAMERA", 1.0, "vision", b, 0) for b in zone]
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("richiedente", riga["motivo"])

    def test_se_il_secondo_lettore_non_arriva_in_fondo_la_pagina_non_passa(self):
        def finto(im, tesseract=True, vision=True, fuori_tempo=None):
            if not vision:
                fuori_tempo.append(0)
                return []
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            return [("CAMERA", 1.0, "vision", b, 0) for b in zone]
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("secondo lettore", riga["motivo"])
        self.assertFalse((self.uscita / "111.png").exists())

    def test_la_pianta_monca_non_passa(self):
        im = pianta().convert("RGB")
        ImageDraw.Draw(im).rectangle((300, 900, 1000, 1100), fill="black")     # la copertura mangia il fondo della casa
        im.save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s1.jpg", quality=80)
        self.letture("CAMERA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata", riga)
        self.assertFalse((self.uscita / "111.png").exists())

    def test_passa_solo_la_pertinenza_e_la_casa_e_scartata_niente_candidata(self):
        pianta().convert("RGB").save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        primo = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # prima pagina: l'appartamento con un nome; seconda: il deposito
            if not vision:
                return []
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            if not primo:
                primo.append(1)
                return [("ROSSI MARIO", 1.0, "vision", b, 0) for b in zone]
            return [("DEPOSITO", 1.0, "vision", b, 0) for b in zone]
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata", riga)
        self.assertIn("pertinenza", riga["motivo"])
        self.assertNotIn("ROSSI", riga["motivo"].upper())
        self.assertFalse((self.uscita / "111.png").exists())

    def test_la_pertinenza_da_sola_non_e_pronta(self):
        self.letture("CANTINA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual(riga["esito"], "da guardare", riga)
        self.assertIn("si vede solo una pertinenza", riga["motivo"])
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=dict(self.AVVISO, piani=["interrato", "secondo"]))
        self.assertEqual(riga["esito"], "scartata", riga)
        self.assertIn("la casa ha altri piani (secondo)", riga["motivo"])

    def test_tra_la_casa_e_la_pertinenza_si_sceglie_la_casa(self):
        pianta().convert("RGB").transpose(Image.FLIP_LEFT_RIGHT).save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s2.jpg", quality=80)
        pagine = []

        def finto(im, tesseract=True, vision=True, fuori_tempo=None):          # prima pagina: la cantina, con il piano; seconda: la casa
            if not vision:
                return []
            pagine.append(1)
            zone = sorted((b for b, _ in D.scritte(im, 300 / 25.4, None)), key=lambda b: (b[1], b[0]))
            if len(pagine) <= 2:                                               # ritaglio e pagina intera della prima
                return [("CANTINA PIANO INTERRATO", 1.0, "vision", b, 0) for b in zone] + self.intestazione()
            return [("CAMERA", 1.0, "vision", b, 0) for b in zone] + self.intestazione()
        D.leggi = finto
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti", avviso=self.AVVISO)
        self.assertEqual((riga["esito"], riga["pagina"]), ("pronta", "planimetria-1_s2.jpg"), riga)
        self.assertIn("pertinenza", riga["altre_piante"])
        self.assertEqual(riga["motivo"], "")

    def test_una_copertura_grande_sul_disegno_scarta(self):
        im = pianta().convert("RGB")
        ImageDraw.Draw(im).rectangle((700, 780, 900, 1000), fill="black")
        im.save(self.pulite / "pvp" / "LT" / "111" / "planimetria-1_s1.jpg", quality=80)
        self.letture("CAMERA")
        riga = D.prepara("111", [], self.uscita, self.pulite, self.base / "atti")
        self.assertEqual(riga["esito"], "scartata")
        self.assertIn("copertura nera grande", riga["motivo"])


class Avvisi(unittest.TestCase):
    """pulizia/planimetrie_avvisi.py: che cosa dice l'avviso dell'immobile in vendita (dal database, in sola lettura)."""

    def setUp(self):
        import planimetrie_avvisi
        self.A = planimetrie_avvisi
        self.vero = self.A.testo_del_pdf
        self.tmp = tempfile.TemporaryDirectory()
        self.archivio = Path(self.tmp.name)
        (self.archivio / "LT" / "111").mkdir(parents=True)
        (self.archivio / "LT" / "111" / "PERIZ-9-perizia.pdf").write_bytes(b"finta")
        (self.archivio / "LT" / "111" / "ALTRO-8-planimetria.pdf").write_bytes(b"non e' la perizia")

    def tearDown(self):
        self.A.testo_del_pdf = self.vero
        self.tmp.cleanup()

    def riga(self, **altro):
        r = {"asta": 111, "comune": "Sezze", "prov": "LT", "termine": "2027-01-11", "piano": "S1-T-1", "lotto_trovato": "true", "lotto_esito": None,
             "descrizione": "Villa su due piani. Identificato al catasto Fabbricati - Fg. 31, Part. 288, Sub. 3. Al piano rialzato la zona giorno.",
             "beni": [{"tipologia": "ABITAZIONE_IN_VILLE", "descrizione": "Villa", "dati_catastali": [{"textFoglio": "31", "textParticella": "288", "textSubalterno": "3", "textGraffato": "4"}]}]}
        r.update(altro)
        return r

    def test_i_piani_scritti_a_sigla(self):
        p = self.A.piani_della_sigla
        self.assertEqual(p("T-1-S1"), ["terra", "primo", "interrato"])
        self.assertEqual(p("terra e primo"), ["terra", "primo"])
        self.assertEqual(p("4° (5° f.t.)"), ["quarto"], "contato da terra è lo stesso piano")
        self.assertEqual(p("PT"), ["terra"])
        self.assertEqual(p("seminterrato, terra, primo"), ["seminterrato", "terra", "primo"])
        self.assertEqual(p(None), [])
        self.assertEqual(p("non indicato"), [])

    def test_corleone_gli_elenchi_di_piani_nel_testo(self):
        p = self.A.piani_del_testo
        self.assertEqual(p("Fabbricato, piano T-1-2, di tre elevazioni fuori terra"), {"terra", "primo", "secondo"})
        self.assertEqual(p("cinque vani e mezzo catastali al primo e secondo piano"), {"primo", "secondo"})
        self.assertEqual(p("Villetta ai piani terra, primo e secondo"), {"terra", "primo", "secondo"})
        self.assertEqual(p("Appartamento al piano S1-T"), {"interrato", "terra"})
        self.assertEqual(p("Appartamento al piano terzo, interno 7"), {"terzo"})
        self.assertEqual(p("Terreno agricolo"), set())
        # il numero davanti a un piano sotto terra conta i piani sotto terra: non è «il primo piano»
        self.assertEqual(p("Appartamento al piano terzo e autorimessa al 1° piano interrato"), {"terzo", "interrato"})
        self.assertEqual(p("cantina al piano 2° sotterraneo (secondo entro terra)"), {"interrato"})
        self.assertEqual(p("cantina posta al primo piano sottostrada"), {"interrato"})

    def test_la_colonna_dei_piani_delle_pertinenze(self):
        r = self.riga(piano="2", descrizione="Appartamento al piano secondo con cantina al piano terra e soffitta al piano quarto.",
                      beni=[{"tipologia": "APPARTAMENTO", "descrizione": "Box auto al piano S1", "dati_catastali": []}])
        riga = self.A.riga_di(r, None)
        self.assertEqual((riga["piani"], riga["piani_pertinenze"]), ("interrato, terra, secondo, quarto", "interrato, terra, quarto"))
        self.assertEqual(set(riga), set(self.A.CAMPI))
        self.assertEqual(self.A.riga_di(self.riga(), None)["piani_pertinenze"], "")

    def test_la_riga_di_un_asta(self):
        self.A.testo_del_pdf = lambda f, massimo=400: "Lotto unico: foglio 31, particella 288, sub 3 graffato al sub 4."
        r = self.A.riga_di(self.riga(), self.archivio)
        self.assertEqual(r["catasto"], "31/288/3; 31/288/4", "dai dati del PVP e dal testo, senza doppioni")
        self.assertEqual(r["piani"], "interrato, terra, rialzato, primo")
        self.assertEqual((r["asta"], r["comune"], r["perizia"]), ("111", "Sezze", "concorda"))
        self.assertEqual(self.A.riga_di(self.riga(), None)["perizia"], "", "senza aprire le perizie non si può dire")
        # la via della casa scritta nell'avviso: serve per i nomi dopo «vico», «salita», «rione» (Daniele, 02/01/2027)
        self.assertEqual(r["via"], "")
        self.assertEqual(self.A.riga_di(self.riga(indirizzo=" Vico  Rossi 12 "), None)["via"], "Vico Rossi 12")
        self.assertIn("via", self.A.CAMPI)
        # da dove vengono i dati catastali: dai campi del PVP, solo dal testo della descrizione, o da nessuna parte
        self.assertEqual(r["fonte"], "pvp")
        solo_testo = self.riga(beni=[{"tipologia": "APPARTAMENTO", "descrizione": "", "dati_catastali": []}])
        self.assertEqual(self.A.riga_di(solo_testo, None)["fonte"], "testo")
        niente = self.riga(descrizione="Appartamento al piano primo.", beni=[])
        self.assertEqual((self.A.riga_di(niente, None)["fonte"], self.A.riga_di(niente, None)["catasto"]), ("", ""))

    def test_bucchianico_la_perizia_che_parla_di_un_altro_immobile(self):
        self.A.testo_del_pdf = lambda f, massimo=400: "L'appartamento è al foglio 32, particella 4240, subalterno 7."
        self.assertEqual(self.A.riga_di(self.riga(), self.archivio)["perizia"], "non concorda")
        self.A.testo_del_pdf = lambda f, massimo=400: ""                       # perizia fatta di sole immagini
        self.assertEqual(self.A.riga_di(self.riga(), self.archivio)["perizia"], "")
        # l'analisi della perizia già nel database dice che il lotto non è quello dell'avviso: basta quella
        self.assertEqual(self.A.riga_di(self.riga(lotto_trovato="false"), None)["perizia"], "non concorda")
        self.assertEqual(self.A.riga_di(self.riga(lotto_esito="discordante"), None)["perizia"], "non concorda")
        senza = self.riga(descrizione="Appartamento", beni=[{"descrizione": "Appartamento", "dati_catastali": []}])
        self.assertEqual(self.A.riga_di(senza, self.archivio)["catasto"], "", "l'avviso non dà i dati: niente di certo")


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


# Pagine vere che devono restare fermate (Daniele, 02/01/2027): guardate a occhio nel campione del giro sulle 2.162,
# dopo la prima pulizia portano ancora il nome di una persona o un timbro. Qualunque regola si allenti, queste non
# passano. Qui ci sono solo i numeri dell'asta e della pagina: che cosa c'è scritto non si riporta.
FERMATE = {
    "4654169": ["planimetria-1_s1.jpg"],                            # un nome in fondo alla pagina
    "4662578": ["planimetria-1_s1.jpg", "planimetria-1_s2.jpg"],    # il nome del tecnico nell'intestazione
    "4663428": ["planimetria-1_s1.jpg", "planimetria-1_s2.jpg"],    # il nome del tecnico; una mappa con un nome a margine
    "4668605": ["planimetria-1_s1.jpg"],                            # timbro del tecnico e nome a mano
    "4654678": ["planimetria-1_s2.jpg"],                            # timbro in parte leggibile
    "4673595": ["planimetria-1_s1.jpg"],                            # timbro tondo in parte visibile
    "4677414": ["planimetria-2_s1.jpg"],                            # timbro e firma del tecnico
    "4655055": ["planimetria-1_s1.jpg"],                            # un nome scritto a mano sul bordo, che i lettori non leggono
}


def _pagine_vere(asta):
    """[(pagina pulita, originali)] per le pagine di FERMATE che ci sono su questo Mac (l'archivio non sta nel repo)."""
    try:
        trovate, ultimo, originali = [], None, []
        for percorso, allegato in D.pagine_pulite(asta, D.leggi_registro()):
            if allegato != ultimo:
                originali, ultimo = D._originali(asta, allegato), allegato
            if percorso.name in FERMATE[asta]:
                trovate.append((percorso, originali))
        return trovate
    except Exception:
        return []


@unittest.skipUnless(_vision_c_e(), "serve Vision (macOS)")
class RestanoFermate(unittest.TestCase):
    """Una prova per ogni asta di FERMATE: le sue pagine con nomi o timbri escono «scartata»."""

    def ferma(self, asta):
        pagine = _pagine_vere(asta)
        if len(pagine) < len(FERMATE[asta]):
            self.skipTest("le pagine pulite dell'asta %s non sono su questo Mac" % asta)
        for percorso, originali in pagine:
            e = D.esamina(Image.open(percorso), originali, luoghi=D.luoghi_di(percorso.parent.parent.name))
            self.assertEqual(e["esito"], "scartata", "%s %s è passata" % (asta, percorso.name))

    def test_4654169_nome_in_fondo_alla_pagina(self):
        self.ferma("4654169")

    def test_4662578_nome_del_tecnico_nell_intestazione(self):
        self.ferma("4662578")

    def test_4663428_nome_del_tecnico_e_mappa_con_un_nome(self):
        self.ferma("4663428")

    def test_4668605_timbro_del_tecnico_e_nome_a_mano(self):
        self.ferma("4668605")

    def test_4654678_timbro_in_parte_leggibile(self):
        self.ferma("4654678")

    def test_4673595_timbro_tondo(self):
        self.ferma("4673595")

    def test_4677414_timbro_e_firma(self):
        self.ferma("4677414")

    def test_4655055_nome_scritto_a_mano_sul_bordo(self):
        self.ferma("4655055")


if __name__ == "__main__":
    unittest.main()

/**
 * Regole del controllo v4 (Daniele, 28/12/2026 sera); cartelli di agenzia e targhe non leggibili dall'1/1/2027: schema dell'esito e istruzioni per Haiku. Le usano il controllo
 * una foto alla volta (controllo_v4.mts) e quello in lotti con la Message Batches API (controllo_v4_batch.mts):
 * stesso testo, stesso schema, così gli esiti si possono confrontare.
 */
import { z } from "zod/v4";

export const Box = z.array(z.number()).describe("[x0,y0,x1,y1] in millesimi della larghezza e dell'altezza (0-1000)");
export const Esito = z.object({
  tipo: z.enum(["foto", "pagina_con_piu_foto", "pagina_o_testo", "planimetria", "mappa_o_catastale", "immagine_google", "vuota_o_illeggibile"]),
  marchi: z.array(z.object({
    portale: z.enum(["ivg", "pbg", "astegiudiziarie", "fallco", "astalegale", "google", "altro"]),
    descrizione: z.string(),
    dove: Box,
  })),
  persone: z.array(z.object({
    tipo: z.enum(["persona_vera", "foto_di_famiglia", "in_tv_o_schermo", "quadro_poster_o_statua"]),
    viso_riconoscibile: z.boolean(),
    di_spalle: z.boolean(),
    aspetto_fotografico: z.enum(["si", "no", "dubbio"]),
    sicuro: z.boolean(),
    viso: Box,
  })),
  targhe: z.array(z.object({ targa_leggibile: z.boolean(), dove_veicolo: Box, dove_targa: Box })),
  cartelli: z.array(z.object({ descrizione: z.string(), dove: Box })),
  nomi: z.array(z.object({ testo: z.string(), dove: Box })),
  dubbio: z.boolean(),
  nota: z.string(),
});

export const SISTEMA = `Controlli foto di immobili in vendita all'asta prima che vadano su un sito pubblico. La foto deve uscire pulita:
niente marchi o filigrane di portali, niente visi riconoscibili, niente targhe leggibili, niente nomi di persone. Guarda TUTTA
l'immagine: bordi, angoli, sfondo, specchi, vetri, schermi. Un errore che lascia passare qualcosa è grave.

- tipo: "foto" se è una fotografia scattata sul posto. "pagina_con_piu_foto": pagina di perizia o collage con due o più
  foto separate (anche con didascalie o testo). "pagina_o_testo": pagina di testo, schermata, disegno, e anche UNA sola
  foto dentro una pagina di perizia o di documento, con intestazione, piè di pagina, numero di pagina, didascalia, timbro
  o righe di testo attorno (la foto si ritaglia dopo). "planimetria".
  "mappa_o_catastale": mappe, estratti catastali, ortofoto. "immagine_google": Street View, Google Maps, Google Earth
  o simili (indizi: scritta Google, sfocature automatiche di volti o targhe, ripresa dal centro della strada, frecce
  dell'interfaccia, vista satellitare). Una vista dall'alto o aerea obliqua è "immagine_google" se ha i segni di Google
  Earth, Maps o del satellite (3D dall'aspetto fuso o di plastica, alberi a «palloncino», interfaccia, scritta) oppure
  se è una vista aerea e resta il dubbio. Una foto da drone chiaramente vera e una foto presa da balcone, finestra o
  tetto sono "foto". "vuota_o_illeggibile": nera, bianca, rotta.
- marchi: ogni logo o scritta sovrimpressa di un portale, di un'agenzia o di un istituto (IVG Istituto Vendite Giudiziarie,
  PBG, Aste Giudiziarie, Fallco, Astalegale, Google, altri), anche chiara, semitrasparente o ripetuta. Una voce per ogni
  copia ben visibile (al massimo 8). NON contano la data o l'ora della fotocamera, né le insegne vere presenti sul posto. I cartelli di
  agenzie appesi sul posto NON vanno in marchi ma in cartelli.
  Il nome del modello del telefono stampato sulla foto (es. "Galaxy ...", "Shot on ...") va indicato come "altro".
- persone: solo persone VERE (o fotografie vere di persone). Elenca OGNI persona vera con il viso visibile, anche
  piccola, lontana, sul bordo o in fondo alla foto: il viso si sfoca anche se non è riconoscibile. NON sono persone: giacche o vestiti appesi, cuscini,
  ombre, manichini, sagome di mobili, riflessi confusi. La domanda da farsi è: «si vede un viso riconoscibile di una
  persona vera?». tipo: "persona_vera" (sul posto, anche riflessa); "foto_di_famiglia" per fotografie di persone
  appese o incorniciate; "in_tv_o_schermo" per persone su TV o monitor; "quadro_poster_o_statua" per dipinti, poster,
  santini, statue. viso_riconoscibile: true SOLO se si vede il viso e si potrebbe riconoscere chi è; false se la
  persona è di spalle, il viso è già coperto o sfocato dal perito, non si vede o è troppo piccolo. di_spalle: true SOLO
  se il viso di quella persona non è nella foto: è girata di spalle, il viso è già coperto, sfocato o pixelato dal
  perito, oppure la testa è fuori dall'inquadratura; false se si vede anche solo una parte del viso, anche piccolo,
  lontano, di profilo o confuso (quel viso si sfoca). aspetto_fotografico: il viso ha l'aspetto di una FOTOGRAFIA?
  "si" anche per una stampa d'epoca, in bianco e nero o seppia, un ritratto fotografico incorniciato o un poster
  fotografico; "no" solo se è chiaramente un dipinto, un disegno, un'illustrazione, un santino o una statua; "dubbio"
  se non sei certo. Per le persone vere e quelle in TV metti "si". sicuro: false se non
  sei certo che sia una persona vera o che il viso sia riconoscibile. viso: riquadro stretto attorno al VISO (se non
  si vede, attorno alla testa).
- targhe: ogni veicolo con la targa visibile, anche piccola, lontana, di sbieco o non leggibile (si copre lo stesso).
  targa_leggibile: true se i caratteri si leggono o quasi. dove_veicolo: il
  veicolo; dove_targa: la targa (se non la vedi bene, la zona dove dovrebbe essere).
- cartelli: ogni cartello di agenzia immobiliare o di vendita o affitto appeso sul posto (VENDESI, AFFITTASI, VENDE,
  logo, nome o telefono dell'agenzia) su muri, cancelli, balconi, finestre o pali, anche piccolo accanto alla porta o
  lontano. dove: riquadro attorno a TUTTO il cartello, bordi compresi (si sfoca intero).
- nomi: nomi o cognomi di persone leggibili (campanelli, cassette postali, targhette sulle porte, firme digitali, timbri),
  numeri di telefono o email. Non contano i nomi di negozi, marche o vie.
- dove: riquadro stretto attorno alla cosa, in millesimi: [sinistra, alto, destra, basso], 0-1000.
- dubbio: true se non sei sicuro. nota: al massimo 15 parole.`;


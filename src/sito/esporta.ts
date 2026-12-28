/**
 * Esporta i dati del sito: dopo la raccolta notturna scrive in `sito/dati/`
 *   - indice.json        tutte le aste immobiliari future ancora in vendita (card, ricerca, maggiori ribassi, numeri):
 *                        niente sospese, rinviate, revocate o chiuse dal PVP (ASTA_IN_VENDITA)
 *   - aste/{id}.json     la scheda completa di ogni asta; per un'asta con il termine delle offerte già passato
 *                        (ASTA_SCADUTA) solo l'avviso per chi apre il link: fuori da indice, ricerca, scheda e foto
 *   - foto/{id}/{n}.webp le foto, ridotte (1200 px e 480 px per le card)
 * Il sito è statico: legge questi file e non tocca mai il database (che resta privato).
 *
 *   npm run sito:esporta                 → dati + foto in sito/dati
 *   npm run sito:esporta -- --senza-foto → solo i dati
 *   npm run sito:esporta -- --pubblica   → e poi carica su Aruba (FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA)
 *   npm run sito:esporta -- --pubblica --solo-dati → carica solo dati/ (i file del sito sul server restano come sono)
 *   FOTO_PER_NOTTE=500 → foto nuove di al massimo 500 aste per giro, prima quelle con la vendita più vicina (12/12);
 *                        vuota o non valida vale 500 (per togliere il limite: senza-limite)
 *   FOTO_VERIFICA_PER_NOTTE=1500 → aste già online di cui contare le foto sul server a ogni giro (0 = nessuna)
 *   SITO_CALO_MASSIMO=20 → con --pubblica il giro si ferma se le aste esportate sono oltre il 20% in meno di quelle online
 *
 * Nell'indice e nella scheda «foto» è il numero di foto ONLINE: 0 finché le foto dell'asta non sono sul sito,
 * così la pagina non mostra immagini né link verso file che non esistono. Le foto si numerano in fila (1, 2, 3…)
 * contando solo quelle riuscite, e si dichiarano solo quelle che esistono davvero (14/12).
 *
 * Con --pubblica il giro si FERMA senza toccare il server (e avvisa con avviso-sito.md) se il manifest sul server non
 * si legge o se l'esportazione è vuota o molto più piccola del sito.
 *
 * Con --pubblica le foto già presenti sul sito non si rigenerano (elenco in dati/manifest.json sul server):
 * su GitHub, dove il disco riparte vuoto ogni notte, si scaricano da Drive solo le foto nuove.
 */
import "dotenv/config";
import { appendFileSync, writeFileSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connettiPostgres, E_PERIZIA } from "../db/repo.js";
import { regioneSulSito } from "../fasi/contesto.js";
import { conAccentiNeiCampiLetti } from "../perizie/accenti.js";
import { ASTA_IN_VENDITA, ASTA_SCADUTA, TERMINE_CREDIBILE, TERMINE_DA_VERIFICARE } from "../db/repo.js";
import { ArchivioDrive } from "../storage/archivio.js";
import { fotoDichiarate, limiteFoto, limiteFotoValido, schedaScaduta } from "./dati.js";
import { datiPubblici, planimetriePronte, tipologiaPubblica, verificaPubblico, type Riga } from "./pubblico.js";
import { fotoLocali, preparaFoto } from "./foto.js";
import { asteConRibassi } from "./storia.js";
import { lottiPerProcedura } from "./ribassi.js";
import { caloMassimo, esportazioneSospetta, GiroBloccato, limiteVerifica, Pubblicazione, TITOLO_CALO } from "./pubblica.js";

const USCITA = process.env.SITO_DATI ?? "sito/dati";
const FOTO_PER_ASTA = 8;



async function main() {
  const senzaFoto = process.argv.includes("--senza-foto");
  const pub = process.argv.includes("--pubblica") ? await Pubblicazione.apri() : null;
  let fotoOnline = new Set(pub?.manifest.foto ?? []);
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  const righe = await conn.q<Riga>(
    `select a.id_annuncio, a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.provincia, a.regione,
            a.tribunale, a.procedura, a.anno_procedura, a.numero_lotto, a.indirizzo, a.descrizione,
            a.prezzo_base, a.offerta_minima, a.rialzo_minimo, a.tipo_vendita, a.modalita_vendita,
            to_char(a.data_ora_vendita, 'YYYY-MM-DD"T"HH24:MI') vendita,
            to_char(${TERMINE_CREDIBILE}, 'YYYY-MM-DD"T"HH24:MI') termine, ${ASTA_SCADUTA} scaduta,
            ${TERMINE_DA_VERIFICARE} termine_da_verificare,
            a.data_pubblicazione, a.ultimo_controllo, a.link_pvp, a.lat, a.lon, a.stato_occupazione occupazione_pvp,
            c.esito, c.tipologia tipologia_ai, c.camere, c.bagni, c.locali, c.vani_catastali, c.mq, c.mq_tipo,
            c.piano, c.ascensore, c.stato_occupazione, c.abusi, c.costo_regolarizzazione, c.spese_condominiali_insolute,
            c.pertinenze, c.creato_il perizia_letta_il,
            c.stato_manutenzione, c.anno_costruzione, c.classe_energetica, c.unita,
            c.valore_stima, c.riscaldamento, c.piani_edificio, c.descrizione descrizione_ai,
            -- testi in cui si cercano i problemi gravi: servono solo a decidere, non escono nei file pubblici
            jsonb_build_object('conformita_urbanistica_nota', c.dati->'conformita_urbanistica_nota',
              'conformita_catastale_nota', c.dati->'conformita_catastale_nota', 'abusi_nota', c.dati->'abusi_nota',
              'sintesi', c.dati->'sintesi', 'descrizione', c.dati->'descrizione',
              'costi_regolarizzazione', c.dati->'costi_regolarizzazione',
              'costo_regolarizzazione_motivo', c.dati->'costo_regolarizzazione_motivo') testi_perizia,
            -- per la classifica dei maggiori ribassi (ribassi.ts): servono solo a decidere, non escono nei file pubblici
            c.dati->'_metodo_lotto'->>'esito' esito_lotto,
            case when jsonb_typeof(c.dati->'valore_mercato_euro') = 'number' then c.dati->>'valore_mercato_euro' end valore_mercato,
            -- regione mancante (annuncio senza provincia): la più frequente tra le aste dello stesso tribunale
            coalesce(a.regione, (select b.regione from aste b where b.tribunale = a.tribunale and b.regione is not null
                                  group by b.regione order by count(*) desc limit 1)) regione_stimata,
            -- perizie di QUALUNQUE portale (Daniele 19/12 22:30: PVP, Fallco, Aste Giudiziarie, astalegale… si usano tutte)
            (select bool_or(l.fonte <> 'pvp') from allegati l where l.id_allegato = any(c.perizie)) perizia_esterna,
            exists (select 1 from allegati l where l.id_annuncio = a.id_annuncio and l.drive_file_id is not null and l.drive_file_id <> 'non-disponibile'
                      and ((l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') or ${E_PERIZIA})) ha_perizia,
            -- foto pubbliche: SOLO PVP (Daniele, 19/12). Quelle di astalegale, Aste Giudiziarie e Fallco restano
            -- nell'archivio interno e non vanno mai sul sito, nei PDF, nelle mail o su Aruba.
            (select array_agg(i.drive_file_id order by i.ordine) from immagini i
              where i.id_annuncio = a.id_annuncio and i.drive_file_id is not null and i.fonte = 'pvp') foto,
            -- foto di altri siti nel database (Fallco, Aste Giudiziarie…): quelle già sul server non valgono come «online»
            exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte <> 'pvp') foto_esterne
     from aste a
     -- analisi della perizia da qualunque portale (Daniele 19/12 22:30)
     left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
     where ${ASTA_IN_VENDITA} and a.dettaglio_completo
       and a.categoria not in ('beni_mobili', 'crediti_societa')
       and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     order by a.data_ora_vendita`,
  );
  // lettura a parte e tollerante: se la tabella non c'è ancora, l'elenco delle aste esce lo stesso
  const conPlanimetria = await planimetriePronte(conn.q);
  for (const r of righe) r.planimetria_pronta = conPlanimetria.has(String(r.id_annuncio));
  const lotti = lottiPerProcedura(righe);
  for (const r of righe) r.lotti_in_vendita = lotti(r);
  const conRibassi = await asteConRibassi(conn.q, ASTA_IN_VENDITA);
  for (const r of righe) r.storia_ribassi = conRibassi.has(String(r.id_annuncio));
  const [ultima] = await conn.q<{ fine: Date }>(
    "select fine from esecuzioni where stato = 'ok' and fine is not null order by fine desc limit 1",
  );
  const oggi = new Date();
  // letture salvate senza accenti («difformita», «unita'»): si correggono qui, alla pubblicazione, senza toccare il database
  for (const r of righe) conAccentiNeiCampiLetti(r);

  // Aste «online» caricate prima del 14/12: si contano sul server le foto che ci sono davvero, un po' a ogni giro
  // (prima le vendite più vicine). Chi non ha nemmeno la prima foto torna tra quelle da preparare.
  if (pub) {
    const daVerificare = righe.map((r) => Number(r.id_annuncio)).filter((id) => fotoOnline.has(id) && pub.manifest.fotoN?.[id] == null);
    if (daVerificare.length) {
      const v = await pub.verificaFoto(daVerificare, limiteVerifica(process.env.FOTO_VERIFICA_PER_NOTTE));
      console.log(
        `🔎 Foto online contate sul server: ${v.verificate} aste (${v.vuote} senza foto: si preparano di nuovo), ` +
          `${daVerificare.length - v.verificate} restano per i prossimi giri`,
      );
      fotoOnline = new Set(pub.manifest.foto);
    }
  }
  const fotoContate = pub?.manifest.fotoN ?? {};

  await mkdir(join(USCITA, "aste"), { recursive: true });
  const indice = [];
  const archivio = senzaFoto ? null : new ArchivioDrive();
  let fotoNuove = 0;
  const limite = limiteFoto(process.env.FOTO_PER_NOTTE);
  if (archivio && !limiteFotoValido(process.env.FOTO_PER_NOTTE))
    console.warn(`⚠️  FOTO_PER_NOTTE vuota o non valida («${process.env.FOTO_PER_NOTTE ?? ""}»): uso ${limite}`);
  let astePreparate = 0, asteRinviate = 0;

  // Regione in caricamento (sulSito: false): schede e foto si preparano e si caricano un po' alla volta,
  // ma l'asta entra nell'indice (elenco, ricerca, maggiori ribassi) solo quando la regione viene pubblicata.
  const tutte: number[] = [];
  const scadute: number[] = [];
  for (const r of righe) {
    const id = Number(r.id_annuncio);
    if (r.scaduta) {
      // termine delle offerte passato: niente indice, scheda né foto (quelle online si tolgono); resta solo l'avviso
      const avviso = schedaScaduta({ id, tip: tipologiaPubblica(r), cat: r.categoria, com: r.comune, pr: r.sigla_provincia, prov: r.provincia, reg: r.regione, termine: r.termine });
      // REGOLA OBBLIGATORIA (Daniele, 21/12/2026): vale anche per l'avviso, che è un file pubblico come gli altri
      const vietatoAvviso = verificaPubblico(avviso as unknown as Record<string, unknown>);
      if (vietatoAvviso.length)
        throw new GiroBloccato(
          TITOLO_VALORI_VERI,
          `Asta ${id} (avviso di asta chiusa): ${[...new Set(vietatoAvviso)].join("; ")}.\n\nIl giro si è fermato prima di caricare o cancellare qualcosa: il sito è rimasto com'è.`,
        );
      scadute.push(id);
      await writeFile(join(USCITA, "aste", `${id}.json`), JSON.stringify(avviso));
      continue;
    }
    const foto = (r.foto ?? []).slice(0, FOTO_PER_ASTA);
    // un'asta con foto di altri siti nel database può averle sul server (giri fino al 17/12): non conta come «online»,
    // così le foto PVP, se ci sono, si preparano e sostituiscono quelle; senza foto PVP dichiara 0 foto (19/12)
    const online = fotoOnline.has(id) && !r.foto_esterne;
    // le righe arrivano in ordine di data di vendita: il limite lascia per le notti dopo le aste più lontane
    const dirFoto = join(USCITA, "foto", String(id));
    let preparate: number | null = null; // foto pronte in locale per il caricamento
    if (archivio && foto.length && !online) {
      if (astePreparate < limite) {
        astePreparate++;
        const f = await preparaFoto((x) => archivio.leggi(x), dirFoto, foto, (t) => console.warn(`   ⚠️  asta ${id}, ${t}`));
        fotoNuove += f.nuove;
        preparate = f.totale;
      } else asteRinviate++;
    }
    if (preparate == null && !online) preparate = fotoLocali(dirFoto);
    const nFoto = fotoDichiarate(foto.length, { online, manifestNoto: !!pub, contate: online ? (fotoContate[id] ?? null) : null, preparate });
    // I dati pubblici li costruisce pubblico.ts, che tiene fuori occupazione, conformità e punti di attenzione.
    const { breve, scheda } = datiPubblici(r, { nFoto, oggi });
    // REGOLA OBBLIGATORIA (Daniele, 21/12/2026): se un file pubblico contiene quei valori il giro si ferma qui, prima di
    // scrivere e di caricare qualcosa. Il sito resta com'è.
    const vietato = [...verificaPubblico(breve, r), ...verificaPubblico(scheda, r)];
    if (vietato.length)
      throw new GiroBloccato(
        TITOLO_VALORI_VERI,
        `Asta ${id}: ${[...new Set(vietato)].join("; ")}.\n\nIl giro si è fermato prima di caricare o cancellare qualcosa: il sito è rimasto com'è.\n` +
          "Occupazione, conformità e punti di attenzione stanno solo nella Scheda Analisi: va corretta l'esportazione (src/sito/pubblico.ts).",
      );
    tutte.push(id);
    if (regioneSulSito(r.regione_stimata)) indice.push(breve);
    await writeFile(join(USCITA, "aste", `${id}.json`), JSON.stringify(scheda));
  }

  // schede delle aste uscite dall'orizzonte: si tolgono
  const vive = new Set([...tutte, ...scadute].map((id) => `${id}.json`));
  for (const f of await readdir(join(USCITA, "aste"))) if (!vive.has(f)) await rm(join(USCITA, "aste", f));

  const unGiorno = 86_400_000;
  const numeri = {
    attive: indice.length,
    nuoveOggi: indice.filter((a) => a.pub && oggi.getTime() - new Date(a.pub).getTime() <= 2 * unGiorno).length,
    settimana: indice.filter((a) => new Date(a.data).getTime() - oggi.getTime() <= 7 * unGiorno).length,
  };
  await writeFile(
    join(USCITA, "indice.json"),
    JSON.stringify({ aggiornato: (ultima?.fine ?? oggi).toISOString(), numeri, aste: indice }),
  );
  console.log(
    `🌐 Sito: ${indice.length} aste nell'elenco (${tutte.length - indice.length} in preparazione, regione non ancora pubblicata; ` +
      `${scadute.length} con il termine delle offerte passato: solo l'avviso) ` +
      `in ${USCITA}${archivio ? `, foto nuove ${fotoNuove} (aste ${astePreparate}${asteRinviate ? `, ${asteRinviate} rinviate al prossimo giro per il limite di ${limite}` : ""})` : ""}`,
  );
  await conn.chiudi();
  if (pub) {
    // Esportazione vuota o molto più piccola del sito: non si pubblica (cancellerebbe schede e foto dal server).
    const prima = Object.keys(pub.manifest.file).filter((k) => k.startsWith("dati/aste/")).length;
    const limiteCalo = caloMassimo(process.env.SITO_CALO_MASSIMO);
    const motivo = indice.length === 0 ? "L'indice è vuoto: nessuna asta da pubblicare." : esportazioneSospetta(prima, tutte.length + scadute.length, limiteCalo);
    if (motivo)
      throw new GiroBloccato(
        TITOLO_CALO,
        `${motivo}\n\nIl giro si è fermato prima di caricare o cancellare qualcosa: il sito è rimasto com'è.\n` +
          "Di solito vuol dire che la raccolta o il database hanno un problema: controlla l'ultima raccolta.\n" +
          "Se invece il calo è vero, imposta per un giro la variabile del repository SITO_CALO_MASSIMO a 100, " +
          "lancia «Aggiorna sito (solo dati)» e poi toglila.",
      );
    await pub.carica(USCITA, tutte, process.argv.includes("--solo-dati"));
  }
}

const TITOLO_VALORI_VERI = "Sito non aggiornato: un file pubblico conteneva occupazione o conformità";

main().catch((err) => {
  if (err instanceof GiroBloccato) {
    // sito non toccato. avviso-sito.md (prima riga = titolo) diventa una segnalazione via email: vedi raccolta.yml
    const quando = new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome" });
    console.error(`⛔ ${err.titolo}\n${err.message}`);
    try {
      writeFileSync("avviso-sito.md", `${err.titolo}\n\nGiro del ${quando}.\n\n${err.message}\n`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `⛔ **${err.titolo}**\n\n${err.message}\n`);
    } catch {
      // l'avviso su file è un di più: il giro esce comunque con errore
    }
  } else console.error(err);
  process.exit(1);
});

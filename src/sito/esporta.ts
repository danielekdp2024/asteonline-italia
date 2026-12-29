/**
 * Esporta i dati del sito: dopo la raccolta notturna scrive in `sito/dati/`
 *   - indice.json        tutte le aste immobiliari future ancora in vendita (card, ricerca, maggiori ribassi, numeri):
 *                        niente sospese, rinviate, revocate o chiuse dal PVP (ASTA_IN_VENDITA)
 *   - aste/{id}.json     la scheda completa di ogni asta; per un'asta con il termine delle offerte già passato
 *                        (ASTA_SCADUTA) solo l'avviso per chi apre il link: fuori da indice, ricerca, scheda e foto
 *   - foto/{id}/{n}.webp le foto, ridotte (1200 px e 480 px per le card)
 *     SOLO le copie corrette delle foto «approvate» (regole foto di Daniele, 28/12/2026: fotoPubblicabili); le foto
 *     di elenchi/foto-escluse.txt (immagini Google e viste dall'alto) mai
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
 *   --rifai <elenco> --rifatte <file> → ripasso (sito-mattino.yml): le gallerie già online delle aste dell'elenco si
 *                        rifanno con le copie corrette approvate; le foto vecchie si tolgono solo dopo che le nuove sono
 *                        sul server. In <file> le sole aste rifatte davvero (caricamento completo). Mai con --senza-foto.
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
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connettiPostgres, E_PERIZIA } from "../db/repo.js";
import { regioneSulSito } from "../fasi/contesto.js";
import { conAccentiNeiCampiLetti } from "../perizie/accenti.js";
import { ASTA_IN_VENDITA, ASTA_SCADUTA, TERMINE_CREDIBILE, TERMINE_DA_VERIFICARE } from "../db/repo.js";
import { ArchivioDrive } from "../storage/archivio.js";
import { fotoDichiarate, limiteFoto, limiteFotoValido, schedaScaduta } from "./dati.js";
import { datiPubblici, planimetriePronte, tipologiaPubblica, verificaPubblico, type Riga } from "./pubblico.js";
import { fotoDaDichiarare, fotoLocali, leggiFotoEscluse, preparaFoto, sceltaGalleria } from "./foto.js";
import { asteConRibassi } from "./storia.js";
import { lottiPerProcedura } from "./ribassi.js";
import { caloMassimo, esportazioneSospetta, GiroBloccato, limiteVerifica, Pubblicazione, TITOLO_CALO, type Rifacimento } from "./pubblica.js";
import { leggiElenco } from "./togli-foto-esterne.js";

const USCITA = process.env.SITO_DATI ?? "sito/dati";
const FOTO_PER_ASTA = 8;
/** Foto da non pubblicare mai (Daniele, 28/12/2026): immagini Google e viste dall'alto, una per una. */
const FOTO_ESCLUSE = leggiFotoEscluse(readFileSync(new URL("../../elenchi/foto-escluse.txt", import.meta.url), "utf8"));



async function main() {
  const senzaFoto = process.argv.includes("--senza-foto");
  const opz = (nome: string) => (process.argv.includes(nome) ? process.argv[process.argv.indexOf(nome) + 1] : undefined);
  const fileRifai = opz("--rifai"), fileRifatte = opz("--rifatte");
  // con le foto sospese il ripasso non parte: toglierebbe le foto vecchie senza mettere le nuove (Daniele, 29/12, C1)
  if (fileRifai && senzaFoto) throw new Error("--rifai con --senza-foto: il ripasso delle gallerie non si fa con le foto sospese");
  if (fileRifai && !fileRifatte) throw new Error("--rifai richiede --rifatte <file>");
  // il ripasso tocca le gallerie già online: solo con l'interruttore B acceso (Daniele, 29/12/2026)
  if (fileRifai && process.env.RIPASSO_GALLERIE !== "accesa") throw new Error("--rifai senza RIPASSO_GALLERIE=accesa: le gallerie online non si toccano");
  const rifai = new Set(fileRifai ? leggiElenco(readFileSync(fileRifai, "utf8")) : []);
  const rifacimento: Rifacimento = { conFoto: new Set(), vuote: new Set() };
  const pub = process.argv.includes("--pubblica") ? await Pubblicazione.apri() : null;
  let fotoOnline = new Set(pub?.manifest.foto ?? []);
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  // Online va solo la copia corretta delle foto «approvate» (regole foto di Daniele, 28/12/2026). Finché la
  // migrazione 0035 non è applicata il database non ha lo stato delle foto: tutte valgono «da controllare» e nessuna
  // foto nuova si prepara (quelle già online restano).
  const colonne = new Set(
    (await conn.q<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'immagini' and column_name in ('stato', 'drive_file_id_corretta', 'ritagli_corretti')",
    )).map((c) => c.column_name),
  );
  const conStato = colonne.has("stato") && colonne.has("drive_file_id_corretta") && colonne.has("ritagli_corretti");
  if (!conStato) console.warn("⚠️  immagini senza stato del controllo (migrazione 0035 non applicata): nessuna foto nuova va online");
  const campiFoto = conStato
    ? "'stato', i.stato, 'drive_file_id_corretta', i.drive_file_id_corretta, 'ritagli_corretti', i.ritagli_corretti"
    : "'stato', 'da_controllare', 'drive_file_id_corretta', null";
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
            (select json_agg(json_build_object('drive_file_id', i.drive_file_id, ${campiFoto}) order by i.ordine) from immagini i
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
    // Per un'asta nuova si preparano solo le copie corrette delle foto «approvate» (fotoPubblicabili), senza le escluse
    // (immagini Google e viste dall'alto, 28/12). Le gallerie già online restano identiche, numero di foto compreso
    // (Daniele, 29/12: le foto presenti nel sito non si toccano): per loro conta `tutte`, senza esclusioni né stati.
    const scelta = sceltaGalleria(r.foto, FOTO_ESCLUSE, FOTO_PER_ASTA);
    // un'asta con foto di altri siti nel database può averle sul server (giri fino al 17/12): non conta come «online»,
    // così le foto PVP, se ci sono, si preparano e sostituiscono quelle; senza foto PVP dichiara 0 foto (19/12)
    // ripasso: un'asta online dell'elenco si prepara come nuova con le sole copie approvate; se il limite della notte
    // non lo permette resta com'è (galleria vecchia, conteggio vecchio) e torna nell'elenco domani
    // e solo a controllo finito: con le foto a metà (lotto interrotto) la galleria vecchia resta com'è (29/12, A1)
    let rifare = rifai.has(id) && fotoOnline.has(id) && !r.foto_esterne && !!pub && scelta.finito;
    if (rifare && scelta.daPreparare.length && !(archivio && astePreparate < limite)) rifare = false;
    const online = fotoOnline.has(id) && !r.foto_esterne && !rifare;
    // le righe arrivano in ordine di data di vendita: il limite lascia per le notti dopo le aste più lontane
    const dirFoto = join(USCITA, "foto", String(id));
    let preparate: number | null = null; // foto pronte in locale per il caricamento
    const foto = online ? scelta.tutte : scelta.daPreparare;
    if (archivio && foto.length && !online) {
      if (astePreparate < limite) {
        astePreparate++;
        const f = await preparaFoto((x) => archivio.leggi(x), dirFoto, foto, (t) => console.warn(`   ⚠️  asta ${id}, ${t}`));
        fotoNuove += f.nuove;
        preparate = f.totale;
      } else asteRinviate++;
    }
    if (preparate == null && !online) preparate = fotoLocali(dirFoto);
    // asta nuova: le foto preparate; asta online: le foto sul server, con i ritagli della fase A (correzione A2, 29/12)
    let nFoto = fotoDaDichiarare(scelta, { online, manifestNoto: !!pub, contate: online ? (fotoContate[id] ?? null) : null, preparate });
    if (rifare) {
      if (!foto.length) rifacimento.vuote.add(id); // tutte controllate, nessuna approvata: resta senza foto
      else if (preparate) rifacimento.conFoto.add(id);
      else {
        // copie non preparate (errore di Drive): la galleria vecchia resta, si riprova al prossimo giro
        nFoto = fotoDichiarate(scelta.tutte.length, { online: true, manifestNoto: true, contate: fotoContate[id] ?? null, preparate: null });
      }
    }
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
    const rifatte = await pub.carica(USCITA, tutte, process.argv.includes("--solo-dati"), rifacimento);
    // solo qui, a caricamento finito: se il caricamento si interrompe il file non c'è e nessuna asta è segnata rifatta
    if (fileRifatte) writeFileSync(fileRifatte, `# gallerie rifatte (${new Date().toISOString()})\n${rifatte.join("\n")}\n`);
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

// Quello che arriva dall'area personale dei clienti: richieste di consulenza e di contatto,
// analisi della perizia da preparare, e i mandati. Solo lo staff (regole della migrazione 0007).
import { $, avvia, conPulsante, dati, h, messaggio, nomeCliente, quando, sb } from "./gestione.js";
import { bozzaPer, restaDaCompletare } from "./bozza-analisi.js";

const sessione = await avvia("richieste");

const TIPI = { consulenza: "Consulenza", contatto: "Contatto", cancellazione: "Cancellazione dell'account" };
const STATI_RICHIESTA = { nuova: ["da richiamare", "tag--pieno"], presa_in_carico: ["presa in carico", "tag--wa"], chiusa: ["chiusa", ""] };
const STATI_ANALISI = { richiesta: ["da preparare", "tag--pieno"], in_revisione: ["bozza salvata", "tag--wa"], pronta: ["pronta", "tag--ok"], non_disponibile: ["perizia non disponibile", ""] };
const STATI_MANDATO = { proposto: ["proposto", "tag--wa"], firmato: ["firmato, acconto da ricevere", "tag--pieno"], acconto_ricevuto: ["in corso", "tag--ok"], concluso: ["concluso", ""], annullato: ["annullato", ""] };
const PARTI = [["occupazione", "Stato di occupazione"], ["difformita", "Difformità e abusi"], ["stima", "Come è stata fatta la stima"], ["vincoli_spese", "Vincoli e spese a carico dell'aggiudicatario"]];
const oggi = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
const contatti = (x) => [x.cliente_telefono && h("a", { href: `tel:${x.cliente_telefono.replace(/[^+\d]/g, "")}` }, x.cliente_telefono), x.cliente_email]
  .filter(Boolean).flatMap((c, i) => (i ? [" · ", c] : [c]));
const asta = (x) => x.id_annuncio && h("div", { class: "fatti" },
  `Asta n. ${x.id_annuncio}: ${x.tipologie_pvp?.[0] ?? x.categoria ?? "immobile"} a ${x.comune ?? "?"}${x.sigla_provincia ? ` (${x.sigla_provincia})` : ""} · `,
  h("a", { href: `../#asta/${x.id_annuncio}`, target: "_blank", rel: "noopener" }, "scheda"), " · ",
  h("a", { href: x.link_pvp, target: "_blank", rel: "noopener" }, "PVP"));
const cliente = (x) => h("a", { href: `cliente.html?id=${x.cliente_id}` }, nomeCliente(x));
const tag = ([testo, classe]) => h("span", { class: `tag ${classe}` }, testo);

let ancheChiuse = false, analisiAperta = null;

async function carica() {
  const box = $("#contenuto");
  let richieste, analisi, mandati, clienti;
  try {
    [richieste, analisi, mandati, clienti] = (await Promise.all([
      sb.from("gestione_richieste").select("*").order("creato_il", { ascending: false }).limit(500),
      sb.from("gestione_analisi").select("*").order("richiesta_il", { ascending: false }).limit(500),
      sb.from("gestione_mandati").select("*").order("creato_il", { ascending: false }).limit(500),
      sb.from("clienti").select("id,nome,cognome").order("cognome").order("nome").limit(1000),
    ])).map(dati);
  } catch (e) {
    box.replaceChildren(h("p", { class: "avviso avviso--ko" }, e.message));
    return;
  }
  const aperte = richieste.filter((r) => r.stato !== "chiusa");
  const daFare = analisi.filter((p) => ["richiesta", "in_revisione"].includes(p.stato));
  $("#conteggio").textContent = `${aperte.length} ${aperte.length === 1 ? "richiesta aperta" : "richieste aperte"} · ${daFare.length} ${daFare.length === 1 ? "analisi da preparare" : "analisi da preparare"}`;

  /** Un pulsante che cambia qualcosa e ricarica l'elenco. */
  const fai = (testo, tabella, id, modifiche, opzioni = {}) => h("button", { class: `btn ${opzioni.classe ?? ""}`, type: "button",
    onclick: (e) => {
      const blocco = opzioni.blocca?.();
      if (blocco) return messaggio(blocco, "wa");
      if (opzioni.conferma && !confirm(opzioni.conferma)) return;
      conPulsante(e.currentTarget, async () => {
        dati(await sb.from(tabella).update(typeof modifiche === "function" ? modifiche() : modifiche).eq("id", id));
        if (opzioni.fatto) messaggio(opzioni.fatto);
        await carica();
      });
    } }, testo);

  const viste = ancheChiuse ? richieste : aperte;
  box.replaceChildren(
    // ── consulenze e contatti ──
    h("section", { class: "card" }, h("h2", {}, "Consulenze e contatti"),
      h("label", { class: "spunta", style: "margin-bottom:8px" },
        h("input", { type: "checkbox", checked: ancheChiuse, onchange: (e) => { ancheChiuse = e.currentTarget.checked; carica(); } }), "Mostra anche le richieste chiuse"),
      viste.length === 0 ? h("p", { class: "vuoto" }, "Nessuna richiesta da gestire.")
        : viste.map((r) => {
          const nota = h("textarea", { rows: 2, "aria-label": "Nota interna", placeholder: "Nota interna (il cliente non la vede)" }, r.nota_staff ?? "");
          return h("article", { class: "asta" },
            h("div", {},
              h("div", { class: "titolo" }, `${TIPI[r.tipo] ?? r.tipo} · `, cliente(r), " ", tag(STATI_RICHIESTA[r.stato]),
                r.tipo === "cancellazione" && h("span", { class: "tag tag--ko" }, "vuole cancellare i suoi dati")),
              h("div", { class: "fatti" }, contatti(r), ` · ricevuta il ${quando(r.creato_il, true)}`, !r.cliente_marketing && " · niente comunicazioni commerciali"),
              asta(r),
              r.messaggio && h("p", { style: "margin-top:8px" }, `«${r.messaggio}»`)),
            h("div", {}, nota),
            h("div", { class: "azioni" },
              r.stato === "nuova" && fai("Prendo in carico", "richieste", r.id, () => ({ stato: "presa_in_carico", nota_staff: nota.value.trim() || null }), { classe: "btn--primario" }),
              r.stato !== "chiusa" && fai("Chiudi", "richieste", r.id, () => ({ stato: "chiusa", gestita_il: new Date().toISOString(), nota_staff: nota.value.trim() || null })),
              r.stato === "chiusa" && fai("Riapri", "richieste", r.id, { stato: "presa_in_carico", gestita_il: null }),
              fai("Salva nota", "richieste", r.id, () => ({ nota_staff: nota.value.trim() || null }), { classe: "btn--piano", fatto: "Nota salvata." })));
        })),

    // ── analisi della perizia ──
    h("section", { class: "card" }, h("h2", {}, "Analisi della perizia"),
      h("p", { class: "muted piccolo", style: "margin-bottom:8px" }, "Solo ciò che la perizia dichiara, con il rimando alla pagina. Nessun giudizio sulla convenienza: il cliente vede il testo solo quando la rendi pronta."),
      analisi.length === 0 ? h("p", { class: "vuoto" }, "Nessuna analisi richiesta.")
        : analisi.map((p) => {
          const aperta = analisiAperta === p.id;
          const campi = Object.fromEntries(PARTI.map(([k]) => [k, h("textarea", { id: `a-${p.id}-${k}`, rows: 4 }, p[k] ?? "")]));
          const nota = h("textarea", { id: `a-${p.id}-nota`, rows: 2 }, p.nota_staff ?? "");
          const testo = () => ({ ...Object.fromEntries(PARTI.map(([k]) => [k, campi[k].value.trim() || null])), nota_staff: nota.value.trim() || null, rivista_da: sessione.profilo.id });
          const bozza = bozzaPer(p);
          const usaBozza = () => {
            const piene = PARTI.filter(([k]) => campi[k].value.trim());
            if (piene.length && !confirm("Le caselle già scritte verranno sostituite con la bozza. Confermi?")) return;
            for (const [k] of PARTI) campi[k].value = bozza.parti[k] ?? "";
            messaggio("Bozza copiata nelle caselle: rivedila sulla perizia prima di salvarla.");
          };
          const riquadroBozza = !bozza ? h("p", { class: "avviso avviso--wa", style: "margin:0" }, "Nessuna bozza automatica: la perizia non è ancora stata letta dal motore.")
            : h("div", { class: "avviso avviso--wa", style: "margin:0;display:grid;gap:8px" }, ...[
              bozza.problema && h("div", {}, bozza.problema),
              bozza.origine === "lettura" && h("div", {}, h("strong", {}, "Bozza automatica dalla lettura della perizia"),
                bozza.info.creataIl ? ` del ${quando(bozza.info.creataIl)}` : "", ". ",
                bozza.info.documenti.length ? `Documenti letti: ${bozza.info.documenti.join("; ")}. ` : "",
                "È una bozza scritta dall'AI: va controllata sulla perizia."),
              bozza.origine === "scheda" && h("div", {}, h("strong", {}, "Bozza automatica dai dati già letti dal motore"),
                ". Copre poco il metodo di stima e i vincoli: la lettura dedicata della perizia arriva con l'aggiornamento notturno."),
              bozza.daVerificare.length > 0 && h("div", {}, h("strong", {}, "Da verificare (non va al cliente):"),
                h("ul", { style: "margin:4px 0 0 20px" }, bozza.daVerificare.map((x) => h("li", {}, x)))),
              bozza.parti && h("div", {}, h("button", { class: "btn", type: "button", onclick: usaBozza }, "Usa la bozza")),
            ].filter(Boolean));
          return h("article", { class: "asta" },
            h("div", {},
              h("div", { class: "titolo" }, cliente(p), " ", tag(STATI_ANALISI[p.stato])),
              h("div", { class: "fatti" }, contatti(p), ` · chiesta il ${quando(p.richiesta_il)}`, p.pronta_il && ` · pronta il ${quando(p.pronta_il)}`),
              asta(p),
              h("div", { class: "fatti" }, p.perizia_letta
                ? `Dalla perizia letta: occupazione ${p.occupazione_perizia ?? "non indicata"}; abusi ${p.abusi_perizia == null ? "non indicati" : p.abusi_perizia ? "segnalati" : "non segnalati"}.`
                : "Perizia non ancora letta dal motore: va aperta dal PVP.",
                p.stato === "richiesta" && bozzaPer(p)?.origine === "lettura" && " Bozza automatica pronta da rivedere.")),
            h("div", {}),
            h("div", { class: "azioni" }, h("button", { class: "btn", type: "button", "aria-expanded": String(aperta),
              onclick: () => { analisiAperta = aperta ? null : p.id; carica(); } }, aperta ? "Chiudi" : p.stato === "pronta" ? "Rivedi" : "Scrivi l'analisi")),
            aperta && h("div", { class: "scarto", style: "display:grid;gap:16px" },
              riquadroBozza,
              PARTI.map(([k, etichetta]) => h("div", { class: "campo c12" }, h("label", { for: `a-${p.id}-${k}` }, etichetta), campi[k])),
              h("div", { class: "campo c12" }, h("label", { for: `a-${p.id}-nota` }, "Nota interna (il cliente non la vede)"), nota),
              h("div", { class: "azioni" },
                fai("Salva bozza", "analisi_perizie", p.id, () => ({ ...testo(), stato: p.stato === "pronta" ? "pronta" : "in_revisione" }), { fatto: "Bozza salvata." }),
                fai(p.stato === "pronta" ? "Aggiorna il testo pronto" : "Rendi pronta per il cliente", "analisi_perizie", p.id,
                  () => ({ ...testo(), stato: "pronta", pronta_il: p.pronta_il ?? new Date().toISOString() }),
                  { classe: "btn--primario", conferma: "Il cliente vedrà subito questo testo nella sua area personale. Confermi?", fatto: "Analisi pronta: il cliente ora la vede.",
                    blocca: () => restaDaCompletare(PARTI.map(([k]) => campi[k].value))
                      && "Nel testo ci sono ancora i promemoria della bozza («da ricavare dalla perizia»): completali o toglili prima di renderla pronta." }),
                p.stato !== "pronta" && fai("Perizia non disponibile", "analisi_perizie", p.id, () => ({ nota_staff: nota.value.trim() || null, stato: "non_disponibile" }),
                  { classe: "btn--piano", conferma: "Il cliente vedrà «perizia non disponibile» e questa richiesta non conterà nel suo tetto di 3. Confermi?" }))));
        })),

    // ── mandati ──
    h("section", { class: "card" }, h("h2", {}, "Mandati"),
      h("p", { class: "muted piccolo", style: "margin-bottom:8px" }, "Ricerca dell'immobile e accompagnamento in asta: acconto alla firma e provvigione ad aggiudicazione. Il pagamento avviene con bonifico, fuori dal sito."),
      h("form", { class: "azioni", style: "margin-bottom:16px;align-items:flex-end", onsubmit: (e) => { e.preventDefault();
        const id = Number($("#m-cliente").value);
        if (!id) return messaggio("Scegli il cliente.", "wa");
        conPulsante(e.submitter, async () => { dati(await sb.from("mandati").insert({ cliente_id: id })); messaggio("Mandato aggiunto come «proposto»."); await carica(); });
      } },
        h("div", { class: "campo", style: "flex:1 1 260px;max-width:360px" }, h("label", { for: "m-cliente" }, "Nuovo mandato per"),
          h("select", { id: "m-cliente" }, h("option", { value: "" }, "Scegli il cliente…"), clienti.map((c) => h("option", { value: c.id }, nomeCliente(c))))),
        h("button", { class: "btn", type: "submit" }, "Aggiungi mandato")),
      mandati.length === 0 ? h("p", { class: "vuoto" }, "Nessun mandato.")
        : mandati.map((m) => h("article", { class: "asta" },
          h("div", {},
            h("div", { class: "titolo" }, cliente(m), " ", tag(STATI_MANDATO[m.stato])),
            h("div", { class: "fatti" }, contatti(m)),
            h("div", { class: "fatti" }, [`Acconto ${Number(m.acconto).toLocaleString("it-IT")} € · provvigione ${Number(m.provvigione_pct).toLocaleString("it-IT")}%`,
              m.firmato_il && `firmato il ${quando(m.firmato_il)}`, m.acconto_ricevuto_il && `acconto ricevuto il ${quando(m.acconto_ricevuto_il)}`,
              m.concluso_il && `concluso il ${quando(m.concluso_il)}`].filter(Boolean).join(" · "))),
          h("div", {}),
          h("div", { class: "azioni" },
            m.stato === "proposto" && fai("Segna firmato", "mandati", m.id, () => ({ stato: "firmato", firmato_il: oggi() }), { classe: "btn--primario" }),
            m.stato === "firmato" && fai("Acconto ricevuto", "mandati", m.id, () => ({ stato: "acconto_ricevuto", acconto_ricevuto_il: oggi() }), { classe: "btn--primario" }),
            m.stato === "acconto_ricevuto" && fai("Segna concluso", "mandati", m.id, () => ({ stato: "concluso", concluso_il: oggi() })),
            !["concluso", "annullato"].includes(m.stato) && fai("Annulla", "mandati", m.id, { stato: "annullato" }, { classe: "btn--piano", conferma: "Annullare questo mandato?" }))))));
}

if (sessione) carica();

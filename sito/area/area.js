// AsteOnline Italia — area personale del cliente: accesso, registrazione, aste e zone seguite,
// analisi della perizia, richieste di consulenza, dati personali.
// Il cliente non legge mai le tabelle: solo le viste mio_* / mie_* e le funzioni della
// migrazione 0007, che mostrano le sole righe di chi ha fatto l'accesso. I controlli in questa
// pagina sono solo comodità: chi può fare cosa lo decide il database.
import { sb, h, $, euro, dataOra, quando, messaggio, conPulsante } from "../gestione/gestione.js";
import { areaInParole, disegnatore, leggiCap } from "../gestione/area-mappa.js";

/** Versione dell'informativa accettata alla registrazione: va aggiornata quando cambia il testo. */
const VERSIONE_INFORMATIVA = "2026-11";
const MAX_ASTE = 10, MAX_ZONE = 3, MAX_ANALISI = 3;
const CATEGORIE = { residenziale: "Residenziale", commerciale: "Commerciale", box: "Box e posti auto", terreni: "Terreni", industriale: "Industriale" };
const STATI_ASTA = { in_corso: "in corso", rinviata: "rinviata", sospesa: "sospesa", revocata: "revocata", deserta: "deserta",
  aggiudicata: "aggiudicata", in_attesa_esito: "in attesa di esito", rimossa: "non più sul PVP", sconosciuto: "stato non noto" };
const pagina = $("#pagina");

// ───────────────────────── l'azione chiesta dal sito ─────────────────────────
// Dal sito si arriva con ?azione=segui&asta=123 (oppure consulenza, analisi, zona). La si mette da
// parte perché tra registrazione e conferma dell'email la pagina si riapre; si esegue una volta dentro.
const AZIONI = { consulenza: "richiedere una consulenza", segui: "seguire questa asta",
  analisi: "chiedere l'analisi della perizia", zona: "essere informato su questa zona" };
function azioneInSospeso() {
  try { return JSON.parse(localStorage.getItem("aoi-azione") ?? "null"); } catch { return null; }
}
(function mettiDaParte() {
  const q = new URLSearchParams(location.search);
  const tipo = q.get("azione");
  if (tipo && AZIONI[tipo]) {
    const a = { tipo, asta: /^\d+$/.test(q.get("asta") ?? "") ? Number(q.get("asta")) : null,
      prov: q.get("prov"), comune: q.get("comune"), cat: q.get("cat") };
    try { localStorage.setItem("aoi-azione", JSON.stringify(a)); } catch { /* senza memoria si perde solo la comodità */ }
  }
  // scheda dettagliata: ?scheda=123 (dal sito o da questa pagina); resta da parte come le azioni
  const scheda = q.get("scheda");
  if (/^\d+$/.test(scheda ?? "")) {
    try { localStorage.setItem("aoi-azione", JSON.stringify({ tipo: "scheda", asta: Number(scheda) })); } catch { /* idem */ }
  }
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);
})();

// ───────────────────────── attrezzi ─────────────────────────
/** Risposta di supabase-js → dati; gli errori delle nostre funzioni hanno già un testo per il cliente. */
function esito({ data, error }) {
  if (!error) return data;
  console.error(error);
  const nostro = ["22023", "54000"].includes(error.code) || (error.code === "42501" && !/permission denied|row-level/i.test(error.message ?? ""));
  throw new Error(nostro ? error.message
    : /fetch|network/i.test(error.message ?? "") ? "Collegamento non riuscito. Controlla la rete e riprova."
    : "Qualcosa non ha funzionato. Riprova tra qualche minuto.");
}
const campo = (id, etichetta, attributi = {}, aiuto) => h("div", { class: `campo ${attributi.classe ?? "c12"}` },
  h("label", { for: id }, etichetta),
  h("input", { id, name: id, type: "text", ...attributi, classe: null }),
  aiuto && h("span", { class: "aiuto" }, aiuto));
const telefonoValido = (t) => /^[+0-9(][0-9 ()./-]{5,24}$/.test(t.trim());
const linkScheda = (id, testo = "Apri la scheda") => h("a", { href: `../#asta/${id}` }, testo);
const tipoAsta = (a) => a.tipologie_pvp?.[0] || CATEGORIE[a.categoria] || "Immobile";
const titoloAsta = (a) => `${tipoAsta(a)} · ${a.comune ?? "comune non indicato"}${a.sigla_provincia ? ` (${a.sigla_provincia})` : ""}`;

// ───────────────────────── avvio ─────────────────────────
let recupero = false;
if (sb) sb.auth.onAuthStateChange((evento) => { if (evento === "PASSWORD_RECOVERY") { recupero = true; nuovaPassword(); } });
$("#esci").addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
avvia();

async function avvia() {
  if (!sb) {
    pagina.replaceChildren(h("p", { class: "avviso avviso--ko" }, "L'area personale non è ancora attiva. Riprova più tardi."));
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (recupero) return;
  if (!session) return ingresso();
  $("#esci").hidden = false;
  $("#chi").textContent = session.user.email;
  try {
    const profilo = esito(await sb.from("profili").select("ruolo").eq("id", session.user.id).maybeSingle());
    if (profilo?.ruolo === "staff") {
      pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Accesso dello staff"),
        h("p", { style: "margin:12px 0 16px" }, "Questo indirizzo è dello staff: l'area personale è per i clienti."),
        h("a", { class: "btn btn--primario", href: "../gestione/" }, "Vai all'area gestione")));
      return;
    }
    let io = esito(await sb.from("mio_profilo").select("*").maybeSingle());
    if (!io) {
      // primo accesso dopo la conferma dell'email: la scheda si crea con i dati dati alla registrazione
      const m = session.user.user_metadata ?? {};
      if (!(m.nome && m.cognome && m.telefono && m.consenso_privacy)) return completa(m);
      esito(await sb.rpc("completa_registrazione", { p_nome: m.nome, p_cognome: m.cognome, p_telefono: m.telefono,
        p_consenso_privacy: true, p_consenso_marketing: m.consenso_marketing === true,
        p_versione_informativa: m.versione_informativa ?? VERSIONE_INFORMATIVA }));
      io = esito(await sb.from("mio_profilo").select("*").maybeSingle());
    }
    await area(io);
  } catch (e) {
    // può essere una sessione scaduta o non più valida: si offre di rientrare
    pagina.replaceChildren(h("p", { class: "avviso avviso--ko" }, e.message),
      h("button", { class: "btn", type: "button", onclick: async () => { await sb.auth.signOut(); location.reload(); } }, "Esci e accedi di nuovo"));
  }
}

// ───────────────────────── accesso e registrazione ─────────────────────────
function consensi() {
  return h("div", { class: "consensi" },
    h("label", { class: "spunta" }, h("input", { type: "checkbox", id: "privacy", required: true }),
      h("span", {}, "Ho letto l'", h("a", { href: "../privacy.html", target: "_blank", rel: "noopener" }, "informativa privacy"),
        " e accetto le condizioni d'uso dell'area personale. ", h("span", { class: "muted" }, "(obbligatorio)"))),
    h("label", { class: "spunta" }, h("input", { type: "checkbox", id: "marketing" }),
      h("span", {}, "Acconsento a ricevere comunicazioni e a essere contattato da Casa Enza S.r.l. (AsteOnline Italia), per email e telefono, su propri servizi e iniziative. Posso revocare il consenso in ogni momento.")));
}

function ingresso(scheda) {
  const sospesa = azioneInSospeso();
  scheda ??= sospesa ? "registrati" : "accedi";
  const errore = h("p", { class: "avviso avviso--ko", role: "alert", hidden: true });
  const mostraErrore = (t) => { errore.textContent = t; errore.hidden = !t; };

  const accedi = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); mostraErrore("");
    await conBottone(e.submitter, async () => {
      const { error } = await sb.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#password").value });
      if (!error) return avvia();
      mostraErrore(error.code === "email_not_confirmed" || /not confirmed/i.test(error.message)
        ? "Devi ancora confermare il tuo indirizzo: apri l'email che ti abbiamo mandato e clicca il link."
        : /fetch|network/i.test(error.message) ? "Collegamento non riuscito. Controlla la rete e riprova."
        : "Email o password non corrette.");
    });
  } },
    campo("email", "Email", { type: "email", autocomplete: "username", required: true }),
    campo("password", "Password", { type: "password", autocomplete: "current-password", required: true }),
    h("button", { class: "btn btn--primario", type: "submit" }, "Entra"),
    h("button", { class: "btn btn--piano", type: "button", onclick: () => passwordDimenticata() }, "Ho dimenticato la password"));

  const registrati = h("form", { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); mostraErrore("");
    const d = { nome: $("#nome").value.trim(), cognome: $("#cognome").value.trim(), email: $("#email").value.trim(),
      telefono: $("#telefono").value.trim(), password: $("#password").value };
    const manca = !d.nome || !d.cognome ? "Scrivi nome e cognome."
      : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email) ? "Controlla l'indirizzo email."
      : !telefonoValido(d.telefono) ? "Scrivi un numero di telefono: ci serve per richiamarti."
      : d.password.length < 8 ? "La password deve avere almeno 8 caratteri."
      : !$("#privacy").checked ? "Per registrarti serve l'accettazione dell'informativa privacy." : "";
    if (manca) return mostraErrore(manca);
    await conBottone(e.submitter, async () => {
      const { data, error } = await sb.auth.signUp({ email: d.email, password: d.password, options: {
        emailRedirectTo: location.origin + location.pathname,
        data: { nome: d.nome, cognome: d.cognome, telefono: d.telefono, consenso_privacy: true,
          consenso_marketing: $("#marketing").checked, versione_informativa: VERSIONE_INFORMATIVA } } });
      if (error) {
        return mostraErrore(/password/i.test(error.message) ? "La password è troppo corta o troppo semplice: scegline un'altra."
          : /fetch|network/i.test(error.message) ? "Collegamento non riuscito. Controlla la rete e riprova."
          : "Non siamo riusciti a completare la registrazione. Riprova tra qualche minuto.");
      }
      if (data.session) return avvia(); // conferma dell'email non richiesta
      pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Controlla la tua email"),
        h("p", { style: "margin-top:12px" }, `Ti abbiamo scritto a ${d.email}: clicca il link nel messaggio per confermare l'indirizzo e entrare.`),
        h("p", { class: "muted piccolo", style: "margin-top:12px" }, "Se non lo trovi guarda nella posta indesiderata. Se avevi già un account con questo indirizzo, usa «Accedi».")));
    });
  } },
    h("div", { class: "campi" },
      campo("nome", "Nome", { autocomplete: "given-name", required: true, classe: "" }),
      campo("cognome", "Cognome", { autocomplete: "family-name", required: true, classe: "" }),
      campo("email", "Email", { type: "email", autocomplete: "email", required: true }),
      campo("telefono", "Telefono", { type: "tel", autocomplete: "tel", required: true }, "Ci serve per richiamarti: la consulenza è telefonica o in videochiamata."),
      campo("password", "Password", { type: "password", autocomplete: "new-password", required: true, minlength: 8 }, "Almeno 8 caratteri.")),
    consensi(),
    h("button", { class: "btn btn--primario", type: "submit" }, "Registrati"),
    h("p", { class: "muted piccolo" }, "La registrazione è gratuita e non comporta alcun impegno."));

  const linguetta = (id, testo) => h("button", { type: "button", role: "tab", "aria-selected": String(scheda === id), onclick: () => ingresso(id) }, testo);
  pagina.replaceChildren(h("div", { class: "card ingresso" },
    h("h1", {}, sospesa ? `Per ${AZIONI[sospesa.tipo]} accedi o registrati` : "Area personale"),
    h("p", { class: "muted", style: "margin-top:8px" }, "Con la registrazione, gratuita, puoi richiedere la consulenza, seguire le aste che ti interessano e chiedere l'analisi della perizia."),
    h("div", { class: "scelta-ingresso", role: "tablist" }, linguetta("accedi", "Accedi"), linguetta("registrati", "Registrati")),
    errore, scheda === "accedi" ? accedi : registrati));
  errore.style.marginTop = "16px";
  pagina.querySelector("input")?.focus();
}

/** Come conPulsante, ma gli errori li mostra chi chiama (vicino al modulo, non a scomparsa). */
async function conBottone(bottone, azione) {
  if (bottone) bottone.disabled = true;
  try { await azione(); } finally { if (bottone) bottone.disabled = false; }
}

function passwordDimenticata() {
  pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Password dimenticata"),
    h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const email = $("#email").value.trim();
      if (!email) return;
      await conBottone(e.submitter, async () => {
        await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Controlla la tua email"),
          h("p", { style: "margin-top:12px" }, `Se ${email} è registrato, riceverai un messaggio con il link per scegliere una nuova password.`)));
      });
    } },
      campo("email", "La tua email", { type: "email", autocomplete: "username", required: true }),
      h("button", { class: "btn btn--primario", type: "submit" }, "Mandami il link"),
      h("button", { class: "btn btn--piano", type: "button", onclick: () => ingresso("accedi") }, "Torna all'accesso"))));
}

function nuovaPassword() {
  const errore = h("p", { class: "avviso avviso--ko", role: "alert", hidden: true });
  pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Scegli una nuova password"),
    h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const password = $("#password").value;
      errore.hidden = password.length >= 8;
      errore.textContent = "La password deve avere almeno 8 caratteri.";
      if (password.length < 8) return;
      await conBottone(e.submitter, async () => {
        const { error } = await sb.auth.updateUser({ password });
        if (error) { errore.textContent = "Non siamo riusciti a cambiare la password. Riprova."; errore.hidden = false; return; }
        recupero = false;
        messaggio("Password cambiata.");
        avvia();
      });
    } }, errore,
      campo("password", "Nuova password", { type: "password", autocomplete: "new-password", required: true, minlength: 8 }, "Almeno 8 caratteri."),
      h("button", { class: "btn btn--primario", type: "submit" }, "Salva la password"))));
}

/** Accesso senza i dati della registrazione (ad esempio un account creato dallo staff): li chiediamo qui. */
function completa(m) {
  const errore = h("p", { class: "avviso avviso--ko", role: "alert", hidden: true });
  pagina.replaceChildren(h("div", { class: "card ingresso" }, h("h1", {}, "Completa la registrazione"),
    h("form", { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      await conBottone(e.submitter, async () => {
        try {
          esito(await sb.rpc("completa_registrazione", { p_nome: $("#nome").value, p_cognome: $("#cognome").value,
            p_telefono: $("#telefono").value, p_consenso_privacy: $("#privacy").checked,
            p_consenso_marketing: $("#marketing").checked, p_versione_informativa: VERSIONE_INFORMATIVA }));
          avvia();
        } catch (err) { errore.textContent = err.message; errore.hidden = false; }
      });
    } }, errore,
      h("div", { class: "campi" },
        campo("nome", "Nome", { autocomplete: "given-name", value: m.nome ?? "", classe: "" }),
        campo("cognome", "Cognome", { autocomplete: "family-name", value: m.cognome ?? "", classe: "" }),
        campo("telefono", "Telefono", { type: "tel", autocomplete: "tel", value: m.telefono ?? "" }, "Ci serve per richiamarti.")),
      consensi(),
      h("button", { class: "btn btn--primario", type: "submit" }, "Continua"))));
}

// ───────────────────────── l'area ─────────────────────────
async function area(io) {
  $("#chi").textContent = [io.nome, io.cognome].filter(Boolean).join(" ");
  const fatto = await eseguiAzione();
  if (fatto?.scheda) return schedaDettagliata(fatto.scheda, io);
  const [seguite, zone, analisi, richieste, proposte, scouting] = await Promise.all([
    sb.from("mie_aste_seguite").select("*").order("data_ora_vendita"),
    sb.from("mie_zone_seguite").select("*").order("id"),
    sb.from("mie_analisi").select("*").order("richiesta_il", { ascending: false }),
    sb.from("mie_richieste").select("*").order("creato_il", { ascending: false }),
    sb.from("mie_aste_proposte").select("*").order("data_ora_vendita"),
    sb.from("mio_scouting").select("*").maybeSingle(),
  ]).then((r) => r.map(esito));
  const regioni = scouting?.deve_scegliere ? esito(await sb.from("regioni_scouting").select("*")) : [];
  // ricerche automatiche: solo se lo staff le ha lasciate al cliente (dopo la firma del mandato)
  const conRicerche = scouting?.puo_impostare_ricerche && scouting.cod_regione;
  const [ricerche, trovate, comuniRegione, zoneRegione, quartieriRegione] = conRicerche ? await Promise.all([
    sb.from("mie_ricerche").select("*").order("attiva", { ascending: false }).order("creato_il"),
    sb.from("mie_ricerche_aste").select("*").order("data_ora_vendita"),
    sb.from("comuni_scouting").select("*").order("nome"),
    sb.from("zone_omi_scouting").select("*").order("comune").order("zona"),
    sb.from("quartieri_scouting").select("*").order("comune").order("nome"),
  ]).then((r) => r.map(esito)) : [[], [], [], [], []];
  const ricarica = async () => area(esito(await sb.from("mio_profilo").select("*").maybeSingle()));
  const azione = (testo, f, classe = "") => h("button", { class: `btn ${classe}`, type: "button",
    onclick: (e) => conPulsante(e.currentTarget, async () => { esito(await f()); await ricarica(); }) }, testo);

  pagina.replaceChildren(...[
    h("div", { class: "ben" }, h("h1", {}, `Ciao ${io.nome}`),
      h("p", { class: "muted" }, "Qui trovi le aste e le zone che segui, le analisi che hai chiesto e le tue richieste.")),
    fatto?.avviso && h("p", { class: `avviso avviso--${fatto.tipo}` }, fatto.avviso),

    // schede dettagliate (dopo la call conoscitiva)
    sezioneScouting(scouting, regioni, ricarica),
    conRicerche && sezioneRicerche(scouting, ricerche, trovate, comuniRegione, zoneRegione, quartieriRegione, ricarica),

    // consulenza
    h("section", { class: "card", id: "consulenza" }, h("h2", {}, "Richiedi consulenza"),
      h("p", { style: "margin-bottom:16px" }, `La prima consulenza è sempre gratuita. Ti richiamiamo al ${io.telefono} per una telefonata o per fissare una videochiamata.`),
      h("form", { novalidate: true, onsubmit: (e) => { e.preventDefault(); conPulsante(e.submitter, async () => {
        await avvisaStaff("richiesta", esito(await sb.rpc("invia_richiesta", { p_tipo: "consulenza", p_id_annuncio: fatto?.astaConsulenza ?? null, p_messaggio: $("#messaggio").value })));
        messaggio("Richiesta inviata: ti ricontatteremo nel più breve tempo possibile.");
        await ricarica();
      }); } },
        fatto?.astaConsulenza && h("p", { class: "avviso avviso--wa" }, "La richiesta riguarda l'", linkScheda(fatto.astaConsulenza, `asta n. ${fatto.astaConsulenza}`), "."),
        h("div", { class: "campo c12" }, h("label", { for: "messaggio" }, "Cosa vuoi sapere? ", h("span", { class: "muted" }, "(facoltativo)")),
          h("textarea", { id: "messaggio", maxlength: 2000, rows: 3 })),
        h("div", { style: "margin-top:16px" }, h("button", { class: "btn btn--primario", type: "submit" }, "Invia la richiesta"))),
      richieste.length > 0 && h("div", { style: "margin-top:24px" }, h("h3", { style: "margin-bottom:8px" }, "Le tue richieste"),
        richieste.map((r) => h("div", { class: "riga" }, h("div", {},
          h("div", { class: "titolo" }, { consulenza: "Consulenza", contatto: "Contatto", cancellazione: "Cancellazione dell'account" }[r.tipo],
            r.id_annuncio && [" · ", linkScheda(r.id_annuncio, `asta n. ${r.id_annuncio}`)]),
          h("div", { class: "fatti" }, `Inviata il ${quando(r.creato_il, true)}`, r.messaggio && ` · «${r.messaggio}»`)),
          h("span", { class: `tag ${r.stato === "nuova" ? "tag--wa" : "tag--ok"}` }, { nuova: "ricevuta", presa_in_carico: "presa in carico", chiusa: "chiusa" }[r.stato]))))),

    // aste seguite
    h("section", { class: "card", id: "aste" }, h("h2", {}, "Aste che segui", h("span", { class: "conto" }, `${seguite.length} di ${MAX_ASTE}`)),
      seguite.length === 0
        ? h("p", { class: "nessuno" }, "Non segui ancora nessuna asta. Apri la scheda di un'asta e usa «Segui questa asta».")
        : seguite.map((a) => h("div", { class: "riga" },
          h("div", {},
            h("div", { class: "titolo" }, titoloAsta(a)),
            h("div", { class: "fatti" }, `Offerta minima ${euro(a.offerta_minima)} · prezzo base ${euro(a.prezzo_base)} · asta ${dataOra(a.data_ora_vendita)}`),
            h("div", { class: "fatti" }, linkScheda(a.id_annuncio), " · ", h("a", { href: a.link_pvp, target: "_blank", rel: "noopener" }, "Apri sul PVP")),
            h("div", { class: "novita" },
              a.stato_cambiato && h("span", { class: "tag tag--ko" }, `Ora è ${STATI_ASTA[a.stato] ?? a.stato}`),
              a.prezzo_cambiato && h("span", { class: "tag tag--wa" }, `Prezzo cambiato: offerta minima era ${euro(a.offerta_minima_iniziale)}`),
              a.data_cambiata && h("span", { class: "tag tag--wa" }, `Data cambiata: era ${dataOra(a.data_vendita_iniziale)}`),
              !a.stato_cambiato && !a.prezzo_cambiato && !a.data_cambiata && h("span", { class: "tag" }, `Nessuna novità dal ${quando(a.seguita_dal)}`))),
          h("div", { class: "azioni" }, azione("Non seguire più", () => sb.rpc("smetti_di_seguire_asta", { p_id_annuncio: a.id_annuncio })))))),

    // zone seguite
    h("section", { class: "card", id: "zone" }, h("h2", {}, "Zone che segui", h("span", { class: "conto" }, `${zone.length} di ${MAX_ZONE}`)),
      zone.length === 0
        ? h("p", { class: "nessuno" }, "Non segui ancora nessuna zona. Fai una ricerca per comune o provincia e usa «Informami su questa zona».")
        : zone.map((z) => {
          const cerca = `../#cerca?zona=${encodeURIComponent(z.comune ?? z.provincia)}${z.categoria ? `&tipo=${z.categoria}` : ""}&ord=recenti`;
          return h("div", { class: "riga" },
            h("div", {},
              h("div", { class: "titolo" }, z.comune ? `${z.comune} (${z.sigla_provincia})` : `Provincia di ${z.provincia}`, z.categoria && ` · ${CATEGORIE[z.categoria] ?? z.categoria}`),
              h("div", { class: "fatti" }, `${z.in_corso} ${z.in_corso === 1 ? "asta in corso" : "aste in corso"} · `, h("a", { href: cerca }, "Vedi le aste")),
              h("div", { class: "novita" }, z.nuove > 0
                ? h("span", { class: "tag tag--pieno" }, `${z.nuove} ${z.nuove === 1 ? "nuova" : "nuove"} dal ${quando(z.vista_il)}`)
                : h("span", { class: "tag" }, `Nessuna asta nuova dal ${quando(z.vista_il)}`))),
            h("div", { class: "azioni" },
              z.nuove > 0 && azione("Le ho viste", () => sb.rpc("segna_zona_vista", { p_id: z.id })),
              azione("Non seguire più", () => sb.rpc("smetti_di_seguire_zona", { p_id: z.id }))));
        })),

    // analisi della perizia
    h("section", { class: "card", id: "analisi" }, h("h2", {}, "Analisi della perizia", h("span", { class: "conto" }, `${analisi.filter((x) => x.stato !== "non_disponibile").length} di ${MAX_ANALISI}`)),
      h("p", { class: "muted piccolo", style: "margin-bottom:16px" }, "Riportiamo ciò che la perizia dichiara su occupazione, difformità, criteri di stima, vincoli e spese. Non è un consiglio sull'acquisto: per valutare l'operazione richiedi la consulenza."),
      analisi.length === 0
        ? h("p", { class: "nessuno" }, "Non hai ancora chiesto analisi. Apri la scheda di un'asta e usa «Chiedi l'analisi della perizia».")
        : analisi.map((p) => h("div", { class: "riga" },
          h("div", {}, h("div", { class: "titolo" }, linkScheda(p.id_annuncio, `Asta n. ${p.id_annuncio}`)),
            h("div", { class: "fatti" }, `Chiesta il ${quando(p.richiesta_il)}`, p.pronta_il && ` · pronta il ${quando(p.pronta_il)}`)),
          h("span", { class: `tag ${p.stato === "pronta" ? "tag--ok" : p.stato === "non_disponibile" ? "tag--ko" : "tag--wa"}` },
            { richiesta: "in preparazione", in_revisione: "in preparazione", pronta: "pronta", non_disponibile: "perizia non disponibile" }[p.stato]),
          p.stato === "pronta" && h("div", { class: "analisi-testo" },
            [["Stato di occupazione", p.occupazione], ["Difformità e abusi", p.difformita], ["Come è stata fatta la stima", p.stima], ["Vincoli e spese a carico dell'aggiudicatario", p.vincoli_spese]]
              .map(([t, v]) => h("div", {}, h("h3", {}, t), h("p", {}, v || "La perizia non riporta indicazioni su questo punto."))))))),

    // aste proposte (clienti con mandato)
    proposte.length > 0 && h("section", { class: "card", id: "proposte" }, h("h2", {}, "Aste che ti abbiamo proposto"),
      proposte.map((a) => h("div", { class: "riga" },
        h("div", {}, h("div", { class: "titolo" }, titoloAsta(a)),
          h("div", { class: "fatti" }, `Offerta minima ${euro(a.offerta_minima)} · prezzo base ${euro(a.prezzo_base)} · asta ${dataOra(a.data_ora_vendita)}`),
          h("div", { class: "fatti" }, `Ricerca «${a.ricerca}» · `, linkScheda(a.id_annuncio), " · ", h("a", { href: a.link_pvp, target: "_blank", rel: "noopener" }, "Apri sul PVP"))),
        h("span", { class: "muted piccolo" }, a.proposta_il ? `proposta il ${quando(a.proposta_il)}` : "")))),

    // dati personali
    h("section", { class: "card", id: "dati" }, h("h2", {}, "I tuoi dati"),
      h("form", { novalidate: true, onsubmit: (e) => { e.preventDefault(); conPulsante(e.submitter, async () => {
        esito(await sb.rpc("aggiorna_miei_dati", { p_nome: $("#nome").value, p_cognome: $("#cognome").value, p_telefono: $("#telefono").value }));
        esito(await sb.rpc("imposta_consenso_marketing", { p_consenso: $("#marketing").checked }));
        messaggio("Dati salvati.");
        await ricarica();
      }); } },
        h("div", { class: "campi" },
          campo("nome", "Nome", { autocomplete: "given-name", value: io.nome ?? "", classe: "" }),
          campo("cognome", "Cognome", { autocomplete: "family-name", value: io.cognome ?? "", classe: "" }),
          campo("email-mia", "Email", { type: "email", value: io.email ?? "", disabled: true, classe: "" }, "Per cambiarla scrivi a info@asteonlineitalia.it."),
          campo("telefono", "Telefono", { type: "tel", autocomplete: "tel", value: io.telefono ?? "", classe: "" })),
        h("label", { class: "spunta", style: "margin-top:16px" }, h("input", { type: "checkbox", id: "marketing", checked: !!io.consenso_marketing }),
          h("span", {}, "Acconsento a ricevere comunicazioni e a essere contattato da Casa Enza S.r.l. (AsteOnline Italia) su propri servizi e iniziative.")),
        h("div", { class: "azioni", style: "margin-top:16px" },
          h("button", { class: "btn btn--primario", type: "submit" }, "Salva"),
          h("button", { class: "btn btn--piano", type: "button", onclick: (e) => {
            if (!confirm("Vuoi chiedere la cancellazione del tuo account e dei tuoi dati? Ti confermeremo la cancellazione via email.")) return;
            conPulsante(e.currentTarget, async () => {
              await avvisaStaff("richiesta", esito(await sb.rpc("invia_richiesta", { p_tipo: "cancellazione" })));
              messaggio("Richiesta di cancellazione inviata.");
              await ricarica();
            });
          } }, "Chiedi la cancellazione dell'account")),
        h("p", { class: "muted piccolo", style: "margin-top:12px" }, "Informativa privacy accettata il ", quando(io.consenso_privacy), ". ",
          h("a", { href: "../privacy.html", target: "_blank", rel: "noopener" }, "Leggi l'informativa")))),
  ].filter(Boolean));

  if (fatto?.vai) document.getElementById(fatto.vai)?.scrollIntoView();
  if (fatto?.astaConsulenza !== undefined && fatto.vai === "consulenza") $("#messaggio")?.focus({ preventScroll: true });
}

/**
 * Avvisa lo staff per email che è arrivata una richiesta (avviso.php rilegge tutto dal database).
 * È solo una comodità: la richiesta è già salvata, quindi un avviso fallito non è un errore per il cliente.
 */
async function avvisaStaff(tipo, id) {
  try {
    const gettone = (await sb.auth.getSession()).data.session?.access_token;
    if (!id || !gettone) return;
    await fetch("avviso.php", { method: "POST", keepalive: true, body: new URLSearchParams({ tipo, id: String(id), gettone }) });
  } catch (e) { console.warn("Avviso allo staff non inviato", e); }
}

/** Esegue, una sola volta, l'azione chiesta dal sito prima dell'accesso. */
async function eseguiAzione() {
  const a = azioneInSospeso();
  if (!a) return null;
  try { localStorage.removeItem("aoi-azione"); } catch { /* pazienza */ }
  try {
    if (a.tipo === "consulenza") return { vai: "consulenza", astaConsulenza: a.asta };
    if (a.tipo === "scheda" && a.asta) return { scheda: a.asta };
    if (a.tipo === "segui" && a.asta) {
      esito(await sb.rpc("segui_asta", { p_id_annuncio: a.asta }));
      return { vai: "aste", tipo: "ok", avviso: "Ora segui questa asta: qui sotto vedrai se cambiano prezzo, data o stato." };
    }
    if (a.tipo === "analisi" && a.asta) {
      await avvisaStaff("analisi", esito(await sb.rpc("richiedi_analisi", { p_id_annuncio: a.asta })));
      return { vai: "analisi", tipo: "ok", avviso: "Abbiamo ricevuto la richiesta di analisi della perizia: la trovi qui sotto appena è pronta." };
    }
    if (a.tipo === "zona" && a.prov) {
      esito(await sb.rpc("segui_zona_per_nome", { p_provincia: a.prov, p_comune: a.comune || null, p_categoria: a.cat || null }));
      return { vai: "zone", tipo: "ok", avviso: "Ora segui questa zona: qui sotto vedrai quando arrivano aste nuove." };
    }
  } catch (e) {
    return { tipo: "ko", avviso: e.message };
  }
  return null;
}

// ───────────────────────── schede dettagliate (migrazione 0008) ─────────────────────────
// Dopo la call conoscitiva lo staff apre l'accesso per un periodo; il cliente lavora su una regione.
const giorno = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");

function sezioneScouting(sc, regioni, ricarica) {
  if (!sc) {
    return h("section", { class: "card", id: "schede" }, h("h2", {}, "Schede dettagliate"),
      h("p", {}, "Valore di stima del perito, perizia, storico delle vendite e analisi della perizia sono nella scheda dettagliata. Si apre dopo una call conoscitiva gratuita di 20 minuti."),
      h("div", { style: "margin-top:16px" }, h("a", { class: "btn btn--primario", href: "#consulenza" }, "Prenota la call gratuita")));
  }
  if (sc.deve_scegliere) {
    return h("section", { class: "card", id: "schede" }, h("h2", {}, "Schede dettagliate"),
      h("p", { class: "avviso avviso--ok" }, `Il tuo accesso è attivo fino al ${giorno(sc.al)}. Scegli la regione su cui vuoi lavorare: vedrai le schede dettagliate delle aste di quella regione.`),
      h("form", { novalidate: true, onsubmit: (e) => { e.preventDefault(); conPulsante(e.submitter, async () => {
        const v = $("#regione-scouting").value;
        if (!v) { messaggio("Scegli una regione.", "ko"); return; }
        const nome = regioni.find((r) => String(r.cod_regione) === v)?.nome ?? "";
        if (!confirm(`Confermi ${nome}? Per cambiarla dopo dovrai scriverci.`)) return;
        esito(await sb.rpc("scegli_regione_scouting", { p_cod_regione: Number(v) }));
        messaggio(`Regione scelta: ${nome}.`);
        await ricarica();
      }); } },
        h("div", { class: "campo c12", style: "max-width:360px;margin-top:16px" }, h("label", { for: "regione-scouting" }, "Regione"),
          h("select", { id: "regione-scouting" }, h("option", { value: "" }, "Scegli…"), ...regioni.map((r) => h("option", { value: r.cod_regione }, r.nome)))),
        h("div", { style: "margin-top:16px" }, h("button", { class: "btn btn--primario", type: "submit" }, "Conferma la regione"))));
  }
  return h("section", { class: "card", id: "schede" }, h("h2", {}, "Schede dettagliate"),
    h("p", {}, `Regione: `, h("strong", {}, sc.regione), ` · accesso attivo fino al ${giorno(sc.al)}.`),
    h("p", { class: "muted piccolo", style: "margin-top:6px" }, "Cerca le aste sulla mappa o in elenco: nella scheda di ogni asta della tua regione trovi «Apri la scheda dettagliata»."),
    h("div", { style: "margin-top:16px" }, h("a", { class: "btn btn--primario", href: `../#cerca?zona=${encodeURIComponent(sc.regione)}&v=mappa` }, `Aste in ${sc.regione} sulla mappa`)));
}

// ───────────────────────── ricerche automatiche del cliente (0009) ─────────────────────────
/** " (−25% sulla stima)" se la stima c'è. */
const percentuale = (v, stima) => (v != null && stima ? ` (${Math.round((v / stima - 1) * 100)}% sulla stima)` : "");
const MAX_RICERCHE = 3;
function sezioneRicerche(sc, ricerche, trovate, comuniRegione, zoneRegione, quartieriRegione, ricarica) {
  const attive = ricerche.filter((r) => r.attiva).length;
  const nuove = new Set(trovate.filter((a) => a.nuova).map((a) => a.id_annuncio)).size;
  const modulo = h("div", { id: "modulo-ricerca", hidden: true });
  const apri = (r) => { moduloRicerca(modulo, sc, r, comuniRegione, zoneRegione, quartieriRegione, ricarica); modulo.hidden = false; modulo.scrollIntoView({ block: "start" }); };
  const cambia = (r, si) => (e) => conPulsante(e.currentTarget, async () => {
    esito(await sb.rpc("attiva_mia_ricerca", { p_id: r.id, p_attiva: si }));
    messaggio(si ? "Ricerca riattivata." : "Ricerca messa in pausa: le aste trovate restano qui sotto.");
    await ricarica();
  });
  return h("section", { class: "card", id: "ricerche" },
    h("h2", {}, "Le tue ricerche automatiche", h("span", { class: "conto" }, `${attive} attive di ${MAX_RICERCHE}`)),
    h("p", { class: "muted piccolo" }, `Ogni notte confrontiamo le nuove aste di ${sc.regione} con le tue ricerche. Il budget si confronta con la base d'asta, così resta margine per le spese.`),
    ricerche.length > 0 && h("p", { class: `avviso ${nuove ? "avviso--ok" : ""}`, style: "margin-top:12px" },
      nuove ? `Questa settimana: ${nuove} ${nuove === 1 ? "asta nuova" : "aste nuove"} per le tue ricerche. Per ognuna trovi stima del perito, base d'asta e offerta minima.`
        : "Questa settimana nessuna asta nuova per le tue ricerche."),
    ricerche.length === 0
      ? h("p", { class: "nessuno", style: "margin-top:16px" }, "Non hai ancora ricerche. Imposta la zona (comuni, CAP o un'area disegnata sulla mappa) e il budget.")
      : ricerche.map((r) => {
        const sue = trovate.filter((a) => a.ricerca_id === r.id);
        return h("div", { class: `riga ricerca-cliente ${r.attiva ? "" : "spenta"}` },
          h("div", {},
            h("div", { class: "titolo" }, r.nome, !r.attiva && h("span", { class: "tag", style: "margin-left:8px" }, "In pausa")),
            h("div", { class: "fatti" }, criteriInParole(r)),
            h("div", { class: "fatti" }, sue.length === 0 ? "Nessuna asta trovata per ora." : `${sue.length} ${sue.length === 1 ? "asta trovata" : "aste trovate"}:`),
            sue.length > 0 && h("ul", { class: "trovate" }, sue.map((a) => h("li", {},
              a.nuova && h("span", { class: "tag tag--pieno", style: "margin-right:6px" }, "Nuova"),
              h("a", { href: `?scheda=${a.id_annuncio}` }, titoloAsta(a)),
              h("span", { class: "fatti" }, a.quartiere ? ` · ${a.quartiere}` : "", ` · asta ${dataOra(a.data_ora_vendita)}`,
                !a.completo && a.da_verificare?.length ? ` · da verificare: ${a.da_verificare.join(", ")}` : ""),
              h("div", { class: "fatti tre" },
                `Stima del perito ${a.valore_stima != null ? euro(a.valore_stima) : "da leggere"}`,
                ` · base d'asta ${euro(a.prezzo_base)}${percentuale(a.prezzo_base, a.valore_stima)}`,
                ` · offerta minima ${euro(a.offerta_minima)}${percentuale(a.offerta_minima, a.valore_stima)}`,
                a.tre_numeri?.da_controllare && h("span", { class: "tag tag--wa", style: "margin-left:6px" }, "numeri in verifica")))))),
          h("div", { class: "azioni" },
            h("button", { class: "btn", type: "button", onclick: () => apri(r) }, "Modifica"),
            h("button", { class: "btn btn--piano", type: "button", onclick: cambia(r, !r.attiva) }, r.attiva ? "Metti in pausa" : "Riattiva")));
      }),
    h("div", { style: "margin-top:16px" }, attive < MAX_RICERCHE
      ? h("button", { class: "btn btn--primario", type: "button", onclick: () => apri(null) }, "Nuova ricerca")
      : h("p", { class: "muted piccolo" }, `Hai ${MAX_RICERCHE} ricerche attive: per aggiungerne una metti in pausa un'altra.`)),
    modulo);
}

function criteriInParole(r) {
  const zona = [r.comuni_nomi?.length && r.comuni_nomi.join(", "), r.quartieri_nomi?.length && `quartieri ${r.quartieri_nomi.join(", ")}`, r.zone_omi_nomi?.length && `zone OMI ${r.zone_omi_nomi.join(", ")}`, r.cap?.length && `CAP ${r.cap.join(", ")}`, areaInParole(r.area)].filter(Boolean);
  return [zona.join(" oppure "),
    r.categorie?.length ? r.categorie.map((c) => CATEGORIE[c] ?? c).join(", ") : "tutte le categorie",
    r.prezzo_max != null && `base d'asta fino a ${euro(r.prezzo_max)}`,
    r.mq_min != null && `almeno ${r.mq_min} m²`,
    r.camere_min != null && `almeno ${r.camere_min} ${r.camere_min === 1 ? "camera" : "camere"}`].filter(Boolean).join(" · ");
}

const nomeZona = (z) => `${z.comune.charAt(0)}${z.comune.slice(1).toLowerCase()} · ${z.zona}${z.descrizione ? ` · ${z.descrizione.toLowerCase()}` : ""}`;

function moduloRicerca(box, sc, r, comuniRegione, zoneRegione, quartieriRegione, ricarica) {
  const perNome = new Map(comuniRegione.map((c) => [`${c.nome} (${c.sigla_provincia})`.toLowerCase(), c]));
  let scelti = comuniRegione.filter((c) => r?.comuni?.includes(c.cod_istat));
  const chips = h("div", { class: "scelti" });
  const disegnaChips = () => chips.replaceChildren(...scelti.map((c) => h("button", { type: "button", "aria-label": `Togli ${c.nome}`,
    onclick: () => { scelti = scelti.filter((x) => x !== c); disegnaChips(); } }, `${c.nome} (${c.sigla_provincia}) ×`)));
  const campoComune = h("input", { type: "text", id: "rc-comune", list: "rc-comuni", autocomplete: "off", "aria-describedby": "rc-comune-aiuto" });
  const aggiungiComune = () => {
    const c = perNome.get(campoComune.value.trim().toLowerCase())
      ?? comuniRegione.find((x) => x.nome.toLowerCase() === campoComune.value.trim().toLowerCase());
    if (!c) { if (campoComune.value.trim()) messaggio(`Comune non trovato in ${sc.regione}: sceglilo dall'elenco.`, "ko"); return; }
    if (!scelti.includes(c)) scelti = [...scelti, c];
    campoComune.value = "";
    disegnaChips();
  };
  campoComune.addEventListener("change", aggiungiComune);
  campoComune.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aggiungiComune(); } });
  // quartieri: stesso meccanismo dei comuni (scrivi e scegli dall'elenco)
  const nomeQuartiere = (x) => `${x.nome} (${x.comune})`;
  const quartieriPerNome = new Map(quartieriRegione.map((x) => [nomeQuartiere(x).toLowerCase(), x]));
  let quartieriScelti = quartieriRegione.filter((x) => r?.quartieri?.includes(x.chiave));
  const chipsQuartieri = h("div", { class: "scelti" });
  const disegnaQuartieri = () => chipsQuartieri.replaceChildren(...quartieriScelti.map((x) => h("button", { type: "button", "aria-label": `Togli ${x.nome}`,
    onclick: () => { quartieriScelti = quartieriScelti.filter((y) => y !== x); disegnaQuartieri(); } }, `${nomeQuartiere(x)} ×`)));
  const campoQuartiere = h("input", { type: "text", id: "rc-quartiere", list: "rc-quartieri", autocomplete: "off", "aria-describedby": "rc-quartiere-aiuto" });
  const aggiungiQuartiere = () => {
    const t = campoQuartiere.value.trim().toLowerCase();
    const x = quartieriPerNome.get(t) ?? quartieriRegione.find((y) => y.nome.toLowerCase() === t);
    if (!x) { if (t) messaggio("Quartiere non trovato: sceglilo dall'elenco.", "ko"); return; }
    if (!quartieriScelti.includes(x)) quartieriScelti = [...quartieriScelti, x];
    campoQuartiere.value = "";
    disegnaQuartieri();
  };
  campoQuartiere.addEventListener("change", aggiungiQuartiere);
  campoQuartiere.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aggiungiQuartiere(); } });
  const fontiQuartieri = [...new Set(quartieriRegione.map((x) => x.fonte))].join("; ");
  // zone OMI: stesso meccanismo dei comuni (scrivi e scegli dall'elenco)
  const zonePerNome = new Map(zoneRegione.map((z) => [nomeZona(z).toLowerCase(), z]));
  let zoneScelte = zoneRegione.filter((z) => r?.zone_omi?.includes(z.chiave));
  const chipsZone = h("div", { class: "scelti" });
  const disegnaZone = () => chipsZone.replaceChildren(...zoneScelte.map((z) => h("button", { type: "button", "aria-label": `Togli ${nomeZona(z)}`,
    onclick: () => { zoneScelte = zoneScelte.filter((x) => x !== z); disegnaZone(); } }, `${nomeZona(z)} ×`)));
  const campoZona = h("input", { type: "text", id: "rc-zona", list: "rc-zone", autocomplete: "off", "aria-describedby": "rc-zona-aiuto" });
  const aggiungiZona = () => {
    const z = zonePerNome.get(campoZona.value.trim().toLowerCase());
    if (!z) { if (campoZona.value.trim()) messaggio("Zona non trovata: sceglila dall'elenco.", "ko"); return; }
    if (!zoneScelte.includes(z)) zoneScelte = [...zoneScelte, z];
    campoZona.value = "";
    disegnaZone();
  };
  campoZona.addEventListener("change", aggiungiZona);
  campoZona.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aggiungiZona(); } });
  const mappa = h("div", {});
  const area = disegnatore(mappa);
  const num = (id) => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  const salva = (e) => { e.preventDefault(); conPulsante(e.submitter, async () => {
    const cap = leggiCap($("#rc-cap").value);
    if (cap.some((c) => !/^\d{5}$/.test(c))) { messaggio("Ogni CAP ha 5 cifre.", "ko"); $("#rc-cap").focus(); return; }
    const categoria = $("#rc-categoria").value;
    esito(await sb.rpc("salva_mia_ricerca", {
      p_id: r?.id ?? null, p_nome: $("#rc-nome").value, p_comuni: scelti.map((c) => c.cod_istat), p_cap: cap, p_area: area.valore(),
      p_categorie: categoria ? [categoria] : null, p_prezzo_max: num("#rc-budget"), p_mq_min: num("#rc-mq"), p_camere_min: num("#rc-camere"),
      p_zone_omi: zoneScelte.map((z) => z.chiave),
      p_quartieri: quartieriScelti.map((x) => x.chiave),
    }));
    messaggio("Ricerca salvata: le aste trovate sono qui sotto, e ogni notte cerchiamo le nuove.");
    await ricarica();
    $("#ricerche")?.scrollIntoView({ block: "start" });
  }); };
  box.replaceChildren(h("form", { class: "modulo-ricerca", novalidate: true, onsubmit: salva },
    h("h3", {}, r ? `Modifica «${r.nome}»` : "Nuova ricerca"),
    h("div", { class: "campi" },
      h("div", { class: "campo c12" }, h("label", { for: "rc-nome" }, "Nome della ricerca"),
        h("input", { type: "text", id: "rc-nome", maxlength: 120, value: r?.nome ?? "", placeholder: "Per esempio: casa a Torre Angela" })),
      h("div", { class: "campo c12 scelta" }, h("label", { for: "rc-comune" }, "Comuni"),
        campoComune, h("datalist", { id: "rc-comuni" }, comuniRegione.map((c) => h("option", { value: `${c.nome} (${c.sigla_provincia})` }))),
        h("span", { class: "aiuto", id: "rc-comune-aiuto" }, `Scrivi e scegli dall'elenco: solo comuni di ${sc.regione}.`), chips),
      quartieriRegione.length > 0 && h("div", { class: "campo c12 scelta" }, h("label", { for: "rc-quartiere" }, "Quartieri"),
        campoQuartiere, h("datalist", { id: "rc-quartieri" }, quartieriRegione.map((x) => h("option", { value: nomeQuartiere(x) }))),
        h("span", { class: "aiuto", id: "rc-quartiere-aiuto" }, `Scrivi e scegli dall'elenco. Confini: ${fontiQuartieri}.`), chipsQuartieri),
      zoneRegione.length > 0 && h("div", { class: "campo c12 scelta" }, h("label", { for: "rc-zona" }, "Zone OMI"),
        campoZona, h("datalist", { id: "rc-zone" }, zoneRegione.map((z) => h("option", { value: nomeZona(z) }))),
        h("span", { class: "aiuto", id: "rc-zona-aiuto" }, "Le zone dell'Osservatorio del Mercato Immobiliare: scrivi il comune e scegli la zona."), chipsZone),
      h("div", { class: "campo c12" }, h("label", { for: "rc-cap" }, "CAP"),
        h("input", { type: "text", id: "rc-cap", inputmode: "numeric", autocomplete: "off", value: r?.cap?.join(", ") ?? "", "aria-describedby": "rc-cap-aiuto" }),
        h("span", { class: "aiuto", id: "rc-cap-aiuto" }, "Uno o più, separati da una virgola. Esempio: 00133, 00169")),
      h("div", { class: "campo c12" }, h("span", { class: "etichetta" }, "Oppure disegna la zona sulla mappa"), mappa),
      h("div", { class: "campo c3" }, h("label", { for: "rc-categoria" }, "Categoria"),
        h("select", { id: "rc-categoria" }, h("option", { value: "" }, "Tutte"),
          Object.entries(CATEGORIE).map(([k, v]) => h("option", { value: k, selected: r?.categorie?.length === 1 && r.categorie[0] === k }, v)))),
      h("div", { class: "campo c3" }, h("label", { for: "rc-budget" }, "Budget (base d'asta, €)"),
        h("input", { type: "number", id: "rc-budget", min: 1, step: "any", inputmode: "numeric", value: r?.prezzo_max ?? "" })),
      h("div", { class: "campo c3" }, h("label", { for: "rc-mq" }, "Almeno m²"),
        h("input", { type: "number", id: "rc-mq", min: 1, step: 1, inputmode: "numeric", value: r?.mq_min ?? "" })),
      h("div", { class: "campo c3" }, h("label", { for: "rc-camere" }, "Almeno camere"),
        h("input", { type: "number", id: "rc-camere", min: 0, step: 1, inputmode: "numeric", value: r?.camere_min ?? "" }))),
    h("p", { class: "muted piccolo", style: "margin-top:12px" }, "Basta che l'asta stia in una delle zone indicate. Se la perizia non dice ancora i metri quadri o le camere, l'asta compare lo stesso come «da verificare»."),
    h("div", { class: "azioni", style: "margin-top:16px" },
      h("button", { class: "btn btn--primario", type: "submit" }, r ? "Salva le modifiche" : "Salva e cerca"),
      h("button", { class: "btn btn--piano", type: "button", onclick: () => { box.hidden = true; } }, "Annulla"))));
  disegnaChips();
  disegnaZone();
  disegnaQuartieri();
  area.imposta(r?.area);
  requestAnimationFrame(() => area.mostra());
}

// Valutazione OMI della zona (migrazione 0010): quotazioni €/m² dell'Agenzia delle Entrate per la zona
// in cui cade l'asta; con i m² della perizia, l'intervallo di valore per lo stato «Normale».
const semestreIt = (s) => (s ? `${s.slice(4) === "1" ? "1°" : "2°"} semestre ${s.slice(0, 4)}` : "");
const DESTINAZIONE = { residenziale: "Residenziale", box: "Residenziale", commerciale: "Commerciale", industriale: "Produttiva" };
const TIPOLOGIA = { residenziale: "Abitazioni civili", box: "Box", commerciale: "Negozi", industriale: "Capannoni tipici" };
function sezioneOmi(omi, mq, categoria) {
  const titolo = h("h2", {}, "Valutazione OMI della zona");
  if (!omi) {
    return h("section", { class: "card" }, titolo,
      h("p", { class: "nessuno" }, "Per questa asta la zona OMI non è ancora disponibile: o mancano le coordinate, o non abbiamo ancora caricato le zone di questo comune."));
  }
  const eurM2 = (v) => (v == null ? "—" : `${euro(v)}/m²`);
  const rif = omi.quotazioni.find((x) => x.destinazione === DESTINAZIONE[categoria] && x.tipologia === TIPOLOGIA[categoria] && x.stato === "Normale");
  const stima = rif && mq && rif.min != null && rif.max != null ? `${euro(rif.min * mq)} – ${euro(rif.max * mq)}` : null;
  return h("section", { class: "card" }, titolo,
    h("p", {}, `Zona ${omi.zona}`, omi.descrizione && ` · ${omi.descrizione.toLowerCase()}`, omi.fascia && ` (fascia ${omi.fascia.toLowerCase()})`, ` · ${omi.comune ? omi.comune.charAt(0) + omi.comune.slice(1).toLowerCase() : ""}`),
    stima && h("p", { class: "avviso avviso--ok", style: "margin-top:12px" },
      `Con ${mq} m² e i valori OMI per ${rif.tipologia.toLowerCase()} in stato normale: ${stima}. È un riferimento di zona, non una perizia.`),
    omi.quotazioni.length === 0
      ? h("p", { class: "nessuno" }, "Nessuna quotazione pubblicata per questa zona.")
      : h("div", { class: "tabella-omi", role: "table", "aria-label": "Quotazioni OMI della zona" },
        h("div", { role: "row", class: "intestazione" }, ["Tipologia", "Stato", "Min", "Max"].map((t) => h("span", { role: "columnheader" }, t))),
        omi.quotazioni.map((x) => h("div", { role: "row" },
          h("span", { role: "cell" }, x.tipologia), h("span", { role: "cell" }, x.stato || "—"),
          h("span", { role: "cell", class: "num" }, eurM2(x.min)), h("span", { role: "cell", class: "num" }, eurM2(x.max))))),
    h("p", { class: "muted piccolo", style: "margin-top:12px" },
      `Fonte: Agenzia delle Entrate – Osservatorio del Mercato Immobiliare, ${semestreIt(omi.semestre)}. Valori di compravendita in €/m² di superficie ${omi.quotazioni[0]?.superficie === "N" ? "netta" : "lorda"}.`));
}

async function schedaDettagliata(id, io) {
  const torna = h("p", { style: "margin-bottom:16px" }, h("a", { href: "./" }, "← Torna alla tua area"), " · ", h("a", { href: `../#asta/${id}` }, "Scheda pubblica"));
  let s;
  try {
    s = esito(await sb.rpc("scheda_dettagliata", { p_id_annuncio: id }));
  } catch (e) {
    pagina.replaceChildren(torna, h("div", { class: "card" }, h("h1", {}, "Scheda dettagliata"),
      h("p", { class: "avviso avviso--wa", style: "margin:12px 0 16px" }, e.message),
      h("a", { class: "btn btn--primario", href: `?azione=consulenza&asta=${id}` }, "Prenota la call gratuita")));
    return;
  }
  const p = s.perizia ?? {};
  const nota3 = (x) => (x && x.esito !== "OK" ? x.nota ?? x.esito.toLowerCase() : "");
  const sconto = (v) => (p.valore_stima && v ? `${Math.round((1 - v / p.valore_stima) * 100)}% sotto la stima` : "");
  const voce = (t, v, nota) => h("div", { class: "riga" }, h("div", {}, h("div", { class: "fatti" }, t), h("div", { class: "titolo" }, v)), nota ? h("span", { class: "muted piccolo" }, nota) : h("span"));
  const occ = p.stato_occupazione ? p.stato_occupazione.charAt(0).toUpperCase() + p.stato_occupazione.slice(1) : "Da verificare";
  const dif = p.abusi === true ? "Segnalate in perizia" : p.abusi === false ? "Nessuna in perizia" : "Da verificare";
  const titolo = `${s.tipologia || CATEGORIE[s.categoria] || "Immobile"} · ${s.comune ?? ""}${s.sigla_provincia ? ` (${s.sigla_provincia})` : ""}`;
  document.title = `${titolo} · Scheda dettagliata · AsteOnline Italia`;
  pagina.replaceChildren(torna,
    h("div", { class: "ben" }, h("h1", {}, titolo),
      h("p", { class: "muted" }, [s.indirizzo, s.tribunale && (/^tribunale/i.test(s.tribunale) ? s.tribunale : `Tribunale di ${s.tribunale}`), s.procedura && `RGE ${s.procedura}${s.anno_procedura ? `/${s.anno_procedura}` : ""}`, s.numero_lotto && `lotto ${s.numero_lotto}`].filter(Boolean).join(" · "))),
    h("section", { class: "card" }, h("h2", {}, "I tre numeri"),
      voce("Valore di stima del perito", p.valore_stima ? euro(p.valore_stima) : "Non letto: da verificare nella perizia", nota3(s.tre_numeri?.stima)),
      voce("Prezzo base d'asta", euro(s.prezzo_base), [sconto(s.prezzo_base), nota3(s.tre_numeri?.base)].filter(Boolean).join(" · ")),
      voce("Offerta minima", euro(s.offerta_minima), [sconto(s.offerta_minima), nota3(s.tre_numeri?.minima)].filter(Boolean).join(" · ")),
      s.tre_numeri?.da_controllare && h("p", { class: "avviso avviso--wa", style: "margin-top:12px" },
        "Uno dei tre numeri manca o non torna: lo stiamo verificando sui documenti del tribunale. Non basarti su questa cifra prima della nostra conferma."),
      voce("Prossimo esperimento di vendita", dataOra(s.data_ora_vendita), STATI_ASTA[s.stato] ?? s.stato)),
    h("section", { class: "card" }, h("h2", {}, "Dalla perizia"),
      voce("Stato di occupazione", occ), voce("Difformità e abusi", dif),
      p.mq ? voce("Superficie", `${p.mq} m²${p.mq_tipo ? ` ${p.mq_tipo}` : ""}`) : null,
      p.costo_regolarizzazione ? voce("Costo di regolarizzazione indicato", euro(p.costo_regolarizzazione)) : null,
      p.spese_condominiali_insolute ? voce("Spese condominiali insolute", euro(p.spese_condominiali_insolute)) : null,
      p.descrizione && h("p", { style: "margin-top:12px;line-height:1.6" }, p.descrizione),
      !s.perizia && h("p", { class: "nessuno" }, "La perizia di questa asta non è ancora stata letta.")),
    h("section", { class: "card" }, h("h2", {}, "Analisi della perizia"),
      s.analisi
        ? h("div", { class: "analisi-testo" }, [["Stato di occupazione", s.analisi.occupazione], ["Difformità e abusi", s.analisi.difformita], ["Come è stata fatta la stima", s.analisi.stima], ["Vincoli e spese a carico dell'aggiudicatario", s.analisi.vincoli_spese]]
          .map(([t, v]) => h("div", {}, h("h3", {}, t), h("p", {}, v || "La perizia non riporta indicazioni su questo punto."))))
        : h("div", {}, h("p", { class: "nessuno" }, "L'analisi di questa perizia non è ancora pronta."),
          h("button", { class: "btn", type: "button", onclick: (e) => conPulsante(e.currentTarget, async () => {
            await avvisaStaff("analisi", esito(await sb.rpc("richiedi_analisi", { p_id_annuncio: id })));
            messaggio("Richiesta inviata: la trovi nella tua area appena è pronta.");
          }) }, "Chiedi l'analisi"))),
    h("section", { class: "card" }, h("h2", {}, "Storico delle vendite"),
      s.storico.length === 0
        ? h("p", { class: "nessuno" }, "Nessun esperimento precedente sul Portale delle Vendite Pubbliche.")
        : s.storico.map((v) => voce(dataOra(v.data_vendita), `Base ${euro(v.prezzo_base)} · offerta minima ${euro(v.offerta_minima)}`, v.esito ?? ""))),
    h("section", { class: "card" }, h("h2", {}, "Documenti"),
      s.documenti.length === 0
        ? h("p", { class: "nessuno" }, "Nessun documento pubblicato.")
        : s.documenti.map((d) => h("div", { class: "riga" }, h("a", { href: d.link_pvp, target: "_blank", rel: "noopener" }, d.nome), h("span", { class: "muted piccolo" }, { PERIZ: "perizia", AVEND: "avviso di vendita", ORDIN: "ordinanza" }[d.tipo] ?? ""))),
      h("p", { style: "margin-top:12px" }, h("a", { href: s.link_pvp, target: "_blank", rel: "noopener" }, "Apri l'asta sul PVP ↗"))),
    sezioneOmi(s.omi, p.mq, s.categoria));
  window.scrollTo(0, 0);
  void io;
}

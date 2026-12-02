// AsteOnline Italia — area gestione: codice comune alle pagine.
// I dati arrivano da Supabase solo dopo l'accesso; chi può vedere cosa lo decide il database
// (regole RLS, migrazione 0006). I controlli in queste pagine sono solo comodità.

const cfg = window.GESTIONE_CONFIG;
export const sb = cfg?.url && cfg?.chiave && window.supabase
  ? window.supabase.createClient(cfg.url, cfg.chiave, { auth: { storageKey: "aoi-gestione" } })
  : null;

// ───────────────────────── piccoli attrezzi ─────────────────────────
/** Crea un elemento: h("a", { href, class }, "testo", altriElementi). Il testo non è mai interpretato come HTML. */
export function h(tag, attributi, ...figli) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributi ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "value" || k === "checked" || k === "disabled" || k === "hidden" || k === "selected") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...figli.flat(Infinity).filter((x) => x != null && x !== false));
  return e;
}
export const $ = (sel, dove = document) => dove.querySelector(sel);

const fmtEuro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
export const euro = (n) => (n == null ? "non indicato" : fmtEuro.format(Number(n)));
/** "2026-12-11T10:30:00" (ora italiana, senza fuso) → "11/12/2026 ore 10:30" */
export function dataOra(s) {
  if (!s) return "data non indicata";
  const [g, o = ""] = String(s).split("T");
  const [a, m, d] = g.split("-");
  return `${d}/${m}/${a}${o && !o.startsWith("00:00") ? ` ore ${o.slice(0, 5)}` : ""}`;
}
/** Un istante con fuso (creato_il, trovato_il…) → data e ora italiane */
export function quando(s, conOra = false) {
  if (!s) return "";
  return new Date(s).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric",
    ...(conOra ? { hour: "2-digit", minute: "2-digit" } : {}) });
}
export const nomeCliente = (c) => [c.nome ?? c.cliente_nome, c.cognome ?? c.cliente_cognome].filter(Boolean).join(" ");

/** Risposta di supabase-js → dati, oppure errore con un messaggio comprensibile. */
export function dati({ data, error }) {
  if (!error) return data;
  console.error(error);
  const rete = /fetch|network/i.test(error.message ?? "");
  throw new Error(rete ? "Collegamento non riuscito. Controlla la rete e riprova."
    : error.code === "42501" ? "Operazione non consentita per questo accesso."
    : `Il database ha risposto con un errore: ${error.message}`);
}

/** Messaggio a scomparsa in basso. tipo: ok | ko | wa */
export function messaggio(testo, tipo = "ok") {
  let box = $("#messaggi");
  if (!box) document.body.append((box = h("div", { id: "messaggi", role: "status", "aria-live": "polite" })));
  const m = h("div", { class: `avviso avviso--${tipo}` }, testo);
  box.append(m);
  setTimeout(() => m.remove(), tipo === "ko" ? 9000 : 4500);
}
/** Esegue un'azione legata a un pulsante: lo blocca mentre lavora e mostra l'eventuale errore. */
export async function conPulsante(pulsante, azione) {
  pulsante.disabled = true;
  try {
    return await azione();
  } catch (e) {
    messaggio(e.message, "ko");
  } finally {
    pulsante.disabled = false;
  }
}

// ───────────────────────── accesso ─────────────────────────
/**
 * Da chiamare all'apertura di ogni pagina. Restituisce { profilo } se chi ha fatto l'accesso è staff;
 * altrimenti null (e mostra l'accesso, o rimanda alla pagina di accesso).
 */
export async function avvia(pagina) {
  const main = $("main");
  if (!sb) {
    main.replaceChildren(h("div", { class: "dentro" }, h("p", { class: "avviso avviso--ko" },
      "Area gestione non configurata: manca il file config.js con l'indirizzo del progetto Supabase e la chiave pubblica (vedi config.esempio.js).")));
    return null;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    if (pagina !== "cruscotto") location.replace("index.html");
    return null;
  }
  let profilo;
  try {
    profilo = dati(await sb.from("profili").select("id,nome,ruolo").eq("id", session.user.id).maybeSingle());
  } catch (e) {
    main.replaceChildren(h("div", { class: "dentro" }, h("p", { class: "avviso avviso--ko" }, e.message)));
    return null;
  }
  if (profilo?.ruolo !== "staff") {
    main.replaceChildren(h("div", { class: "dentro" }, h("div", { class: "card accesso" },
      h("h1", {}, "Accesso non abilitato"),
      h("p", { style: "margin:12px 0 16px" }, `L'indirizzo ${session.user.email} non è abilitato all'area gestione. Se dovrebbe esserlo, chiedi a Daniele di attivarlo.`),
      h("button", { class: "btn", type: "button", onclick: esci }, "Esci"))));
    return null;
  }
  intestazione(pagina, profilo, session.user.email);
  return { profilo };
}

export async function esci() {
  await sb.auth.signOut();
  location.href = "index.html";
}

function intestazione(pagina, profilo, email) {
  const voce = (href, testo, id) => h("a", { href, "aria-current": pagina === id ? "page" : null }, testo);
  document.body.prepend(h("header", { class: "barra" }, h("div", { class: "dentro" },
    h("a", { class: "marchio", href: "index.html" }, "AsteOnline Italia ", h("span", {}, "· Gestione")),
    h("nav", { "aria-label": "Sezioni" }, voce("index.html", "Cruscotto", "cruscotto"), voce("clienti.html", "Clienti", "clienti"), voce("richieste.html", "Richieste", "richieste")),
    h("span", { class: "chi" }, profilo.nome || email),
    h("button", { class: "btn btn--barra", type: "button", onclick: esci }, "Esci"))));
}

// ───────────────────────── aste ─────────────────────────
export const MOTIVI = {
  prezzo: "prezzo non indicato",
  mq: "superficie non nota",
  camere: "numero di camere non noto",
  bagni: "numero di bagni non noto",
  piano: "piano non noto",
  ascensore: "ascensore non noto",
  abusi: "abusi edilizi non noti",
  locato: "locato: verificare se il contratto è opponibile",
};
const CATEGORIE = { residenziale: "Residenziale", commerciale: "Commerciale", box: "Box e posti auto", terreni: "Terreno",
  industriale: "Industriale", altro: "Altro" };
const STATI_ASTA = { rinviata: "rinviata", sospesa: "sospesa", revocata: "revocata", deserta: "deserta", aggiudicata: "aggiudicata",
  in_attesa_esito: "in attesa di esito", rimossa: "rimossa dal PVP", sconosciuto: "stato non noto" };

const NUMERI = { stima: "Stima", base: "Prezzo base", minima: "Offerta minima" };
/**
 * Esito del controllo dei tre numeri (migrazione 0011, regole di RADAR D198): «da controllare» se uno
 * manca o non torna; le attenzioni (spiegate) si mostrano senza bloccare.
 */
export function controlloTreNumeri(t) {
  if (!t) return null;
  const note = Object.entries(NUMERI).filter(([k]) => t[k]?.esito && t[k].esito !== "OK")
    .map(([k, nome]) => h("span", { class: `tag ${["MANCANTE", "DUBBIO"].includes(t[k].esito) ? "tag--ko" : "tag--wa"}`, title: t[k].nota ?? "" },
      t[k].nota ?? `${nome}: ${t[k].esito.toLowerCase()}`));
  return h("div", { class: "verifiche tre-numeri" },
    t.da_controllare ? h("span", { class: "tag tag--ko" }, "Tre numeri da controllare") : h("span", { class: "tag tag--ok" }, "Tre numeri controllati"),
    note);
}

/**
 * Una riga di `gestione_abbinamenti` → scheda dell'asta. Solo dati oggettivi: mai valutazioni.
 * `azioni`: elementi da mettere a destra (pulsanti).
 */
export function schedaAsta(a, azioni = []) {
  const tipo = a.tipologia || a.tipologie_pvp?.[0] || CATEGORIE[a.categoria] || a.categoria;
  const fatti = [
    a.indirizzo,
    a.quartiere && `quartiere ${a.quartiere}`,
    a.mq != null && `${a.mq} mq`,
    a.camere != null && `${a.camere} ${a.camere === 1 ? "camera" : "camere"}`,
    a.bagni != null && `${a.bagni} ${a.bagni === 1 ? "bagno" : "bagni"}`,
    a.piano && `piano ${a.piano}`,
    a.ascensore != null && (a.ascensore ? "con ascensore" : "senza ascensore"),
    a.occupazione_perizia && `occupazione: ${a.occupazione_perizia}`,
    a.abusi === true && "abusi edilizi segnalati in perizia",
  ].filter(Boolean);
  const maiuscola = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  return h("article", { class: "asta" },
    h("div", {},
      h("div", { class: "titolo" }, `${maiuscola(tipo)} · ${a.comune ?? "comune non indicato"}${a.sigla_provincia ? ` (${a.sigla_provincia})` : ""} `,
        a.stato_asta !== "in_corso" && h("span", { class: "tag tag--ko" }, STATI_ASTA[a.stato_asta] ?? a.stato_asta)),
      h("div", { class: "fatti" }, fatti.join(" · ") || "Nessun dettaglio disponibile"),
      h("div", { class: "fatti" },
        [a.tribunale, a.procedura && `procedura ${a.procedura}/${a.anno_procedura ?? ""}`, a.numero_lotto && `lotto ${a.numero_lotto}`].filter(Boolean).join(" · "),
        " · ", h("a", { href: a.link_pvp, target: "_blank", rel: "noopener" }, "Apri sul PVP")),
      !a.perizia_letta && h("div", { class: "fatti" }, "Perizia non letta: i dati dell'immobile vanno verificati sul PVP."),
      a.da_verificare?.length > 0 && h("div", { class: "verifiche" },
        a.da_verificare.map((m) => h("span", { class: "tag tag--wa" }, MOTIVI[m] ?? m))),
      controlloTreNumeri(a.tre_numeri)),
    h("dl", { class: "prezzi" },
      h("dt", {}, "Stima del perito"), h("dd", { class: "num" }, a.valore_stima != null ? euro(a.valore_stima) : "non letta"),
      h("dt", {}, "Prezzo base"), h("dd", { class: `num ${a.campo_prezzo === "prezzo_base" ? "forte" : ""}` }, euro(a.prezzo_base)),
      h("dt", {}, "Offerta minima"), h("dd", { class: `num ${a.campo_prezzo !== "prezzo_base" ? "forte" : ""}` }, euro(a.offerta_minima)),
      h("dt", {}, "Asta"), h("dd", { class: "num" }, dataOra(a.data_ora_vendita))),
    h("div", { class: "azioni" }, azioni));
}

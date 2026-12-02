// Scheda cliente: dati, ricerche (crea / modifica / disattiva) e aste compatibili per ricerca,
// con "Proponi" e "Scarta". Al salvataggio di una ricerca parte trova_abbinamenti.
import { $, avvia, conPulsante, dati, euro, h, messaggio, nomeCliente, quando, sb, schedaAsta } from "./gestione.js";
import { apriScouting } from "./scouting.js";
import { areaInParole, disegnatore, leggiCap } from "./area-mappa.js";

const MASSIMO = 200; // aste mostrate per elenco
const parametri = new URLSearchParams(location.search);
const NUOVO = parametri.has("nuovo");
let idCliente = Number(parametri.get("id")) || null;
let cliente = null;
let comuniNoti = new Map(); // cod_istat → "Viterbo (VT)"
const schedaAperta = new Map(); // id ricerca → nuova | proposta | scartata

// ───────────────────────── dati del cliente ─────────────────────────
async function apri() {
  const form = $("#form-cliente");
  try {
    const staff = dati(await sb.from("profili").select("id,nome").eq("ruolo", "staff").order("nome"));
    $("#c-seguito").append(...staff.map((p) => h("option", { value: p.id }, p.nome ?? "Senza nome")));
    if (!NUOVO) {
      cliente = dati(await sb.from("clienti").select("*").eq("id", idCliente).maybeSingle());
      if (!cliente) {
        $("main .dentro").replaceChildren(h("div", { class: "card vuoto" },
          h("p", {}, "Questo cliente non esiste più, oppure l'indirizzo della pagina non è completo."),
          h("a", { class: "btn", href: "clienti.html" }, "Torna ai clienti")));
        return;
      }
    }
  } catch (e) {
    form.before(h("p", { class: "avviso avviso--ko" }, e.message));
    return;
  }
  riempiCliente();
  $("#c-consenso").addEventListener("change", consensoCambiato);
  form.addEventListener("submit", salvaCliente);
  // l'errore sparisce appena si corregge
  form.nome.addEventListener("input", () => segnala(form.nome, "#e-c-nome", false));
  form.email.addEventListener("input", () => segnala(form.email, "#e-c-email", false));
  form.email.addEventListener("blur", () => segnala(form.email, "#e-c-email", !emailValida(form.email.value)));

  if (NUOVO) {
    $("#annulla-cliente").hidden = false;
    $("#salva-cliente").textContent = "Aggiungi cliente";
    form.nome.focus();
    return;
  }
  apriScouting(idCliente);
  $("#sezione-ricerche").hidden = false;
  $("#nuova-ricerca").addEventListener("click", () => apriRicerca(null));
  preparaFinestra();
  await caricaRicerche();
}

const emailValida = (v) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
function segnala(campo, idErrore, errore) {
  campo.setAttribute("aria-invalid", errore ? "true" : "false");
  $(idErrore).hidden = !errore;
}

function riempiCliente() {
  const form = $("#form-cliente");
  const nome = cliente ? nomeCliente(cliente) : "Nuovo cliente";
  document.title = `${nome} · Gestione AsteOnline Italia`;
  $("#titolo").textContent = nome;
  $("#briciola").textContent = nome;
  $("#sotto").textContent = cliente ? `Cliente dal ${quando(cliente.creato_il)}` : "Dopo il salvataggio potrai aggiungere le sue ricerche.";
  if (!cliente) return;
  for (const k of ["nome", "cognome", "email", "telefono", "note"]) form[k].value = cliente[k] ?? "";
  form.tipo.value = cliente.tipo ?? "";
  form.seguito_da.value = cliente.seguito_da ?? "";
  $("#c-consenso").checked = !!cliente.consenso_privacy;
  $("#c-consenso-data").value = cliente.consenso_privacy ? giornoItaliano(cliente.consenso_privacy) : "";
  consensoCambiato();
}
/** Un istante → "2026-11-16" nel fuso italiano */
const giornoItaliano = (s) => new Date(s).toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });

function consensoCambiato() {
  const si = $("#c-consenso").checked;
  $("#c-consenso-campo").hidden = !si;
  if (si && !$("#c-consenso-data").value) $("#c-consenso-data").value = giornoItaliano(new Date());
}

async function salvaCliente(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const senzaNome = !form.nome.value.trim(), emailErrata = !emailValida(form.email.value);
  segnala(form.nome, "#e-c-nome", senzaNome);
  segnala(form.email, "#e-c-email", emailErrata);
  if (senzaNome || emailErrata) return (senzaNome ? form.nome : form.email).focus();

  const testo = (v) => v.trim() || null;
  let consenso = null;
  if ($("#c-consenso").checked) {
    const giorno = $("#c-consenso-data").value || giornoItaliano(new Date());
    // se il giorno non è cambiato resta l'istante già registrato
    consenso = cliente?.consenso_privacy && giornoItaliano(cliente.consenso_privacy) === giorno
      ? cliente.consenso_privacy : new Date(`${giorno}T12:00:00`).toISOString();
  }
  const riga = { nome: form.nome.value.trim(), cognome: testo(form.cognome.value), email: testo(form.email.value),
    telefono: testo(form.telefono.value), tipo: form.tipo.value || null, seguito_da: form.seguito_da.value || null,
    consenso_privacy: consenso, note: testo(form.note.value) };

  await conPulsante($("#salva-cliente"), async () => {
    if (NUOVO) {
      const creato = dati(await sb.from("clienti").insert(riga).select().single());
      location.replace(`cliente.html?id=${creato.id}`);
      return;
    }
    cliente = dati(await sb.from("clienti").update(riga).eq("id", idCliente).select().single());
    riempiCliente();
    messaggio("Dati del cliente salvati.");
  });
}

// ───────────────────────── ricerche ─────────────────────────
const CATEGORIE = { residenziale: "residenziale", commerciale: "commerciale", box: "box e posti auto", terreni: "terreni", industriale: "industriale" };
const piano = (n) => (n === 0 ? "terra" : n < 0 ? `${n}` : `${n}°`);

/** I criteri di una ricerca, in parole. */
function inParole(r) {
  const p = [];
  const zona = [
    r.province?.length && `province: ${r.province.join(", ")}`,
    r.comuni?.length && `comuni: ${r.comuni.map((c) => comuniNoti.get(c) ?? c).join(", ")}`,
    r.quartieri?.length && `quartieri: ${r.quartieri.map((z) => quartieriNoti.get(z) ?? z).join(", ")}`,
    r.zone_omi?.length && `zone OMI: ${r.zone_omi.map((z) => zoneNote.get(z) ?? z).join(", ")}`,
    r.cap?.length && `CAP ${r.cap.join(", ")}`,
    r.raggio_km && `entro ${r.raggio_km} km dal punto ${Number(r.centro_lat).toFixed(3)}, ${Number(r.centro_lon).toFixed(3)}`,
    areaInParole(r.area),
  ].filter(Boolean);
  if (r.creata_da === "cliente") p.push("impostata dal cliente");
  p.push(zona.length ? zona.join(" oppure ") : "ovunque");
  p.push(r.categorie?.length ? r.categorie.map((c) => CATEGORIE[c] ?? c).join(", ") : "tutte le categorie");
  const campo = r.campo_prezzo === "prezzo_base" ? "base d'asta" : "offerta minima";
  if (r.prezzo_min != null && r.prezzo_max != null) p.push(`${campo} tra ${euro(r.prezzo_min)} e ${euro(r.prezzo_max)}`);
  else if (r.prezzo_max != null) p.push(`${campo} fino a ${euro(r.prezzo_max)}`);
  else if (r.prezzo_min != null) p.push(`${campo} da ${euro(r.prezzo_min)}`);
  if (r.mq_min != null && r.mq_max != null) p.push(`${r.mq_min}–${r.mq_max} mq`);
  else if (r.mq_min != null) p.push(`almeno ${r.mq_min} mq`);
  else if (r.mq_max != null) p.push(`fino a ${r.mq_max} mq`);
  if (r.camere_min != null) p.push(`almeno ${r.camere_min} ${r.camere_min === 1 ? "camera" : "camere"}`);
  if (r.bagni_min != null) p.push(`almeno ${r.bagni_min} ${r.bagni_min === 1 ? "bagno" : "bagni"}`);
  if (r.piano_min != null && r.piano_max != null) p.push(`piano da ${piano(r.piano_min)} a ${piano(r.piano_max)}`);
  else if (r.piano_min != null) p.push(`piano ${piano(r.piano_min)} o più alto`);
  else if (r.piano_max != null) p.push(`piano ${piano(r.piano_max)} o più basso`);
  if (r.ascensore) p.push("con ascensore");
  if (r.escludi_abusi) p.push("senza abusi edilizi");
  if (r.escludi_locati) p.push("locati da verificare");
  if (r.giorni_minimi_all_asta) p.push(`asta tra almeno ${r.giorni_minimi_all_asta} giorni`);
  if (r.data_asta_entro) p.push(`asta entro il ${r.data_asta_entro.split("-").reverse().join("/")}`);
  return p.join(" · ");
}

async function caricaRicerche() {
  const box = $("#ricerche");
  let ricerche;
  try {
    ricerche = dati(await sb.from("gestione_ricerche").select("*").eq("cliente_id", idCliente).order("attiva", { ascending: false }).order("creato_il"));
    const daNominare = [...new Set(ricerche.flatMap((r) => r.quartieri ?? []))].filter((z) => !quartieriNoti.has(z));
    if (daNominare.length) {
      for (const x of dati(await sb.from("quartieri").select("chiave,nome").in("chiave", daNominare))) quartieriNoti.set(x.chiave, x.nome);
    }
    const chiavi = [...new Set(ricerche.flatMap((r) => r.zone_omi ?? []))].filter((z) => !zoneNote.has(z));
    if (chiavi.length) {
      for (const z of dati(await sb.from("zone_omi").select("chiave,comune,zona,descrizione").in("chiave", chiavi))) zoneNote.set(z.chiave, nomeZona(z));
    }
    const codici = [...new Set(ricerche.flatMap((r) => r.comuni ?? []))].filter((c) => !comuniNoti.has(c));
    if (codici.length) {
      for (const c of dati(await sb.from("comuni").select("cod_istat,nome,sigla_provincia").in("cod_istat", codici))) {
        comuniNoti.set(c.cod_istat, `${c.nome} (${c.sigla_provincia})`);
      }
    }
  } catch (e) {
    box.replaceChildren(h("p", { class: "avviso avviso--ko", style: "margin-top:16px" }, e.message));
    return;
  }
  if (!ricerche.length) {
    box.replaceChildren(h("div", { class: "card vuoto", style: "margin-top:16px" },
      h("p", {}, "Questo cliente non ha ancora ricerche. Aggiungine una per vedere subito le aste compatibili."),
      h("button", { class: "btn btn--primario", type: "button", onclick: () => apriRicerca(null) }, "Aggiungi ricerca")));
    return;
  }
  box.replaceChildren(...ricerche.map(cartaRicerca));
}

function cartaRicerca(r) {
  const nuove = r.nuove_complete + r.nuove_da_verificare;
  const elenco = h("div", { class: "elenco", role: "tabpanel" });
  const schede = [["nuova", "Da valutare", nuove], ["proposta", "Proposte", r.proposte], ["scartata", "Scartate", r.scartate]];
  const pulsanti = schede.map(([stato, nome, n]) => h("button", { type: "button", role: "tab", "data-stato": stato,
    onclick: () => scegli(stato) }, `${nome} (${n})`));
  const scegli = (stato) => {
    schedaAperta.set(r.id, stato);
    for (const p of pulsanti) p.setAttribute("aria-selected", String(p.dataset.stato === stato));
    caricaAste(r, stato, elenco);
  };
  const carta = h("section", { class: `ricerca ${r.attiva ? "" : "spenta"}`, id: `ricerca-${r.id}` },
    h("header", {},
      h("div", {},
        h("h3", {}, r.nome, r.attiva ? null : h("span", { class: "tag" }, "Disattivata")),
        h("p", { class: "criteri" }, inParole(r))),
      h("div", { class: "azioni" },
        h("button", { class: "btn", type: "button", onclick: () => apriRicerca(r) }, "Modifica"),
        h("button", { class: "btn", type: "button", onclick: (ev) => attiva(r, !r.attiva, ev.currentTarget) }, r.attiva ? "Disattiva" : "Riattiva"))),
    h("div", { class: "schede", role: "tablist", "aria-label": `Aste compatibili con ${r.nome}` }, pulsanti),
    elenco);
  scegli(schedaAperta.get(r.id) ?? "nuova");
  return carta;
}

async function attiva(r, si, pulsante) {
  await conPulsante(pulsante, async () => {
    dati(await sb.from("ricerche").update({ attiva: si, aggiornato_il: new Date().toISOString() }).eq("id", r.id));
    let trovate = 0;
    if (si) trovate = dati(await sb.rpc("trova_abbinamenti", { p_ricerca: r.id }));
    messaggio(si ? `Ricerca riattivata: ${quante(trovate)}.` : "Ricerca disattivata: non viene più confrontata con le aste. Le aste già trovate restano qui.");
    await caricaRicerche();
  });
}
const quante = (n) => (n === 0 ? "nessuna asta nuova" : n === 1 ? "1 asta nuova trovata" : `${n} aste nuove trovate`);

// ───────────────────────── aste compatibili ─────────────────────────
async function caricaAste(r, stato, elenco) {
  elenco.replaceChildren(h("p", { class: "muted piccolo", style: "padding:12px 0" }, "Carico le aste…"));
  let aste;
  try {
    aste = dati(await sb.from("gestione_abbinamenti").select("*").eq("ricerca_id", r.id).eq("stato", stato)
      .order("data_ora_vendita").limit(MASSIMO));
  } catch (e) {
    elenco.replaceChildren(h("p", { class: "avviso avviso--ko", style: "margin-top:12px" }, e.message));
    return;
  }
  if (schedaAperta.get(r.id) !== stato) return; // nel frattempo è stata scelta un'altra scheda
  if (!aste.length) {
    elenco.replaceChildren(h("p", { class: "vuoto" },
      stato === "nuova" ? (r.attiva ? "Nessuna asta da valutare per questa ricerca. Arriveranno qui dopo la raccolta notturna, oppure allarga i criteri con Modifica."
          : "Ricerca disattivata: non riceve nuove aste. Usa Riattiva per riprendere il confronto.")
        : stato === "proposta" ? "Nessuna asta proposta al cliente per questa ricerca."
        : "Nessuna asta scartata per questa ricerca."));
    return;
  }
  const riga = (a) => {
    const nodo = schedaAsta(a, azioniPer(a, r, () => nodo));
    if (stato === "proposta") nodo.append(h("div", { class: "nota" }, `Proposta il ${quando(a.proposta_il)}`));
    if (stato === "scartata") nodo.append(h("div", { class: "nota" }, `Scartata. Motivo: ${a.motivo_scarto ?? "non indicato"}`));
    return nodo;
  };
  const pezzi = [];
  if (stato === "nuova") {
    const complete = aste.filter((a) => a.completo), incerte = aste.filter((a) => !a.completo);
    if (complete.length) pezzi.push(h("div", { class: "gruppo" }, h("span", { class: "tag tag--ok" }, "Complete"),
      `${complete.length} ${complete.length === 1 ? "asta rispetta" : "aste rispettano"} tutti i criteri`), complete.map(riga));
    if (incerte.length) pezzi.push(h("div", { class: "gruppo" }, h("span", { class: "tag tag--wa" }, "Da verificare"),
      `${incerte.length} ${incerte.length === 1 ? "asta ha" : "aste hanno"} dati mancanti o da controllare`), incerte.map(riga));
  } else pezzi.push(aste.map(riga));
  if (aste.length === MASSIMO) {
    pezzi.push(h("p", { class: "avviso avviso--wa", style: "margin-top:12px" },
      `Mostrate le prime ${MASSIMO} aste in ordine di data. Per vederne meno e più mirate, restringi i criteri con Modifica.`));
  }
  elenco.replaceChildren(...pezzi.flat(Infinity));
}

function azioniPer(a, r, nodo) {
  const cambia = (campi, testo) => async (ev) => {
    await conPulsante(ev.currentTarget, async () => {
      dati(await sb.from("abbinamenti").update(campi).eq("ricerca_id", a.ricerca_id).eq("id_annuncio", a.id_annuncio));
      messaggio(testo);
      await caricaRicerche();
    });
  };
  const proponi = h("button", { class: "btn btn--primario", type: "button",
    onclick: cambia({ stato: "proposta", proposta_il: new Date().toISOString(), motivo_scarto: null }, "Asta segnata come proposta al cliente.") }, "Proponi");
  const scarta = h("button", { class: "btn", type: "button", onclick: (ev) => chiediMotivo(a, nodo(), ev.currentTarget, cambia) }, "Scarta");
  const riporta = h("button", { class: "btn", type: "button",
    onclick: cambia({ stato: "nuova", proposta_il: null, motivo_scarto: null }, "Asta riportata tra quelle da valutare.") }, "Riporta tra le aste da valutare");
  return a.stato === "nuova" ? [proponi, scarta] : a.stato === "proposta" ? [riporta, scarta] : [riporta];
}

/** "Scarta": chiede il motivo sotto l'asta, obbligatorio. */
function chiediMotivo(a, nodo, pulsante, cambia) {
  if (nodo.querySelector(".scarto")) return nodo.querySelector(".scarto input").focus();
  const id = `motivo-${a.ricerca_id}-${a.id_annuncio}`;
  const campo = h("input", { type: "text", id, autocomplete: "off", maxlength: 300, "aria-describedby": `e-${id}` });
  const errore = h("span", { class: "errore-campo", id: `e-${id}`, hidden: true }, "Scrivi perché la scarti: serve a ricordarlo e a non riproporla.");
  const chiudi = () => { modulo.remove(); pulsante.focus(); };
  const modulo = h("form", { class: "scarto", novalidate: true,
    onsubmit: (ev) => {
      ev.preventDefault();
      const motivo = campo.value.trim();
      errore.hidden = !!motivo;
      campo.setAttribute("aria-invalid", String(!motivo));
      if (!motivo) return campo.focus();
      cambia({ stato: "scartata", motivo_scarto: motivo, proposta_il: null }, "Asta scartata.")({ currentTarget: conferma });
    },
    onkeydown: (ev) => { if (ev.key === "Escape") chiudi(); } },
    h("div", { class: "campo" }, h("label", { for: id }, "Motivo dello scarto"), campo, errore));
  const conferma = h("button", { class: "btn btn--primario", type: "submit" }, "Scarta l'asta");
  modulo.append(conferma, h("button", { class: "btn", type: "button", onclick: chiudi }, "Annulla"));
  campo.addEventListener("input", () => { errore.hidden = true; campo.setAttribute("aria-invalid", "false"); });
  nodo.append(modulo);
  campo.focus();
}

// ───────────────────────── finestra della ricerca ─────────────────────────
let inModifica = null; // la ricerca aperta nella finestra (null = nuova)
let sProvince, sComuni, sQuartieri, sZone, sCentro, dArea;
const quartieriNoti = new Map(); // '58091:torre-angela' → "Torre Angela"

async function cercaQuartieri(testo) {
  if (testo.length < 2) return [];
  try {
    const t = testo.replace(/[%*,()]/g, "");
    return dati(await sb.from("quartieri").select("chiave,nome,cod_comune").ilike("nome", `%${t}%`).order("nome").limit(12))
      .map((x) => ({ valore: x.chiave, etichetta: x.nome }));
  } catch {
    return [];
  }
}
const zoneNote = new Map(); // 'M082:B6' → "Viterbo B6 · centro storico"
const nomeZona = (z) => `${z.comune.charAt(0)}${z.comune.slice(1).toLowerCase()} ${z.zona}${z.descrizione ? ` · ${z.descrizione.toLowerCase()}` : ""}`;

async function cercaZoneOmi(testo) {
  if (testo.length < 2) return [];
  try {
    const t = testo.replace(/[%*,()]/g, "");
    const trovate = dati(await sb.from("zone_omi").select("chiave,comune,zona,descrizione,semestre")
      .or(`comune.ilike.${t}*,descrizione.ilike.*${t}*,chiave.ilike.*${t}*`).order("semestre", { ascending: false }).limit(40));
    const viste = new Set();
    return trovate.filter((z) => !viste.has(z.chiave) && viste.add(z.chiave)).slice(0, 12)
      .map((z) => ({ valore: z.chiave, etichetta: nomeZona(z) }));
  } catch {
    return [];
  }
}

/**
 * Campo "scrivi e scegli" (province, comuni). cerca(testo) → [{ valore, etichetta }].
 * multipla: le scelte si accumulano sotto come etichette da togliere con un clic.
 */
function scelta(radice, { cerca, multipla = true, alCambio = () => {} }) {
  const campo = $("input", radice), proposte = $(".proposte", radice), scelti = $(".scelti", radice);
  let valori = [], turno = 0;
  const chiudi = () => { proposte.hidden = true; proposte.replaceChildren(); };
  const disegna = () => scelti.replaceChildren(...valori.map((v) => h("button", { type: "button", title: "Togli",
    "aria-label": `Togli ${v.etichetta}`, onclick: () => { valori = valori.filter((x) => x !== v); disegna(); alCambio(valori); campo.focus(); } },
    `${v.etichetta} ×`)));
  const aggiungi = (v) => {
    valori = multipla ? [...valori.filter((x) => x.valore !== v.valore), v] : [v];
    campo.value = "";
    chiudi(); disegna(); alCambio(valori); campo.focus();
  };
  campo.addEventListener("input", async () => {
    const mio = ++turno;
    const trovati = await cerca(campo.value.trim());
    if (mio !== turno) return;
    const nuovi = trovati.filter((t) => !valori.some((v) => v.valore === t.valore));
    if (!nuovi.length) return chiudi();
    proposte.replaceChildren(...nuovi.map((t) => h("li", {}, h("button", { type: "button", onclick: () => aggiungi(t) }, t.etichetta))));
    proposte.hidden = false;
  });
  campo.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !proposte.hidden) { ev.stopPropagation(); ev.preventDefault(); chiudi(); }
    if (ev.key === "ArrowDown" && !proposte.hidden) { ev.preventDefault(); $("button", proposte)?.focus(); }
    if (ev.key === "Enter") { ev.preventDefault(); $("button", proposte)?.click(); }
  });
  proposte.addEventListener("keydown", (ev) => {
    const voci = [...proposte.querySelectorAll("button")], i = voci.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") { ev.preventDefault(); voci[Math.min(i + 1, voci.length - 1)]?.focus(); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); (i <= 0 ? campo : voci[i - 1]).focus(); }
    if (ev.key === "Escape") { ev.stopPropagation(); ev.preventDefault(); chiudi(); campo.focus(); }
  });
  radice.addEventListener("focusout", (ev) => { if (!radice.contains(ev.relatedTarget)) chiudi(); });
  return { valori: () => valori, imposta: (v) => { valori = v; campo.value = ""; chiudi(); disegna(); } };
}

async function cercaComuni(testo) {
  if (testo.length < 2) return [];
  try {
    const trovati = dati(await sb.from("comuni").select("cod_istat,nome,sigla_provincia").ilike("nome", `${testo.replace(/[%*,()]/g, "")}%`).order("nome").limit(12));
    return trovati.map((c) => ({ valore: c.cod_istat, etichetta: `${c.nome} (${c.sigla_provincia})` }));
  } catch {
    return [];
  }
}

function preparaFinestra() {
  const finestra = $("#finestra-ricerca");
  let province = null;
  sProvince = scelta($("#s-province"), {
    cerca: async (testo) => {
      province ??= dati(await sb.from("province").select("sigla,nome").order("nome")).map((p) => ({ valore: p.sigla, etichetta: `${p.nome} (${p.sigla})` }));
      const t = testo.toLowerCase();
      return province.filter((p) => !t || p.etichetta.toLowerCase().includes(t)).slice(0, 12);
    },
  });
  $("#r-province").addEventListener("focus", () => $("#r-province").dispatchEvent(new Event("input")));
  sComuni = scelta($("#s-comuni"), { cerca: cercaComuni });
  sZone = scelta($("#s-zone-omi"), { cerca: cercaZoneOmi });
  sQuartieri = scelta($("#s-quartieri"), { cerca: cercaQuartieri });
  sCentro = scelta($("#s-centro"), { cerca: cercaComuni, multipla: false, alCambio: centroScelto });
  dArea = disegnatore($("#r-area"));
  $("#r-cap").addEventListener("input", () => segnala($("#r-cap"), "#e-r-cap", false));
  $("#fr-chiudi").addEventListener("click", () => finestra.close());
  $("#fr-annulla").addEventListener("click", () => finestra.close());
  $("#form-ricerca").addEventListener("submit", salvaRicerca);
  $("#r-nome").addEventListener("input", () => segnala($("#r-nome"), "#e-r-nome", false));
  for (const [campi, errore] of [[["#r-prezzo-min", "#r-prezzo-max"], "#e-r-prezzo"], [["#r-mq-min", "#r-mq-max"], "#e-r-mq"],
    [["#r-piano-min", "#r-piano-max"], "#e-r-piano"], [["#r-raggio", "#r-lat", "#r-lon"], "#e-r-raggio"]]) {
    for (const c of campi) $(c).addEventListener("input", () => segnala($(campi.at(-1) === "#r-lon" ? "#r-raggio" : campi[1]), errore, false));
  }
}

/** Scelto il comune al centro del raggio: le coordinate sono la media delle aste di quel comune in archivio. */
async function centroScelto(valori) {
  const nota = $("#r-centro-nota");
  if (!valori.length) return (nota.textContent = "Il centro si ricava dalle aste di quel comune già in archivio.");
  try {
    const punti = dati(await sb.from("aste").select("lat,lon").eq("cod_comune", valori[0].valore).limit(300)).filter((p) => p.lat != null && p.lon != null);
    if (!punti.length) {
      nota.textContent = `Nessuna asta con coordinate a ${valori[0].etichetta}: scrivi latitudine e longitudine del centro qui sotto.`;
      return;
    }
    const media = (k) => punti.reduce((s, p) => s + p[k], 0) / punti.length;
    $("#r-lat").value = media("lat").toFixed(4);
    $("#r-lon").value = media("lon").toFixed(4);
    nota.textContent = `Centro calcolato da ${punti.length} ${punti.length === 1 ? "asta" : "aste"} a ${valori[0].etichetta}. Puoi correggerlo qui sotto.`;
    if (!$("#r-raggio").value) $("#r-raggio").focus();
  } catch (e) {
    nota.textContent = e.message;
  }
}

function apriRicerca(r) {
  inModifica = r;
  const v = (id, valore) => ($(id).value = valore ?? "");
  $("#fr-titolo").textContent = r ? "Modifica la ricerca" : "Nuova ricerca";
  $("#fr-errore").hidden = true;
  for (const e of document.querySelectorAll("#form-ricerca .errore-campo")) e.hidden = true;
  for (const e of document.querySelectorAll("#form-ricerca [aria-invalid]")) e.setAttribute("aria-invalid", "false");
  v("#r-nome", r?.nome);
  $("#r-attiva").checked = r?.attiva ?? true;
  sProvince.imposta((r?.province ?? []).map((s) => ({ valore: s, etichetta: s })));
  sComuni.imposta((r?.comuni ?? []).map((c) => ({ valore: c, etichetta: comuniNoti.get(c) ?? String(c) })));
  sZone.imposta((r?.zone_omi ?? []).map((z) => ({ valore: z, etichetta: zoneNote.get(z) ?? z })));
  sQuartieri.imposta((r?.quartieri ?? []).map((z) => ({ valore: z, etichetta: quartieriNoti.get(z) ?? z })));
  sCentro.imposta([]);
  $("#r-centro-nota").textContent = r?.raggio_km ? "Centro già impostato (coordinate qui sotto). Per cambiarlo scegli un comune."
    : "Il centro si ricava dalle aste di quel comune già in archivio.";
  v("#r-raggio", r?.raggio_km); v("#r-lat", r?.centro_lat); v("#r-lon", r?.centro_lon);
  v("#r-cap", r?.cap?.join(", "));
  dArea.imposta(r?.area);
  for (const c of document.querySelectorAll("#r-categorie input")) c.checked = r?.categorie?.includes(c.value) ?? false;
  for (const c of document.querySelectorAll("input[name=campo_prezzo]")) c.checked = c.value === (r?.campo_prezzo ?? "prezzo_base");
  v("#r-prezzo-min", r?.prezzo_min); v("#r-prezzo-max", r?.prezzo_max);
  v("#r-mq-min", r?.mq_min); v("#r-mq-max", r?.mq_max); v("#r-camere", r?.camere_min); v("#r-bagni", r?.bagni_min);
  v("#r-piano-min", r?.piano_min); v("#r-piano-max", r?.piano_max);
  $("#r-ascensore").checked = r?.ascensore === true;
  $("#r-abusi").checked = r?.escludi_abusi ?? false;
  $("#r-locati").checked = r?.escludi_locati ?? false;
  v("#r-giorni", r ? r.giorni_minimi_all_asta : 10);
  v("#r-entro", r?.data_asta_entro);
  $("#finestra-ricerca").showModal();
  $("#finestra-ricerca .corpo").scrollTop = 0;
  $("#r-nome").focus();
  dArea.mostra();
}

async function salvaRicerca(ev) {
  ev.preventDefault();
  const n = (id) => ($(id).value.trim() === "" ? null : Number($(id).value));
  const lista = (v) => (v.length ? v : null);
  const r = {
    nome: $("#r-nome").value.trim(),
    attiva: $("#r-attiva").checked,
    province: lista(sProvince.valori().map((x) => x.valore)),
    comuni: lista(sComuni.valori().map((x) => x.valore)),
    zone_omi: lista(sZone.valori().map((x) => x.valore)),
    quartieri: lista(sQuartieri.valori().map((x) => x.valore)),
    raggio_km: n("#r-raggio"), centro_lat: n("#r-lat"), centro_lon: n("#r-lon"),
    cap: lista(leggiCap($("#r-cap").value)),
    area: dArea.valore(),
    categorie: lista([...document.querySelectorAll("#r-categorie input:checked")].map((c) => c.value)),
    campo_prezzo: $("input[name=campo_prezzo]:checked").value,
    prezzo_min: n("#r-prezzo-min"), prezzo_max: n("#r-prezzo-max"),
    mq_min: n("#r-mq-min"), mq_max: n("#r-mq-max"), camere_min: n("#r-camere"), bagni_min: n("#r-bagni"),
    piano_min: n("#r-piano-min"), piano_max: n("#r-piano-max"),
    ascensore: $("#r-ascensore").checked ? true : null,
    escludi_abusi: $("#r-abusi").checked, escludi_locati: $("#r-locati").checked,
    giorni_minimi_all_asta: n("#r-giorni") ?? 0,
    data_asta_entro: $("#r-entro").value || null,
  };
  // senza raggio il centro non serve
  if (r.raggio_km == null) r.centro_lat = r.centro_lon = null;

  const errori = [
    [!r.nome, "#r-nome", "#e-r-nome"],
    [r.raggio_km != null && (r.centro_lat == null || r.centro_lon == null || r.raggio_km <= 0), "#r-raggio", "#e-r-raggio"],
    [r.cap?.some((c) => !/^\d{5}$/.test(c)), "#r-cap", "#e-r-cap"],
    [r.prezzo_min != null && r.prezzo_max != null && r.prezzo_max < r.prezzo_min, "#r-prezzo-max", "#e-r-prezzo"],
    [r.mq_min != null && r.mq_max != null && r.mq_max < r.mq_min, "#r-mq-max", "#e-r-mq"],
    [r.piano_min != null && r.piano_max != null && r.piano_max < r.piano_min, "#r-piano-max", "#e-r-piano"],
  ];
  for (const [errore, campo, id] of errori) segnala($(campo), id, errore);
  const primo = errori.find(([errore]) => errore);
  if (primo) return $(primo[1]).focus();

  const pulsante = $("#fr-salva"), avviso = $("#fr-errore");
  pulsante.disabled = true;
  avviso.hidden = true;
  try {
    r.aggiornato_il = new Date().toISOString();
    const salvata = inModifica
      ? dati(await sb.from("ricerche").update(r).eq("id", inModifica.id).select("id").single())
      : dati(await sb.from("ricerche").insert({ ...r, cliente_id: idCliente }).select("id").single());
    // il confronto con le aste parte subito (di notte lo rifà il motore)
    let esito;
    try {
      const trovate = dati(await sb.rpc("trova_abbinamenti", { p_ricerca: salvata.id }));
      esito = r.attiva ? `Ricerca salvata: ${quante(trovate)}.` : "Ricerca salvata come disattivata: non viene confrontata con le aste.";
    } catch (e) {
      messaggio(`Ricerca salvata, ma il confronto con le aste non è partito: verrà rifatto nella raccolta di stanotte. (${e.message})`, "wa");
    }
    for (const x of sComuni.valori()) comuniNoti.set(x.valore, x.etichetta);
    for (const x of sZone.valori()) zoneNote.set(x.valore, x.etichetta);
    for (const x of sQuartieri.valori()) quartieriNoti.set(x.valore, x.etichetta);
    $("#finestra-ricerca").close();
    if (esito) messaggio(esito);
    schedaAperta.set(Number(salvata.id), "nuova");
    await caricaRicerche();
    document.getElementById(`ricerca-${salvata.id}`)?.scrollIntoView({ block: "start", behavior: "auto" });
  } catch (e) {
    avviso.textContent = `La ricerca non è stata salvata. ${e.message}`;
    avviso.hidden = false;
    $("#finestra-ricerca .corpo").scrollTop = 0;
  } finally {
    pulsante.disabled = false;
  }
}

// ───────────────────────── avvio (in fondo: usa tutto quello che è definito sopra) ─────────────────────────
if (await avvia("clienti")) {
  if (!NUOVO && !idCliente) location.replace("clienti.html");
  else await apri();
}

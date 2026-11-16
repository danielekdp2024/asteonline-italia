// Elenco dei clienti con ricerca e numero di aste nuove (da valutare) per cliente.
import { $, avvia, dati, h, nomeCliente, sb } from "./gestione.js";

if (await avvia("clienti")) {
  const elenco = $("#elenco"), cerca = $("#cerca");
  let clienti = [];
  try {
    clienti = dati(await sb.from("gestione_clienti").select("*").order("cognome").order("nome").limit(1000));
  } catch (e) {
    elenco.replaceChildren(h("p", { class: "avviso avviso--ko" }, e.message));
  }
  const semplice = (s) => (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  function mostra() {
    const testo = semplice(cerca.value.trim());
    const cifre = testo.replace(/\D/g, "");
    const visti = clienti.filter((c) => !testo
      || semplice(`${c.nome} ${c.cognome ?? ""} ${c.cognome ?? ""} ${c.nome} ${c.email ?? ""}`).includes(testo)
      || (cifre.length >= 3 && (c.telefono ?? "").replace(/\D/g, "").includes(cifre)));
    $("#conteggio").textContent = !clienti.length ? "Nessun cliente."
      : testo ? `${visti.length} di ${clienti.length} clienti` : `${clienti.length} ${clienti.length === 1 ? "cliente" : "clienti"}`;

    if (!clienti.length) {
      elenco.replaceChildren(h("div", { class: "vuoto" },
        h("p", {}, "Non ci sono ancora clienti. Aggiungi il primo per salvare le sue ricerche."),
        h("a", { class: "btn btn--primario", href: "cliente.html?nuovo=1" }, "Aggiungi cliente")));
      return;
    }
    if (!visti.length) {
      elenco.replaceChildren(h("div", { class: "vuoto" },
        h("p", {}, `Nessun cliente corrisponde a "${cerca.value.trim()}".`),
        h("button", { class: "btn", type: "button", onclick: () => { cerca.value = ""; mostra(); cerca.focus(); } }, "Mostra tutti i clienti")));
      return;
    }
    elenco.replaceChildren(h("table", { class: "tabella" },
      h("thead", {}, h("tr", {},
        h("th", {}, "Cliente"), h("th", { class: "largo" }, "Contatti"), h("th", { class: "n" }, "Ricerche attive"),
        h("th", { class: "n" }, "Aste nuove"), h("th", { class: "n largo" }, "Proposte"))),
      h("tbody", {}, visti.map((c) => h("tr", {},
        h("td", {},
          h("a", { class: "nome", href: `cliente.html?id=${c.id}` }, nomeCliente(c)),
          h("div", { class: "piccolo muted" }, [c.tipo, !c.consenso_privacy && "consenso privacy mancante"].filter(Boolean).join(" · "))),
        h("td", { class: "largo piccolo" }, h("div", {}, c.email ?? ""), h("div", { class: "muted" }, c.telefono ?? "")),
        h("td", { class: "n num" }, String(c.ricerche_attive)),
        h("td", { class: "n" }, c.aste_nuove > 0 ? h("span", { class: "tag tag--pieno num" }, String(c.aste_nuove)) : h("span", { class: "muted num" }, "0")),
        h("td", { class: "n num largo" }, String(c.aste_proposte)))))));
  }
  cerca.addEventListener("input", mostra);
  if (clienti.length || !elenco.firstChild) mostra();
}

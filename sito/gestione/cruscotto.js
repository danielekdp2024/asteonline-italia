// Accesso dello staff e cruscotto: le aste abbinate nell'ultima notte (o negli ultimi 7 giorni: la
// revisione della settimana), per cliente, con i tre numeri di ogni pratica.
import { $, avvia, dati, h, nomeCliente, quando, sb, schedaAsta } from "./gestione.js";

const MASSIMO = 500;
let settimana = location.hash === "#settimana"; // revisione della settimana (ultimi 7 giorni)

const chi = await avvia("cruscotto");
if (chi) await cruscotto();
else if (sb && !(await sb.auth.getSession()).data.session) accesso();

function accesso() {
  $("#accesso").hidden = false;
  const form = $("#form-accesso"), errore = $("#errore-accesso");
  $("#email").focus();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const email = form.email.value.trim(), password = form.password.value;
    if (!email || !password) {
      errore.textContent = "Scrivi email e password.";
      errore.hidden = false;
      return;
    }
    const pulsante = form.querySelector("button");
    pulsante.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    pulsante.disabled = false;
    if (error) {
      errore.textContent = /invalid/i.test(error.message)
        ? "Email o password non corrette. Riprova, oppure chiedi a Daniele di reimpostare la password."
        : "Accesso non riuscito: controlla il collegamento e riprova.";
      errore.hidden = false;
      return;
    }
    location.reload();
  });
}

async function cruscotto() {
  $("#cruscotto").hidden = false;
  if (!cruscotto.pronto) {
    cruscotto.pronto = true;
    for (const [id, si] of [["#periodo-notte", false], ["#periodo-settimana", true]]) {
      $(id).addEventListener("click", () => { settimana = si; history.replaceState(null, "", si ? "#settimana" : location.pathname); cruscotto(); });
    }
  }
  $("#periodo-notte").setAttribute("aria-selected", String(!settimana));
  $("#periodo-settimana").setAttribute("aria-selected", String(settimana));
  $("#titolo-cruscotto").textContent = settimana ? "Aste abbinate negli ultimi 7 giorni" : "Aste abbinate nell'ultima notte";
  try {
    // "ultima notte" = dall'inizio dell'ultima raccolta riuscita (gli abbinamenti si fanno alla fine della raccolta)
    const raccolte = dati(await sb.from("esecuzioni").select("inizio,fine").eq("stato", "ok").order("inizio", { ascending: false }).limit(1));
    const da = settimana ? new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()
      : raccolte[0]?.inizio ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const righe = dati(await sb.from("gestione_abbinamenti").select("*").gte("trovato_il", da)
      .order("cliente_cognome").order("cliente_nome").order("data_ora_vendita").limit(MASSIMO));

    $("#sottotitolo").textContent = settimana
      ? "La revisione della settimana: per ogni pratica stima del perito, prezzo base e offerta minima, con il loro controllo."
      : raccolte[0]
      ? `Ultima raccolta: ${quando(raccolte[0].inizio, true)}. Qui trovi le aste abbinate da allora, comprese quelle trovate salvando una ricerca.`
      : "Nessuna raccolta registrata: mostro le aste abbinate nelle ultime 24 ore.";

    const perCliente = new Map();
    for (const r of righe) {
      if (!perCliente.has(r.cliente_id)) perCliente.set(r.cliente_id, []);
      perCliente.get(r.cliente_id).push(r);
    }
    const daValutare = righe.filter((r) => r.stato === "nuova");
    const numero = (n, testo) => h("div", { class: "card" }, h("b", { class: "num" }, String(n)), h("span", { class: "muted piccolo" }, testo));
    $("#numeri").replaceChildren(
      numero(righe.length + (righe.length === MASSIMO ? "+" : ""), "aste abbinate"),
      numero(perCliente.size, perCliente.size === 1 ? "cliente interessato" : "clienti interessati"),
      numero(daValutare.filter((r) => r.completo).length, "complete, da valutare"),
      numero(daValutare.filter((r) => !r.completo).length, "da verificare"),
      numero(righe.filter((r) => r.tre_numeri?.da_controllare).length, "con i tre numeri da controllare"));

    const gruppi = $("#gruppi");
    if (!righe.length) {
      gruppi.replaceChildren(h("div", { class: "card vuoto" },
        h("p", {}, settimana ? "Nessuna asta nuova per le ricerche dei clienti negli ultimi 7 giorni." : "Nessuna asta nuova per le ricerche dei clienti dall'ultima raccolta."),
        h("a", { class: "btn", href: "clienti.html" }, "Vai ai clienti")));
      return;
    }
    gruppi.replaceChildren(...[...perCliente.values()].map((aste) => {
      const perRicerca = new Map();
      for (const a of aste) (perRicerca.get(a.ricerca_id) ?? perRicerca.set(a.ricerca_id, []).get(a.ricerca_id)).push(a);
      const href = `cliente.html?id=${aste[0].cliente_id}`;
      return h("section", { class: "cliente-gruppo" },
        h("header", {},
          h("h2", {}, h("a", { href }, nomeCliente(aste[0]))),
          h("span", { class: "azioni" },
            h("span", { class: "tag" }, `${aste.length} ${aste.length === 1 ? "asta" : "aste"}`),
            h("a", { class: "btn", href }, "Apri la scheda"))),
        h("div", { class: "elenco" }, [...perRicerca.values()].map((gruppo) => [
          h("div", { class: "gruppo" }, `Ricerca: ${gruppo[0].ricerca}`),
          gruppo.map((a) => schedaAsta(a, [
            a.stato === "proposta" ? h("span", { class: "tag tag--ok" }, "Proposta")
              : a.stato === "scartata" ? h("span", { class: "tag" }, "Scartata")
              : a.completo ? h("span", { class: "tag tag--pieno" }, "Da valutare") : h("span", { class: "tag tag--wa" }, "Da verificare"),
          ])),
        ])));
    }));
    if (righe.length === MASSIMO) {
      gruppi.append(h("p", { class: "avviso avviso--wa", style: "margin-top:16px" },
        `Mostrate le prime ${MASSIMO} aste. Le altre si vedono nelle schede dei clienti.`));
    }
  } catch (e) {
    $("#gruppi").replaceChildren(h("p", { class: "avviso avviso--ko" }, e.message));
    $("#sottotitolo").textContent = "";
  }
}

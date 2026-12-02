// Scheda cliente → «Accesso alle schede dettagliate» (migrazione 0008, decisioni del 2/12/2026).
// Dopo la call conoscitiva lo staff attiva l'accesso per un periodo; la regione la indica lo staff
// oppure la sceglie il cliente nella sua area. «Togli l'accesso» lo chiude subito, senza cancellarlo.
// Dopo la firma del mandato lo staff può lasciare al cliente le sue ricerche automatiche (0009).
import { $, conPulsante, dati, h, messaggio, quando, sb } from "./gestione.js";

const GIORNI_PREDEFINITI = 90;
const isoGiorno = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const giornoIt = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");

export async function apriScouting(idCliente) {
  const sezione = $("#sezione-scouting");
  const form = $("#form-scouting");
  try {
    const regioni = dati(await sb.from("regioni").select("cod_regione,nome").order("nome"));
    $("#s-regione").append(...regioni.map((r) => h("option", { value: r.cod_regione }, r.nome)));
  } catch (e) {
    sezione.append(h("p", { class: "avviso avviso--ko" }, e.message));
  }
  const oggi = new Date();
  $("#s-dal").value = isoGiorno(oggi);
  $("#s-al").value = isoGiorno(new Date(oggi.getTime() + GIORNI_PREDEFINITI * 86400000));
  $("#s-al").addEventListener("input", () => { $("#e-s-al").hidden = true; });
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const dal = $("#s-dal").value, al = $("#s-al").value;
    if (!dal || !al || al < dal) { $("#e-s-al").hidden = false; $("#s-al").focus(); return; }
    conPulsante(ev.submitter, async () => {
      const io = (await sb.auth.getUser()).data.user?.id ?? null;
      dati(await sb.from("abilitazioni_scouting").insert({
        cliente_id: idCliente, cod_regione: $("#s-regione").value ? Number($("#s-regione").value) : null,
        dal, al, nota_staff: $("#s-nota").value.trim() || null, creata_da: io, puo_impostare_ricerche: $("#s-ricerche").checked,
      }));
      $("#s-nota").value = "";
      $("#s-ricerche").checked = false;
      messaggio("Accesso attivato: il cliente lo vede nella sua area personale.");
      await elenco(idCliente);
    });
  });
  sezione.hidden = false;
  await elenco(idCliente);
}

async function elenco(idCliente) {
  const box = $("#scouting-elenco");
  try {
    const righe = dati(await sb.from("gestione_scouting").select("*").eq("cliente_id", idCliente).order("al", { ascending: false }));
    const oggi = isoGiorno(new Date());
    box.replaceChildren(righe.length === 0
      ? h("p", { class: "muted" }, "Nessun accesso: il cliente vede solo le informazioni principali delle aste.")
      : h("div", {}, ...righe.map((r) => {
        const stato = r.revocata_il ? ["tolto", "tag"] : r.attiva ? ["attivo", "tag tag--ok"] : r.dal > oggi ? ["in programma", "tag tag--wa"] : ["scaduto", "tag"];
        return h("div", { class: "asta abilitazione" },
          h("div", {},
            h("div", { class: "titolo" }, r.regione ?? "Regione da scegliere (la sceglie il cliente)", " ", h("span", { class: stato[1] }, stato[0])),
            h("div", { class: "fatti" }, `Dal ${giornoIt(r.dal)} al ${giornoIt(r.al)}`,
              r.regione_scelta_il ? ` · regione scelta dal cliente il ${quando(r.regione_scelta_il)}` : "",
              r.revocata_il ? ` · tolto il ${quando(r.revocata_il)}` : "",
              r.puo_impostare_ricerche ? " · imposta da sé le ricerche" : "",
              r.nota_staff ? ` · ${r.nota_staff}` : "")),
          h("div", { class: "azioni" },
            !r.revocata_il && r.al >= oggi && h("button", { class: "btn", type: "button", onclick: (e) => conPulsante(e.currentTarget, async () => {
              if (!confirm(`Togliere subito l'accesso alle schede dettagliate${r.regione ? ` (${r.regione})` : ""}?`)) return;
              dati(await sb.from("abilitazioni_scouting").update({ revocata_il: new Date().toISOString() }).eq("id", r.id));
              messaggio("Accesso tolto.");
              await elenco(idCliente);
            }) }, "Togli l'accesso"),
            r.cod_regione && !r.revocata_il && r.al >= oggi && h("button", { class: "btn btn--piano", type: "button", onclick: (e) => conPulsante(e.currentTarget, async () => {
              if (!confirm("Lasciare di nuovo al cliente la scelta della regione?")) return;
              dati(await sb.from("abilitazioni_scouting").update({ cod_regione: null, regione_scelta_il: null }).eq("id", r.id));
              await elenco(idCliente);
            }) }, "Fai riscegliere la regione"),
            !r.revocata_il && r.al >= oggi && h("button", { class: "btn btn--piano", type: "button", onclick: (e) => conPulsante(e.currentTarget, async () => {
              dati(await sb.from("abilitazioni_scouting").update({ puo_impostare_ricerche: !r.puo_impostare_ricerche }).eq("id", r.id));
              messaggio(r.puo_impostare_ricerche ? "Il cliente non può più impostare ricerche: quelle che ha restano, le gestisci tu."
                : "Il cliente ora può impostare le sue ricerche automatiche dalla sua area.");
              await elenco(idCliente);
            }) }, r.puo_impostare_ricerche ? "Togli le ricerche al cliente" : "Fai impostare le ricerche al cliente")));
      })));
  } catch (e) {
    box.replaceChildren(h("p", { class: "avviso avviso--ko" }, e.message));
  }
}

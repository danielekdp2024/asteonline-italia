/**
 * Le card delle aste e i loro prezzi (Daniele, 28/12/2026, dal sito di prova): nei risultati di ricerca, dalla seconda
 * card in poi, al posto dell'offerta minima compariva «1», «2»… La funzione era diventata card(a, prezzi) e due punti
 * usavano ancora «.map(card)», che passa come secondo valore la posizione nell'elenco.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync("sito/app.js", "utf8");
const pezzo = (testo: string, nome: string) => testo.slice(testo.indexOf(`// <${nome}>`), testo.indexOf(`// </${nome}>`));
const riga = (nome: string) => app.split("\n").find((r) => r.startsWith(`  function ${nome}(`))!;
const { card, carte } = new Function(
  `var CASA = '';\n${riga("esc")}\n${riga("euro")}\n${riga("data")}\n${pezzo(app, "card")}; return { card, carte };`)() as {
  card: (a: object, prezzi?: unknown) => string; carte: (lista: object[]) => string };

const ASTE = [
  { id: 101, off: 45000, stima: 90000, tip: "Appartamento", com: "Latina", data: "2027-01-12T10:00", trib: "Latina", rge: "12/2024" },
  { id: 102, off: 123750, stima: 220000, tip: "Villa", com: "Viterbo", data: "2027-01-13T10:00" },
  { id: 103, off: 7500, stima: null, tip: "Box", com: "Rieti", data: "2027-01-14T10:00" },
  { id: 104, off: 310000, stima: 415000, tip: "Negozio", com: "Frosinone", data: "2027-01-15T10:00" },
];
const ATTESI = ["€ 45.000", "€ 123.750", "€ 7.500", "€ 310.000"];
/** Il blocco dei prezzi di ogni card, senza HTML: «Offerta minima € 45.000 Valore di stima € 90.000». */
const prezziDi = (html: string) => html.split("</article>").filter((c) => c.includes('class="asta card"'))
  .map((c) => (c.match(/<div class="prezzi">([\s\S]*?)<\/div>/)?.[1] ?? "SENZA PREZZI").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
const offerta = (blocco: string) => blocco.match(/^Offerta minima (€ [\d.]+)/)?.[1];

describe("card di un elenco di aste: ognuna con la sua offerta minima", () => {
  it("quattro card, quattro offerte minime giuste (prima, seconda, terza e quarta)", () => {
    const blocchi = prezziDi(carte(ASTE));
    expect(blocchi).toHaveLength(4);
    expect(blocchi.map(offerta)).toEqual(ATTESI);
    expect(blocchi[0]).toBe("Offerta minima € 45.000 Valore di stima € 90.000");
    expect(blocchi[1]).toBe("Offerta minima € 123.750 Valore di stima € 220.000");
    expect(blocchi[2]).toBe("Offerta minima € 7.500"); // senza stima: solo l'offerta
    for (const b of blocchi) expect(b).not.toMatch(/^\d+$/); // mai la posizione nell'elenco al posto del prezzo
  });
  it("il difetto del 28/12: anche passata direttamente a map, la card non scrive la posizione al posto del prezzo", () => {
    const blocchi = prezziDi(ASTE.map(card as (a: object) => string).join(""));
    expect(blocchi.map(offerta)).toEqual(ATTESI);
    for (const sbagliato of [0, 1, 2, 7, true, {}, [], ASTE, null, undefined, ""])
      expect(offerta(prezziDi(card(ASTE[1], sbagliato))[0])).toBe("€ 123.750");
  });
  it("un blocco dei prezzi vero (quello dei ribassi) viene usato così com'è", () => {
    const suo = '<div class="prezzi"><span class="etq">Ribasso</span><strong>-57%</strong></div>';
    const html = card(ASTE[0], suo);
    expect(html).toContain(suo);
    expect(html).not.toContain("Offerta minima");
  });
  it("i due elenchi della pagina (risultati di ricerca e aste simili) usano carte(…), i ribassi il loro blocco", () => {
    expect(app).toMatch(/\$\('ris-carte'\)\.innerHTML = carte\(ultimi\.slice\(0, mostrate\)\);/);
    expect(app).toMatch(/<div class="carte">' \+ carte\(simili\) \+ '<\/div>/);
    expect(app).toMatch(/scelte\.map\(function\(a\)\{ return card\(a, prezziRibasso\(a\)\); \}\)/);
    expect(app).not.toMatch(/\(\s*card\s*[,)]/); // «card» non viene mai passata come funzione a map, forEach e simili
  });
});

describe("nessun altro caso simile nel sito", () => {
  // Una funzione passata per nome a map, forEach e simili riceve anche la posizione e l'elenco: va bene solo se prende
  // un solo valore (oppure è una di quelle del linguaggio fatte apposta, come Boolean).
  const DEL_LINGUAGGIO = new Set(["Boolean", "String", "Number"]);
  const file = [
    ...readdirSync("sito").filter((f) => /\.(js|html)$/.test(f)).map((f) => `sito/${f}`),
    ...readdirSync("sito/gestione").filter((f) => /\.(js|html)$/.test(f)).map((f) => `sito/gestione/${f}`),
  ];
  it("ogni funzione passata per nome a map, forEach, filter… prende un solo valore", () => {
    const visti: string[] = [];
    for (const f of file) {
      const t = readFileSync(f, "utf8");
      for (const m of t.matchAll(/\.(map|forEach|filter|some|every|find|findIndex|flatMap)\(\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
        const nome = m[2];
        if (DEL_LINGUAGGIO.has(nome)) continue;
        const n = nome.replace(/\$/g, "\\$");
        const dich = t.match(new RegExp(`function ${n}\\s*\\(([^)]*)\\)`)) ?? t.match(new RegExp(`(?:var|let|const) ${n}\\s*=\\s*(?:async\\s*)?(?:function\\s*)?\\(([^)]*)\\)`))
          ?? t.match(new RegExp(`(?:var|let|const) ${n}\\s*=\\s*([A-Za-z_$][\\w$]*)\\s*=>`));
        expect(dich, `${f}: non trovo la dichiarazione di «${nome}», passata a .${m[1]}()`).not.toBeNull();
        const valori = dich![1].split(",").map((x) => x.trim()).filter(Boolean);
        expect([f, nome, valori.length], `${f}: «${nome}» prende ${valori.length} valori ma è passata per nome a .${m[1]}()`).toEqual([f, nome, 1]);
        visti.push(`${f}:${nome}`);
      }
    }
    expect(visti.length).toBeGreaterThan(3); // il controllo ha davvero trovato qualcosa da guardare
    expect(visti.some((v) => v.endsWith(":card"))).toBe(false);
  });
});

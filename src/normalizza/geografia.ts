/**
 * Geografia pulita (regione, provincia, comune) per le future pagine SEO.
 * Fonte di verità: la scheda di dettaglio del PVP (codici ISTAT); in mancanza,
 * l'elenco (nomi testuali) riconciliati con l'anagrafica di filtriRicercaVendite.
 */
export function slug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "VIA ROMA 1" → "Via Roma 1"; mantiene le sigle brevi tipo "SNC". */
export function titolo(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim().replace(/\s+/g, " ");
  if (t !== t.toUpperCase()) return t;
  return t.toLowerCase().replace(/(^|[\s'(\-/])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

/** "Tribunale di ROMA" → "Tribunale di Roma"; "Tribunale di REGGIO EMILIA" → "Tribunale di Reggio Emilia". */
export function nomeTribunale(s: string | null | undefined): string | null {
  if (!s) return null;
  return s
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w) => (w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w) ? (titolo(w) ?? w) : w))
    .join(" ");
}

export interface Anagrafica {
  regioni: { cod: number; nome: string }[];
  province: { sigla: string; nome: string; codRegione: number }[];
  comuni: { cod: number; nome: string; sigla: string }[];
}

/** Converte la risposta di filtriRicercaVendite nelle tre liste. */
export function anagraficaDaFiltri(filtri: any): Anagrafica {
  const body = filtri?.body ?? filtri;
  const ita = (body?.nazioni ?? []).find((n: any) => n.codNazione === "ITA");
  if (!ita) throw new Error("filtriRicercaVendite: manca la nazione ITA");
  const a: Anagrafica = { regioni: [], province: [], comuni: [] };
  for (const r of ita.regioni) {
    const codR = Number(r.codRegione);
    a.regioni.push({ cod: codR, nome: r.descRegione });
    for (const p of r.province) {
      a.province.push({ sigla: p.codiceProvincia, nome: p.descProvincia, codRegione: codR });
      for (const c of p.comuni) a.comuni.push({ cod: Number(c.codice), nome: c.nome, sigla: p.codiceProvincia });
    }
  }
  return a;
}

export class Geografia {
  private provPerNome = new Map<string, { sigla: string; nome: string; codRegione: number }>();
  private provPerSigla = new Map<string, { sigla: string; nome: string; codRegione: number }>();
  private regioni = new Map<number, string>();
  private comuni = new Map<number, { nome: string; sigla: string }>();
  private comuniPerNome = new Map<string, number>();

  constructor(a: Anagrafica) {
    for (const r of a.regioni) this.regioni.set(r.cod, r.nome);
    for (const p of a.province) {
      this.provPerNome.set(slug(p.nome), p);
      this.provPerSigla.set(p.sigla, p);
    }
    for (const c of a.comuni) {
      this.comuni.set(c.cod, c);
      this.comuniPerNome.set(`${c.sigla}|${slug(c.nome)}`, c.cod);
    }
  }

  provinciaDaNome(nome?: string | null) {
    return nome ? (this.provPerNome.get(slug(nome)) ?? null) : null;
  }

  /** Risolve la geografia combinando i dati del dettaglio (preferiti) e dell'elenco. */
  risolvi(input: {
    codProvincia?: string | null;
    codComune?: string | number | null;
    descComune?: string | null;
    provinciaTesto?: string | null;
    cittaTesto?: string | null;
  }) {
    const prov =
      (input.codProvincia && this.provPerSigla.get(input.codProvincia.toUpperCase())) ||
      this.provinciaDaNome(input.provinciaTesto) ||
      null;
    let codComune = input.codComune != null && input.codComune !== "" ? Number(input.codComune) : null;
    if ((codComune == null || !this.comuni.has(codComune)) && prov) {
      const nome = input.descComune ?? input.cittaTesto;
      codComune = nome ? (this.comuniPerNome.get(`${prov.sigla}|${slug(nome)}`) ?? null) : null;
    }
    const comune = codComune != null ? this.comuni.get(codComune) : undefined;
    return {
      sigla_provincia: prov?.sigla ?? null,
      provincia: prov?.nome ?? titolo(input.provinciaTesto),
      cod_regione: prov?.codRegione ?? null,
      regione: prov ? (this.regioni.get(prov.codRegione) ?? null) : null,
      cod_comune: comune ? codComune : null,
      comune: comune?.nome ?? titolo(input.descComune ?? input.cittaTesto),
    };
  }
}

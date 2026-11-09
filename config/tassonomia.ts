/**
 * Tassonomia interna: mappa tipoLotto / categoriaLotto / tipologie (categoriaBene) del PVP
 * sulle categorie del sito. Valori PVP presi da bo-ms/filtriRicercaVendite (09/11/2026).
 */
export const CATEGORIE_INTERNE = [
  "residenziale",
  "commerciale",
  "terreni",
  "box",
  "industriale",
  "altro",
  "beni_mobili",
  "crediti_societa",
] as const;
export type CategoriaInterna = (typeof CATEGORIE_INTERNE)[number];

/** Pertinenze: non decidono la categoria se nel lotto c'è anche un bene principale. */
export const PERTINENZE = new Set([
  "CANTINA",
  "POSTO_AUTO",
  "GARAGE_AUTORIMESSA",
  "STALLE_SCUDERIE_RIMESSE",
  "LASTRICO_SOLARE",
  "TETTOIE_CHIUSE_APERTE",
  "POZZO",
]);

export const BOX = new Set(["GARAGE_AUTORIMESSA", "POSTO_AUTO", "STALLE_SCUDERIE_RIMESSE"]);

export const PER_TIPOLOGIA: Record<string, CategoriaInterna> = {
  // residenziale
  ABITAZIONE_IN_VILLE: "residenziale",
  ABITAZIONE_IN_VILLINI: "residenziale",
  ABITAZIONE_TIPO_CIV: "residenziale",
  ABITAZIONE_TIPO_ECO: "residenziale",
  ABITAZIONE_TIPO_POP: "residenziale",
  ABITAZIONE_TIPO_RUR: "residenziale",
  ABITAZIONE_TIPO_SIGN: "residenziale",
  ABITAZIONE_TIPO_UPOP: "residenziale",
  ABITAZIONI_E_ALL_TIPICI: "residenziale",
  APPARTAMENTO: "residenziale",
  VILLA: "residenziale",
  CASTELLI_PALAZZI: "residenziale",
  CASTEL_IMM_PREGIO_STR: "residenziale",
  FABBRICATO_RURALE: "residenziale",
  // commerciale
  NEGOZIO: "commerciale",
  NEGOZI_BOTTEGHE: "commerciale",
  UFFICIO: "commerciale",
  UFFICI_E_STUDI: "commerciale",
  FABBRICATI_COMMERCIALI: "commerciale",
  ALBERGHI_E_PENSIONI: "commerciale",
  ALBERGO_E_PENSIONE: "commerciale",
  ISTITUTO_CREDITO_CAMBIO: "commerciale",
  TEATRI_CINEMATOGRAFI_SALE: "commerciale",
  STABILIMENTO_BALNEARE: "commerciale",
  STABILIMENTI_BALNEARI_CURATIVI: "commerciale",
  CASA_DI_CURA_O_OSPEDALE: "commerciale",
  CASE_DI_CURA_E_OSPEDALI: "commerciale",
  PALESTRA_O_ALTRO_IMMOBILE: "commerciale",
  FABBRICATI_E_LOCALI_PER_ESERCIZI_SPORTIVI: "commerciale",
  FABBRICATI_E_LOCALI_SPORTIVI_CON_LUCRO: "commerciale",
  // industriale
  OPIFICI: "industriale",
  OPIFICIO_INDUSTRIALE: "industriale",
  FABBRICATI_COSTRUITI_PER_ESIGENZE_IND: "industriale",
  LABORATORIO_ARTIGIANO: "industriale",
  LABORATORI_ARTI: "industriale",
  MAGAZZINO: "industriale",
  MAGAZZINI_DEPOSITO: "industriale",
  MAGAZZINI_E_DEPOSITO: "industriale",
  DEPOSITO: "industriale",
  FABBRICATI_AGRICOLI: "industriale",
  // terreni
  TERRENO: "terreni",
  LOTTO_EDIFICABILE: "terreni",
};

export const PER_CATEGORIA_LOTTO: Record<string, CategoriaInterna> = {
  IMMOBILE_RESIDENZIALE: "residenziale",
  IMMOBILE_COMMERCIALE: "commerciale",
  IMMOBILE_INDUSTRIALE: "industriale",
  IMPIANTO_SPORTIVO: "commerciale",
};

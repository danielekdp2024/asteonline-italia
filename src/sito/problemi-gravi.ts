/**
 * Problemi gravi segnalati dalla perizia: abuso non sanabile, condono respinto, opere da demolire, ripristino dello
 * stato dei luoghi (Daniele, 21/12/2026).
 *
 * FILE GENERATO dalla regola del servizio (repo asteonline-abbinamento, servizio/problemi_gravi.py): non si modifica a
 * mano. Gli stessi esempi di prova stanno nei due repo (qui test/dati/problemi-gravi.json).
 *
 * Serve solo a decidere, durante l'esportazione, quali aste mostrano la sola descrizione ufficiale del PVP. Il risultato
 * NON esce mai nei file pubblici: lo vieta verificaPubblico.
 */
export type ProblemaGrave = "non_sanabile" | "condono" | "demolizione" | "ripristino";
const ORDINE: ProblemaGrave[] = ["non_sanabile", "condono", "demolizione", "ripristino"];

const RX: Record<ProblemaGrave, RegExp> = {
  non_sanabile: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))non\s+(?:(?:è|e'|sono|risulta(?:no)?|appare|appaiono|sarebbe(?:ro)?|più|ritenut[oaie]|considerat[oaie]|definit[oaie]|indicat[oaie]\s+come)\s+){0,3}(?:sanabil[ei]|condonabil[ei]|regolarizzabil[ei]|legittimabil[ei]|suscettibil[ei]\s+di\s+sanatoria)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))insanabil[ei](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))non\s+(?:è\s+|risulta\s+)?(?:possibile|ammess[ao]|ammissibile|consentit[ao])\s+(?:la\s+|una\s+|alcuna\s+)?(?:sanatoria|sanare|regolarizzazione|regolarizzare)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))impossibilit[àa]\s+di\s+(?:sanare|sanatoria|regolarizzare)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))`, "iu"),
  condono: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:condono|sanatoria|istanza|domanda|richiesta|pratica)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))[^.;:]{0,80}?(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:respint[ao]|rigettat[ao]|negat[ao]|diniegat[ao]|non\s+(?:è\s+stat[ao]\s+|risulta\s+)?accolt[ao]|improcedibil[ei]|bocciat[ao])(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:diniego|rigetto)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))[^.;:]{0,60}?(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:condono|sanatoria|istanza|domanda|concessione|permesso)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))`, "iu"),
  demolizione: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:fabbricat|manufatt|oper[ae]|abus|volum|costruzion|corp[oi](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|ampliament|superfetazion|tettoi|verand|soppalc|struttur|porzion|part[ei](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|locale|locali|box|baracc|capanno|piano|sopraelevazion|immobil|edifici|scal[ae](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|portic|anness|pergol|gazebo|chius|balcon|terrazz)[^.;]{0,90}?(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))da\s+(?:demolire|abbattere)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:va|vanno|andr[àa]|andranno|deve|devono|dovr[àa]|dovranno)\s+(?:essere\s+)?(?:demolit[oaie]|abbattut[oaie])(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:prescriv[\p{L}\p{N}_]+|preved[\p{L}\p{N}_]+|necessari[aoe]|necessit[àa]|obblig[\p{L}\p{N}_]+|ordin[\p{L}\p{N}_]+|ordinanz[\p{L}\p{N}_]+|ingiunzion[\p{L}\p{N}_]+|richied[\p{L}\p{N}_]+|impon[\p{L}\p{N}_]+|dispost[ao]|cost[oi]|spes[ae]|oner[ei]|soggett[oaie]\s+a)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))[^.;]{0,50}?(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))demoli(?:re|zion[ei])(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))demolizion[ei]\s+(?:e\s+[\p{L}\p{N}_]+\s+)?(?:del|dello|dell[ae'’]|delle|degli|dei|di)\s*(?:[\p{L}\p{N}_]+\s+){0,2}(?:fabbricat|manufatt|oper[ae]|abus|volum|costruzion|corp[oi](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|ampliament|superfetazion|tettoi|verand|soppalc|struttur|porzion|part[ei](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|locale|locali|box|baracc|capanno|piano|sopraelevazion|immobil|edifici|scal[ae](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|portic|anness|pergol|gazebo|chius|balcon|terrazz)`, "iu"),
  ripristino: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:rimessa|riduzione|rimession[ei]|messa)\s+in\s+pristino(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))da\s+(?:ridurre|rimettere|riportare)\s+in\s+pristino(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))ripristin[\p{L}\p{N}_]*\s+(?:dello\s+|allo\s+)?(?:stato\s+(?:dei\s+luoghi|legittimo|autorizzato|originario|assentito|precedente|ante|di\s+progetto)|(?:della\s+)?(?:situazione|consistenza|destinazione)\s+(?:originaria|legittima|autorizzata|assentita))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))ripristin[\p{L}\p{N}_]*\s+dei\s+luoghi(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:fabbricat|manufatt|oper[ae]|abus|volum|costruzion|corp[oi](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|ampliament|superfetazion|tettoi|verand|soppalc|struttur|porzion|part[ei](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|locale|locali|box|baracc|capanno|piano|sopraelevazion|immobil|edifici|scal[ae](?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|portic|anness|pergol|gazebo|chius|balcon|terrazz)[\p{L}\p{N}_]*\s+(?:[\p{L}\p{N}_]+\s+){0,2}da\s+rimuovere(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))`, "iu"),
};
/** Frasi in cui la parola c'è ma dice il contrario, o parla d'altro: tolto quel pezzo, la regola deve scattare ancora. */
const RX_NEGA: Record<ProblemaGrave, RegExp | null> = {
  non_sanabile: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:nessun[ao']?|non\s+(?:sono|risultano|vi\s+sono|ci\s+sono|si\s+rilevano|sono\s+stat[ei]\s+rilevat[ei]))(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))[^.;]{0,60}(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))non\s+sanabil[\p{L}\p{N}_]+|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))non\s+(?:(?:è|e'|sono|risulta(?:no)?|appare|appaiono|sarebbe(?:ro)?|più|ritenut[oaie]|considerat[oaie]|definit[oaie]|indicat[oaie]\s+come)\s+){0,3}(?:sanabil[ei]|regolarizzabil[ei])\s+(?:senza|se\s+non|salvo)(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:se|qualora|ove|laddove|nel\s+caso(?:\s+in\s+cui)?|nell['’]ipotesi(?:\s+in\s+cui)?|nell['’]eventualit[àa]\s+(?:in\s+cui|che)|a\s+meno\s+che|salvo\s+che|sempre\s+che|purch[ée])\s+(?:[\p{L}\p{N}_]+\s+){0,3}?non\s+(?:(?:è|e'|sono|risulta(?:no)?|appare|appaiono|sarebbe(?:ro)?|più|ritenut[oaie]|considerat[oaie]|definit[oaie]|indicat[oaie]\s+come)\s+){0,3}(?:sanabil[ei]|condonabil[ei]|regolarizzabil[ei]|legittimabil[ei])(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))`, "giu"),
  condono: null,
  demolizione: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:non\s+risult[\p{L}\p{N}_]+|non\s+(?:è|sono)\s+stat[oaie]\s+(?:emess|notificat|adottat)[\p{L}\p{N}_]+|non\s+(?:vi\s+|ci\s+)?sono|nessun[ao']?|assenza\s+di|priv[oaie]\s+di)\s+(?:alcun[ao']?\s+)?(?:ordin[\p{L}\p{N}_]+|ordinanz[\p{L}\p{N}_]+|ingiunzion[\p{L}\p{N}_]+|provvediment[\p{L}\p{N}_]+)[^.;]{0,40}?demoli[\p{L}\p{N}_]+|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:dopo|a\s+seguito\s+di|a\s+seguito\s+della|in\s+seguito\s+alla|previa|con)\s+(?:la\s+)?demolizion[ei]\s+(?:di\s+un|del\s+precedente|dell[ao'’]\s*(?:precedente|preesistente|vecchi))[\p{L}\p{N}_]*(?:\s+[\p{L}\p{N}_]+){0,2}|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))demolizione\s+e\s+(?:fedele\s+)?ricostruzione(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))senza\s+(?:necessit[àa]\s+di\s+|opere\s+di\s+|bisogno\s+di\s+)?demoli[\p{L}\p{N}_]+|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))non\s+(?:è\s+|sono\s+|risulta\s+)?(?:necessari[ao]|previst[ao]|richiest[ao])\s+(?:la\s+|alcuna\s+)?demoli[\p{L}\p{N}_]+|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))demolizion[ei]\s+(?:del|della|di|dei|delle)\s+(?:un[ao]?\s+)?(?:tramezz[\p{L}\p{N}_]+|paret[\p{L}\p{N}_]+|murat[\p{L}\p{N}_]+\s+divisori[\p{L}\p{N}_]+|mur[oi]\s+divisori[\p{L}\p{N}_]*|divisori[\p{L}\p{N}_]*)`, "giu"),
  ripristino: new RegExp(String.raw`(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:sanatori[\p{L}\p{N}_]+|regolarizzazion[\p{L}\p{N}_]+|pratica\s+[\p{L}\p{N}_ ]{0,40}?)\s+(?:o|oppure|ovvero|o\s+in\s+alternativa|in\s+alternativa)\s+(?:(?:il|la|al|alla|con|di|del|della)\s+)*(?:(?:rimessa|riduzione|messa)\s+in\s+pristino|ripristin[\p{L}\p{N}_]+(?:\s+[\p{L}\p{N}_]+){0,4})|(?:(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_]))(?:(?:rimessa|riduzione|messa)\s+in\s+pristino|ripristin[\p{L}\p{N}_]+(?:\s+[\p{L}\p{N}_]+){0,4}?)\s+(?:o|oppure|ovvero|o\s+in\s+alternativa|in\s+alternativa)\s+(?:(?:la|una|con|di|in)\s+)*sanatori[\p{L}\p{N}_]+`, "giu"),
};
const RX_FRASE = /(?<=[.;!?\n])\s+/u;
const CAMPI = ["conformita_urbanistica_nota", "conformita_catastale_nota", "abusi_nota", "sintesi", "descrizione"] as const;

function testi(sc: Record<string, unknown>): string[] {
  const out: unknown[] = CAMPI.map((k) => sc[k]);
  const costi = sc.costi_regolarizzazione;
  if (Array.isArray(costi)) out.push(...costi.map((v) => (v && typeof v === "object" ? (v as Record<string, unknown>).motivo : null)));
  else out.push(costi);
  out.push(sc.costo_regolarizzazione_motivo);
  return out.filter((t): t is string => typeof t === "string" && t.trim() !== "");
}

/** Le chiavi dei problemi gravi trovati nei testi della perizia, dalla più pesante. Lista vuota = nessuno. */
export function problemiGravi(sc: unknown): ProblemaGrave[] {
  if (!sc || typeof sc !== "object") return [];
  const trovati = new Set<ProblemaGrave>();
  for (const testo of testi(sc as Record<string, unknown>)) {
    for (const frase of testo.split(RX_FRASE)) {
      for (const chiave of ORDINE) {
        if (trovati.has(chiave) || !RX[chiave].test(frase)) continue;
        const nega = RX_NEGA[chiave];
        if (nega) {
          nega.lastIndex = 0;
          if (nega.test(frase) && !RX[chiave].test(frase.replace(nega, " "))) continue;
        }
        trovati.add(chiave);
      }
    }
  }
  const chiavi = ORDINE.filter((k) => trovati.has(k));
  if (chiavi.length === 1 && chiavi[0] === "ripristino" && ripristinoRegolarizzabile(sc as Record<string, unknown>)) return [];
  return chiavi;
}

// Ripristino regolarizzabile (proposta di Daniele del 29/12/2026, da decidere dopo il 7/1/2027): stessa regola del servizio
// (servizio/problemi_gravi.py, `ripristino_regolarizzabile`). Il ripristino NON è un problema grave quando è l'unico problema
// trovato, la perizia lo dice regolarizzabile (o sanabile) e ne indica i costi. Resta grave in tutti gli altri casi.
const RX_REGOLARIZZABILE = /(?<![\p{L}\p{N}_])(?:sanabil[ei]|regolarizzabil[ei])(?![\p{L}\p{N}_])/iu;
const RX_NON_REGOLARIZZABILE =
  /(?<![\p{L}\p{N}_])non\s+(?:[\p{L}\p{N}_]+\s+){0,3}(?:sanabil[ei]|regolarizzabil[ei])(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:insanabil[ei]|in\s+via\s+teorica)(?![\p{L}\p{N}_])/iu;

export function ripristinoRegolarizzabile(sc: Record<string, unknown> | null | undefined): boolean {
  if (!sc || typeof sc !== "object") return false;
  const euro = Number(sc.costo_regolarizzazione_euro);
  const costi = sc.costi_regolarizzazione;
  const conCosti = (Number.isFinite(euro) && euro > 0) || (Array.isArray(costi) ? costi.length > 0 : String(costi ?? "").trim() !== "");
  const note = ["abusi_nota", "conformita_urbanistica_nota", "conformita_catastale_nota"].map((k) => (typeof sc[k] === "string" ? sc[k] : "")).join(" ");
  const tutti = testi(sc).join(" ");
  return conCosti && RX_REGOLARIZZABILE.test(note) && !RX_NON_REGOLARIZZABILE.test(tutti) && !RX.non_sanabile.test(tutti);
}

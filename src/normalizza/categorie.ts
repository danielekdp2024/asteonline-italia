import { BOX, PER_CATEGORIA_LOTTO, PER_TIPOLOGIA, PERTINENZE, type CategoriaInterna } from "../../config/tassonomia.js";

/**
 * Regole, in ordine:
 * 1. tipoLotto MOBILI → beni_mobili; VALORI/CREDITI o AZIENDE → crediti_societa; ALTRO → altro
 * 2. Immobili con sole pertinenze, di cui almeno un box/posto auto → box
 * 3. Prima tipologia "principale" (non pertinenza) con una mappatura nota
 * 4. categoriaLotto del PVP
 * 5. altro
 */
export function categoriaInterna(
  tipoLotto: string | null | undefined,
  categoriaLotto: string | null | undefined,
  tipologie: string[] | null | undefined,
): CategoriaInterna {
  const tl = (tipoLotto ?? "").toUpperCase();
  if (tl === "MOBILI") return "beni_mobili";
  if (tl === "VALORI/CREDITI" || tl === "AZIENDE") return "crediti_societa";
  if (tl && tl !== "IMMOBILI") return "altro";

  const t = (tipologie ?? []).map((x) => x.toUpperCase());
  const principali = t.filter((x) => !PERTINENZE.has(x));
  if (t.length > 0 && principali.length === 0 && t.some((x) => BOX.has(x))) return "box";

  for (const x of principali) {
    const c = PER_TIPOLOGIA[x];
    if (c) return c;
  }
  const daLotto = PER_CATEGORIA_LOTTO[(categoriaLotto ?? "").toUpperCase()];
  return daLotto ?? "altro";
}

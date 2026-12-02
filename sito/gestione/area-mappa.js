// AsteOnline Italia — disegno di un'area sulla mappa (zona di una ricerca), per lo staff e per il cliente.
// Si fa clic sulla mappa per mettere i punti del perimetro; «Chiudi l'area» (o un clic sul primo punto)
// la completa. Il valore è un poligono GeoJSON {"type":"Polygon","coordinates":[[[lon,lat],…]]},
// lo stesso che il database controlla con area_valida() e usa con punto_in_area().
import { h } from "./gestione.js";

const BASE = new URL("../assets/vendor/leaflet/", import.meta.url).href;
let libreria = null;
function caricaLeaflet() {
  if (window.L) return Promise.resolve();
  if (libreria) return libreria;
  const css = h("link", { rel: "stylesheet", href: BASE + "leaflet.css" });
  document.head.append(css);
  libreria = new Promise((ok, ko) => {
    const s = h("script", { src: BASE + "leaflet.js" });
    s.onload = ok;
    s.onerror = () => { libreria = null; ko(new Error("La mappa non si è caricata: controlla la connessione e riprova.")); };
    document.head.append(s);
  });
  return libreria;
}

const MAX_PUNTI = 500;

/**
 * Mette nel contenitore la mappa con i comandi. alCambio(area|null) a ogni modifica.
 * Restituisce { valore(), imposta(area), mostra() } — mostra() va chiamata quando il contenitore
 * diventa visibile (per esempio all'apertura di una finestra), perché la mappa prenda le misure.
 */
export function disegnatore(contenitore, { alCambio = () => {}, centro = [41.9, 12.5], zoom = 10 } = {}) {
  let mappa = null, L = null, strato = null, punti = [], chiusa = false, inDisegno = false;
  const stato = h("p", { class: "aiuto area-stato", "aria-live": "polite" });
  const bDisegna = h("button", { type: "button", class: "btn", onclick: () => inizia() }, "Disegna l'area");
  const bChiudi = h("button", { type: "button", class: "btn btn--primario", onclick: () => chiudi(), hidden: true }, "Chiudi l'area");
  const bIndietro = h("button", { type: "button", class: "btn", onclick: () => { punti.pop(); disegna(); }, hidden: true }, "Togli l'ultimo punto");
  const bCancella = h("button", { type: "button", class: "btn", onclick: () => cancella(), hidden: true }, "Cancella l'area");
  const box = h("div", { class: "area-mappa", role: "application", "aria-label": "Mappa per disegnare l'area di ricerca" });
  contenitore.replaceChildren(h("div", { class: "area-comandi" }, bDisegna, bChiudi, bIndietro, bCancella), stato, box);

  const valore = () => (chiusa && punti.length >= 3
    ? { type: "Polygon", coordinates: [[...punti.map(([la, lo]) => [arrotonda(lo), arrotonda(la)]), [arrotonda(punti[0][1]), arrotonda(punti[0][0])]]] }
    : null);

  function aggiornaComandi() {
    bDisegna.hidden = inDisegno;
    bDisegna.textContent = chiusa ? "Ridisegna l'area" : "Disegna l'area";
    bChiudi.hidden = !inDisegno;
    bChiudi.disabled = punti.length < 3;
    bIndietro.hidden = !inDisegno || !punti.length;
    bCancella.hidden = !chiusa && !inDisegno;
    stato.textContent = inDisegno
      ? (punti.length < 3 ? `Fai clic sulla mappa per mettere i punti del perimetro (almeno 3; finora ${punti.length}).`
        : `${punti.length} punti. Continua, oppure premi «Chiudi l'area» o fai clic sul primo punto.`)
      : chiusa ? `Area disegnata (${punti.length} punti): valgono le aste al suo interno.`
        : "Nessuna area disegnata.";
    box.classList.toggle("in-disegno", inDisegno);
  }

  function disegna() {
    aggiornaComandi();
    if (!mappa) return;
    strato.clearLayers();
    if (!punti.length) return;
    if (chiusa) {
      L.polygon(punti, { color: "#0c2a52", weight: 2, fillOpacity: 0.12 }).addTo(strato);
      return;
    }
    L.polyline(punti, { color: "#0c2a52", weight: 2, dashArray: "6 6" }).addTo(strato);
    punti.forEach((p, i) => {
      const m = L.circleMarker(p, { radius: i === 0 ? 7 : 5, color: "#0c2a52", fillColor: i === 0 ? "#f2b632" : "#fff", fillOpacity: 1, weight: 2 }).addTo(strato);
      if (i === 0) m.on("click", (ev) => { L.DomEvent.stopPropagation(ev); chiudi(); });
    });
  }

  function inizia() {
    punti = []; chiusa = false; inDisegno = true;
    disegna();
    alCambio(null);
    box.focus?.();
  }
  function chiudi() {
    if (punti.length < 3) return;
    chiusa = true; inDisegno = false;
    disegna();
    alCambio(valore());
  }
  function cancella() {
    punti = []; chiusa = false; inDisegno = false;
    disegna();
    alCambio(null);
  }

  async function prepara() {
    if (mappa) return;
    await caricaLeaflet();
    L = window.L;
    mappa = L.map(box, { zoomControl: false, doubleClickZoom: false }).setView(centro, zoom);
    L.control.zoom({ position: "topright", zoomInTitle: "Ingrandisci", zoomOutTitle: "Rimpicciolisci" }).addTo(mappa);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(mappa);
    strato = L.layerGroup().addTo(mappa);
    mappa.on("click", (ev) => {
      if (!inDisegno || punti.length >= MAX_PUNTI) return;
      punti.push([ev.latlng.lat, ev.latlng.lng]);
      disegna();
    });
    disegna();
  }

  async function mostra() {
    try {
      await prepara();
    } catch (e) {
      stato.textContent = e.message;
      return;
    }
    mappa.invalidateSize();
    if (chiusa && punti.length) mappa.fitBounds(punti, { padding: [24, 24], maxZoom: 15 });
  }

  /** Mostra un'area già salvata (o nessuna). */
  function imposta(area) {
    const anello = (area?.geometry ?? area)?.coordinates?.[0];
    punti = Array.isArray(anello) ? anello.map(([lo, la]) => [la, lo]) : [];
    // il GeoJSON ripete il primo punto in fondo: qui no
    if (punti.length > 1 && punti[0][0] === punti.at(-1)[0] && punti[0][1] === punti.at(-1)[1]) punti.pop();
    chiusa = punti.length >= 3; inDisegno = false;
    if (!chiusa) punti = [];
    disegna();
  }

  aggiornaComandi();
  return { valore, imposta, mostra };
}

const arrotonda = (n) => Math.round(n * 1e5) / 1e5;

/** In parole, per l'elenco delle ricerche. */
export const areaInParole = (area) => {
  const n = ((area?.geometry ?? area)?.coordinates?.[0]?.length ?? 1) - 1;
  return n >= 3 ? `area disegnata sulla mappa (${n} punti)` : null;
};

/** "00133, 00169 00118" → ["00133", "00169", "00118"] (senza doppioni). */
export const leggiCap = (testo) => [...new Set(String(testo ?? "").split(/[\s,;]+/).filter(Boolean))];

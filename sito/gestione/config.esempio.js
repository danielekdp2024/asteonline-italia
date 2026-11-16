// Copia questo file in config.js (stessa cartella) e compila i due valori.
// Si trovano nel pannello Supabase → Project Settings → API.
//
// Sono valori PUBBLICI per costruzione: stanno nel browser di chi apre la pagina. Da soli non
// danno accesso a nessun dato: ci pensano le regole RLS del database (migrazione 0006).
// QUI NON VA MAI la chiave segreta (service_role / secret key).
//
// Prima di pubblicare queste pagine la migrazione 0006 deve essere applicata al database.
window.GESTIONE_CONFIG = {
  url: "https://IL-TUO-PROGETTO.supabase.co",
  chiave: "CHIAVE-PUBBLICA (anon / publishable key)",
};

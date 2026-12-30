/* Interruttori della Scheda Analisi (Daniele, 21/12/2026): le pagine promettono solo ciò che il PDF contiene davvero.
   Una voce si accende (true) SOLO quando la funzione è in produzione nel servizio che prepara il PDF:
     costoTotale    il «Costo totale stimato» (imposte e compenso del delegato)
     paginaPerizia  la pagina della perizia accanto ai punti di attenzione
     planimetria    la planimetria dentro il PDF (nella pagina di un'asta la voce esce solo se quell'asta ne ha una)
     storia         la «Storia della vendita» dentro il PDF (la voce «Storia dei ribassi» esce solo se quell'asta ha ribassi in archivio)
     esempio        indirizzo del PDF di esempio approvato, es. 'assets/esempio-scheda-analisi.pdf'; '' = nessun esempio
     soloResidenziale  ACCESO insieme al Dossier (Daniele, 29/12/2026: il Dossier è solo per gli immobili residenziali). Nella
                    pagina di un'asta di un'altra categoria il riquadro del prodotto sparisce e al suo posto resta il
                    pulsante della consulenza; lo stesso controllo sta nel modulo (analizza.php, che legge questa voce) e
                    nel servizio. Per spegnerlo: false qui.
   Nelle pagine: data-se="voce" si vede solo con la voce accesa, data-senza="voce" solo con la voce spenta.
   Senza JavaScript restano nascoste tutte le promesse condizionate (hanno l'attributo hidden). */
(function(){
  var F = { costoTotale: false, paginaPerizia: false, planimetria: false, storia: false, soloResidenziale: true, esempio: '' };
  window.SCHEDA_ANALISI = F;
  function applica(){
    document.querySelectorAll('[data-se]').forEach(function(e){ e.hidden = !F[e.getAttribute('data-se')]; });
    document.querySelectorAll('[data-senza]').forEach(function(e){ e.hidden = !!F[e.getAttribute('data-senza')]; });
    document.querySelectorAll('a[data-se="esempio"]').forEach(function(e){ if (F.esempio) e.href = F.esempio; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applica); else applica();
})();

/* AsteOnline Italia: comportamento del sito.
   15/11/2026: collegato ai dati veri. Il motore notturno scrive dati/indice.json (tutte le aste)
   e dati/aste/{id}.json (una scheda per asta); il sito non tocca mai il database.
   Viste con l'hash: #home · #cerca?zona=…&tipo=…&max=…&camere=…&q=… · #asta/{id}[/consulenza] · i vecchi link #confronto e #asta/{id}/confronto funzionano ancora */
(function(){
  'use strict';
  // logo inline dal <template> (prende il colore della fascia)
  var tpl = document.getElementById('logo-svg');
  document.querySelectorAll('[data-logo]').forEach(function(el){ el.appendChild(tpl.content.cloneNode(true)); });

  var avvio = Date.now(); // per scartare gli invii automatici troppo rapidi
  // ───────────── utilità ─────────────
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function euro(n){ return n == null ? '–' : '€ ' + Math.round(n).toLocaleString('it-IT', { useGrouping: 'always' }); } // «€ 2.167», non «€ 2167»
  function data(s){ return s ? s.slice(8,10) + '/' + s.slice(5,7) + '/' + s.slice(0,4) : ''; }
  function ora(s){ return s && s.length > 10 ? s.slice(11,16) : ''; }
  // Avviso unico (Daniele, 19/12/2026 22:32). Sul sito è solo testo, senza link: il link alla pagina dell'asta sul Portale
  // sta soltanto nella Scheda Analisi (Daniele, 28/12/2026). Nessun'altra citazione di provenienza dei dati.
  function avvertenza(){
    return 'Le informazioni sono elaborate con l\'ausilio dell\'intelligenza artificiale e possono contenere errori. Prima di presentare un\'offerta verifica sempre la documentazione ufficiale dell\'asta sul Portale delle Vendite Pubbliche.';
  }
  function norm(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').replace(' e della ', ' e ').trim(); } // il PVP scrive «Monza e della Brianza»
  var CAT = { residenziale: 'Residenziale', commerciale: 'Commerciale', terreni: 'Terreno', box: 'Box auto', industriale: 'Industriale', altro: 'Altro' };

  // <scadute> (funzioni pure, provate in test/aste-scadute.test.ts)
  // Aste a cui non si può più partecipare (Daniele, 26/12/2026). Il giro che aggiorna i dati è notturno: un'asta il cui
  // termine per le offerte passa durante il giorno sparisce da elenco, ricerca e occasioni all'ora giusta perché si
  // filtra anche qui, a ogni lettura. Le date dei dati sono in ora italiana ("AAAA-MM-GGTHH:MM"): si confrontano con
  // l'ora di Roma, non con quella del computer di chi guarda.
  function adessoRoma(quando){
    var d = quando || new Date(), p = {};
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(d).forEach(function(x){ p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day + 'T' + (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
    } catch (e) { // browser senza fusi orari: ora del computer
      var z = function(n){ return (n < 10 ? '0' : '') + n; };
      return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes());
    }
  }
  // fino a quando si può partecipare: il termine per le offerte; se manca (o è dopo la vendita) la data di vendita.
  // Nell'indice il termine è «term», nella scheda «termine».
  function finePartecipazione(a){
    var t = a.term || a.termine || '', v = a.data || '';
    return t && (!v || t < v) ? t : v;
  }
  function astaScaduta(a, adesso){
    if (a.scaduta) return true; // avviso scritto dal giro notturno al posto della scheda
    var f = finePartecipazione(a);
    return !!f && f <= adesso;
  }
  // indice senza le aste scadute, con i numeri in apertura ricalcolati
  function soloPartecipabili(d, adesso){
    var aste = d.aste.filter(function(a){ return !astaScaduta(a, adesso); });
    if (aste.length === d.aste.length) return d;
    // «questa settimana»: vendite entro 7 giorni (somma sul calendario, come scritto nei dati)
    var tra7 = new Date(Date.parse(adesso + ':00Z') + 7 * 86400000).toISOString().slice(0, 16);
    return { aggiornato: d.aggiornato, aste: aste,
      numeri: { attive: aste.length, nuoveOggi: d.numeri.nuoveOggi, settimana: aste.filter(function(a){ return a.data <= tra7; }).length } };
  }
  // aste simili ancora aperte: stessa categoria; prima lo stesso comune, poi la provincia, poi la regione; al massimo 3
  function asteSimili(a, aste){
    var n = function(s){ return String(s || '').toLowerCase().trim(); };
    return aste.map(function(b){
      if (String(b.id) === String(a.id) || b.cat !== a.cat) return null;
      var g = a.pr && b.pr === a.pr && a.com && n(b.com) === n(a.com) ? 0 : a.pr && b.pr === a.pr ? 1 : a.reg && n(b.reg) === n(a.reg) ? 2 : 3;
      return g < 3 ? { g: g, a: b } : null;
    }).filter(Boolean).sort(function(x, y){ return x.g - y.g || x.a.data.localeCompare(y.a.data); }).slice(0, 3).map(function(x){ return x.a; });
  }
  // testo per chi apre il link diretto di un'asta chiusa (a = scheda o avviso; null = asta non più tra i dati)
  function testoChiusa(a){
    if (!a) return 'Questa asta non è più tra quelle in programma: il termine per partecipare è passato, oppure la vendita è stata rinviata o annullata.';
    var f = finePartecipazione(a), g = f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : '', o = f.length > 10 ? f.slice(11, 16) : '';
    if (!g) return 'A questa asta non si può più partecipare.';
    if ((a.term || a.termine) === f) return 'Il termine per presentare le offerte è scaduto il ' + g + (o ? ' alle ' + o : '') + ': a questa asta non si può più partecipare.';
    return 'La vendita era fissata per il ' + g + (o ? ' alle ' + o : '') + ': a questa asta non si può più partecipare.';
  }
  // termine sbagliato alla fonte (precedente alla pubblicazione dell'annuncio; nella scheda «termVer»): non si mostra,
  // al suo posto il rimando al Portale (Daniele, 26/12/2026), solo come testo: nessun link sul sito (Daniele, 28/12/2026)
  function termineDaVerificare(){
    return 'Termine da verificare sul Portale delle Vendite Pubbliche';
  }
  // </scadute>

  var dati = null;
  function carica(){
    if (!dati) dati = fetch('dati/indice.json', { cache: 'no-cache' }).then(function(r){
      if (!r.ok) throw new Error('indice ' + r.status);
      return r.json();
    });
    return dati.then(function(d){ return soloPartecipabili(d, adessoRoma()); });
  }

  // ───────────── card d'asta ─────────────
  var CASA = '<svg aria-hidden="true"><use href="#casa"/></svg>';
  // <galleria> (funzione pura, provata in test/galleria.test.ts)
  // a.foto = foto ONLINE dell'asta (0 finché non sono caricate sul sito): niente immagini né link «Altre foto» verso file che non ci sono
  function galleria(a, casa) {
    var n = Math.max(0, Number(a.foto) || 0), g = '';
    if (!n) return '<div class="grande">' + casa + '</div><div class="senza-foto">Foto non disponibili</div>';
    // le foto si aprono nella galleria dentro la pagina (data-foto = numero della foto); il link resta per chi non ha JavaScript
    for (var i = 1; i <= Math.min(n, 4); i++) g += '<a class="' + (i === 1 ? 'grande' : '') + '" href="dati/foto/' + a.id + '/' + i + '.webp" data-foto="' + i + '" aria-label="Apri la foto ' + i + ' di ' + n + '">' + casa + '<img src="dati/foto/' + a.id + '/' + i + '.webp" alt="" loading="' + (i === 1 ? 'eager' : 'lazy') + '" onerror="this.remove()"></a>';
    if (n > 4) g += '<a class="tutte" href="dati/foto/' + a.id + '/5.webp" data-foto="5">Altre foto (' + (n - 4) + ')</a>';
    return g;
  }
  // </galleria>
  // Occupazione e conformità stanno solo nella Scheda Analisi (Daniele, 21/12/2026).
  // I punti di attenzione sono solo nella Scheda Analisi, numero compreso (Daniele, 21/12/2026): nei dati del sito non c'è
  // niente che li riguardi, e le voci qui sotto sono uguali per tutte le aste (cambiano solo con categoria e interruttori).
  // <punti> (funzioni pure, provate in test/sito-pagine-scheda-analisi.test.ts)
  // le voci dipendono dagli interruttori di funzioni-scheda.js: una voce non promette ciò che il PDF non contiene
  function planimetriaInScheda(f, a){ return !!(f && f.planimetria && a && a.plan === true); }
  function storiaInScheda(f, a){ return !!(f && f.storia && a && a.storia === true); }
  // Solo per gli immobili residenziali (Daniele, 29/12/2026): PREPARATO E SPENTO, voce «soloResidenziale» di funzioni-scheda.js.
  // Con la voce accesa, per le altre categorie non c'è il riquadro della Scheda: al suo posto il pulsante della consulenza.
  function schedaPerAsta(f, a){ return !(f && f.soloResidenziale && a && a.cat !== 'residenziale'); }
  // il confronto con la zona nel PDF c'è solo per le abitazioni
  function zonaInScheda(a){ return !!(a && a.cat === 'residenziale'); }
  // L'elenco del riquadro «Che cosa puoi ottenere acquistando il …» (Daniele, 29/12/2026): solo ciò che il PDF contiene
  // davvero. È l'unico rimando al prodotto a pagamento dentro la pagina dell'asta. Imposte (costoTotale) e planimetria
  // non si promettono finché non ci sono: escono solo con il loro interruttore acceso (funzioni-scheda.js).
  function vociScheda(f, a){
    var v = ['La perizia spiegata in parole semplici, con le pagine',
      'Abusi, difformità e situazione urbanistica',
      'Chi occupa la casa e che cosa comporta',
      'Costi indicati nei documenti'];
    if (f && f.costoTotale) v.push('Quanto ti costa davvero: il costo totale stimato dell\'operazione');
    v.push('Come si partecipa, passo per passo, con date e cauzione');
    v.push('Differenza tra prezzo base e offerta minima');
    v.push('Domande per il custode o il delegato');
    v.push('Lista da stampare per il sopralluogo');
    if (planimetriaInScheda(f, a)) v.push('Planimetria');
    v.push('Link diretto all\'asta sul Portale delle Vendite Pubbliche');
    return v;
  }
  // prezzo base (Daniele, 21/12/2026): se coincide con l'offerta minima non si dice che si può offrire meno
  function notaPrezzoBase(a){
    var t = 'Prezzo base: il riferimento fissato dal tribunale.';
    return a && a.base && a.off && Math.abs(a.base - a.off) >= 1 ? t + ' Puoi offrire anche meno, fino all\'offerta minima.' : t;
  }
  var LEGGI_PERIZIA = 'Prima di offrire leggi la perizia: può segnalare abusi, occupazione o spese a tuo carico.';
  // </punti>
  // <card> (provate in test/sito-card-prezzi.test.ts)
  function flag(a){ return a.fl === 'nuova' ? '<span class="flag">Nuova</span>' : a.fl === 'scadenza' ? '<span class="flag ribasso">In scadenza</span>' : ''; }
  // prezzi: il blocco dei prezzi della card (un testo HTML); se manca è quello di sempre (offerta minima e, sotto, valore
  // di stima). Qualsiasi altra cosa NON è un blocco dei prezzi: la funzione passata per nome a map riceve anche la posizione
  // nell'elenco, e dalla seconda card in poi al posto dell'offerta minima usciva «1», «2»… (28/12/2026). Per un elenco
  // di card si usa carte(lista).
  function card(a, prezzi){
    var foto = a.foto ? '<img src="dati/foto/' + a.id + '/1-p.webp" alt="" loading="lazy" onerror="this.remove()">' : '';
    var meta = ['Vendita ' + data(a.data), a.trib ? 'Tribunale di ' + esc(a.trib) : '', a.rge ? 'RGE ' + esc(a.rge) : ''].filter(Boolean).join(' · ');
    var extra = [a.mq ? a.mq + ' m²' : '', a.cam ? a.cam + (a.cam === 1 ? ' camera' : ' camere') : ''].filter(Boolean).join(' · ');
    return '<article class="asta card">' +
      '<div class="foto">' + CASA + foto + flag(a) + '</div>' +
      '<div class="corpo">' +
        (typeof prezzi === 'string' && prezzi ? prezzi : '<div class="prezzi"><span class="etq">Offerta minima</span><strong>' + euro(a.off) + '</strong><span class="base">' + (a.stima ? 'Valore di stima ' + euro(a.stima) : '') + '</span></div>') +
        '<h3 class="titolo-asta">' + esc(a.tip) + ' · ' + esc(a.com || a.prov || '') + (extra ? ' <span class="extra">· ' + extra + '</span>' : '') + '</h3>' +
        '<div class="meta">' + meta + '</div>' +
        '<div class="azioni"><a class="btn btn--secondary" href="#asta/' + a.id + '">Vedi l\'asta</a><a class="link" href="#asta/' + a.id + '/consulenza">Richiedi consulenza</a></div>' +
      '</div></article>';
  }
  // le card di un elenco di aste, ognuna con i suoi prezzi di sempre
  function carte(lista){ return lista.map(function(a){ return card(a); }).join(''); }
  // </card>

  // ───────────── pagina della singola asta ─────────────
  // <pagina> (funzioni pure, provate in test/sito-pagina-asta.test.ts)
  // Riquadro «Informazioni gratuite» (Daniele, 28/12/2026): tre dati in evidenza, poi gli altri. Un dato che manca non
  // si mostra, e nessuno è scritto due volte: titolo, comune, categoria e modalità stanno nell'intestazione e non tornano qui.
  // giorni di calendario da oggi (ora di Roma) alla data: «oggi», «domani», «tra N giorni»; '' se manca o è passata
  function traGiorni(s, adesso){
    if (!s || !adesso) return '';
    var g = function(x){ return Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10)); };
    var n = Math.round((g(s) - g(adesso)) / 86400000);
    return isNaN(n) || n < 0 ? '' : n === 0 ? 'oggi' : n === 1 ? 'domani' : 'tra ' + n + ' giorni';
  }
  // sconto dell'offerta minima sul valore di stima, per difetto come nelle card dei ribassi; 0 = niente da dire
  function scontoStima(a){ return a.stima > 0 && a.off > 0 && a.off < a.stima ? Math.floor((1 - a.off / a.stima) * 100 + 1e-9) : 0; }
  // il PVP scrive «LOTTO UNICO», «Lotto 2», «3»: accanto all'etichetta «Lotto» resta solo «Unico», «2», «3»
  function lottoTesto(l){
    var t = String(l == null ? '' : l).trim(), s = t.replace(/^lotto\b[\s.:n°]*/i, '').trim() || t;
    return /^[A-ZÀ-Ý\s]+$/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
  }
  // i tre dati in evidenza. k: quale dato; v: valore; n: riga piccola sotto; html: il valore è già HTML (solo il termine da verificare)
  function inEvidenza(a, adesso){
    var v = [], sotto = function(s){ return [ora(s) ? 'ore ' + ora(s) : '', traGiorni(s, adesso)].filter(Boolean).join(' · '); };
    if (a.off > 0) v.push({ k: 'off', e: 'Offerta minima', v: euro(a.off), n: '' });
    if (a.data) v.push({ k: 'data', e: 'Data di vendita', v: data(a.data), n: sotto(a.data) });
    if (a.termine) v.push({ k: 'termine', e: 'Termine offerte', v: data(a.termine), n: sotto(a.termine) });
    else if (a.termVer) v.push({ k: 'verifica', e: 'Termine offerte', v: termineDaVerificare(a.id), n: '', html: true });
    return v;
  }
  // gli altri dati, nell'ordine deciso: [etichetta, valore, riga piccola]. In coda quelli che la pagina mostrava già.
  function altriDati(a){
    var s = scontoStima(a), maiuscola = function(t){ t = String(t); return t.charAt(0).toUpperCase() + t.slice(1); };
    return [
      a.base > 0 ? ['Prezzo base', euro(a.base)] : null,
      a.stima > 0 ? ['Valore di stima', euro(a.stima), s ? 'offerta minima −' + s + '%' : ''] : null,
      a.rialzo > 0 ? ['Rilancio minimo', euro(a.rialzo)] : null,
      a.mq ? ['Superficie', a.mq + ' m²' + (a.mqTipo ? ' ' + a.mqTipo : '')] : null,
      a.cam ? ['Camere', String(a.cam)] : a.vani ? ['Vani', String(a.vani).replace('.', ',')] : null,
      a.bagni ? ['Bagni', String(a.bagni)] : null,
      a.trib ? ['Tribunale', a.trib] : null,
      a.rge ? ['Procedura', 'RGE ' + a.rge] : null,
      a.lotto ? ['Lotto', lottoTesto(a.lotto)] : null,
      a.piano ? ['Piano', a.piano + (a.pianiEd ? ' su ' + a.pianiEd : '') + (a.asc === true ? ' · ascensore' : a.asc === false ? ' · senza ascensore' : '')] : null,
      a.risc ? ['Riscaldamento', maiuscola(a.risc)] : null,
      a.kw && a.kw.length ? ['Dotazioni', a.kw.slice(0, 5).join(', ')] : null,
      a.stato ? ['Stato dell\'immobile', maiuscola(a.stato)] : null,
      a.anno ? ['Anno di costruzione', String(a.anno)] : null,
      a.ape ? ['Classe energetica', a.ape] : null,
      a.unita > 1 ? ['Unità nel lotto', String(a.unita)] : null
    ].filter(Boolean);
  }
  // </pagina>

  // ───────────── numeri in apertura ─────────────
  carica().then(function(d){
    $('n-attive').textContent = d.numeri.attive.toLocaleString('it-IT');
    $('n-nuove').textContent = d.numeri.nuoveOggi.toLocaleString('it-IT');
    $('n-settimana').textContent = d.numeri.settimana.toLocaleString('it-IT');
  }).catch(function(){});

  // ───────────── i maggiori ribassi rispetto alla perizia (Daniele, 21/12/2026) ─────────────
  // Un solo criterio: il ribasso percentuale tra valore di stima e offerta minima, dal più alto. Parte sempre vuota: la zona la
  // sceglie il visitatore e non si salva da nessuna parte. Il prezzo base qui non compare.
  var PROV = ["Agrigento","Alessandria","Ancona","Aosta","Arezzo","Ascoli Piceno","Asti","Avellino","Bari","Barletta-Andria-Trani","Belluno","Benevento","Bergamo","Biella","Bologna","Bolzano","Brescia","Brindisi","Cagliari","Caltanissetta","Campobasso","Caserta","Catania","Catanzaro","Chieti","Como","Cosenza","Cremona","Crotone","Cuneo","Enna","Fermo","Ferrara","Firenze","Foggia","Forlì-Cesena","Frosinone","Genova","Gorizia","Grosseto","Imperia","Isernia","L'Aquila","La Spezia","Latina","Lecce","Lecco","Livorno","Lodi","Lucca","Macerata","Mantova","Massa-Carrara","Matera","Messina","Milano","Modena","Monza e Brianza","Napoli","Novara","Nuoro","Oristano","Padova","Palermo","Parma","Pavia","Perugia","Pesaro e Urbino","Pescara","Piacenza","Pisa","Pistoia","Pordenone","Potenza","Prato","Ragusa","Ravenna","Reggio Calabria","Reggio Emilia","Rieti","Rimini","Roma","Rovigo","Salerno","Sassari","Savona","Siena","Siracusa","Sondrio","Sud Sardegna","Taranto","Teramo","Terni","Torino","Trapani","Trento","Treviso","Trieste","Udine","Varese","Venezia","Verbano-Cusio-Ossola","Vercelli","Verona","Vibo Valentia","Vicenza","Viterbo"];
  var fProv = $('f-prov'), fCom = $('f-com');
  PROV.forEach(function(p){ var o = document.createElement('option'); o.value = p; o.textContent = p; fProv.appendChild(o); });
  // nessuna scelta ricordata: via quelle che il browser ripropone da solo e ogni vecchia scelta salvata
  try { ['aoi-prov', 'aoi-provincia', 'aoi-comune', 'aoi-zona'].forEach(function(k){ localStorage.removeItem(k); sessionStorage.removeItem(k); }); } catch(e) {}
  // <ribassi>
  var RIB_MAX = 12;
  function ribasso(a){ return 1 - a.off / a.stima; }
  // La percentuale che si legge sulla card: intera, per difetto (mai uno sconto più alto di quello vero). La piccola
  // aggiunta evita che un 57% esatto diventi 56 per un arrotondamento del calcolo.
  function pctRibasso(a){ return Math.floor(ribasso(a) * 100 + 1e-9); }
  // entrambi i valori, offerta minima sotto la stima, termine per le offerte non scaduto; e «rib», che l'esportazione mette
  // solo alle aste senza segnali di dato sbagliato (quota con la stima dell'intero, lotto non confermato, importi letti male)
  // e con un ribasso non superiore al 60% della stima (tetto deciso il 22/12/2026: sta nell'esportazione, src/sito/ribassi.ts)
  function conRibasso(a, adesso){ return a.rib === true && a.stima > 0 && a.off > 0 && a.off < a.stima && !!a.term && new Date(a.term).getTime() > adesso; }
  function maggioriRibassi(aste, prov, com, adesso){
    var p = norm(prov), c = norm(com);
    if (!p) return [];
    return aste.filter(function(a){ return conRibasso(a, adesso) && norm(a.prov) === p && (!c || norm(a.com) === c); })
      // Ordine (Daniele, 22/12/2026): per la percentuale intera che si legge sulla card, dalla più alta; a parità, per data
      // della vendita, dalla più vicina. Molte aste hanno lo stesso ribasso (57,8%): i millesimi non devono decidere.
      .sort(function(a, b){ return pctRibasso(b) - pctRibasso(a) || a.data.localeCompare(b.data) || a.id - b.id; }).slice(0, RIB_MAX);
  }
  function prezziRibasso(a){
    var pct = pctRibasso(a);
    return '<div class="prezzi prezzi--rib"><span class="base">Valore di stima ' + euro(a.stima) + '</span>' +
      '<span class="etq">Offerta minima</span><strong>' + euro(a.off) + '</strong>' +
      '<span class="sconto"><b>' + (pct < 1 ? 'meno dell\'1%' : '−' + pct + '%') + '</b> rispetto alla stima · ' + euro(a.stima - a.off) + ' in meno</span></div>';
  }
  function comuniDi(aste, prov){
    var p = norm(prov), visti = {};
    aste.forEach(function(a){ if (a.com && norm(a.prov) === p) visti[norm(a.com)] = a.com; });
    return Object.keys(visti).sort().map(function(k){ return visti[k]; });
  }
  // </ribassi>
  function mostraRibassi(){
    var prov = fProv.value;
    if (!prov) { $('rib-carte').innerHTML = ''; return; }
    carica().then(function(d){
      if (fProv.value !== prov) return;
      var scelte = maggioriRibassi(d.aste, prov, fCom.value, Date.now());
      $('rib-carte').innerHTML = scelte.length ? scelte.map(function(a){ return card(a, prezziRibasso(a)); }).join('') :
        '<div class="vuoto box"><p>Nessuna asta con questi dati nella zona scelta. Prova con la provincia o <a href="#cerca">usa la ricerca</a>.</p></div>';
    }).catch(function(){ $('rib-carte').innerHTML = '<p class="muted">Le aste non sono disponibili in questo momento. Riprova tra poco.</p>'; });
  }
  function azzeraRibassi(){
    fProv.value = ''; fCom.innerHTML = '<option value="">Tutti i comuni</option>'; fCom.disabled = true; $('rib-carte').innerHTML = '';
  }
  fProv.addEventListener('change', function(){
    var prov = fProv.value;
    fCom.innerHTML = '<option value="">Tutti i comuni</option>'; fCom.disabled = true;
    mostraRibassi();
    if (!prov) return;
    carica().then(function(d){
      if (fProv.value !== prov) return;
      comuniDi(d.aste, prov).forEach(function(c){ var o = document.createElement('option'); o.value = c; o.textContent = c; fCom.appendChild(o); });
      fCom.disabled = false;
    }).catch(function(){});
  });
  fCom.addEventListener('change', mostraRibassi);
  azzeraRibassi();
  // tornando indietro il browser può riproporre la scelta di prima: si riparte vuoti
  window.addEventListener('pageshow', azzeraRibassi);

  // ───────────── menu a scomparsa ─────────────
  var burger = $('burger'), menu = $('menu');
  function chiudiMenu(){ menu.classList.remove('aperto'); burger.setAttribute('aria-expanded', 'false'); }
  burger.addEventListener('click', function(){
    var aperto = !menu.classList.contains('aperto');
    menu.classList.toggle('aperto', aperto);
    burger.setAttribute('aria-expanded', aperto ? 'true' : 'false');
  });
  menu.querySelectorAll('a').forEach(function(a){ a.addEventListener('click', chiudiMenu); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && menu.classList.contains('aperto')) { chiudiMenu(); burger.focus(); } });

  // ───────────── tema Chiaro / Scuro (nomi interni: data-day = chiaro, data-night = scuro) ─────────────
  var notte = false;
  try { notte = localStorage.getItem('aoi-tema') === 'notte'; } catch(e) {}
  function applica(){
    document.querySelectorAll('[data-day]').forEach(function(el){
      ['t-blu','t-notte','t-bianco','t-perla'].forEach(function(c){ el.classList.remove(c); });
      el.classList.add('t-' + el.getAttribute(notte ? 'data-night' : 'data-day'));
    });
    document.body.classList.toggle('scuro', notte);
    document.body.style.background = notte ? '#071A33' : '#FFFFFF';
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', '#0C2A52');
    $('tema').setAttribute('aria-label', notte ? 'Passa allo sfondo chiaro' : 'Passa allo sfondo scuro');
    $('ico-luna').hidden = notte;
    $('ico-sole').hidden = !notte;
  }
  $('tema').addEventListener('click', function(){
    notte = !notte; applica();
    try { localStorage.setItem('aoi-tema', notte ? 'notte' : 'giorno'); } catch(e) {}
  });
  applica();

  // ───────────── ricerca a parole (senza AI: regole semplici) ─────────────
  var NUMERI = { un: 1, una: 1, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6 };
  var ALIAS = { tuscia: 'viterbo', ciociaria: 'frosinone', sabina: 'rieti', 'agro pontino': 'latina', capitale: 'roma' };
  var PAROLE = ['giardino', 'terrazzo', 'balcone', 'cantina', 'piscina', 'mansarda', 'attico', 'posto auto'];
  function capisci(testo, aste){
    var t = ' ' + norm(testo).replace(/[,;:!?()«»"]/g, ' ').replace(/\s+/g, ' ') + ' ', p = {}, m;
    // offerta
    if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*(mila|k)\b/))) p.max = Math.round(parseFloat(m[1].replace(',', '.')) * 1000);
    else if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*milion/))) p.max = Math.round(parseFloat(m[1].replace(',', '.')) * 1e6);
    else if ((m = t.match(/(\d{1,3}(?:\.\d{3})+|\d{5,})\s*(?:€|euro)?/))) p.max = parseInt(m[1].replace(/\./g, ''), 10);
    // camere
    if ((m = t.match(/\b(\d|un|una|uno|due|tre|quattro|cinque|sei)\s+(?:camer|stanz)/))) p.camere = NUMERI[m[1]] || parseInt(m[1], 10);
    else if (/trilocal/.test(t)) p.camere = 2;
    else if (/quadrilocal|pentalocal/.test(t)) p.camere = 3;
    else if (/bilocal|monolocal/.test(t)) p.camere = /bilocal/.test(t) ? 1 : null;
    // tipologia
    if (/\b(box|garage|posto auto|posti auto)\b/.test(t) && !/\bcon (il |un )?(box|garage|posto auto)/.test(t)) p.tipo = 'box';
    else if (/\b(negozi|negozio|ufficio|uffici|locale commerciale|commerciale)\b/.test(t)) p.tipo = 'commerciale';
    else if (/\bterren/.test(t)) p.tipo = 'terreni';
    else if (/\b(cas[ae]|casett|casal|rustic|appartament|vill[aeio]|villett|bilocal|trilocal|quadrilocal|monolocal|attic|mansard|abitazion|camer|stanz|indipendent)/.test(t)) p.tipo = 'residenziale';
    // pertinenze (il filtro «libero» non c'è più: l'occupazione sta nella Scheda Analisi)
    var kw = PAROLE.filter(function(k){ return t.indexOf(' ' + k) >= 0 || (k === 'giardino' && /giardin/.test(t)) || (k === 'terrazzo' && /terrazz/.test(t)); });
    if (/\bcon (il |un )?(box|garage)\b/.test(t)) kw.push('box');
    if (kw.length) p.kw = kw.join(',');
    // zona: il nome di luogo più lungo che compare nel testo
    Object.keys(ALIAS).forEach(function(a){ if (t.indexOf(' ' + a + ' ') >= 0) p.zona = ALIAS[a]; });
    if (!p.zona) {
      var luoghi = {};
      aste.forEach(function(a){ if (a.com) luoghi[norm(a.com)] = 1; if (a.prov) luoghi[norm(a.prov)] = 1; });
      PROV.forEach(function(x){ luoghi[norm(x)] = 1; });
      Object.keys(luoghi).sort(function(a, b){ return b.length - a.length; }).some(function(l){
        if (l.length > 2 && t.indexOf(' ' + l + ' ') >= 0) { p.zona = l; return true; }
        return false;
      });
    }
    return p;
  }

  function filtra(aste, p){
    var z = norm(p.zona), kw = p.kw ? p.kw.split(',') : [];
    // zona scelta dall'elenco dei comuni: comune esatto (con la sigla, per gli omonimi), tutta la provincia o la regione
    var amb = p.ambito === 'comune' && p.pr ? 'comune' : p.ambito === 'provincia' && p.pr ? 'provincia' : p.ambito === 'regione' ? 'regione' : '';
    var rge = p.rge ? p.rge.replace(/\s/g, '') : '', trib = norm(p.trib), lotto = norm(p.lotto), ids = p.ids ? p.ids.split(',') : null;
    return aste.filter(function(a){
      if (amb === 'comune') { if (a.pr !== p.pr || norm(a.com) !== z) return false; }
      else if (amb === 'provincia') { if (a.pr !== p.pr) return false; }
      else if (amb === 'regione') { if (norm(a.reg) !== z) return false; }
      else if (z && !(norm(a.com) === z || norm(a.prov) === z || norm(a.reg) === z || (a.pr && a.pr.toLowerCase() === z) || norm(a.com).indexOf(z) === 0)) return false;
      if (p.tipo && a.cat !== p.tipo) return false;
      if (p.max && !(a.off && a.off <= +p.max)) return false;
      if (p.camere && !(a.cam >= +p.camere)) return false;
      if (kw.length && !kw.every(function(k){ return a.kw.indexOf(k) >= 0; })) return false;
      if (ids && ids.indexOf(String(a.id)) < 0) return false;
      if (rge && (a.rge || '').replace(/\s/g, '') !== rge) return false;
      if (trib && norm(a.trib).indexOf(trib) !== 0) return false;
      if (lotto && norm(a.lotto).replace(/^lotto\s*/, '') !== lotto.replace(/^lotto\s*/, '')) return false;
      return true;
    });
  }

  // ───────────── campo Zona: completamento automatico dai comuni italiani (Daniele, 10/12) ─────────────
  // assets/comuni.json (anagrafica ISTAT del PVP): { p: { VT: [provincia, regione] }, c: [[comune, sigla, capoluogo]] }.
  // Dalla 2ª lettera un menu con al massimo 8 voci; per un capoluogo due voci: «Viterbo — solo il comune» e
  // «Provincia di Viterbo — tutti i comuni». Si può scrivere anche «provincia di …» o la sigla («VT»). Il filtro si applica
  // solo dopo una scelta dal menu: testo non riconosciuto → «Scegli un comune dall'elenco».
  var MAX_VOCI = 8, comuniP = null;
  function chiaveZ(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ''); }
  function sig(pr){ return pr === '-' ? 'SU' : pr; } // il PVP scrive «-» per il Sud Sardegna
  function caricaComuni(){
    return comuniP || (comuniP = fetch('assets/comuni.json').then(function(r){ if (!r.ok) throw new Error('comuni'); return r.json(); }).then(function(d){
      var com = d.c.map(function(c){ return { t: 'comune', nome: c[0], pr: c[1], cap: !!c[2], k: chiaveZ(c[0]) }; });
      var prov = Object.keys(d.p).map(function(s){ return { t: 'provincia', nome: d.p[s][0], pr: s, k: chiaveZ(d.p[s][0]), ks: chiaveZ(sig(s)) }; });
      var reg = {}; Object.keys(d.p).forEach(function(s){ reg[d.p[s][1]] = 1; });
      return { trib: (d.t || []).map(function(t){ return { nome: t, k: chiaveZ(t) }; }), com: com, prov: prov, perSigla: prov.reduce(function(m, x){ m[x.pr] = x; return m; }, {}),
               reg: Object.keys(reg).map(function(n){ return { t: 'regione', nome: n, k: chiaveZ(n) }; }) };
    }).catch(function(e){ comuniP = null; throw e; }));
  }
  function cercaZona(q, d){
    var k = chiaveZ(q), soloProv = false;
    if (k.indexOf('provinciadi') === 0) { k = k.slice(11); soloProv = true; }
    else if (k.indexOf('provincia') === 0 && k.length <= 9) { k = ''; soloProv = true; }
    if (k.length < 2 && !(soloProv && k.length)) return [];
    var out = [], visti = {};
    function metti(x){ var id = x.t + '|' + (x.pr || '') + '|' + x.nome; if (!visti[id] && out.length < MAX_VOCI) { visti[id] = 1; out.push(x); } }
    // sigla in maiuscolo («VT»): la provincia per prima; in minuscolo («vi») solo se c'è posto
    var perSigla = !soloProv && k.length === 2 ? d.prov.filter(function(p){ return p.ks === k; }) : [];
    if (/^[A-Z]{2}$/.test(String(q).trim())) perSigla.forEach(metti);
    var provInizio = d.prov.filter(function(p){ return p.k.indexOf(k) === 0; });
    if (soloProv) { provInizio.forEach(metti); return out; }
    var inizio = [], dentro = [];
    d.com.forEach(function(c){ var i = c.k.indexOf(k); if (i === 0) inizio.push(c); else if (i > 0) dentro.push(c); });
    var ord = function(a, b){ return (b.cap - a.cap) || (a.k.length - b.k.length) || a.nome.localeCompare(b.nome, 'it'); };
    inizio.sort(ord); dentro.sort(ord);
    var conProv = function(c){ metti(c); if (c.cap) metti(d.perSigla[c.pr]); }; // capoluogo: subito dopo, la sua provincia
    inizio.forEach(conProv);
    provInizio.forEach(metti);
    d.reg.forEach(function(r){ if (r.k.indexOf(k) === 0) metti(r); });
    dentro.forEach(conProv);
    perSigla.forEach(metti);
    return out;
  }
  function etichetta(x){
    if (x.t === 'provincia') return 'Provincia di ' + x.nome + ' — tutti i comuni';
    if (x.t === 'regione') return x.nome + ' — tutta la regione';
    return x.cap ? x.nome + ' — solo il comune' : x.nome + ' (' + sig(x.pr) + ')';
  }
  function zonaTesto(p){ // testo nel campo dopo la scelta (e nel riepilogo dei criteri)
    if (p.ambito === 'provincia') return 'Provincia di ' + p.zona;
    if (p.ambito === 'comune' && p.pr) return p.zona + ' (' + sig(p.pr) + ')';
    return (p.zona || '').replace(/(^|[\s'’-])(\S)/g, function(m, a, b){ return a + b.toUpperCase(); }); // zona da testo libero («roma» → «Roma»)
  }
  function zonaImposta(inp, p){
    inp.value = p.zona ? zonaTesto(p) : '';
    inp._scelta = p.zona ? { zona: p.zona, pr: p.pr || '', ambito: p.ambito || '', testo: inp.value } : null;
    var e = $(inp.id + '-err'); if (e) e.hidden = true;
  }
  // false = testo scritto ma non scelto dall'elenco (mostra il messaggio); {} = nessuna zona
  function zonaLeggi(inp){
    var v = inp.value.trim(), e = $(inp.id + '-err');
    if (!v) { inp._scelta = null; return {}; }
    if (inp._scelta && inp._scelta.testo === v) { if (e) e.hidden = true; return { zona: inp._scelta.zona, pr: inp._scelta.pr, ambito: inp._scelta.ambito }; }
    if (e) { e.textContent = 'Scegli un comune dall\'elenco'; e.hidden = false; }
    inp.setAttribute('aria-invalid', 'true');
    return false;
  }
  // cfg (facoltativo): { cerca(q, d) → voci, etichetta(voce), scegli(voce), nome } per usare lo stesso menu su altri campi
  function comboZona(inp, dopoScelta, cfg){
    cfg = cfg || {};
    var cercaV = cfg.cerca || cercaZona, etichettaV = cfg.etichetta || etichetta;
    var lista = document.createElement('ul'), voci = [], attiva = -1, n = inp.id;
    lista.className = 'zona-lista'; lista.id = n + '-lista'; lista.setAttribute('role', 'listbox'); lista.hidden = true;
    lista.setAttribute('aria-label', cfg.nome || 'Comuni e province');
    inp.insertAdjacentElement('afterend', lista);
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false');
    inp.setAttribute('aria-controls', lista.id); inp.setAttribute('autocomplete', 'off');
    var err = $(n + '-err'); if (err) inp.setAttribute('aria-describedby', err.id);
    function chiudi(){ lista.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); attiva = -1; }
    function evidenzia(i){
      attiva = i;
      [].forEach.call(lista.children, function(li, j){ li.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
      if (i >= 0) { inp.setAttribute('aria-activedescendant', n + '-v' + i); lista.children[i].scrollIntoView({ block: 'nearest' }); }
      else inp.removeAttribute('aria-activedescendant');
    }
    function scegli(i){
      var x = voci[i]; if (!x) return;
      if (cfg.scegli) { cfg.scegli(x); chiudi(); if (dopoScelta) dopoScelta(); return; }
      var p = { zona: x.nome, pr: x.t === 'regione' ? '' : x.pr, ambito: x.t };
      zonaImposta(inp, p); inp.removeAttribute('aria-invalid'); chiudi();
      if (dopoScelta) dopoScelta();
    }
    function disegna(){
      var q = inp.value;
      caricaComuni().then(function(d){
        if (inp.value !== q) return;
        voci = cercaV(q, d);
        lista.innerHTML = voci.map(function(x, i){ return '<li role="option" id="' + n + '-v' + i + '" aria-selected="false">' + esc(etichettaV(x)) + '</li>'; }).join('');
        if (!voci.length) { chiudi(); return; }
        lista.style.top = (inp.offsetTop + inp.offsetHeight + 4) + 'px'; // sotto il campo (la .campo è il riferimento)
        lista.hidden = false; inp.setAttribute('aria-expanded', 'true'); evidenzia(-1);
      }).catch(function(){ chiudi(); });
    }
    inp.addEventListener('input', function(){ inp._scelta = null; inp.removeAttribute('aria-invalid'); if (err) err.hidden = true; disegna(); });
    inp.addEventListener('focus', function(){ caricaComuni().catch(function(){}); });
    inp.addEventListener('keydown', function(e){
      var aperta = !lista.hidden && voci.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!aperta) { disegna(); return; } evidenzia((attiva + 1) % voci.length); }
      else if (e.key === 'ArrowUp' && aperta) { e.preventDefault(); evidenzia(attiva <= 0 ? voci.length - 1 : attiva - 1); }
      else if (e.key === 'Enter' && aperta) { e.preventDefault(); e.stopPropagation(); scegli(attiva >= 0 ? attiva : 0); }
      else if (e.key === 'Escape' && !lista.hidden) { e.preventDefault(); e.stopPropagation(); chiudi(); }
    });
    lista.addEventListener('mousedown', function(e){ e.preventDefault(); }); // il campo non perde il fuoco
    lista.addEventListener('click', function(e){ var li = e.target.closest('li'); if (li) scegli([].indexOf.call(lista.children, li)); });
    inp.addEventListener('blur', function(){ setTimeout(chiudi, 120); });
  }

  // ───────────── viste ─────────────
  function parametri(h){
    var q = h.split('?')[1] || '', p = {};
    q.split('&').forEach(function(kv){ if (!kv) return; var i = kv.indexOf('='); p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); });
    return p;
  }
  function hashCerca(p){
    return '#cerca?' + Object.keys(p).filter(function(k){ return p[k] != null && p[k] !== ''; }).map(function(k){ return encodeURIComponent(k) + '=' + encodeURIComponent(p[k]); }).join('&');
  }
  function mostra(quale){
    $('vista-home').hidden = quale !== 'home';
    $('vista-risultati').hidden = quale !== 'risultati';
    $('vista-scheda').hidden = quale !== 'scheda';
    // nella scheda dell'asta la consulenza si chiede solo dal pulsante sotto le foto e dal modulo (Daniele, 10/12)
    document.body.classList.toggle('in-scheda', quale === 'scheda');
  }

  var PAGINA = 24, mostrate = PAGINA, ultimi = [];
  function risultati(p){
    mostra('risultati');
    carica().then(function(d){
      if (p.q) { var c = capisci(p.q, d.aste); p = { q: p.q, ord: p.ord }; Object.keys(c).forEach(function(k){ p[k] = c[k]; }); }
      zonaImposta($('r-zona'), p);
      $('r-tipo').value = p.tipo || ''; $('r-max').value = p.max || '';
      $('r-camere').value = p.camere || ''; $('r-ord').value = p.ord || 'data';
      var capito = [p.tipo ? CAT[p.tipo] : '', p.zona ? (p.ambito ? zonaTesto(p) : p.zona.replace(/\b\w/g, function(c){ return c.toUpperCase(); })) : '', p.max ? 'offerta minima fino a ' + euro(+p.max) : '',
        p.camere ? 'almeno ' + p.camere + (p.camere == 1 ? ' camera' : ' camere') : '', p.kw ? 'con ' + p.kw.replace(/,/g, ', ') : '',
        p.ids ? 'aste con comune e prezzo dell\'annuncio' : '', p.trib ? 'Tribunale di ' + p.trib : '', p.rge ? 'RGE ' + p.rge : '', p.lotto ? 'lotto ' + p.lotto : ''].filter(Boolean);
      var boxParole = $('ris-parole');
      boxParole.hidden = !p.q;
      boxParole.textContent = p.q ? 'Hai scritto: «' + p.q + '». Abbiamo cercato: ' + (capito.join(' · ') || 'tutte le aste') + '.' : '';
      ultimi = filtra(d.aste, p);
      var ord = p.ord || 'data';
      ultimi.sort(ord === 'prezzo' ? function(a, b){ return (a.off || 9e12) - (b.off || 9e12); }
        : ord === 'recenti' ? function(a, b){ return (b.pub || '').localeCompare(a.pub || ''); }
        : function(a, b){ return a.data.localeCompare(b.data); });
      mostrate = PAGINA;
      disegnaRisultati();
      $('ris-sintesi').textContent = ultimi.length ? ultimi.length.toLocaleString('it-IT') + (ultimi.length === 1 ? ' asta in programma' : ' aste in programma') + (capito.length && !p.q ? ': ' + capito.join(' · ') : '') : '';
      $('ris-vuoto').hidden = ultimi.length > 0;
    }).catch(erroreDati);
    window.scrollTo(0, 0);
  }
  function disegnaRisultati(){
    $('ris-carte').innerHTML = carte(ultimi.slice(0, mostrate));
    $('ris-altre').hidden = ultimi.length <= mostrate;
  }
  $('ris-altre').addEventListener('click', function(){ mostrate += PAGINA; disegnaRisultati(); });
  $('ris-filtri').addEventListener('change', function(){
    var p = parametri(location.hash);
    var zs = zonaLeggi($('r-zona'));
    if (zs === false) return; // testo non scelto dall'elenco: resta il messaggio, i risultati non cambiano
    delete p.zona; delete p.pr; delete p.ambito;
    Object.keys(zs).forEach(function(k){ if (zs[k]) p[k] = zs[k]; });
    p.tipo = $('r-tipo').value; p.max = $('r-max').value; p.camere = $('r-camere').value; p.ord = $('r-ord').value;
    delete p.q;
    location.hash = hashCerca(p);
  });
  $('ris-filtri').addEventListener('submit', function(e){ e.preventDefault(); $('ris-filtri').dispatchEvent(new Event('change')); });
  comboZona($('f-zona'));
  // «Conosco la procedura»: tribunali dall'elenco (vit → Viterbo); il testo libero resta valido (filtro per inizio del nome)
  comboZona($('f-trib'), null, { nome: 'Tribunali',
    cerca: function(q, d){
      var k = chiaveZ(q); if (k.length < 2) return [];
      var a = d.trib.filter(function(t){ return t.k.indexOf(k) === 0; }), b = d.trib.filter(function(t){ return t.k.indexOf(k) > 0; });
      a.sort(function(x, y){ return x.k.length - y.k.length; }); // prima «Viterbo», poi «… ex Tribunale di …»
      return a.concat(b).slice(0, MAX_VOCI);
    },
    etichetta: function(t){ return t.nome; },
    scegli: function(t){ $('f-trib').value = t.nome; } });
  comboZona($('r-zona'), function(){ $('ris-filtri').dispatchEvent(new Event('change')); }); // nei risultati la scelta si applica subito

  var astaCorrente = null;
  function scheda(id, alModulo){
    mostra('scheda');
    moduloIn('scheda');
    $('sc-errore').hidden = true;
    schedaChiusa(false);
    // la scheda che manca (404) non è un errore dei dati: si mostra l'avviso di asta chiusa
    Promise.all([fetch('dati/aste/' + id + '.json', { cache: 'no-cache' }).then(function(r){ return r.ok ? r.json() : null; }, function(){ return null; }), carica()])
      .then(function(x){
        if (!x[0] || astaScaduta(x[0], adessoRoma())) { disegnaChiusa(id, x[0], x[1]); window.scrollTo(0, 0); return; }
        disegnaScheda(x[0], x[1]); if (alModulo) { apriModulo(true); $('consulenza').scrollIntoView(); $('c-nome').focus({ preventScroll: true }); } else window.scrollTo(0, 0);
      })
      .catch(function(){ disegnaChiusa(id, null, { aste: [] }); window.scrollTo(0, 0); });
  }
  // Link diretto a un'asta a cui non si può più partecipare (o che non è più tra i dati): niente scheda, un messaggio
  // chiaro e fino a tre aste simili ancora aperte. Il modulo resta, come richiesta di consulenza senza asta.
  function schedaChiusa(si){
    $('sc-chiusa').hidden = !si;
    $('sc-etichette').hidden = si; $('sc-galleria').hidden = si; $('sc-colonne').hidden = si;
  }
  function disegnaChiusa(id, a, d){
    astaCorrente = null;
    schedaChiusa(true);
    $('sc-chiusa-modulo').appendChild($('consulenza')); // moduloIn('scheda') lo rimette al suo posto alla prossima scheda
    $('consulenza').hidden = false; $('sc-sotto').hidden = false;
    document.title = 'Asta non più disponibile · AsteOnline Italia';
    var dove = a ? (a.com || a.prov || '') : '';
    $('sc-zona').href = a && a.com && a.pr ? hashCerca({ zona: a.com, pr: a.pr, ambito: 'comune' }) : dove ? hashCerca({ zona: dove }) : '#cerca';
    $('sc-zona').textContent = dove ? 'Aste a ' + dove : 'Aste';
    $('sc-n').textContent = 'Asta n. ' + id;
    $('h-scheda').textContent = 'Asta non più disponibile';
    $('sc-sotto').textContent = a ? a.tip + (a.com ? ' a ' + a.com : '') + (a.pr ? ' (' + a.pr + ')' : '') + ' · asta n. ' + id : 'Asta n. ' + id;
    $('h-modulo').textContent = 'Richiedi consulenza';
    var simili = a ? asteSimili(a, d.aste) : [];
    // chi arriva da «Ho visto un annuncio» (analisi.html) con la richiesta chiusa perché l'asta non è più partecipabile
    var nonScalata = false;
    try { nonScalata = sessionStorage.getItem('aoi-non-scalata') === String(id); } catch (e) {}
    $('sc-chiusa-testo').innerHTML = '<div class="vuoto box"><p>' + esc(testoChiusa(a)) + '</p>' +
      (nonScalata ? '<p><strong>Il {{PRODOTTO}} non ti è stato scalato.</strong></p>' : '') +
      '<p class="muted">' + (simili.length ? 'Qui sotto trovi aste simili ancora aperte.' : 'Cerca tra le aste ancora aperte.') + ' Se vuoi un aiuto nella ricerca, richiedi consulenza: la prima è sempre gratuita.</p>' +
      '<div class="btn-row"><a class="btn btn--primary" href="' + esc($('sc-zona').getAttribute('href')) + '">' + (dove ? 'Vedi le aste a ' + esc(dove) : 'Cerca tra le aste') + '</a><a class="btn btn--secondary" href="#home">Nuova ricerca</a></div></div>' +
      (simili.length ? '<h2>Aste simili ancora aperte</h2><div class="carte">' + carte(simili) + '</div>' : '');
    applica();
  }
  function disegnaScheda(a, d){
    astaCorrente = a;
    document.title = a.tip + ' a ' + (a.com || '') + ' · AsteOnline Italia';
    $('sc-zona').href = a.com && a.pr ? hashCerca({ zona: a.com, pr: a.pr, ambito: 'comune' }) : hashCerca({ zona: a.com || a.prov }); $('sc-zona').textContent = 'Aste a ' + (a.com || a.prov);
    $('sc-n').textContent = 'Asta n. ' + a.id;
    $('sc-etichette').innerHTML = (a.fl === 'nuova' ? '<span class="et rosso">Nuova</span>' : a.fl === 'scadenza' ? '<span class="et rosso">In scadenza</span>' : '') + '<span class="et">' + esc(CAT[a.cat] || 'Immobile') + '</span>' + (a.mod ? '<span class="et">' + esc(a.mod) + '</span>' : '');
    $('h-scheda').textContent = a.tip + ' a ' + (a.com || '') + (a.pr ? ' (' + a.pr + ')' : '');
    // sotto il titolo solo l'indirizzo: tribunale, procedura e lotto stanno tra le informazioni gratuite
    $('sc-sotto').textContent = a.ind || ''; $('sc-sotto').hidden = !a.ind;
    // foto, se ci sono: senza foto niente riquadro vuoto (un dato che manca non si mostra)
    $('sc-galleria').innerHTML = galleria(a, CASA);
    $('sc-galleria').classList.toggle('galleria--vuota', !a.foto);
    $('sc-galleria').hidden = !a.foto;
    // informazioni gratuite: in evidenza offerta minima, data di vendita e termine per le offerte
    $('sc-evidenza').innerHTML = inEvidenza(a, adessoRoma()).map(function(x){
      return '<div class="ev ev--' + x.k + '"><span>' + esc(x.e) + '</span><strong>' + (x.html ? x.v : esc(x.v)) + '</strong>' + (x.n ? '<small>' + esc(x.n) + '</small>' : '') + '</div>';
    }).join('');
    // poi gli altri dati; la spiegazione del prezzo base solo se il prezzo base c'è
    $('sc-dati').innerHTML = altriDati(a).map(function(r){ return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + (r[2] ? '<small>' + esc(r[2]) + '</small>' : '') + '</dd></div>'; }).join('');
    $('sc-nota-base').textContent = a.base > 0 ? notaPrezzoBase(a) : ''; $('sc-nota-base').hidden = !(a.base > 0);
    // una sola descrizione (Daniele, 10/12): quella ricavata dalla perizia se c'è, altrimenti quella dell'avviso; se manca, niente blocco
    var descr = a.descrAi || a.descr || '';
    $('sc-descr').textContent = descr; $('sc-descr-blocco').hidden = !descr;
    // su tutte le aste: l'invito a leggere la perizia. Nessun link al Portale: sta solo nella Scheda Analisi (Daniele, 28/12/2026)
    // nessuna citazione di provenienza (Daniele, 19/12/2026): l'avviso unico sta in «Documenti ufficiali»
    $('sc-leggi-perizia').textContent = LEGGI_PERIZIA;
    $('sc-avvertenza').textContent = avvertenza();
    // che cosa aggiunge la Scheda Analisi: un solo elenco (interruttori di funzioni-scheda.js) e un solo pulsante, con il numero dell'asta
    $('sc-voci').innerHTML = vociScheda(window.SCHEDA_ANALISI, a).map(function(v){ return '<li>' + esc(v) + '</li>'; }).join('');
    $('sc-ricevi').href = 'analisi.html?asta=' + encodeURIComponent(a.id);
    var conScheda = schedaPerAsta(window.SCHEDA_ANALISI, a);
    $('sc-analisi').hidden = !conScheda;
    $('sc-vai-modulo').className = 'btn ' + (conScheda ? 'btn--secondary' : 'btn--primary');
    var agg = new Date(d.aggiornato);
    $('sc-agg').textContent = 'Dati aggiornati il ' + agg.toLocaleDateString('it-IT') + ' alle ' + agg.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    applica();
  }
  function erroreDati(){
    $('ris-sintesi').textContent = 'Le aste non sono disponibili in questo momento. Riprova tra poco.';
  }

  // <consulenza> (funzione pura, provata in test/consulenza-ebook.test.ts)
  // #consulenza-ebook (link della mail dell'ebook, Daniele 13/12): stesso modulo in fondo alla home, titolo e testo propri,
  // e la richiesta arriva con origine «ebook». Con #consulenza e in tutti gli altri casi restano i testi della pagina.
  function testiConsulenza(h) {
    if (h !== 'consulenza-ebook') return null;
    return {
      titolo: 'Stai pensando di comprare in asta?',
      testo: "Hai letto la guida e vuoi capire se l'immobile che hai in mente è un'occasione o un problema? Richiedi una consulenza: la prima è sempre gratuita. Ti ricontatteremo nel più breve tempo possibile.",
      origine: 'ebook'
    };
  }
  // Origine della richiesta di consulenza (Daniele, 22/12/2026): «mail» e «scheda» arrivano dai link delle nostre mail e
  // della Scheda Analisi, che portano ?da=mail oppure ?da=scheda prima di #consulenza; «pagina» è il modulo nella pagina di
  // un'asta; «ebook» resta quello di #consulenza-ebook. In ogni altro caso l'origine è vuota («sito»). Solo una sigla:
  // serve a contare le richieste per provenienza, senza dati di chi scrive.
  function origineRichiesta(cerca, suAsta, daVista) {
    var m = /[?&]da=(mail|scheda)(?:&|$)/.exec(cerca || '');
    return m ? m[1] : suAsta ? 'pagina' : (daVista || '');
  }
  // </consulenza>
  var chiusuraBase = { titolo: $('h-chiusura').textContent, testo: $('p-chiusura').textContent };
  var origineConsulenza = '';
  function chiusura(h){
    var t = testiConsulenza(h) || chiusuraBase;
    $('h-chiusura').textContent = t.titolo; $('p-chiusura').textContent = t.testo;
    origineConsulenza = t.origine || '';
  }

  // il modulo di consulenza è uno solo: nella scheda (su un'asta) o in fondo alla home (senza asta)
  var fcCasa = $('consulenza').parentNode, fcDopo = $('consulenza').nextSibling;
  function moduloIn(dove){
    var f = $('consulenza'), home = dove === 'home';
    moduloDaCapo(); // su un'altra asta (o in fondo alla home) si può chiedere di nuovo: il modulo torna compilabile
    if (home) { $('consulenza-home').appendChild(f); astaCorrente = null; f.hidden = false; }
    else { if (f.parentNode !== fcCasa) fcCasa.insertBefore(f, fcDopo); apriModulo(false); }
    $('h-modulo').textContent = home ? 'Richiedi consulenza' : 'Richiedi consulenza su questa asta';
    $('btn-consulenza-home').hidden = home;
  }

  // Nella pagina dell'asta il modulo si apre al clic (Daniele, 28/12/2026): chiuso si vede solo il riquadro «Consulenza
  // gratuita» con il suo pulsante; aperto, il modulo prende il posto del riquadro.
  function apriModulo(si){ $('consulenza').hidden = !si; $('sc-consulenza').hidden = !!si; }

  // ───────────── galleria delle foto (lightbox) ─────────────
  // Un'asta ha a.foto foto in dati/foto/{id}/{n}.webp. Si apre dal clic su una foto; frecce e tasti ← →, dito su telefono,
  // contatore «3 di 12», chiusura con X, Esc o clic fuori dalla foto. Il fuoco resta dentro e torna alla foto cliccata.
  var lb = $('lb'), lbImg = $('lb-img'), lbN = 0, lbI = 1, lbId = '', lbDa = null, lbX = null, lbY = null;
  function lbUrl(i){ return 'dati/foto/' + lbId + '/' + i + '.webp'; }
  function lbMostra(i){
    lbI = (i - 1 + lbN) % lbN + 1;
    $('lb-manca').hidden = true; lbImg.hidden = false;
    lbImg.alt = 'Foto ' + lbI + ' di ' + lbN + ' dell\'immobile';
    lbImg.src = lbUrl(lbI);
    $('lb-conta').textContent = lbI + ' di ' + lbN;
    var uno = lbN < 2; $('lb-prec').hidden = uno; $('lb-succ').hidden = uno;
    if (!uno) { new Image().src = lbUrl(lbI % lbN + 1); new Image().src = lbUrl((lbI - 2 + lbN) % lbN + 1); }
  }
  lbImg.addEventListener('error', function(){ lbImg.hidden = true; $('lb-manca').hidden = false; });
  function lbApri(i, da){
    var a = astaCorrente; if (!a || !a.foto) return;
    lbId = a.id; lbN = a.foto; lbDa = da || document.activeElement;
    lb.hidden = false; document.documentElement.classList.add('lb-aperta');
    lbMostra(i); $('lb-chiudi').focus();
  }
  function lbChiudi(){
    if (lb.hidden) return;
    lb.hidden = true; document.documentElement.classList.remove('lb-aperta'); lbImg.removeAttribute('src');
    if (lbDa && lbDa.focus) lbDa.focus();
  }
  $('sc-galleria').addEventListener('click', function(e){
    var el = e.target.closest('[data-foto]'); if (!el) return;
    e.preventDefault(); lbApri(+el.getAttribute('data-foto'), el);
  });
  $('lb-chiudi').addEventListener('click', lbChiudi);
  $('lb-prec').addEventListener('click', function(){ lbMostra(lbI - 1); });
  $('lb-succ').addEventListener('click', function(){ lbMostra(lbI + 1); });
  lb.addEventListener('click', function(e){ if (e.target === lb || e.target === $('lb-foto')) lbChiudi(); }); // clic fuori dalla foto
  document.addEventListener('keydown', function(e){
    if (lb.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); lbChiudi(); }
    else if (e.key === 'ArrowLeft' && lbN > 1) { e.preventDefault(); lbMostra(lbI - 1); }
    else if (e.key === 'ArrowRight' && lbN > 1) { e.preventDefault(); lbMostra(lbI + 1); }
    else if (e.key === 'Tab') { // il fuoco gira solo tra i pulsanti della galleria
      var b = [$('lb-chiudi'), $('lb-prec'), $('lb-succ')].filter(function(x){ return !x.hidden; });
      var k = b.indexOf(document.activeElement);
      e.preventDefault(); b[(k + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus();
    }
  });
  lb.addEventListener('touchstart', function(e){ if (e.touches.length === 1) { lbX = e.touches[0].clientX; lbY = e.touches[0].clientY; } }, { passive: true });
  lb.addEventListener('touchend', function(e){
    if (lbX == null) return;
    var dx = e.changedTouches[0].clientX - lbX, dy = e.changedTouches[0].clientY - lbY; lbX = null;
    if (lbN > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) lbMostra(lbI + (dx < 0 ? 1 : -1));
  });
  window.addEventListener('hashchange', lbChiudi);

  // pulsante della scheda: apre il modulo senza cambiare l'indirizzo, così l'asta resta nel link (e al ricaricare)
  $('sc-vai-modulo').addEventListener('click', function(e){
    e.preventDefault();
    apriModulo(true);
    var f = $('consulenza'), ridotto = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    f.scrollIntoView({ behavior: ridotto ? 'auto' : 'smooth', block: 'nearest' });
    $('c-nome').focus({ preventScroll: true });
  });

  function vista(){
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    // vecchi link: #confronto e #asta/{id}/confronto diventano …/consulenza
    // vecchio link #salva (modulo «salva la ricerca», tolto il 16/11/2026): porta alla consulenza
    if (h === 'salva') { h = 'consulenza'; history.replaceState(null, '', '#consulenza'); }
    if (/(^|\/)confronto$/.test(h)) { h = h.replace(/confronto$/, 'consulenza'); history.replaceState(null, '', '#' + h); }
    chiusura(h);
    var m = h.match(/^asta\/(\d+)(\/consulenza)?$/);
    if (m) return scheda(m[1], !!m[2]);
    if (h.indexOf('cerca') === 0) return risultati(parametri(h));
    if (h === 'consulenza' || h === 'consulenza-ebook') {
      var dove = $('consulenza');
      // dalla home si porta in vista il titolo della sezione (sotto la testata fissa, anche su telefono)
      if ($('vista-scheda').hidden) { mostra('home'); moduloIn('home'); dove = $('h-chiusura'); }
      else apriModulo(true); // dentro la pagina di un'asta: il modulo si apre
      var vai = function(){
        dove.scrollIntoView(); $('c-nome').focus({ preventScroll: true });
        // il titolo resta sotto la testata fissa: si scende un po' meno (su telefono si vedeva solo il modulo)
        if (dove === $('h-chiusura')) window.scrollBy(0, -((document.querySelector('header') || {}).offsetHeight || 72) - 16);
      };
      vai();
      // aprendo il link #consulenza il browser salta da solo all'ancora del modulo a pagina caricata: si rimette il titolo in vista
      if (document.readyState !== 'complete') window.addEventListener('load', function(){ setTimeout(vai, 0); }, { once: true });
      return;
    }
    document.title = 'AsteOnline Italia · Aste giudiziarie immobiliari';
    mostra('home');
    var el = h && h !== 'home' && h !== 'scheda' ? $(h) : null;
    if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
  }

  // ───────────── schede di ricerca e moduli di ricerca ─────────────
  var tabs = document.querySelectorAll('.tab');
  tabs.forEach(function(t){
    t.addEventListener('click', function(){
      tabs.forEach(function(x){
        var on = x === t;
        x.setAttribute('aria-selected', on ? 'true' : 'false'); // tutte raggiungibili con Tab; Invio e Spazio le scelgono (sono pulsanti)
        $(x.getAttribute('aria-controls')).hidden = !on;
      });
    });
  });
  document.querySelectorAll('.esempio').forEach(function(b){
    b.addEventListener('click', function(){ var q = $('ai-q'); q.value = b.textContent; q.focus(); });
  });
  var TIPI = { Residenziale: 'residenziale', Commerciale: 'commerciale', Terreno: 'terreni', 'Box auto': 'box' };
  function avviso(form, testo){ var a = form.querySelector('[data-avviso]'); a.textContent = testo; a.hidden = !testo; }

  $('p-cerco').addEventListener('submit', function(e){
    e.preventDefault();
    var b = $('f-budget').value.replace(/\D/g, '');
    var zs = zonaLeggi($('f-zona'));
    if (zs === false) { $('f-zona').focus(); return; }
    location.hash = hashCerca({ zona: zs.zona, pr: zs.pr, ambito: zs.ambito, tipo: TIPI[$('f-tipo').value] || '', max: b, q: $('ai-q').value.trim() });
  });
  $('p-procedura').addEventListener('submit', function(e){
    e.preventDefault();
    var f = this, id = $('f-idpvp').value.replace(/\D/g, ''), rge = $('f-rge').value.trim();
    avviso(f, '');
    if (id) {
      carica().then(function(d){
        if (d.aste.some(function(a){ return String(a.id) === id; })) location.hash = '#asta/' + id;
        else avviso(f, 'Nessuna asta in programma con l\'ID PVP ' + id + '. Potrebbe essere già stata venduta o rinviata: controlla il numero o cerca per tribunale e RGE.');
      });
      return;
    }
    if (!rge && !$('f-trib').value.trim()) { avviso(f, 'Scrivi il numero RGE (es. 429/2022) oppure l\'ID PVP.'); return; }
    location.hash = hashCerca({ trib: $('f-trib').value.trim(), rge: rge, lotto: $('f-lotto').value.trim() });
  });
  // «Ho visto un annuncio» (Daniele, 10/12): porta al percorso vero di analisi.html (lettura dell'annuncio dal link, email,
  // scheda). Niente più ricerca nel browser: l'esito, anche negativo, lo dà il servizio («Questa asta al momento non è disponibile…»).
  $('p-annuncio').addEventListener('submit', function(e){
    e.preventDefault();
    var f = this, t = $('f-link').value.trim();
    avviso(f, '');
    if (!/^https:\/\/[^\s\/]+\.[^\s\/]+(\/\S*)?$/i.test(t)) { avviso(f, 'Incolla il link completo dell\'annuncio (deve cominciare con https://).'); $('f-link').focus(); return; }
    location.href = 'analisi.html?link=' + encodeURIComponent(t);
  });

  window.addEventListener('hashchange', vista);
  vista();

  // ───────────── moduli di contatto (la consulenza va a richiesta.php) ─────────────
  function errore(campo, testo){
    var box = $(campo.getAttribute('aria-describedby'));
    if (testo) { campo.setAttribute('aria-invalid', 'true'); box.textContent = testo; box.hidden = false; }
    else { campo.removeAttribute('aria-invalid'); box.textContent = ''; box.hidden = true; }
    return !!testo;
  }
  function stato(form, testo){ form.querySelector('[data-form-status]').textContent = testo; }
  function primoErrore(lista){ var f = lista.filter(Boolean)[0]; if (f) f.focus(); }

  var fc = $('consulenza');
  // doppio invio (audit M2, Daniele 15/12): ogni compilazione ha un gettone casuale; richiesta.php scarta un gettone già
  // visto, quindi un secondo invio dello stesso modulo non manda una seconda mail. Dopo l'invio il modulo lascia il posto
  // a un pannello di conferma; «Invia un'altra richiesta» lo riapre vuoto, con un gettone nuovo.
  function nuovoGettone(){
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var s = ''; for (var i = 0; i < 4; i++) s += Math.random().toString(36).slice(2, 10);
    return s + Date.now().toString(36);
  }
  var gettone = nuovoGettone();
  function pannelloFatto(mostra){
    Array.prototype.forEach.call(fc.children, function(el){
      if (el.id === 'h-modulo') return;
      el.hidden = el.hasAttribute('data-fatto') ? !mostra : mostra;
    });
  }
  function moduloDaCapo(){
    if ($('c-fatto').hidden) return;
    fc.reset(); stato(fc, ''); gettone = nuovoGettone(); pannelloFatto(false);
  }
  $('c-altra').addEventListener('click', function(){ moduloDaCapo(); $('c-nome').focus(); });
  fc.addEventListener('submit', function(e){
    e.preventDefault();
    var nome = $('c-nome'), rec = $('c-rec'), okEmail = $('c-ok-email'), okTel = $('c-ok-tel');
    var e1 = errore(nome, nome.value.trim() ? '' : 'Scrivi il tuo nome.');
    var e2 = errore(rec, rec.value.trim() ? '' : 'Scrivi un numero di telefono o un indirizzo email.');
    // parere del legale (7/12/2026): due consensi obbligatori, non preselezionati; senza entrambi la richiesta non parte
    var e3 = errore(okEmail, okEmail.checked ? '' : 'Per la consulenza serve il consenso al contatto per email.');
    var e4 = errore(okTel, okTel.checked ? '' : 'Per la consulenza serve il consenso al contatto per telefono.');
    var n = [e1, e2, e3, e4].filter(Boolean).length;
    if (n) { stato(fc, n === 1 ? 'Un campo da correggere.' : n + ' campi da correggere.'); primoErrore([e1 && nome, e2 && rec, e3 && okEmail, e4 && okTel]); return; }
    var invia = fc.querySelector('button[type="submit"]'), dati = new FormData();
    dati.append('nome', nome.value.trim()); dati.append('recapito', rec.value.trim());
    dati.append('messaggio', $('c-msg').value.trim()); dati.append('consenso_email', '1'); dati.append('consenso_telefono', '1');
    dati.append('asta', astaCorrente ? String(astaCorrente.id) : ''); dati.append('sito_web', $('c-sito').value);
    dati.append('secondi', String(Math.round((Date.now() - avvio) / 1000))); dati.append('pagina', location.href);
    dati.append('origine', origineRichiesta(location.search, !!astaCorrente, origineConsulenza));
    dati.append('gettone', gettone);
    invia.disabled = true; invia.textContent = 'Invio in corso…'; stato(fc, '');
    fetch('richiesta.php', { method: 'POST', body: dati })
      .then(function(r){ return r.json().catch(function(){ return { ok: false }; }); })
      .then(function(x){
        if (!x.ok) throw new Error(x.errore || '');
        fc.reset(); stato(fc, '');
        pannelloFatto(true); $('c-fatto').focus();
      })
      .catch(function(err){ stato(fc, (err && err.message) || 'Non siamo riusciti a inviare la richiesta. Riprova tra qualche minuto.'); })
      .then(function(){ invia.disabled = false; invia.textContent = 'Invia la richiesta'; });
  });
})();

/* AsteOnline Italia: comportamento del sito.
   15/11/2026: collegato ai dati veri. Il motore notturno scrive dati/indice.json (tutte le aste)
   e dati/aste/{id}.json (una scheda per asta); il sito non tocca mai il database.
   Viste con l'hash: #home · #cerca?zona=…&tipo=…&max=…&camere=…&q=…[&v=mappa] · #asta/{id}[/consulenza] · consulenza, «segui», analisi e zone portano all'area personale (area/) · i vecchi link #confronto e #asta/{id}/confronto funzionano ancora */
(function(){
  'use strict';
  // logo inline dal <template> (prende il colore della fascia)
  var tpl = document.getElementById('logo-svg');
  document.querySelectorAll('[data-logo]').forEach(function(el){ el.appendChild(tpl.content.cloneNode(true)); });

  // ───────────── utilità ─────────────
  function $(id){ return document.getElementById(id); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function euro(n){ return n == null ? '–' : '€ ' + Math.round(n).toLocaleString('it-IT'); }
  function data(s){ return s ? s.slice(8,10) + '/' + s.slice(5,7) + '/' + s.slice(0,4) : ''; }
  function ora(s){ return s && s.length > 10 ? s.slice(11,16) : ''; }
  function norm(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim(); }
  function giorniA(s){ return Math.max(0, Math.ceil((new Date(s).getTime() - Date.now()) / 86400000)); }
  var CAT = { residenziale: 'Residenziale', commerciale: 'Commerciale', terreni: 'Terreno', box: 'Box auto', industriale: 'Industriale', altro: 'Altro' };

  var dati = null;
  function carica(){
    if (!dati) dati = fetch('dati/indice.json', { cache: 'no-cache' }).then(function(r){
      if (!r.ok) throw new Error('indice ' + r.status);
      return r.json();
    });
    return dati;
  }

  // ───────────── card d'asta ─────────────
  var CASA = '<svg aria-hidden="true"><use href="#casa"/></svg>';
  function badge(a){
    var occ = a.occ === 'libero' ? '<span class="b ok">Libero</span>' : a.occ === 'occupato' ? '<span class="b ko">Occupato</span>' : '<span class="b wa">Occupazione da verificare</span>';
    var dif = a.ab === false ? '<span class="b ok">Nessuna difformità in perizia</span>' : a.ab === true ? '<span class="b ko">Difformità segnalate</span>' : '<span class="b wa">Difformità da verificare</span>';
    return occ + dif;
  }
  function flag(a){ return a.fl === 'nuova' ? '<span class="flag">Nuova</span>' : a.fl === 'scadenza' ? '<span class="flag ribasso">In scadenza</span>' : ''; }
  function card(a){
    var foto = a.foto ? '<img src="dati/foto/' + a.id + '/1-p.webp" alt="" loading="lazy" onerror="this.remove()">' : '';
    var meta = ['Vendita ' + data(a.data), a.trib ? 'Tribunale di ' + esc(a.trib) : '', a.rge ? 'RGE ' + esc(a.rge) : ''].filter(Boolean).join(' · ');
    var extra = [a.mq ? a.mq + ' m²' : '', a.cam ? a.cam + (a.cam === 1 ? ' camera' : ' camere') : ''].filter(Boolean).join(' · ');
    return '<article class="asta card">' +
      '<div class="foto">' + CASA + foto + flag(a) + '</div>' +
      '<div class="corpo">' +
        '<div class="prezzi"><span class="etq">Offerta minima</span><strong>' + euro(a.off) + '</strong><span class="base">Prezzo base ' + euro(a.base) + (a.stima ? ' · Perizia ' + euro(a.stima) : '') + '</span></div>' +
        '<h3 class="titolo-asta">' + esc(a.tip) + ' · ' + esc(a.com || a.prov || '') + (extra ? ' <span class="extra">· ' + extra + '</span>' : '') + '</h3>' +
        '<div class="meta">' + meta + '</div>' +
        '<div class="badge">' + badge(a) + '</div>' +
        '<div class="azioni"><a class="btn btn--secondary" href="#asta/' + a.id + '">Apri la scheda</a><a class="link" href="#asta/' + a.id + '/consulenza">Richiedi consulenza</a></div>' +
      '</div></article>';
  }

  // ───────────── numeri in apertura ─────────────
  carica().then(function(d){
    $('n-attive').textContent = d.numeri.attive.toLocaleString('it-IT');
    $('n-nuove').textContent = d.numeri.nuoveOggi.toLocaleString('it-IT');
    $('n-settimana').textContent = d.numeri.settimana.toLocaleString('it-IT');
  }).catch(function(){});

  // ───────────── occasioni della settimana ─────────────
  var PROV = ["Agrigento","Alessandria","Ancona","Aosta","Arezzo","Ascoli Piceno","Asti","Avellino","Bari","Barletta-Andria-Trani","Belluno","Benevento","Bergamo","Biella","Bologna","Bolzano","Brescia","Brindisi","Cagliari","Caltanissetta","Campobasso","Caserta","Catania","Catanzaro","Chieti","Como","Cosenza","Cremona","Crotone","Cuneo","Enna","Fermo","Ferrara","Firenze","Foggia","Forlì-Cesena","Frosinone","Genova","Gorizia","Grosseto","Imperia","Isernia","L'Aquila","La Spezia","Latina","Lecce","Lecco","Livorno","Lodi","Lucca","Macerata","Mantova","Massa-Carrara","Matera","Messina","Milano","Modena","Monza e Brianza","Napoli","Novara","Nuoro","Oristano","Padova","Palermo","Parma","Pavia","Perugia","Pesaro e Urbino","Pescara","Piacenza","Pisa","Pistoia","Pordenone","Potenza","Prato","Ragusa","Ravenna","Reggio Calabria","Reggio Emilia","Rieti","Rimini","Roma","Rovigo","Salerno","Sassari","Savona","Siena","Siracusa","Sondrio","Sud Sardegna","Taranto","Teramo","Terni","Torino","Trapani","Trento","Treviso","Trieste","Udine","Varese","Venezia","Verbano-Cusio-Ossola","Vercelli","Verona","Vibo Valentia","Vicenza","Viterbo"];
  var fProv = $('f-prov');
  PROV.forEach(function(p){ var o = document.createElement('option'); o.value = p; o.textContent = p; fProv.appendChild(o); });
  fProv.value = 'Viterbo';
  function occasioni(){
    var v = fProv.value.trim();
    $('occ-prov').textContent = v ? 'in provincia di ' + v : 'nella tua provincia';
    carica().then(function(d){
      var n = norm(v), limite = Date.now() + 5 * 86400000;
      var scelte = d.aste.filter(function(a){
        return a.cat === 'residenziale' && (a.occ || a.ab != null) && a.off && new Date(a.data).getTime() > limite && (!n || norm(a.prov) === n);
      }).sort(function(a, b){
        var pa = (a.foto ? 2 : 0) + (a.occ === 'libero' ? 1 : 0), pb = (b.foto ? 2 : 0) + (b.occ === 'libero' ? 1 : 0);
        return pb - pa || a.data.localeCompare(b.data);
      }).slice(0, 3);
      $('occ-carte').innerHTML = scelte.length ? scelte.map(card).join('') :
        '<div class="vuoto box"><h3>Nessuna occasione in questa provincia, per ora</h3><p class="muted">Se vuoi un aiuto nella ricerca, richiedi consulenza: la prima è sempre gratuita.</p><div class="btn-row"><a class="btn btn--secondary" href="#consulenza">Richiedi consulenza</a></div></div>';
    }).catch(function(){ $('occ-carte').innerHTML = '<p class="muted">Le aste non sono disponibili in questo momento. Riprova tra poco.</p>'; });
  }
  fProv.addEventListener('change', occasioni);
  occasioni();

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

  // ───────────── Giorno / Notte ─────────────
  var notte = false;
  try { notte = localStorage.getItem('aoi-tema') === 'notte'; } catch(e) {}
  function applica(){
    document.querySelectorAll('[data-day]').forEach(function(el){
      ['t-blu','t-graf','t-bianco','t-perla'].forEach(function(c){ el.classList.remove(c); });
      el.classList.add('t-' + el.getAttribute(notte ? 'data-night' : 'data-day'));
    });
    document.body.style.background = notte ? '#0C2A52' : '#FFFFFF';
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', '#20262E');
    $('tema').setAttribute('aria-label', notte ? 'Passa allo sfondo giorno' : 'Passa allo sfondo notte');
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
    // libero, pertinenze
    if (/\bliber[oa]\b/.test(t)) p.libero = '1';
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
    var rge = p.rge ? p.rge.replace(/\s/g, '') : '', trib = norm(p.trib), lotto = norm(p.lotto), ids = p.ids ? p.ids.split(',') : null;
    return aste.filter(function(a){
      if (z && !(norm(a.com) === z || norm(a.prov) === z || norm(a.reg) === z || (a.pr && a.pr.toLowerCase() === z) || norm(a.com).indexOf(z) === 0)) return false;
      if (p.tipo && a.cat !== p.tipo) return false;
      if (p.max && !(a.off && a.off <= +p.max)) return false;
      if (p.camere && !(a.cam >= +p.camere)) return false;
      if (p.libero && a.occ !== 'libero') return false;
      if (kw.length && !kw.every(function(k){ return a.kw.indexOf(k) >= 0; })) return false;
      if (ids && ids.indexOf(String(a.id)) < 0) return false;
      if (rge && (a.rge || '').replace(/\s/g, '') !== rge) return false;
      if (trib && norm(a.trib).indexOf(trib) !== 0) return false;
      if (lotto && norm(a.lotto).replace(/^lotto\s*/, '') !== lotto.replace(/^lotto\s*/, '')) return false;
      return true;
    });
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
  }

  var PAGINA = 24, mostrate = PAGINA, ultimi = [];
  function risultati(p){
    mostra('risultati');
    carica().then(function(d){
      if (p.q) { var c = capisci(p.q, d.aste); p = { q: p.q, ord: p.ord, v: p.v }; Object.keys(c).forEach(function(k){ p[k] = c[k]; }); }
      $('r-zona').value = p.zona || ''; $('r-tipo').value = p.tipo || ''; $('r-max').value = p.max || '';
      $('r-camere').value = p.camere || ''; $('r-ord').value = p.ord || 'data';
      var capito = [p.tipo ? CAT[p.tipo] : '', p.zona ? p.zona.replace(/\b\w/g, function(c){ return c.toUpperCase(); }) : '', p.max ? 'offerta minima fino a ' + euro(+p.max) : '',
        p.camere ? 'almeno ' + p.camere + (p.camere == 1 ? ' camera' : ' camere') : '', p.libero ? 'libero' : '', p.kw ? 'con ' + p.kw.replace(/,/g, ', ') : '',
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
      impostaVista(p.v === 'mappa' ? 'mappa' : 'lista');
      $('ris-sintesi').textContent = ultimi.length ? ultimi.length.toLocaleString('it-IT') + (ultimi.length === 1 ? ' asta in programma' : ' aste in programma') + (capito.length && !p.q ? ': ' + capito.join(' · ') : '') : '';
      $('ris-vuoto').hidden = ultimi.length > 0;
      zonaDaSeguire(p);
    }).catch(erroreDati);
    window.scrollTo(0, 0);
  }
  // «Informami su questa zona»: quando la ricerca è su un comune o su una provincia
  function zonaDaSeguire(p){
    var box = $('ris-zona'), z = norm(p.zona), pr = ultimi.length ? ultimi[0].pr : '';
    var unaProvincia = !!z && !!pr && ultimi.every(function(a){ return a.pr === pr; });
    box.hidden = !unaProvincia;
    if (!unaProvincia) return;
    var comune = ultimi.every(function(a){ return norm(a.com) === z; }) ? ultimi[0].com : '';
    if (!comune && !(norm(ultimi[0].prov) === z || pr.toLowerCase() === z)) { box.hidden = true; return; }
    var cat = ['residenziale', 'commerciale', 'terreni', 'box', 'industriale'].indexOf(p.tipo) >= 0 ? p.tipo : '';
    $('ris-zona-link').href = 'area/?azione=zona&prov=' + encodeURIComponent(pr) + (comune ? '&comune=' + encodeURIComponent(comune) : '') + (cat ? '&cat=' + cat : '');
    $('ris-zona-link').textContent = comune ? 'Informami su ' + comune : 'Informami sulla provincia di ' + ultimi[0].prov;
  }
  function disegnaRisultati(){
    $('ris-carte').innerHTML = ultimi.slice(0, mostrate).map(card).join('');
    $('ris-altre').hidden = ultimi.length <= mostrate;
  }
  $('ris-altre').addEventListener('click', function(){ mostrate += PAGINA; disegnaRisultati(); });

  // ───────────── mappa delle aste (02/12/2026) ─────────────
  // Elenco o mappa con i segnaposto (#cerca?…&v=mappa). Leaflet e i raggruppamenti si caricano solo alla prima
  // apertura della mappa. Clic sul segnaposto: descrizione breve, indirizzo, data della vendita, prezzo base e
  // offerta minima; la scheda dettagliata si apre dopo la call conoscitiva.
  // Leaflet 1.9.4 (BSD-2) e Leaflet.markercluster 1.5.3 (MIT) stanno tra i file del sito: nessun servizio esterno
  var V = 'assets/vendor/leaflet/';
  var LIB = { css: [V + 'leaflet.css', V + 'MarkerCluster.css', V + 'MarkerCluster.Default.css'], js: [V + 'leaflet.js', V + 'leaflet.markercluster.js'] };
  var libreria = null, mappa = null, gruppo = null;
  function caricaLibreria(){
    if (libreria) return libreria;
    LIB.css.forEach(function(u){ var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; document.head.appendChild(l); });
    libreria = LIB.js.reduce(function(prima, u){
      return prima.then(function(){ return new Promise(function(ok, ko){
        var s = document.createElement('script'); s.src = u; s.onload = ok; s.onerror = function(){ ko(new Error(u)); }; document.head.appendChild(s);
      }); });
    }, Promise.resolve());
    libreria.catch(function(){ libreria = null; });
    return libreria;
  }
  function impostaVista(v){
    var m = v === 'mappa';
    $('vista-lista').setAttribute('aria-pressed', m ? 'false' : 'true');
    $('vista-mappa').setAttribute('aria-pressed', m ? 'true' : 'false');
    $('ris-lista-box').hidden = m;
    $('ris-mappa-box').hidden = !m;
    if (m) disegnaMappa();
  }
  function cambiaVista(v){
    var p = parametri(location.hash);
    if (v === 'mappa') p.v = 'mappa'; else delete p.v;
    location.hash = hashCerca(p);
  }
  $('vista-lista').addEventListener('click', function(){ cambiaVista('lista'); });
  $('vista-mappa').addEventListener('click', function(){ cambiaVista('mappa'); });
  function finestra(a){
    var titolo = esc(a.tip) + ' · ' + esc(a.com || a.prov || '') + (a.pr ? ' (' + esc(a.pr) + ')' : '');
    return '<div class="pop-asta">' +
      '<h3>' + titolo + '</h3>' +
      (a.dsc ? '<p>' + esc(a.dsc) + '</p>' : '') +
      (a.ind ? '<p class="muted">' + esc(a.ind) + '</p>' : '') +
      '<dl>' +
        '<dt>Vendita</dt><dd>' + data(a.data) + (ora(a.data) ? ' ore ' + ora(a.data) : '') + '</dd>' +
        '<dt>Prezzo base</dt><dd>' + euro(a.base) + '</dd>' +
        '<dt>Offerta minima</dt><dd>' + euro(a.off) + '</dd>' +
      '</dl>' +
      '<a class="btn btn--primary pop-asta-call" href="area/?azione=consulenza&amp;asta=' + a.id + '">Prenota la call gratuita</a><p class="pop-asta-nota">20 minuti per conoscerci; dopo la call si apre la scheda dettagliata.</p>' +
      '</div>';
  }
  function disegnaMappa(){
    var nota = $('ris-mappa-nota');
    caricaLibreria().then(function(){
      var L = window.L;
      if (!mappa) {
        mappa = L.map('ris-mappa', { zoomControl: false, scrollWheelZoom: true }).setView([41.9, 12.5], 6);
        L.control.zoom({ position: 'topright', zoomInTitle: 'Ingrandisci', zoomOutTitle: 'Rimpicciolisci' }).addTo(mappa);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        }).addTo(mappa);
        gruppo = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50, chunkedLoading: true });
        mappa.addLayer(gruppo);
      }
      mappa.invalidateSize();
      gruppo.clearLayers();
      var segnaposti = [], senza = 0;
      ultimi.forEach(function(a){
        if (!a.g) { senza++; return; }
        var m = L.marker(a.g, { title: a.tip + ' · ' + (a.com || '') + ' · ' + euro(a.off), alt: a.tip + ' a ' + (a.com || '') });
        m.bindPopup(function(){ return finestra(a); }, { maxWidth: 300 });
        segnaposti.push(m);
      });
      gruppo.addLayers(segnaposti);
      if (segnaposti.length) mappa.fitBounds(gruppo.getBounds(), { padding: [30, 30], maxZoom: 15 });
      else mappa.setView([41.9, 12.5], 6);
      nota.textContent = senza ? senza.toLocaleString('it-IT') + (senza === 1 ? ' asta non ha' : ' aste non hanno') + ' la posizione sulla mappa: ' + (senza === 1 ? 'la trovi' : 'le trovi') + ' nell\'elenco.' : '';
    }).catch(function(){
      nota.textContent = 'La mappa non si è caricata. Controlla la connessione e riprova, oppure guarda le aste nell\'elenco.';
    });
  }
  $('ris-filtri').addEventListener('change', function(){
    var p = parametri(location.hash);
    p.zona = $('r-zona').value.trim(); p.tipo = $('r-tipo').value; p.max = $('r-max').value; p.camere = $('r-camere').value; p.ord = $('r-ord').value;
    delete p.q;
    location.hash = hashCerca(p);
  });
  $('ris-filtri').addEventListener('submit', function(e){ e.preventDefault(); $('ris-filtri').dispatchEvent(new Event('change')); });

  var astaCorrente = null;
  function scheda(id, alModulo){
    mostra('scheda');
    $('sc-errore').hidden = true;
    Promise.all([fetch('dati/aste/' + id + '.json', { cache: 'no-cache' }).then(function(r){ if (!r.ok) throw new Error('nf'); return r.json(); }), carica()])
      .then(function(x){ disegnaScheda(x[0], x[1]); if (alModulo) { $('consulenza').scrollIntoView(); $('c-vai').focus({ preventScroll: true }); } else window.scrollTo(0, 0); })
      .catch(function(){
        $('h-scheda').textContent = 'Asta non trovata';
        $('sc-errore').textContent = 'Questa asta non è tra quelle in programma: potrebbe essere già stata venduta o rinviata. Cerca tra le aste attive o richiedi una consulenza: la prima è sempre gratuita.';
        $('sc-errore').hidden = false;
        window.scrollTo(0, 0);
      });
  }
  function disegnaScheda(a, d){
    astaCorrente = a;
    // consulenza, «segui» e analisi si fanno dall'area personale (accesso o registrazione)
    $('c-vai').href = 'area/?azione=consulenza&asta=' + a.id;
    $('sc-segui').href = 'area/?azione=segui&asta=' + a.id;
    $('sc-analisi').href = 'area/?azione=analisi&asta=' + a.id;
    document.title = a.tip + ' a ' + (a.com || '') + ' · AsteOnline Italia';
    $('sc-zona').href = hashCerca({ zona: a.com || a.prov }); $('sc-zona').textContent = 'Aste a ' + (a.com || a.prov);
    $('sc-n').textContent = 'Asta n. ' + a.id;
    $('sc-etichette').innerHTML = (a.fl === 'nuova' ? '<span class="et rosso">Nuova</span>' : a.fl === 'scadenza' ? '<span class="et rosso">In scadenza</span>' : '') + '<span class="et">' + esc(CAT[a.cat] || 'Immobile') + '</span>' + (a.mod ? '<span class="et">' + esc(a.mod) + '</span>' : '');
    $('h-scheda').textContent = a.tip + ' a ' + (a.com || '') + (a.pr ? ' (' + a.pr + ')' : '');
    $('sc-sotto').textContent = [a.ind, a.trib ? 'Tribunale di ' + a.trib : '', a.rge ? 'RGE ' + a.rge : '', a.lotto ? (/lotto/i.test(a.lotto) ? a.lotto.charAt(0) + a.lotto.slice(1).toLowerCase() : 'Lotto ' + a.lotto) : ''].filter(Boolean).join(' · ');
    // galleria
    var g = '';
    if (a.foto) {
      for (var i = 1; i <= Math.min(a.foto, 4); i++) g += '<a class="' + (i === 1 ? 'grande' : '') + '" href="dati/foto/' + a.id + '/' + i + '.webp" target="_blank" rel="noopener">' + CASA + '<img src="dati/foto/' + a.id + '/' + i + '.webp" alt="Foto ' + i + ' dell\'immobile" loading="' + (i === 1 ? 'eager' : 'lazy') + '" onerror="this.remove()"></a>';
      if (a.foto > 4) g += '<a class="tutte" href="dati/foto/' + a.id + '/5.webp" target="_blank" rel="noopener">Altre foto (' + (a.foto - 4) + ')</a>';
    } else g = '<div class="grande">' + CASA + '</div><div class="senza-foto">Foto non pubblicate sul PVP</div>';
    $('sc-galleria').innerHTML = g;
    $('sc-galleria').classList.toggle('galleria--vuota', !a.foto);
    // sintesi
    var k = [];
    k.push(a.occ === 'libero' ? ['ok', 'Occupazione', 'Libero'] : a.occ === 'occupato' ? ['ko', 'Occupazione', 'Occupato'] : ['wa', 'Occupazione', 'Da verificare']);
    k.push(a.ab === false ? ['ok', 'Difformità', 'Nessuna in perizia'] : a.ab === true ? ['ko', 'Difformità', 'Segnalate in perizia'] : ['wa', 'Difformità', 'Da verificare']);
    if (a.mq) k.push(['', 'Superficie', a.mq + ' m²' + (a.mqTipo ? ' ' + a.mqTipo + (a.mqTipo === 'commerciale' ? '' : '') : '')]);
    if (a.cam) k.push(['', 'Camere', a.cam + (a.bagni ? ' · ' + a.bagni + (a.bagni === 1 ? ' bagno' : ' bagni') : '')]);
    else if (a.vani) k.push(['', 'Vani', String(a.vani).replace('.', ',') + ' vani']);
    if (a.piano) k.push(['', 'Piano', a.piano + (a.pianiEd ? ' su ' + a.pianiEd : '') + (a.asc === true ? ' · ascensore' : a.asc === false ? ' · senza ascensore' : '')]);
    if (a.risc) k.push(['', 'Riscaldamento', a.risc.charAt(0).toUpperCase() + a.risc.slice(1)]);
    if (a.kw && a.kw.length) k.push(['', 'Dotazioni', a.kw.slice(0, 5).join(', ')]);
    if (a.stato) k.push(['', 'Stato dell\'immobile', a.stato.charAt(0).toUpperCase() + a.stato.slice(1)]);
    if (a.anno) k.push(['', 'Anno di costruzione', String(a.anno)]);
    if (a.ape) k.push(['', 'Classe energetica', a.ape]);
    if (a.unita > 1) k.push(['', 'Unità nel lotto', String(a.unita)]);
    $('sc-sintesi').innerHTML = k.map(function(x){ return '<div class="kpi ' + x[0] + '"><span>' + esc(x[1]) + '</span><strong>' + esc(x[2]) + '</strong></div>'; }).join('');
    $('sc-fonte').textContent = a.perizia
      ? (a.perEst
          ? 'Fonte: perizia non pubblicata sul PVP, ripresa dal sito di pubblicità dell\'asta (Fallco Aste) e letta il '
          : 'Fonte: perizia pubblicata sul PVP, letta il ') + data(a.perizia) + '. Quanto pesano le difformità e cosa comportano lo vediamo insieme in consulenza: la prima è sempre gratuita.'
      : a.noPer
        ? 'La perizia di questa asta non è pubblicata sul PVP: occupazione e difformità sono da verificare. La recuperiamo noi: usa «Richiedi consulenza», la prima è sempre gratuita.'
        : 'La perizia di questa asta non è ancora stata analizzata: occupazione e difformità sono da verificare. Possiamo farlo insieme: usa «Richiedi consulenza», la prima è sempre gratuita.';
    // dati della vendita
    var righe = [['Offerta minima', euro(a.off)], ['Prezzo base', euro(a.base)], a.stima ? ['Valore di perizia', euro(a.stima)] : null, a.rialzo ? ['Rilancio minimo', euro(a.rialzo)] : null,
      ['Data e ora', data(a.data) + (ora(a.data) ? ' ore ' + ora(a.data) : '')], a.mod ? ['Modalità', a.mod] : null,
      a.termine ? ['Termine offerte', data(a.termine) + (ora(a.termine) ? ' ore ' + ora(a.termine) : '')] : null,
      a.trib ? ['Tribunale', a.trib] : null, a.rge ? ['Procedura', 'RGE ' + a.rge + (a.lotto ? ' · ' + (/lotto/i.test(a.lotto) ? a.lotto.toLowerCase() : 'Lotto ' + a.lotto) : '')] : null].filter(Boolean);
    $('sc-dati').innerHTML = righe.map(function(r){ return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('');
    $('sc-descr').textContent = a.descrAi || a.descr || 'Descrizione non disponibile: la trovi nell\'avviso di vendita sul PVP.';
    $('sc-descr-pvp').hidden = !(a.descrAi && a.descr);
    $('sc-descr-pvp').textContent = a.descrAi && a.descr ? 'Dall\'avviso di vendita sul PVP: ' + a.descr : '';
    $('sc-descr-fonte').textContent = a.descrAi ? 'Descrizione ricavata dalla perizia.' : '';
    $('sc-pvp').href = a.pvp;
    $('sc-off').textContent = euro(a.off);
    $('sc-base').textContent = 'Prezzo base ' + euro(a.base);
    var diff = a.stima && a.off && a.stima > a.off ? Math.round((1 - a.off / a.stima) * 100) : 0;
    $('sc-stima').hidden = !a.stima;
    $('sc-stima').innerHTML = a.stima ? 'Valore di perizia ' + euro(a.stima) + (diff ? '<br><b>Offerta minima −' + diff + '% sul valore di perizia</b>' : '') : '';
    $('sc-data').textContent = data(a.data) + (ora(a.data) ? ' · ' + ora(a.data) : '');
    $('sc-giorni').textContent = giorniA(a.data);
    var agg = new Date(d.aggiornato);
    $('sc-agg').textContent = 'Dati aggiornati il ' + agg.toLocaleDateString('it-IT') + ' alle ' + agg.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + ' dal PVP';
    applica();
  }
  function erroreDati(){
    $('ris-sintesi').textContent = 'Le aste non sono disponibili in questo momento. Riprova tra poco.';
  }

  function vista(){
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    // vecchi link: #confronto e #asta/{id}/confronto diventano …/consulenza
    // vecchio link #salva (modulo «salva la ricerca», tolto il 16/11/2026): porta alla consulenza
    if (h === 'salva') { h = 'consulenza'; history.replaceState(null, '', '#consulenza'); }
    if (/(^|\/)confronto$/.test(h)) { h = h.replace(/confronto$/, 'consulenza'); history.replaceState(null, '', '#' + h); }
    var m = h.match(/^asta\/(\d+)(\/consulenza)?$/);
    if (m) return scheda(m[1], !!m[2]);
    if (h.indexOf('cerca') === 0) return risultati(parametri(h));
    if (h === 'consulenza') {
      // dalla scheda: il riquadro della consulenza su quell'asta; altrove: l'area personale
      if ($('vista-scheda').hidden) { history.replaceState(null, '', '#home'); location.href = 'area/?azione=consulenza'; return; }
      $('consulenza').scrollIntoView(); $('c-vai').focus({ preventScroll: true }); return;
    }
    document.title = 'AsteOnline Italia · Aste giudiziarie con dati dal PVP';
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
        x.setAttribute('aria-selected', on ? 'true' : 'false');
        x.tabIndex = on ? 0 : -1;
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
    location.hash = hashCerca({ zona: $('f-zona').value.trim(), tipo: TIPI[$('f-tipo').value] || '', max: b, q: $('ai-q').value.trim() });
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
  $('p-annuncio').addEventListener('submit', function(e){
    e.preventDefault();
    var f = this, t = $('f-link').value;
    avviso(f, '');
    carica().then(function(d){
      var m = t.match(/idAnnuncio=(\d+)/i) || t.match(/\b(\d{7})\b/);
      if (m && d.aste.some(function(a){ return String(a.id) === m[1]; })) { location.hash = '#asta/' + m[1]; return; }
      var r = t.match(/\b(\d{1,5})\s*\/\s*(\d{4})\b/), tr = t.match(/tribunale\s+(?:ordinario\s+)?di\s+([A-Za-zÀ-ÿ' ]+?)(?:[,.;\n]|\s{2}|$)/i);
      if (r) {
        var p = { rge: r[1] + '/' + r[2], trib: tr ? tr[1].trim() : '' };
        if (filtra(d.aste, p).length) { location.hash = hashCerca(p); return; }
      }
      // senza dati della procedura: comune + prezzo (base o offerta minima, entro il 2%)
      var prezzi = [];
      (t.match(/(?:€\s*)?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?(?:\s*(?:€|euro))?|(?:€\s*)\d{4,}|\d{4,}\s*(?:€|euro)/gi) || []).forEach(function(x){
        var n = parseInt(x.replace(/,\d+/, '').replace(/\D/g, ''), 10); if (n >= 1000) prezzi.push(n);
      });
      var luogo = capisci(t, d.aste).zona;
      if (prezzi.length) {
        var trovate = d.aste.filter(function(a){
          if (luogo && norm(a.com) !== luogo && norm(a.prov) !== luogo) return false;
          return prezzi.some(function(n){ return [a.base, a.off].some(function(v){ return v && Math.abs(v - n) / n <= 0.02; }); });
        });
        if (trovate.length === 1) { location.hash = '#asta/' + trovate[0].id; return; }
        if (trovate.length > 1 && trovate.length <= 20) { location.hash = hashCerca({ ids: trovate.map(function(a){ return a.id; }).join(',') }); return; }
      }
      avviso(f, /^\s*https?:\/\/\S+\s*$/.test(t)
        ? 'Dal solo link non riusciamo a leggere l\'annuncio: i portali immobiliari non lo permettono. Incolla anche il testo dell\'annuncio (comune e prezzo bastano), oppure mandacelo con «Richiedi consulenza» (la prima è sempre gratuita).'
        : 'Non riconosciamo questo annuncio tra le aste in programma. Controlla che ci siano comune e prezzo, oppure mandacelo con «Richiedi consulenza» e lo verifichiamo noi: la prima consulenza è sempre gratuita.');
    });
  });

  window.addEventListener('hashchange', vista);
  vista();
})();

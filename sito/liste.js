/* Moduli delle liste (Daniele, 11/12/2026): libro.html («Avvisami all'uscita») e il-prezzo-basso-non-basta.html
   (ebook solo per email). Invia a iscrizione.php nome, email, consenso e i parametri della campagna (utm_*),
   letti dall'indirizzo d'arrivo e tenuti per la visita anche se si cambia pagina. */
(function(){
  var f = document.querySelector('form[data-lista]'); if (!f) return;
  var $ = function(i){ return document.getElementById(i); }, avvio = Date.now();
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'], utm = {};
  try { utm = JSON.parse(sessionStorage.getItem('aoi-utm') || '{}') || {}; } catch (e) {}
  try {
    var q = new URLSearchParams(location.search), nuovi = {};
    UTM.forEach(function(k){ var v = q.get(k); if (v) nuovi[k] = v.slice(0, 150); });
    if (Object.keys(nuovi).length) { utm = nuovi; sessionStorage.setItem('aoi-utm', JSON.stringify(utm)); }
  } catch (e) {}
  function err(id, t){ var b = $(id); b.textContent = t || ''; b.hidden = !t; return !!t; }
  // es. mario.rossi@gmail.com → m•••••••••i@gmail.com
  function maschera(e){ var i = e.indexOf('@'); if (i < 1) return e; var u = e.slice(0, i);
    return u.length < 3 ? u.charAt(0) + '•••' + e.slice(i) : u.charAt(0) + new Array(Math.max(u.length - 1, 4)).join('•') + u.charAt(u.length - 1) + e.slice(i); }
  f.addEventListener('submit', function(e){
    e.preventDefault();
    var nome = $('l-nome').value.trim(), email = $('l-email').value.trim(), tel = $('l-tel').value.trim();
    var e1 = err('l-nome-err', nome ? '' : 'Scrivi il tuo nome.');
    var e2 = err('l-email-err', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'Scrivi un indirizzo email valido.');
    // telefono facoltativo, italiano: +39 / 0039 facoltativo, poi cellulare (3…) o fisso (0…)
    var t = tel.replace(/[\s.()\/-]/g, '');
    var e4 = err('l-tel-err', !t || /^(\+39|0039)?(3\d{8,9}|0\d{5,10})$/.test(t) ? '' : 'Scrivi un numero italiano, per esempio 333 123 4567, oppure lascia vuoto.');
    var e3 = err('l-ok-err', $('l-ok').checked ? '' : 'Per continuare spunta la casella del consenso: è obbligatoria.');
    if (e1 || e2 || e3 || e4) { $('l-stato').textContent = 'Controlla i campi indicati.'; (e1 ? $('l-nome') : e2 ? $('l-email') : e4 ? $('l-tel') : $('l-ok')).focus(); return; }
    var b = f.querySelector('button[type=submit]'), d = new FormData();
    d.append('lista', f.getAttribute('data-lista')); d.append('nome', nome); d.append('email', email); if (t) d.append('telefono', t); d.append('consenso', '1'); if ($('l-consulenza').checked) d.append('consulenza', '1');
    d.append('sito_web', $('l-sito').value); d.append('secondi', String(Math.round((Date.now() - avvio) / 1000)));
    d.append('pagina', location.pathname.slice(0, 200));
    UTM.forEach(function(k){ if (utm[k]) d.append(k, utm[k]); });
    b.disabled = true; $('l-stato').textContent = 'Invio in corso…';
    fetch('iscrizione.php', { method: 'POST', body: d }).then(function(r){ return r.json().catch(function(){ return { ok: false }; }); }).then(function(x){
      if (!x.ok) throw new Error(x.errore || '');
      var ok = $('l-fatto'); ok.querySelector('[data-email]').textContent = maschera(email);
      f.hidden = true; ok.hidden = false; ok.focus();
    }).catch(function(er){ $('l-stato').textContent = er.message || 'Non siamo riusciti a completare l\'iscrizione. Riprova tra qualche minuto.'; })
      .then(function(){ b.disabled = false; });
  });
})();

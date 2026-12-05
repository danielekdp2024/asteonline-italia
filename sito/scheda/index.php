<?php
/**
 * AsteOnline Italia: pagina della scheda di una richiesta di analisi  →  /scheda/?c=<codice>
 *
 * Il codice (32 caratteri esadecimali, generato dal database) arriva al cliente nell'email e nella pagina di analisi.
 * Lo stato si legge con la funzione richiesta_stato (migration 0013), chiamata con la chiave anon di Supabase, che può
 * eseguire SOLO richiesta_crea e richiesta_stato. Le impostazioni sono le stesse di analizza.php: `impostazioni-coda.php`,
 * caricato una volta a mano su Aruba (vedi `impostazioni-coda.esempio.php`), mai nel repo. Dove lo cerca, in ordine:
 * variabile d'ambiente ANALISI_IMPOSTAZIONI; due cartelle sopra questa (su Aruba /www.dominio/, sopra /prova/scheda/);
 * la cartella sopra.
 *
 * Quando la richiesta è pronta, la scheda è già pronta in HTML nell'esito (`esito.pagina`, scritta dal servizio sul
 * Mac mini con tutti i testi protetti): qui si mostra così com'è, con una Content-Security-Policy che non permette
 * script, moduli né risorse esterne. Negli altri stati: pagina di attesa (si aggiorna da sola), asta non trovata, errore.
 * Mai dati personali: l'esito non contiene l'email del cliente.
 */
declare(strict_types=1);
header('X-Robots-Tag: noindex, nofollow');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');   // il codice è nell'indirizzo: non deve finire nei siti linkati
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
header('Content-Type: text/html; charset=utf-8');

const SITO = '..';   // la home del sito, relativa a /scheda/

function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

/** Pagina semplice con lo stile della scheda. $aggiorna: secondi per ricaricare (0 = mai). */
function pagina(int $http, string $titolo, string $corpo, int $aggiorna = 0): void {
  http_response_code($http);
  $refresh = $aggiorna > 0 ? '<meta http-equiv="refresh" content="' . $aggiorna . '">' : '';
  echo '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    . '<meta name="robots" content="noindex">' . $refresh . '<title>' . h($titolo) . ' · AsteOnline Italia</title><style>'
    . 'body{margin:0;background:#ECEEF1;color:#20262E;font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif}'
    . '.w{max-width:720px;margin:0 auto;padding:16px}.c{background:#fff;border:1px solid #D9DDE3;border-radius:10px;padding:18px;margin:0 0 14px}'
    . 'h1{font-size:22px;margin:4px 0 10px;color:#0C2A52}.m{color:#44546B;font-size:14px}a{color:#C73A22}'
    . '.b{display:inline-block;background:#C73A22;color:#fff;text-decoration:none;font-weight:600;border-radius:8px;padding:12px 20px}'
    . '</style></head><body><div class="w"><div class="c"><h1>' . h($titolo) . '</h1>' . $corpo . '</div>'
    . '<p class="m"><a href="' . SITO . '/">AsteOnline Italia</a> · <a href="' . SITO . '/privacy.html">Informativa privacy</a></p>'
    . '</div></body></html>';
  exit;
}
function consulenza(): string {
  return '<p><a class="b" href="' . SITO . '/#consulenza">Richiedi la consulenza gratuita</a></p>';
}

// ── codice ──
$codice = isset($_GET['c']) && is_string($_GET['c']) ? $_GET['c'] : '';
if (!preg_match('/^[a-f0-9]{32}$/', $codice))
  pagina(404, 'Scheda non trovata', '<p>Il link non è completo o non è valido. Controlla di averlo copiato per intero dall\'email.</p>');

// ── impostazioni ──
$percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__, 2) . '/impostazioni-coda.php', dirname(__DIR__) . '/impostazioni-coda.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
if (!is_array($imp) || empty($imp['supabase_url']) || empty($imp['anon_key']))
  pagina(503, 'Servizio non ancora attivo', '<p>Le schede non sono ancora consultabili. Riprova più tardi.</p>');

// ── stato della richiesta ──
$ch = curl_init(rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/richiesta_stato');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_POSTFIELDS => json_encode(['p_codice' => $codice]),
  CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'apikey: ' . $imp['anon_key'], 'Authorization: Bearer ' . $imp['anon_key']],
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_CONNECTTIMEOUT => 5,
  CURLOPT_TIMEOUT => 10,
]);
$corpo = curl_exec($ch);
$http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
$r = ($corpo !== false && $http >= 200 && $http < 300) ? json_decode((string) $corpo, true) : null;
if (!is_array($r))
  pagina(503, 'Un momento', '<p>Il servizio non risponde in questo momento. La pagina riprova da sola tra un minuto.</p>', 60);
if (empty($r['ok']))
  pagina(404, 'Scheda non trovata', '<p>Non troviamo questa richiesta. Le schede restano consultabili per un periodo limitato: se è passato '
    . 'molto tempo, puoi inviare di nuovo il link dell\'annuncio dal sito.</p><p><a href="' . SITO . '/">Vai al sito</a></p>');

$stato = (string) ($r['stato'] ?? '');
$esito = is_array($r['esito'] ?? null) ? $r['esito'] : [];

switch ($stato) {
  case 'pronta':
    if (isset($esito['pagina']) && is_string($esito['pagina']) && str_starts_with($esito['pagina'], '<!doctype html>')) {
      echo $esito['pagina'];   // HTML costruito dal servizio (testi già protetti); la CSP qui sopra blocca script e risorse esterne
      exit;
    }
    pagina(200, 'Scheda pronta', '<p>La scheda è pronta, ma non riusciamo a mostrarla qui. Scrivici o chiedi la consulenza gratuita.</p>' . consulenza());
  case 'in_coda':
  case 'in_lettura':
  case 'in_ricerca_perizia':
    $pos = isset($r['posizione']) && is_int($r['posizione']) ? $r['posizione'] : null;
    $testo = '<p>Stiamo preparando la tua scheda: leggiamo l\'annuncio, cerchiamo l\'asta e la perizia. Di solito servono pochi minuti.</p>';
    if ($pos !== null && $pos > 1) $testo .= '<p>Richieste prima della tua: ' . ($pos - 1) . '.</p>';
    if (empty($r['servizio_attivo'])) $testo .= '<p class="m">Il servizio è momentaneamente fermo: riprende a breve e la tua richiesta non va persa.</p>';
    $testo .= '<p class="m">Questa pagina si aggiorna da sola. Ti mandiamo anche un\'email quando la scheda è pronta.</p>';
    pagina(200, 'Scheda in preparazione', $testo, 30);
  case 'non_trovata':
    $msg = isset($esito['messaggio']) && is_string($esito['messaggio']) && $esito['messaggio'] !== ''
      ? mb_strtoupper(mb_substr($esito['messaggio'], 0, 1)) . mb_substr($esito['messaggio'], 1) . '.'
      : (($esito['fase'] ?? '') === 'non_e_un_asta'
          ? 'L\'annuncio non sembra riguardare un immobile in vendita all\'asta.'
          : 'Non siamo riusciti a collegare l\'annuncio a un\'asta attiva.');
    pagina(200, 'Asta non trovata', '<p>' . h($msg) . '</p><p>Possiamo verificarlo noi: la consulenza è gratuita e senza impegno.</p>' . consulenza());
  default:   // errore o stato sconosciuto
    pagina(200, 'Scheda non disponibile', '<p>Non siamo riusciti a preparare la scheda per questo annuncio. Ci scusiamo: '
      . 'possiamo esaminarlo noi, gratuitamente.</p>' . consulenza());
}

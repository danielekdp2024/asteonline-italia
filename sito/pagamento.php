<?php
/**
 * AsteOnline Italia: pagamento delle schede (Stripe Checkout, prima in modalità di prova).
 *
 *   GET  ?listino=1          → {ok, prodotti:[{prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente}]}
 *   POST email, prodotto, fatturazione (JSON), consenso_recesso=1, richiesta (facoltativa), sito_web (trappola), secondi
 *                            → {ok, codice}
 *   GET  ?codice=…           → {ok, stato, url_checkout (solo quando pronta), saldo (solo dopo il pagamento), servizio_attivo,
 *                               portale (link fisso del portale clienti di Stripe, se impostato: `url_portale_clienti`)}
 *
 * Questo file NON parla con Stripe e non conosce chiavi di Stripe: scrive la richiesta di pagamento nel database
 * (funzione pagamento_crea, migration 0016) e il servizio sul Mac mini crea la pagina di Stripe Checkout.
 * Il pagamento con carta avviene interamente sulla pagina di Stripe: qui non passano mai dati della carta.
 * Usa le stesse impostazioni di analizza.php (`impostazioni-coda.php`, con la chiave anon di Supabase).
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

const MAX_ORA = 10;
const ERRORI = [
  'email_non_valida' => [400, 'Scrivi un indirizzo email valido.'],
  'prodotto_non_valido' => [400, 'Scegli uno dei pacchetti.'],
  'consenso_recesso_mancante' => [400, 'Per procedere devi spuntare la casella sull\'inizio immediato del servizio.'],
  'tipo_mancante' => [400, 'Indica se la fattura è per un privato o per un\'azienda.'],
  'nome_mancante' => [400, 'Scrivi nome e cognome.'],
  'codice_fiscale_non_valido' => [400, 'Il codice fiscale non è valido: controllalo.'],
  'ragione_sociale_mancante' => [400, 'Scrivi la ragione sociale.'],
  'partita_iva_non_valida' => [400, 'La partita IVA non è valida: controllala.'],
  'sdi_o_pec_mancante' => [400, 'Scrivi il codice destinatario (7 caratteri) oppure la PEC.'],
  'indirizzo_incompleto' => [400, 'Completa l\'indirizzo: via e numero, CAP di 5 cifre, comune e sigla della provincia.'],
  'campo_troppo_lungo' => [400, 'Uno dei campi è troppo lungo.'],
  'richiesta_non_trovata' => [400, 'Non troviamo la richiesta da sbloccare con questa email: usa la stessa email della richiesta.'],
  'troppe_richieste' => [429, 'Troppi tentativi: riprova tra un\'ora.'],
  'limite_giornaliero' => [503, 'In questo momento riceviamo troppe richieste. Riprova tra qualche ora.'],
  'non_autorizzato' => [503, 'Il servizio non è disponibile in questo momento. Riprova più tardi.'],
  'ambiente_sbagliato' => [503, 'Il sito e il database sono di ambienti diversi (prova e produzione): nessun dato è stato salvato.'],
  'richiesta_non_valida' => [400, 'Richiesta non valida.'],
  'non_trovato' => [404, 'Pagamento non trovato.'],
  'codice_non_valido' => [400, 'Il codice promozionale non è valido o è scaduto: controllalo o lascia vuoto il campo.'],
  'codice_gia_usato' => [400, 'Questo codice promozionale è già stato usato con questa email: lascia vuoto il campo per acquistare.'],
  'codice_solo_pacchetti' => [400, 'Il codice promozionale vale solo per i pacchetti di {{PRODOTTI}}, non per l\'abbonamento.'],
];
const CAMPI_FATTURA = ['tipo', 'nome', 'cognome', 'codice_fiscale', 'ragione_sociale', 'partita_iva', 'sdi', 'pec',
                       'indirizzo', 'cap', 'comune', 'provincia', 'nazione'];

function rispondi(int $codice, array $dati): void { http_response_code($codice); echo json_encode($dati, JSON_UNESCAPED_UNICODE); exit; }
function errore(int $codice, string $testo): void { rispondi($codice, ['ok' => false, 'errore' => $testo]); }
function pulisci($v, int $max): string {
  $v = is_string($v) ? trim($v) : '';
  $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
  return mb_substr($v, 0, $max);
}
function campo(string $nome, int $max): string { return pulisci($_POST[$nome] ?? '', $max); }

$percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-coda.php', __DIR__ . '/impostazioni-coda.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
if (!is_array($imp) || empty($imp['supabase_url']) || empty($imp['anon_key']))
  errore(500, 'Il pagamento non è ancora attivo. Riprova più tardi.');
// ── ambiente (17/12/2026) ── Sul sito di prova il workflow «Sito di prova» carica ambiente-sito.php, che vale 'prova'.
// Le impostazioni devono dichiarare lo stesso ambiente ('ambiente' => 'prova'): un file copiato dalla produzione non
// viene usato, e viceversa. Il database ricontrolla con l'intestazione x-aoi-ambiente (migrazione 0026).
$ambiente = @is_readable(__DIR__ . '/ambiente-sito.php') ? (string) (require __DIR__ . '/ambiente-sito.php') : 'produzione';
if (!in_array($ambiente, ['produzione', 'prova'], true) || ($imp['ambiente'] ?? 'produzione') !== $ambiente
    || ($ambiente === 'prova' && empty($imp['sale_ip'])))
  errore(500, 'Sito «' . $ambiente . '»: le impostazioni sono di un altro ambiente o incomplete. Nessun dato è stato inviato.');
$imp['ambiente'] = $ambiente;

function rpc(array $imp, string $funzione, array $argomenti) {
  $ch = curl_init(rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/' . $funzione);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode((object) $argomenti, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json', 'apikey: ' . $imp['anon_key'], 'Authorization: Bearer ' . $imp['anon_key'],
        'x-aoi-ambiente: ' . $imp['ambiente']],   // il database rifiuta le chiamate di un altro ambiente (migrazione 0026)
      // firma del sito (migrazione 0022): il database, quando è attivata, rifiuta le chiamate che non la portano
      !empty($imp['firma_db']) ? ['x-aoi-firma: ' . $imp['firma_db']] : []),
    CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 10,
  ]);
  $corpo = curl_exec($ch);
  $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $GLOBALS['aoi_causa'] = $corpo === false ? 'curl ' . curl_errno($ch) : 'http ' . $http;
  if ($corpo === false || $http < 200 || $http >= 300) return null;
  return json_decode((string) $corpo, true);
}
/** Solo sul sito di prova: il TIPO di errore dell'ultima chiamata al database («http 401», «curl 6»), mai indirizzi né
 *  chiavi. Serve a capire dalla pagina se indirizzo o chiave scritti a mano in impostazioni-coda.php sono sbagliati. */
function causa_prova(array $imp): array {
  return ($imp['ambiente'] ?? '') === 'prova' && isset($GLOBALS['aoi_causa']) ? ['causa' => $GLOBALS['aoi_causa']] : [];
}
function risposta_funzione($r): void {
  global $imp;
  if (!is_array($r)) rispondi(502, ['ok' => false, 'errore' => 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.'] + causa_prova($imp));
  if (!empty($r['ok'])) rispondi(200, $r);
  [$http, $testo] = ERRORI[$r['errore'] ?? ''] ?? [400, 'Richiesta non valida.'];
  errore($http, $testo);
}

$metodo = $_SERVER['REQUEST_METHOD'] ?? '';
if ($metodo === 'GET') {
  if (isset($_GET['listino'])) {
    $l = rpc($imp, 'listino_pubblico', []);
    if (!is_array($l)) rispondi(502, ['ok' => false, 'errore' => 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.'] + causa_prova($imp));
    rispondi(200, ['ok' => true, 'prodotti' => $l]);
  }
  // codice omaggio: il modulo chiede se vale, per nascondere i dati di fatturazione (totale 0 €)
  if (isset($_GET['promo'])) {
    $promo = is_string($_GET['promo']) ? strtoupper(str_replace(' ', '', $_GET['promo'])) : '';
    if (!preg_match('/^[A-Z0-9]{3,30}$/', $promo)) rispondi(200, ['ok' => true, 'valido' => false]);
    $o = rpc($imp, 'omaggio_info', ['p_codice' => $promo]);
    if (!is_array($o)) errore(502, 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.');
    rispondi(200, array_intersect_key($o, array_flip(['ok', 'valido', 'codice', 'schede', 'scade_il'])));
  }
  $codice = isset($_GET['codice']) && is_string($_GET['codice']) ? $_GET['codice'] : '';
  if (!preg_match('/^[a-f0-9]{32}$/', $codice)) errore(400, 'Codice non valido.');
  $r = rpc($imp, 'pagamento_stato', ['p_codice' => $codice]);
  if (is_array($r) && !empty($r['ok'])) {
    $r = array_intersect_key($r, array_flip(['ok', 'stato', 'url_checkout', 'saldo', 'servizio_attivo', 'omaggio', 'motivo']));
    // ordine a 0 € con codice omaggio: solo codice, numero di schede e scadenza
    if (isset($r['omaggio'])) $r['omaggio'] = is_array($r['omaggio']) ? array_intersect_key($r['omaggio'], array_flip(['codice', 'schede', 'scade_il'])) : null;
    if (isset($r['url_checkout']) && !preg_match('~^https://checkout\.stripe\.com/~', (string) $r['url_checkout'])) unset($r['url_checkout']);
    $portale = (string) ($imp['url_portale_clienti'] ?? '');
    if (($r['stato'] ?? '') === 'pagato' && preg_match('~^https://billing\.stripe\.com/p/login/[A-Za-z0-9_]+$~', $portale)) $r['portale'] = $portale;
  }
  risposta_funzione($r);
}
if ($metodo !== 'POST') errore(405, 'Metodo non consentito.');

if (campo('sito_web', 200) !== '') errore(400, 'Richiesta non valida.');
if ((int) campo('secondi', 10) < 3) errore(400, 'Invio troppo rapido: attendi qualche secondo e riprova.');
$email = campo('email', 200);
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) errore(400, ERRORI['email_non_valida'][1]);
$prodotto = campo('prodotto', 30);
$consenso = campo('consenso_recesso', 5) === '1';   // casella NON preselezionata: deve spuntarla il cliente
if (!$consenso) errore(400, ERRORI['consenso_recesso_mancante'][1]);
$grezzo = json_decode(campo('fatturazione', 4000) ?: '{}', true);
if (!is_array($grezzo)) $grezzo = [];
$fattura = [];
foreach (CAMPI_FATTURA as $k) {
  $v = pulisci($grezzo[$k] ?? '', 200);
  if ($v !== '') $fattura[$k] = in_array($k, ['codice_fiscale', 'partita_iva', 'sdi', 'provincia'], true) ? strtoupper(str_replace(' ', '', $v)) : $v;
}
// codice omaggio (Daniele 11/12): lo controllano il database e il servizio, senza passare da Stripe
$codicePromo = strtoupper(str_replace(' ', '', campo('codice_promo', 40)));
if ($codicePromo !== '' && !preg_match('/^[A-Z0-9]{3,30}$/', $codicePromo)) errore(400, ERRORI['codice_non_valido'][1]);
$richiesta = campo('richiesta', 40);
if ($richiesta !== '' && !preg_match('/^[a-f0-9]{32}$/', $richiesta)) $richiesta = '';

$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$cartella = $imp['cartella_limiti'] ?? sys_get_temp_dir();
$fileLimite = rtrim((string) $cartella, '/') . '/aoi-pagamento-' . hash('sha256', $ip . '|aoi') . '.json';
$adesso = time();
$invii = @is_readable($fileLimite) ? (json_decode((string) @file_get_contents($fileLimite), true) ?: []) : [];
$invii = array_values(array_filter($invii, fn($t) => is_int($t) && $t > $adesso - 3600));
if (count($invii) >= MAX_ORA) errore(429, ERRORI['troppe_richieste'][1]);

$r = rpc($imp, 'pagamento_crea', [
  'p_email' => $email, 'p_prodotto' => $prodotto, 'p_fatturazione' => $fattura, 'p_consenso_recesso' => true,
  'p_richiesta_codice' => $richiesta !== '' ? $richiesta : null,
  'p_ip_hash' => hash('sha256', $ip . '|' . ($imp['sale_ip'] ?? 'aoi')),
  'p_codice_promo' => $codicePromo !== '' ? $codicePromo : null,
]);
if (is_array($r) && !empty($r['ok'])) { $invii[] = $adesso; @file_put_contents($fileLimite, json_encode($invii), LOCK_EX); }
risposta_funzione($r);

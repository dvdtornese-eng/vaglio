<?php
/** Per `php -S`: chiude lib/ e i file nascosti, come fa il cancello del sito. */
// non parse_url: in «//lib/rete.php» leggerebbe «lib» come host
$p = rawurldecode(explode('?', $_SERVER['REQUEST_URI'], 2)[0]);
if (preg_match('#(^|/)(lib/|\.)#i', $p)) { http_response_code(404); exit; }
return false;

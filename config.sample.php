<?php
/**
 * config.sample.php — Modèle de configuration pour GeoRando
 * ===========================================================
 * Copiez ce fichier en "config.php" et modifiez les valeurs.
 *
 *   cp config.sample.php config.php
 */

if (!defined('GEORANDO_CONFIG')) {
    if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'config.php') {
        http_response_code(403);
        exit('Accès interdit');
    }
}

define('GEORANDO_CONFIG', true);

$config = [
    // Mot de passe exigé pour les actions protégées (upload, création, suppression)
    'password' => 'CHANGER_MOI',
];

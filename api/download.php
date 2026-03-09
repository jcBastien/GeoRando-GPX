<?php
$location = $_GET['location'] ?? '';
$file     = $_GET['file']     ?? '';

// Security: no path traversal
foreach ([$location, $file] as $val) {
    if (strpos($val, '..') !== false || strpos($val, '/') !== false || strpos($val, '\\') !== false || $val === '') {
        http_response_code(400);
        exit('Paramètre invalide');
    }
}

$datasDir = realpath(__DIR__ . '/../Datas');
$filepath = $datasDir . '/' . $location . '/' . $file;

if (!file_exists($filepath) || !is_file($filepath)) {
    http_response_code(404);
    exit('Fichier introuvable');
}

// Force download
header('Content-Type: application/gpx+xml');
header('Content-Disposition: attachment; filename="' . rawurlencode($file) . '"');
header('Content-Length: ' . filesize($filepath));
header('Cache-Control: no-cache');
readfile($filepath);

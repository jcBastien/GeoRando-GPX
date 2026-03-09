<?php
/**
 * api/delete.php — Suppression d'un fichier GPX
 * =====================================================
 * Supprime définitivement un fichier .gpx d'un lieu.
 * Cette action est irréversible et protégée par mot de passe.
 *
 * Méthode  : POST
 * Corps    : JSON { "password": "...", "location": "...", "filename": "..." }
 * Réponses :
 *   200 { "success": true, "message": "..." }
 *   400 → paramètres invalides ou extension non autorisée
 *   401 → mot de passe incorrect
 *   404 → fichier introuvable
 *   405 → méthode HTTP incorrecte
 *   500 → impossible de supprimer le fichier (permissions serveur)
 */

header('Content-Type: application/json; charset=utf-8');

// Seule la méthode POST est autorisée
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Méthode non autorisée']);
    exit;
}

require_once __DIR__ . '/../config.php';

// Lecture du corps JSON
$input    = json_decode(file_get_contents('php://input'), true);
$password = $input['password'] ?? '';
$location = $input['location'] ?? ''; // nom du dossier (ex : "Chavaroux")
$filename = $input['filename'] ?? ''; // nom du fichier (ex : "Chavaroux.20240319.gpx")

// Vérification du mot de passe
if ($password !== $config['password']) {
    http_response_code(401);
    echo json_encode(['error' => 'Mot de passe incorrect']);
    exit;
}

// Sécurité : chaque paramètre ne doit pas être vide ni contenir
// de séquences de traversée de répertoire (path traversal attack)
foreach ([$location, $filename] as $val) {
    if ($val === '' ||
        strpos($val, '..') !== false ||
        strpos($val, '/')  !== false ||
        strpos($val, '\\') !== false) {
        http_response_code(400);
        echo json_encode(['error' => 'Paramètre invalide']);
        exit;
    }
}

// Sécurité supplémentaire : on ne supprime que des fichiers .gpx
if (strtolower(pathinfo($filename, PATHINFO_EXTENSION)) !== 'gpx') {
    http_response_code(400);
    echo json_encode(['error' => 'Seuls les fichiers .gpx peuvent être supprimés']);
    exit;
}

// Construction du chemin absolu vers le fichier à supprimer
$datasDir = realpath(__DIR__ . '/../Datas');
$filepath = $datasDir . '/' . $location . '/' . $filename;

// Vérifie que le fichier existe bien (et n'est pas un dossier)
if (!file_exists($filepath) || !is_file($filepath)) {
    http_response_code(404);
    echo json_encode(['error' => 'Fichier introuvable']);
    exit;
}

// Suppression définitive du fichier
if (!unlink($filepath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Impossible de supprimer le fichier']);
    exit;
}

echo json_encode([
    'success' => true,
    'message' => "\"$filename\" supprimé de \"$location\"",
]);

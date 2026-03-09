<?php
/**
 * api/add_location.php — Créer un nouveau lieu
 * =====================================================
 * Crée un nouveau sous-répertoire dans Datas/ pour accueillir
 * des fichiers GPX d'un nouveau lieu géographique.
 *
 * Méthode  : POST
 * Corps    : JSON { "password": "...", "name": "Nom du lieu" }
 * Réponses :
 *   200 { "success": true, "name": "...", "message": "..." }
 *   400 → paramètre manquant ou nom invalide
 *   401 → mot de passe incorrect
 *   405 → méthode HTTP incorrecte
 *   409 → le lieu existe déjà (conflit)
 *   500 → impossible de créer le dossier (permissions serveur)
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST');
header('Access-Control-Allow-Headers: Content-Type');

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
$name     = trim($input['name'] ?? '');

// Vérification du mot de passe
if ($password !== $config['password']) {
    http_response_code(401);
    echo json_encode(['error' => 'Mot de passe incorrect']);
    exit;
}

// Validation du nom : doit être non vide
if (empty($name)) {
    http_response_code(400);
    echo json_encode(['error' => 'Nom du lieu requis']);
    exit;
}

// Sécurité : refuse les noms qui contiendraient des traversées de répertoire
// (ex : "../../etc" serait dangereux), des slashes, ou des noms trop longs
if (strpos($name, '..') !== false ||
    strpos($name, '/')  !== false ||
    strpos($name, '\\') !== false ||
    strlen($name) > 100) {
    http_response_code(400);
    echo json_encode(['error' => 'Nom de lieu invalide']);
    exit;
}

$datasDir = realpath(__DIR__ . '/../Datas');
$newDir   = $datasDir . '/' . $name;

// Vérifie que le dossier n'existe pas déjà
if (is_dir($newDir)) {
    http_response_code(409); // 409 Conflict
    echo json_encode(['error' => 'Ce lieu existe déjà']);
    exit;
}

// Création du dossier avec les permissions 0755
// (lecture/exécution pour tous, écriture pour le propriétaire)
if (!mkdir($newDir, 0755, true)) {
    http_response_code(500);
    echo json_encode(['error' => 'Impossible de créer le répertoire']);
    exit;
}

echo json_encode([
    'success' => true,
    'name'    => $name,
    'message' => "Le lieu \"$name\" a été créé avec succès",
]);

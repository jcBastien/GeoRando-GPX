<?php
/**
 * api/auth.php — Vérification du mot de passe
 * =====================================================
 * Endpoint utilisé par le frontend pour vérifier que l'utilisateur
 * connaît le mot de passe avant d'effectuer une action protégée
 * (upload, création de lieu, suppression).
 *
 * Méthode  : POST
 * Corps    : JSON { "password": "..." }
 * Réponses :
 *   200 { "success": true }          → mot de passe correct
 *   401 { "error": "..." }           → mot de passe incorrect
 *   405 { "error": "..." }           → méthode HTTP incorrecte
 *
 * Côté JS : une fois le mot de passe validé, il est stocké dans
 * sessionStorage pour ne pas redemander à chaque action.
 */

header('Content-Type: application/json; charset=utf-8');

// Seule la méthode POST est autorisée
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Méthode non autorisée']);
    exit;
}

// Chargement du mot de passe de référence depuis config.php
require_once __DIR__ . '/../config.php';

// Lecture du corps de la requête (JSON)
$input    = json_decode(file_get_contents('php://input'), true);
$password = $input['password'] ?? '';

// Comparaison stricte avec le mot de passe configuré
if ($password === $config['password']) {
    echo json_encode(['success' => true]);
} else {
    http_response_code(401);
    echo json_encode(['error' => 'Mot de passe incorrect']);
}

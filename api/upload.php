<?php
/**
 * api/upload.php — Upload d'un fichier GPX
 * =====================================================
 * Reçoit un fichier .gpx via un formulaire multipart et le dépose
 * dans le dossier Datas/<lieu>/ après plusieurs validations.
 *
 * Méthode  : POST (multipart/form-data)
 * Champs   :
 *   - password    : mot de passe de protection
 *   - location    : nom du lieu de destination (dossier existant)
 *   - gpx_file    : le fichier .gpx à uploader
 *
 * Réponses :
 *   200 { "success": true, "filename": "...", "location": "...", "message": "..." }
 *   400 → validation échouée (mauvais lieu, mauvaise extension, pas de GPX valide…)
 *   401 → mot de passe incorrect
 *   404 → lieu introuvable
 *   405 → méthode HTTP incorrecte
 *   500 → erreur serveur lors du déplacement du fichier
 *
 * Gestion des doublons : si un fichier du même nom existe déjà,
 * un suffixe _1, _2, … est ajouté automatiquement.
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

// Seule la méthode POST est autorisée
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Méthode non autorisée']);
    exit;
}

require_once __DIR__ . '/../config.php';

// ── 1. Vérification du mot de passe ──────────────────────────────────────────
$password = trim($_POST['password'] ?? '');
if ($password !== $config['password']) {
    http_response_code(401);
    echo json_encode(['error' => 'Mot de passe incorrect']);
    exit;
}

// ── 2. Vérification du lieu de destination ───────────────────────────────────
$location = trim($_POST['location'] ?? '');
if (empty($location)) {
    http_response_code(400);
    echo json_encode(['error' => 'Lieu requis']);
    exit;
}

// Sécurité : refuse les noms contenant des traversées de répertoire
if (strpos($location, '..') !== false ||
    strpos($location, '/')  !== false ||
    strpos($location, '\\') !== false) {
    http_response_code(400);
    echo json_encode(['error' => 'Lieu invalide']);
    exit;
}

$datasDir    = realpath(__DIR__ . '/../Datas');
$locationDir = $datasDir . '/' . $location;

// Vérifie que le dossier du lieu existe bien
if (!is_dir($locationDir)) {
    http_response_code(404);
    echo json_encode(['error' => 'Lieu introuvable']);
    exit;
}

// ── 3. Vérification du fichier uploadé ───────────────────────────────────────
// PHP remplit $_FILES en cas d'erreur avec un code d'erreur
if (!isset($_FILES['gpx_file']) || $_FILES['gpx_file']['error'] !== UPLOAD_ERR_OK) {
    // Messages d'erreur lisibles pour chaque code PHP
    $uploadErrors = [
        UPLOAD_ERR_INI_SIZE   => 'Fichier trop volumineux (limite serveur)',
        UPLOAD_ERR_FORM_SIZE  => 'Fichier trop volumineux',
        UPLOAD_ERR_PARTIAL    => 'Upload partiel',
        UPLOAD_ERR_NO_FILE    => 'Aucun fichier sélectionné',
        UPLOAD_ERR_NO_TMP_DIR => 'Répertoire temporaire manquant',
        UPLOAD_ERR_CANT_WRITE => 'Impossible d\'écrire le fichier',
        UPLOAD_ERR_EXTENSION  => 'Extension PHP bloquante',
    ];
    $errorCode = $_FILES['gpx_file']['error'] ?? UPLOAD_ERR_NO_FILE;
    $msg = $uploadErrors[$errorCode] ?? 'Erreur d\'upload';
    http_response_code(400);
    echo json_encode(['error' => $msg]);
    exit;
}

$file     = $_FILES['gpx_file'];
$origName = $file['name'];     // nom original du fichier (fourni par le navigateur)
$tmpPath  = $file['tmp_name']; // chemin temporaire où PHP a stocké le fichier

// ── 4. Validation de l'extension ─────────────────────────────────────────────
$ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
if ($ext !== 'gpx') {
    http_response_code(400);
    echo json_encode(['error' => 'Seuls les fichiers .gpx sont acceptés']);
    exit;
}

// ── 5. Validation du contenu GPX ─────────────────────────────────────────────
// Vérification minimale : le fichier doit contenir les balises GPX de base
$content = file_get_contents($tmpPath);
if (strpos($content, '<gpx') === false || strpos($content, 'trkpt') === false) {
    http_response_code(400);
    echo json_encode(['error' => 'Le fichier ne semble pas être un fichier GPX valide']);
    exit;
}

// ── 6. Nettoyage du nom de fichier ───────────────────────────────────────────
// On conserve les caractères alphanumériques, tirets, points,
// apostrophes et lettres accentuées françaises.
// Tous les autres caractères (espaces, caractères spéciaux…) → underscore
$safeName = preg_replace('/[^\w\.\-\' àâäéèêëîïôùûüç]/u', '_', $origName);
$safeName = preg_replace('/_+/', '_', $safeName); // fusion des underscores multiples
$destPath = $locationDir . '/' . $safeName;

// ── 7. Gestion des doublons ───────────────────────────────────────────────────
// Si un fichier de même nom existe déjà, on ajoute un suffixe numérique
if (file_exists($destPath)) {
    $base   = basename($safeName, '.gpx');
    $suffix = 1;
    while (file_exists($locationDir . '/' . $base . '_' . $suffix . '.gpx')) {
        $suffix++;
    }
    $safeName = $base . '_' . $suffix . '.gpx';
    $destPath = $locationDir . '/' . $safeName;
}

// ── 8. Déplacement du fichier temporaire vers sa destination finale ───────────
// move_uploaded_file() est plus sûr que rename() pour les uploads PHP
if (!move_uploaded_file($tmpPath, $destPath)) {
    http_response_code(500);
    echo json_encode(['error' => 'Impossible de déplacer le fichier uploadé']);
    exit;
}

echo json_encode([
    'success'  => true,
    'filename' => $safeName,
    'location' => $location,
    'message'  => "Fichier \"$safeName\" uploadé dans \"$location\"",
]);

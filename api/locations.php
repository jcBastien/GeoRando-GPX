<?php
/**
 * api/locations.php — Liste de tous les lieux disponibles
 * =====================================================
 * Scanne le répertoire Datas/ et retourne la liste de tous
 * les sous-dossiers (= lieux) avec leur nombre de fichiers GPX
 * et les coordonnées GPS du premier point du premier parcours
 * (utilisées pour placer le marqueur sur la carte).
 *
 * Méthode  : GET
 * Réponse  : JSON array d'objets :
 *   [
 *     {
 *       "name":  "Chavaroux",       // nom du dossier = nom du lieu
 *       "count": 4,                 // nombre de fichiers .gpx dans ce dossier
 *       "lat":   45.7,              // latitude du 1er point du 1er GPX
 *       "lon":   3.1,               // longitude
 *       "files": ["fichier1.gpx"]   // liste des noms de fichiers
 *     },
 *     ...
 *   ]
 *
 * Note perf : pour obtenir les coordonnées, on ne lit que les
 * 4 premiers Ko de chaque fichier GPX (pas le fichier entier).
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

// Chemin absolu vers le dossier Datas/
$datasDir = realpath(__DIR__ . '/../Datas');

/**
 * Lit les 4 premiers Ko d'un fichier GPX et extrait
 * la latitude/longitude du PREMIER point de trace (trkpt).
 * On ne lit qu'un petit morceau pour éviter de charger
 * l'intégralité d'un fichier qui peut faire plusieurs Mo.
 *
 * @param string $filepath Chemin absolu du fichier .gpx
 * @return array|null ['lat' => float, 'lon' => float] ou null si non trouvé
 */
function getGpxCenter($filepath) {
    $fh = fopen($filepath, 'r');
    if (!$fh) return null;

    // Lire seulement 4096 octets (les premières lignes du XML)
    $chunk = fread($fh, 4096);
    fclose($fh);
    if ($chunk === false) return null;

    // Expression régulière pour trouver le premier <trkpt lat="..." lon="...">
    // Deux variantes selon l'ordre des attributs (lat d'abord ou lon d'abord)
    if (preg_match('/<trkpt\s[^>]*lat=["\']([0-9.\-]+)["\'][^>]*lon=["\']([0-9.\-]+)["\']/', $chunk, $m) ||
        preg_match('/<trkpt\s[^>]*lon=["\']([0-9.\-]+)["\'][^>]*lat=["\']([0-9.\-]+)["\']/', $chunk, $m2)) {
        if (isset($m[1]))  return ['lat' => (float)$m[1],  'lon' => (float)$m[2]];
        if (isset($m2[1])) return ['lat' => (float)$m2[2], 'lon' => (float)$m2[1]];
    }
    return null;
}

// ── Parcours de tous les sous-dossiers de Datas/ ─────────────────────────────
$locations = [];
$dirs = glob($datasDir . '/*', GLOB_ONLYDIR); // liste des dossiers uniquement
if (!$dirs) $dirs = [];

foreach ($dirs as $dir) {
    $name     = basename($dir);                  // nom du dossier = nom du lieu
    $gpxFiles = glob($dir . '/*.gpx');           // liste des fichiers .gpx
    if (!$gpxFiles) $gpxFiles = [];
    $count    = count($gpxFiles);

    // Cherche les coordonnées GPS dans le premier fichier GPX disponible
    $center = null;
    foreach ($gpxFiles as $gpxFile) {
        $center = getGpxCenter($gpxFile);
        if ($center) break; // dès qu'on en a un, on arrête
    }

    $locations[] = [
        'name'  => $name,
        'count' => $count,
        'lat'   => $center ? $center['lat'] : null, // null si aucun point trouvé
        'lon'   => $center ? $center['lon'] : null,
        'files' => array_map('basename', $gpxFiles), // noms de fichiers seulement (pas les chemins)
    ];
}

// Tri alphabétique par nom de lieu
usort($locations, fn($a, $b) => strcmp($a['name'], $b['name']));

echo json_encode($locations, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);

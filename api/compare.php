<?php
/**
 * api/compare.php — Comparaison de tous les parcours entre eux
 * =====================================================
 * Analyse l'ensemble des fichiers GPX de tous les lieux et identifie
 * les paires de parcours similaires (même itinéraire emprunté plusieurs fois).
 *
 * Algorithme en 3 étapes :
 *  1. LECTURE  : parse rapidement chaque fichier GPX (regex, pas simplexml)
 *                et sous-échantillonne à max 200 points
 *  2. GRILLE   : convertit chaque parcours en un ensemble de "cellules"
 *                (~100m × 100m) qu'il traverse
 *  3. SIMILARITÉ : compare les ensembles de cellules entre paires de parcours
 *                  → % de cellules en commun / nb cellules du plus petit parcours
 *
 * Optimisations pour éviter O(n²) comparaisons inutiles :
 *  - Rejet par boîte englobante (bounding box) : si les deux tracés sont
 *    géographiquement éloignés, on ne calcule pas la similarité
 *  - Rejet par distance : si l'un fait > 25% de plus que l'autre, on skip
 *
 * Méthode  : GET
 * Réponse  : JSON {
 *   "total_tracks": N,
 *   "total_pairs":  N*(N-1)/2,
 *   "results": [
 *     {
 *       "similarity": 85,    // pourcentage de similarité (0-100)
 *       "track_a": { "location": "...", "filename": "...", "date": "...", "distance": 9.5 },
 *       "track_b": { ... }
 *     },
 *     ...  // trié par similarité décroissante
 *   ]
 * }
 *
 * Note perf : ce script peut prendre plusieurs secondes sur un grand nombre
 * de parcours. Le résultat n'est pas mis en cache (recalcul à chaque appel).
 */

// Capture tout output parasite (notices/warnings PHP) pour ne pas corrompre le JSON
ob_start();

error_reporting(0);       // silence les warnings PHP (erreurs XML, etc.)
set_time_limit(120);      // timeout à 2 minutes (calcul potentiellement long)
@ini_set('memory_limit', '256M'); // augmente la mémoire si nécessaire

header('Content-Type: application/json; charset=utf-8');

$datasDir  = realpath(__DIR__ . '/../Datas');
$GRID_RES  = 0.001;  // résolution de la grille : ~100 m par cellule (en degrés)
$THRESHOLD = 0.70;   // seuil minimum de similarité (70%) pour inclure une paire

// ── Lecture rapide d'un fichier GPX ──────────────────────────────────────────
/**
 * Version allégée du parseur GPX, utilisée uniquement pour la comparaison.
 * Utilise des regex (plus rapide que simplexml) car on n'a besoin que des
 * coordonnées lat/lon et de la date.
 *
 * @param string $filepath Chemin absolu du fichier .gpx
 * @return array|null ['date', 'points', 'total_points', 'distance'] ou null
 */
function parseGpxFast($filepath) {
    $content = file_get_contents($filepath);
    if ($content === false) return null;

    // Extraction de la date depuis <metadata><time>
    $date = null;
    if (preg_match('/<metadata[\s\S]*?<time>([\s\S]*?)<\/time>/U', $content, $m)) {
        $date = trim($m[1]);
    }
    // Fallback : premier <trkpt><time> si metadata vide (appareils Huawei)
    if (empty($date)) {
        if (preg_match('/<time>([^<]{5,})<\/time>/', $content, $m2)) {
            $date = trim($m2[1]);
        }
    }

    // Extraction de TOUS les points GPS par regex
    preg_match_all(
        '/<trkpt\s[^>]*lat=["\']([0-9.\-]+)["\'][^>]*lon=["\']([0-9.\-]+)["\']/',
        $content, $matches
    );

    $total = count($matches[1]);
    if ($total < 5) return null; // trop peu de points = parcours inutilisable

    // Calcul de la distance totale sur l'ensemble des points bruts
    $allLats  = array_map('floatval', $matches[1]);
    $allLons  = array_map('floatval', $matches[2]);
    $distance = calcDistance($allLats, $allLons);

    // Sous-échantillonnage : max 200 points pour la grille de comparaison
    // (moins précis mais largement suffisant pour détecter un itinéraire commun)
    $step   = max(1, (int)($total / 200));
    $points = [];
    for ($i = 0; $i < $total; $i += $step) {
        $points[] = [$allLats[$i], $allLons[$i]];
    }

    return [
        'date'         => $date,
        'points'       => $points,
        'total_points' => $total,
        'distance'     => $distance,
    ];
}

// ── Distance totale d'un parcours (haversine) ─────────────────────────────────
/**
 * Calcule la distance totale d'un parcours en km à partir de tableaux de lat/lon.
 *
 * @param float[] $lats Tableau de latitudes
 * @param float[] $lons Tableau de longitudes (même ordre)
 * @return float Distance en km (arrondie à 2 décimales)
 */
function calcDistance($lats, $lons) {
    $R    = 6371000; // rayon de la Terre en mètres
    $dist = 0.0;
    $n    = count($lats);
    for ($i = 1; $i < $n; $i++) {
        $phi1 = deg2rad($lats[$i-1]); $phi2 = deg2rad($lats[$i]);
        $dphi = $phi2 - $phi1;
        $dlam = deg2rad($lons[$i] - $lons[$i-1]);
        $a    = sin($dphi/2)**2 + cos($phi1)*cos($phi2)*sin($dlam/2)**2;
        $dist += $R * 2 * atan2(sqrt($a), sqrt(1-$a));
    }
    return round($dist / 1000, 2); // conversion mètres → km
}

// ── Conversion en grille de cellules ─────────────────────────────────────────
/**
 * Transforme une liste de points GPS en un ensemble de cellules de grille.
 * Chaque cellule est identifiée par une clé "lat_arrondi,lon_arrondi".
 *
 * Avec $res = 0.001° (≈ 100m), deux points dans un rayon de ~100m
 * appartiennent à la même cellule.
 *
 * Cette représentation permet une comparaison rapide par intersection
 * d'ensembles (array_intersect_key) sans calcul de distance point-à-point.
 *
 * @param array  $points Tableau de [lat, lon]
 * @param float  $res    Résolution en degrés (~0.001 = ~100m)
 * @return array Dictionnaire ['lat,lon' => true]
 */
function toGrid($points, $res) {
    $grid = [];
    foreach ($points as [$lat, $lon]) {
        // Arrondit les coordonnées à la résolution de la grille
        $key = round($lat / $res) . ',' . round($lon / $res);
        $grid[$key] = true;
    }
    return $grid;
}

// ── Calcul de similarité entre deux parcours ─────────────────────────────────
/**
 * Calcule le pourcentage de similarité entre deux grilles de parcours.
 *
 * Formule : nb de cellules en commun / nb de cellules du plus petit parcours
 *
 * En divisant par le plus petit (et non la moyenne), on détecte correctement
 * les cas où un long parcours contient complètement un parcours plus court.
 * Ex : si B est inclus à 90% dans A, similarité = 90% même si A est 2× plus long.
 *
 * @param array $gridA Grille du parcours A
 * @param array $gridB Grille du parcours B
 * @return float Similarité entre 0.0 et 1.0
 */
function similarity($gridA, $gridB) {
    $inter   = count(array_intersect_key($gridA, $gridB)); // cellules communes
    $minSize = min(count($gridA), count($gridB));           // taille du plus petit
    return $minSize > 0 ? $inter / $minSize : 0.0;
}

// ── Chargement de tous les parcours ──────────────────────────────────────────
$tracks = [];
$dirs   = glob($datasDir . '/*', GLOB_ONLYDIR);
if (!$dirs) $dirs = [];

foreach ($dirs as $dir) {
    $location = basename($dir);
    $gpxFiles = glob($dir . '/*.gpx');
    if (!$gpxFiles) continue;

    foreach ($gpxFiles as $gpxFile) {
        $meta = parseGpxFast($gpxFile);
        if (!$meta) continue;

        $grid = toGrid($meta['points'], $GRID_RES);
        if (count($grid) < 5) continue; // grille trop petite, inutilisable

        // Boîte englobante (bounding box) : utilisée pour le rejet rapide
        $lats = array_column($meta['points'], 0);
        $lons = array_column($meta['points'], 1);

        $tracks[] = [
            'location' => $location,
            'filename' => basename($gpxFile),
            'date'     => $meta['date'],
            'distance' => $meta['distance'],
            'grid'     => $grid,
            'minLat'   => min($lats),
            'maxLat'   => max($lats),
            'minLon'   => min($lons),
            'maxLon'   => max($lons),
        ];
    }
}

// ── Comparaison de toutes les paires ─────────────────────────────────────────
// Complexité O(n²/2) — chaque paire (i,j) avec i<j est comparée une seule fois
$results = [];
$n = count($tracks);

for ($i = 0; $i < $n; $i++) {
    for ($j = $i + 1; $j < $n; $j++) {
        $a = $tracks[$i];
        $b = $tracks[$j];

        // ── Optimisation 1 : rejet par boîte englobante ───────────────────
        // Si les rectangles englobants des deux parcours ne se chevauchent pas
        // (avec une marge de 0.02° ≈ 2 km), ils ne peuvent pas être similaires.
        $margin = 0.02;
        if ($a['maxLat'] + $margin < $b['minLat'] || $b['maxLat'] + $margin < $a['minLat'] ||
            $a['maxLon'] + $margin < $b['minLon'] || $b['maxLon'] + $margin < $a['minLon']) {
            continue; // trop loin géographiquement, on skippe
        }

        // ── Optimisation 2 : rejet par distance ───────────────────────────
        // Si l'un des parcours fait > 25% de plus que l'autre, peu probable
        // qu'ils soient le même itinéraire
        if ($a['distance'] > 0 && $b['distance'] > 0) {
            if (max($a['distance'], $b['distance']) / min($a['distance'], $b['distance']) > 1.25) {
                continue;
            }
        }

        // ── Calcul effectif de la similarité ─────────────────────────────
        $sim = similarity($a['grid'], $b['grid']);
        if ($sim >= $THRESHOLD) {
            $results[] = [
                'similarity' => (int)round($sim * 100),
                'track_a'    => [
                    'location' => $a['location'],
                    'filename' => $a['filename'],
                    'date'     => $a['date'],
                    'distance' => $a['distance'],
                ],
                'track_b'    => [
                    'location' => $b['location'],
                    'filename' => $b['filename'],
                    'date'     => $b['date'],
                    'distance' => $b['distance'],
                ],
            ];
        }
    }
}

// Tri par similarité décroissante (100% → 70%)
usort($results, fn($a, $b) => $b['similarity'] - $a['similarity']);

// Vide le buffer pour éliminer tout output parasite avant d'envoyer le JSON
ob_end_clean();

echo json_encode([
    'total_tracks' => $n,
    'total_pairs'  => (int)($n * ($n - 1) / 2), // formule combinatoire C(n,2)
    'results'      => $results,
], JSON_UNESCAPED_UNICODE);

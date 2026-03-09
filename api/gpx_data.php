<?php
/**
 * api/gpx_data.php — Chargement et analyse des parcours GPX d'un lieu
 * =====================================================
 * Pour un lieu donné (paramètre GET "location"), parse tous les fichiers
 * .gpx du dossier correspondant et retourne les données complètes de
 * chaque parcours : statistiques, points GPS, dénivelé, FC, etc.
 *
 * Méthode   : GET
 * Paramètre : ?location=NomDuLieu
 * Réponse   : JSON { "location": "...", "tracks": [...] }
 *
 * Structure d'un track retourné :
 * {
 *   "filename":            "Chavaroux.20240319.gpx",
 *   "name":                "Chavaroux Randonnée",   // nom dans le GPX
 *   "activity_type":       "running",               // type d'activité
 *   "date":                "2024-03-19T08:30:00Z",  // date du parcours
 *   "duration":            3600,                    // durée en secondes
 *   "distance_km":         9.82,                    // distance en km
 *   "elevation_gain":      215,                     // dénivelé positif en m
 *   "elevation_loss":      210,                     // dénivelé négatif en m
 *   "min_ele":             280,                     // altitude min en m
 *   "max_ele":             495,                     // altitude max en m
 *   "point_count":         3600,                    // nb total de points GPS
 *   "avg_speed_kmh":       9.82,                    // vitesse moyenne km/h
 *   "avg_pace_sec_per_km": 366,                     // allure en secondes/km
 *   "has_hr":              true,                    // présence de FC
 *   "avg_hr":              145,                     // FC moyenne
 *   "max_hr":              178,                     // FC max
 *   "min_hr":              98,                      // FC min
 *   "points":              [[lat, lon, ele, time_unix, hr], ...]  // max ~600 pts
 * }
 *
 * Note : les points sont sous-échantillonnés (max 600) pour alléger
 * le transfert réseau, tout en conservant les stats calculées sur
 * l'intégralité des points bruts.
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

// Vérification du paramètre obligatoire
$location = $_GET['location'] ?? '';
if (empty($location)) {
    http_response_code(400);
    echo json_encode(['error' => 'Paramètre location requis']);
    exit;
}

// Sécurité : retire toute séquence pouvant traverser les répertoires
$location = str_replace(['..', '/', '\\', "\0"], '', $location);
$datasDir    = realpath(__DIR__ . '/../Datas');
$locationDir = $datasDir . '/' . $location;

if (!is_dir($locationDir)) {
    http_response_code(404);
    echo json_encode(['error' => 'Lieu introuvable: ' . $location]);
    exit;
}

// ── Formule de Haversine ──────────────────────────────────────────────────────
/**
 * Calcule la distance en mètres entre deux points GPS (latitude/longitude)
 * en utilisant la formule de Haversine (tient compte de la sphéricité de la Terre).
 *
 * @param float $lat1 Latitude du point 1 en degrés décimaux
 * @param float $lon1 Longitude du point 1 en degrés décimaux
 * @param float $lat2 Latitude du point 2 en degrés décimaux
 * @param float $lon2 Longitude du point 2 en degrés décimaux
 * @return float Distance en mètres
 */
function haversine($lat1, $lon1, $lat2, $lon2) {
    $R      = 6371000; // rayon de la Terre en mètres
    $phi1   = deg2rad($lat1);
    $phi2   = deg2rad($lat2);
    $dphi   = deg2rad($lat2 - $lat1);
    $dlambda = deg2rad($lon2 - $lon1);
    $a = sin($dphi / 2) ** 2 + cos($phi1) * cos($phi2) * sin($dlambda / 2) ** 2;
    return $R * 2 * atan2(sqrt($a), sqrt(1 - $a));
}

// ── Parseur GPX principal ─────────────────────────────────────────────────────
/**
 * Analyse complète d'un fichier GPX.
 * Calcule toutes les statistiques sur les données brutes (tous les points),
 * puis sous-échantillonne à max 600 points pour l'affichage sur la carte.
 *
 * @param string $filepath Chemin absolu du fichier .gpx
 * @return array|null Tableau de données du parcours, ou null en cas d'échec
 */
function parseGPX($filepath) {
    libxml_use_internal_errors(true); // évite les warnings XML dans le JSON

    $content = file_get_contents($filepath);
    if ($content === false) return null;

    // ── Nettoyage des namespaces XML ─────────────────────────────────────
    // Les fichiers GPX utilisent des préfixes de namespace (ex: gpxtpx:hr)
    // que simplexml gère mal. On les retire pour travailler avec du XML simple.
    // Ex: <gpxtpx:hr> → <hr>, <ns3:TrackPointExtension> → <TrackPointExtension>
    $content = preg_replace('/(<\/?)([a-zA-Z][a-zA-Z0-9]*):([a-zA-Z])/', '$1$3', $content);
    $content = preg_replace('/xmlns[^=]*="[^"]*"/', '', $content);
    $content = preg_replace('/xsi:[a-zA-Z]+="[^"]*"/', '', $content);

    $xml = simplexml_load_string($content);
    if (!$xml) return null;

    // Extraction de tous les points de trace (<trkpt>)
    $allPoints = [];
    $trkpts = $xml->xpath('//trkpt');
    if (empty($trkpts)) return null;

    foreach ($trkpts as $pt) {
        $lat  = (float)$pt['lat'];
        $lon  = (float)$pt['lon'];
        $ele  = isset($pt->ele)  ? (float)$pt->ele      : null;
        $time = isset($pt->time) ? (string)$pt->time     : null;

        // Fréquence cardiaque dans les extensions
        // (gpxtpx:hr et gpxdata:hr deviennent tous les deux <hr> après nettoyage)
        $hr = null;
        if (isset($pt->extensions)) {
            $hrEl = $pt->xpath('.//hr');
            if (!empty($hrEl)) $hr = (int)(string)$hrEl[0];
        }

        // Chaque point = [latitude, longitude, altitude, horodatage ISO, FC]
        $allPoints[] = [$lat, $lon, $ele, $time, $hr];
    }

    // ── Calcul des statistiques sur TOUS les points bruts ────────────────
    $distance   = 0.0;  // distance totale en mètres
    $elevations = [];   // toutes les altitudes pour min/max
    $elevGain   = 0.0;  // dénivelé positif cumulé
    $elevLoss   = 0.0;  // dénivelé négatif cumulé
    $prevEle    = null; // altitude du point précédent

    for ($i = 0; $i < count($allPoints); $i++) {
        [$lat, $lon, $ele, $time] = $allPoints[$i];

        if ($ele !== null) $elevations[] = $ele;

        // Distance entre le point courant et le précédent
        if ($i > 0) {
            $distance += haversine($allPoints[$i-1][0], $allPoints[$i-1][1], $lat, $lon);
        }

        // Dénivelé : on ignore les variations < 1 m pour filtrer le bruit GPS
        if ($ele !== null && $prevEle !== null) {
            $diff = $ele - $prevEle;
            if ($diff > 1.0)       $elevGain += $diff;       // montée
            elseif ($diff < -1.0)  $elevLoss += abs($diff);  // descente
        }
        if ($ele !== null) $prevEle = $ele;
    }

    // ── Sous-échantillonnage pour l'affichage carte (max ~600 points) ────
    // On ne garde qu'un point sur N pour limiter la taille des données
    // transmises au navigateur, tout en conservant la forme du tracé.
    $total = count($allPoints);
    $step  = max(1, (int)($total / 600)); // ex: 6000 pts → step=10 → 600 pts
    $points = [];
    for ($i = 0; $i < $total; $i += $step) {
        $p     = $allPoints[$i];
        // Conversion de l'ISO string en timestamp Unix (entier) pour le JS
        $tUnix = (isset($p[3]) && $p[3]) ? strtotime($p[3]) : null;
        // Format final : [lat, lon, ele, timestamp_unix, fréquence_cardiaque]
        $points[] = [$p[0], $p[1], $p[2], $tUnix, isset($p[4]) ? $p[4] : null];
    }
    // On s'assure toujours d'inclure le dernier point (arrivée du parcours)
    if ($step > 1) {
        $last  = $allPoints[$total - 1];
        $tUnix = (isset($last[3]) && $last[3]) ? strtotime($last[3]) : null;
        $points[] = [$last[0], $last[1], $last[2], $tUnix, isset($last[4]) ? $last[4] : null];
    }

    // ── Métadonnées du parcours ───────────────────────────────────────────

    // Nom du parcours (balise <name> dans <trk>)
    $names     = $xml->xpath('//trk/name');
    $trackName = !empty($names) ? trim((string)$names[0]) : '';
    if (empty($trackName)) $trackName = basename($filepath, '.gpx'); // fallback = nom du fichier

    // Type d'activité (ex : "running", "hiking", "Randonnée"…)
    $types        = $xml->xpath('//trk/type');
    $activityType = !empty($types) ? trim((string)$types[0]) : '';

    // Date du parcours :
    // 1) On cherche dans <metadata><time>
    // 2) Si vide ou absent (cas Huawei : <time></time>), on prend l'heure du 1er point
    $metaTimes = $xml->xpath('//metadata/time');
    $metaDate  = !empty($metaTimes) ? trim((string)$metaTimes[0]) : '';
    if ($metaDate !== '') {
        $date = $metaDate;
    } elseif (!empty($allPoints[0][3])) {
        $date = $allPoints[0][3]; // fallback : heure du premier trkpt
    } else {
        $date = null;
    }

    // Durée : différence entre l'heure du premier et du dernier point
    $firstTime = $allPoints[0][3];
    $lastTime  = $allPoints[$total - 1][3];
    $duration  = null;
    if ($firstTime && $lastTime) {
        $ts1 = strtotime($firstTime);
        $ts2 = strtotime($lastTime);
        if ($ts1 && $ts2) $duration = $ts2 - $ts1; // résultat en secondes
    }

    // ── Statistiques de fréquence cardiaque ──────────────────────────────
    $hrValues = [];
    foreach ($allPoints as $p) {
        // On filtre les valeurs aberrantes (< 30 bpm = capteur non porté)
        if (isset($p[4]) && $p[4] !== null && $p[4] > 30) $hrValues[] = (int)$p[4];
    }
    $hasHr = !empty($hrValues);
    $avgHr = $hasHr ? (int)round(array_sum($hrValues) / count($hrValues)) : null;
    $maxHr = $hasHr ? max($hrValues) : null;
    $minHr = $hasHr ? min($hrValues) : null;

    // ── Vitesse et allure moyennes ────────────────────────────────────────
    // Vitesse (km/h) = distance (km) / durée (h)
    $avgSpeedKmh = ($duration && $duration > 0 && $distance > 0)
        ? round(($distance / 1000) / ($duration / 3600), 2)
        : null;

    // Allure (sec/km) = durée (s) / distance (km) → utile pour la course à pied
    $avgPaceSecPerKm = ($distance > 0 && $duration && $duration > 0)
        ? (int)round($duration / ($distance / 1000))
        : null;

    return [
        'filename'            => basename($filepath),
        'name'                => $trackName,
        'activity_type'       => $activityType,
        'date'                => $date,
        'duration'            => $duration,            // secondes
        'distance_km'         => round($distance / 1000, 2),
        'elevation_gain'      => (int)round($elevGain),
        'elevation_loss'      => (int)round($elevLoss),
        'min_ele'             => !empty($elevations) ? (int)round(min($elevations)) : null,
        'max_ele'             => !empty($elevations) ? (int)round(max($elevations)) : null,
        'point_count'         => $total,               // nb total de points bruts
        'avg_speed_kmh'       => $avgSpeedKmh,
        'avg_pace_sec_per_km' => $avgPaceSecPerKm,
        'has_hr'              => $hasHr,
        'avg_hr'              => $avgHr,
        'max_hr'              => $maxHr,
        'min_hr'              => $minHr,
        'points'              => $points,              // tableau sous-échantillonné
    ];
}

// ── Traitement de tous les fichiers GPX du lieu ───────────────────────────────
$gpxFiles = glob($locationDir . '/*.gpx');
if (!$gpxFiles) $gpxFiles = [];
sort($gpxFiles); // tri alphabétique (par date grâce au nommage des fichiers)

$tracks = [];
foreach ($gpxFiles as $gpxFile) {
    $data = parseGPX($gpxFile);
    if ($data) $tracks[] = $data; // on ignore les fichiers illisibles
}

echo json_encode([
    'location' => $location,
    'tracks'   => $tracks,
], JSON_UNESCAPED_UNICODE);

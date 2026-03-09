# GeoRando — Documentation

## Vue d'ensemble

GeoRando est une application web de gestion et de visualisation de parcours de randonnée au format GPX. Elle permet de :
- Visualiser des parcours sur une carte interactive (Leaflet)
- Consulter les statistiques détaillées de chaque parcours (distance, dénivelé, vitesse, FC…)
- Afficher/masquer individuellement les parcours sur la carte via des cases à cocher
- Uploader de nouveaux fichiers GPX
- Créer de nouveaux lieux géographiques
- Supprimer des fichiers
- Comparer des parcours pour détecter les itinéraires similaires

---

## Architecture générale

```
Navigateur (HTML + CSS + JavaScript)
         ↕  requêtes HTTP (fetch / form)
Serveur PHP (API REST légère)
         ↕  lecture/écriture de fichiers
Système de fichiers (dossier Datas/)
```

L'application n'utilise **pas de base de données**. Toutes les données sont stockées directement sous forme de fichiers `.gpx` dans des sous-dossiers du répertoire `Datas/`.

---

## Structure des fichiers

```
GeoRando/
├── index.php               ← Page principale (HTML de l'interface)
├── config.php              ← Configuration (mot de passe)
│
├── api/
│   ├── auth.php            ← Vérification du mot de passe
│   ├── locations.php       ← Liste des lieux (scan de Datas/)
│   ├── gpx_data.php        ← Analyse complète des GPX d'un lieu
│   ├── upload.php          ← Upload d'un fichier GPX
│   ├── download.php        ← Téléchargement d'un fichier GPX
│   ├── delete.php          ← Suppression d'un fichier GPX
│   ├── add_location.php    ← Création d'un nouveau lieu (dossier)
│   └── compare.php         ← Détection des parcours similaires
│
├── js/
│   └── app.js              ← Toute la logique JavaScript
│
├── css/
│   └── style.css           ← Styles CSS de l'interface
│
├── libs/
│   ├── leaflet.js          ← Bibliothèque de carte (hors-ligne)
│   ├── leaflet.css
│   ├── fontawesome.min.css ← Icônes (hors-ligne)
│   └── webfonts/           ← Polices Font Awesome
│
└── Datas/
    ├── Chavaroux/
    │   ├── Chavaroux.20240319.gpx
    │   └── Chavaroux.20240406.gpx
    ├── Lempdes/
    │   └── Lempdes.20240123.gpx
    └── ...                 ← Un dossier par lieu
```

---

## Format des données GPX

Un fichier GPX (GPS Exchange Format) est un fichier XML contenant :

```xml
<gpx version="1.1" creator="...">
  <metadata>
    <time>2024-03-19T08:30:00Z</time>   ← Date du parcours
  </metadata>
  <trk>
    <name>Nom du parcours</name>
    <type>hiking</type>                  ← Type d'activité
    <trkseg>
      <trkpt lat="45.723" lon="3.142">  ← Point GPS
        <ele>380</ele>                   ← Altitude en mètres
        <time>2024-03-19T08:30:15Z</time>
        <extensions>
          <gpxtpx:hr>142</gpxtpx:hr>    ← Fréquence cardiaque (optionnel)
        </extensions>
      </trkpt>
      ...
    </trkseg>
  </trk>
</gpx>
```

### Particularité des fichiers Huawei

Les montres Huawei génèrent des GPX avec `<time></time>` vide dans les métadonnées. Dans ce cas, l'application utilise automatiquement l'heure du **premier point GPS** comme date du parcours.

---

## API PHP — Endpoints

### `GET api/locations.php`
Retourne la liste de tous les lieux (dossiers dans `Datas/`).
```json
[
  { "name": "Chavaroux", "count": 4, "lat": 45.72, "lon": 3.14, "files": ["..."] },
  ...
]
```

### `GET api/gpx_data.php?location=NomDuLieu`
Analyse et retourne tous les parcours d'un lieu.
```json
{
  "location": "Chavaroux",
  "tracks": [
    {
      "filename": "Chavaroux.20240319.gpx",
      "date": "2024-03-19T08:30:00Z",
      "duration": 3600,
      "distance_km": 9.82,
      "elevation_gain": 215,
      "elevation_loss": 210,
      "min_ele": 280,
      "max_ele": 495,
      "avg_speed_kmh": 9.82,
      "avg_pace_sec_per_km": 366,
      "has_hr": true,
      "avg_hr": 145,
      "max_hr": 178,
      "min_hr": 98,
      "points": [[lat, lon, ele, timestamp_unix, fc], ...]
    }
  ]
}
```

**Sous-échantillonnage** : les points sont réduits à un maximum de 600 pour alléger le transfert réseau. Les statistiques sont calculées sur les données brutes complètes.

### `GET api/download.php?location=...&file=...`
Retourne le fichier GPX brut pour téléchargement.

### `POST api/auth.php`
Vérifie le mot de passe. Corps : `{ "password": "..." }`

### `POST api/add_location.php`
Crée un nouveau dossier dans `Datas/`. Corps : `{ "password": "...", "name": "..." }`

### `POST api/upload.php`
Upload un fichier GPX (multipart). Champs : `password`, `location`, `gpx_file`.

### `POST api/delete.php`
Supprime un fichier GPX. Corps : `{ "password": "...", "location": "...", "filename": "..." }`

### `GET api/compare.php`
Analyse tous les parcours et retourne les paires similaires.
```json
{
  "total_tracks": 47,
  "total_pairs": 1081,
  "results": [
    {
      "similarity": 92,
      "track_a": { "location": "...", "filename": "...", "date": "...", "distance": 9.5 },
      "track_b": { ... }
    }
  ]
}
```

---

## JavaScript (app.js)

### État global (`state`)
Objet unique qui centralise toutes les données mutables :
```javascript
state = {
  locations:         [],  // lieux chargés depuis l'API
  map:               null, // instance Leaflet
  markers:           {},   // marqueurs Leaflet { nomLieu → marqueur }
  activeLocation:    null, // lieu sélectionné
  activeTrackLayers: [],   // tableau de { poly, marker } — un objet par parcours affiché
  activeTracks:      [],   // données des parcours du panneau ouvert (tableau JSON)
}
```

### Flux de données principal
```
DOMContentLoaded
  → initMap()           : crée la carte Leaflet
  → loadLocations()     : GET api/locations.php
      → renderLocationList() : liste dans la sidebar
      → renderMapMarkers()   : cercles sur la carte
  → bindUI()            : attache les événements

Clic sur un lieu
  → selectLocation()
      → loadTracks()    : GET api/gpx_data.php
          → showTrackPanel() : liste des parcours
          → drawTracks()     : tracés sur la carte

Clic sur bouton info (ⓘ)
  → openTrackInfo()
      → buildTrackInfoHTML()
          → buildElevationSVG() : profil altimétrique
          → buildSpeedSVG()     : courbe de vitesse
          → buildHrSVG()        : courbe de FC

Clic sur case à cocher (visibilité)
  → toggleTrackVisibility(index, visible)
      → layer.poly.addTo(map) / map.removeLayer(layer.poly)
      → layer.marker.addTo(map) / map.removeLayer(layer.marker)
  → .track-item.track-hidden (opacité réduite dans la sidebar)
```

### Génération des graphiques SVG
Les graphiques sont générés entièrement en JavaScript sous forme de chaînes SVG, sans librairie externe.

Chaque graphique :
1. Calcule les distances cumulées entre les points GPS (formule de Haversine)
2. Détermine les bornes min/max avec marges
3. Projette les valeurs en coordonnées pixel (`xOf`, `yOf`)
4. Génère le chemin SVG (`M x y L x y …`)
5. Ajoute l'aire remplie, la grille et les annotations

**Algorithme de lissage de la vitesse** : moyenne glissante sur une fenêtre de 7 points, pour supprimer les pics dus au bruit GPS.

---

## Visibilité des parcours (cases à cocher)

Chaque parcours dans la liste de gauche possède une case à cocher colorée. Décocher masque le tracé sur la carte sans le supprimer ; recocher le réaffiche.

### Structure des données

`state.activeTrackLayers` est un tableau d'objets `{ poly, marker }` :
- `poly` — la `L.polyline` Leaflet du tracé
- `marker` — le `L.marker` de départ (icône colorée)

L'index dans ce tableau correspond à l'index dans `state.activeTracks` et à l'attribut `data-index` de la case à cocher.

### Fonction `toggleTrackVisibility(index, visible)`

```javascript
function toggleTrackVisibility(index, visible) {
    const layer = state.activeTrackLayers[index];
    if (!layer) return;
    if (visible) {
        layer.poly.addTo(state.map);
        if (layer.marker) layer.marker.addTo(state.map);
    } else {
        state.map.removeLayer(layer.poly);
        if (layer.marker) state.map.removeLayer(layer.marker);
    }
}
```

### CSS de la case à cocher personnalisée

La case native (`<input type="checkbox">`) est masquée (`display:none`). Un `<span class="track-vis-custom">` la remplace visuellement, stylisé via CSS et la propriété personnalisée `--track-color` :

```css
/* La couleur de la case est définie dynamiquement en JS via style="--track-color:#e63..." */
.track-vis-custom {
    border: 2px solid var(--track-color);
}
/* La coche (✓) hérite de la couleur du tracé */
.track-vis-custom::after {
    border-color: var(--track-color);
}
```

En JS, la couleur est injectée à la génération du HTML :
```javascript
<span class="track-vis-custom" style="--track-color:${color}"></span>
```

### Effet visuel sur la ligne de liste

Quand un parcours est masqué, la ligne dans la sidebar reçoit la classe `.track-hidden` qui réduit son opacité à 0.42 pour indiquer visuellement l'état inactif :

```css
.track-item.track-hidden {
    opacity: 0.42;
}
```

---

## Algorithme de comparaison de parcours

Situé dans `api/compare.php`, il fonctionne en 3 étapes :

### 1. Grille de cellules
Chaque parcours est converti en un ensemble de cellules (~100m × 100m) :
```
Point GPS (45.723, 3.142) → cellule "45723, 3142" (arrondi à 0.001°)
```

### 2. Optimisations pré-filtrage
Avant de calculer la similarité, deux filtres rapides éliminent les paires sans intérêt :
- **Boîte englobante** : si les deux tracés sont géographiquement éloignés (marge 2 km), on skip
- **Distance** : si l'un fait plus de 25% de plus que l'autre, on skip

### 3. Calcul de similarité
```
Similarité = nb_cellules_communes / nb_cellules_du_plus_petit_parcours
```

Cette formule (asymétrique) détecte correctement les cas où un parcours est inclus dans un autre plus long.

---

## Sécurité

- **Toutes les actions d'écriture** (upload, création, suppression) requièrent un mot de passe
- **Anti path-traversal** : les noms de dossiers et fichiers sont filtrés (`..`, `/`, `\` interdits)
- **Validation du contenu** : les fichiers uploadés doivent contenir les balises GPX attendues
- **Échappement HTML** : toutes les valeurs insérées dans le DOM passent par la fonction `esc()` pour prévenir les injections XSS
- **sessionStorage** : le mot de passe n'est conservé qu'en mémoire de session (pas dans localStorage)

---

## Configuration

Le seul fichier à modifier pour configurer l'application :

**`config.php`** :
```php
$config = [
    'password' => '1081',  // ← Changer ce mot de passe
];
```

---

## Ajouter un nouveau lieu manuellement

1. Créer un sous-dossier dans `Datas/` : `mkdir Datas/NomDuLieu`
2. Y déposer des fichiers `.gpx`
3. Rafraîchir l'application

Ou utiliser le bouton **"Nouveau lieu"** dans l'interface (protégé par mot de passe).

---

## Conventions de nommage des fichiers GPX

Le nommage recommandé est :
```
NomDuLieu.AAAAMMJJ.gpx
ex : Chavaroux.20240319.gpx
```

Ce format permet un tri alphabétique = tri chronologique.

---

## Dépendances

| Librairie | Version | Rôle | Source |
|-----------|---------|------|--------|
| Leaflet   | 1.x     | Carte interactive | Local (`libs/`) |
| Font Awesome | 6.x | Icônes | Local (`libs/`) |

**Aucune dépendance réseau obligatoire** : toutes les librairies sont hébergées localement. L'application fonctionne hors-ligne (sauf les tuiles de la carte qui proviennent de serveurs externes).

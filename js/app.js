/* ============================================================
   GeoRando - app.js
   ============================================================
   Fichier JavaScript principal. Gère :
   - L'initialisation et la navigation sur la carte Leaflet
   - Le chargement et l'affichage des lieux et parcours GPX
   - Les modals (upload, création de lieu, authentification, info)
   - Les graphiques SVG (profil altimétrique, vitesse, FC)
   - La comparaison de parcours similaires

   Architecture : tout le code est organisé en sections thématiques.
   L'état global de l'application est centralisé dans l'objet `state`.
   ============================================================ */

'use strict';

// ── Configuration ────────────────────────────────────────────────────────────

// Dossier de base contenant les sous-dossiers de lieux (Datas/)
const DATAS_DIR = 'Datas';

// Palette de couleurs pour distinguer visuellement les parcours sur la carte.
// Chaque parcours d'un même lieu reçoit une couleur différente (rotation cyclique).
const TRACK_COLORS = [
    '#d9732a', // orange trail (couleur principale)
    '#4e91c9', // bleu ciel
    '#7aad42', // vert mousse
    '#c0392b', // rouge marqueur
    '#8e44ad', // violet
    '#16a085', // sarcelle
    '#f39c12', // ambre
    '#2980b9', // bleu
    '#27ae60', // émeraude
    '#e74c3c', // rouge vif
];

// ── État global de l'application ─────────────────────────────────────────────
/**
 * Objet central qui stocke toutes les données mutables de l'application.
 * Évite les variables globales éparpillées.
 */
const state = {
    locations:         [],   // liste complète des lieux chargés depuis l'API
    map:               null, // instance Leaflet de la carte
    markers:           {},   // dictionnaire { nomLieu → marqueur Leaflet } sur la carte
    activeLocation:    null, // nom du lieu actuellement sélectionné dans la sidebar
    activeTrackLayers: [],   // tableau des polylines Leaflet affichées sur la carte
    activeMarker:      null, // (réservé pour usage futur)
    activeTracks:      [],   // tableau des objets track du lieu actuellement ouvert
};

// ── Initialisation ───────────────────────────────────────────────────────────

// Point d'entrée : exécuté une fois le DOM entièrement chargé
document.addEventListener('DOMContentLoaded', () => {
    initMap();        // crée la carte Leaflet
    loadLocations();  // charge la liste des lieux depuis l'API
    bindUI();         // attache tous les écouteurs d'événements
});

// ── Couches de tuiles (fonds de carte) ───────────────────────────────────────
/**
 * Définition des différents fonds de carte disponibles.
 * Chaque entrée contient l'URL du serveur de tuiles, l'attribution
 * légale à afficher, et le zoom maximum supporté.
 */
const TILE_LAYERS = {
    'OSM Standard': {
        url:     'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attr:    '© OpenStreetMap contributors',
        maxZoom: 19
    },
    'Carte claire': {
        url:     'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
        attr:    '© OpenStreetMap © CartoDB',
        maxZoom: 19
    },
    'Topo (Esri)': {
        url:     'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        attr:    '© Esri',
        maxZoom: 18
    },
    'Satellite': {
        url:     'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attr:    '© Esri',
        maxZoom: 19
    },
    'OpenTopoMap': {
        url:     'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        attr:    '© OpenTopoMap contributors',
        maxZoom: 17
    },
};

// Fond de carte affiché par défaut au premier lancement
const DEFAULT_LAYER = 'Carte claire';

// ── Carte Leaflet ─────────────────────────────────────────────────────────────

/**
 * Initialise la carte Leaflet, applique le fond de carte sauvegardé
 * (ou le défaut) et construit le sélecteur de couches.
 */
function initMap() {
    state.map = L.map('map', {
        center: [45.8, 3.1], // centré sur la région Auvergne
        zoom: 10,
        zoomControl: true,
    });

    // Récupère le fond de carte préféré (sauvegardé dans localStorage)
    const saved = localStorage.getItem('georando_layer') || DEFAULT_LAYER;
    const def   = TILE_LAYERS[saved] ? saved : DEFAULT_LAYER;

    // Crée et ajoute la couche de tuiles initiale
    state.currentTileLayer = L.tileLayer(TILE_LAYERS[def].url, {
        attribution: TILE_LAYERS[def].attr,
        maxZoom:     TILE_LAYERS[def].maxZoom,
    }).addTo(state.map);
    state.currentLayerName = def;

    buildLayerSwitcher();
}

/**
 * Construit les boutons du sélecteur de fond de carte dans le header.
 * Le bouton actif reçoit la classe CSS "active".
 */
function buildLayerSwitcher() {
    const wrap = document.getElementById('layer-switcher');
    if (!wrap) return;

    wrap.innerHTML = Object.keys(TILE_LAYERS).map(name =>
        `<button class="layer-btn${name === state.currentLayerName ? ' active' : ''}"
                 data-layer="${name}">${name}</button>`
    ).join('');

    wrap.querySelectorAll('.layer-btn').forEach(btn => {
        btn.addEventListener('click', () => switchLayer(btn.dataset.layer));
    });
}

/**
 * Change le fond de carte et sauvegarde le choix dans localStorage
 * pour le conserver entre les sessions.
 *
 * @param {string} name - Clé du fond de carte dans TILE_LAYERS
 */
function switchLayer(name) {
    const def = TILE_LAYERS[name];
    if (!def) return;
    state.map.removeLayer(state.currentTileLayer); // retire l'ancien fond
    state.currentTileLayer = L.tileLayer(def.url, {
        attribution: def.attr,
        maxZoom:     def.maxZoom,
    }).addTo(state.map);
    state.currentLayerName = name;
    localStorage.setItem('georando_layer', name); // mémorise le choix
    // Met à jour l'état actif des boutons
    document.querySelectorAll('.layer-btn').forEach(b =>
        b.classList.toggle('active', b.dataset.layer === name)
    );
}

// ── Chargement des lieux ──────────────────────────────────────────────────────

/**
 * Charge la liste de tous les lieux depuis l'API (locations.php).
 * Met à jour la sidebar et place les marqueurs sur la carte.
 */
async function loadLocations() {
    try {
        const res = await fetch('api/locations.php');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        state.locations = await res.json();
        renderLocationList(state.locations); // affiche la liste dans la sidebar
        renderMapMarkers(state.locations);   // place les cercles sur la carte
        updateSidebarStats();                // met à jour "X lieux · Y parcours"
    } catch (err) {
        console.error('Erreur chargement lieux:', err);
        document.getElementById('location-list').innerHTML =
            `<div class="empty-state"><i class="fas fa-exclamation-triangle"></i>Impossible de charger les lieux.<br><small>${err.message}</small></div>`;
    }
}

/**
 * Met à jour le compteur affiché en haut de la sidebar
 * (ex : "12 lieux · 47 parcours").
 */
function updateSidebarStats() {
    const total       = state.locations.length;
    const totalTracks = state.locations.reduce((s, l) => s + l.count, 0);
    document.getElementById('sidebar-stats').textContent =
        `${total} lieu${total > 1 ? 'x' : ''} · ${totalTracks} parcours`;
}

// ── Sidebar — liste des lieux ─────────────────────────────────────────────────

/**
 * Génère et injecte le HTML de la liste des lieux dans la sidebar.
 *
 * @param {Array} locations - Tableau d'objets lieux retourné par l'API
 */
function renderLocationList(locations) {
    const list = document.getElementById('location-list');
    if (!locations.length) {
        list.innerHTML = `<div class="empty-state"><i class="fas fa-map-marked-alt"></i>Aucun lieu trouvé.</div>`;
        return;
    }

    list.innerHTML = locations.map(loc => `
        <div class="location-item" data-name="${esc(loc.name)}" title="${esc(loc.name)}">
            <div class="location-icon"><i class="fas fa-mountain"></i></div>
            <div class="location-info">
                <div class="location-name">${esc(loc.name)}</div>
                <div class="location-count">${loc.count} parcours${loc.count > 1 ? '' : ''}</div>
            </div>
            <i class="fas fa-chevron-right location-arrow"></i>
        </div>
    `).join('');

    // Attache un clic sur chaque élément de la liste
    list.querySelectorAll('.location-item').forEach(item => {
        item.addEventListener('click', () => selectLocation(item.dataset.name));
    });
}

/**
 * Filtre la liste des lieux en fonction de la saisie dans la barre de recherche.
 *
 * @param {string} query - Texte saisi par l'utilisateur
 */
function filterLocations(query) {
    const q       = query.trim().toLowerCase();
    const filtered = q
        ? state.locations.filter(l => l.name.toLowerCase().includes(q))
        : state.locations;
    renderLocationList(filtered);
}

/**
 * Sélectionne un lieu : met en surbrillance dans la sidebar,
 * fait voler la carte vers son marqueur, et charge ses parcours.
 *
 * @param {string} name - Nom du lieu à sélectionner
 */
function selectLocation(name) {
    // Surbrillance dans la sidebar
    document.querySelectorAll('.location-item').forEach(el => {
        el.classList.toggle('active', el.dataset.name === name);
    });
    state.activeLocation = name;

    // Animation de vol vers le marqueur sur la carte
    const loc = state.locations.find(l => l.name === name);
    if (loc && loc.lat && state.markers[name]) {
        state.map.flyTo([loc.lat, loc.lon], 14, { duration: 1.2 });
        state.markers[name].openPopup();
    }

    // Charge et affiche les parcours de ce lieu
    loadTracks(name);
}

// ── Panneau des parcours ──────────────────────────────────────────────────────

/**
 * Charge les données GPX d'un lieu via l'API gpx_data.php.
 * Affiche d'abord un état "chargement", puis le résultat.
 *
 * @param {string} locationName - Nom du lieu
 */
async function loadTracks(locationName) {
    showTrackPanel(locationName, null); // affiche le spinner de chargement

    try {
        const res = await fetch('api/gpx_data.php?location=' + encodeURIComponent(locationName));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        showTrackPanel(locationName, data.tracks); // affiche les parcours
        drawTracks(data.tracks);                   // trace les polylines sur la carte
    } catch (err) {
        console.error('Erreur chargement parcours:', err);
        showTrackPanel(locationName, null, err.message);
    }
}

/**
 * Affiche le panneau de liste des parcours dans la sidebar.
 * Ce panneau remplace la liste des lieux (glissement latéral simulé par
 * display:none / display:flex).
 *
 * @param {string}      locationName - Nom du lieu affiché dans le titre
 * @param {Array|null}  tracks       - Tableau de parcours, ou null (chargement/erreur)
 * @param {string}      [error]      - Message d'erreur si le chargement a échoué
 */
function showTrackPanel(locationName, tracks, error) {
    const panel     = document.getElementById('track-panel');
    const title     = document.getElementById('track-panel-title');
    const trackList = document.getElementById('track-list');
    const locList   = document.getElementById('sidebar-content');

    // Cache la liste des lieux, affiche le panneau de parcours
    locList.style.display = 'none';
    panel.style.display   = 'flex';

    // Titre du panneau avec badge de comptage
    title.innerHTML = `<i class="fas fa-route"></i> ${esc(locationName)}` +
        (tracks ? ` <span class="track-count-badge">${tracks.length}</span>` : '');

    // Cas d'erreur
    if (error) {
        trackList.innerHTML = `<div class="empty-state"><i class="fas fa-exclamation-triangle"></i>Erreur: ${esc(error)}</div>`;
        return;
    }

    // Cas chargement en cours (tracks === null)
    if (!tracks) {
        trackList.innerHTML = `<div class="loading"><i class="fas fa-spinner fa-spin"></i>Chargement...</div>`;
        return;
    }

    // Cas liste vide
    if (!tracks.length) {
        trackList.innerHTML = `<div class="empty-state"><i class="fas fa-route"></i>Aucun parcours GPX dans ce lieu.</div>`;
        return;
    }

    // Mémorise les tracks pour y accéder depuis les boutons info
    state.activeTracks = tracks;

    // Génération du HTML pour chaque parcours
    trackList.innerHTML = tracks.map((track, i) => {
        const color = TRACK_COLORS[i % TRACK_COLORS.length]; // couleur cyclique
        const title = formatTrackTitle(track.date);
        const dur   = formatDuration(track.duration);
        const dlUrl = `api/download.php?location=${encodeURIComponent(state.activeLocation)}&file=${encodeURIComponent(track.filename)}`;

        return `
        <div class="track-item" data-index="${i}" title="Voir ce parcours sur la carte">
            <div class="track-item-header">
                <!-- Case à cocher : affiche/masque le parcours sur la carte -->
                <label class="track-vis-label" onclick="event.stopPropagation()" title="Afficher / masquer ce parcours">
                    <input type="checkbox" class="track-vis-cb" data-index="${i}" checked>
                    <span class="track-vis-custom" style="--track-color:${color}"></span>
                </label>
                <div class="track-color-dot" style="background:${color}"></div>
                <div class="track-name">${esc(title)}</div>
                <!-- Bouton info : ouvre la modal de détails du parcours -->
                <button class="btn-info" data-index="${i}" title="Informations détaillées" onclick="event.stopPropagation()">
                    <i class="fas fa-circle-info"></i>
                </button>
                <!-- Bouton téléchargement : force le téléchargement du fichier .gpx -->
                <a class="btn-download" href="${dlUrl}" download="${esc(track.filename)}"
                   title="Télécharger le fichier GPX" onclick="event.stopPropagation()">
                    <i class="fas fa-download"></i>
                </a>
            </div>
            <!-- Statistiques principales : distance, dénivelé+, durée -->
            <div class="track-stats">
                <div class="stat-box">
                    <div class="stat-value">${track.distance_km > 0 ? track.distance_km : '—'}</div>
                    <div class="stat-label">km</div>
                </div>
                <div class="stat-box">
                    <div class="stat-value">${track.elevation_gain > 0 ? '+' + track.elevation_gain : '—'}</div>
                    <div class="stat-label">D+ m</div>
                </div>
                <div class="stat-box">
                    <div class="stat-value">${dur || '—'}</div>
                    <div class="stat-label">Durée</div>
                </div>
            </div>
            <!-- Ligne secondaire : altitude min/max et dénivelé- -->
            <div class="track-stats-row">
                ${track.min_ele !== null ? `<span class="track-stat-inline"><i class="fas fa-mountain"></i><strong>${track.min_ele}–${track.max_ele} m</strong></span>` : ''}
                ${track.elevation_loss > 0 ? `<span class="track-stat-inline"><i class="fas fa-arrow-down"></i><strong>${track.elevation_loss} m</strong></span>` : ''}
            </div>
        </div>`;
    }).join('');

    // ── Gestionnaires d'événements ────────────────────────────────────────

    // Clic sur un parcours → zoom sur la carte
    trackList.querySelectorAll('.track-item').forEach(item => {
        item.addEventListener('click', () => {
            const idx = parseInt(item.dataset.index);
            trackList.querySelectorAll('.track-item').forEach(el => el.classList.remove('active'));
            item.classList.add('active');
            focusTrack(idx);
        });
    });

    // Clic sur le bouton info → ouvre la modal de détails
    trackList.querySelectorAll('.btn-info').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation(); // empêche le clic de se propager au track-item
            openTrackInfo(state.activeTracks[parseInt(btn.dataset.index)]);
        });
    });

    // Cases à cocher de visibilité → affiche/masque le parcours sur la carte
    trackList.querySelectorAll('.track-vis-cb').forEach(cb => {
        cb.addEventListener('change', e => {
            e.stopPropagation();
            const idx = parseInt(cb.dataset.index);
            toggleTrackVisibility(idx, cb.checked);
            // Atténue visuellement l'item quand son parcours est masqué
            cb.closest('.track-item').classList.toggle('track-hidden', !cb.checked);
        });
    });
}

/**
 * Retourne à la liste des lieux depuis le panneau des parcours.
 * Efface les tracés de la carte.
 */
function backToLocations() {
    document.getElementById('track-panel').style.display   = 'none';
    document.getElementById('sidebar-content').style.display = '';
    clearTracks();
    hideLegend();
    // Retire le style "actif" des marqueurs
    Object.values(state.markers).forEach(m =>
        m._icon?.classList.remove('active-marker')
    );
}

// ── Tracés sur la carte ───────────────────────────────────────────────────────

/**
 * Dessine tous les parcours d'un lieu sur la carte Leaflet.
 * Chaque parcours est affiché en polyline colorée avec un marqueur de départ.
 *
 * @param {Array} tracks - Tableau de parcours (avec leur tableau de points)
 */
function drawTracks(tracks) {
    clearTracks(); // retire les tracés précédents
    if (!tracks || !tracks.length) return;

    const allBounds = []; // pour calculer l'étendue totale

    tracks.forEach((track, i) => {
        const color = TRACK_COLORS[i % TRACK_COLORS.length];
        if (!track.points || !track.points.length) return;

        // Les points sont [lat, lon, ele, timestamp, hr] → on ne garde que [lat, lon]
        const latlngs = track.points.map(p => [p[0], p[1]]);

        // Création de la polyline sur la carte
        const poly = L.polyline(latlngs, {
            color,
            weight:   4,
            opacity:  0.85,
            lineJoin: 'round',
            lineCap:  'round',
        }).addTo(state.map);

        // Petit cercle coloré au point de départ
        const startIcon = L.divIcon({
            className: '',
            html: `<div style="width:10px;height:10px;background:${color};border:2px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>`,
            iconSize:   [10, 10],
            iconAnchor: [5, 5],
        });
        // Le marqueur de départ est stocké pour pouvoir être masqué/réaffiché
        const startMarker = L.marker(latlngs[0], { icon: startIcon, zIndexOffset: 100 })
            .addTo(state.map)
            .bindTooltip(`Départ – ${track.name}`, { direction: 'top' });

        // Tooltip au survol de la polyline
        poly.bindTooltip(
            `<b>${track.name}</b><br>${track.distance_km} km · D+ ${track.elevation_gain} m`,
            { sticky: true, className: 'leaflet-tooltip' }
        );

        // On stocke la polyline ET son marqueur ensemble pour les gérer en binôme
        state.activeTrackLayers.push({ poly, marker: startMarker });
        allBounds.push(...latlngs);
    });

    // Ajuste le zoom de la carte pour voir tous les parcours
    if (allBounds.length) {
        state.map.fitBounds(L.latLngBounds(allBounds), { padding: [40, 40] });
    }
}

/**
 * Supprime tous les tracés et marqueurs de départ de la carte.
 */
function clearTracks() {
    // Retire chaque polyline et son marqueur de départ associé
    state.activeTrackLayers.forEach(l => {
        state.map.removeLayer(l.poly);
        if (l.marker) state.map.removeLayer(l.marker);
    });
    state.activeTrackLayers = [];
}

/**
 * Zoome la carte sur un parcours spécifique.
 *
 * @param {number} index - Index du parcours dans state.activeTrackLayers
 */
function focusTrack(index) {
    const layer = state.activeTrackLayers[index];
    if (!layer) return;
    state.map.fitBounds(layer.poly.getBounds(), { padding: [50, 50] });
}

/**
 * Affiche ou masque un parcours individuel sur la carte.
 * La polyline et son marqueur de départ sont traités ensemble.
 *
 * @param {number}  index   - Index du parcours dans state.activeTrackLayers
 * @param {boolean} visible - true = afficher, false = masquer
 */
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

// ── Marqueurs des lieux sur la carte ─────────────────────────────────────────

/**
 * Place les marqueurs circulaires des lieux sur la carte.
 * La taille du marqueur augmente avec le nombre de parcours.
 *
 * @param {Array} locations - Tableau de lieux avec lat/lon
 */
function renderMapMarkers(locations) {
    // Supprime les anciens marqueurs
    Object.values(state.markers).forEach(m => state.map.removeLayer(m));
    state.markers = {};

    locations.forEach(loc => {
        if (!loc.lat || !loc.lon) return; // lieu sans coordonnées GPS (dossier vide)

        // Taille du cercle selon le nombre de parcours
        const size = loc.count >= 10 ? 44 : loc.count >= 5 ? 40 : 36;

        const icon = L.divIcon({
            className: '',
            html: `<div class="location-marker" style="width:${size}px;height:${size}px">
                        <span class="marker-count">${loc.count}</span>
                   </div>`,
            iconSize:    [size, size],
            iconAnchor:  [size / 2, size / 2],
            popupAnchor: [0, -(size / 2 + 5)],
        });

        const marker = L.marker([loc.lat, loc.lon], { icon })
            .addTo(state.map)
            .bindPopup(buildPopup(loc), { maxWidth: 240 });

        // Marqueur "spécial" : ne sera pas supprimé par clearTracks()
        marker._isLocationMarker = true;

        // Quand la popup s'ouvre : surligne le marqueur et l'élément sidebar
        marker.on('popupopen', (e) => {
            marker._icon?.querySelector('.location-marker')?.classList.add('active-marker');
            document.querySelector(`.location-item[data-name="${CSS.escape(loc.name)}"]`)?.classList.add('active');
            // Attache le bouton "Voir les parcours" après insertion dans le DOM
            const btn = e.popup.getElement()?.querySelector('.popup-see-btn');
            if (btn) btn.addEventListener('click', () => {
                state.map.closePopup();
                selectLocation(loc.name);
            });
        });

        marker.on('popupclose', () => {
            marker._icon?.querySelector('.location-marker')?.classList.remove('active-marker');
        });

        state.markers[loc.name] = marker;
    });
}

/**
 * Génère le HTML de la popup affichée au clic sur un marqueur.
 *
 * @param {Object} loc - Objet lieu (name, count)
 * @returns {string} HTML de la popup
 */
function buildPopup(loc) {
    return `<div class="popup-inner">
        <div class="popup-title"><i class="fas fa-mountain"></i>${esc(loc.name)}</div>
        <div class="popup-count">${loc.count} parcours GPX</div>
        <button class="popup-btn popup-see-btn">
            <i class="fas fa-route"></i> Voir les parcours
        </button>
    </div>`;
}

// Compatibilité ancienne version (plus utilisé mais conservé)
window.selectLocationFromMap = function(name) {
    state.map.closePopup();
    selectLocation(name);
};

function hideLegend() {} // stub (légende supprimée, conservé pour compatibilité)

// ── Authentification ──────────────────────────────────────────────────────────

/**
 * Vérifie si l'utilisateur est déjà authentifié dans cette session.
 * Si oui, exécute le callback directement.
 * Si non, affiche la modal de saisie du mot de passe.
 *
 * Le mot de passe est stocké dans sessionStorage (disparaît à la fermeture
 * de l'onglet, contrairement à localStorage qui est permanent).
 *
 * @param {Function} callback - Fonction à appeler après authentification réussie
 */
function requireAuth(callback) {
    if (sessionStorage.getItem('georando_authed') === '1') {
        callback(); // déjà authentifié, on exécute directement
        return;
    }
    state._authCallback = callback;
    document.getElementById('auth-password').value = '';
    document.getElementById('auth-error').style.display = 'none';
    openModal('modal-auth');
    setTimeout(() => document.getElementById('auth-password').focus(), 100);
}

/**
 * Soumet le formulaire d'authentification.
 * Appelle api/auth.php pour vérifier le mot de passe.
 * En cas de succès, mémorise l'état dans sessionStorage et exécute le callback.
 */
async function submitAuth() {
    const pwd   = document.getElementById('auth-password').value;
    const errEl = document.getElementById('auth-error');
    const btn   = document.getElementById('btn-confirm-auth');

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

    try {
        const res  = await fetch('api/auth.php', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ password: pwd }),
        });
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Mot de passe incorrect');

        // Mode "one-shot" : authentification à usage unique (ex: suppression)
        // Dans ce mode, le mot de passe n'est pas mémorisé dans sessionStorage
        if (state._authOnce) {
            state._authOnce = false;
            closeModal('modal-auth');
            if (state._authCallback) { state._authCallback(pwd); state._authCallback = null; }
            return;
        }

        // Mode normal : mémorise l'authentification pour toute la session
        sessionStorage.setItem('georando_authed', '1');
        sessionStorage.setItem('georando_password', pwd); // conservé pour les futurs appels
        closeModal('modal-auth');
        if (state._authCallback) { state._authCallback(); state._authCallback = null; }
    } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = 'flex';
        document.getElementById('auth-password').select();
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-unlock"></i>';
    }
}

// ── Liaison de l'interface utilisateur ───────────────────────────────────────

/**
 * Attache tous les gestionnaires d'événements de l'interface.
 * Appelé une seule fois au chargement de la page.
 */
function bindUI() {
    // Bouton "Retour aux lieux" dans le panneau des parcours
    document.getElementById('btn-back-locations').addEventListener('click', backToLocations);

    // Barre de recherche dans la sidebar
    document.getElementById('location-search').addEventListener('input', e => {
        filterLocations(e.target.value);
    });

    // Bouton "Nouveau lieu" (protégé par mot de passe)
    document.getElementById('btn-add-location').addEventListener('click', () => {
        requireAuth(() => openModal('modal-add-location'));
    });

    document.getElementById('btn-confirm-add-location').addEventListener('click', addLocation);

    // Bouton "Uploader GPX" (protégé par mot de passe)
    document.getElementById('btn-upload').addEventListener('click', () => {
        requireAuth(() => { populateLocationSelect(); openModal('modal-upload'); });
    });

    // Bouton "Comparer les parcours" (pas de protection à l'ouverture)
    document.getElementById('btn-compare').addEventListener('click', () => {
        openCompare();
    });

    // Bouton "Aide" → ouvre la modal de documentation utilisateur
    document.getElementById('btn-help').addEventListener('click', () => {
        openModal('modal-help');
    });

    document.getElementById('btn-confirm-upload').addEventListener('click', uploadGPX);

    // Zone de glisser-déposer pour l'upload de fichier
    const dropZone  = document.getElementById('file-drop-zone');
    const fileInput = document.getElementById('upload-file');

    dropZone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
        if (fileInput.files[0]) showSelectedFile(fileInput.files[0]);
    });

    dropZone.addEventListener('dragover',  e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        const file = e.dataTransfer.files[0];
        if (file) { fileInput.files = e.dataTransfer.files; showSelectedFile(file); }
    });

    // Boutons de fermeture des modals (attribut data-modal="id-de-la-modal")
    document.querySelectorAll('[data-modal]').forEach(btn => {
        btn.addEventListener('click', () => closeModal(btn.dataset.modal));
    });

    // Fermeture d'une modal en cliquant sur l'overlay sombre (fond)
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', e => {
            if (e.target === overlay) closeModal(overlay.id);
        });
    });

    // Fermeture du panneau d'info carte (bouton ×)
    document.getElementById('btn-close-info')?.addEventListener('click', () => {
        document.getElementById('map-info').style.display = 'none';
    });

    // Authentification : soumettre avec le bouton ou la touche Entrée
    document.getElementById('btn-confirm-auth').addEventListener('click', submitAuth);
    document.getElementById('auth-password').addEventListener('keydown', e => {
        if (e.key === 'Enter') submitAuth();
    });

    // Touche Échap : ferme la première modal ouverte
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay').forEach(m => {
                if (m.style.display !== 'none') closeModal(m.id);
            });
        }
    });
}

// ── Création d'un nouveau lieu ────────────────────────────────────────────────

/**
 * Envoie une requête à api/add_location.php pour créer un nouveau dossier
 * dans Datas/ et rafraîchit la liste des lieux.
 */
async function addLocation() {
    const name = document.getElementById('new-location-name').value.trim();
    if (!name) { showToast('Veuillez saisir un nom de lieu', 'error'); return; }

    const btn = document.getElementById('btn-confirm-add-location');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Création...';

    try {
        const res = await fetch('api/add_location.php', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ name, password: sessionStorage.getItem('georando_password') }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erreur');

        closeModal('modal-add-location');
        document.getElementById('new-location-name').value = '';
        showToast(data.message, 'success');
        await loadLocations(); // rafraîchit la sidebar
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-plus"></i> Créer le lieu';
    }
}

// ── Upload GPX ────────────────────────────────────────────────────────────────

/**
 * Remplit la liste déroulante de choix du lieu dans la modal d'upload.
 * Pré-sélectionne le lieu actuellement ouvert si disponible.
 */
function populateLocationSelect() {
    const select = document.getElementById('upload-location');
    select.innerHTML = '<option value="">-- Sélectionner un lieu --</option>' +
        state.locations.map(l => `<option value="${esc(l.name)}">${esc(l.name)}</option>`).join('');
    if (state.activeLocation) select.value = state.activeLocation;
}

/**
 * Affiche le nom du fichier sélectionné dans la zone de drop.
 * Cache la zone de drop et affiche une ligne de confirmation.
 *
 * @param {File} file - Objet File sélectionné
 */
function showSelectedFile(file) {
    const div = document.getElementById('file-selected');
    document.getElementById('file-drop-zone').style.display = 'none';
    div.style.display = 'flex';
    div.innerHTML = `<i class="fas fa-file-alt"></i> ${esc(file.name)} <small style="color:var(--text-light);margin-left:auto">${formatFileSize(file.size)}</small>`;
}

/**
 * Soumet le formulaire d'upload via FormData (multipart).
 * Après succès, rafraîchit la sidebar et recharge les parcours si on est
 * déjà sur ce lieu.
 */
async function uploadGPX() {
    const location  = document.getElementById('upload-location').value;
    const fileInput = document.getElementById('upload-file');
    const file      = fileInput.files[0];

    if (!location) { showToast('Veuillez sélectionner un lieu', 'error'); return; }
    if (!file)     { showToast('Veuillez sélectionner un fichier GPX', 'error'); return; }

    const btn = document.getElementById('btn-confirm-upload');
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Upload...';

    try {
        const formData = new FormData();
        formData.append('location', location);
        formData.append('gpx_file', file);
        formData.append('password', sessionStorage.getItem('georando_password') || '');

        const res  = await fetch('api/upload.php', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erreur');

        closeModal('modal-upload');
        resetUploadForm();
        showToast(data.message, 'success');
        await loadLocations();

        // Si on regardait déjà ce lieu, recharge ses parcours
        if (state.activeLocation === location) loadTracks(location);
    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-upload"></i> Uploader';
    }
}

// ── Comparaison de parcours ───────────────────────────────────────────────────

let compareData = null; // cache du résultat de comparaison (évite un recalcul)

/**
 * Ouvre la modal de comparaison et lance l'analyse des parcours similaires.
 * Le calcul est effectué côté serveur (api/compare.php) et peut prendre
 * quelques secondes selon le nombre de fichiers GPX.
 */
async function openCompare() {
    openModal('modal-compare');

    // Réinitialise l'affichage
    document.getElementById('compare-status').style.display  = 'block';
    document.getElementById('compare-status').innerHTML =
        '<div class="loading"><i class="fas fa-spinner fa-spin"></i> Analyse en cours&hellip; <small>(peut prendre quelques secondes)</small></div>';
    document.getElementById('compare-summary').style.display = 'none';
    document.getElementById('compare-list').innerHTML        = '';

    // Liaison du slider de seuil (réaffiche les résultats quand on le déplace)
    const slider = document.getElementById('cmp-threshold');
    slider.oninput = () => {
        document.getElementById('cmp-threshold-val').textContent = slider.value + ' %';
        if (compareData) renderCompareResults(compareData, parseInt(slider.value));
    };

    try {
        const res = await fetch('api/compare.php');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        compareData = await res.json();

        if (!Array.isArray(compareData.results)) {
            throw new Error('Réponse invalide (results manquant). Vérifiez les logs PHP.');
        }

        document.getElementById('compare-status').style.display  = 'none';
        document.getElementById('compare-summary').style.display = 'flex';
        document.getElementById('cmp-total-tracks').textContent  = compareData.total_tracks;
        document.getElementById('cmp-total-pairs').textContent   = compareData.total_pairs.toLocaleString('fr-FR');

        renderCompareResults(compareData, parseInt(slider.value) || 75);
    } catch (err) {
        document.getElementById('compare-status').innerHTML =
            `<div class="empty-state"><i class="fas fa-exclamation-triangle"></i>Erreur : ${esc(err.message)}</div>`;
    }
}

/**
 * Affiche la liste des paires similaires filtrées par le seuil courant.
 *
 * @param {Object} data      - Résultat complet de l'API compare.php
 * @param {number} threshold - Seuil de similarité minimum (ex: 75)
 */
function renderCompareResults(data, threshold) {
    // Filtre uniquement les paires au-dessus du seuil
    const filtered = data.results.filter(r => r.similarity >= threshold);
    document.getElementById('cmp-similar').textContent = filtered.length;

    const list = document.getElementById('compare-list');

    if (!filtered.length) {
        list.innerHTML = `<div class="compare-empty"><i class="fas fa-check-circle"></i>Aucune paire similaire à ce seuil.</div>`;
        return;
    }

    // Construction des cartes une par une (try/catch pour isoler les erreurs)
    let html = '';
    for (let i = 0; i < filtered.length; i++) {
        try {
            html += buildCompareCard(filtered[i]);
        } catch(e) {
            html += `<div style="color:red;padding:8px">Erreur carte ${i}: ${e.message}</div>`;
        }
    }
    list.innerHTML = html;

    // Délégation des clics sur les boutons "supprimer" (car HTML généré dynamiquement)
    list.querySelectorAll('.btn-del-track').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            deleteTrack(btn.dataset.location, btn.dataset.filename, btn);
        });
    });
}

/**
 * Génère le HTML d'une "carte" de comparaison affichant les deux parcours
 * similaires, leur score de similarité, et les boutons d'action.
 *
 * @param {Object} r - Objet résultat { similarity, track_a, track_b }
 * @returns {string} HTML de la carte
 */
function buildCompareCard(r) {
    const titleA = formatTrackTitle(r.track_a.date);
    const titleB = formatTrackTitle(r.track_b.date);
    const pct    = r.similarity; // pourcentage 0-100

    const sameLocation = r.track_a.location === r.track_b.location;

    // URLs de téléchargement pour chaque parcours
    const dlA = 'api/download.php?location=' + encodeURIComponent(r.track_a.location) + '&file=' + encodeURIComponent(r.track_a.filename);
    const dlB = 'api/download.php?location=' + encodeURIComponent(r.track_b.location) + '&file=' + encodeURIComponent(r.track_b.filename);

    // Couleurs du badge de similarité selon le score
    const badgeColor = pct >= 90 ? '#2d6a10' : pct >= 80 ? '#7a5a00' : '#8a4500';
    const badgeBg    = pct >= 90 ? '#e8f5e0' : pct >= 80 ? '#fff8e0' : '#fef0e0';

    const sameTag   = sameLocation
        ? ' <span style="font-size:9px;background:#c8dfa4;color:#1a3a0a;border-radius:8px;padding:1px 6px;font-weight:700">même lieu</span>'
        : '';

    const btnStyle = 'border:none;background:none;cursor:pointer;font-size:13px;padding:2px 5px;border-radius:4px;flex-shrink:0;line-height:1';
    const delStyle = btnStyle + ';color:#c0392b' + ';title="Supprimer ce parcours"';

    return '<div style="background:#fff;border:1px solid #ddd;border-radius:8px;overflow:hidden;margin-bottom:6px">'
        // Bande colorée avec le score de similarité
        + '<div style="display:flex;align-items:center;background:' + badgeBg + ';padding:5px 12px;gap:8px">'
        +   '<span style="font-size:15px;font-weight:800;color:' + badgeColor + '">' + pct + '%</span>'
        +   '<span style="font-size:10px;color:' + badgeColor + ';text-transform:uppercase;letter-spacing:.5px">similaire</span>'
        +   sameTag
        + '</div>'
        // Parcours A
        + '<div style="display:flex;align-items:center;padding:7px 12px;gap:8px;border-bottom:1px solid #f0ead6">'
        +   '<span style="width:8px;height:8px;border-radius:50%;background:#4a7c2f;flex-shrink:0;display:inline-block"></span>'
        +   '<div style="min-width:0;flex:1">'
        +     '<div style="font-size:10px;font-weight:700;color:#2d5a1b;text-transform:uppercase">' + esc(r.track_a.location) + '</div>'
        +     '<div style="font-size:12px;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(titleA) + '</div>'
        +     (r.track_a.distance ? '<div style="font-size:11px;color:#7a8b6e;font-weight:600">' + r.track_a.distance + ' km</div>' : '')
        +   '</div>'
        +   '<a href="' + dlA + '" download="' + esc(r.track_a.filename) + '" style="' + btnStyle + ';color:#7aad42;text-decoration:none" title="Télécharger" onclick="event.stopPropagation()">&#11015;</a>'
        +   '<button class="btn-del-track" style="' + delStyle + '" data-location="' + esc(r.track_a.location) + '" data-filename="' + esc(r.track_a.filename) + '">&#128465;</button>'
        + '</div>'
        // Parcours B
        + '<div style="display:flex;align-items:center;padding:7px 12px;gap:8px">'
        +   '<span style="width:8px;height:8px;border-radius:50%;background:#d9732a;flex-shrink:0;display:inline-block"></span>'
        +   '<div style="min-width:0;flex:1">'
        +     '<div style="font-size:10px;font-weight:700;color:#2d5a1b;text-transform:uppercase">' + esc(r.track_b.location) + '</div>'
        +     '<div style="font-size:12px;color:#333;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(titleB) + '</div>'
        +     (r.track_b.distance ? '<div style="font-size:11px;color:#7a8b6e;font-weight:600">' + r.track_b.distance + ' km</div>' : '')
        +   '</div>'
        +   '<a href="' + dlB + '" download="' + esc(r.track_b.filename) + '" style="' + btnStyle + ';color:#7aad42;text-decoration:none" title="Télécharger" onclick="event.stopPropagation()">&#11015;</a>'
        +   '<button class="btn-del-track" style="' + delStyle + '" data-location="' + esc(r.track_b.location) + '" data-filename="' + esc(r.track_b.filename) + '">&#128465;</button>'
        + '</div>'
        + '</div>';
}

/**
 * Demande une authentification "one-shot" (usage unique).
 * Contrairement à requireAuth(), le mot de passe N'EST PAS mémorisé
 * dans sessionStorage. Utilisé pour les suppressions.
 *
 * @param {Function} callback - Appelée avec le mot de passe en argument
 */
function requirePasswordOnce(callback) {
    state._authCallback = callback;
    state._authOnce     = true; // flag : ne pas mémoriser dans sessionStorage
    document.getElementById('auth-password').value = '';
    document.getElementById('auth-error').style.display = 'none';
    openModal('modal-auth');
    setTimeout(() => document.getElementById('auth-password').focus(), 100);
}

/**
 * Supprime un parcours GPX après confirmation et authentification.
 * Met à jour l'interface sans recharger la page entière.
 *
 * @param {string}      location - Nom du lieu
 * @param {string}      filename - Nom du fichier .gpx
 * @param {HTMLElement} btn      - Bouton cliqué (pour le feedback visuel)
 */
async function deleteTrack(location, filename, btn) {
    if (!confirm('Supprimer "' + filename + '" de "' + location + '" ?\nCette action est irréversible.')) return;

    requirePasswordOnce(async (pwd) => {
        btn.disabled    = true;
        btn.textContent = '…';

        try {
            const res  = await fetch('api/delete.php', {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ password: pwd, location, filename }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erreur');

            // Grise visuellement la ligne du parcours supprimé
            const row = btn.closest('div[style*="border-bottom"],div[style*="padding:7px"]');
            if (row) {
                row.style.opacity    = '0.4';
                row.style.background = '#fafafa';
                btn.remove();
            }

            compareData = null; // invalide le cache pour forcer un recalcul
            showToast(data.message, 'success');
            loadLocations(); // rafraîchit les compteurs
        } catch (err) {
            btn.disabled    = false;
            btn.textContent = '🗑';
            showToast(err.message, 'error');
        }
    });
}

/**
 * Réinitialise le formulaire d'upload (après un upload réussi ou annulation).
 */
function resetUploadForm() {
    document.getElementById('upload-file').value         = '';
    document.getElementById('file-drop-zone').style.display = 'block';
    document.getElementById('file-selected').style.display  = 'none';
    document.getElementById('file-selected').innerHTML       = '';
}

// ── Gestion des modals ────────────────────────────────────────────────────────

/**
 * Ouvre une modal en passant son overlay de display:none à display:flex.
 * @param {string} id - Identifiant HTML de l'overlay de la modal
 */
function openModal(id) {
    document.getElementById(id).style.display = 'flex';
}

/**
 * Ferme une modal en passant son overlay à display:none.
 * @param {string} id - Identifiant HTML de l'overlay de la modal
 */
function closeModal(id) {
    document.getElementById(id).style.display = 'none';
}

// ── Notifications toast ───────────────────────────────────────────────────────

let toastTimer; // référence au timer pour éviter les doublons

/**
 * Affiche une notification temporaire (toast) en bas de page.
 * Disparaît automatiquement après 3,5 secondes.
 *
 * @param {string} message - Texte à afficher
 * @param {string} type    - 'success' | 'error' | 'info'
 */
function showToast(message, type = 'info') {
    const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
    const toast = document.getElementById('toast');
    toast.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i> ${esc(message)}`;
    toast.className = `toast visible ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3500);
}

// ── Utilitaires ───────────────────────────────────────────────────────────────

/**
 * Échappe les caractères HTML spéciaux pour éviter les injections XSS.
 * À utiliser SYSTÉMATIQUEMENT avant d'insérer du texte dans le DOM via innerHTML.
 *
 * @param {*} str - Valeur à échapper (sera convertie en string)
 * @returns {string} Chaîne sécurisée
 */
function esc(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Formate une date ISO en format français lisible.
 * Ex : "2024-03-19T08:30:00Z" → "19 mars 2024"
 *
 * @param {string} isoString - Date au format ISO 8601
 * @returns {string} Date formatée ou chaîne vide
 */
function formatDate(isoString) {
    if (!isoString) return '';
    try {
        const d = new Date(isoString);
        return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch { return ''; }
}

/**
 * Formate une date ISO en titre de parcours.
 * Ex : "Parcours du 19 mars 2024 à 08h30"
 *
 * @param {string} isoString - Date au format ISO 8601
 * @returns {string} Titre formaté
 */
function formatTrackTitle(isoString) {
    if (!isoString) return 'Parcours sans date';
    try {
        const d   = new Date(isoString);
        const day = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
        const h   = d.getHours().toString().padStart(2, '0');
        const m   = d.getMinutes().toString().padStart(2, '0');
        return `Parcours du ${day} à ${h}h${m}`;
    } catch { return 'Parcours sans date'; }
}

/**
 * Formate une durée en secondes en texte lisible.
 * Ex : 3665 → "1h01" | 540 → "9 min"
 *
 * @param {number} seconds - Durée en secondes
 * @returns {string} Durée formatée
 */
function formatDuration(seconds) {
    if (!seconds || seconds <= 0) return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h${m.toString().padStart(2, '0')}`;
    return `${m} min`;
}

/**
 * Formate une taille de fichier en octets en unité lisible.
 * Ex : 1536000 → "1.5 Mo"
 *
 * @param {number} bytes - Taille en octets
 * @returns {string} Taille formatée
 */
function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' o';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
    return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
}

/**
 * Formate une allure (secondes par km) en notation "min'sec"".
 * Ex : 366 → "6'06""
 *
 * @param {number} secPerKm - Allure en secondes par km
 * @returns {string} Allure formatée
 */
function formatPace(secPerKm) {
    if (!secPerKm || secPerKm <= 0) return '—';
    const m = Math.floor(secPerKm / 60);
    const s = Math.round(secPerKm % 60);
    return `${m}'${s.toString().padStart(2, '0')}"`;
}

// ── Modal d'informations du parcours ─────────────────────────────────────────

/**
 * Ouvre la modal de détails d'un parcours et la remplit avec les données
 * calculées côté serveur et les graphiques générés côté client.
 *
 * @param {Object} track - Objet parcours retourné par gpx_data.php
 */
function openTrackInfo(track) {
    if (!track) return;
    document.getElementById('info-modal-title').textContent = formatTrackTitle(track.date);
    document.getElementById('info-modal-body').innerHTML    = buildTrackInfoHTML(track);
    openModal('modal-track-info');
}

/**
 * Construit tout le contenu HTML de la modal d'informations :
 * badges, cartes de stats, graphiques SVG, détails techniques.
 *
 * @param {Object} track - Objet parcours complet
 * @returns {string} HTML complet du corps de la modal
 */
function buildTrackInfoHTML(track) {
    // Détection des types de données disponibles
    const hasElev = track.points && track.points.some(p => p[2] != null);
    const hasTime = track.points && track.points.length > 0 && track.points[0][3] != null;
    const hasHR   = track.has_hr && track.points && track.points.some(p => p[4] != null);

    const speedStr = track.avg_speed_kmh ? track.avg_speed_kmh.toFixed(1) : '—';
    const paceStr  = track.avg_pace_sec_per_km ? formatPace(track.avg_pace_sec_per_km) : '—';

    // Date complète pour le badge d'en-tête
    const dateStr = track.date
        ? new Date(track.date).toLocaleDateString('fr-FR', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
          })
        : 'Date inconnue';

    // Type d'activité avec icône adaptée
    const actType  = track.activity_type || '';
    const actLabel = actType ? actType.charAt(0).toUpperCase() + actType.slice(1).toLowerCase() : '';
    const actIcon  = getActivityIcon(actType);

    let html = '';

    // ── Badges d'en-tête ──────────────────────────────────────────────────
    html += `<div class="info-meta">`;
    html += `<span class="info-badge info-badge-date"><i class="fas fa-calendar-alt"></i> ${esc(dateStr)}</span>`;
    if (actLabel) html += `<span class="info-badge info-badge-activity"><i class="fas ${actIcon}"></i> ${esc(actLabel)}</span>`;
    if (track.has_hr) html += `<span class="info-badge" style="background:#fde8e8;color:#c0392b;border:1px solid #f5c6c6"><i class="fas fa-heart-pulse"></i> FC disponible</span>`;
    html += `</div>`;

    // ── Statistiques principales (4 grandes cartes) ───────────────────────
    html += `<div class="info-stats-primary">`;
    html += infoStatCard(track.distance_km > 0 ? track.distance_km : '—', 'km', 'Distance', true);
    html += infoStatCard(track.duration ? formatDuration(track.duration) : '—', '', 'Durée', false);
    html += infoStatCard(track.elevation_gain > 0 ? '+' + track.elevation_gain : '—', 'm', 'Dénivelé +', false);
    html += infoStatCard(track.elevation_loss > 0 ? '−' + track.elevation_loss : '—', 'm', 'Dénivelé −', false);
    html += `</div>`;

    // ── Statistiques secondaires (4 petites cartes) ───────────────────────
    html += `<div class="info-stats-secondary">`;
    html += infoStatCardSm(speedStr, 'km/h', 'Vitesse moy.');
    html += infoStatCardSm(paceStr,  '/km',  'Allure moy.');
    html += infoStatCardSm(track.min_ele !== null ? track.min_ele + ' m' : '—', '', 'Altitude min');
    html += infoStatCardSm(track.max_ele !== null ? track.max_ele + ' m' : '—', '', 'Altitude max');
    html += `</div>`;

    // ── Profil altimétrique (graphique SVG) ───────────────────────────────
    if (hasElev && track.points.length > 2) {
        html += `<div class="info-chart-section">`;
        html += `<div class="info-chart-title"><i class="fas fa-mountain"></i> Profil altimétrique</div>`;
        html += `<div class="info-chart-wrap">${buildElevationSVG(track.points)}</div>`;
        html += `</div>`;
    }

    // ── Graphique de vitesse (uniquement si timestamps disponibles) ────────
    if (hasTime) {
        const speedSVG = buildSpeedSVG(track.points);
        if (speedSVG) {
            html += `<div class="info-chart-section">`;
            html += `<div class="info-chart-title"><i class="fas fa-gauge-high"></i> Vitesse</div>`;
            html += `<div class="info-chart-wrap">${speedSVG}</div>`;
            html += `</div>`;
        }
    }

    // ── Graphique de fréquence cardiaque ──────────────────────────────────
    if (hasHR) {
        html += `<div class="info-chart-section">`;
        html += `<div class="info-chart-title"><i class="fas fa-heart-pulse"></i> Fréquence cardiaque</div>`;
        // Résumé FC avant le graphique
        if (track.avg_hr || track.max_hr || track.min_hr) {
            html += `<div style="display:flex;gap:8px;margin-bottom:8px">`;
            if (track.avg_hr) html += `<span class="hr-zone-pill" style="background:#fde8e8;color:#c0392b">Moy. ${track.avg_hr} bpm</span>`;
            if (track.max_hr) html += `<span class="hr-zone-pill" style="background:#fde8e8;color:#c0392b">Max ${track.max_hr} bpm</span>`;
            if (track.min_hr) html += `<span class="hr-zone-pill" style="background:#fde8e8;color:#c0392b">Min ${track.min_hr} bpm</span>`;
            html += `</div>`;
        }
        html += `<div class="info-chart-wrap">${buildHrSVG(track.points, track.avg_hr)}</div>`;
        html += `</div>`;
    }

    // ── Détails techniques ────────────────────────────────────────────────
    html += `<div class="info-footer-details">`;
    html += infoDetailItem('fa-file-alt',      'Fichier',                  track.filename);
    html += infoDetailItem('fa-map-pin',        'Points GPS enregistrés',   track.point_count.toLocaleString('fr-FR'));
    if (track.min_ele !== null && track.max_ele !== null) {
        html += infoDetailItem('fa-arrows-up-down', 'Amplitude altimétrique', `${track.max_ele - track.min_ele} m`);
    }
    if (track.points && track.points[0]) {
        const [slat, slon] = track.points[0];
        html += infoDetailItem('fa-location-dot', 'Coordonnées départ', `${slat.toFixed(5)}, ${slon.toFixed(5)}`);
    }
    html += `</div>`;

    return html;
}

// ── Composants de la modal info ───────────────────────────────────────────────

/**
 * Génère une carte de statistique principale (grande, avec surlignage optionnel).
 */
function infoStatCard(value, unit, label, highlight) {
    return `<div class="info-stat-card${highlight ? ' highlight' : ''}">
        <div class="info-stat-value">${esc(String(value))}${unit ? `<span class="info-stat-unit"> ${unit}</span>` : ''}</div>
        <div class="info-stat-label">${label}</div>
    </div>`;
}

/**
 * Génère une carte de statistique secondaire (plus petite).
 */
function infoStatCardSm(value, unit, label) {
    return `<div class="info-stat-card">
        <div class="info-stat-value sm">${esc(String(value))}${unit ? `<span class="info-stat-unit"> ${unit}</span>` : ''}</div>
        <div class="info-stat-label">${label}</div>
    </div>`;
}

/**
 * Génère une ligne de détail technique (icône + label + valeur).
 */
function infoDetailItem(icon, label, value) {
    return `<div class="info-detail-item">
        <i class="fas ${icon}"></i>
        <span>${label} : <strong>${esc(String(value))}</strong></span>
    </div>`;
}

/**
 * Retourne le nom d'icône Font Awesome approprié au type d'activité.
 *
 * @param {string} type - Type d'activité (ex: "running", "hiking")
 * @returns {string} Classe d'icône FA (ex: "fa-person-running")
 */
function getActivityIcon(type) {
    const t = (type || '').toLowerCase();
    if (t.includes('run'))                                       return 'fa-person-running';
    if (t.includes('hik') || t.includes('walk') || t.includes('rando')) return 'fa-person-hiking';
    if (t.includes('cycl') || t.includes('bike') || t.includes('velo')) return 'fa-bicycle';
    if (t.includes('swim'))                                      return 'fa-person-swimming';
    return 'fa-route'; // icône par défaut
}

// ── Calculs géométriques ──────────────────────────────────────────────────────

/**
 * Calcule la distance en mètres entre deux points GPS (JavaScript).
 * Implémentation de la formule de Haversine, identique à la version PHP.
 *
 * @param {number} lat1 - Latitude du point 1 (degrés décimaux)
 * @param {number} lon1 - Longitude du point 1
 * @param {number} lat2 - Latitude du point 2
 * @param {number} lon2 - Longitude du point 2
 * @returns {number} Distance en mètres
 */
function haversineJS(lat1, lon1, lat2, lon2) {
    const R    = 6371000; // rayon de la Terre en mètres
    const phi1 = lat1 * Math.PI / 180;
    const phi2 = lat2 * Math.PI / 180;
    const dphi = (lat2 - lat1) * Math.PI / 180;
    const dlam = (lon2 - lon1) * Math.PI / 180;
    const a    = Math.sin(dphi/2)**2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dlam/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Calcule un pas d'axe "joli" pour un graphique.
 * Ex : pour une plage de 237m, retourne 50 (pas → 5 graduations nettes).
 *
 * @param {number} range    - Plage de valeurs (max - min)
 * @param {number} maxTicks - Nombre maximum de graduations souhaité
 * @returns {number} Pas de graduation (multiple de 1, 2, 2.5, 5 ou 10)
 */
function calcNiceStep(range, maxTicks) {
    if (range <= 0) return 1;
    const roughStep = range / maxTicks;
    const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
    for (const mult of [1, 2, 2.5, 5, 10]) {
        if (mult * mag * maxTicks >= range) return mult * mag;
    }
    return 10 * mag;
}

/**
 * Applique un lissage par moyenne glissante sur un tableau de valeurs.
 * Utilisé pour supprimer le bruit des mesures GPS de vitesse.
 *
 * @param {number[]} arr - Tableau de valeurs à lisser
 * @param {number}   win - Largeur de la fenêtre de lissage
 * @returns {number[]} Tableau lissé de même taille
 */
function smoothArray(arr, win) {
    const half = Math.floor(win / 2);
    return arr.map((_, i) => {
        const s  = Math.max(0, i - half);
        const e  = Math.min(arr.length - 1, i + half);
        const sl = arr.slice(s, e + 1);
        return sl.reduce((a, b) => a + b, 0) / sl.length;
    });
}

// ── Générateurs de graphiques SVG ────────────────────────────────────────────

/**
 * Génère le SVG de la grille d'un graphique (lignes de grille + labels des axes).
 * Factorisation commune aux trois graphiques (élévation, vitesse, FC).
 *
 * @param {number} pL    - Padding gauche (espace pour les labels Y)
 * @param {number} pR    - Padding droit
 * @param {number} pT    - Padding haut
 * @param {number} cW    - Largeur de la zone de tracé
 * @param {number} cH    - Hauteur de la zone de tracé
 * @param {number} W     - Largeur totale du SVG
 * @param {number} H     - Hauteur totale du SVG
 * @param {number} minV  - Valeur minimum de l'axe Y
 * @param {number} maxV  - Valeur maximum de l'axe Y
 * @param {number} maxD  - Distance maximum de l'axe X (en km)
 * @param {number} stepY - Pas de graduation de l'axe Y
 * @param {number} stepX - Pas de graduation de l'axe X
 * @param {string} unitY - Unité de l'axe Y (ex: "m", "km/h", "bpm")
 * @returns {string} SVG des éléments de grille
 */
function svgGrid(pL, pR, pT, cW, cH, W, H, minV, maxV, maxD, stepY, stepX, unitY) {
    const yOf = v => pT + (1 - (v - minV) / (maxV - minV)) * cH;
    const xOf = d => pL + (d / maxD) * cW;
    let g = '';

    // Lignes horizontales et labels de l'axe Y (altitude, vitesse, FC)
    const yStart = Math.ceil(minV / stepY) * stepY;
    for (let v = yStart; v <= maxV + stepY * 0.01; v += stepY) {
        const y = yOf(v).toFixed(1);
        g += `<line x1="${pL}" y1="${y}" x2="${pL + cW}" y2="${y}" stroke="#e8e2d6" stroke-width="0.7"/>`;
        g += `<text x="${pL - 5}" y="${(+y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#aaa" font-family="system-ui,sans-serif">${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
    }

    // Étiquette d'unité en haut à gauche de l'axe Y
    g += `<text x="${pL - 5}" y="${pT - 3}" text-anchor="end" font-size="9" fill="#ccc" font-family="system-ui,sans-serif">${unitY}</text>`;

    // Lignes verticales et labels de l'axe X (distance en km)
    for (let d = 0; d <= maxD + stepX * 0.05; d += stepX) {
        if (d > maxD + stepX * 0.1) break;
        const x = xOf(d).toFixed(1);
        g += `<line x1="${x}" y1="${pT}" x2="${x}" y2="${pT + cH}" stroke="#f0ead6" stroke-width="0.7"/>`;
        g += `<text x="${x}" y="${H - 2}" text-anchor="middle" font-size="10" fill="#bbb" font-family="system-ui,sans-serif">${d < 10 ? d.toFixed(1) : Math.round(d)} km</text>`;
    }
    return g;
}

/**
 * Construit la commande de chemin SVG (attribut "d") pour une ligne brisée.
 * Chaque point doit avoir { d: distance_km, v: valeur }.
 *
 * @param {Array}    data - Tableau de { d, v }
 * @param {Function} xOf  - Fonction de mapping distance → coordonnée X
 * @param {Function} yOf  - Fonction de mapping valeur → coordonnée Y
 * @returns {string} Commande SVG path (M x y L x y L x y …)
 */
function buildLinePath(data, xOf, yOf) {
    if (!data.length) return '';
    let d = `M ${xOf(data[0].d).toFixed(1)} ${yOf(data[0].v).toFixed(1)}`;
    for (let i = 1; i < data.length; i++) {
        d += ` L ${xOf(data[i].d).toFixed(1)} ${yOf(data[i].v).toFixed(1)}`;
    }
    return d;
}

// ── Graphique : profil altimétrique ──────────────────────────────────────────

/**
 * Génère un graphique SVG du profil altimétrique du parcours.
 * Axe X = distance cumulée (km), axe Y = altitude (m).
 * Inclut : aire remplie, courbe verte, grille, points min/max annotés.
 *
 * @param {Array} points - Tableau de points [lat, lon, ele, time_unix, hr]
 * @returns {string} SVG complet sous forme de chaîne HTML
 */
function buildElevationSVG(points) {
    // Calcul de la distance cumulée et extraction des altitudes
    const raw = [];
    let cumDist = 0, prevLat = null, prevLon = null;
    for (const p of points) {
        const [lat, lon, ele] = p;
        if (prevLat !== null) cumDist += haversineJS(prevLat, prevLon, lat, lon) / 1000;
        if (ele != null) raw.push({ d: cumDist, v: ele });
        prevLat = lat; prevLon = lon;
    }
    if (raw.length < 2) return '<p style="color:#aaa;text-align:center;padding:20px;font-size:12px">Données d\'altitude insuffisantes</p>';

    // Dimensions du SVG
    const W = 720, H = 170; // largeur et hauteur totales
    const pL = 52, pR = 14, pT = 14, pB = 32; // paddings (L=left, R=right, T=top, B=bottom)
    const cW = W - pL - pR; // largeur de la zone de tracé
    const cH = H - pT - pB; // hauteur de la zone de tracé

    // Bornes des données
    const allE  = raw.map(p => p.v);
    const minE  = Math.min(...allE);
    const maxE  = Math.max(...allE);
    const maxD  = raw[raw.length - 1].d || 1;
    const eRange = maxE - minE || 50;
    const ePad   = eRange * 0.12; // marge de 12% au-dessus et en-dessous

    // Bornes de l'axe Y avec marges
    const eMin  = minE - ePad, eMax = maxE + ePad, eFull = eMax - eMin;

    // Fonctions de projection : valeur → coordonnée pixel
    const xOf = d => pL + (d / maxD) * cW;
    const yOf = v => pT + (1 - (v - eMin) / eFull) * cH; // Y inversé (SVG origine en haut)

    // Chemin de la courbe d'altitude
    const linePath = buildLinePath(raw, xOf, yOf);

    // Chemin de la zone remplie (courbe + retour à la ligne de base)
    const baseline = (pT + cH).toFixed(1);
    const areaPath = linePath + ` L ${xOf(maxD).toFixed(1)} ${baseline} L ${xOf(0).toFixed(1)} ${baseline} Z`;

    // Graduations
    const stepY = calcNiceStep(eRange, 4);
    const stepX = calcNiceStep(maxD,   5);
    const grid  = svgGrid(pL, pR, pT, cW, cH, W, H, eMin, eMax, maxD, stepY, stepX, 'm');

    // Marqueurs sur le point le plus bas (bleu) et le plus haut (orange)
    const minIdx = allE.indexOf(minE), maxIdx = allE.indexOf(maxE);
    const marks = `
        <circle cx="${xOf(raw[minIdx].d).toFixed(1)}" cy="${yOf(minE).toFixed(1)}" r="3.5" fill="#4e91c9" stroke="#fff" stroke-width="1.5"/>
        <text x="${xOf(raw[minIdx].d).toFixed(1)}" y="${(yOf(minE) + 14).toFixed(1)}" text-anchor="middle" font-size="9" fill="#4e91c9" font-family="system-ui,sans-serif">${Math.round(minE)} m</text>
        <circle cx="${xOf(raw[maxIdx].d).toFixed(1)}" cy="${yOf(maxE).toFixed(1)}" r="3.5" fill="#d9732a" stroke="#fff" stroke-width="1.5"/>
        <text x="${xOf(raw[maxIdx].d).toFixed(1)}" y="${(yOf(maxE) - 7).toFixed(1)}" text-anchor="middle" font-size="9" fill="#d9732a" font-family="system-ui,sans-serif">${Math.round(maxE)} m</text>`;

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">
        <defs>
            <!-- Dégradé vertical : vert opaque en haut → transparent en bas -->
            <linearGradient id="elevGrad" gradientUnits="userSpaceOnUse" x1="${pL}" y1="${pT}" x2="${pL}" y2="${pT + cH}">
                <stop offset="0%"   stop-color="#4a7c2f" stop-opacity="0.45"/>
                <stop offset="100%" stop-color="#4a7c2f" stop-opacity="0.03"/>
            </linearGradient>
        </defs>
        <!-- Fond de la zone de tracé -->
        <rect x="${pL}" y="${pT}" width="${cW}" height="${cH}" fill="#faf8f3" rx="2"/>
        ${grid}
        <!-- Aire remplie sous la courbe -->
        <path d="${areaPath}" fill="url(#elevGrad)" stroke="none"/>
        <!-- Courbe d'altitude -->
        <path d="${linePath}" fill="none" stroke="#4a7c2f" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <!-- Marqueurs min/max -->
        ${marks}
    </svg>`;
}

// ── Graphique : vitesse ───────────────────────────────────────────────────────

/**
 * Génère un graphique SVG de la vitesse instantanée sur le parcours.
 * La vitesse est calculée entre chaque paire de points consécutifs (avec timestamp),
 * puis lissée par moyenne glissante pour supprimer le bruit GPS.
 * Une ligne pointillée orange indique la vitesse moyenne.
 *
 * @param {Array} points - Tableau de points [lat, lon, ele, time_unix, hr]
 * @returns {string|null} SVG ou null si insuffisamment de données temporelles
 */
function buildSpeedSVG(points) {
    const raw = [];
    let cumDist = 0;
    for (let i = 1; i < points.length; i++) {
        const [lat1, lon1, , t1] = points[i - 1];
        const [lat2, lon2, , t2] = points[i];
        if (t1 == null || t2 == null) continue;

        const dist     = haversineJS(lat1, lon1, lat2, lon2); // mètres
        const timeDiff = t2 - t1;                             // secondes
        cumDist += dist / 1000;                               // cumul en km

        if (timeDiff > 0 && dist > 5) { // filtre les points quasi-immobiles
            const spd = (dist / 1000) / (timeDiff / 3600); // km/h
            if (spd > 0.2 && spd < 30) raw.push({ d: cumDist, v: spd }); // filtre les valeurs aberrantes
        }
    }
    if (raw.length < 5) return null; // trop peu de données valides

    // Lissage de la courbe de vitesse (fenêtre de 7 points)
    const smoothed = smoothArray(raw.map(p => p.v), 7);
    const data     = raw.map((p, i) => ({ d: p.d, v: smoothed[i] }));

    // Dimensions
    const W = 720, H = 140, pL = 48, pR = 14, pT = 14, pB = 28;
    const cW = W - pL - pR, cH = H - pT - pB;

    const maxD = data[data.length - 1].d || 1;
    const maxV = Math.max(...data.map(p => p.v));
    const eMax = maxV + maxV * 0.1; // marge de 10%

    const xOf = d => pL + (d / maxD) * cW;
    const yOf = v => pT + (1 - v / eMax) * cH;

    const linePath = buildLinePath(data, xOf, yOf);
    const baseline = (pT + cH).toFixed(1);
    const areaPath = linePath + ` L ${xOf(maxD).toFixed(1)} ${baseline} L ${xOf(0).toFixed(1)} ${baseline} Z`;

    const stepY = calcNiceStep(eMax, 4);
    const stepX = calcNiceStep(maxD, 5);
    const grid  = svgGrid(pL, pR, pT, cW, cH, W, H, 0, eMax, maxD, stepY, stepX, 'km/h');

    // Ligne pointillée de vitesse moyenne
    const avgSpd  = data.reduce((s, p) => s + p.v, 0) / data.length;
    const avgY    = yOf(avgSpd).toFixed(1);
    const avgLine = `
        <line x1="${pL}" y1="${avgY}" x2="${pL + cW}" y2="${avgY}" stroke="#d9732a" stroke-width="1" stroke-dasharray="5 3"/>
        <text x="${pL + cW - 2}" y="${(+avgY - 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#d9732a" font-family="system-ui,sans-serif">moy. ${avgSpd.toFixed(1)} km/h</text>`;

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">
        <defs>
            <linearGradient id="speedGrad" gradientUnits="userSpaceOnUse" x1="${pL}" y1="${pT}" x2="${pL}" y2="${pT + cH}">
                <stop offset="0%"   stop-color="#4e91c9" stop-opacity="0.4"/>
                <stop offset="100%" stop-color="#4e91c9" stop-opacity="0.02"/>
            </linearGradient>
        </defs>
        <rect x="${pL}" y="${pT}" width="${cW}" height="${cH}" fill="#faf8f3" rx="2"/>
        ${grid}
        <path d="${areaPath}" fill="url(#speedGrad)" stroke="none"/>
        <path d="${linePath}" fill="none" stroke="#4e91c9" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
        ${avgLine}
    </svg>`;
}

// ── Graphique : fréquence cardiaque ───────────────────────────────────────────

/**
 * Génère un graphique SVG de la fréquence cardiaque sur le parcours.
 * Une ligne pointillée orange indique la FC moyenne.
 *
 * @param {Array}       points - Tableau de points [lat, lon, ele, time_unix, hr]
 * @param {number|null} avgHr  - FC moyenne précalculée (depuis l'API)
 * @returns {string} SVG ou message d'erreur
 */
function buildHrSVG(points, avgHr) {
    const raw = [];
    let cumDist = 0, prevLat = null, prevLon = null;
    for (const p of points) {
        const [lat, lon, , , hr] = p;
        if (prevLat !== null) cumDist += haversineJS(prevLat, prevLon, lat, lon) / 1000;
        // Filtre les valeurs hors plage physiologique réaliste
        if (hr != null && hr > 30 && hr < 250) raw.push({ d: cumDist, v: hr });
        prevLat = lat; prevLon = lon;
    }
    if (raw.length < 3) return '<p style="color:#aaa;text-align:center;padding:20px;font-size:12px">Données cardiaques insuffisantes</p>';

    // Dimensions
    const W = 720, H = 140, pL = 48, pR = 14, pT = 14, pB = 28;
    const cW = W - pL - pR, cH = H - pT - pB;

    const allH   = raw.map(p => p.v);
    const minH   = Math.min(...allH), maxH = Math.max(...allH);
    const maxD   = raw[raw.length - 1].d || 1;
    const hRange = maxH - minH || 20;
    const hPad   = hRange * 0.12;
    const hMin   = minH - hPad, hMax = maxH + hPad, hFull = hMax - hMin;

    const xOf = d => pL + (d / maxD) * cW;
    const yOf = v => pT + (1 - (v - hMin) / hFull) * cH;

    const linePath = buildLinePath(raw, xOf, yOf);
    const baseline = (pT + cH).toFixed(1);
    const areaPath = linePath + ` L ${xOf(maxD).toFixed(1)} ${baseline} L ${xOf(0).toFixed(1)} ${baseline} Z`;

    const stepY = calcNiceStep(hRange, 4);
    const stepX = calcNiceStep(maxD,   5);
    const grid  = svgGrid(pL, pR, pT, cW, cH, W, H, hMin, hMax, maxD, stepY, stepX, 'bpm');

    const avgLine = avgHr ? `
        <line x1="${pL}" y1="${yOf(avgHr).toFixed(1)}" x2="${pL + cW}" y2="${yOf(avgHr).toFixed(1)}" stroke="#d9732a" stroke-width="1" stroke-dasharray="5 3"/>
        <text x="${pL + cW - 2}" y="${(yOf(avgHr) - 3).toFixed(1)}" text-anchor="end" font-size="9" fill="#d9732a" font-family="system-ui,sans-serif">moy. ${avgHr} bpm</text>` : '';

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">
        <defs>
            <linearGradient id="hrGrad" gradientUnits="userSpaceOnUse" x1="${pL}" y1="${pT}" x2="${pL}" y2="${pT + cH}">
                <stop offset="0%"   stop-color="#e74c3c" stop-opacity="0.35"/>
                <stop offset="100%" stop-color="#e74c3c" stop-opacity="0.02"/>
            </linearGradient>
        </defs>
        <rect x="${pL}" y="${pT}" width="${cW}" height="${cH}" fill="#faf8f3" rx="2"/>
        ${grid}
        <path d="${areaPath}" fill="url(#hrGrad)" stroke="none"/>
        <path d="${linePath}" fill="none" stroke="#e74c3c" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
        ${avgLine}
    </svg>`;
}

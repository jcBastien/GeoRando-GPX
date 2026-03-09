<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>GeoRando &mdash; Gestionnaire de Randonnées GPX</title>

    <!-- Leaflet CSS (local) -->
    <link rel="stylesheet" href="libs/leaflet.css">

    <!-- Font Awesome (local) -->
    <link rel="stylesheet" href="libs/fontawesome.min.css">

    <link rel="stylesheet" href="css/style.css">
</head>
<body>

<!-- ===== HEADER ========================================== -->
<header class="app-header">
    <div class="header-brand">
        <i class="fas fa-person-hiking"></i>
        <div>
            <span class="brand-name">GeoRando</span>
            <span class="brand-sub">Gestionnaire GPX</span>
        </div>
    </div>
    <nav class="header-nav">
        <button class="btn-nav" id="btn-add-location" title="Créer un nouveau lieu">
            <i class="fas fa-map-marker-alt"></i>
            <span>Nouveau lieu</span>
        </button>
        <button class="btn-nav" id="btn-upload" title="Uploader un fichier GPX">
            <i class="fas fa-upload"></i>
            <span>Uploader GPX</span>
        </button>
        <button class="btn-nav btn-nav-compare" id="btn-compare" title="Comparer les parcours similaires">
            <i class="fas fa-code-compare"></i>
            <span>Comparer les parcours</span>
        </button>
        <button class="btn-nav btn-nav-help" id="btn-help" title="Aide — Comment utiliser GeoRando">
            <i class="fas fa-circle-question"></i>
            <span>Aide</span>
        </button>
        <div class="layer-switcher-wrap">
            <i class="fas fa-layer-group layer-switcher-icon"></i>
            <div class="layer-switcher" id="layer-switcher"></div>
        </div>
    </nav>
</header>

<!-- ===== MAIN ============================================ -->
<main class="app-main">

    <!-- ---- SIDEBAR -------------------------------------- -->
    <aside class="sidebar" id="sidebar">

        <div class="sidebar-header">
            <h2><i class="fas fa-map"></i> Mes Lieux</h2>
            <div class="sidebar-stats" id="sidebar-stats">Chargement&hellip;</div>
        </div>

        <div class="sidebar-search">
            <div class="search-wrapper">
                <input type="text" id="location-search" class="search-input"
                       placeholder="Rechercher un lieu&hellip;" autocomplete="off">
                <i class="fas fa-search"></i>
            </div>
        </div>

        <!-- Location list -->
        <div class="sidebar-content" id="sidebar-content">
            <div class="location-list" id="location-list">
                <div class="loading">
                    <i class="fas fa-spinner fa-spin"></i>
                    Chargement des lieux&hellip;
                </div>
            </div>
        </div>

        <!-- Track panel (shown on location select) -->
        <div class="track-panel" id="track-panel" style="display:none">
            <div class="track-panel-header">
                <button class="btn-back" id="btn-back-locations">
                    <i class="fas fa-arrow-left"></i> Retour aux lieux
                </button>
                <h3 id="track-panel-title"></h3>
            </div>
            <div class="track-list" id="track-list"></div>
        </div>

    </aside>

    <!-- ---- MAP ------------------------------------------ -->
    <div class="map-container">
        <div id="map"></div>

    </div>

</main>

<!-- ===== MODAL : Authentification ======================= -->
<div class="modal-overlay" id="modal-auth" style="display:none">
    <div class="modal modal-sm">
        <div class="modal-header">
            <h3><i class="fas fa-lock"></i> Accès protégé</h3>
            <button class="modal-close" data-modal="modal-auth"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body">
            <div class="form-group">
                <label for="auth-password">Mot de passe</label>
                <div class="auth-input-wrap">
                    <input type="password" id="auth-password" class="form-input"
                           placeholder="Entrez le mot de passe&hellip;" autocomplete="current-password">
                    <button class="btn-auth-submit" id="btn-confirm-auth" title="Valider">
                        <i class="fas fa-unlock"></i>
                    </button>
                </div>
            </div>
            <div class="auth-error" id="auth-error" style="display:none">
                <i class="fas fa-exclamation-circle"></i>
                <span></span>
            </div>
        </div>
    </div>
</div>

<!-- ===== MODAL : Nouveau lieu ============================ -->
<div class="modal-overlay" id="modal-add-location" style="display:none">
    <div class="modal">
        <div class="modal-header">
            <h3><i class="fas fa-map-marker-alt"></i> Nouveau Lieu</h3>
            <button class="modal-close" data-modal="modal-add-location"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body">
            <div class="form-group">
                <label for="new-location-name">Nom du lieu</label>
                <input type="text" id="new-location-name" class="form-input"
                       placeholder="Ex&nbsp;: Vichy, Ambert&hellip;" autocomplete="off">
            </div>
            <div class="form-hint">
                <i class="fas fa-info-circle"></i>
                Un sous-répertoire sera automatiquement créé dans le dossier <code>Datas/</code>.
            </div>
        </div>
        <div class="modal-footer">
            <button class="btn-cancel" data-modal="modal-add-location">Annuler</button>
            <button class="btn-primary" id="btn-confirm-add-location">
                <i class="fas fa-plus"></i> Créer le lieu
            </button>
        </div>
    </div>
</div>

<!-- ===== MODAL : Upload GPX ============================== -->
<div class="modal-overlay" id="modal-upload" style="display:none">
    <div class="modal">
        <div class="modal-header">
            <h3><i class="fas fa-upload"></i> Uploader un Parcours GPX</h3>
            <button class="modal-close" data-modal="modal-upload"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body">
            <div class="form-group">
                <label for="upload-location">Lieu de destination</label>
                <select id="upload-location" class="form-input">
                    <option value="">-- Sélectionner un lieu --</option>
                </select>
            </div>
            <div class="form-group">
                <label>Fichier GPX</label>
                <div class="file-drop-zone" id="file-drop-zone">
                    <i class="fas fa-cloud-upload-alt"></i>
                    <p>Glissez votre fichier <strong>.gpx</strong> ici<br>
                       <small>ou cliquez pour parcourir</small>
                    </p>
                    <input type="file" id="upload-file" accept=".gpx" style="display:none">
                </div>
                <div id="file-selected" class="file-selected" style="display:none"></div>
            </div>
        </div>
        <div class="modal-footer">
            <button class="btn-cancel" data-modal="modal-upload">Annuler</button>
            <button class="btn-primary" id="btn-confirm-upload">
                <i class="fas fa-upload"></i> Uploader
            </button>
        </div>
    </div>
</div>

<!-- ===== MODAL : Comparer les parcours ================== -->
<div class="modal-overlay" id="modal-compare" style="display:none">
    <div class="modal modal-xl">
        <div class="modal-header">
            <h3><i class="fas fa-code-compare"></i> Comparer les parcours</h3>
            <button class="modal-close" data-modal="modal-compare"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body modal-body-compare">

            <!-- Barre d'état -->
            <div class="compare-status" id="compare-status">
                <div class="loading">
                    <i class="fas fa-spinner fa-spin"></i>
                    Analyse en cours&hellip;
                </div>
            </div>

            <!-- Résumé stats -->
            <div class="compare-summary" id="compare-summary" style="display:none">
                <div class="compare-stat">
                    <span class="compare-stat-value" id="cmp-total-tracks">—</span>
                    <span class="compare-stat-label">parcours analysés</span>
                </div>
                <div class="compare-stat">
                    <span class="compare-stat-value" id="cmp-total-pairs">—</span>
                    <span class="compare-stat-label">paires comparées</span>
                </div>
                <div class="compare-stat cmp-highlight">
                    <span class="compare-stat-value" id="cmp-similar">—</span>
                    <span class="compare-stat-label">similaires (&ge;&nbsp;70&nbsp;%)</span>
                </div>
                <div class="compare-threshold-wrap">
                    <label for="cmp-threshold">Seuil&nbsp;:</label>
                    <input type="range" id="cmp-threshold" min="75" max="90" value="75" step="1">
                    <span id="cmp-threshold-val">75&nbsp;%</span>
                </div>
            </div>

            <!-- Liste des paires -->
            <div class="compare-list" id="compare-list"></div>

        </div>
    </div>
</div>

<!-- ===== MODAL : Informations parcours ================== -->
<div class="modal-overlay" id="modal-track-info" style="display:none">
    <div class="modal modal-info">
        <div class="modal-header">
            <h3><i class="fas fa-circle-info"></i> <span id="info-modal-title">Détails du parcours</span></h3>
            <button class="modal-close" data-modal="modal-track-info"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body modal-body-info" id="info-modal-body">
            <!-- Filled dynamically -->
        </div>
    </div>
</div>

<!-- ===== MODAL : Aide utilisateur ======================= -->
<div class="modal-overlay" id="modal-help" style="display:none">
    <div class="modal modal-help">
        <div class="modal-header">
            <h3><i class="fas fa-circle-question"></i> Guide d'utilisation — GeoRando</h3>
            <button class="modal-close" data-modal="modal-help"><i class="fas fa-times"></i></button>
        </div>
        <div class="modal-body modal-body-help">

            <!-- Introduction -->
            <div class="help-intro">
                <i class="fas fa-person-hiking help-intro-icon"></i>
                <div>
                    <strong>GeoRando</strong> est un gestionnaire de randonnées GPX.
                    Visualisez vos parcours sur une carte interactive, consultez leurs statistiques et comparez vos traces entre elles.
                </div>
            </div>

            <!-- Section 1 : La carte -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-map"></i> La carte
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-hand-pointer"></i></span>
                        <div>
                            <strong>Naviguer</strong> — Cliquez et faites glisser pour déplacer la carte. Utilisez la molette ou les boutons <kbd>+</kbd> <kbd>−</kbd> pour zoomer.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-circle"></i></span>
                        <div>
                            <strong>Marqueurs</strong> — Chaque cercle sur la carte représente un lieu. Le chiffre indique le nombre de parcours GPX enregistrés. Cliquez dessus pour ouvrir un aperçu rapide.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-layer-group"></i></span>
                        <div>
                            <strong>Fonds de carte</strong> — Utilisez les boutons en haut à droite de l'en-tête pour changer le fond cartographique (OpenStreetMap, satellite, etc.).
                        </div>
                    </div>
                </div>
            </div>

            <!-- Section 2 : Barre latérale -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-list"></i> Barre latérale — Lieux &amp; Parcours
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-search"></i></span>
                        <div>
                            <strong>Rechercher un lieu</strong> — Tapez dans la barre de recherche pour filtrer la liste des lieux en temps réel.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-mountain"></i></span>
                        <div>
                            <strong>Sélectionner un lieu</strong> — Cliquez sur un lieu dans la liste ou sur son marqueur sur la carte. La carte zoome automatiquement et les parcours du lieu s'affichent.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-route"></i></span>
                        <div>
                            <strong>Liste des parcours</strong> — Pour chaque parcours, vous voyez la distance, le dénivelé positif et la durée. Cliquez sur un parcours pour zoomer dessus sur la carte.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-eye"></i></span>
                        <div>
                            <strong>Afficher / masquer</strong> — La case à cocher colorée à gauche de chaque parcours permet de l'afficher ou de le masquer sur la carte indépendamment des autres.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-arrow-left"></i></span>
                        <div>
                            <strong>Retour</strong> — Cliquez sur <em>« Retour aux lieux »</em> pour revenir à la liste complète des lieux.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Section 3 : Détails d'un parcours -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-circle-info"></i> Détails d'un parcours
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-circle-info"></i></span>
                        <div>
                            <strong>Bouton info <kbd style="background:var(--sky);color:#fff;border-color:var(--sky)">ⓘ</kbd></strong> — Cliquez sur ce bouton (à droite du nom du parcours) pour ouvrir une fiche détaillée avec&nbsp;: toutes les statistiques, le profil altimétrique, la courbe de vitesse et la fréquence cardiaque (si disponible).
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-download"></i></span>
                        <div>
                            <strong>Télécharger</strong> — Le bouton <i class="fas fa-download" style="color:var(--moss)"></i> télécharge le fichier <code>.gpx</code> original directement sur votre appareil.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Section 4 : Uploader un GPX -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-upload"></i> Uploader un fichier GPX
                    <span class="help-badge-admin">Admin</span>
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-lock"></i></span>
                        <div>
                            <strong>Accès protégé</strong> — Cette fonction nécessite un mot de passe administrateur.
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-upload"></i></span>
                        <div>
                            Cliquez sur <strong>« Uploader GPX »</strong> dans l'en-tête, sélectionnez le lieu de destination, puis glissez-déposez votre fichier <code>.gpx</code> ou cliquez pour parcourir.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Section 5 : Nouveau lieu -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-map-marker-alt"></i> Créer un nouveau lieu
                    <span class="help-badge-admin">Admin</span>
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-plus"></i></span>
                        <div>
                            Cliquez sur <strong>« Nouveau lieu »</strong>, saisissez le nom et validez. Un sous-dossier sera créé automatiquement dans <code>Datas/</code>. Le lieu apparaîtra sur la carte dès qu'un fichier GPX y sera ajouté.
                        </div>
                    </div>
                </div>
            </div>

            <!-- Section 6 : Comparer -->
            <div class="help-section">
                <div class="help-section-title">
                    <i class="fas fa-code-compare"></i> Comparer les parcours
                </div>
                <div class="help-steps">
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-code-compare"></i></span>
                        <div>
                            Cliquez sur <strong>« Comparer les parcours »</strong> pour analyser automatiquement l'ensemble des traces et détecter celles qui empruntent un itinéraire similaire (seuil de similarité réglable entre 75 % et 90 %).
                        </div>
                    </div>
                    <div class="help-step">
                        <span class="help-step-icon"><i class="fas fa-sliders"></i></span>
                        <div>
                            <strong>Régler le seuil</strong> — Utilisez le curseur dans la fenêtre de comparaison pour affiner le niveau de similarité affiché.
                        </div>
                    </div>
                </div>
            </div>

        </div><!-- /modal-body-help -->
    </div>
</div>

<!-- ===== TOAST =========================================== -->
<div class="toast" id="toast"></div>

<!-- ===== SCRIPTS ========================================= -->
<script src="libs/leaflet.js"></script>
<script src="js/app.js"></script>

</body>
</html>

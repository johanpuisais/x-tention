# X-tention — Compteur de vues sur X

![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-1d9bf0?style=flat-square&logo=googlechrome&logoColor=white)
![Release](https://img.shields.io/github/v/release/johanpuisais/x-tention?style=flat-square&color=1d9bf0)
![License](https://img.shields.io/badge/Licence-MIT-2f3336?style=flat-square)
![Privacy](https://img.shields.io/badge/Donn%C3%A9es-100%25%20local-00ba7c?style=flat-square)

Extension Chrome (Manifest V3) légère qui **rétablit le nombre de vues des posts directement dans le flux principal de X** (`x.com` / `twitter.com`) **tout en conservant le bouton Grok intact**.

![Aperçu de X-tention](assets/preview.png)

---

## Pourquoi cette extension ?

X a retiré l'affichage du compteur de vues sur les posts dans le flux principal (le chiffre n'étant plus visible qu'en cliquant sur chaque post individuellement). Pourtant, l'API interne de X continue d'envoyer la donnée `views.count` pour chaque post chargé dans votre fil.

**X-tention** lit ces données déjà reçues par votre navigateur et réinjecte proprement le compteur de vues dans la barre d'actions native — **sans aucune requête réseau supplémentaire** et **sans supprimer le bouton Grok**.

---

## Fonctionnalités

- **Restauration native dans le flux** : fonctionne sur les onglets *Pour vous*, *Abonnements*, *Profils*, *Recherche*, *Signets* et *Réponses*.
- **Bouton Grok conservé** : le compteur de vues s'insère juste après *J'aime*, en laissant Grok, Signet et Partager à leur place.
- **Zéro requête API supplémentaire** : intercepte uniquement les réponses JSON déjà chargées par X (`XMLHttpRequest` & `fetch`) + fallback sur l'état interne React. Aucun risque de rate-limit.
- **Intégration visuelle fidèle** : police native de X (`TwitterChirp` synchronisée depuis la barre d'actions), icône statistique native, halo bleu au survol, infobulle avec le nombre exact, adaptation automatique aux thèmes **Clair**, **Bleu nuit** et **Noir**.
- **Lien adaptatif intelligent** : ouvre `/analytics` sur vos propres posts, et ouvre directement le post en navigation fluide (sans rechargement) sur les posts des autres utilisateurs.
- **Anti-doublon intelligent** : ne duplique pas le compteur sur la page détaillée d'un post où X affiche déjà les vues.
- **Popup de contrôle** :
  - Activer / mettre en pause l'affichage en un clic (sans recharger la page).
  - Basculer entre le **format abrégé** (`42,8 k`) et le **nombre exact** (`42 814`).
  - Voir en direct le nombre de posts affichés et de compteurs en cache sur l'onglet actif.

---

## Installation (Chrome, Edge, Brave, Arc, Opera)

### Méthode 1 — Depuis la Release *(recommandée)*

1. Téléchargez la dernière archive **`x-tention-v*.zip`** depuis la page [Releases](https://github.com/johanpuisais/x-tention/releases/latest).
2. Décompressez l'archive dans un dossier fixe de votre ordinateur (ex. `C:\Extensions\x-tention`).
3. Ouvrez **`chrome://extensions/`** dans votre navigateur.
4. Activez le **Mode développeur** (interrupteur en haut à droite).
5. Cliquez sur **Charger l'extension non empaquetée** et sélectionnez le dossier décompressé.
6. Rechargez votre onglet **x.com**.

### Méthode 2 — Depuis les sources

```bash
git clone https://github.com/johanpuisais/x-tention.git
```

Puis suivez les étapes 3 à 6 ci-dessus en sélectionnant le dossier cloné.

---

## Architecture & Confidentialité

| Fichier | Rôle |
| --- | --- |
| `manifest.json` | Configuration Manifest V3 (`world: "MAIN"` à `document_start`, permission minimale `storage`). |
| `src/main.js` | Interception `XMLHttpRequest`/`fetch` sur `/i/api/`, extraction récursive de `views.count` / `ext_views.count`, fallback React Fiber, cache borné (5 000 entrées) et injection DOM via `MutationObserver`. |
| `src/styles.css` | Styles natifs de la barre d'actions X. |
| `src/bridge.js` | Pont isolé synchronisant les préférences (`chrome.storage.local`) et les stats avec la popup. |
| `popup/` | Interface de la popup Chrome (`popup.html`, `popup.css`, `popup.js`). |

- **100 % local** : aucune donnée n'est envoyée vers un serveur tiers, aucune télémétrie, aucun tracker.
- **Permission minimale** : uniquement `storage` pour mémoriser vos 2 réglages locaux.

---

## Licence

Distribué sous licence [MIT](LICENSE).

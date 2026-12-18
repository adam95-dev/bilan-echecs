# Bilan d'échecs

Application web (installable sur téléphone) qui récupère tes parties Chess.com et en fait le
« bilan » avec Stockfish 19, façon Game Review : coups brillants, très bons coups, meilleurs coups,
imprécisions, erreurs, gaffes, coups manqués, précision, Elo estimé, suite gagnante, « Réessayer »
et « Demander à Claude ».

Liste des parties : par mois ou « Toutes les parties », filtres (Brillants, Victoires, Défaites,
Nulles), logo !! sur les parties où tu as joué un coup brillant, et recherche des coups brillants
dans toutes les parties pas encore analysées. La précision affichée est celle de Chess.com quand la
partie y a été analysée ; sinon c'est une estimation (formule de Lichess), marquée « estimée ».

Tout tourne dans le navigateur : Stockfish (WebAssembly) analyse sur ton appareil, rien n'est envoyé
à un serveur. Seuls appels réseau : l'API publique de Chess.com (tes parties) et, en option,
l'analyse cloud de Lichess pour les positions d'ouverture.

## Mettre en ligne (gratuit)

C'est un site statique : il suffit d'héberger ce dossier tel quel, en HTTPS.

- **GitHub Pages** : pousse le dossier dans un dépôt, puis Settings → Pages → « Deploy from a branch ».
- **Netlify Drop** : glisse le dossier sur https://app.netlify.com/drop.

Ouvrir `index.html` directement depuis le disque (file://) ne marche pas : il faut un serveur
(en local : `python3 -m http.server` dans ce dossier, puis http://localhost:8000).

## Installer sur le téléphone

- iPhone (Safari) : Partager → « Sur l'écran d'accueil ».
- Android (Chrome) : menu ⋮ → « Installer l'application ».

## Crédits et licences

- Stockfish 19 / stockfish.js (lite, mono-thread) — GPLv3 (voir `engine/COPYING-stockfish.txt`).
- chess.js — BSD-2-Clause.
- Pièces « cburnett » (Colin M.L. Burnett) — GPLv2+.
- Base d'ouvertures lichess-org/chess-openings — domaine public (CC0).

Application indépendante, non affiliée à Chess.com. Du fait de Stockfish, l'ensemble est distribué sous GPLv3.

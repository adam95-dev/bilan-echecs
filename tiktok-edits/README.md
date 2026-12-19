# Edits TikTok d'échecs, une vidéo par jour

Ce générateur produit des vidéos verticales (1080×1920, environ 25 s), avec :
- un échiquier et des pièces en 3D ;
- les sons de coups de Chess.com ;
- des coups calés sur les pics de la musique (la pièce se pose sur le pic, ou juste avant) ;
- des badges « !! » sur les sacrifices ;
- une vitrine « SACRIFICED » ;
- une fin avec le résultat.

## Comment ça tourne chaque jour

| Heure (Paris) | Où | Quoi |
|---|---|---|
| ~14h40 | Cloud (tâche planifiée Claude) | Choisit la partie et le son, fabrique la vidéo, la met sur la branche `claude/tiktok-du-jour`, puis t'envoie une **notification** avec la vidéo |
| 17h00 | Ton PC (tâche planifiée de l'app Claude) | Télécharge la vidéo et la publie sur ton TikTok via le navigateur, avec la description et les hashtags |

- **PC éteint à 17h** : la tâche se lance dès que tu rallumes le PC et que l'app Claude est ouverte.
- **Si le PC n'arrive pas à publier** : la vidéo est aussi dans la notification, tu peux la publier depuis l'appli TikTok sur ton téléphone. Tu peux même y ajouter le son tendance depuis la bibliothèque TikTok.

Le détail des étapes suivies par la session cloud est dans [QUOTIDIEN.md](QUOTIDIEN.md).

## Mettre en place la publication sur ton PC (une seule fois)

1. **App Claude pour ordinateur**
   - Télécharge-la sur claude.com/download.
   - Connecte-toi avec le même compte qu'ici.

2. **Extension Claude dans Microsoft Edge**
   - Ouvre la page de l'extension « Claude » sur le Chrome Web Store dans Edge.
   - En haut, Edge propose « Autoriser les extensions provenant d'autres magasins » : accepte, puis clique sur « Ajouter à Chrome » et « Ajouter l'extension ».
   - Connecte l'extension à ton compte Claude.
   - Edge n'est pas officiellement pris en charge partout. Si l'extension se déconnecte souvent, installe-la plutôt dans Google Chrome : la procédure est la même.

3. **TikTok**
   - Dans ce navigateur, connecte-toi à tiktok.com en gardant la session ouverte.
   - Ouvre une fois https://www.tiktok.com/tiktokstudio/upload pour vérifier que la page d'envoi s'affiche.

4. **Tâche planifiée dans l'app Claude** (Cowork, puis tâches planifiées, puis nouvelle tâche)
   - Nom : « Publier la vidéo TikTok du jour ».
   - Fréquence : tous les jours à 17h00.
   - Dossier : un dossier à toi, par exemple `Documents\TikTok échecs`. La tâche doit tourner **sur cet ordinateur**, pas dans le cloud, car elle a besoin de ton navigateur.
   - Instructions : copie le texte de [pc/tache_17h.txt](pc/tache_17h.txt).

5. **Premier essai** : lance la tâche à la main (« Exécuter maintenant ») et regarde-la faire.
   - L'étape délicate est l'ajout du fichier vidéo sur TikTok.
   - Si ça bloque, envoie une capture d'écran dans une session Claude : on adaptera.

⚠️ Automatiser le site de TikTok n'est pas prévu par ses règles. Une publication par jour reste discrète, mais le risque n'est pas nul.

## Ajouter un son tendance

1. Repère sur TikTok un son tendance utilisé pour des edits.
2. Enregistre-le : enregistrement d'écran d'une vidéo qui l'utilise, ou fichier mp3.
3. Ouvre une session Claude Code sur ce dépôt, envoie le fichier et dis : « ajoute ce son à la banque : <titre exact> ».
   Claude lance `python3 pipeline/add_sound.py <fichier> <id> "<titre>"`. Le script garde le passage le plus dynamique et l'ajoute à `sounds/sounds.json`.

Les sons sont ensuite utilisés à tour de rôle, et jamais deux jours de suite le même.

## Fichiers

| Chemin | Rôle |
|---|---|
| `games/*.json` | une fiche par partie (PGN vérifié, coups marquants, textes, description, hashtags) |
| `games/programme.txt` | ordre de publication des parties |
| `sounds/` | banque de sons et `sounds.json` (début du passage dynamique) |
| `portraits/` | portraits détourés en noir et blanc |
| `history.json` | ce qui a déjà été publié |
| `pipeline/make_edit.py` | fabrique une vidéo complète : `python3 pipeline/make_edit.py games/<partie>.json <son>` |
| `pipeline/plan.py`, `beatsync.py` | calage des coups sur les pics de la musique |
| `pipeline/mix.py` | mixage musique et sons Chess.com |
| `pipeline/cutout.py` | détourage d'une photo de joueur |
| `pipeline/publish.sh` | met la vidéo du jour sur la branche `claude/tiktok-du-jour` |
| `engine/` | moteur 3D (Three.js rendu dans Chromium sans écran) |

**Crédits** : pièces « cburnett » (GPLv2+), déjà présentes dans ce dépôt (`img/pieces`), et sons de coups de Chess.com.

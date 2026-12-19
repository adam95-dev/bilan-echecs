# Procédure quotidienne (session automatique de 14h40)

Chaque jour, une vidéo d'échecs façon « edit TikTok » est publiée à 17h (heure de Paris).
Cette session cloud **fabrique** la vidéo. Le **PC de l'utilisateur la publie** à 17h,
avec une tâche planifiée de l'app Claude et le navigateur où il est connecté à TikTok.
D'ici, on n'a ni accès à TikTok ni mot de passe : ne jamais essayer de publier depuis le cloud.

Tout se passe dans `tiktok-edits/` sur la branche `claude/fervent-pasteur-7slqhm`.

## Étapes

0. **Branche**
   ```bash
   git fetch origin claude/fervent-pasteur-7slqhm && git checkout -B claude/fervent-pasteur-7slqhm FETCH_HEAD
   cd tiktok-edits
   ```

1. **Installation** (1 à 2 min) : `bash pipeline/setup.sh`

2. **Choix du jour** : `python3 pipeline/choose.py` affiche la fiche de partie et l'id du son.
   - La partie est la suivante de `games/programme.txt`.
   - Le son est le moins utilisé récemment, jamais celui de la veille.
   - Si la commande répond « AUCUNE », écrire une nouvelle fiche (voir plus bas).

3. **Sons tendance** (2 à 3 min maximum) : une recherche web sur les sons TikTok tendance de la semaine pour les edits.
   - Note 3 idées au format « titre – artiste » pour l'utilisateur.
   - Inutile d'essayer de les télécharger : TikTok n'est pas accessible d'ici, c'est l'utilisateur qui les ajoute à la banque.

4. **Portrait** (facultatif) : la vidéo fonctionne sans portrait, sauter cette étape au moindre problème.
   - Si `upload.wikimedia.org` répond, cherche sur Wikimedia Commons une photo du héros de la partie, de préférence dans le domaine public.
   - Télécharge-la dans un dossier vide à part, sous `work/`.
   - Lance `python3 pipeline/cutout.py <photo> portraits/<nom>.png`, regarde le résultat, puis mets `"portrait": "portraits/<nom>.png"` dans la fiche.

5. **Aperçu** (environ 2 min) : `python3 pipeline/make_edit.py games/<partie>.json <son> --preview`, puis ouvre `work/preview.png`. Vérifie que :
   - les titres tiennent sur l'écran ;
   - les pièces et les coups sont lisibles ;
   - les légendes « !! » sont courtes ;
   - la dernière image montre bien le roi maté ou menacé.

   Si quelque chose cloche, corrige la fiche (`texts`, `outro_cam`, légendes) et relance l'aperçu.

6. **Rendu complet** (environ 8 min) : `python3 pipeline/make_edit.py games/<partie>.json <son>`.
   - Regarde `work/sheet.png` (une image par seconde).
   - Sorties dans `out/` :
     - `<date>_<partie>.mp4` (avec musique) ;
     - `<date>_<partie>_sans_musique.mp4` ;
     - `<date>_<partie>.txt` (description et hashtags, à coller tel quel) ;
     - `<date>_<partie>.json` (infos).

7. **Mise à disposition du PC** : `bash pipeline/publish.sh out/<date>_<partie>`.
   - Le script remplace l'unique commit de la branche `claude/tiktok-du-jour`. L'utilisateur l'a demandé : c'est là que son PC va chercher la vidéo, et le dépôt ne grossit pas.
   - Le PC télécharge `video.mp4`, `description.txt` et `infos.json` depuis :
     `https://raw.githubusercontent.com/adam95-dev/bilan-echecs/refs/heads/claude/tiktok-du-jour/`

8. **Historique**
   - Ajoute à `history.json` : `{"date": ..., "game": ..., "sound": ..., "status": "prête – publication à 17h"}`.
   - Committe `history.json` et les nouveaux fichiers éventuels (`games/`, `portraits/`).
   - Pousse sur `claude/fervent-pasteur-7slqhm`.

9. **Envoi sur le téléphone** : `SendUserFile` (status `proactive`) des fichiers `out/<date>_<partie>.mp4` et `_sans_musique.mp4`. Si le PC n'arrive pas à publier, l'utilisateur peut le faire depuis l'appli TikTok.

10. **Message final, court et en français** : il sert de notification sur le téléphone. Il contient :
    - « 🎬 Vidéo du jour prête : <titre>. Allume ton PC avant 17h pour la publication automatique. » ;
    - la description à coller ;
    - le son utilisé ;
    - les 3 idées de sons tendance.

## Règles

- **Synchro** : chaque pièce atterrit sur un pic de la musique ou juste avant, jamais après. C'est ce que fait `plan.py` : ne pas casser cette logique.
- **Parties** : une partie déjà dans `history.json` ne revient jamais.
- **Branches** : pousser uniquement sur `claude/fervent-pasteur-7slqhm` et `claude/tiktok-du-jour`. Pas de pull request.
- **En cas d'échec** : si une étape échoue deux fois, ne publie rien de cassé. Envoie à l'utilisateur un message court qui dit ce qui a échoué.

## Écrire une nouvelle fiche de partie

**Choisir la partie**
- Une partie célèbre avec une courte séquence brillante (sacrifices, mat), absente de `history.json`.
- La séquence montrée fait 12 à 25 demi-coups.

**Vérifier le PGN** (obligatoire)
- `python-chess` le lit sans erreur.
- La position finale correspond au résultat connu (mat, abandon…).
- En cas de doute sur un coup, choisis une autre partie.

**Contenu de la fiche** : copier la structure de `games/rotlewi-rubinstein-1907.json`.

| Champ | Contenu |
|---|---|
| `pgn` | partie complète, avec le résultat |
| `from` / `to` | premier et dernier coup montrés, par ex. `"18.e4"`, `"25...Rh3"` (`to` est facultatif) |
| `hero_side` | `w` ou `b` : le camp qui fait les sacrifices (l'échiquier est vu de son côté) |
| `key` | coups marquants : `nag` = `brilliant` (!!) ou `great` (!), `caption` = légende anglaise courte en majuscules, `hero` = 0 à 1, 1 = grosse mise en avant |
| `threat` | si la partie finit par abandon : flèche de la menace (`frm`, `to`, `caption`) ; `mated_king` = case du roi perdant |
| `texts` | `title` (3 lignes), `header` (2 lignes), `outro` (3 lignes : résultat, ce qui s'est passé, surnom de la partie) |
| `caption` | 1 à 2 phrases en anglais avec 1 ou 2 émojis, et une question pour faire réagir en commentaire |
| `hashtags` | 5 au maximum : `chess`, `chesstok`, le joueur ou le thème, `chesshistory`, puis `brilliantmove` ou `checkmate` |

**Pour finir** : ajoute la partie à `games/programme.txt` et teste-la avec `python3 pipeline/plan.py games/<partie>.json <son>`.

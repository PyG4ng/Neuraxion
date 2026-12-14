# Scénario de démonstration

Ce scénario montre ce que demande le cahier des charges : une prédiction, la ligne créée dans PostgreSQL, la version du modèle dans MLflow, puis un entraînement accepté et un entraînement refusé. Il prend environ cinq minutes une fois l'application démarrée, dont une minute pour les deux entraînements.

Avant de commencer :

- l'application tourne (`docker compose up --build`, voir le README) et `docker compose ps` montre les quatre services `healthy` ;
- les commandes se lancent depuis la racine du dépôt, dans un terminal bash (Linux, macOS, Git Bash sous Windows) ou dans PowerShell. Sous Windows PowerShell, `curl` désigne une autre commande : les variantes PowerShell utilisent `Invoke-RestMethod`, qui affiche les mêmes champs, mis en forme en tableau ou en liste (et `0,38` au lieu de `0.38` sur un poste réglé en français) ;
- si un port a été changé (README, section « Port déjà pris »), il faut le remplacer dans les adresses.

Les valeurs ci-dessous ont été mesurées le 9 décembre 2026 sur les vraies données. Les identifiants (`run_id`, `inference_id`) et les dates changent à chaque essai.

## 1. L'application est prête

Dans bash :

```bash
curl http://localhost:8000/health
```

Dans PowerShell :

```powershell
Invoke-RestMethod http://localhost:8000/health
```

Réponse attendue :

```json
{"status":"ok","database":"ok","model":{"name":"credit-default","version":"1","decision_threshold":0.38}}
```

La version 1 est le premier modèle, entraîné au démarrage avec le préréglage `default`. `decision_threshold` est son seuil de décision : une demande dont la probabilité de défaut atteint 38 % reçoit la décision `reject`, que l'interface affiche « Risque de défaut élevé ».

## 2. Une prédiction depuis l'interface

1. Ouvrir <http://localhost:8080>.
2. Dans la carte « Moyen », sous « Dossiers d'exemple », cliquer sur « Ouvrir le dossier » : le dossier s'ouvre, déjà rempli.
3. Cliquer sur « Estimer le risque ».

Un rideau « Analyse du dossier » passe, le risque estimé monte le long de la jauge, puis l'interface affiche :

> **Risque de défaut faible**
>
> Le risque estimé, 9,10 %, est sous le seuil de décision, 38 %.

Les écrans de la demande parlent de « risque estimé » et de « seuil de décision » : ce sont la probabilité de défaut et le seuil de décision renvoyés par l'API. L'outil estime un risque, il n'accorde ni ne refuse de prêt : la décision `approve` de l'API s'affiche « Risque de défaut faible », `reject` « Risque de défaut élevé », et la décision reste à l'agent. Sous le résultat, l'encadré « Détail technique : le modèle qui a estimé le risque » donne le modèle (credit-default, version 1) et l'identifiant de la ligne créée en base, dans la table `inferences`.

Pour montrer aussi un risque élevé, cliquer sur « Nouvelle demande », ouvrir le dossier « Risqué », puis cliquer sur « Estimer le risque » : « Risque de défaut élevé », avec un risque estimé de 60,60 %.

## 3. La ligne créée dans PostgreSQL

La même commande marche dans bash et dans PowerShell :

```bash
docker compose exec -T postgres psql -U neuraxion -d neuraxion -c "SELECT id, created_at, prediction, decision, model_version FROM inferences ORDER BY created_at DESC LIMIT 3;"
```

Chaque prédiction ajoute une ligne. La plus récente est en haut : même probabilité et même décision que dans l'interface, version 1 du modèle. Par exemple, après « Moyen » puis « Risqué » :

```text
                  id                  |          created_at           |     prediction      | decision | model_version
--------------------------------------+-------------------------------+---------------------+----------+---------------
 1e1897cc-de0f-44ab-9c5c-3727881183b7 | 2026-12-09 21:57:39.490392+00 |  0.6063705009213944 | reject   | 1
 3bba4c42-c53b-483d-b63b-47f8507b4595 | 2026-12-09 21:57:35.9009+00   | 0.09104385191426272 | approve  | 1
(2 rows)
```

Si `POSTGRES_USER` ou `POSTGRES_DB` ont été changés dans `.env.production`, il faut remplacer `neuraxion` par leurs valeurs.

## 4. La version du modèle dans MLflow

Ouvrir <http://localhost:5050/#/models/credit-default> : c'est la page du modèle `credit-default` dans le Model Registry de MLflow. Dans le tableau des versions, la version 1 porte l'alias `@champion` (colonne « Aliases »).

Cliquer sur « Version 1 ». La page de la version montre l'alias `@champion`, les tags du modèle (`decision_threshold` à 0.38, `roc_auc_val` à 0.669…, `contract_version` à v1) et, à « Source Run », le lien du run `train-default` qui a produit cette version. Ce lien ouvre le run, rangé dans l'expérience `credit-train` : tag `decision` à `promoted`, métriques (`roc_auc` de 0,669 sur les prêts de 2014, `pr_auc`, `brier`…) et paramètres.

Pour y aller par le menu de MLflow (version 3.18) : en haut à gauche, passer de « GenAI » à « Model training », puis choisir « Model registry ». À la première visite, une fenêtre présente le nouveau Model Registry : la fermer avec la croix.

## 5. Un entraînement accepté

`POST /train` demande la clé `TRAIN_API_KEY` de `.env.production`. Les commandes ci-dessous la lisent dans le fichier, sans l'afficher. Dans bash :

```bash
CLE=$(sed -n 's/^TRAIN_API_KEY=//p' .env.production | tr -d '\r')
curl -X POST http://localhost:8000/train -H "X-API-Key: $CLE" -H "Content-Type: application/json" -d '{"preset": "default"}'
```

Dans PowerShell :

```powershell
$cle = (Select-String -Path .env.production -Pattern '^TRAIN_API_KEY=(.*)$').Matches[0].Groups[1].Value
Invoke-RestMethod -Method Post -Uri http://localhost:8000/train -Headers @{ "X-API-Key" = $cle } -ContentType "application/json" -Body '{"preset": "default"}' -TimeoutSec 900
```

La réponse arrive à la fin de l'entraînement, après 35 à 45 secondes :

```json
{"status":"promoted","run_id":"063ecce8f7ba47f1ac1e645d0b8ceb45","metric_name":"roc_auc","metric_value":0.6690058855619985,"promotion_threshold":0.6502,"promoted":true,"model_version":"2","decision_threshold":0.38}
```

Le modèle est promu : sa ROC-AUC (0,669) atteint le seuil de promotion (0,6502). L'API le recharge aussitôt, sans redémarrer : `/health` donne la version 2, une nouvelle prédiction dans l'interface affiche « version 2 » dans l'encadré « Détail technique », et dans MLflow l'alias `@champion` est passé sur la version 2.

Le même entraînement peut aussi partir de l'« Espace technique » de l'interface : choisir « Complet » (`default`), taper la clé, puis cliquer sur « Lancer l'entraînement ». Le verdict s'affiche à la fin, et la partie « Suivi » garde la trace des prédictions et des entraînements de la séance, jusqu'au rechargement de la page.

## 6. Un entraînement refusé

La même commande, avec le préréglage `faible` : une régression logistique sur deux variables seulement (`loan_amnt` et `annual_inc`). La clé lue à l'étape 5 sert encore, dans le même terminal. Dans bash :

```bash
curl -X POST http://localhost:8000/train -H "X-API-Key: $CLE" -H "Content-Type: application/json" -d '{"preset": "faible"}'
```

Dans PowerShell :

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:8000/train -Headers @{ "X-API-Key" = $cle } -ContentType "application/json" -Body '{"preset": "faible"}' -TimeoutSec 900
```

Réponse, après 15 à 20 secondes :

```json
{"status":"rejected","run_id":"85951e7693eb4f66b9a8c0e65d16af8a","metric_name":"roc_auc","metric_value":0.587355753296349,"promotion_threshold":0.6502,"promoted":false,"model_version":null,"decision_threshold":0.18}
```

Le modèle est refusé : sa ROC-AUC (0,587) reste sous le seuil de promotion. Le `decision_threshold` de cette réponse est le seuil qui aurait servi si ce modèle avait été promu ; il n'est pas utilisé. Le modèle servi ne change pas : `/health` donne toujours la version 2, avec son seuil de 0,38. Dans MLflow, le run `train-faible` apparaît dans l'expérience `credit-train` avec le tag `decision` à `rejected`, et le modèle n'a pas de nouvelle version.

## 7. Facultatif : la protection de POST /train

Dans bash :

```bash
curl -i -X POST http://localhost:8000/train
curl -i -X POST http://localhost:8000/train -H "X-API-Key: mauvaise-cle"
```

La première requête, sans clé, reçoit 401 ; la seconde, avec une mauvaise clé, 403. Un second entraînement lancé pendant qu'un autre tourne reçoit aussitôt 409 (`TRAINING_IN_PROGRESS`), et `/predict` comme `/health` continuent de répondre pendant l'entraînement.

## La visite guidée de l'interface

Le bouton « Visite guidée », en haut à droite de l'interface, ouvre une page faite pour la présentation : ce que fait Neuraxion, un schéma animé du trajet d'une demande et d'un entraînement, puis ce scénario étape par étape. « Lancer la démonstration » joue chaque étape dans le vrai écran du produit ; une barre de présentation suit alors en bas de page, et la touche Page suivante (celle d'une télécommande de présentation) joue l'étape suivante. Une fois au bout, « Relancer la démonstration » repart de la première étape, sans effacer le suivi de la séance. Les étapes 3 et 4 se montrent hors de l'interface : la page copie la commande `psql` et ouvre MLflow.

Sans Docker, `npm run build:demo` (dans `src/ui`) produit `dist/demo/neuraxion-demo.html` : un seul fichier, qui s'ouvre d'un double-clic et tourne en mode simulé. Un bandeau y rappelle que toutes les réponses sont fictives. Il n'y a alors ni base ni MLflow : la visite guidée saute les étapes 3 et 4.

## Recommencer

`bash scripts/reset.sh` supprime les inférences, les modèles et les runs, puis relance l'application comme au premier démarrage (README, section « Remise à zéro »). Le script demande de taper `oui` avant de supprimer quoi que ce soit.

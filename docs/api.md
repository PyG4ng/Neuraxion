# Contrat de l'API

Ce document décrit ce que l'API reçoit et renvoie, et comment chaque inférence est conservée dans PostgreSQL. Les modèles Pydantic correspondants sont dans `src/api/schemas.py` et la table dans `src/db/schema.sql`. Les noms des champs sont en anglais, les messages en français.

Chaque exemple JSON précédé d'un commentaire `exemple` est vérifié par `tests/api/test_contrat_api.py` : si le contrat change, le test échoue tant que ce document n'est pas mis à jour.

## État des routes

| Route | Rôle | Tâche qui l'implémente | Réponse actuelle |
|---|---|---|---|
| `POST /predict` | prédire le risque de défaut d'une demande | A2 | 200 |
| `POST /train` | entraîner, puis promouvoir si le modèle atteint le seuil, bat le `@champion` en place et a les variables du contrat | A3 | 200 (modèle promu ou refusé) |
| `GET /health` | état de l'API, de la base et du modèle | A1 | 200 |
| `GET /schema` | contrat de données pour le formulaire | A1 | 200 |
| `POST /feedback` | accord ou désaccord avec une décision, commentaire facultatif (facultatif) | F1 | 200 |

Une route posée par le contrat mais pas encore écrite répondrait 501 au format d'erreur commun, en nommant la tâche qui doit la remplir. Aucune ne l'est aujourd'hui : depuis la livraison de R2 (#14), `POST /train` ne répond plus 501 que dans les cas décrits sous « Raccord avec R2 ». Toutes les erreurs, y compris les erreurs de validation (422), les routes inconnues (404) et les erreurs imprévues (500), ont le format commun ci-dessous (`src/api/errors.py`).

## Format d'erreur commun

Toutes les erreurs ont la même forme. Le client teste `code`, qui est stable, plutôt que `detail`, qui peut être reformulé. `errors` n'est rempli que pour une erreur de validation.

<!-- exemple: ErrorResponse -->
```json
{
  "detail": "La demande a été refusée : 2 champs ne respectent pas le contrat. Les champs attendus sont décrits par GET /schema.",
  "code": "VALIDATION_ERROR",
  "errors": [
    {"field": "annual_inc", "message": "doit être supérieur ou égal à 1000"},
    {"field": "nickname", "message": "champ inconnu"}
  ]
}
```

| Code | Statut HTTP | Cas |
|---|---|---|
| `VALIDATION_ERROR` | 422 | corps invalide : JSON mal formé, type, borne, valeur non permise, champ manquant ou inconnu |
| `BAD_REQUEST` | 400 | requête mal formée refusée avant la validation (UTF-8 invalide, JSON trop imbriqué), et tout autre statut 4xx non listé ici, qui garde alors son statut HTTP d'origine (429 reste 429) |
| `UNAUTHORIZED` | 401 | `POST /train` sans en-tête `X-API-Key` |
| `FORBIDDEN` | 403 | clé fausse, ou `TRAIN_API_KEY` non configurée sur le serveur (la route reste fermée) |
| `NOT_FOUND` | 404 | route inconnue, ou `POST /feedback` sur une inférence inconnue ou enregistrée en erreur |
| `METHOD_NOT_ALLOWED` | 405 | méthode non prévue pour la route (`GET /predict`), avec l'en-tête `Allow` |
| `TRAINING_IN_PROGRESS` | 409 | un entraînement est déjà en cours (levé explicitement par A3 ; une autre 409 reçoit `BAD_REQUEST`) |
| `PAYLOAD_TOO_LARGE` | 413 | corps de plus de 64 Ko |
| `INTERNAL_ERROR` | 500 | erreur inattendue, détaillée dans les logs du backend, échec du modèle pendant `POST /predict`, et tout autre statut 5xx non listé ici, qui garde alors son statut HTTP d'origine (502 reste 502) |
| `NOT_IMPLEMENTED` | 501 | route posée par le contrat, pas encore écrite ; aujourd'hui, seulement `POST /train` si `src/registry/promotion.py` est absent, si `train_and_promote` n'y est pas appelable ou si elle lève `NotImplementedError` (pour `train_and_promote` retirée du fichier, ou un autre nom retiré de `src/registry`, voir « Raccord avec R2 ») |
| `MODEL_UNAVAILABLE` | 503 | aucun modèle validé, ou colonnes du modèle différentes du contrat de données |
| `DATABASE_UNAVAILABLE` | 503 | PostgreSQL ne répond pas |

## Démarrage, validation et logs (A1)

Lancement : `uv run uvicorn src.api.main:app`. Au démarrage, `src/api/main.py` :

1. lit `contracts/features.yaml` et construit la classe de requête avec `build_request_model()` ;
2. lit `contracts/examples.json`, un objet dont chaque clé est un profil et chaque valeur une demande complète, et valide chaque exemple avec cette classe ;
3. inclut les routeurs `predict`, `train` et `feedback`, puis `GET /health` et `GET /schema`.

Si l'un des deux fichiers manque, est illisible ou ne respecte pas le contrat, l'API ne démarre pas : uvicorn affiche une seule ligne `Démarrage impossible : ...`, qui nomme le fichier (et le profil fautif pour un exemple). Le contrat est contrôlé variable par variable : nom en lettres, chiffres et `_` (pas de `model_` en tête), `min` et `max` numériques (entiers pour une variable `integer`), `allowed` liste non vide, sans doublon, du bon type et dans les bornes, sans caractère NUL et, pour un nombre, sans valeur au-delà de 2^53 en valeur absolue, `example` conforme à la variable, `required` booléen, `label` et `unit` textes. Un fichier illisible (droits, encodage) est signalé de la même façon. `version: v0` est lu tel quel, et un entier (`version: 1`) est publié en texte (`"1"`). Une version décimale s'écrit entre guillemets (`version: "1.10"`) : sans eux, YAML la lit comme le nombre 1.1 et le démarrage échoue.

Validation de la requête de `POST /predict` :

- un champ inconnu est refusé (`champ inconnu`) ;
- les types sont stricts : `"12000"` (texte) ou `true` ne sont pas des nombres, et `2.5` comme `36.0` ne sont pas des entiers, y compris pour une variable munie de `allowed` (publiée dans le JSON Schema par `enum`) ;
- `Infinity` et `NaN`, que le décodeur JSON de Python accepte, sont refusés ;
- une variable catégorielle sans `allowed` refuse le caractère NUL (`doit être une chaîne de caractères valide`), que PostgreSQL ne sait pas stocker dans `input_data` ; une variable `integer` refuse une valeur au-delà de 2^53 en valeur absolue, qui pourrait ne pas passer sans perte au modèle ;
- les messages de `errors` sont en français et ne recopient jamais la valeur reçue ; au-delà de 50 erreurs, seules les 50 premières sont listées et `detail` donne le total ;
- un corps de plus de 64 Ko est refusé (413 `PAYLOAD_TOO_LARGE`) : dès l'en-tête s'il annonce sa taille, sinon pendant sa lecture par une route qui lit le corps (une route inconnue répond 404 sans le lire) ;
- une erreur qui porte sur le corps entier (JSON mal formé, corps qui n'est pas un objet) a un `detail` qui le dit et le champ `corps` dans `errors`. Un corps que le décodeur refuse avant la validation (UTF-8 invalide, JSON imbriqué à l'extrême) reçoit 400 `BAD_REQUEST`.

Les routes signalent une erreur maîtrisée en levant `ApiError(status_code, code, detail, headers=None)` (`src/api/errors.py`), par exemple `ApiError(503, ErrorCode.MODEL_UNAVAILABLE, ...)` dans A2 ou `ApiError(401, ErrorCode.UNAUTHORIZED, ...)` dans A3. Une exception imprévue donne une 500 `INTERNAL_ERROR`, sans son message. Une exception levée après le début de la réponse (tâche d'arrière-plan, réponse en flux) est aussi rattrapée et journalisée sans son message.

Logs (`neuraxion.api`, sortie d'erreur) : une ligne par requête avec la méthode (`<méthode inconnue>` si le client en invente une), le modèle de route (`/predict`, `/essai/{code}`, jamais le chemin brut ni les paramètres), le statut et la durée, par exemple `POST /predict -> 422 (3 ms)`. Un corps refusé dès l'en-tête `Content-Length` (413), avant le routage, est journalisé avec `<route inconnue>` à la place du modèle de route. Une demande refusée par la validation (422) ajoute une ligne qui nomme les champs de premier niveau déclarés par la route (les variables du contrat pour `/predict`) et compte les autres (champs inconnus, clés de dictionnaire) sans les nommer. Les messages de `errors` ne reprennent que des textes fixes ou les valeurs du contrat : le message d'un validateur personnalisé devient `valeur invalide`. Une exception imprévue qui remonte jusqu'au middleware (réponse 500 si elle n'a pas encore commencé) ajoute le type de l'exception et les cadres de pile situés dans `src/` (fichier, ligne, fonction), sans le message. Le journal d'accès d'uvicorn, qui contient l'adresse IP du client, est coupé à la création de l'application et de nouveau au démarrage ; la commande de démarrage d'I1 peut aussi passer `--no-access-log`.

Raccord avec A2 : le modèle servi est décrit par `app.state.model_info` (`ModelInfo`, un objet qui a les attributs `name`, `version` et `decision_threshold`, ou `None` tant qu'aucun modèle n'est chargé). A2 le renseigne depuis le routeur `predict` (paramètre `lifespan` de l'`APIRouter`, que FastAPI fusionne avec celui de l'application), sans modifier `main.py`. Une valeur mal formée est traitée comme absente par `/health`, avec un avertissement dans les logs. Les tests de A2 doivent ouvrir le client avec `with TestClient(app) as client`, sans quoi le lifespan ne s'exécute pas.

Base de données : `src/db/connection.py` lit `POSTGRES_HOST` (`localhost` par défaut), `POSTGRES_PORT` (5432 par défaut ; 5433 depuis la machine hôte avec Compose), `POSTGRES_USER`, `POSTGRES_PASSWORD` et `POSTGRES_DB`. Sans ces trois dernières variables (ou si l'une est vide), ou si `POSTGRES_PORT` n'est pas un entier, la base est « non configurée » et `/health` répond `database: unavailable` sans tenter de connexion. `/health` répond en 2 s au plus, même si la base ne répond pas, et accepte aussi `HEAD`. Un seul contrôle de la base tourne à la fois, dans un fil démon : les appels qui arrivent pendant ce contrôle l'attendent (au plus 2 s) au lieu d'en lancer d'autres, et un contrôle bloqué n'empêche pas l'arrêt du processus. `database_check` doit être une fonction synchrone qui renvoie `True` si la base répond ; toute autre valeur compte comme `unavailable`. A2 réutilise ce module.

## POST /predict

Ouverte, sans clé. Le corps contient les variables du contrat de données (`contracts/features.yaml`, lot P1), et rien d'autre : un champ inconnu est refusé (422). Le modèle de requête n'est pas écrit à la main :

1. au démarrage, A1 lit le contrat et appelle `build_request_model(contract)`, qui produit une classe Pydantic avec les types, bornes, valeurs permises et champs obligatoires ;
2. A1 crée le routeur avec `predict.build_router(classe)` ;
3. la même classe sert à valider la requête, à décrire la route dans OpenAPI (`/docs`) et à répondre à `GET /schema`.

Changer la liste des variables ne demande donc aucun changement de code dans l'API.

Les exemples de ce document utilisent le contrat v1 livré par P1 : `contracts/features.yaml` (15 variables, dont 7 obligatoires et 8 facultatives ; voir `docs/dictionnaire_variables.md`) et `contracts/examples.json`. Les tests de `tests/api/` relisent ces deux fichiers pour vérifier les exemples ci-dessous.

Requête (le profil `moyen` de `contracts/examples.json`) :

<!-- exemple-requete: predict -->
```json
{
  "loan_amnt": 12000,
  "annual_inc": 60000,
  "dti": 18.5,
  "home_ownership": "RENT",
  "purpose": "debt_consolidation",
  "fico_range_low": 700,
  "revol_bal": 14000,
  "inq_last_6mths": 1,
  "mort_acc": 1,
  "bc_open_to_buy": 9000,
  "tot_hi_cred_lim": 150000,
  "acc_open_past_24mths": 4,
  "percent_bc_gt_75": 50,
  "mo_sin_old_rev_tl_op": 150,
  "num_rev_tl_bal_gt_0": 6
}
```

Les nombres partent en nombres JSON, et les entiers sans partie décimale : `"12000"` ou `10.0` sont refusés. Pour envoyer une ligne d'un DataFrame, par exemple une ligne de `make_synthetic_loans()` (`src/data/synthetic.py`), ne garder que les 15 variables du contrat et remplacer les valeurs facultatives manquantes (`NaN`) par `null`, ou retirer leurs clés. Une ligne entière contient aussi `issue_d`, `loan_status`, `funded_amnt` et `total_pymnt`, refusées comme champs inconnus.

Réponse 200 :

<!-- exemple: PredictResponse -->
```json
{
  "inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d",
  "created_at": "2026-11-27T10:15:42.120000+01:00",
  "default_probability": 0.23,
  "decision": "approve",
  "decision_threshold": 0.31,
  "model_name": "credit-default",
  "model_version": "3"
}
```

- `default_probability` est la probabilité de défaut, entre 0 et 1.
- `decision` vaut `reject` si `default_probability >= decision_threshold`, sinon `approve`. Le modèle de réponse refuse une décision qui ne suit pas cette règle.
- `decision_threshold` est le seuil de décision du modèle servi, choisi à l'entraînement en maximisant le profit réalisé sur 2014. Il ne faut pas le confondre avec `promotion_threshold` (voir `POST /train`).
- `model_version` est la version résolue depuis l'alias `@champion` au chargement du modèle (démarrage de l'API, ou rechargement après une promotion), puis gardée en mémoire avec le modèle : un entier écrit en texte (`"3"`), jamais l'alias lui-même.

Sans modèle promu, la réponse est 503 :

<!-- exemple: ErrorResponse -->
```json
{
  "detail": "Aucun modèle validé n'est disponible. Lancez POST /train ou consultez les logs du backend.",
  "code": "MODEL_UNAVAILABLE",
  "errors": null
}
```

### Modèle servi et enregistrement (A2)

Le code est dans `src/api/predict.py` (route et démarrage), `src/api/served_model.py` (adaptateur du @champion), `src/db/init_db.py` (`create_schema()`) et `src/db/inferences.py` (`save_inference()`).

Au démarrage, le `lifespan` du routeur `predict` (fusionné par FastAPI avec celui de l'application, sans toucher à `main.py`) :

1. appelle `create_schema()`, qui exécute `src/db/schema.sql` sous un verrou consultatif PostgreSQL (deux processus qui démarrent ensemble ne se gênent pas). Une base absente ou non configurée n'empêche pas le démarrage : un avertissement est journalisé, et la table sera créée par la première inférence qui ne la trouve pas. Chaque inférence tente d'abord l'insertion : un rôle PostgreSQL qui a seulement le droit d'insérer dans une table déjà créée suffit ;
2. charge le @champion une fois, par `load_champion()`, et le garde en mémoire. Les prédictions suivantes ne contactent pas MLflow (`POST /train`, lui, y enregistre son run) ;
3. renseigne `app.state.model_info` (lu par `/health`) et pose `app.state.reload_model`.

`app.state.reload_model` (raccord avec A3) : fonction synchrone, sans argument, qui recharge le @champion et met à jour le modèle servi et `app.state.model_info`. Elle renvoie le `ModelInfo` du modèle servi après l'appel, ou `None`. A3 l'appelle après une promotion, depuis une route `def` ou par `run_in_threadpool` depuis une route `async`, car elle bloque le temps du chargement. Deux appels simultanés sont exécutés l'un après l'autre. Comportement :

- nouveau champion valide : il est servi dès le retour de la fonction ;
- plus de champion (`load_champion()` renvoie `None`) : plus aucun modèle n'est servi, `POST /predict` répond 503 ;
- champion qui ne peut pas être servi (variables différentes du contrat, version, seuil ou classes inexploitables), ou `load_champion()` qui lève l'`InvalidChampionError` de R1 (seuil de décision absent ou invalide, variables du modèle introuvables) : plus aucun modèle n'est servi, `POST /predict` répond 503 (garde-fou du plan : servir l'ancien modèle donnerait une autre version que `@champion`). Le log de ce second cas est un texte fixe, sans le message de R1 ;
- chargement en échec (MLflow injoignable, toute autre exception levée par `load_champion()`) : le modèle déjà servi est gardé, l'échec est journalisé, et la valeur renvoyée permet de voir que la version n'a pas changé.

Aucun délai maximal n'est imposé à `load_champion()` : si MLflow ne répond pas, le démarrage (ou `reload_model()`) attend. Le délai de connexion du client MLflow relève de R1.

Interface attendue de `load_champion()` (tâche R1, `src/registry/champion.py`), appelée sans argument : `None` sans champion, sinon un objet (attributs) ou un dictionnaire (clés) qui fournit :

| Attribut | Contenu |
|---|---|
| `model` | modèle chargé, avec `predict_proba` et `classes_` (par exemple `mlflow.sklearn.load_model`) ; `classes_` contient exactement 0 et 1, et la probabilité de défaut est la colonne de la classe 1 |
| `version` (ou `model_version`) | version résolue depuis l'alias : entier positif, y compris un entier numpy, ou texte de chiffres (`"3"`, espaces autour retirés) |
| `decision_threshold` | seuil de décision entre 0 et 1 : nombre, ou texte numérique comme un tag MLflow (`"0.31"`) |
| `features` (ou `feature_names`) | variables attendues par le modèle : liste, tuple, tableau numpy ou `pandas.Index` (l'adaptateur refuse un dictionnaire ou un ensemble : l'ordre des colonnes doit venir d'une séquence). Les noms sont exactement ceux du contrat de données, dans n'importe quel ordre ; c'est l'ordre du modèle qui est utilisé |
| `name` (ou `model_name`), facultatif | nom du modèle ; sinon `MLFLOW_MODEL_NAME`, puis `credit-default` |

Un attribut qui vaut `None` compte comme absent : le second nom est alors lu (`model_version` si `version` vaut `None`). `load_champion()` doit être une fonction synchrone.

Un champion qui ne respecte pas cette interface (variables différentes du contrat, version qui n'est pas un entier positif, seuil hors de [0, 1], pas de `predict_proba`, `classes_` absent ou différent de 0 et 1) n'est pas servi : `POST /predict` répond 503 `MODEL_UNAVAILABLE` et le log nomme la cause. Tant que le module `src.registry.champion` n'existe pas, il n'y a pas de champion : un avertissement le dit au démarrage.

Le modèle reçoit un `DataFrame` d'une ligne, colonnes dans l'ordre de `features`. Les variables catégorielles sont de type `object`, les autres `float64`, et une variable facultative absente vaut `NaN` : le pipeline du lot P2 doit savoir l'imputer.

Réponses de `POST /predict` et lignes enregistrées :

| Cas | Réponse | Ligne dans `inferences` |
|---|---|---|
| prédiction réussie | 200 `PredictResponse` | `success`, avec la probabilité, la décision, le seuil, le nom et la version |
| entrée refusée par le contrat | 422 `VALIDATION_ERROR` | aucune |
| corps de plus de 64 Ko (voir A1) | 413 `PAYLOAD_TOO_LARGE` | aucune |
| JSON mal formé ou qui n'est pas un objet (voir A1) | 422 `VALIDATION_ERROR` | aucune |
| corps refusé par le décodeur : UTF-8 invalide, JSON imbriqué à l'extrême (voir A1) | 400 `BAD_REQUEST` | aucune |
| pas de modèle servi | 503 `MODEL_UNAVAILABLE` | `error`, `Aucun modèle validé n'est disponible.` |
| le modèle lève une exception ou renvoie autre chose qu'une probabilité entre 0 et 1 | 500 `INTERNAL_ERROR` | `error`, avec le nom, la version et le seuil du modèle, et une cause fixe : type de l'exception (jamais son message) si `predict_proba` lève, `Sortie du modèle inexploitable : ...` sinon |
| PostgreSQL injoignable ou non configurée pendant l'enregistrement d'une prédiction | 503 `DATABASE_UNAVAILABLE` | aucune en général ; enregistrement non confirmé si la connexion tombe pendant la validation (la ligne peut alors exister) |

Si la base ne répond pas pendant l'enregistrement d'une inférence en erreur, la réponse garde la cause première (503 `MODEL_UNAVAILABLE` ou 500) et l'échec de la base est journalisé. Une ligne `success` refusée par une contrainte `CHECK` est une erreur de programmation : 500 `INTERNAL_ERROR`. Pour une ligne `error` refusée, la réponse garde la cause première et le refus est journalisé. Une table absente (base injoignable au démarrage, table supprimée depuis) est créée, puis l'insertion est retentée une fois.

`created_at` est l'heure à laquelle la route reçoit la demande validée, en UTC (suffixe `Z`, par exemple `2026-11-27T09:15:42.120000Z` ; l'exemple plus haut montre qu'un autre fuseau est aussi valide pour le contrat). `latency_ms` mesure le traitement jusqu'à la décision, ou jusqu'à l'échec pour une ligne `error`, sans l'écriture en base. Pour un échec du modèle, `error_message` vaut `Le modèle a échoué pendant la prédiction (ValueError).` (le type de l'exception, jamais son message ; un nom de type qui n'est pas un identifiant Python d'au plus 64 caractères devient `exception`) ou `Sortie du modèle inexploitable : ...`. Une sortie de `predict_proba` en tableau `object` faite de réels ou de `Decimal` est convertie en `float64` ; un booléen, un complexe, une durée ou une date NumPy est refusé, quelle que soit la forme de la sortie (tableau, liste, DataFrame). Les deux colonnes doivent être finies et comprises entre 0 et 1. `input_data` contient toutes les variables du contrat et elles seules, `null` pour une variable facultative absente. Logs : chaque requête a sa ligne d'accès (méthode, route, statut, durée, voir A1) ; une inférence réussie ajoute une ligne avec son identifiant, le nom et la version du modèle et la durée ; une erreur du modèle ou une base injoignable ajoute une ligne avec l'identifiant et le type de l'erreur ; sans modèle, seule la ligne d'accès est écrite (l'absence de modèle est signalée au chargement), plus un avertissement avec l'identifiant si la ligne `error` ne peut pas être enregistrée. Jamais les données de la demande, la probabilité ni le message d'une exception venue du modèle, de `load_champion()` ou de PostgreSQL. Seuls les textes fixes écrits par l'API sont repris : variables `POSTGRES_*` manquantes ou port non entier au démarrage, cause du refus d'un champion (par exemple les noms des variables différentes du contrat).

Raccord avec R1 (#8), livré :

- `load_champion()` renvoie un champion que l'API sait servir : `tests/registry/test_train_and_promote.py::test_load_champion_charge_le_modele_promu` et `test_l_api_accepte_le_champion_entraine` (passage par `adapt_champion()` de `src/api/served_model.py`), sur des prêts synthétiques ;
- le modèle chargé par `mlflow.sklearn.load_model` expose `predict_proba` et `classes_` (un modèle `pyfunc` ne le ferait pas) ;
- A3 appelle `app.state.reload_model()` après une promotion (voir `POST /train`) ;
- reste à faire à la main : lancer `POST /predict` sur le vrai `@champion` (ou sur le modèle factice de `scripts/register_dummy_model.py`) et vérifier la ligne en base (requête SQL ci-dessous).

## POST /train

Protégée par l'en-tête `X-API-Key`, comparé à la variable d'environnement `TRAIN_API_KEY` du backend (`.env.example`). La clé n'apparaît jamais dans les logs ni dans les réponses. Le corps choisit un préréglage de `config/training.yaml` ; sans corps, ou sans `preset`, c'est `default`. La réponse arrive à la fin de l'entraînement : avec `curl`, ne pas fixer de délai maximal trop court.

Requête complète, avec une clé fictive :

```bash
curl -X POST http://localhost:8000/train   -H "X-API-Key: <valeur de TRAIN_API_KEY>"   -H "Content-Type: application/json"   -d '{"preset": "default"}'
```

Corps seul :

<!-- exemple: TrainRequest -->
```json
{"preset": "default"}
```

| Préréglage | Usage | Résultat attendu sur 2014 |
|---|---|---|
| `default` | toute la période d'entraînement, configuration choisie par M4 (notebook 07, voir `config/training.yaml`) | refusé : environ 0,669 de ROC-AUC sur les vrais prêts avec le contrat v1, autant que le champion entraîné au démarrage avec ce même préréglage ; promu seulement s'il n'y a pas encore de champion |
| `rapide` | 50 000 prêts tirés avec la graine | refusé : environ 0,660, au-dessus du seuil mais sous le champion `default` (M4, notebook 07) |
| `faible` | régression logistique sur deux variables, pour montrer un refus | refusé : 0,587, sous le seuil (M2, `docs/protocole_validation.md`) ; il n'utilise en outre que deux des quinze variables du contrat |

Le seuil de promotion vaut 0,6502 (`promotion.threshold` de `config/training.yaml`). Un refus n'est pas une erreur : la réponse est 200, avec `status` à `rejected`. R2 exige une ROC-AUC au moins égale au seuil, strictement supérieure à celle du `@champion` en place, et les mêmes variables que le contrat. Le premier entraînement, celui du démarrage, n'a pas de champion à battre : seul le seuil décide. Ensuite, le pipeline étant déterministe, `default` relancé retrouve exactement la ROC-AUC du champion et `rapide` reste en dessous : les trois préréglages sont refusés, chacun pour sa raison. Pour montrer les deux refus, enchaîner `rapide` (refusé face au champion) puis `faible` (refusé sous le seuil) ; la promotion se voit dans MLflow, sur le run `train-default` du démarrage.

Réponse 200, modèle promu : c'est le premier, il n'y avait pas de champion à battre (`champion_metric_value` à `null`) et seul le seuil a décidé. Métrique et seuil de décision de `default` avec le contrat v1 ; `run_id` fictif. Un modèle qui bat le champion reçoit la même réponse, avec la ROC-AUC du champion battu dans `champion_metric_value`.

<!-- exemple: TrainResponse -->
```json
{
  "status": "promoted",
  "run_id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
  "metric_name": "roc_auc",
  "metric_value": 0.669,
  "promotion_threshold": 0.6502,
  "champion_metric_value": null,
  "promoted": true,
  "model_version": "1",
  "decision_threshold": 0.38
}
```

Réponse 200, modèle refusé : l'alias `@champion` ne bouge pas. Le run est enregistré dans MLflow avec le tag `decision` à `rejected`, et le refus est journalisé avec sa cause ; si l'écriture de ce tag échoue par une `MlflowException`, l'échec est journalisé et la réponse ne change pas (toute autre exception donne une 500). Premier cas, refusé face au champion : `rapide` atteint le seuil, mais pas la ROC-AUC du champion `default`. Métriques des deux préréglages d'après M4 ; `run_id` et seuil de décision fictifs.

<!-- exemple: TrainResponse -->
```json
{
  "status": "rejected",
  "run_id": "5e4d3c2b1a0f49e8d7c6b5a4f3e2d1c0",
  "metric_name": "roc_auc",
  "metric_value": 0.6598,
  "promotion_threshold": 0.6502,
  "champion_metric_value": 0.669,
  "promoted": false,
  "model_version": null,
  "decision_threshold": 0.4
}
```

Second cas, refusé sous le seuil. Métrique de `faible` d'après M2 ; `run_id` et seuil de décision fictifs.

<!-- exemple: TrainResponse -->
```json
{
  "status": "rejected",
  "run_id": "0f9e8d7c6b5a49382716f5e4d3c2b1a0",
  "metric_name": "roc_auc",
  "metric_value": 0.587,
  "promotion_threshold": 0.6502,
  "champion_metric_value": 0.669,
  "promoted": false,
  "model_version": null,
  "decision_threshold": 0.5
}
```

La décision de promotion est prise par R2 (lot P3) : pour la ROC-AUC, la promotion exige `metric_value >= promotion_threshold`, puis, s'il y a un champion, `metric_value > champion_metric_value` (`should_promote()`) : un modèle égal au champion ne prend pas sa place. Elle exige enfin les mêmes variables que le contrat de données : un modèle dont les variables diffèrent est refusé même s'il passe les deux comparaisons, puisque l'API ne pourrait pas le servir. `champion_metric_value` est lu dans le tag `roc_auc_val` de la version du champion, juste avant la décision. Il vaut `null` s'il n'y a pas de champion, ou si le champion est le modèle factice de `scripts/register_dummy_model.py` (tag de version `factice=oui`), qui n'a pas ce tag : seul le seuil décide alors, et les logs le signalent. Un vrai champion sans `roc_auc_val` lisible (tag absent ou vide, écrit avec une virgule, `nan`, hors de 0 à 1) arrête l'entraînement avant le run : `champion_metric()` lève `UnreadableChampionMetricError` (une `ValueError`), la route répond 500, aucune version n'est créée et `@champion` ne bouge pas. Les logs donnent la cause, avec la version et la valeur lue. On corrige le tag dans MLflow (un nombre entre 0 et 1, écrit avec un point), puis on relance. La réponse ne refait pas ce calcul, mais son modèle Pydantic vérifie sa cohérence interne :

- `status` vaut `promoted` si et seulement si `promoted` est vrai ;
- `model_version` est renseigné si et seulement si le modèle est promu, et c'est alors un entier écrit en texte.

### Contrôles et erreurs (A3)

Le code est dans `src/api/train.py` et `src/api/security.py`. Les contrôles se font dans cet ordre, et le premier qui échoue donne la réponse :

| Ordre | Contrôle | Réponse si refus |
|---|---|---|
| 1 | en-tête `X-API-Key` présent et non vide | 401 `UNAUTHORIZED`, avec l'en-tête `WWW-Authenticate: APIKey` |
| 2 | clé égale à `TRAIN_API_KEY` | 403 `FORBIDDEN`, avec le même message si la clé est fausse ou si `TRAIN_API_KEY` est absente ou vide sur le serveur (la route reste alors fermée) |
| 3 | `train_and_promote` trouvée (tâche R2, livrée) | 501 `NOT_IMPLEMENTED`, qui nomme R2 et `src/registry/promotion.py`, si le fichier `src/registry/promotion.py` est absent, ou si `train_and_promote` y est présente mais non appelable ; une dépendance manquante donne 500 ; pour un nom retiré d'un module importé par `src/registry/__init__.py`, y compris `train_and_promote`, voir « Raccord avec R2 ». Un `NotImplementedError` à l'appel donne aussi 501, mais après le contrôle 5 (voir « Raccord avec R2 ») |
| 4 | préréglage connu | 422 `VALIDATION_ERROR` sur le champ `preset` |
| 5 | aucun entraînement en cours | 409 `TRAINING_IN_PROGRESS` |

La clé est vérifiée avant le corps : un client sans la bonne clé ne reçoit que 401 ou 403, quel que soit le préréglage. Seuls les corps que FastAPI ou le middleware de A1 refusent avant la lecture des en-têtes de sécurité y échappent : JSON mal formé (422, sur le champ `corps`), UTF-8 invalide ou JSON trop imbriqué (400) et corps de plus de 64 Ko (413). Ces réponses ne disent rien de la clé ni du préréglage. Plusieurs en-têtes `X-API-Key` dans la même requête sont refusés (403), même si le premier est vide, puisque seul le premier serait lu. Les espaces autour de `TRAIN_API_KEY` sont ignorés ; une clé non ASCII doit être envoyée en UTF-8. La comparaison se fait à temps constant (`hmac.compare_digest` sur les empreintes SHA-256 des deux clés, de 32 octets chacune) : la durée de la comparaison ne dépend ni du nombre de caractères justes ni de la longueur des clés. Le calcul des empreintes, lui, dépend de leur longueur. Les logs disent seulement pourquoi la requête est refusée (en-tête absent, plusieurs en-têtes, clé fausse, `TRAIN_API_KEY` non configurée). La route ne limite pas le nombre de tentatives : la clé doit donc être longue et tirée au hasard, par exemple avec `python -c "import secrets; print(secrets.token_urlsafe(32))"`.

Un seul entraînement à la fois : la route prend un verrou sans attendre, et une requête qui arrive pendant un entraînement reçoit aussitôt :

<!-- exemple: ErrorResponse -->
```json
{
  "detail": "Un entraînement est déjà en cours. Réessayez quand il sera terminé.",
  "code": "TRAINING_IN_PROGRESS",
  "errors": null
}
```

Le verrou est libéré à la fin de l'entraînement, qu'il réussisse ou échoue, même si le client s'est déconnecté entre-temps. Il vaut pour un processus : l'API doit tourner avec un seul processus uvicorn et une seule instance : `--workers 1` explicitement, car uvicorn lit aussi la variable `WEB_CONCURRENCY` quand l'option manque, point à reprendre dans la commande de démarrage du backend (tâche I1). La route est synchrone : FastAPI l'exécute dans un fil, si bien que `/health`, `/schema` et `/predict` continuent de répondre pendant l'entraînement.

En dehors des cas 501 décrits sous « Raccord avec R2 » (fichier du module absent, fonction non appelable, `NotImplementedError` à l'appel), une exception levée par `train_and_promote` ou à l'import de son module pendant la requête, `sys.exit()`, toute autre `BaseException` et une erreur HTTP (`ApiError`, `HTTPException`) compris, donne une 500 `INTERNAL_ERROR` : R2 ne choisit ni le statut ni le message renvoyés au client. Elle est journalisée avec son type et ses cadres dans `src/`, sans son message. Un module introuvable pendant l'import de `src.registry.promotion` par la route est nommé dans les logs ; s'il remonte de l'appel, les logs donnent son type et ses cadres. Un résultat qui ne respecte pas `TrainResponse`, ou dont une métrique ou un seuil vaut `NaN` ou l'infini (`champion_metric_value` peut seulement valoir `null`), donne aussi une 500. Les logs nomment les champs fautifs, sans leurs valeurs, quand l'erreur porte sur un champ ; une incohérence entre champs (`status` et `promoted`, par exemple) est notée `(ensemble)`, et un résultat asynchrone a son propre message.

### Rechargement du modèle servi

Après une promotion, la route appelle `app.state.reload_model()`, posée par A2 (#15) dans le `lifespan` du routeur `predict` : une fonction synchrone, sans argument, qui recharge le `@champion` et met à jour `app.state.model_info`. `POST /predict` et `GET /health` donnent alors la nouvelle version. L'appel a lieu avant la libération du verrou, et aussi, par prudence, après un entraînement en échec ou un résultat non conforme, puisque l'alias a pu bouger. Si `reload_model` manque, n'est pas une fonction ou est asynchrone, la réponse reste 200 (l'entraînement a réussi) et un avertissement est journalisé ; si elle lève une exception (`SystemExit` et toute autre `BaseException` comprises), la réponse reste aussi 200 et l'erreur est journalisée avec son type et ses cadres, sans son message. Dans tous ces cas, `/predict` garde le modèle précédent jusqu'au prochain rechargement ou redémarrage. Le rechargement ne change jamais le statut de la réponse, même si la version renvoyée par `reload_model` ne se lit pas ou que son traitement lève, `SystemExit` et `KeyboardInterrupt` comprises (la route tente de journaliser le type de l'erreur, `exception` si ce nom ne se lit pas, jamais son message) : 200 après une promotion, et après un échec ou un résultat non conforme, le statut de cet échec (500, ou 501 pour un `NotImplementedError`). `reload_model()` peut aussi rendre la main sans lever : si le registre ne répond pas, A2 garde l'ancien modèle et renvoie sa description ; si le nouveau champion ne peut pas être servi, A2 ne sert plus rien (`/predict` répond 503) et renvoie `None`. La route compare alors la version servie à la version promue : si elles diffèrent, la réponse reste 200 (la promotion a bien eu lieu dans le registre) et une erreur est journalisée, qui dit la version servie ou l'absence de modèle.

### Raccord avec R2 (lot P3)

R2 est livrée (#14) : `train_and_promote(preset)` est dans `src/registry/promotion.py`. La route résout la fonction à chaque requête (`get_train_and_promote`, dans `src/api/train.py`). Au démarrage, le chargement du `@champion` par `POST /predict` importe déjà le paquet `src.registry`, donc `src.registry.promotion` et MLflow ; si cet import échoue, l'API démarre quand même, sans modèle. Le code garde la réponse 501 `NOT_IMPLEMENTED` pour deux étapes. Avant le verrou : module `src.registry.promotion` introuvable (fichier absent), ou `train_and_promote` présente mais non appelable (par exemple `train_and_promote = None`) ; si un nom demandé au chargement disparaît d'un module du paquet (importé par `src/registry/__init__.py` ou par un autre module, ou évalué au chargement, y compris `train_and_promote`), l'import de `src.registry` échoue dès le démarrage : l'API démarre sans modèle, et le chargement du `@champion` journalise l'échec avec le type de l'exception (`ImportError` pour un nom absent d'un `from … import …`, `NameError` pour un nom évalué au chargement du module, comme l'annotation `TrainResult` de `train_and_promote`). Un nom utilisé seulement pendant l'exécution (`_promote`, par exemple) ne gêne ni le démarrage ni la résolution : il donne une 500 quand l'entraînement l'atteint. Les modules chargés en entier avant l'échec restent en mémoire, et la route répond selon l'état de `src.registry.promotion` à ce moment. S'il s'est chargé en entier, la route répond 501 quand `train_and_promote` y manque ou n'est pas appelable ; sinon, elle la trouve et poursuit ses contrôles (préréglage, verrou) puis l'appelle, même si `/predict` n'a pas de modèle : c'est le cas pour `start_comparison_run` retirée de `tracking.py`, ou pour `should_promote` retirée de `promotion.py` : `__init__.py` l'importe, mais `train_and_promote` ne l'appelle qu'à l'exécution, et la requête donne alors une 500 pendant l'entraînement. Si `src.registry.promotion` ne s'est pas chargé en entier (un nom manque dans `champion.py`, importé avant lui, dans un module que `promotion.py` importe, ou dans `promotion.py` lui-même au chargement, comme `TrainResult` qui annote `train_and_promote`), la même erreur se reproduit à chaque requête : 500. Sans démarrage (un test qui remplace le chargement du `@champion`), c'est la première requête qui fait la première tentative d'import : elle reçoit 500, et les suivantes suivent cette règle. Après le verrou : un `NotImplementedError` qui remonte de l'appel, quelle que soit son origine dans R2 (c'était le corps factice de C3, #60). Dans ce dernier cas seulement, le verrou est déjà pris : le 501 vient après le contrôle du corps (422) et du verrou (409), et le rechargement prudent du modèle servi a lieu comme après tout échec ; le message de l'exception n'est pas journalisé. 501 dit que la fonctionnalité manque dans le code, pas une panne passagère (503, qu'un client ou une sonde de santé pourrait réessayer). Une dépendance manquante à l'intérieur du module de R2 (MLflow absent, par exemple) n'est pas masquée : elle donne une 500 et ses cadres dans les logs.

Ce que la route attend de R2 :

- `train_and_promote(preset)` est synchrone et reçoit `default`, `rapide` ou `faible` en argument positionnel ;
- elle renvoie une `TrainResponse`, un dictionnaire ou un objet qui ont au moins les neuf champs de la réponse ci-dessus ; un champ en plus est ignoré, et les valeurs sont validées selon les règles souples de Pydantic (un entier pour un nombre décimal, par exemple) ;
- elle lève une exception si l'entraînement échoue (préréglage absent de `config/training.yaml`, données manquantes) ;
- en cas de promotion seulement, elle enregistre une nouvelle version, y pose les tags `decision_threshold` et `roc_auc_val` et déplace elle-même `@champion` ; la route ne touche pas au Model Registry.

Ce qui est vérifié, et ce qui reste à faire :

1. La valeur renvoyée par `train_and_promote` passe `TrainResponse` pour les trois préréglages : `tests/registry/test_train_and_promote.py::test_le_resultat_est_la_reponse_de_post_train`, sur des prêts synthétiques et un MLflow local.
2. Après une promotion, si le rechargement réussit, `/predict` sert la nouvelle version : c'est testé avec un faux `@champion` et le vrai `app.state.reload_model` de A2 (`tests/api/test_train.py::test_a_promotion_makes_predict_serve_the_new_version`, et sur PostgreSQL `tests/db/test_api_postgres.py::test_the_recorded_version_follows_a_promotion`).
3. Reste à faire : un appel complet de `POST /train` sur la vraie table d'entraînement, avec le MLflow de Compose, qui vérifie qu'un modèle qui bat le champion est promu (sur un registre dont le champion est le modèle factice, sans tag `roc_auc_val`, `default` suffit), que `/predict` et `/health` donnent la nouvelle version, puis que `rapide` et `faible` sont refusés sans déplacer `@champion`. Les deux refus ont été vérifiés le 14 décembre 2026 sur le Compose complet, face au champion entraîné au démarrage (`docs/demo.md`, étapes 6 et 7) : il reste la promotion. L'issue #21 demande explicitement le contrôle de la nouvelle version par `/predict`. Le scénario prévu utilisera le Compose complet (I1, PR #64), à la répétition de la démonstration (S6, #40).

Les tests (`tests/api/test_train.py`) remplacent `train_and_promote` par une fausse fonction (`app.dependency_overrides[train.get_train_and_promote]`) ou par un faux module `src.registry.promotion`.

## GET /health

Requête : `GET /health`, sans corps ni clé. Elle répond toujours 200 tant que l'API tourne, pour que l'interface puisse afficher l'état. `status` vaut `ok` seulement si la base répond et qu'un modèle est chargé.

<!-- exemple: HealthResponse -->
```json
{
  "status": "ok",
  "database": "ok",
  "model": {"name": "credit-default", "version": "3", "decision_threshold": 0.31}
}
```

Avant la première promotion :

<!-- exemple: HealthResponse -->
```json
{"status": "degraded", "database": "ok", "model": null}
```

## GET /schema

Requête : `GET /schema`, sans corps ni clé. La réponse donne le JSON Schema de la requête de `POST /predict`, produit par la même classe que la validation, et des demandes complètes tirées de `contracts/examples.json`. L'interface génère le formulaire à partir de `request_schema` et propose un bouton par exemple. Chaque exemple est une demande valide pour ce schéma.

Réponse 200 avec le contrat v1 (une propriété par ligne) :

<!-- exemple: SchemaResponse -->
```json
{
  "contract_version": "v1",
  "request_schema": {
    "additionalProperties": false,
    "properties": {
      "loan_amnt": {"description": "Unité : dollars", "examples": [12000], "maximum": 35000, "minimum": 500, "title": "Montant demandé", "type": "number"},
      "annual_inc": {"description": "Unité : dollars par an", "examples": [60000], "maximum": 10000000, "minimum": 1000, "title": "Revenu annuel déclaré", "type": "number"},
      "dti": {"description": "Unité : pourcentage", "examples": [18.5], "maximum": 100, "minimum": 0, "title": "Endettement hors prêt immobilier et prêt demandé", "type": "number"},
      "home_ownership": {"enum": ["RENT", "MORTGAGE", "OWN", "OTHER", "NONE", "ANY"], "examples": ["RENT"], "title": "Logement", "type": "string"},
      "purpose": {"enum": ["debt_consolidation", "credit_card", "home_improvement", "major_purchase", "small_business", "car", "medical", "moving", "vacation", "house", "wedding", "renewable_energy", "educational", "other"], "examples": ["debt_consolidation"], "title": "Objet du prêt", "type": "string"},
      "fico_range_low": {"description": "Unité : points", "examples": [700], "maximum": 850, "minimum": 300, "title": "Score FICO (borne basse de la tranche)", "type": "integer"},
      "revol_bal": {"description": "Unité : dollars", "examples": [14000], "maximum": 5000000, "minimum": 0, "title": "Encours des crédits renouvelables", "type": "number"},
      "inq_last_6mths": {"anyOf": [{"maximum": 40, "minimum": 0, "type": "integer"}, {"type": "null"}], "default": null, "description": "Unité : demandes", "examples": [1], "title": "Demandes de crédit sur 6 mois (hors auto et immobilier)"},
      "mort_acc": {"anyOf": [{"maximum": 50, "minimum": 0, "type": "integer"}, {"type": "null"}], "default": null, "description": "Unité : comptes", "examples": [1], "title": "Comptes de crédit immobilier dans l'historique"},
      "bc_open_to_buy": {"anyOf": [{"maximum": 5000000, "minimum": 0, "type": "number"}, {"type": "null"}], "default": null, "description": "Unité : dollars", "examples": [9000], "title": "Crédit disponible sur les cartes renouvelables"},
      "tot_hi_cred_lim": {"anyOf": [{"maximum": 10000000, "minimum": 0, "type": "number"}, {"type": "null"}], "default": null, "description": "Unité : dollars", "examples": [150000], "title": "Plafond total de crédit"},
      "acc_open_past_24mths": {"anyOf": [{"maximum": 100, "minimum": 0, "type": "integer"}, {"type": "null"}], "default": null, "description": "Unité : comptes", "examples": [4], "title": "Comptes de crédit ouverts sur les 24 derniers mois"},
      "percent_bc_gt_75": {"anyOf": [{"maximum": 100, "minimum": 0, "type": "number"}, {"type": "null"}], "default": null, "description": "Unité : pourcentage", "examples": [50], "title": "Part des cartes utilisées à plus de 75 %"},
      "mo_sin_old_rev_tl_op": {"anyOf": [{"maximum": 1200, "minimum": 0, "type": "integer"}, {"type": "null"}], "default": null, "description": "Unité : mois", "examples": [150], "title": "Ancienneté du plus vieux compte renouvelable"},
      "num_rev_tl_bal_gt_0": {"anyOf": [{"maximum": 100, "minimum": 0, "type": "integer"}, {"type": "null"}], "default": null, "description": "Unité : comptes", "examples": [6], "title": "Comptes renouvelables avec un solde positif"}
    },
    "required": ["loan_amnt", "annual_inc", "dti", "home_ownership", "purpose", "fico_range_low", "revol_bal"],
    "title": "PredictRequest",
    "type": "object"
  },
  "examples": {
    "prudent": {"loan_amnt": 8000, "annual_inc": 95000, "dti": 8.2, "home_ownership": "MORTGAGE", "purpose": "credit_card", "fico_range_low": 780, "revol_bal": 6500, "inq_last_6mths": 0, "mort_acc": 2, "bc_open_to_buy": 45000, "tot_hi_cred_lim": 320000, "acc_open_past_24mths": 1, "percent_bc_gt_75": 0, "mo_sin_old_rev_tl_op": 260, "num_rev_tl_bal_gt_0": 3},
    "moyen": {"loan_amnt": 12000, "annual_inc": 60000, "dti": 18.5, "home_ownership": "RENT", "purpose": "debt_consolidation", "fico_range_low": 700, "revol_bal": 14000, "inq_last_6mths": 1, "mort_acc": 1, "bc_open_to_buy": 9000, "tot_hi_cred_lim": 150000, "acc_open_past_24mths": 4, "percent_bc_gt_75": 50, "mo_sin_old_rev_tl_op": 150, "num_rev_tl_bal_gt_0": 6},
    "risque": {"loan_amnt": 25000, "annual_inc": 38000, "dti": 31.4, "home_ownership": "RENT", "purpose": "small_business", "fico_range_low": 665, "revol_bal": 21000, "inq_last_6mths": 4, "mort_acc": 0, "bc_open_to_buy": 500, "tot_hi_cred_lim": 30000, "acc_open_past_24mths": 10, "percent_bc_gt_75": 100, "mo_sin_old_rev_tl_op": 48, "num_rev_tl_bal_gt_0": 10}
  }
}
```

## POST /feedback (facultatif)

Un choix fermé, rattaché à une inférence existante, avec un commentaire facultatif de 500 caractères au plus. Le feedback ne sert pas à l'entraînement : l'issue réelle d'un prêt n'est connue qu'après 36 mois.

<!-- exemple: FeedbackRequest -->
```json
{"inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d", "feedback": "disagree", "comment": "Revenus stables depuis dix ans : le refus paraît sévère."}
```

Sans commentaire, `comment` peut être omis ou valoir `null` :

<!-- exemple: FeedbackRequest -->
```json
{"inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d", "feedback": "agree"}
```

<!-- exemple: FeedbackResponse -->
```json
{"inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d", "feedback": "disagree", "comment": "Revenus stables depuis dix ans : le refus paraît sévère."}
```

La réponse contient toujours `comment` : le commentaire enregistré, ou `null`.

Erreurs : 404 si l'inférence n'existe pas ou a été enregistrée en erreur, 422 pour une autre valeur que `agree` ou `disagree` ou pour un commentaire refusé, 503 si la base ne répond pas, 500 si une colonne du feedback manque et que le rôle ne peut pas la créer.

Comportement (F1, `src/api/feedback.py`) :

- `inference_id` est celui d'une réponse 200 de `POST /predict`. Une inférence enregistrée en erreur n'a pas de décision : elle répond 404 comme une inférence inconnue (`NOT_FOUND`) ;
- le choix est écrit dans la colonne `feedback` de la ligne, le commentaire dans `feedback_comment` ; un nouvel appel remplace les deux : un avis envoyé sans commentaire efface le commentaire précédent ;
- `comment` est facultatif : une chaîne de 500 caractères au plus, espaces compris, ou `null`. Les caractères sont comptés en points de code Unicode ; la zone de texte de l'interface compte en unités UTF-16 (un emoji en vaut deux) et reste donc en deçà de cette borne. Les espaces de début et de fin sont retirés ; un commentaire vide ou fait seulement d'espaces est enregistré comme `null`. Une valeur qui n'est pas une chaîne, une chaîne trop longue ou qui contient le caractère NUL (que PostgreSQL ne sait pas stocker) est refusée (422, champ `comment`), sans être recopiée ;
- le commentaire est un texte libre, qui peut contenir des données personnelles : l'API ne l'écrit jamais dans ses journaux, ni après un 200, ni après un refus. Les journaux du serveur PostgreSQL sont une autre affaire : avec les réglages par défaut du Compose, une écriture réussie de l'API n'y laisse pas le commentaire, mais une écriture SQL directe refusée par la contrainte `CHECK` y recopie la ligne refusée, et activer `log_statement` y ferait apparaître chaque commentaire. L'interface demande de n'y écrire ni nom, ni coordonnées, ni information personnelle ;
- `feedback` n'accepte que `agree` ou `disagree`, en minuscules : tout autre texte, une autre casse, une valeur vide ou d'un autre type est refusé (422 `VALIDATION_ERROR`, champ `feedback`), de même qu'un champ en plus (`champ inconnu`). Un `inference_id` qui n'est pas un UUID est refusé (422, champ `inference_id`). Une valeur refusée n'est recopiée ni dans la réponse ni dans les logs ; la valeur acceptée est renvoyée dans la réponse 200, mais pas journalisée. Après un 200, les logs gardent l'identifiant de l'inférence, que l'API a généré et que `POST /predict` journalise déjà ; après un 404 ou un 503, l'identifiant reçu n'est pas journalisé, puisque aucune ligne ne prouve qu'il vient de l'API ;
- base injoignable ou non configurée : 503 `DATABASE_UNAVAILABLE`. Si la connexion tombe pendant la validation de la transaction, le choix peut être enregistré malgré ce 503 : le message dit donc que l'enregistrement n'a pas pu être confirmé. Renvoyer le même choix redonne le même résultat, tant qu'aucun autre avis n'a été envoyé entre-temps : chaque appel remplace le précédent ;
- ligne verrouillée par une autre transaction : la route attend au plus 2 s (`lock_timeout`), puis répond 503 `DATABASE_UNAVAILABLE` sans rien enregistrer. Sur le chemin qui complète le schéma, c'est le délai de `create_schema()` qui s'applique (5 s par verrou attendu) ;
- si la table ou une colonne du feedback manque encore (base absente au démarrage), la route exécute `create_schema()` puis réessaie une fois. Compléter le schéma demande d'être propriétaire de la table : avec les seuls droits ci-dessous, la route répond alors 500 `INTERNAL_ERROR`, et il faut lancer `uv run python -m src.db.init_db` avec le rôle propriétaire, puis refaire le `GRANT` ci-dessous (un droit sur une colonne disparaît avec elle) ;
- le feedback n'est jamais utilisé pour l'entraînement (décision d'équipe H14) : il sert seulement à suivre l'avis des utilisateurs sur les décisions.

Droits PostgreSQL du rôle de l'API pour cette route : `SELECT` sur `id` et `status`, `UPDATE` sur `feedback` et `feedback_comment`, par exemple `GRANT SELECT (id, status), UPDATE (feedback, feedback_comment) ON inferences TO <rôle>`. Les colonnes doivent déjà exister (créées par le rôle propriétaire de la table). Un rôle qui avait reçu l'ancien `GRANT`, sans `feedback_comment`, reçoit une erreur 500 tant que ce `GRANT` n'est pas refait. Si la table n'est pas dans le schéma `public`, le rôle a aussi besoin de `USAGE` sur son schéma.

Pour suivre les avis :

```sql
SELECT decision, feedback, count(*), count(feedback_comment) AS commentaires
FROM inferences
WHERE status = 'success'
GROUP BY decision, feedback;
```

## Table inferences

Créée par `src/db/schema.sql`, que le backend exécute à chaque démarrage (`create_schema()`). Pour la créer sans lancer l'API :

```bash
uv run python -m src.db.init_db
```

La commande lit les variables `POSTGRES_*`, affiche `Table inferences prête (src/db/schema.sql).` et sort avec le code 0, ou affiche `Schéma non créé : ...` et sort avec le code 1, sans le message de psycopg. Le script est idempotent : une table qui existe déjà garde ses lignes, et seuls les index et les colonnes `feedback` et `feedback_comment` manquants sont créés.

| Colonne | Type | Rôle |
|---|---|---|
| `id` | uuid, clé | identifiant de l'inférence, renvoyé dans `inference_id` |
| `created_at` | timestamptz | date et heure de réception de la requête, transmises par A2 (`now()` sert seulement de valeur par défaut) |
| `input_data` | jsonb | variables validées, sans aucun autre champ |
| `prediction` | double precision | probabilité de défaut, entre 0 et 1 |
| `decision` | text | `approve` ou `reject` |
| `decision_threshold` | double precision | seuil de décision utilisé |
| `model_name` | text | modèle enregistré : nom fourni par `load_champion()`, sinon `MLFLOW_MODEL_NAME`, sinon `credit-default` |
| `model_version` | text | version résolue depuis `@champion` |
| `status` | text | `success` ou `error` |
| `error_message` | text | cause maîtrisée de l'échec, non vide si `status = 'error'`, vide sinon ; jamais un message d'exception brut qui recopierait la demande |
| `latency_ms` | integer | durée du traitement en millisecondes |
| `feedback` | text | `agree` ou `disagree`, posé par `POST /feedback` (F1) ; vide tant qu'aucun avis n'est donné |
| `feedback_comment` | text | commentaire facultatif de l'avis, 500 caractères au plus, jamais vide ni fait seulement d'espaces, de tabulations ou de sauts de ligne ; vide sans commentaire |

Règles :

- une requête refusée par la validation (422) n'est pas enregistrée ;
- une inférence validée qui échoue ensuite (modèle indisponible, erreur du modèle) est enregistrée avec `status = 'error'` ;
- si PostgreSQL ne répond pas (ou n'est pas configurée) au moment d'enregistrer une prédiction calculée, l'API répond 503 (`DATABASE_UNAVAILABLE`) sans renvoyer la prédiction, et l'écrit dans les logs, sans les données de la demande. Il n'y a pas de reprise différée. Si la connexion tombe pendant la validation de la transaction, la ligne peut exister malgré ce 503 : le message dit donc que l'enregistrement n'a pas pu être confirmé ;
- si c'est une ligne `error` qui ne peut pas être enregistrée, la réponse garde la cause première (503 `MODEL_UNAVAILABLE` ou 500) et la ligne manque, sauf si la connexion tombe pendant la validation de la transaction : elle peut alors exister ;
- une ligne `success` a forcément une prédiction, une décision, un seuil, un nom et une version de modèle (contrainte `CHECK`) ;
- la décision enregistrée suit le seuil : `reject` si `prediction >= decision_threshold`, sinon `approve` (contrainte `CHECK`) ;
- une ligne `error` garde les valeurs déjà connues (version du modèle, par exemple) et laisse vides les autres ;
- ni adresse IP ni navigateur ne sont enregistrés, et les logs ne contiennent pas les données de la demande ;
- les colonnes `feedback` (F1) et `feedback_comment` sont ajoutées à la fin de `src/db/schema.sql` par un seul `ALTER TABLE` à deux `ADD COLUMN IF NOT EXISTS`, avec leurs contraintes `CHECK (feedback IN ('agree', 'disagree'))` et `CHECK (char_length(feedback_comment) <= 500 AND btrim(feedback_comment, E' \t\n\r') <> '')` : une table créée avant elles est complétée au démarrage suivant, sans perdre ses lignes. Cet `ALTER TABLE` prend un verrou exclusif bref à chaque passage. Seul le passage qui ajoute une colonne relit la table pour vérifier sa contrainte `CHECK`, sous ce verrou : quelques millisecondes pour les inférences d'une démonstration, plus longtemps sur une très grosse table, qu'il vaut alors mieux compléter hors des heures d'usage avec `uv run python -m src.db.init_db`. `create_schema()` borne à 5 s l'attente de chaque verrou (`lock_timeout`, posé avant le verrou consultatif) : une transaction restée ouverte sur la table, ou une autre création bloquée, retarde le démarrage de 5 s par verrou attendu (environ 10 s pour une instance qui démarre pendant qu'une autre attend déjà : verrou consultatif, puis table), puis la création échoue (`LockNotAvailable`, journalisée) et le démarrage continue. `CREATE INDEX IF NOT EXISTS` verrouille aussi la table à chaque passage, sous le même délai. Pendant cette attente, les écritures des autres instances patientent aussi ;
- `POST /feedback` n'écrit un feedback que sur une ligne `success` (condition de sa requête `UPDATE`) ; les contraintes `CHECK` portent seulement sur les valeurs, une écriture SQL directe sur une ligne `error`, ou d'un commentaire sans avis, reste donc possible.

Pour retrouver une inférence et la version du modèle :

```sql
SELECT id, created_at, prediction, decision, model_version
FROM inferences
ORDER BY created_at DESC
LIMIT 5;
```

## Tests de l'API et de la base (A4)

Deux dossiers :

- `tests/api` : l'API sans base ni MLflow (fausses connexions, faux `@champion`, fausse `train_and_promote`). Les variables `POSTGRES_*` y sont retirées pendant chaque test ;
- `tests/db` : l'application complète contre un vrai PostgreSQL, configuré par les variables `POSTGRES_*` (`src/db/connection.py`).

Sans configuration PostgreSQL (ni `POSTGRES_USER`, ni `POSTGRES_PASSWORD`, ni `POSTGRES_DB` dans l'environnement), les 50 tests de `tests/db` sont sautés. Si ces variables sont posées et la base arrêtée, ils échouent (voir les règles plus bas) :

```bash
uv run pytest tests/api tests/db
```

Résultat attendu : 660 tests réussis et 50 sautés, avec un avertissement final qui rappelle que les tests PostgreSQL n'ont pas tourné.

Avec le PostgreSQL de Compose (depuis la racine du dépôt, `.env.production` rempli) :

```bash
docker compose up -d --wait postgres
POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5433 uv run --env-file .env.production pytest tests/api tests/db
```

Sous PowerShell :

```powershell
docker compose up -d --wait postgres
$env:POSTGRES_HOST = "127.0.0.1"; $env:POSTGRES_PORT = "5433"
uv run --env-file .env.production pytest tests/api tests/db
```

Résultat attendu : 710 tests réussis, aucun sauté. Les trois tests d'attente de verrou de `test_feedback_postgres.py` durent environ 5 s, 5 s et 2 s (délais de `lock_timeout`).

Pour séparer tout à fait les tests de l'historique, on peut aussi les lancer sur une base dédiée du même serveur, créée une fois : `docker compose exec postgres createdb -U neuraxion neuraxion_test` (l'utilisateur est celui de `.env.production`), puis ajouter `POSTGRES_DB=neuraxion_test` devant la commande ci-dessus (sous PowerShell, `$env:POSTGRES_DB = "neuraxion_test"` sur la ligne d'avant). `uv run --env-file` lit l'utilisateur, le mot de passe et la base dans `.env.production` ; les variables déjà posées dans le terminal passent avant celles du fichier, si bien que `POSTGRES_HOST=postgres` et `POSTGRES_PORT=5432`, valables entre conteneurs, sont remplacés par l'adresse vue depuis la machine. Écrire `127.0.0.1` plutôt que `localhost` : sous Windows, `localhost` essaie d'abord `::1`, où Compose ne publie pas le port, et chaque connexion perd alors 2 s (`GET /health` répond `degraded`).

Règles de `tests/db/conftest.py` :

- sans `POSTGRES_USER`, `POSTGRES_PASSWORD` ou `POSTGRES_DB`, chaque test est sauté et le motif le dit ;
- `POSTGRES_PORT` qui n'est pas un entier, ou base configurée mais injoignable : chaque test échoue, avec le type de l'erreur et l'adresse à vérifier, pour qu'une base arrêtée ne passe pas pour un succès ;
- chaque test travaille dans un schéma temporaire `neuraxion_test_...`, supprimé à la fin. `PGOPTIONS` le place seul dans le `search_path` de toutes les connexions du processus : les connexions ouvertes par l'API et par les tests n'écrivent pas dans la table `inferences` du schéma `public`, qui garde l'historique de la base de Compose (un test le vérifie). Un code qui changerait lui-même son `search_path`, ou qui nommerait `public.inferences` en toutes lettres, échapperait à cette protection : `src/` n'en contient aucun. C'est une protection par le `search_path`, pas par les droits : l'utilisateur de `.env.production` garde l'accès à `public`. Pour une séparation stricte, utiliser la base dédiée décrite plus haut. `PGSERVICE` et `PGSERVICEFILE` sont retirés, car un fichier de service passerait avant `PGOPTIONS`. Avant chaque test, la fixture vérifie que `current_schema()` est bien le schéma temporaire, et sinon échoue sans lancer le test ;
- un processus tué en plein test (Ctrl+C répété, coupure) peut laisser un schéma `neuraxion_test_...`. Pour les lister, quand aucun test ne tourne : `SELECT nspname FROM pg_namespace WHERE nspname ~ '^neuraxion_test_[0-9a-f]{12}$';`, puis `DROP SCHEMA <nom> CASCADE;` pour chacun ;
- des tests créent des rôles temporaires, puis les suppriment : `neuraxion_api_limitee_...`, qui a seulement le droit d'insérer, et `neuraxion_feedback_limitee_...`, qui a seulement `USAGE` sur le schéma de test et le `GRANT` de `POST /feedback`. Leurs droits portent sur le schéma de test, jamais sur `public`. L'utilisateur de `.env.production` doit donc pouvoir créer un schéma et un rôle, ce qui est le cas de l'utilisateur créé par l'image `postgres` ;
- le `@champion` (R1) est remplacé par un faux module `src.registry.champion`, et `train_and_promote` (R2) par une fausse fonction : ni MLflow ni entraînement réel.

Vérifications du §13, de l'issue #22 et de F1 (#38) :

| Vérification | Sans base (`tests/api`) | Avec PostgreSQL (`tests/db`) |
|---|---|---|
| §13 n° 3 : `POST /predict` avec une entrée valide et une entrée invalide | `test_predict.py` (`test_prediction_returns_a_decision_and_records_one_row_with_the_version`, `test_unknown_fields_are_refused_and_not_recorded`, `test_validation_errors_are_not_recorded`) | `test_api_postgres.py::test_valid_then_invalid_request_and_the_documented_query` ; `test_delivered_contract_and_examples_are_recorded` : contrat et exemples livrés par P1, les trois profils et une demande sans un champ facultatif enregistrés avec toutes les variables (`null` pour l'absente), un entier envoyé en texte refusé sans ligne |
| §13 n° 4 et critère I : une prédiction réussie est enregistrée avec la version du modèle | `test_predict.py` (même test, sur une fausse connexion ; `test_model_name_defaults_to_the_environment_then_credit_default` pour le nom) | `test_predict_postgres.py::test_prediction_creates_a_row_with_the_version` et `test_the_row_records_the_name_of_the_served_model` ; `test_api_postgres.py` : requête SQL de la section « Table inferences », version après une promotion, lignes gardées après un redémarrage |
| `POST /train` sans clé et avec une mauvaise clé | `test_train.py` (`test_without_header_answers_401_in_the_common_format`, `test_a_wrong_key_answers_403`) | `test_api_postgres.py::test_train_without_key_or_with_a_wrong_key_changes_nothing` : 401 ou 403, ni entraînement, ni rechargement, ni ligne en base ; `test_train_stays_closed_when_the_server_key_is_not_configured` : 403 si `TRAIN_API_KEY` est absente, vide ou faite d'espaces |
| `POST /feedback` (F1) : choix fermé enregistré sur une inférence existante, avec un commentaire facultatif | `test_feedback.py` (succès, commentaire nettoyé et jamais journalisé, 404, 422 pour un texte libre à la place du choix ou un commentaire refusé, 503, réessai après complétion du schéma, requête et `GRANT` documentés) | `test_feedback_postgres.py` : colonnes ajoutées de façon idempotente, choix et commentaire remplacés, 404 pour une inférence inconnue ou en erreur, contraintes `CHECK`, droits documentés, attentes de verrou bornées |

## Points à confirmer à la revue des contrats (C6)

- Le format de `contracts/features.yaml` (lot P1), confirmé par le contrat v0 : pour chaque variable, `name` et `type` (`numeric`, `integer` ou `categorical`) obligatoires ; `min`, `max`, `allowed`, `required` (vrai par défaut), `label`, `unit` et `example` facultatifs pour l'API. Les tests de C1 (`tests/data/test_contract.py`) exigent en plus `label`, `example` et `allowed` pour chaque catégorie.
- Le format de `contracts/examples.json` (lot P1), confirmé par le contrat v0 : un objet profil → demande complète, `{"prudent": {...}, "moyen": {...}, "risque": {...}}`.
- Les types stricts de la requête : l'interface envoie des nombres JSON, jamais du texte. Vérifié avec le contrat livré (`tests/api/test_app.py`, test `test_delivered_contract_is_strict_on_numbers`).
- Les valeurs `agree` et `disagree` du feedback.
- Le raccordement A1 → A2 : A1 construit la classe de requête et appelle `predict.build_router()` ; A2 remplit le corps de la route sans changer sa signature.
- Les choix propres à C4 : codes d'erreur supplémentaires, `GET /health` toujours en 200 avec `ok` ou `degraded`.

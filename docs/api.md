# Contrat de l'API

Ce document décrit ce que l'API reçoit et renvoie, et comment chaque inférence est conservée dans PostgreSQL. Les modèles Pydantic correspondants sont dans `src/api/schemas.py` et la table dans `src/db/schema.sql`. Les noms des champs sont en anglais, les messages en français.

Chaque exemple JSON précédé d'un commentaire `exemple` est vérifié par `tests/api/test_contrat_api.py` : si le contrat change, le test échoue tant que ce document n'est pas mis à jour.

## État des routes

| Route | Rôle | Tâche qui l'implémente | Réponse actuelle |
|---|---|---|---|
| `POST /predict` | prédire le risque de défaut d'une demande | A2 | 200 |
| `POST /train` | entraîner, puis promouvoir si le seuil est atteint | A3 | 501 |
| `GET /health` | état de l'API, de la base et du modèle | A1 | 200 |
| `GET /schema` | contrat de données pour le formulaire | A1 | 200 |
| `POST /feedback` | accord ou désaccord avec une décision (facultatif) | F1 | 501 |

Les routes encore vides répondent 501 au format d'erreur commun, en nommant la tâche qui les remplira. Toutes les erreurs, y compris les erreurs de validation (422), les routes inconnues (404) et les erreurs imprévues (500), ont le format commun ci-dessous (`src/api/errors.py`).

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
| `BAD_REQUEST` | 400 | requête mal formée refusée avant la validation (UTF-8 invalide, JSON trop imbriqué), et tout autre statut 4xx non listé ici |
| `UNAUTHORIZED` | 401 | `POST /train` sans en-tête `X-API-Key` |
| `FORBIDDEN` | 403 | clé fausse, ou `TRAIN_API_KEY` non configurée sur le serveur (la route reste fermée) |
| `NOT_FOUND` | 404 | route inconnue, ou `POST /feedback` sur une inférence inconnue |
| `METHOD_NOT_ALLOWED` | 405 | méthode non prévue pour la route (`GET /predict`), avec l'en-tête `Allow` |
| `TRAINING_IN_PROGRESS` | 409 | un entraînement est déjà en cours (levé explicitement par A3 ; une autre 409 reçoit `BAD_REQUEST`) |
| `PAYLOAD_TOO_LARGE` | 413 | corps de plus de 64 Ko |
| `INTERNAL_ERROR` | 500 | erreur inattendue, détaillée dans les logs du backend, échec du modèle pendant `POST /predict`, et tout autre statut 5xx non listé ici |
| `NOT_IMPLEMENTED` | 501 | route posée par le contrat, pas encore écrite |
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
2. charge le @champion une fois, par `load_champion()`, et le garde en mémoire. Les requêtes suivantes ne contactent pas MLflow ;
3. renseigne `app.state.model_info` (lu par `/health`) et pose `app.state.reload_model`.

`app.state.reload_model` (raccord avec A3) : fonction synchrone, sans argument, qui recharge le @champion et met à jour le modèle servi et `app.state.model_info`. Elle renvoie le `ModelInfo` du modèle servi après l'appel, ou `None`. A3 l'appelle après une promotion, depuis une route `def` ou par `run_in_threadpool` depuis une route `async`, car elle bloque le temps du chargement. Deux appels simultanés sont exécutés l'un après l'autre. Comportement :

- nouveau champion valide : il est servi dès le retour de la fonction ;
- plus de champion (`load_champion()` renvoie `None`) : plus aucun modèle n'est servi, `POST /predict` répond 503 ;
- champion qui ne peut pas être servi (variables différentes du contrat, version, seuil ou classes inexploitables) : plus aucun modèle n'est servi, `POST /predict` répond 503 (garde-fou du plan : servir l'ancien modèle donnerait une autre version que `@champion`) ;
- chargement en échec (MLflow injoignable, exception levée par `load_champion()`) : le modèle déjà servi est gardé, l'échec est journalisé, et la valeur renvoyée permet de voir que la version n'a pas changé.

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

À raccorder quand R1 (#8) sera livré :

- vérifier que `load_champion()` renvoie les attributs ci-dessus, ou adapter seulement `to_served_model()` dans `src/api/served_model.py` ;
- vérifier que le modèle chargé expose `predict_proba` et `classes_` (`mlflow.sklearn.load_model` le fait, un modèle `pyfunc` non) ;
- lancer `POST /predict` sur le modèle factice de `scripts/register_dummy_model.py` et vérifier la ligne en base (requête SQL ci-dessous) ;
- A3 appelle `app.state.reload_model()` après une promotion.

## POST /train

Protégée par l'en-tête `X-API-Key`, comparé à `TRAIN_API_KEY`. La clé n'apparaît jamais dans les logs. Le corps choisit un préréglage de `config/training.yaml` ; sans corps, ou sans `preset`, c'est `default`.

Requête complète, avec une clé fictive :

```bash
curl -X POST http://localhost:8000/train   -H "X-API-Key: <valeur de TRAIN_API_KEY>"   -H "Content-Type: application/json"   -d '{"preset": "rapide"}'
```

Corps seul :

<!-- exemple: TrainRequest -->
```json
{"preset": "rapide"}
```

| Préréglage | Usage |
|---|---|
| `default` | toute la période d'entraînement |
| `rapide` | 50 000 prêts tirés avec la graine, pour la démonstration |
| `faible` | modèle volontairement faible, pour montrer un refus |

Réponse 200, modèle promu :

<!-- exemple: TrainResponse -->
```json
{
  "status": "promoted",
  "run_id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
  "metric_name": "roc_auc",
  "metric_value": 0.71,
  "promotion_threshold": 0.65,
  "promoted": true,
  "model_version": "4",
  "decision_threshold": 0.29
}
```

Réponse 200, modèle refusé : l'alias `@champion` ne bouge pas, le refus est tracé dans MLflow et dans les logs.

<!-- exemple: TrainResponse -->
```json
{
  "status": "rejected",
  "run_id": "0f9e8d7c6b5a49382716f5e4d3c2b1a0",
  "metric_name": "roc_auc",
  "metric_value": 0.58,
  "promotion_threshold": 0.65,
  "promoted": false,
  "model_version": null,
  "decision_threshold": 0.5
}
```

La décision de promotion est prise par `should_promote()` (lot P3) : pour la ROC-AUC, le modèle est promu si `metric_value >= promotion_threshold`. La réponse ne refait pas ce calcul, mais son modèle Pydantic vérifie sa cohérence interne :

- `status` vaut `promoted` si et seulement si `promoted` est vrai ;
- `model_version` est renseigné si et seulement si le modèle est promu, et c'est alors un entier écrit en texte.

Erreurs propres à la route : 401 sans clé, 403 avec une mauvaise clé ou une clé non configurée, 409 si un entraînement est en cours, 422 pour un préréglage inconnu.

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

Réponse 200 avec le contrat v1 :

<!-- exemple: SchemaResponse -->
```json
{
  "contract_version": "v1",
  "request_schema": {
    "additionalProperties": false,
    "properties": {
      "loan_amnt": {
        "description": "Unité : dollars",
        "examples": [
          12000
        ],
        "maximum": 35000,
        "minimum": 500,
        "title": "Montant demandé",
        "type": "number"
      },
      "annual_inc": {
        "description": "Unité : dollars par an",
        "examples": [
          60000
        ],
        "maximum": 10000000,
        "minimum": 1000,
        "title": "Revenu annuel déclaré",
        "type": "number"
      },
      "dti": {
        "description": "Unité : pourcentage",
        "examples": [
          18.5
        ],
        "maximum": 100,
        "minimum": 0,
        "title": "Endettement hors prêt immobilier et prêt demandé",
        "type": "number"
      },
      "home_ownership": {
        "enum": [
          "RENT",
          "MORTGAGE",
          "OWN",
          "OTHER",
          "NONE",
          "ANY"
        ],
        "examples": [
          "RENT"
        ],
        "title": "Logement",
        "type": "string"
      },
      "purpose": {
        "enum": [
          "debt_consolidation",
          "credit_card",
          "home_improvement",
          "major_purchase",
          "small_business",
          "car",
          "medical",
          "moving",
          "vacation",
          "house",
          "wedding",
          "renewable_energy",
          "educational",
          "other"
        ],
        "examples": [
          "debt_consolidation"
        ],
        "title": "Objet du prêt",
        "type": "string"
      },
      "fico_range_low": {
        "description": "Unité : points",
        "examples": [
          700
        ],
        "maximum": 850,
        "minimum": 300,
        "title": "Score FICO (borne basse de la tranche)",
        "type": "integer"
      },
      "revol_bal": {
        "description": "Unité : dollars",
        "examples": [
          14000
        ],
        "maximum": 5000000,
        "minimum": 0,
        "title": "Encours des crédits renouvelables",
        "type": "number"
      },
      "inq_last_6mths": {
        "anyOf": [
          {
            "maximum": 40,
            "minimum": 0,
            "type": "integer"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : demandes",
        "examples": [
          1
        ],
        "title": "Demandes de crédit sur 6 mois (hors auto et immobilier)"
      },
      "mort_acc": {
        "anyOf": [
          {
            "maximum": 50,
            "minimum": 0,
            "type": "integer"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : comptes",
        "examples": [
          1
        ],
        "title": "Comptes de crédit immobilier dans l'historique"
      },
      "bc_open_to_buy": {
        "anyOf": [
          {
            "minimum": 0,
            "type": "number"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : dollars",
        "examples": [
          9000
        ],
        "title": "Crédit disponible sur les cartes renouvelables"
      },
      "tot_hi_cred_lim": {
        "anyOf": [
          {
            "minimum": 0,
            "type": "number"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : dollars",
        "examples": [
          150000
        ],
        "title": "Plafond total de crédit"
      },
      "acc_open_past_24mths": {
        "anyOf": [
          {
            "minimum": 0,
            "type": "integer"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : comptes",
        "examples": [
          4
        ],
        "title": "Comptes de crédit ouverts sur les 24 derniers mois"
      },
      "percent_bc_gt_75": {
        "anyOf": [
          {
            "maximum": 100,
            "minimum": 0,
            "type": "number"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : pourcentage",
        "examples": [
          50
        ],
        "title": "Part des cartes utilisées à plus de 75 %"
      },
      "mo_sin_old_rev_tl_op": {
        "anyOf": [
          {
            "minimum": 0,
            "type": "integer"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : mois",
        "examples": [
          150
        ],
        "title": "Ancienneté du plus vieux compte renouvelable"
      },
      "num_rev_tl_bal_gt_0": {
        "anyOf": [
          {
            "minimum": 0,
            "type": "integer"
          },
          {
            "type": "null"
          }
        ],
        "default": null,
        "description": "Unité : comptes",
        "examples": [
          6
        ],
        "title": "Comptes renouvelables avec un solde positif"
      }
    },
    "required": [
      "loan_amnt",
      "annual_inc",
      "dti",
      "home_ownership",
      "purpose",
      "fico_range_low",
      "revol_bal"
    ],
    "title": "PredictRequest",
    "type": "object"
  },
  "examples": {
    "prudent": {
      "loan_amnt": 8000,
      "annual_inc": 95000,
      "dti": 8.2,
      "home_ownership": "MORTGAGE",
      "purpose": "credit_card",
      "fico_range_low": 780,
      "revol_bal": 6500,
      "inq_last_6mths": 0,
      "mort_acc": 2,
      "bc_open_to_buy": 45000,
      "tot_hi_cred_lim": 320000,
      "acc_open_past_24mths": 1,
      "percent_bc_gt_75": 0,
      "mo_sin_old_rev_tl_op": 260,
      "num_rev_tl_bal_gt_0": 3
    },
    "moyen": {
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
    },
    "risque": {
      "loan_amnt": 25000,
      "annual_inc": 38000,
      "dti": 31.4,
      "home_ownership": "RENT",
      "purpose": "small_business",
      "fico_range_low": 665,
      "revol_bal": 21000,
      "inq_last_6mths": 4,
      "mort_acc": 0,
      "bc_open_to_buy": 500,
      "tot_hi_cred_lim": 30000,
      "acc_open_past_24mths": 10,
      "percent_bc_gt_75": 100,
      "mo_sin_old_rev_tl_op": 48,
      "num_rev_tl_bal_gt_0": 10
    }
  }
}
```

## POST /feedback (facultatif)

Un choix fermé, sans texte libre, rattaché à une inférence existante. Le feedback ne sert pas à l'entraînement : l'issue réelle d'un prêt n'est connue qu'après 36 mois.

<!-- exemple: FeedbackRequest -->
```json
{"inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d", "feedback": "disagree"}
```

<!-- exemple: FeedbackResponse -->
```json
{"inference_id": "6f1c2a7e-3b4d-4c8a-9e21-5d7f0a1b2c3d", "feedback": "disagree"}
```

Erreurs : 404 si l'inférence n'existe pas, 422 pour une autre valeur que `agree` ou `disagree`.

## Table inferences

Créée par `src/db/schema.sql`, que le backend exécute à chaque démarrage (`create_schema()`). Pour la créer sans lancer l'API :

```bash
uv run python -m src.db.init_db
```

La commande lit les variables `POSTGRES_*`, affiche `Table inferences prête (src/db/schema.sql).` et sort avec le code 0, ou affiche `Schéma non créé : ...` et sort avec le code 1, sans le message de psycopg. Le script est idempotent : une table qui existe déjà garde ses lignes, et seuls les index manquants sont créés.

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

Règles :

- une requête refusée par la validation (422) n'est pas enregistrée ;
- une inférence validée qui échoue ensuite (modèle indisponible, erreur du modèle) est enregistrée avec `status = 'error'` ;
- si PostgreSQL ne répond pas (ou n'est pas configurée) au moment d'enregistrer une prédiction calculée, l'API répond 503 (`DATABASE_UNAVAILABLE`) sans renvoyer la prédiction, et l'écrit dans les logs, sans les données de la demande. Il n'y a pas de reprise différée. Si la connexion tombe pendant la validation de la transaction, la ligne peut exister malgré ce 503 : le message dit donc que l'enregistrement n'a pas pu être confirmé ;
- si c'est une ligne `error` qui ne peut pas être enregistrée, la réponse garde la cause première (503 `MODEL_UNAVAILABLE` ou 500) et la ligne manque, sauf si la connexion tombe pendant la validation de la transaction : elle peut alors exister ;
- une ligne `success` a forcément une prédiction, une décision, un seuil, un nom et une version de modèle (contrainte `CHECK`) ;
- la décision enregistrée suit le seuil : `reject` si `prediction >= decision_threshold`, sinon `approve` (contrainte `CHECK`) ;
- une ligne `error` garde les valeurs déjà connues (version du modèle, par exemple) et laisse vides les autres ;
- ni adresse IP ni navigateur ne sont enregistrés, et les logs ne contiennent pas les données de la demande ;
- la colonne `feedback` sera ajoutée par la tâche F1, avec `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

Pour retrouver une inférence et la version du modèle :

```sql
SELECT id, created_at, prediction, decision, model_version
FROM inferences
ORDER BY created_at DESC
LIMIT 5;
```

## Points à confirmer à la revue des contrats (C6)

- Le format de `contracts/features.yaml` (lot P1), confirmé par le contrat v0 : pour chaque variable, `name` et `type` (`numeric`, `integer` ou `categorical`) obligatoires ; `min`, `max`, `allowed`, `required` (vrai par défaut), `label`, `unit` et `example` facultatifs pour l'API. Les tests de C1 (`tests/data/test_contract.py`) exigent en plus `label`, `example` et `allowed` pour chaque catégorie.
- Le format de `contracts/examples.json` (lot P1), confirmé par le contrat v0 : un objet profil → demande complète, `{"prudent": {...}, "moyen": {...}, "risque": {...}}`.
- Les types stricts de la requête : l'interface envoie des nombres JSON, jamais du texte. Vérifié avec le contrat v0 (`tests/api/test_app.py`, test `test_delivered_contract_v0_is_strict_on_numbers`).
- Les valeurs `agree` et `disagree` du feedback.
- Le raccordement A1 → A2 : A1 construit la classe de requête et appelle `predict.build_router()` ; A2 remplit le corps de la route sans changer sa signature.
- Les choix propres à C4 : codes d'erreur supplémentaires, `GET /health` toujours en 200 avec `ok` ou `degraded`.

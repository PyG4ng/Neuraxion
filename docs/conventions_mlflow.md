# Conventions MLflow

Ce document fixe les noms et les règles MLflow du projet : les serveurs, les expériences, le modèle enregistré, les tags et la commande du serveur de Compose. Il vaut pour POST /train, pour les notebooks et pour les tests. Les noms qui ont une variable d'environnement viennent de `.env.example`. Le code les lit dans l'environnement et, si la variable manque, prend la valeur de `.env.example`. Ces valeurs et les autres noms sont écrits une seule fois, dans `src/registry/conventions.py`. Pour changer un nom, on le change ici, dans ce module et, s'il y en a une, dans la variable de `.env.example`. `tests/registry/test_conventions.py` vérifie que les trois concordent. P3 tient ce document à jour.

## Deux serveurs MLflow

Le projet utilise deux serveurs MLflow, qui ne partagent ni base ni artefacts. Aucun des deux n'entraîne de modèle. C'est le code Python qui entraîne : le backend dans Compose, les notebooks en local. Il envoie ensuite le run et le modèle au serveur, qui les range. Dans Compose, le serveur tient aussi le registre : les versions et l'alias `@champion`.

| | Compose (application) | Local (exploration) |
|---|---|---|
| Adresse, dans `MLFLOW_TRACKING_URI` | `http://mlflow:5000` (`.env.production`) | `http://127.0.0.1:5001` (`.env.experiment`) |
| Lancement | service `mlflow` de `docker-compose.yml`, avec la commande plus bas | `uv run mlflow server --host 127.0.0.1 --port 5001`, à la racine du dépôt |
| Métadonnées | PostgreSQL du Compose, base `POSTGRES_DB` | `mlflow.db` (SQLite), à la racine du dépôt |
| Artefacts | volume `mlflow_artifacts`, servis par le serveur | `mlartifacts/`, à la racine du dépôt |
| Expérience | `credit-train` | `credit-exploration` |
| Qui y écrit | POST /train et le premier entraînement au démarrage | les notebooks de comparaison |

`mlflow.db`, `mlartifacts/` et `mlruns/` sont exclus par `.gitignore` : aucun run ni aucun modèle n'entre dans Git. Le code ne fixe jamais l'adresse du serveur, MLflow la lit dans `MLFLOW_TRACKING_URI`. Les tests de `tests/registry/` qui ont besoin de MLflow utilisent une base SQLite temporaire (`sqlite:///<dossier temporaire>/mlflow.db`) : ils tournent sans serveur MLflow et sans accès au réseau extérieur. Seuls les tests de panne de `load_champion()` lancent un petit serveur HTTP local, sur 127.0.0.1. Leurs entraînements ne lisent pas PostgreSQL : `run_pipeline()` y reçoit des prêts de `make_synthetic_loans()`, et sa ROC-AUC est imposée (0,90, ou 0,50 pour `faible`, sauf valeur fixée par le test), pour que la décision de promotion ne dépende pas du modèle.

Dans Compose, MLflow crée ses propres tables dans la base `POSTGRES_DB`, à côté de celles de l'application (`inferences`, `training_loans`). Les noms ne se recouvrent pas. Une table de l'application ne doit donc reprendre ni un nom de table de MLflow (`experiments`, `runs`, `metrics`, `params`, `tags`, `registered_models`, `model_versions`…) ni `alembic_version`, que MLflow utilise pour ses migrations.

Sous Windows, Python encode en cp1252 une sortie qui n'est pas une console (Git Bash, sortie redirigée vers un fichier). Le client MLflow écrit un emoji à la fin de chaque run envoyé à un serveur : cet encodage le refuse, et le script s'arrête en erreur avant que le run soit marqué terminé. `.env.experiment` active donc le mode UTF-8 de Python (`PYTHONUTF8=1`, PEP 540), et les scripts se lancent avec `uv run --env-file .env.experiment`, comme Jupyter. Sous macOS et Linux, cette variable ne change rien.

## Modèle enregistré et alias

- Le modèle s'appelle `credit-default` (`MLFLOW_MODEL_NAME`) et son alias est `champion` (`MLFLOW_MODEL_ALIAS`).
- `@champion` désigne le modèle servi par POST /predict. L'API le charge avec `load_champion()` à son démarrage, puis après chaque promotion par POST /train. Entre deux chargements, elle garde le modèle en mémoire et ne contacte pas MLflow.
- Une version n'est créée que pour un modèle promu par `train_and_promote()`, ou pour le modèle factice de R1. Un modèle refusé reste un simple run, sans version.
- On ne supprime pas de version. Pour revenir en arrière, on remet l'alias sur une version précédente (`MlflowClient().set_registered_model_alias("credit-default", "champion", "3")`), puis on redémarre le backend : l'API ne voit un alias déplacé à la main qu'à son prochain chargement.
- Le modèle est enregistré avec la saveur scikit-learn (`mlflow.sklearn.log_model`) et rechargé avec `mlflow.sklearn.load_model`, qui garde `predict_proba`. MLflow 3 l'écrit au format skops, qui refuse les types qu'on ne lui a pas déclarés : on passe à `log_model` `skops_trusted_types=list(SKOPS_TRUSTED_TYPES)`, la liste fournie par `src.training` (M2). MLflow garde cette liste avec le modèle, et `load_model` n'a rien à recevoir. Le modèle factice de R1 n'est pas construit par M2 : `scripts/register_dummy_model.py` déclare sa propre liste, `["numpy.dtype"]`.

## Tags

MLflow stocke les tags comme du texte. Un nombre y est écrit avec `str()` et relu avec `float()`.

### Tags des runs

| Tag | Valeurs | Expérience | Posé par |
|---|---|---|---|
| `axe` | `reference`, `modele`, `pipeline`, `transformation`, `seuil`, `synthese`, `test_final` | `credit-exploration` | `comparison_tags()` |
| `variante` | texte court et libre : `logreg`, `hgb`, `V2`, `T2`… | `credit-exploration` | `comparison_tags()` |
| `lot` | `P1` à `P5` | `credit-exploration` | `comparison_tags()` |
| `protocole` | `protocol_version` de `config/training.yaml` (`v1`) | les deux | `comparison_tags()` et `train_and_promote()` |
| `decision` | `promoted` ou `rejected`, les valeurs de `status` dans la réponse de POST /train | `credit-train` | `train_and_promote()` |

Les valeurs permises de `axe` et de `lot` sont celles de la section `comparison_tags` de `config/training.yaml`, et `comparison_tags()` refuse les autres. Deux tags ont un usage réservé : `choix_final=oui` marque le run retenu par la synthèse (notebook 07), et `factice=oui` marque le run et la version du modèle factice de R1.

### Tags des versions

| Tag | Contenu | Lu par |
|---|---|---|
| `decision_threshold` | seuil de décision choisi sur la validation 2014, entre 0 et 1 | `load_champion()`, donc POST /predict |
| `roc_auc_val` | ROC-AUC du modèle sur la validation 2014, la valeur qui a décidé de sa promotion | `champion_metric()`, donc `train_and_promote()` : c'est la valeur que le modèle suivant doit battre ; aussi la comparaison des versions et la soutenance |
| `contract_version` | version du contrat de données avec lequel le modèle a été entraîné (`v0`, `v1`) | `load_champion()`, pour savoir quel contrat le modèle attend |

## Contenu des runs

### Entraînement (`credit-train`)

`train_and_promote(preset)` enregistre un run nommé `train-<preset>`, par exemple `train-default` :

- paramètres : `PipelineResult.params`, tels quels ;
- métriques : les sept clés de `evaluate()`, calculées sur la validation 2014, plus `duration_s` ;
- artefacts : une copie du contrat dans `contract/features.yaml` et une copie du protocole dans `config/training.yaml` ;
- modèle : nommé `model`, avec sa signature et son `input_example`. MLflow 3 ne le range pas dans les artefacts du run : il apparaît dans l'onglet Models du run, et `mlflow.search_logged_models()` le retrouve ;
- tags : `protocole` à l'ouverture, puis `decision` une fois la décision appliquée (voir plus bas).

La décision est prise avant d'ouvrir le run. Le modèle est promu si sa ROC-AUC atteint le seuil, s'il fait strictement mieux que le `@champion` en place, et si ses variables (`feature_names_in_`, lues sur le modèle comme le font `load_champion()` et l'API) sont exactement celles du contrat de données, sans compter l'ordre : l'API refuse de servir un autre modèle. Le préréglage faible, qui n'utilise que deux variables, est donc toujours refusé. La ROC-AUC du champion est le tag `roc_auc_val` de sa version, lu par `champion_metric()` juste avant la décision. Un modèle égal au champion est refusé : relancer le même préréglage sur les mêmes données donne la même ROC-AUC, et ne remplace donc pas le champion. Sans champion, ou si le champion est le modèle factice de R1 (tag de version `factice=oui`, sans `roc_auc_val`), seul le seuil décide, et un avertissement le dit dans les logs. Un vrai champion sans tag `roc_auc_val` lisible arrête tout avant le run : `champion_metric()` lève `UnreadableChampionMetricError`, une sous-classe de `ValueError`, journalisée avec la version et la valeur lue, et l'alias ne bouge pas. On corrige le tag dans MLflow (un nombre entre 0 et 1, écrit avec un point), puis on relance. Le refus est journalisé avec sa cause : seuil non atteint, champion pas battu ou variables différentes du contrat. Un seuil de décision qui n'est pas un nombre fini entre 0 et 1 lève `ValueError` avant le run : le modèle ne pourrait pas être servi, et rien n'est enregistré.

Si le modèle est promu, une version est créée à partir de son modèle une fois le run fermé, avec les trois tags de version dès sa création. L'alias `champion` passe ensuite sur elle : l'API ne trouve jamais un champion sans seuil de décision, et un run qui n'a pas pu être fermé ne laisse pas de version. S'il est refusé, le modèle reste dans son run, mais aucune version n'est créée, l'alias ne bouge pas et un avertissement est écrit dans les logs. Le tag `decision` est posé sur le run une fois la version créée et l'alias déplacé, ou tout de suite en cas de refus. Si la promotion échoue en route, le run reste sans tag `decision` et l'exception remonte : le run ne se dit jamais promu sans l'avoir été. Si c'est l'écriture du tag `decision` qui échoue, la décision est déjà appliquée : une erreur est écrite dans les logs, le run reste sans tag `decision`, et `train_and_promote()` renvoie quand même son résultat, pour que POST /train dise ce qui a été fait.

### Comparaison (`credit-exploration`)

Un run de comparaison s'appelle `<axe>-<variante>`, par exemple `pipeline-V2`, et reçoit les mêmes paramètres et métriques. `tags` est le dictionnaire renvoyé par `comparison_tags()`, passé tel quel. Comme avec `mlflow.start_run()`, on ouvre le run avant d'entraîner :

```python
from src.registry import log_comparison_result, start_comparison_run
from src.training import comparison_tags, run_pipeline

with start_comparison_run(comparison_tags(axe="pipeline", variante="V2", lot="P3")):
    result = run_pipeline(df, {"variables": "V2"})
    log_comparison_result(result)
```

Si `run_pipeline()` lève une exception, MLflow ferme le run avec le statut `FAILED`, comme tout run ouvert par `mlflow.start_run()`, et le message de l'erreur devient la description du run. L'exception remonte ensuite au notebook. Une variante qui échoue garde donc son run, et la synthèse retrouve les échecs avec le filtre `attributes.status = 'FAILED'`.

Quand le résultat est déjà calculé, `log_comparison_run(result, tags)` ouvre le run et l'enregistre en une fois. Une variante entraînée hors du bloc n'a pas de run si elle échoue.

Le modèle n'est enregistré que si on le demande (`log_model=True`), par exemple pour le run retenu par la synthèse : une forêt aléatoire pèse plusieurs dizaines de mégaoctets.

## Fonctions de src/registry

| Fonction | Fichier | Rôle | Appelée par | Écrite par |
|---|---|---|---|---|
| `should_promote(metric_value, threshold, greater_is_better=True, champion_value=None)` | `promotion.py` | règle de promotion : `metric_value >= threshold` (§6 du cahier), puis `metric_value > champion_value` s'il y a un champion | `train_and_promote()` | C3 ; comparaison au champion : P3 |
| `champion_metric()` | `champion.py` | ROC-AUC du `@champion` en place (tag `roc_auc_val`), ou `None` s'il n'y a pas de champion ; valeur `None` pour le modèle factice (`factice=oui`) ; lève `UnreadableChampionMetricError` pour un vrai champion sans tag lisible | `train_and_promote()` | P3 |
| `train_and_promote(preset="default")` | `promotion.py` | entraîner, enregistrer le run, puis promouvoir ou refuser | POST /train, `bootstrap` | R2 |
| `start_comparison_run(tags)` | `tracking.py` | ouvrir un run de comparaison, à utiliser avec `with` autour de l'entraînement | les notebooks | R2 |
| `log_comparison_result(result, *, log_model=False)` | `tracking.py` | enregistrer le résultat dans le run ouvert par `start_comparison_run()` | les notebooks | R2 |
| `log_comparison_run(result, tags, *, log_model=False)` | `tracking.py` | les deux à la fois, pour un résultat déjà calculé ; renvoie l'identifiant du run | les notebooks | R2 |
| `load_champion()` | `champion.py` | charger le modèle `@champion`, ou `None` s'il n'y en a pas | l'API, à son démarrage et après une promotion | R1 |
| `python -m src.registry.bootstrap` | `bootstrap.py` | premier entraînement, seulement s'il n'y a pas de `@champion` | `scripts/start_backend.sh` (I1) | R2 |

`train_and_promote()` renvoie un `TrainResult` dont les champs sont exactement ceux de `TrainResponse` (`src/api/schemas.py`) : `status`, `run_id`, `metric_name`, `metric_value`, `promotion_threshold`, `champion_metric_value` (`None` s'il n'y avait pas de champion à battre, ou si c'était le modèle factice), `promoted`, `model_version` (`None` si le modèle est refusé) et `decision_threshold`.

`load_champion()` renvoie `None` s'il n'y a pas de champion, sinon un `Champion` avec `name`, `version` (le numéro, jamais l'alias), `model`, `decision_threshold`, `features` (dans l'ordre attendu par le modèle) et `contract_version`. C'est le format que contrôle `src/api/served_model.py` (A2). Si la version désignée ne peut pas être servie (pas de seuil de décision entre 0 et 1, ou un modèle qui ne donne pas ses variables d'entrée), `load_champion()` lève `InvalidChampionError`, une sous-classe de `ValueError`. L'API la traite comme un champion inservable : POST /predict répond 503, au lieu de servir une autre version que celle du registre. Toute autre exception est une panne passagère : l'API garde le modèle qu'elle servait. C'est le cas de `ConnectionError`, levée si le serveur MLflow ne répond pas en 5 secondes. Sans ce contrôle, le client MLflow attendrait et réessaierait pendant environ quatre minutes, et le démarrage de l'API attendrait autant.

Un serveur qui répond alors que sa base est en panne passe ce contrôle, puis chacun de ses appels échoue avec une erreur 500, que le client MLflow réessaie. Avec ses réglages par défaut, il insiste aussi pendant environ quatre minutes. Le backend le borne avec deux variables de MLflow, écrites dans `.env.example` : `MLFLOW_HTTP_REQUEST_MAX_RETRIES=2`, le nombre de nouveaux essais après une erreur, et `MLFLOW_HTTP_REQUEST_TIMEOUT=30`, le délai de chaque requête en secondes. Si le serveur répond par des erreurs, `load_champion()` abandonne alors en moins de 10 secondes. S'il accepte la connexion mais ne répond plus, chaque essai attend ses 30 secondes : `load_champion()` abandonne au bout d'environ une minute et demie (trois essais, plus l'attente entre eux).

`scripts/register_dummy_model.py` (R1) enregistre un modèle factice sous `@champion`, pour que l'API et l'interface aient un modèle à servir avant R2. C'est une régression logistique entraînée sur 20 000 prêts de `make_synthetic_loans()`, avec un seuil de décision fixe de 0,5 : l'exemple prudent de `contracts/examples.json` est accepté, l'exemple risqué refusé. Le run s'appelle `modele-factice`, et le run comme la version portent `factice=oui`. Le script ne remplace pas un champion déjà présent. Il ne fait rien si `@champion` existe déjà. Si un champion apparaît pendant l'entraînement, la version factice est enregistrée, mais l'alias reste sur ce champion. Il relit l'alias juste avant de le poser, ce qui réduit la fenêtre sans la fermer : une promotion faite entre cette lecture et la pose de l'alias serait remplacée. On lance donc le script avant d'ouvrir POST /train. Il se lance avec le MLflow local :

```bash
uv run --env-file .env.experiment python scripts/register_dummy_model.py
```

Une fois R2 livré, on ne le lance plus sur le MLflow de Compose : `bootstrap` ne fait rien quand `@champion` existe, et le modèle factice resterait servi jusqu'à la première promotion par POST /train. Sa version n'a pas de tag `roc_auc_val`, mais porte `factice=oui` : le premier modèle entraîné qui atteint le seuil le remplace. Le tag `factice=oui` est la seule exception : un autre champion sans `roc_auc_val` lisible bloque l'entraînement.

`scripts/start_backend.sh` (I1) lance `python -m src.registry.bootstrap` après l'ingestion des données et la création du schéma, juste avant uvicorn. Le module ne fait rien si `@champion` existe déjà. Sinon, il lance `train_and_promote("default")`. Il renvoie 0 si un champion existait ou si l'entraînement a eu lieu, même refusé : l'API démarre alors sans modèle, GET /health le signale et POST /predict répond 503. Il renvoie 1 si `MLFLOW_TRACKING_URI` manque, si MLflow est injoignable ou si l'entraînement échoue, ce qui arrête le script de démarrage. Sans `MLFLOW_TRACKING_URI`, MLflow écrirait dans un `mlflow.db` du dossier courant, et l'API ne trouverait jamais ce modèle.

## Commande du serveur MLflow pour Compose

Le service `mlflow` est ajouté à `docker-compose.yml` par I1, avec cette commande :

```yaml
  mlflow:
    image: <image du backend, construite par I1>
    env_file: .env.production
    command:
      - sh
      - -c
      - >-
        export MLFLOW_BACKEND_STORE_URI="postgresql+psycopg://$${POSTGRES_USER}:$${POSTGRES_PASSWORD}@$${POSTGRES_HOST}:$${POSTGRES_PORT}/$${POSTGRES_DB}"
        && exec mlflow server
        --host 0.0.0.0 --port 5000
        --serve-artifacts --artifacts-destination /mlartifacts
        --allowed-hosts "mlflow:*,localhost:*,127.0.0.1:*"
    volumes:
      - mlflow_artifacts:/mlartifacts
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:5000/health')"]
      interval: 10s
      timeout: 5s
      retries: 10
```

Le volume est aussi déclaré dans la section `volumes:` à la racine du fichier, à côté de `postgres_data`. Sinon, Compose refuse le fichier :

```yaml
volumes:
  postgres_data:
  mlflow_artifacts:
```

Ce que fait chaque option :

- `--host 0.0.0.0 --port 5000` : le serveur écoute sur le réseau de Compose, à l'adresse de `MLFLOW_TRACKING_URI` (`http://mlflow:5000`).
- `MLFLOW_BACKEND_STORE_URI` : l'adresse de la base où vont les métadonnées (expériences, runs, registre), ici le PostgreSQL du Compose. MLflow la lit dans cette variable quand l'option `--backend-store-uri` n'est pas donnée. Passer par une variable évite que le mot de passe apparaisse dans la liste des processus, que `ps` montre à tous les utilisateurs de la machine, conteneurs compris. Les variables viennent de `.env.production`. Le `$$` empêche Compose de les remplacer lui-même : c'est le shell du conteneur qui le fait, avec les valeurs de `env_file`. Le pilote est psycopg 3 (`postgresql+psycopg`), déjà dans `uv.lock`. Le mot de passe passe dans une URL : il doit se limiter aux lettres, chiffres, `-` et `_`, ou être encodé.
- `--serve-artifacts --artifacts-destination /mlartifacts` : les artefacts (modèles, copies du contrat) sont envoyés et lus à travers le serveur, qui les range dans le volume `mlflow_artifacts`. Le backend n'a donc pas besoin d'accéder à ce volume.
- `--allowed-hosts` : MLflow refuse les requêtes dont l'en-tête `Host` n'est pas dans cette liste. Le backend appelle `http://mlflow:5000` et envoie `Host: mlflow:5000`, d'où `mlflow:*`. Renseigner l'option remplace la liste par défaut, donc `localhost:*` et `127.0.0.1:*` restent nécessaires pour ouvrir l'interface depuis la machine.
- `exec` : MLflow remplace le shell, et reçoit directement l'arrêt envoyé par Compose.

L'image doit contenir `mlflow` dans son `PATH`. L'image du backend, construite avec `uv sync --frozen --no-default-groups`, convient : elle a la même version de MLflow que le code, et psycopg y est déjà. Le healthcheck interroge `/health`, que MLflow sert sans contrôler l'en-tête `Host`. Si l'interface doit être ouverte depuis la machine, I1 publie le port 5000 du conteneur sur `127.0.0.1`, sur un autre port que 5000 (pris par AirPlay sur macOS) et que 5001 (MLflow local).

### Vérifier la commande sur le PostgreSQL du squelette

Avant I1, on vérifie la commande avec le PostgreSQL de `docker-compose.yml`, publié sur `127.0.0.1:5433`, et MLflow lancé depuis la machine. Seuls l'hôte, le port et le dossier des artefacts changent :

```bash
docker compose up -d postgres
(
  set -a; . ./.env.production; set +a
  export MLFLOW_BACKEND_STORE_URI="postgresql+psycopg://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:5433/${POSTGRES_DB}"
  uv run mlflow server --host 127.0.0.1 --port 5002 \
    --serve-artifacts --artifacts-destination "$(mktemp -d)" \
    --allowed-hosts "mlflow:*,localhost:*,127.0.0.1:*"
)
```

Au premier lancement, MLflow crée ses tables dans la base. L'interface répond ensuite sur `http://127.0.0.1:5002`. Les parenthèses gardent les variables de `.env.production` dans un sous-shell, qui disparaît à l'arrêt du serveur. Sous Windows, la commande se lance dans Git Bash.

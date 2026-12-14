# Neuraxion

Neuraxion estime la probabilité qu'un prêt LendingClub de 36 mois ne soit pas remboursé, puis propose de l'accorder ou de le refuser. Le dépôt contient à la fois l'exploration (notebooks Jupyter suivis dans MLflow) et l'application de production : une API FastAPI, une interface React, un serveur MLflow et une base PostgreSQL, lancés ensemble avec Docker Compose.

En bref, une fois les [prérequis](#prérequis) installés :

```bash
git clone https://github.com/PyG4ng/Neuraxion.git
cd Neuraxion
cp .env.example .env.production
# Ouvrir .env.production et renseigner POSTGRES_PASSWORD et TRAIN_API_KEY (section Configuration).
docker compose up --build
```

L'interface s'ouvre ensuite sur <http://localhost:8080>. Le premier démarrage prend environ cinq minutes : il construit les images, télécharge les données et entraîne un premier modèle.

## Architecture

![Schéma d'architecture : services Docker Compose et flux du modèle](docs/architecture.svg)

| Service | Rôle |
|---|---|
| `ui` | interface React : demande de prêt et décision, avis sur la décision, entraînement et historique de la séance. Elle appelle l'API par `/api`. |
| `backend` | API FastAPI et pipeline scikit-learn. Au démarrage, il charge les données, crée le schéma de la base et entraîne un premier modèle s'il n'y en a pas encore. |
| `mlflow` | suivi des runs et Model Registry. Il n'entraîne pas : l'alias `@champion` désigne le modèle servi par l'API. |
| `postgres` | inférences enregistrées, table d'entraînement et métadonnées de MLflow. |
| `jupyter` | facultatif (profil `experiment`) : les notebooks d'exploration. |

Les flux numérotés du schéma :

- ⓪ initialisation : `git clone`, puis `docker compose up --build`. Le backend charge les données, crée le schéma et entraîne un modèle si aucun `@champion` n'existe ;
- ① à ④ entraînement : `POST /train`, protégé par une clé, lance le pipeline. Le run est enregistré dans MLflow ; si sa ROC-AUC atteint le seuil de promotion (0,6502) et dépasse celle du `@champion` en place, le modèle devient une nouvelle version sous `@champion`, sinon le refus est tracé et le modèle servi ne change pas ;
- ⑤ et ⑥ inférence : le formulaire appelle `POST /predict`, le modèle `@champion` répond, et l'API enregistre l'entrée, le résultat et la version du modèle dans PostgreSQL ;
- ⑦ feedback : `POST /feedback` complète une inférence enregistrée. Dans l'interface, il part de l'encadré « Votre avis », sous la décision, avec un commentaire facultatif.

Le contrat de l'API (routes, erreurs, table `inferences`) est décrit dans [docs/api.md](docs/api.md). Une documentation interactive est servie sur <http://localhost:8000/docs> quand l'application tourne.

## Prérequis

- Docker, lancé : Docker Desktop sous Windows et macOS, ou Docker Engine 25 et son plugin Compose 2.24 au minimum sous Linux. `docker compose version` affiche la version de Compose.
- Assez de mémoire pour Docker : au moins 6 Go. Mesuré : l'application utilise environ 3,5 Go au repos, dont 2 Go pour MLflow, et 4,2 Go pendant un entraînement.
- Environ 7 Go de disque libres : 2,2 Go d'images, 1 Go de données et de base, environ 2,5 Go de cache de construction, et 0,4 Go pour une seconde copie du fichier Kaggle dans le conteneur du backend.
- Un accès à Internet au premier démarrage : images Docker, paquets Python et npm, puis environ 390 Mo de données Kaggle.
- Git. Sous Windows, toutes les commandes de ce README se lancent dans Git Bash, installé avec [Git for Windows](https://git-scm.com/download/win). Quand une commande s'écrit autrement dans PowerShell, sa variante PowerShell est donnée aussi ; `scripts/reset.sh` demande Git Bash.

Pour travailler sur le code et les notebooks hors de Docker, il faut aussi [uv](https://docs.astral.sh/uv/) (section « Travail en local »). Inutile d'installer Python 3.12 à l'avance : uv le télécharge s'il manque.

## Configuration

Cloner le dépôt, puis créer le fichier des variables de production à partir de `.env.example` :

```bash
git clone https://github.com/PyG4ng/Neuraxion.git
cd Neuraxion
cp .env.example .env.production
```

Ouvrir ensuite `.env.production` dans un éditeur de texte et renseigner les deux valeurs vides obligatoires :

| Variable | Rôle |
|---|---|
| `POSTGRES_PASSWORD` | mot de passe de PostgreSQL |
| `TRAIN_API_KEY` | clé attendue par `POST /train` dans l'en-tête `X-API-Key` |

Il faut des valeurs longues et tirées au hasard, par exemple produites par cette commande, lancée une fois pour chaque variable. Dans bash :

```bash
openssl rand -hex 32
```

Dans PowerShell :

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

Coller chaque valeur juste après le signe `=`, sans guillemets. Docker Compose retirerait les guillemets, mais pas les commandes de `docs/demo.md` qui lisent la clé, et `POST /train` répondrait 403.

Les autres variables ont des valeurs par défaut qui conviennent. `KAGGLE_API_TOKEN` est facultatif (section « Données »).

PostgreSQL enregistre son mot de passe au premier démarrage. Pour changer `POSTGRES_PASSWORD` ensuite, il faut une remise à zéro (section « Remise à zéro ») : sinon MLflow et le backend ne peuvent plus se connecter à la base.

`.env.production` contient des secrets : il est exclu de Git par `.gitignore` et ne doit jamais être versionné.

## Données

Les données viennent du jeu Kaggle [Lending Club](https://www.kaggle.com/datasets/wordsforthewise/lending-club), fichier `accepted_2007_to_2018Q4.csv.gz` (392 582 231 octets). Il n'y a rien à faire à la main : au premier démarrage, le backend télécharge ce fichier sans compte Kaggle, le garde dans le volume Docker `data`, puis le prépare et le charge dans PostgreSQL. Les fichiers de données ne sont jamais versionnés.

Si Kaggle refuse le téléchargement anonyme, le backend s'arrête et ses logs disent quoi faire. Deux solutions, puis relancer `docker compose up --build` :

- renseigner `KAGGLE_API_TOKEN` dans `.env.production`, avec un jeton d'API créé dans les réglages du compte Kaggle ;
- ou télécharger le fichier depuis la page Kaggle et le déposer tel quel, sans le décompresser, dans le dossier `data/raw/` du dépôt : le backend le recopie dans son volume au démarrage.

## Lancement avec Docker Compose

Depuis la racine du dépôt :

```bash
docker compose up --build
```

Le premier démarrage enchaîne plusieurs étapes ; le backend affiche la durée de chacune des siennes. Mesures du 9 décembre 2026, sur un PC Windows 11 avec Docker Desktop (10 processeurs et 16 Go de mémoire pour Docker), sans cache de construction, comme sur une machine neuve. La construction et le téléchargement dépendent aussi du débit de la connexion.

| Étape | Durée mesurée |
|---|---|
| construction des images, la première fois | 2 min 23 s |
| démarrage de PostgreSQL et de MLflow | environ 20 s |
| téléchargement et préparation des données, chargement dans PostgreSQL | 86 à 99 s |
| création du schéma de la base | 1 s au plus |
| premier entraînement, préréglage `default` (ROC-AUC 0,669, version 1 sous `@champion`) | 45 à 50 s |
| total, de `docker compose up --build` à l'application prête | 5 min 7 s (3 min 2 s à 3 min 19 s quand les images sont déjà construites) |

L'application est prête quand le backend affiche `[démarrage] Lancement de l'API sur le port 8000.` puis `Application startup complete.`. Dans un autre terminal, `docker compose ps` montre alors les quatre services `healthy`. L'interface s'ouvre plus tôt, mais affiche « L'API ne répond pas » tant que le backend démarre : il suffit d'attendre, puis de réessayer.

| Service | Adresse, sur la machine locale seulement |
|---|---|
| Interface | <http://localhost:8080> |
| API, documentation interactive | <http://localhost:8000/docs> |
| MLflow | <http://localhost:5050> |
| PostgreSQL | `localhost:5433`, utilisateur et base `neuraxion`, mot de passe de `.env.production` |

Les démarrages suivants prennent environ une minute (67 s mesurées) : les données, la base et les modèles sont gardés dans des volumes Docker, et le backend n'entraîne pas de nouveau modèle si un `@champion` existe déjà.

Pour arrêter l'application : Ctrl+C dans le terminal de `docker compose up`, ou `docker compose down` depuis un autre terminal. Les volumes, donc les données et les modèles, sont gardés. Pour lancer l'application en arrière-plan, `docker compose up --build -d --wait` rend la main quand les quatre services sont prêts ; `docker compose logs -f backend` suit alors le démarrage du backend.

### Port déjà pris

Si un port est déjà utilisé sur la machine, par exemple 5433 par un PostgreSQL installé, `docker compose up` s'arrête avec une erreur qui cite ce port (`ports are not available` ou `address already in use`). Il suffit de choisir un autre port dans un fichier `.env` à la racine du dépôt, que Docker Compose lit tout seul. Par exemple, pour PostgreSQL, dans bash :

```bash
echo "POSTGRES_HOST_PORT=5434" >> .env
```

Dans PowerShell :

```powershell
Add-Content -Path .env -Value "POSTGRES_HOST_PORT=5434"
```

Dans PowerShell, il ne faut pas utiliser `echo … >> .env` : Windows PowerShell écrirait le fichier en UTF-16, et Docker Compose s'arrêterait avec l'erreur `failed to read .env`. Si cela arrive, ouvrir `.env` dans un éditeur de texte et l'enregistrer en UTF-8 (dans le Bloc-notes : « Enregistrer sous », encodage « UTF-8 ») : les autres réglages de ports sont gardés. Une ligne ajoutée par `echo` à un fichier `.env` qui existait déjà reste illisible ; il faut la retaper avant d'enregistrer.

Puis relancer `docker compose up --build`. Les variables disponibles sont `UI_HOST_PORT` (8080 par défaut), `API_HOST_PORT` (8000), `MLFLOW_HOST_PORT` (5050), `POSTGRES_HOST_PORT` (5433) et `JUPYTER_HOST_PORT` (8888). Les adresses ci-dessus changent alors de port. Ce fichier `.env` est distinct de `.env.production` et, comme lui, exclu de Git.

### Jupyter dans Docker (facultatif)

```bash
cp .env.experiment.example .env.experiment
docker compose --profile experiment up jupyter
```

Jupyter répond sur <http://localhost:8888>, avec le jeton `JUPYTER_TOKEN` de `.env.experiment`. Si ce jeton est vide, Jupyter en tire un au hasard et l'affiche dans ses logs.

## Démonstration

Le scénario complet, avec les commandes et les réponses attendues, est dans [docs/demo.md](docs/demo.md). Il prend environ cinq minutes une fois l'application démarrée :

1. `GET /health` montre le modèle servi : `credit-default`, version 1.
2. Une prédiction depuis l'interface, avec l'exemple « Moyen » : risque de défaut faible.
3. La ligne de cette prédiction dans la table `inferences` de PostgreSQL.
4. La version 1 du modèle sous l'alias `@champion` dans MLflow, avec son run.
5. L'entraînement accepté, celui du démarrage : sa ROC-AUC (0,669) atteint le seuil, et il n'y avait pas encore de champion.
6. `POST /train` avec le préréglage `rapide` : au-dessus du seuil, mais moins bon que le champion, le modèle est refusé.
7. `POST /train` avec le préréglage `faible` : sous le seuil, le modèle est refusé ; `@champion` reste sur la version 1 (15 à 20 s mesurées).

## Remise à zéro

`scripts/reset.sh` remet l'application dans l'état d'un premier démarrage. Sous Windows, il se lance depuis Git Bash.

```bash
bash scripts/reset.sh
```

**Attention : la remise à zéro efface des données, sans retour possible.** Le script supprime les volumes Docker du projet, donc toutes les inférences enregistrées, tous les runs et toutes les versions de modèles de MLflow, ainsi que les données téléchargées. Il affiche d'abord la liste des volumes et attend que l'on tape `oui` ; toute autre réponse annule sans rien supprimer. Il relance ensuite l'application, qui télécharge de nouveau les données et entraîne un nouveau premier modèle (3 min 2 s mesurées, images déjà construites). Le dépôt, `.env.production` et le dossier `data/raw/` ne sont pas touchés.

Pour garder les données téléchargées et éviter un nouveau téléchargement (2 min 17 s mesurées) :

```bash
bash scripts/reset.sh --garder-donnees
```

Sans bash, ces deux commandes, dans PowerShell, ont le même effet que `bash scripts/reset.sh`, mais sans demander de confirmation :

```powershell
docker compose --profile experiment down --volumes --remove-orphans
docker compose up --build
```

## Travail en local

On installe l'environnement, puis on lance MLflow local dans un premier terminal et Jupyter dans un second :

```bash
cp .env.experiment.example .env.experiment
uv sync
uv run mlflow server --host 127.0.0.1 --port 5001
uv run --env-file .env.experiment jupyter lab
```

MLflow local utilise le port 5001, car le port par défaut (5000) est pris par AirPlay sur macOS. Le code de `src/` s'importe directement depuis les notebooks, par exemple avec `from src.training import ...`.

Sous Windows sur processeur ARM, `uv sync` échoue, car `psycopg-binary` n'y a pas de paquet précompilé. Un Python x64, émulé par Windows, contourne le problème : `uv sync --python cpython-3.12-windows-x86_64-none`.

## Tests et vérifications

```bash
uv run pytest
```

Les tests de `tests/db` ont besoin d'un vrai PostgreSQL, configuré par les variables `POSTGRES_*` ; sans elles, ils sont sautés et pytest le signale. La commande complète, avec le PostgreSQL de Docker Compose, est dans [docs/api.md](docs/api.md), section « Tests de l'API et de la base (A4) ».

Les tests de l'interface demandent Node 24 :

```bash
cd src/ui
npm ci
npm test
```

Le dépôt ne doit contenir aucun fichier de données ni aucun fichier `.env` réel. La première commande ne doit rien afficher ; la seconde ne doit afficher que `.env.example` et `.env.experiment.example` :

```bash
git ls-files | grep -Ei '\.(csv|parquet)(\.gz)?$'
git ls-files | grep -E '(^|/)\.env'
```

## Structure du dépôt

```text
notebooks/            explorations, comparaisons et conclusions
src/data/             téléchargement, ingestion et lecture des données
src/training/         cleaning, découpage, pipeline et validation
src/registry/         MLflow : suivi des runs, promotion et chargement du modèle actif
src/api/              application FastAPI et schémas
src/db/               accès à PostgreSQL et création du schéma
src/ui/               interface React
tests/                un dossier par partie du code : data, training, registry, api, db, notebooks
contracts/            contrat de données et exemples
config/               protocole d'entraînement (training.yaml)
scripts/              démarrage du backend et de MLflow, remise à zéro
docs/                 documentation, schéma d'architecture et scénario de démonstration
data/                 données locales, exclues de Git
docker-compose.yml    orchestration des services
pyproject.toml        dépendances, avec uv.lock pour les versions exactes
.env.example          variables de production, sans secret
```

## Organisation de l'équipe

| Lot | Rôle |
|---|---|
| P1 | Données et exploration |
| P2 | Pipeline ML |
| P3 | MLflow |
| P4 | API et base |
| P5 | Interface et intégration |

La branche `main` contient l'état livrable, avec un tag par jalon. La branche `dev` sert à l'intégration et reste la branche par défaut pendant le projet. Pour récupérer la version livrée, il faut donc cloner avec `git clone -b main`.

Chaque issue a sa branche (`feat/NN-sujet`, `fix/NN-sujet` ou `docs/NN-sujet`) et sa pull request vers `dev`, avec `Closes #NN` dans la description. Le relecteur du lot approuve, puis la PR est fusionnée par squash. Les messages de commit suivent le format `type(portée): description (#NN)` et sont écrits en français.

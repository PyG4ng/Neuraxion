"""Téléchargement du fichier LendingClub utilisé par le projet."""

import os
import shutil
import tempfile
from pathlib import Path

import kagglehub
import requests
from kagglehub.exceptions import UnauthenticatedError

from src.data.synthetic import REPO_ROOT

DATASET = "wordsforthewise/lending-club/versions/3"
FILENAME = "accepted_2007_to_2018Q4.csv.gz"
EXPECTED_SIZE = 392_582_231

NO_TOKEN = (
    "Kaggle refuse le téléchargement sans jeton. Renseignez KAGGLE_API_TOKEN dans "
    ".env.production (README, section Données) ou déposez accepted_2007_to_2018Q4.csv.gz "
    "dans data/raw/."
)
BAD_TOKEN = "Jeton Kaggle refusé (HTTP 401). Vérifiez KAGGLE_API_TOKEN ou créez un nouveau jeton."
UNREACHABLE = "Kaggle injoignable. Vérifiez la connexion ou déposez le fichier dans data/raw/."


def _planned_message(error: Exception) -> str | None:
    """Distingue les refus d'accès des problèmes de connexion à Kaggle."""
    if isinstance(error, requests.ConnectionError | requests.Timeout):
        return UNREACHABLE
    status = getattr(getattr(error, "response", None), "status_code", None)
    if isinstance(error, UnauthenticatedError) or status in (401, 403):
        return BAD_TOKEN if os.environ.get("KAGGLE_API_TOKEN") else NO_TOKEN
    return None


def download_raw(data_dir: Path | None = None) -> Path:
    """Conserve le fichier existant s'il a la taille attendue."""
    if data_dir is None:
        data_dir = REPO_ROOT / os.environ.get("DATA_DIR", "data")
    raw_dir = data_dir / "raw"
    destination = raw_dir / FILENAME
    if destination.is_file() and destination.stat().st_size == EXPECTED_SIZE:
        print(f"Fichier déjà présent : {destination}")
        return destination

    raw_dir.mkdir(parents=True, exist_ok=True)
    last_error = None
    for path in (FILENAME, f"accepted_2007_to_2018q4.csv/{FILENAME}"):
        try:
            downloaded = Path(kagglehub.dataset_download(DATASET, path=path))
            if downloaded.stat().st_size != EXPECTED_SIZE:
                raise ValueError(f"Taille inattendue pour {downloaded}")
            with tempfile.NamedTemporaryFile(dir=raw_dir, delete=False) as temporary:
                temporary_path = Path(temporary.name)
            try:
                shutil.copyfile(downloaded, temporary_path)
                temporary_path.replace(destination)
            finally:
                temporary_path.unlink(missing_ok=True)
            print(f"Fichier téléchargé : {destination}")
            return destination
        except Exception as error:
            message = _planned_message(error)
            if message:
                raise RuntimeError(message) from error
            last_error = error
    raise RuntimeError(f"Téléchargement impossible : {last_error}") from last_error

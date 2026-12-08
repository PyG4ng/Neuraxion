"""Téléchargement du fichier LendingClub utilisé par le projet."""

import os
import shutil
import tempfile
from pathlib import Path

import kagglehub

DATASET = "wordsforthewise/lending-club/versions/3"
FILENAME = "accepted_2007_to_2018Q4.csv.gz"
EXPECTED_SIZE = 392_582_231


def download_raw(data_dir: Path | None = None) -> Path:
    """Conserve le fichier existant s'il a la taille attendue."""
    data_dir = data_dir or Path(os.environ.get("DATA_DIR", "data"))
    raw_dir = data_dir / "raw"
    destination = raw_dir / FILENAME
    if destination.is_file() and destination.stat().st_size == EXPECTED_SIZE:
        print(f"Fichier déjà présent : {destination}")
        return destination

    raw_dir.mkdir(parents=True, exist_ok=True)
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
        except Exception:
            continue
    raise RuntimeError(
        "Téléchargement impossible. Vérifiez l'accès à Kaggle et, si nécessaire, "
        "renseignez KAGGLE_API_TOKEN."
    )

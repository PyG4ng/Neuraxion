"""Préparation des fichiers de développement et de test."""

import hashlib
import json
import os
import tempfile
from pathlib import Path

import pandas as pd

from src.data.download import download_raw
from src.data.loaders import load_completed_loans
from src.data.synthetic import CONTRACT_PATH, REPO_ROOT


def _identity(path: Path) -> dict:
    stat = path.stat()
    return {"size": stat.st_size, "mtime_ns": stat.st_mtime_ns}


def prepare_parquet(data_dir: Path | None = None) -> tuple[Path, Path]:
    """Construit les deux jeux à partir des prêts terminés du contrat."""
    if data_dir is None:
        data_dir = REPO_ROOT / os.environ.get("DATA_DIR", "data")
    raw = download_raw(data_dir)
    processed = data_dir / "processed"
    processed.mkdir(parents=True, exist_ok=True)
    paths = (processed / "dev.parquet", processed / "test.parquet")
    manifest = processed / "ingestion_manifest.json"
    contract_hash = hashlib.sha256(CONTRACT_PATH.read_bytes()).hexdigest()
    inputs = {"source": _identity(raw), "contract_sha256": contract_hash}
    if manifest.exists() and all(path.is_file() for path in paths):
        try:
            saved = json.loads(manifest.read_text(encoding="utf-8"))
            outputs = {path.name: _identity(path) for path in paths}
            if saved == {"inputs": inputs, "outputs": outputs}:
                print("Fichiers préparés déjà à jour.")
                return paths
        except (OSError, ValueError):
            pass

    loans = load_completed_loans(raw)
    years = loans["issue_d"].dt.year
    development = loans.loc[years < 2015]
    test = loans.loc[years == 2015]
    if development.empty or test.empty:
        raise ValueError("Le fichier ne contient pas les deux périodes attendues.")

    for frame, path in zip((development, test), paths, strict=True):
        if path.exists():
            existing = pd.read_parquet(path)
            if existing.equals(frame.reset_index(drop=True)):
                print(f"Fichier déjà à jour : {path}")
                continue
            raise FileExistsError(f"Le fichier existant diffère du résultat : {path}")
        with tempfile.NamedTemporaryFile(dir=processed, suffix=".parquet", delete=False) as temporary:
            temp_path = Path(temporary.name)
        try:
            frame.reset_index(drop=True).to_parquet(temp_path, index=False)
            temp_path.replace(path)
        finally:
            temp_path.unlink(missing_ok=True)
        print(f"Fichier préparé : {path} ({len(frame)} prêts)")
    metadata = {"inputs": inputs, "outputs": {path.name: _identity(path) for path in paths}}
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=processed, delete=False) as temporary:
        temp_path = Path(temporary.name)
        json.dump(metadata, temporary)
    try:
        temp_path.replace(manifest)
    finally:
        temp_path.unlink(missing_ok=True)
    return paths


def main() -> None:
    from time import perf_counter

    from src.data.database import load_training_frame

    started = perf_counter()
    dev_path, _ = prepare_parquet()
    frame = pd.read_parquet(dev_path)
    inserted = load_training_frame(frame)
    print(f"Prêts chargés dans PostgreSQL : {inserted}")
    print(frame.groupby(frame["issue_d"].dt.year).size().to_string())
    print(f"Durée : {perf_counter() - started:.1f} s")


if __name__ == "__main__":
    main()

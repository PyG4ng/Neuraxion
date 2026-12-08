import pandas as pd
import pytest
import requests
from kagglehub.exceptions import UnauthenticatedError

from src.data import download
from src.data.loaders import load_completed_loans
from src.data.synthetic import read_contract


def test_scope_and_historical_statuses(tmp_path):
    contract = read_contract()
    row = {f["name"]: f["example"] for f in contract["features"]}
    columns = contract["service_columns"]["evaluation"] + contract["forbidden_columns"]["reference"]
    row.update(dict.fromkeys(columns, 1))
    cases = [
        ("Jun-2007", " 36 months", "Does not meet the credit policy. Status:Fully Paid"),
        ("Dec-2014", "36 months", "Does not meet the credit policy. Status:Charged Off"),
        ("Dec-2015", "36 months", "Charged Off"),
        ("May-2007", "36 months", "Fully Paid"),
        ("Jan-2016", "36 months", "Fully Paid"),
        ("Dec-2014", "60 months", "Charged Off"),
        ("Dec-2014", "36 months", "Current"),
        ("invalid", "36 months", "Fully Paid"),
    ]
    path = tmp_path / "loans.csv.gz"
    pd.DataFrame([
        dict(row, issue_d=date, term=term, loan_status=status) for date, term, status in cases
    ]).to_csv(path, index=False)
    loans = load_completed_loans(path)
    assert loans["target"].tolist() == [0, 1, 1]
    assert loans["issue_d"].dt.year.tolist() == [2007, 2014, 2015]


def test_download_reuses_valid_file(tmp_path, monkeypatch):
    raw = tmp_path / "raw"
    raw.mkdir()
    existing = raw / download.FILENAME
    existing.write_bytes(b"donnees")
    monkeypatch.setattr(download, "EXPECTED_SIZE", len(b"donnees"))

    def unexpected_download(*args, **kwargs):
        raise AssertionError("Le fichier existant ne doit pas être téléchargé.")

    monkeypatch.setattr(download.kagglehub, "dataset_download", unexpected_download)
    assert download.download_raw(tmp_path) == existing


def _http_error(status):
    response = requests.Response()
    response.status_code = status
    return requests.HTTPError(response=response)


@pytest.mark.parametrize(
    ("token", "error", "message"),
    [
        ("", UnauthenticatedError(), download.NO_TOKEN),
        ("test-token", UnauthenticatedError(), download.BAD_TOKEN),
        ("", _http_error(403), download.NO_TOKEN),
        ("test-token", _http_error(401), download.BAD_TOKEN),
        ("", requests.ConnectionError(), download.UNREACHABLE),
        ("", requests.Timeout(), download.UNREACHABLE),
    ],
)
def test_download_shows_planned_message(tmp_path, monkeypatch, token, error, message):
    if token:
        monkeypatch.setenv("KAGGLE_API_TOKEN", token)
    else:
        monkeypatch.delenv("KAGGLE_API_TOKEN", raising=False)

    def refuse(*args, **kwargs):
        raise error

    monkeypatch.setattr(download.kagglehub, "dataset_download", refuse)
    with pytest.raises(RuntimeError) as raised:
        download.download_raw(tmp_path)
    assert str(raised.value) == message
    assert raised.value.__cause__ is error


@pytest.mark.parametrize("absolute", [False, True])
def test_data_directory_does_not_depend_on_working_directory(tmp_path, monkeypatch, absolute):
    from src.data import database, ingest

    root = tmp_path / "repo"
    notebooks = root / "notebooks"
    notebooks.mkdir(parents=True)
    data_dir = tmp_path / "external-data" if absolute else root / "data"
    raw = data_dir / "raw"
    raw.mkdir(parents=True)
    cached = raw / download.FILENAME
    cached.write_bytes(b"donnees")
    monkeypatch.chdir(notebooks)
    monkeypatch.setenv("DATA_DIR", str(data_dir) if absolute else "data")
    for module in (database, download, ingest):
        monkeypatch.setattr(module, "REPO_ROOT", root)
    monkeypatch.setattr(download, "EXPECTED_SIZE", cached.stat().st_size)

    def load(path):
        assert path == cached
        return pd.DataFrame({
            "issue_d": pd.to_datetime(["2014-12-01", "2015-01-01"]),
            "target": [0, 1],
        })

    monkeypatch.setattr(ingest, "load_completed_loans", load)
    assert download.download_raw() == cached
    dev, test = ingest.prepare_parquet()
    assert dev.parent == test.parent == data_dir / "processed"
    assert database.read_dev_frame()["target"].tolist() == [0]
    assert pd.read_parquet(test)["target"].tolist() == [1]


def test_download_keeps_existing_file_when_download_fails(tmp_path, monkeypatch):
    raw = tmp_path / "raw"
    raw.mkdir()
    existing = raw / download.FILENAME
    existing.write_bytes(b"ancien")
    invalid = tmp_path / "incomplet.gz"
    invalid.write_bytes(b"nouveau")
    monkeypatch.setattr(download, "EXPECTED_SIZE", 42)
    monkeypatch.setattr(download.kagglehub, "dataset_download", lambda *args, **kwargs: str(invalid))

    with pytest.raises(RuntimeError, match="Téléchargement impossible"):
        download.download_raw(tmp_path)
    assert existing.read_bytes() == b"ancien"


def test_download_uses_nested_path_when_root_path_is_unavailable(tmp_path, monkeypatch):
    source = tmp_path / "source.gz"
    source.write_bytes(b"donnees")
    monkeypatch.setattr(download, "EXPECTED_SIZE", len(b"donnees"))
    calls = []

    def download_file(dataset, *, path):
        calls.append(path)
        if len(calls) == 1:
            raise FileNotFoundError(path)
        return str(source)

    monkeypatch.setattr(download.kagglehub, "dataset_download", download_file)
    destination = download.download_raw(tmp_path / "data")
    assert destination.read_bytes() == b"donnees"
    assert calls == [download.FILENAME, f"accepted_2007_to_2018q4.csv/{download.FILENAME}"]


def test_loader_supports_merged_contract_target_column(tmp_path, monkeypatch):
    contract = read_contract()
    target = contract["target"]
    target["column"] = target.get("column", target.get("name"))
    target.pop("name", None)
    row = {f["name"]: f["example"] for f in contract["features"]}
    columns = contract["service_columns"]["evaluation"] + contract["forbidden_columns"]["reference"]
    row.update(dict.fromkeys(columns, 1))
    path = tmp_path / "loan.csv.gz"
    pd.DataFrame([dict(row, issue_d="Dec-2014", term="36 months", loan_status="Charged Off")]).to_csv(
        path, index=False
    )
    monkeypatch.setattr("src.data.loaders.read_contract", lambda: contract)
    assert load_completed_loans(path)["target"].tolist() == [1]

def test_prepare_parquet_preserves_existing_files(tmp_path, monkeypatch):
    from src.data import ingest

    rows = pd.DataFrame({
        "issue_d": pd.to_datetime(["2014-12-01", "2015-01-01"]),
        "target": [0, 1],
    })
    (tmp_path / "source.gz").write_bytes(b"source")
    monkeypatch.setattr(ingest, "download_raw", lambda _: tmp_path / "source.gz")
    monkeypatch.setattr(ingest, "load_completed_loans", lambda _: rows)
    first, second = ingest.prepare_parquet(tmp_path)
    assert pd.read_parquet(first)["target"].tolist() == [0]
    assert pd.read_parquet(second)["target"].tolist() == [1]
    before = first.stat().st_mtime_ns
    ingest.prepare_parquet(tmp_path)
    assert first.stat().st_mtime_ns == before
    pd.DataFrame({"unexpected": [1]}).to_parquet(first)
    with pytest.raises(FileExistsError):
        ingest.prepare_parquet(tmp_path)

def test_database_rejects_test_year_before_connecting(monkeypatch):
    from src.data import database

    def unexpected_connection():
        raise AssertionError("La connexion ne doit pas être ouverte.")

    monkeypatch.setattr(database, "connect", unexpected_connection)
    frame = pd.DataFrame({"issue_d": pd.to_datetime(["2015-01-01"])})
    with pytest.raises(ValueError, match="avant 2015"):
        database.load_training_frame(frame)


def test_database_rejects_different_count_before_copy(monkeypatch):
    from src.data import database

    class Result:
        def fetchone(self):
            return 2, pd.Timestamp("2014-12-01")

    class Connection:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, query, params=None):
            return Result()

    monkeypatch.setattr(database, "connect", Connection)
    frame = pd.DataFrame({"issue_d": pd.to_datetime(["2014-12-01"])})
    with pytest.raises(ValueError, match="nombre de lignes différent"):
        database.load_training_frame(frame)

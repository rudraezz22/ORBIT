import os
from pathlib import Path

from knowledge_store import DATABASE_PATH
import storage_paths
from storage_paths import APPLICATION_DATABASE_PATH


def test_backend_database_path_is_the_project_canonical_path():
    project_root = Path(__file__).resolve().parents[1]
    expected = project_root / "data" / "database" / "cognee.db"

    assert APPLICATION_DATABASE_PATH == expected
    assert DATABASE_PATH == expected
    assert APPLICATION_DATABASE_PATH.is_absolute()


def test_backend_configures_absolute_shared_database_path(monkeypatch):
    monkeypatch.delenv("APP_DATABASE_PATH", raising=False)
    storage_paths.configure_storage_environment()

    assert Path(os.environ["APP_DATABASE_PATH"]) == APPLICATION_DATABASE_PATH
    assert Path(os.environ["APP_DATABASE_PATH"]).is_absolute()


def test_duplicate_retry_keeps_first_original_artifact(monkeypatch, tmp_path, caplog):
    originals = tmp_path / "documents" / "originals"
    processed = tmp_path / "documents" / "processed"
    monkeypatch.setattr(storage_paths, "ORIGINALS_ROOT", originals)
    monkeypatch.setattr(storage_paths, "PROCESSED_ROOT", processed)
    document_id = "12345678-1234-5678-1234-567812345678"

    first_original, _ = storage_paths.persist_document_artifacts(
        document_id,
        "notes.pdf",
        b"first source file",
        "same extracted text",
    )
    retry_original, _ = storage_paths.persist_document_artifacts(
        document_id,
        "notes.docx",
        b"retry source file",
        "same extracted text",
    )

    assert retry_original == first_original
    assert first_original.read_bytes() == b"first source file"
    assert list(originals.iterdir()) == [first_original]
    assert "preserving the first original artifact" in caplog.text


def test_write_immutable_falls_back_when_hardlink_is_unsupported(monkeypatch, tmp_path):
    originals = tmp_path / "documents" / "originals"
    processed = tmp_path / "documents" / "processed"
    monkeypatch.setattr(storage_paths, "ORIGINALS_ROOT", originals)
    monkeypatch.setattr(storage_paths, "PROCESSED_ROOT", processed)

    def fail_link(_source, _destination):
        raise OSError(1, "hardlink is not supported")

    monkeypatch.setattr(os, "link", fail_link)
    document_id = "12345678-1234-5678-1234-567812345679"
    original_path, processed_path = storage_paths.persist_document_artifacts(
        document_id,
        "notes.txt",
        b"original bytes",
        "processed text",
    )

    assert original_path.read_bytes() == b"original bytes"
    assert processed_path.read_text(encoding="utf-8") == "processed text"
    assert list(originals.glob("*.tmp")) == []


import logging
import os
import tempfile
import uuid
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parent
DATA_ROOT = PROJECT_ROOT / "data"
DOCUMENTS_ROOT = DATA_ROOT / "documents"
ORIGINALS_ROOT = DOCUMENTS_ROOT / "originals"
PROCESSED_ROOT = DOCUMENTS_ROOT / "processed"
COGNEE_ROOT = DATA_ROOT / "cognee"
COGNEE_SYSTEM_ROOT = COGNEE_ROOT / "system"
COGNEE_STORAGE_ROOT = COGNEE_ROOT / "storage"
DATABASE_ROOT = DATA_ROOT / "database"
APPLICATION_DATABASE_PATH = DATABASE_ROOT / "cognee.db"
MODELS_ROOT = DATA_ROOT / "models"
FASTEMBED_CACHE_ROOT = MODELS_ROOT / "fastembed"
CACHE_ROOT = DATA_ROOT / "cache"
LOGS_ROOT = DATA_ROOT / "logs"
BACKUPS_ROOT = DATA_ROOT / "backups"
MIGRATION_MARKER_PATH = DATABASE_ROOT / "storage-migration-v1.json"
_logger = logging.getLogger("cognee-chat.storage")

_DATA_DIRECTORIES = (
    ORIGINALS_ROOT,
    PROCESSED_ROOT,
    COGNEE_SYSTEM_ROOT,
    COGNEE_STORAGE_ROOT,
    DATABASE_ROOT,
    FASTEMBED_CACHE_ROOT,
    CACHE_ROOT,
    LOGS_ROOT,
    BACKUPS_ROOT,
)


def configure_storage_environment() -> None:
    os.environ["APP_DATABASE_PATH"] = str(APPLICATION_DATABASE_PATH)
    os.environ["SYSTEM_ROOT_DIRECTORY"] = str(COGNEE_SYSTEM_ROOT)
    os.environ["DATA_ROOT_DIRECTORY"] = str(COGNEE_STORAGE_ROOT)
    os.environ["CACHE_ROOT_DIRECTORY"] = str(CACHE_ROOT)
    os.environ["COGNEE_LOGS_DIR"] = str(LOGS_ROOT)
    os.environ["FASTEMBED_CACHE_PATH"] = str(FASTEMBED_CACHE_ROOT)
    os.environ["CACHING"] = "false"
    os.environ["ENABLE_BACKEND_ACCESS_CONTROL"] = "false"


def ensure_data_directories() -> None:
    for directory in _DATA_DIRECTORIES:
        directory.mkdir(parents=True, exist_ok=True)


def persist_document_artifacts(
    document_id: str,
    filename: str,
    original_content: bytes,
    processed_text: str,
) -> tuple[Path, Path]:
    document_uuid = uuid.UUID(document_id)
    suffix = Path(filename).suffix.lower()
    if suffix not in {".txt", ".md", ".pdf", ".docx"}:
        suffix = ".txt"

    original_path = ORIGINALS_ROOT / f"{document_uuid}{suffix}"
    processed_path = PROCESSED_ROOT / f"{document_uuid}.txt"
    ORIGINALS_ROOT.mkdir(parents=True, exist_ok=True)
    existing_originals = list(ORIGINALS_ROOT.glob(f"{document_uuid}.*"))
    if len(existing_originals) > 1:
        raise RuntimeError(f"Multiple original artifacts exist for document {document_uuid}.")
    if existing_originals:
        original_path = existing_originals[0]
        if original_path.is_symlink() or not original_path.is_file():
            raise RuntimeError(f"Existing original artifact is not a file: {original_path}")
        if original_path.read_bytes() != original_content:
            _logger.warning(
                "preserving the first original artifact for deduplicated document %s",
                document_uuid,
            )
    else:
        _write_immutable(original_path, original_content)
    _write_immutable(processed_path, processed_text.encode("utf-8"))
    return original_path, processed_path


def _write_immutable(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if path.is_file() and path.read_bytes() == content:
            return
        raise FileExistsError(f"Existing document artifact does not match: {path}")

    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=path.parent,
    )
    temporary_path = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "wb") as temporary_file:
            temporary_file.write(content)
            temporary_file.flush()
            os.fsync(temporary_file.fileno())
        try:
            os.link(temporary_path, path)
        except FileExistsError:
            if not path.is_file() or path.read_bytes() != content:
                raise FileExistsError(f"Existing document artifact does not match: {path}")
        except OSError:
            os.replace(temporary_path, path)
            return
    finally:
        temporary_path.unlink(missing_ok=True)

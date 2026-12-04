import ctypes
import hashlib
import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Optional


PROJECT_ROOT = Path(__file__).resolve().parent
DATABASE_PATH = Path(
    os.getenv("APP_DATABASE_PATH", str(PROJECT_ROOT / "data" / "database" / "cognee.db"))
)
LEGACY_REGISTRY_PATH = PROJECT_ROOT / ".data_storage" / "documents.json"


class KnowledgeStore:
    def __init__(
        self,
        database_path: Path | str = DATABASE_PATH,
        legacy_registry_path: Path | str = LEGACY_REGISTRY_PATH,
    ):
        self.database_path = Path(database_path)
        self.legacy_registry_path = Path(legacy_registry_path)

    def _connect(self):
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.database_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA foreign_keys = ON")
        self._initialize(connection)
        return connection

    def _initialize(self, connection: sqlite3.Connection) -> None:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                content_type TEXT NOT NULL,
                content_hash TEXT NOT NULL UNIQUE,
                status TEXT NOT NULL,
                chunk_count INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                error TEXT,
                cognee_data_ids TEXT NOT NULL DEFAULT '[]',
                processing_pid INTEGER
            );
            CREATE TABLE IF NOT EXISTS document_chunks (
                document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                chunk_index INTEGER NOT NULL,
                page_number INTEGER,
                PRIMARY KEY (document_id, chunk_index)
            );
            CREATE TABLE IF NOT EXISTS knowledge_store_migrations (
                name TEXT PRIMARY KEY,
                completed_at INTEGER NOT NULL
            );
            """
        )
        columns = {
            row["name"]
            for row in connection.execute("PRAGMA table_info(documents)").fetchall()
        }
        if "cognee_data_ids" not in columns:
            connection.execute(
                "ALTER TABLE documents ADD COLUMN cognee_data_ids TEXT NOT NULL DEFAULT '[]'"
            )
        if "processing_pid" not in columns:
            connection.execute(
                "ALTER TABLE documents ADD COLUMN processing_pid INTEGER"
            )
        self._migrate_legacy_registry(connection)

    def _migrate_legacy_registry(self, connection: sqlite3.Connection) -> None:
        migration = connection.execute(
            "SELECT 1 FROM knowledge_store_migrations WHERE name = ?",
            ("documents-json-v1",),
        ).fetchone()
        if migration or not self.legacy_registry_path.exists():
            return

        try:
            with self.legacy_registry_path.open("r", encoding="utf-8") as registry:
                records = json.load(registry)
        except (OSError, json.JSONDecodeError):
            return

        if not isinstance(records, list):
            return

        now = int(time.time() * 1000)
        with connection:
            for record in records:
                if not isinstance(record, dict) or not record.get("id"):
                    continue
                connection.execute(
                    """
                    INSERT OR IGNORE INTO documents
                        (id, filename, content_type, content_hash, status, chunk_count, created_at, error)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(record["id"]),
                        str(record.get("filename") or "legacy document"),
                        str(record.get("content_type") or "application/octet-stream"),
                        f"legacy:{record['id']}",
                        str(record.get("status") or "ingested"),
                        int(record.get("chunk_count") or 0),
                        now,
                        record.get("error"),
                    ),
                )
            connection.execute(
                "INSERT INTO knowledge_store_migrations (name, completed_at) VALUES (?, ?)",
                ("documents-json-v1", now),
            )

    @staticmethod
    def _document(row: sqlite3.Row) -> dict:
        return {
            "id": row["id"],
            "filename": row["filename"],
            "content_type": row["content_type"],
            "status": row["status"],
            "chunk_count": row["chunk_count"],
            "created_at": row["created_at"],
            "error": row["error"],
            "cognee_data_ids": json.loads(row["cognee_data_ids"] or "[]"),
            "processing_pid": row["processing_pid"],
        }

    @staticmethod
    def _process_is_running(process_id: Optional[int]) -> bool:
        if process_id is None:
            return False
        try:
            process_id = int(process_id)
        except (OverflowError, TypeError, ValueError):
            return False
        if process_id <= 0:
            return False
        if os.name == "nt":
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            open_process = kernel32.OpenProcess
            open_process.argtypes = (
                ctypes.c_ulong,
                ctypes.c_int,
                ctypes.c_ulong,
            )
            open_process.restype = ctypes.c_void_p
            handle = open_process(0x1000, False, process_id)
            if not handle:
                error = ctypes.get_last_error()
                if error == 5:
                    return True
                if error == 87:
                    return False
                raise OSError(error, ctypes.FormatError(error))

            close_handle = kernel32.CloseHandle
            close_handle.argtypes = (ctypes.c_void_p,)
            close_handle.restype = ctypes.c_int
            if not close_handle(handle):
                error = ctypes.get_last_error()
                raise OSError(error, ctypes.FormatError(error))
            return True
        try:
            os.kill(process_id, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        except OSError:
            return False
        return True

    @staticmethod
    def content_hash(content: bytes) -> str:
        return hashlib.sha256(content).hexdigest()

    def register_document(
        self,
        document_id: str,
        filename: str,
        content_type: Optional[str],
        content: bytes,
        chunks: list[dict],
    ) -> tuple[dict, bool]:
        content_hash = self.content_hash(content)
        with self._connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            existing = connection.execute(
                "SELECT * FROM documents WHERE content_hash = ?",
                (content_hash,),
            ).fetchone()
            if existing:
                if existing["status"] == "ingested" or (
                    existing["status"] == "processing"
                    and self._process_is_running(existing["processing_pid"])
                ):
                    return self._document(existing), False

                connection.execute(
                    """
                    UPDATE documents
                    SET filename = ?, content_type = ?, status = 'processing',
                        chunk_count = ?, error = NULL, processing_pid = ?
                    WHERE id = ?
                    """,
                    (
                        filename,
                        content_type or "application/octet-stream",
                        len(chunks),
                        os.getpid(),
                        existing["id"],
                    ),
                )
                connection.execute(
                    "DELETE FROM document_chunks WHERE document_id = ?",
                    (existing["id"],),
                )
                connection.executemany(
                    """
                    INSERT INTO document_chunks (document_id, chunk_index, page_number)
                    VALUES (?, ?, ?)
                    """,
                    [
                        (existing["id"], int(chunk["chunk"]), chunk.get("page"))
                        for chunk in chunks
                    ],
                )
                row = connection.execute(
                    "SELECT * FROM documents WHERE id = ?", (existing["id"],)
                ).fetchone()
                return self._document(row), True

            now = int(time.time() * 1000)
            connection.execute(
                """
                INSERT INTO documents
                    (id, filename, content_type, content_hash, status, chunk_count, created_at, processing_pid)
                VALUES (?, ?, ?, ?, 'processing', ?, ?, ?)
                """,
                (
                    document_id,
                    filename,
                    content_type or "application/octet-stream",
                    content_hash,
                    len(chunks),
                    now,
                    os.getpid(),
                ),
            )
            connection.executemany(
                """
                INSERT INTO document_chunks (document_id, chunk_index, page_number)
                VALUES (?, ?, ?)
                """,
                [
                    (document_id, int(chunk["chunk"]), chunk.get("page"))
                    for chunk in chunks
                ],
            )
            row = connection.execute(
                "SELECT * FROM documents WHERE id = ?", (document_id,)
            ).fetchone()
            return self._document(row), True

    def update_status(
        self,
        document_id: str,
        status: str,
        error: Optional[str] = None,
        cognee_data_ids: Optional[list[str]] = None,
    ) -> None:
        with self._connect() as connection:
            if cognee_data_ids is None:
                connection.execute(
                    """
                    UPDATE documents
                    SET status = ?, error = ?, processing_pid = ?
                    WHERE id = ?
                    """,
                    (
                        status,
                        error,
                        os.getpid() if status == "processing" else None,
                        document_id,
                    ),
                )
            else:
                connection.execute(
                    """
                    UPDATE documents
                    SET status = ?, error = ?, cognee_data_ids = ?, processing_pid = ?
                    WHERE id = ?
                    """,
                    (
                        status,
                        error,
                        json.dumps(cognee_data_ids),
                        os.getpid() if status == "processing" else None,
                        document_id,
                    ),
                )

    def get_document(self, document_id: str) -> Optional[dict]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM documents WHERE id = ?", (document_id,)
            ).fetchone()
            return self._document(row) if row else None

    def get_document_by_cognee_data_id(self, data_id: str) -> Optional[dict]:
        with self._connect() as connection:
            row = connection.execute(
                """
                SELECT d.*
                FROM documents d, json_each(d.cognee_data_ids) AS data_ids
                WHERE data_ids.value = ?
                LIMIT 1
                """,
                (data_id,),
            ).fetchone()
            return self._document(row) if row else None

    def get_document_by_hash(self, content: bytes) -> Optional[dict]:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT * FROM documents WHERE content_hash = ?",
                (self.content_hash(content),),
            ).fetchone()
            return self._document(row) if row else None

    def get_chunk_reference(self, document_id: str, chunk_index: int) -> Optional[dict]:
        with self._connect() as connection:
            row = connection.execute(
                """
                SELECT d.filename, c.page_number, c.chunk_index
                FROM documents d
                JOIN document_chunks c ON c.document_id = d.id
                WHERE d.id = ? AND c.chunk_index = ?
                """,
                (document_id, chunk_index),
            ).fetchone()
            return dict(row) if row else None

    def list_documents(self) -> list[dict]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT * FROM documents ORDER BY created_at DESC"
            ).fetchall()
            return [self._document(row) for row in rows]

    def recover_orphaned_processing_documents(self) -> int:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id, processing_pid FROM documents WHERE status = 'processing'"
            ).fetchall()
            orphaned_ids = [
                row["id"]
                for row in rows
                if not self._process_is_running(row["processing_pid"])
            ]
            if not orphaned_ids:
                return 0
            connection.executemany(
                """
                UPDATE documents
                SET status = 'failed',
                    error = 'Ingestion was interrupted before completion. Retry the upload.',
                    processing_pid = NULL
                WHERE id = ? AND status = 'processing'
                """,
                [(document_id,) for document_id in orphaned_ids],
            )
            return len(orphaned_ids)

    def delete_document(self, document_id: str) -> bool:
        with self._connect() as connection:
            connection.execute("PRAGMA foreign_keys = ON")
            result = connection.execute(
                "DELETE FROM documents WHERE id = ?", (document_id,)
            )
            return result.rowcount > 0

    def clear_documents(self) -> int:
        with self._connect() as connection:
            connection.execute("PRAGMA foreign_keys = ON")
            result = connection.execute("DELETE FROM documents")
            return result.rowcount

    def clear_all(self) -> None:
        with self._connect() as connection:
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("DELETE FROM documents")
            sessions_exist = connection.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'"
            ).fetchone()
            if sessions_exist:
                connection.execute("DELETE FROM sessions")


knowledge_store = KnowledgeStore()

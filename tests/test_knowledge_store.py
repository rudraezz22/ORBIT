import os
import sqlite3

from knowledge_store import KnowledgeStore


def test_process_liveness_check_does_not_signal_running_process():
    assert KnowledgeStore._process_is_running(os.getpid()) is True
    assert KnowledgeStore._process_is_running(2147483647) is False


def test_document_and_chat_records_persist_after_store_reopen(tmp_path):
    database_path = tmp_path / "database" / "app.sqlite"
    first_store = KnowledgeStore(database_path, tmp_path / "missing.json")
    document, created = first_store.register_document(
        "stable-document-id",
        "notes.txt",
        "text/plain",
        b"persistent knowledge",
        [{"chunk": 1, "page": None}],
    )
    assert created is True
    first_store.update_status(
        document["id"],
        "ingested",
        cognee_data_ids=["stable-cognee-id"],
    )
    with sqlite3.connect(database_path) as connection:
        connection.execute(
            """
            CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                messages TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        connection.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, ?)",
            ("session-id", "Saved chat", '[{"role":"user","content":"hello"}]', 10, 20),
        )

    reopened_store = KnowledgeStore(database_path, tmp_path / "missing.json")
    persisted_document = reopened_store.get_document("stable-document-id")
    with sqlite3.connect(database_path) as connection:
        persisted_session = connection.execute(
            "SELECT name, messages FROM sessions WHERE id = ?",
            ("session-id",),
        ).fetchone()

    assert persisted_document["status"] == "ingested"
    assert persisted_document["cognee_data_ids"] == ["stable-cognee-id"]
    assert persisted_document["processing_pid"] is None
    assert persisted_session == (
        "Saved chat",
        '[{"role":"user","content":"hello"}]',
    )


def test_active_ingestion_is_not_claimed_twice_and_orphan_can_retry(
    tmp_path,
    monkeypatch,
):
    store = KnowledgeStore(tmp_path / "database.sqlite", tmp_path / "missing.json")
    first, created = store.register_document(
        "first-id",
        "notes.txt",
        "text/plain",
        b"retryable content",
        [{"chunk": 1, "page": None}],
    )
    active, active_created = store.register_document(
        "second-id",
        "renamed.txt",
        "text/plain",
        b"retryable content",
        [{"chunk": 1, "page": None}],
    )

    assert created is True
    assert active_created is False
    assert active["id"] == first["id"]
    assert active["status"] == "processing"

    with sqlite3.connect(store.database_path) as connection:
        connection.execute(
            "UPDATE documents SET status = 'processing', processing_pid = ? WHERE id = ?",
            (2147483647, first["id"]),
        )
    monkeypatch.setattr(
        store,
        "_process_is_running",
        lambda process_id: False,
    )
    retry, retry_created = store.register_document(
        "third-id",
        "notes.txt",
        "text/plain",
        b"retryable content",
        [{"chunk": 1, "page": 2}],
    )

    assert retry_created is True
    assert retry["id"] == first["id"]
    assert retry["status"] == "processing"
    assert store.get_chunk_reference(first["id"], 1)["page_number"] == 2

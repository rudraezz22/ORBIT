import gc
import sqlite3
from pathlib import Path

import kuzu
import lancedb
import pytest

from storage_migration import (
    assert_legacy_data_migrated,
    create_timestamped_backup,
    migrate_from_backup,
    restore_backup,
    verify_backup,
)


def _create_database(path: Path, table_name: str, value: str) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path)
    connection.execute("PRAGMA journal_mode = WAL")
    connection.execute("PRAGMA wal_autocheckpoint = 0")
    connection.execute(f"CREATE TABLE {table_name} (value TEXT)")
    connection.execute(f"INSERT INTO {table_name} VALUES (?)", (value,))
    connection.commit()
    return connection


def test_backup_migration_and_restore_preserve_legacy_stores(tmp_path):
    project = tmp_path / "project"
    system = project / ".cognee_system"
    databases = system / "databases"
    databases.mkdir(parents=True)
    kuzu_path = databases / "cognee_graph_kuzu"
    kuzu_database = kuzu.Database(str(kuzu_path))
    kuzu_connection = kuzu.Connection(kuzu_database)
    kuzu_connection.execute("CREATE NODE TABLE Node(id INT64, PRIMARY KEY(id))")
    kuzu_connection.execute("CREATE (node:Node {id: 1})")
    kuzu_connection.close()
    kuzu_database.close()

    lancedb_path = databases / "cognee.lancedb"
    vector_database = lancedb.connect(str(lancedb_path))
    vector_database.create_table(
        "chunks",
        [{"vector": [1.0, 0.0], "text": "persistent vector"}],
    )
    del vector_database
    gc.collect()
    (databases / "cognee_graph_ladybug").write_bytes(b"ladybug database")
    storage = project / ".data_storage"
    storage.mkdir()
    (storage / "processed.txt").write_text("extracted text", encoding="utf-8")
    app_db = project / "app" / "data" / "cognee.db"

    cognee_connection = _create_database(
        databases / "cognee_db",
        "cognee_records",
        "graph metadata",
    )
    app_connection = _create_database(app_db, "sessions", "saved conversation")
    external = {
        "fastembed_cache": tmp_path / "fastembed_cache",
        "cognee_logs": tmp_path / "cognee_logs",
    }
    for path in external.values():
        path.mkdir()
    (external["fastembed_cache"] / "model.bin").write_bytes(b"model")
    (external["cognee_logs"] / "cognee.log").write_text("prior log", encoding="utf-8")

    backup = create_timestamped_backup(
        project,
        project / "data",
        external,
        timestamp="test-backup",
    )
    manifest = verify_backup(backup)
    assert manifest["databases"]["application"]["source_summary"]["row_counts"] == {
        "sessions": 1
    }
    cognee_connection.close()
    app_connection.close()

    marker = migrate_from_backup(backup, project, external)
    data = project / "data"
    assert marker.is_file()
    migrated_kuzu = data / "cognee" / "system" / "databases" / "cognee_graph_kuzu"
    graph_database = kuzu.Database(str(migrated_kuzu), read_only=True)
    graph_connection = kuzu.Connection(graph_database)
    graph_count = graph_connection.execute(
        "MATCH (node:Node) RETURN count(node)"
    ).get_next()[0]
    graph_connection.close()
    graph_database.close()
    assert graph_count == 1
    assert (data / "cognee" / "system" / "databases" / "cognee_graph_ladybug").read_bytes() == b"ladybug database"
    migrated_vectors = lancedb.connect(
        str(data / "cognee" / "system" / "databases" / "cognee.lancedb")
    )
    vector_hits = migrated_vectors.open_table("chunks").search([1.0, 0.0]).limit(1).to_list()
    assert vector_hits[0]["text"] == "persistent vector"
    assert (data / "cognee" / "storage" / "processed.txt").read_text(encoding="utf-8") == "extracted text"
    assert (data / "models" / "fastembed" / "model.bin").read_bytes() == b"model"
    assert (data / "database" / "cognee.db").is_file()
    assert kuzu_path.is_file()
    assert (project / ".data_storage" / "processed.txt").is_file()
    assert app_db.is_file()

    restored = restore_backup(backup, tmp_path / "restored")
    restored_graph = kuzu.Database(
        str(restored / ".cognee_system" / "databases" / "cognee_graph_kuzu"),
        read_only=True,
    )
    restored_graph_connection = kuzu.Connection(restored_graph)
    restored_count = restored_graph_connection.execute(
        "MATCH (node:Node) RETURN count(node)"
    ).get_next()[0]
    restored_graph_connection.close()
    restored_graph.close()
    assert restored_count == 1
    restored_vectors = lancedb.connect(
        str(restored / ".cognee_system" / "databases" / "cognee.lancedb")
    )
    restored_hits = (
        restored_vectors.open_table("chunks").search([1.0, 0.0]).limit(1).to_list()
    )
    assert restored_hits[0]["text"] == "persistent vector"
    del migrated_vectors, restored_vectors
    gc.collect()
    assert (restored / ".data_storage" / "processed.txt").read_text(encoding="utf-8") == "extracted text"
    assert (restored / "app" / "data" / "cognee.db").is_file()


def test_startup_guard_does_not_change_legacy_data(tmp_path):
    project = tmp_path / "project"
    graph_file = project / ".cognee_system" / "databases" / "cognee_graph_kuzu"
    graph_file.parent.mkdir(parents=True)
    graph_file.write_bytes(b"preserve me")

    with pytest.raises(RuntimeError, match="has not been migrated"):
        assert_legacy_data_migrated(project)
    assert graph_file.read_bytes() == b"preserve me"

    marker = project / "data" / "database" / "storage-migration-v1.json"
    marker.parent.mkdir(parents=True)
    marker.write_text("{}", encoding="utf-8")
    assert_legacy_data_migrated(project)
    assert graph_file.read_bytes() == b"preserve me"

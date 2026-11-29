import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Iterable

from storage_paths import (
    DATA_ROOT,
    MIGRATION_MARKER_PATH,
    PROJECT_ROOT,
)


_SQLITE_SNAPSHOT_NAME = "cognee_db"
_SQLITE_SIDECARS = {
    _SQLITE_SNAPSHOT_NAME,
    f"{_SQLITE_SNAPSHOT_NAME}-journal",
    f"{_SQLITE_SNAPSHOT_NAME}-shm",
    f"{_SQLITE_SNAPSHOT_NAME}-wal",
}


def _external_sources() -> dict[str, Path]:
    fastembed_path = Path(
        os.environ.get(
            "FASTEMBED_CACHE_PATH",
            str(Path(tempfile.gettempdir()) / "fastembed_cache"),
        )
    )
    logs_path = Path(
        os.environ.get(
            "COGNEE_LOGS_DIR",
            str(Path.home() / ".cognee" / "logs"),
        )
    )
    return {
        "fastembed_cache": fastembed_path,
        "cognee_logs": logs_path,
    }


def _cognee_database_path(project_root: Path) -> Path:
    return project_root / ".cognee_system" / "databases" / _SQLITE_SNAPSHOT_NAME


def _sqlite_uri(path: Path) -> str:
    return f"file:{path.resolve().as_posix()}?mode=ro"


def _sqlite_summary(path: Path) -> dict:
    connection = sqlite3.connect(_sqlite_uri(path), uri=True, timeout=30)
    try:
        integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
        if integrity != "ok":
            raise RuntimeError(f"SQLite integrity check failed for {path}: {integrity}")
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
            )
        ]
        row_counts = {}
        for table in tables:
            escaped = table.replace('"', '""')
            row_counts[table] = connection.execute(
                f'SELECT COUNT(*) FROM "{escaped}"'
            ).fetchone()[0]
        return {"tables": tables, "row_counts": row_counts}
    finally:
        connection.close()


def _sqlite_backup(source: Path, destination: Path) -> dict:
    if destination.exists():
        raise FileExistsError(f"Refusing to overwrite SQLite backup: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    source_connection = sqlite3.connect(_sqlite_uri(source), uri=True, timeout=30)
    destination_connection = sqlite3.connect(destination)
    try:
        source_connection.backup(destination_connection)
        destination_connection.commit()
    finally:
        destination_connection.close()
        source_connection.close()

    source_summary = _sqlite_summary(source)
    destination_summary = _sqlite_summary(destination)
    if source_summary != destination_summary:
        raise RuntimeError(f"SQLite backup verification failed for {source}")
    return {
        "source": str(source),
        "backup_relative": str(destination),
        "source_summary": source_summary,
        "backup_sha256": _file_hash(destination),
        "backup_size": destination.stat().st_size,
    }


def _file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _tree_hashes(root: Path, excluded_relative_paths: Iterable[str] = ()) -> dict[str, str]:
    excluded = set(excluded_relative_paths)
    hashes = {}
    if not root.exists():
        return hashes
    for path in root.rglob("*"):
        relative = path.relative_to(root).as_posix()
        if relative in excluded:
            continue
        if path.is_symlink():
            raise RuntimeError(f"Storage migration does not follow symlinks: {path}")
        if path.is_file():
            hashes[relative] = _file_hash(path)
    return hashes


def _copy_tree(
    source: Path,
    destination: Path,
    excluded_relative_paths: Iterable[str] = (),
) -> dict[str, str]:
    if not source.is_dir():
        raise FileNotFoundError(f"Storage directory is missing: {source}")
    if destination.exists():
        raise FileExistsError(f"Refusing to overwrite storage directory: {destination}")

    excluded = set(excluded_relative_paths)
    expected_hashes = _tree_hashes(source, excluded)
    destination.mkdir(parents=True, exist_ok=False)
    for path in source.rglob("*"):
        relative = path.relative_to(source)
        relative_text = relative.as_posix()
        if relative_text in excluded:
            continue
        if any(
            relative_text.startswith(excluded_path.rstrip("/") + "/")
            for excluded_path in excluded
        ):
            continue
        target = destination / relative
        if path.is_symlink():
            raise RuntimeError(f"Storage migration does not follow symlinks: {path}")
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        elif path.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)

    copied_hashes = _tree_hashes(destination)
    if expected_hashes != copied_hashes:
        raise RuntimeError(f"Directory copy verification failed for {source}")
    return copied_hashes


def _backup_layout(backup_root: Path) -> dict[str, Path]:
    sources = backup_root / "sources"
    return {
        "cognee_system": sources / "project" / ".cognee_system",
        "cognee_storage": sources / "project" / ".data_storage",
        "application_database": sources / "project" / "app" / "data" / "cognee.db",
        "fastembed_cache": sources / "external" / "fastembed_cache",
        "cognee_logs": sources / "external" / "cognee_logs",
    }


def create_timestamped_backup(
    project_root: Path = PROJECT_ROOT,
    data_root: Path = DATA_ROOT,
    external_sources: dict[str, Path] | None = None,
    timestamp: str | None = None,
) -> Path:
    project_root = Path(project_root).resolve()
    data_root = Path(data_root).resolve()
    backup_root = data_root / "backups" / (
        timestamp or datetime.now().astimezone().strftime("%Y%m%dT%H%M%S%f%z")
    )
    backup_root.mkdir(parents=True, exist_ok=False)
    layout = _backup_layout(backup_root)
    external = external_sources or _external_sources()
    manifest = {
        "version": 1,
        "created_at": datetime.now().astimezone().isoformat(),
        "project_root": str(project_root),
        "backup_root": str(backup_root),
        "trees": {},
        "databases": {},
    }

    cognee_system_source = project_root / ".cognee_system"
    cognee_database_source = _cognee_database_path(project_root)
    if cognee_system_source.is_dir():
        excluded = {
            f"databases/{name}"
            for name in _SQLITE_SIDECARS
        }
        manifest["trees"]["cognee_system"] = {
            "source": str(cognee_system_source),
            "backup_relative": str(layout["cognee_system"].relative_to(backup_root)),
            "excluded": sorted(excluded),
            "sha256": _copy_tree(
                cognee_system_source,
                layout["cognee_system"],
                excluded,
            ),
        }
    else:
        manifest["trees"]["cognee_system"] = {"source": str(cognee_system_source), "missing": True}

    if cognee_database_source.is_file():
        target = layout["cognee_system"] / "databases" / _SQLITE_SNAPSHOT_NAME
        manifest["databases"]["cognee_relational"] = _sqlite_backup(cognee_database_source, target)
        manifest["databases"]["cognee_relational"]["backup_relative"] = str(
            target.relative_to(backup_root)
        )
    else:
        manifest["databases"]["cognee_relational"] = {
            "source": str(cognee_database_source),
            "missing": True,
        }

    project_trees = (
        ("cognee_storage", project_root / ".data_storage", layout["cognee_storage"]),
    )
    for name, source, destination in project_trees:
        if source.is_dir():
            manifest["trees"][name] = {
                "source": str(source),
                "backup_relative": str(destination.relative_to(backup_root)),
                "sha256": _copy_tree(source, destination),
            }
        else:
            manifest["trees"][name] = {"source": str(source), "missing": True}

    app_database_source = project_root / "app" / "data" / "cognee.db"
    if app_database_source.is_file():
        manifest["databases"]["application"] = _sqlite_backup(
            app_database_source,
            layout["application_database"],
        )
        manifest["databases"]["application"]["backup_relative"] = str(
            layout["application_database"].relative_to(backup_root)
        )
    else:
        manifest["databases"]["application"] = {
            "source": str(app_database_source),
            "missing": True,
        }

    for name in ("fastembed_cache", "cognee_logs"):
        source = Path(external.get(name, Path("__missing__"))).resolve()
        destination = layout[name]
        if source.is_dir():
            manifest["trees"][name] = {
                "source": str(source),
                "backup_relative": str(destination.relative_to(backup_root)),
                "sha256": _copy_tree(source, destination),
            }
        else:
            manifest["trees"][name] = {"source": str(source), "missing": True}

    manifest_path = backup_root / "manifest.json"
    with manifest_path.open("x", encoding="utf-8") as manifest_file:
        json.dump(manifest, manifest_file, indent=2)
        manifest_file.write("\n")

    verify_backup(backup_root)
    verify_original_sources_unchanged(backup_root, project_root, external)
    return backup_root


def verify_backup(backup_root: Path) -> dict:
    backup_root = Path(backup_root).resolve()
    manifest_path = backup_root / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Backup manifest is missing: {manifest_path}")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("version") != 1:
        raise RuntimeError(f"Unsupported backup manifest version: {manifest.get('version')}")

    for entry in manifest["trees"].values():
        if entry.get("missing"):
            continue
        tree_root = backup_root / entry["backup_relative"]
        if _tree_hashes(tree_root, entry.get("excluded", ())) != entry["sha256"]:
            raise RuntimeError(f"Backup directory verification failed: {tree_root}")

    for entry in manifest["databases"].values():
        if entry.get("missing"):
            continue
        database_path = backup_root / entry["backup_relative"]
        if not database_path.is_file():
            raise FileNotFoundError(f"SQLite backup is missing: {database_path}")
        if _file_hash(database_path) != entry["backup_sha256"]:
            raise RuntimeError(f"SQLite backup hash verification failed: {database_path}")
        if _sqlite_summary(database_path) != entry["source_summary"]:
            raise RuntimeError(f"SQLite backup contents failed verification: {database_path}")
    return manifest


def verify_original_sources_unchanged(
    backup_root: Path,
    project_root: Path = PROJECT_ROOT,
    external_sources: dict[str, Path] | None = None,
) -> None:
    backup_root = Path(backup_root).resolve()
    project_root = Path(project_root).resolve()
    manifest = verify_backup(backup_root)
    external = external_sources or _external_sources()
    tree_sources = {
        "cognee_system": project_root / ".cognee_system",
        "cognee_storage": project_root / ".data_storage",
        "fastembed_cache": Path(external["fastembed_cache"]),
        "cognee_logs": Path(external["cognee_logs"]),
    }
    for name, source in tree_sources.items():
        entry = manifest["trees"][name]
        if entry.get("missing"):
            continue
        excluded = (
            {f"databases/{item}" for item in _SQLITE_SIDECARS}
            if name == "cognee_system"
            else set()
        )
        if _tree_hashes(source, excluded) != entry["sha256"]:
            raise RuntimeError(f"Original storage changed during migration: {source}")

    database_sources = {
        "cognee_relational": _cognee_database_path(project_root),
        "application": project_root / "app" / "data" / "cognee.db",
    }
    for name, source in database_sources.items():
        entry = manifest["databases"][name]
        if entry.get("missing"):
            continue
        if _sqlite_summary(source) != entry["source_summary"]:
            raise RuntimeError(f"Original SQLite database changed during migration: {source}")


def assert_legacy_data_migrated(project_root: Path = PROJECT_ROOT) -> None:
    project_root = Path(project_root).resolve()
    data_root = project_root / "data"
    marker = data_root / "database" / "storage-migration-v1.json"
    if marker.is_file():
        return

    legacy_sources = (
        project_root / ".cognee_system",
        project_root / ".data_storage",
        project_root / "app" / "data" / "cognee.db",
    )
    if any(source.is_file() or (source.is_dir() and any(source.rglob("*"))) for source in legacy_sources):
        raise RuntimeError(
            "Legacy Cognee/application data is present but has not been migrated. "
            "Run `python storage_migration.py migrate` from the project root first."
        )


def _assert_empty_destination(path: Path) -> None:
    if path.exists():
        raise FileExistsError(f"Refusing to overwrite existing migration destination: {path}")


def _copy_database_from_backup(backup_root: Path, entry: dict, destination: Path) -> None:
    if entry.get("missing"):
        return
    _assert_empty_destination(destination)
    backup_database = backup_root / entry["backup_relative"]
    _sqlite_backup(backup_database, destination)


def _verify_migrated_tree(backup_root: Path, entry: dict, destination: Path, excluded=()) -> None:
    if entry.get("missing"):
        return
    backup_tree = backup_root / entry["backup_relative"]
    if _tree_hashes(backup_tree, excluded) != _tree_hashes(destination, excluded):
        raise RuntimeError(f"Migrated directory verification failed: {destination}")


def _verify_migrated_database(backup_root: Path, entry: dict, destination: Path) -> None:
    if entry.get("missing"):
        return
    backup_database = backup_root / entry["backup_relative"]
    if _sqlite_summary(backup_database) != _sqlite_summary(destination):
        raise RuntimeError(f"Migrated SQLite database verification failed: {destination}")


def migrate_from_backup(
    backup_root: Path,
    project_root: Path = PROJECT_ROOT,
    external_sources: dict[str, Path] | None = None,
) -> Path:
    backup_root = Path(backup_root).resolve()
    project_root = Path(project_root).resolve()
    manifest = verify_backup(backup_root)
    data_root = project_root / "data"
    marker = data_root / "database" / "storage-migration-v1.json"
    if marker.exists():
        raise FileExistsError(f"Storage migration already recorded: {marker}")

    targets = (
        data_root / "cognee" / "system",
        data_root / "cognee" / "storage",
        data_root / "database" / "cognee.db",
        data_root / "models" / "fastembed",
        data_root / "logs" / "legacy",
    )
    for target in targets:
        _assert_empty_destination(target)

    trees = manifest["trees"]
    system_entry = trees["cognee_system"]
    if not system_entry.get("missing"):
        system_source = backup_root / system_entry["backup_relative"]
        system_destination = data_root / "cognee" / "system"
        _copy_tree(
            system_source,
            system_destination,
            {f"databases/{name}" for name in _SQLITE_SIDECARS},
        )
    else:
        system_destination = data_root / "cognee" / "system"
        system_destination.mkdir(parents=True, exist_ok=False)

    cognee_database = manifest["databases"]["cognee_relational"]
    if not cognee_database.get("missing"):
        cognee_database_destination = (
            system_destination / "databases" / _SQLITE_SNAPSHOT_NAME
        )
        _copy_database_from_backup(
            backup_root,
            cognee_database,
            cognee_database_destination,
        )

    storage_entry = trees["cognee_storage"]
    storage_destination = data_root / "cognee" / "storage"
    if not storage_entry.get("missing"):
        _copy_tree(
            backup_root / storage_entry["backup_relative"],
            storage_destination,
        )
    else:
        storage_destination.mkdir(parents=True, exist_ok=False)

    application_database = manifest["databases"]["application"]
    if not application_database.get("missing"):
        _copy_database_from_backup(
            backup_root,
            application_database,
            data_root / "database" / "cognee.db",
        )

    for name, destination in (
        ("fastembed_cache", data_root / "models" / "fastembed"),
        ("cognee_logs", data_root / "logs" / "legacy"),
    ):
        entry = trees[name]
        if not entry.get("missing"):
            _copy_tree(backup_root / entry["backup_relative"], destination)
        else:
            destination.mkdir(parents=True, exist_ok=False)

    for directory in (
        data_root / "documents" / "originals",
        data_root / "documents" / "processed",
        data_root / "cache",
        data_root / "backups",
    ):
        directory.mkdir(parents=True, exist_ok=True)
    (data_root / "database").mkdir(parents=True, exist_ok=True)
    (data_root / "models").mkdir(parents=True, exist_ok=True)
    (data_root / "cognee").mkdir(parents=True, exist_ok=True)
    (data_root / "logs").mkdir(parents=True, exist_ok=True)

    _verify_migrated_tree(
        backup_root,
        system_entry,
        system_destination,
        {f"databases/{name}" for name in _SQLITE_SIDECARS},
    )
    _verify_migrated_database(
        backup_root,
        cognee_database,
        system_destination / "databases" / _SQLITE_SNAPSHOT_NAME,
    )
    _verify_migrated_tree(
        backup_root,
        storage_entry,
        storage_destination,
    )
    _verify_migrated_database(
        backup_root,
        application_database,
        data_root / "database" / "cognee.db",
    )
    _verify_migrated_tree(
        backup_root,
        trees["fastembed_cache"],
        data_root / "models" / "fastembed",
    )
    _verify_migrated_tree(
        backup_root,
        trees["cognee_logs"],
        data_root / "logs" / "legacy",
    )
    verify_original_sources_unchanged(backup_root, project_root, external_sources)

    migration_summary = {
        "version": 1,
        "completed_at": datetime.now().astimezone().isoformat(),
        "backup": str(backup_root),
        "project_root": str(project_root),
    }
    with marker.open("x", encoding="utf-8") as marker_file:
        json.dump(migration_summary, marker_file, indent=2)
        marker_file.write("\n")
    return marker


def restore_backup(backup_root: Path, destination_root: Path) -> Path:
    backup_root = Path(backup_root).resolve()
    destination_root = Path(destination_root).resolve()
    manifest = verify_backup(backup_root)
    _assert_empty_destination(destination_root)
    destination_root.mkdir(parents=True, exist_ok=False)
    trees = manifest["trees"]

    system_entry = trees["cognee_system"]
    system_destination = destination_root / ".cognee_system"
    if not system_entry.get("missing"):
        _copy_tree(
            backup_root / system_entry["backup_relative"],
            system_destination,
            {f"databases/{name}" for name in _SQLITE_SIDECARS},
        )
    cognee_database = manifest["databases"]["cognee_relational"]
    if not cognee_database.get("missing"):
        _copy_database_from_backup(
            backup_root,
            cognee_database,
            system_destination / "databases" / _SQLITE_SNAPSHOT_NAME,
        )

    storage_entry = trees["cognee_storage"]
    if not storage_entry.get("missing"):
        _copy_tree(
            backup_root / storage_entry["backup_relative"],
            destination_root / ".data_storage",
        )

    application_database = manifest["databases"]["application"]
    if not application_database.get("missing"):
        _copy_database_from_backup(
            backup_root,
            application_database,
            destination_root / "app" / "data" / "cognee.db",
        )

    for name in ("fastembed_cache", "cognee_logs"):
        entry = trees[name]
        if not entry.get("missing"):
            destination = destination_root / "external" / name
            _copy_tree(backup_root / entry["backup_relative"], destination)
    return destination_root


def main() -> None:
    parser = argparse.ArgumentParser(description="Back up and consolidate Cognee Chat storage.")
    parser.add_argument("command", choices=("backup", "migrate"))
    args = parser.parse_args()

    if args.command == "backup":
        backup_root = create_timestamped_backup()
        print(f"Verified storage backup: {backup_root}")
        return

    if MIGRATION_MARKER_PATH.exists():
        raise SystemExit(f"Storage is already migrated: {MIGRATION_MARKER_PATH}")
    backup_root = create_timestamped_backup()
    print(f"Verified storage backup: {backup_root}")
    marker = migrate_from_backup(backup_root)
    print(f"Storage migration verified: {marker}")


if __name__ == "__main__":
    main()

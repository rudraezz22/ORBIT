import asyncio

import pytest
from fastapi.testclient import TestClient

import api
import storage_paths
from knowledge_store import KnowledgeStore


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(storage_paths, "ORIGINALS_ROOT", tmp_path / "originals")
    monkeypatch.setattr(storage_paths, "PROCESSED_ROOT", tmp_path / "processed")
    monkeypatch.setattr(api, "ORIGINALS_ROOT", tmp_path / "originals")
    monkeypatch.setattr(
        api,
        "knowledge_store",
        KnowledgeStore(tmp_path / "test.db", tmp_path / "missing.json"),
    )
    return TestClient(api.app)


def test_timeout_message_reports_the_configured_deadline(monkeypatch):
    monkeypatch.setattr(api, "DOCUMENT_INGESTION_TIMEOUT_SECONDS", 120)

    message = api._ingestion_timeout_message()

    assert "120-second deadline" in message
    assert "retry" in message.lower()


def test_processed_count_above_submitted_chunks_does_not_fail_ingestion(client, monkeypatch):
    class RememberResult:
        status = "completed"
        items_processed = 3
        items: list = []
        error = None

    async def fake_remember(*args, **kwargs):
        return RememberResult()

    monkeypatch.setattr(api.cognee, "remember", fake_remember)

    response = client.post(
        "/ingest/text",
        json={"text": "Cognee counts derived rows in items_processed."},
    )

    assert response.status_code == 200
    assert response.json()["document"]["status"] == "ingested"


def test_ingestion_deadline_returns_actionable_504(client, monkeypatch):
    async def slow_remember(*args, **kwargs):
        await asyncio.sleep(2)

    monkeypatch.setattr(api.cognee, "remember", slow_remember)
    monkeypatch.setattr(api, "DOCUMENT_INGESTION_TIMEOUT_SECONDS", 0.05)

    response = client.post(
        "/ingest/text",
        json={"text": "Deadline test content that is unique to this test."},
    )

    assert response.status_code == 504
    assert "deadline" in response.json()["detail"]
    documents = api.knowledge_store.list_documents()
    assert documents[0]["status"] == "failed"
    assert "deadline" in documents[0]["error"]

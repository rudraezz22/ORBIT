import json

import pytest
from pydantic import ValidationError

import api


def test_missing_node_fields_are_defaulted():
    content = json.dumps(
        {
            "nodes": [{"id": "pump-1", "name": "DC pump", "type": "Component"}],
            "edges": [],
        }
    )

    graph = api._salvage_knowledge_graph(content, "fallback chunk text")

    assert graph is not None
    assert graph.nodes[0].id == "pump-1"
    assert graph.nodes[0].name == "DC pump"
    assert graph.nodes[0].description == "DC pump"


def test_truncated_graph_keeps_completed_nodes_and_resolves_edges_by_name():
    # Mirrors the local-model failure: the graph JSON is cut off mid-object
    # after the output-token budget is reached.
    content = (
        '{"nodes": ['
        '{"id": "n1", "name": "AEROVOLT-200", "type": "Product", "description": "pump"},'
        '{"id": "n2", "name": "HelioWorks Engineering", "type": "Organization", "description": "maker"},'
        '{"id": "n3", "name": "24 V DC pump", "type": "Component"}], "edges": ['
        '{"source_node_id": "n1", "target_node_id": "HelioWorks Engineering", '
        '"relationship_name": "manufactured_by"}'
    )

    graph = api._salvage_knowledge_graph(content, "chunk text")

    assert graph is not None
    assert {node.id for node in graph.nodes} == {"n1", "n2", "n3"}
    assert graph.nodes[2].description == "24 V DC pump"
    assert len(graph.edges) == 1
    assert graph.edges[0].source_node_id == "n1"
    assert graph.edges[0].target_node_id == "n2"


def test_edges_with_unknown_endpoints_are_dropped():
    content = json.dumps(
        {
            "nodes": [{"id": "n1", "name": "Pump", "type": "Component"}],
            "edges": [
                {
                    "source_node_id": "n1",
                    "target_node_id": "does-not-exist",
                    "relationship_name": "uses",
                }
            ],
        }
    )

    graph = api._salvage_knowledge_graph(content, "chunk")

    assert graph is not None
    assert graph.edges == []


def test_salvage_returns_none_when_no_complete_node_exists():
    assert api._salvage_knowledge_graph('{"nodes": [{"id": "n1", "na', "chunk") is None


def test_parse_structured_output_recovers_truncated_graph():
    content = (
        '{"nodes": ['
        '{"id": "n1", "name": "Pump", "type": "Component"}], "edges": ['
    )

    parsed = api._parse_structured_output(api.KnowledgeGraph, content, "chunk text")

    assert isinstance(parsed, api.KnowledgeGraph)
    assert [node.name for node in parsed.nodes] == ["Pump"]


def test_parse_structured_output_still_rejects_other_models():
    with pytest.raises(ValidationError):
        api._parse_structured_output(api.SummarizedContent, '{"wrong": 1}', "chunk")


def test_valid_graph_is_unchanged_by_salvage():
    content = json.dumps(
        {
            "nodes": [
                {
                    "id": "aerovolt",
                    "name": "AEROVOLT-200",
                    "type": "Product",
                    "description": "Solar water pumping system",
                }
            ],
            "edges": [],
        }
    )

    graph = api._salvage_knowledge_graph(content, "chunk")

    assert graph is not None
    assert graph.nodes[0].id == "aerovolt"
    assert graph.nodes[0].type == "Product"

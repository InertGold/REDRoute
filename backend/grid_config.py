from __future__ import annotations

import random
from typing import Literal, Optional, Union

import networkx as nx

from config import GRID_COLS, GRID_ROWS, GRID_SEED, SVG_PADDING, SVG_STEP
from schemas import GraphDefinitionResponse, GraphEdge, GraphNode, LandmarkAlias

EDGE_LANDMARKS: dict[str, tuple[str, str]] = {
    "bridge a": ("S2", "S7"),
    "bridge b": ("S7", "S12"),
    "highway 4": ("S6", "S7"),
    "highway 9": ("S8", "S9"),
    "underpass": ("S13", "S14"),
    "north causeway": ("S3", "S4"),
    "river crossing": ("S17", "S18"),
    "east bypass": ("S14", "S19"),
}

EDGE_DISPLAY_NAMES: dict[str, str] = {
    "bridge a": "Bridge A",
    "bridge b": "Bridge B",
    "highway 4": "Highway 4",
    "highway 9": "Highway 9",
    "underpass": "Underpass",
    "north causeway": "North Causeway",
    "river crossing": "River Crossing",
    "east bypass": "East Bypass",
}

NODE_FACILITY_ALIASES: dict[str, str] = {
    "Base": "S1",
    "Command HQ": "S1",
    "Greenwood Community Center": "S19",
    "Central Hospital": "S25",
}

NODE_LANDMARKS: dict[str, str] = {
    **{f"s{i}": f"S{i}" for i in range(1, GRID_ROWS * GRID_COLS + 1)},
    **{f"sector {i}": f"S{i}" for i in range(1, GRID_ROWS * GRID_COLS + 1)},
    **{label.lower(): node_id for label, node_id in NODE_FACILITY_ALIASES.items()},
}

LocationRef = Union[
    tuple[Literal["edge"], tuple[str, str]],
    tuple[Literal["node"], str],
]


def build_canonical_graph() -> nx.Graph:
    """Build the deterministic 5x5 bidirectional weighted disaster grid (GRID_SEED=101)."""
    rng = random.Random(GRID_SEED)
    G = nx.Graph()

    for r in range(GRID_ROWS):
        for c in range(GRID_COLS):
            node_id = f"S{r * GRID_COLS + c + 1}"
            G.add_node(
                node_id,
                row=r,
                col=c,
                x=SVG_PADDING + c * SVG_STEP,
                y=SVG_PADDING + r * SVG_STEP,
            )

    for r in range(GRID_ROWS):
        for c in range(GRID_COLS):
            u = f"S{r * GRID_COLS + c + 1}"
            if c < GRID_COLS - 1:
                G.add_edge(
                    u,
                    f"S{r * GRID_COLS + (c + 1) + 1}",
                    weight=rng.randint(4, 18),
                )
            if r < GRID_ROWS - 1:
                G.add_edge(
                    u,
                    f"S{(r + 1) * GRID_COLS + c + 1}",
                    weight=rng.randint(4, 18),
                )
            if r < GRID_ROWS - 1 and c < GRID_COLS - 1 and rng.random() < 0.35:
                G.add_edge(
                    u,
                    f"S{(r + 1) * GRID_COLS + (c + 1) + 1}",
                    weight=rng.randint(6, 20),
                )

    edge_to_label = {
        tuple(sorted(pair)): EDGE_DISPLAY_NAMES[name]
        for name, pair in EDGE_LANDMARKS.items()
    }
    for u, v in G.edges():
        G[u][v]["label"] = edge_to_label.get(tuple(sorted((u, v))))

    return G


def resolve_location_alias(raw: str) -> Optional[LocationRef]:
    """Resolve a case- and whitespace-normalized location string to an edge or node ref."""
    if not isinstance(raw, str):
        return None
    key = " ".join(raw.strip().lower().split())
    if not key:
        return None
    if key in EDGE_LANDMARKS:
        return ("edge", EDGE_LANDMARKS[key])
    if key in NODE_LANDMARKS:
        return ("node", NODE_LANDMARKS[key])
    return None


def get_graph_definition() -> GraphDefinitionResponse:
    """Return the canonical graph nodes, weighted edges, and landmark alias map."""
    G = build_canonical_graph()

    facility_by_node: dict[str, list[str]] = {}
    for label, node_id in NODE_FACILITY_ALIASES.items():
        facility_by_node.setdefault(node_id, []).append(label)

    nodes: list[GraphNode] = []
    for node_id, attrs in G.nodes(data=True):
        sector_num = int(node_id[1:])
        aliases = [f"Sector {sector_num}", *facility_by_node.get(node_id, [])]
        nodes.append(
            GraphNode(
                id=node_id,
                row=int(attrs["row"]),
                col=int(attrs["col"]),
                x=int(attrs["x"]),
                y=int(attrs["y"]),
                aliases=aliases,
            )
        )

    edges: list[GraphEdge] = [
        GraphEdge(
            u=u,
            v=v,
            weight=int(attrs["weight"]),
            label=attrs.get("label"),
        )
        for u, v, attrs in G.edges(data=True)
    ]

    landmark_aliases: dict[str, LandmarkAlias] = {}
    for key, (u, v) in EDGE_LANDMARKS.items():
        landmark_aliases[EDGE_DISPLAY_NAMES[key]] = LandmarkAlias(
            type="edge",
            ref=[u, v],
        )
    for label, node_id in NODE_FACILITY_ALIASES.items():
        landmark_aliases[label] = LandmarkAlias(type="node", ref=node_id)
    for i in range(1, GRID_ROWS * GRID_COLS + 1):
        landmark_aliases[f"Sector {i}"] = LandmarkAlias(type="node", ref=f"S{i}")

    return GraphDefinitionResponse(
        nodes=nodes,
        edges=edges,
        landmark_aliases=landmark_aliases,
    )


def get_prompt_landmark_guide() -> str:
    """Format canonical grid nodes and landmarks for injection into the extraction prompt."""
    edge_lines = [
        f"- {EDGE_DISPLAY_NAMES[key]} ({u} <-> {v})"
        for key, (u, v) in EDGE_LANDMARKS.items()
    ]
    node_lines = [
        f"- {label} -> {node_id}"
        for label, node_id in NODE_FACILITY_ALIASES.items()
    ]
    return (
        "CANONICAL GRID NODES:\n"
        "- Valid sector IDs: S1 through S25 (Sector 1 through Sector 25, 5x5 row-major grid).\n\n"
        "FACILITY NODE LANDMARKS (normalize start/target to S1-S25; use canonical name or S-id for hazards):\n"
        + "\n".join(node_lines)
        + "\n\nROAD & BRIDGE EDGE LANDMARKS (use exact landmark name in location):\n"
        + "\n".join(edge_lines)
    )

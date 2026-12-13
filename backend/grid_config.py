from __future__ import annotations

import difflib
import json
import re
from functools import lru_cache
from typing import Any, Optional

import networkx as nx

from config import DEFAULT_REGION_ID, REGIONS_DIR
from schemas import GraphDefinitionResponse, GraphEdge, GraphNode, LandmarkAlias

LocationRef = dict[str, Any]

_STOP_WORDS = frozenset(
    {
        "road",
        "rd",
        "street",
        "st",
        "flyover",
        "junction",
        "circle",
        "hospital",
        "layout",
        "block",
        "main",
        "cross",
        "ring",
        "outer",
        "inner",
        "highway",
        "bridge",
        "pass",
        "sector",
        "unknown",
        "mystery",
        "alley",
        "overpass",
        "area",
        "near",
        "at",
        "link",
        "the",
    }
)

_ABBREV_REPLACEMENTS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(\d+)\s*ft\b"), r"\1 feet"),
    (re.compile(r"\brd\b"), "road"),
    (re.compile(r"(?<!^)\bst\b"), "street"),
    (re.compile(r"\bhosp\b"), "hospital"),
    (re.compile(r"\bjn\b|\bjct\b"), "junction"),
    (re.compile(r"\bave\b"), "avenue"),
    (re.compile(r"\bhwy\b"), "highway"),
)


def _basic_norm(text: str) -> str:
    """Lowercase and collapse whitespace while stripping quotes and dots."""
    cleaned = text.strip().lower()
    cleaned = cleaned.replace("'", "").replace("’", "").replace(".", "")
    cleaned = re.sub(r"[-_/,()]+", " ", cleaned)
    return " ".join(cleaned.split())


def _abbrev_norm(text: str) -> str:
    """Expand common road and facility abbreviations on top of basic normalization."""
    norm = _basic_norm(text)
    for pattern, repl in _ABBREV_REPLACEMENTS:
        norm = pattern.sub(repl, norm)
    return " ".join(norm.split())


def _significant_tokens(norm_text: str) -> set[str]:
    return {tok for tok in norm_text.split() if len(tok) >= 3 and tok not in _STOP_WORDS}


@lru_cache(maxsize=4)
def load_region_data(region_id: str = DEFAULT_REGION_ID) -> dict[str, Any]:
    """Load and cache a baked region pack JSON from backend/data/regions/."""
    path = REGIONS_DIR / f"{region_id}_graph.json"
    if not path.is_file():
        raise FileNotFoundError(f"Region pack not found: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=4)
def _get_alias_index(region_id: str = DEFAULT_REGION_ID) -> dict[str, Any]:
    """Build cached 3-tier lookup indices for hub IDs, hub aliases, and named corridors."""
    data = load_region_data(region_id)

    node_id_map: dict[str, str] = {}
    node_exact_map: dict[str, str] = {}
    node_norm_map: dict[str, str] = {}

    for node in data["nodes"]:
        node_id = str(node["id"])
        node_id_map[node_id.lower()] = node_id

        names = [str(node["name"]), *(str(a) for a in node.get("aliases", []))]
        for raw_name in names:
            basic = _basic_norm(raw_name)
            expanded = _abbrev_norm(raw_name)
            if basic:
                node_exact_map.setdefault(basic, node_id)
            if expanded:
                node_norm_map.setdefault(expanded, node_id)

    edge_exact_map: dict[str, list[tuple[str, str]]] = {}
    edge_norm_map: dict[str, list[tuple[str, str]]] = {}
    seen_edge_keys: dict[tuple[str, str], set[tuple[str, str]]] = {}

    def _register_edge(target_map: dict[str, list[tuple[str, str]]], key: str, pair: tuple[str, str], tag: str) -> None:
        if not key:
            return
        dedup_bucket = seen_edge_keys.setdefault((tag, key), set())
        sorted_pair = tuple(sorted(pair))
        if sorted_pair not in dedup_bucket:
            dedup_bucket.add(sorted_pair)
            target_map.setdefault(key, []).append(pair)

    for edge in data["edges"]:
        pair = (str(edge["u"]), str(edge["v"]))
        labels = [str(edge["label"]), *(str(a) for a in edge.get("aliases", []))]
        for raw_label in labels:
            basic = _basic_norm(raw_label)
            expanded = _abbrev_norm(raw_label)
            _register_edge(edge_exact_map, basic, pair, "exact")
            _register_edge(edge_norm_map, expanded, pair, "norm")

    fuzzy_entries: list[tuple[str, str, Any]] = []
    for key, pairs in edge_norm_map.items():
        fuzzy_entries.append((key, "edge", pairs))
    for key, node_id in node_norm_map.items():
        fuzzy_entries.append((key, "node", node_id))

    return {
        "node_id_map": node_id_map,
        "node_exact_map": node_exact_map,
        "node_norm_map": node_norm_map,
        "edge_exact_map": edge_exact_map,
        "edge_norm_map": edge_norm_map,
        "fuzzy_entries": fuzzy_entries,
    }


def clear_region_cache() -> None:
    """Clear cached region JSON and alias indices (useful in tests)."""
    load_region_data.cache_clear()
    _get_alias_index.cache_clear()


def _format_edge_ref(edges: list[tuple[str, str]]) -> LocationRef:
    if len(edges) == 1:
        return {"type": "edge", "edge": edges[0], "edges": list(edges)}
    return {"type": "edge", "edges": list(edges)}


def _format_node_ref(node_id: str) -> LocationRef:
    return {"type": "node", "node": node_id}


def build_canonical_graph(region_id: str = DEFAULT_REGION_ID) -> nx.Graph:
    """Build a fresh mutable NetworkX Graph from the cached baked Bengaluru region file."""
    data = load_region_data(region_id)
    G = nx.Graph()

    for node in data["nodes"]:
        lng = float(node["lng"])
        lat = float(node["lat"])
        G.add_node(
            str(node["id"]),
            name=str(node["name"]),
            lat=lat,
            lng=lng,
            x=lng,
            y=lat,
            row=int(node.get("row", 0)),
            col=int(node.get("col", 0)),
            category=str(node.get("category", "junction")),
            aliases=list(node.get("aliases", [])),
        )

    for edge in data["edges"]:
        G.add_edge(
            str(edge["u"]),
            str(edge["v"]),
            weight=int(edge["weight"]),
            distance_km=float(edge["distance_km"]),
            label=str(edge["label"]),
            aliases=list(edge.get("aliases", [])),
            coords=[[float(pt[0]), float(pt[1])] for pt in edge.get("coords", [])],
        )

    return G


def resolve_node_alias(
    raw_location: str,
    region_id: str = DEFAULT_REGION_ID,
) -> Optional[str]:
    """Resolve a hub ID, name, or alias specifically to a canonical hub ID (B01..B28)."""
    if not isinstance(raw_location, str) or not raw_location.strip():
        return None

    idx = _get_alias_index(region_id)
    basic = _basic_norm(raw_location)
    if not basic:
        return None

    # Tier 1: exact node ID or exact node name/alias
    if basic in idx["node_id_map"]:
        return idx["node_id_map"][basic]
    if basic in idx["node_exact_map"]:
        return idx["node_exact_map"][basic]

    # Leading ID format like "B01 - Majestic" or "B13 (Manipal Hospital)"
    tokens = basic.split()
    if tokens and tokens[0] in idx["node_id_map"]:
        return idx["node_id_map"][tokens[0]]

    # Tier 2: abbreviation/punctuation normalized + parenthetical prefix check
    expanded = _abbrev_norm(raw_location)
    if expanded in idx["node_norm_map"]:
        return idx["node_norm_map"][expanded]
    if "(" in raw_location:
        prefix = _abbrev_norm(raw_location.split("(", 1)[0])
        if prefix in idx["node_norm_map"]:
            return idx["node_norm_map"][prefix]

    # Tier 3: safe fuzzy match against node names/aliases only
    query_sig = _significant_tokens(expanded)
    best_node: Optional[str] = None
    best_score = 0.0
    for cand_key, kind, target in idx["fuzzy_entries"]:
        if kind != "node":
            continue
        cand_sig = _significant_tokens(cand_key)
        if query_sig and cand_sig and not (query_sig & cand_sig):
            # Allow close single-token typos like "yeswanthpur" vs "yeshwanthpur"
            if len(query_sig) > 1 or len(cand_sig) > 1:
                continue
        ratio = difflib.SequenceMatcher(None, expanded, cand_key).ratio()
        if ratio >= 0.84 and ratio > best_score:
            best_score = ratio
            best_node = str(target)
    return best_node


def resolve_location_alias(
    raw_location: str,
    region_id: str = DEFAULT_REGION_ID,
) -> Optional[LocationRef]:
    """Resolve a hub or named road (single or multi-segment) using 3-tier matching."""
    if not isinstance(raw_location, str) or not raw_location.strip():
        return None

    idx = _get_alias_index(region_id)
    basic = _basic_norm(raw_location)
    if not basic:
        return None

    # Tier 1: exact canonical hub ID, exact road label/alias, exact hub name/alias
    if basic in idx["node_id_map"]:
        return _format_node_ref(idx["node_id_map"][basic])
    if basic in idx["edge_exact_map"]:
        return _format_edge_ref(idx["edge_exact_map"][basic])
    if basic in idx["node_exact_map"]:
        return _format_node_ref(idx["node_exact_map"][basic])

    # Leading canonical ID format like "B16 - Silk Board Junction"
    tokens = basic.split()
    if tokens and tokens[0] in idx["node_id_map"]:
        return _format_node_ref(idx["node_id_map"][tokens[0]])

    # Tier 2: punctuation & abbreviation normalization (e.g., "MG Rd" -> "mg road", "O.R.R." -> "orr")
    expanded = _abbrev_norm(raw_location)
    if expanded in idx["edge_norm_map"]:
        return _format_edge_ref(idx["edge_norm_map"][expanded])
    if expanded in idx["node_norm_map"]:
        return _format_node_ref(idx["node_norm_map"][expanded])

    if "(" in raw_location:
        prefix = _abbrev_norm(raw_location.split("(", 1)[0])
        if prefix in idx["edge_norm_map"]:
            return _format_edge_ref(idx["edge_norm_map"][prefix])
        if prefix in idx["node_norm_map"]:
            return _format_node_ref(idx["node_norm_map"][prefix])

    # Tier 3: safe fuzzy matching (high similarity + meaningful non-stopword overlap)
    query_sig = _significant_tokens(expanded)
    if not query_sig:
        return None

    best_match: Optional[tuple[str, Any]] = None
    best_score = 0.0

    for cand_key, kind, target in idx["fuzzy_entries"]:
        cand_sig = _significant_tokens(cand_key)
        if not cand_sig:
            continue
        overlap = query_sig & cand_sig
        if not overlap and (len(query_sig) > 1 or len(cand_sig) > 1):
            continue

        ratio = difflib.SequenceMatcher(None, expanded, cand_key).ratio()
        if ratio >= 0.84 and ratio > best_score:
            best_score = ratio
            best_match = (kind, target)

    if best_match is not None:
        kind, target = best_match
        if kind == "edge":
            return _format_edge_ref(target)
        return _format_node_ref(str(target))

    return None


def get_graph_definition(region_id: str = DEFAULT_REGION_ID) -> GraphDefinitionResponse:
    """Return the canonical region metadata, hubs, curved corridors, and landmark aliases."""
    data = load_region_data(region_id)
    G = build_canonical_graph(region_id)

    nodes = [
        GraphNode(
            id=node_id,
            name=str(attrs["name"]),
            lat=float(attrs["lat"]),
            lng=float(attrs["lng"]),
            category=str(attrs["category"]),
            x=float(attrs["x"]),
            y=float(attrs["y"]),
            row=int(attrs.get("row", 0)),
            col=int(attrs.get("col", 0)),
            aliases=list(attrs.get("aliases", [])),
        )
        for node_id, attrs in G.nodes(data=True)
    ]

    edges = [
        GraphEdge(
            u=u,
            v=v,
            weight=int(attrs["weight"]),
            distance_km=float(attrs["distance_km"]),
            label=str(attrs["label"]),
            aliases=list(attrs.get("aliases", [])),
            coords=list(attrs.get("coords", [])),
        )
        for u, v, attrs in G.edges(data=True)
    ]

    landmark_aliases: dict[str, LandmarkAlias] = {}

    road_segments: dict[str, list[list[str]]] = {}
    for edge in data["edges"]:
        label = str(edge["label"])
        road_segments.setdefault(label, []).append([str(edge["u"]), str(edge["v"])])

    for label, segs in road_segments.items():
        ref: Any = segs[0] if len(segs) == 1 else segs
        landmark_aliases[label] = LandmarkAlias(type="edge", ref=ref)

    for node in data["nodes"]:
        node_id = str(node["id"])
        node_name = str(node["name"])
        if node_name not in landmark_aliases:
            landmark_aliases[node_name] = LandmarkAlias(type="node", ref=node_id)
        for alias in node.get("aliases", []):
            alias_str = str(alias)
            if alias_str not in landmark_aliases:
                landmark_aliases[alias_str] = LandmarkAlias(type="node", ref=node_id)

    return GraphDefinitionResponse(
        region_id=str(data.get("region_id", region_id)),
        region_name=str(data.get("region_name", "Bengaluru, India")),
        center=[float(c) for c in data.get("center", [77.5946, 12.9716])],
        nodes=nodes,
        edges=edges,
        landmark_aliases=landmark_aliases,
    )


def get_prompt_landmark_guide(region_id: str = DEFAULT_REGION_ID) -> str:
    """Format all 28 Bengaluru hubs and named arterial corridors for Agnes prompts."""
    data = load_region_data(region_id)

    node_lines: list[str] = []
    for node in data["nodes"]:
        aliases_txt = ", ".join(node.get("aliases", []))
        node_lines.append(
            f"- {node['id']}: {node['name']} [{node['category']}] (aliases: {aliases_txt})"
        )

    road_groups: dict[str, dict[str, Any]] = {}
    for edge in data["edges"]:
        label = str(edge["label"])
        grp = road_groups.setdefault(
            label,
            {"segments": [], "aliases": set()},
        )
        grp["segments"].append(f"{edge['u']} <-> {edge['v']}")
        for alias in edge.get("aliases", []):
            grp["aliases"].add(str(alias))

    edge_lines: list[str] = []
    for label, grp in road_groups.items():
        segs = "; ".join(grp["segments"])
        aliases_txt = ", ".join(sorted(grp["aliases"]))
        edge_lines.append(f"- {label} ({segs}; aliases: {aliases_txt})")

    return (
        f"CANONICAL REGION: {data.get('region_name', 'Bengaluru, India')} (Hubs B01 through B28)\n\n"
        "CANONICAL BENGALURU HUBS (normalize start_node/target to B01-B28; use B-id or hub name for node hazards):\n"
        + "\n".join(node_lines)
        + "\n\nNAMED ARTERIAL CORRIDORS (use exact road name in location for road/flyover hazards):\n"
        + "\n".join(edge_lines)
    )

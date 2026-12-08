import heapq
from typing import Dict, List, Tuple, Optional

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field, validator
from cachetools import LRUCache
from threading import RLock

app = FastAPI(title="Anomaly Correlation Knowledge Graph Service")


class Correlation(BaseModel):
    target_id: str = Field(..., description="Target anomaly ID")
    weight: float = Field(..., gt=0, description="Edge weight (positive)")

    @validator("target_id")
    def not_empty(cls, v: str) -> str:
        if not v:
            raise ValueError("target_id must be non-empty")
        return v


class AnomalyEvent(BaseModel):
    id: str = Field(..., description="Anomaly ID")
    timestamp: float = Field(..., description="Unix timestamp")
    metadata: Dict[str, str] = Field(default_factory=dict, description="Arbitrary node metadata")
    correlations: List[Correlation] = Field(default_factory=list, description="Outgoing edges")

    @validator("id")
    def not_empty(cls, v: str) -> str:
        if not v:
            raise ValueError("id must be non-empty")
        return v

    @validator("timestamp")
    def positive_timestamp(cls, v: float) -> float:
        if v < 0:
            raise ValueError("timestamp must be non-negative")
        return v


class KnowledgeGraph:
    """
    Directed weighted graph where nodes are anomaly IDs.
    Edge weight w > 0 represents the cost of traversing the correlation.
    Shortest path uses Dijkstra's algorithm:
        d(v) = min_{(u,v) in E} (d(u) + w(u,v))
    Influence score of a source node s:
        I(s) = Σ_{v reachable from s, v≠s} 1 / d(s, v)
    """

    def __init__(self, cache_size: int = 1024):
        self._adj: Dict[str, List[Tuple[str, float]]] = {}
        self._metadata: Dict[str, Dict[str, str]] = {}
        self._lock = RLock()
        self._cache = LRUCache(maxsize=cache_size)

    def clear_cache(self) -> None:
        with self._lock:
            self._cache.clear()

    def add_event(self, event: AnomalyEvent) -> None:
        with self._lock:
            # Add/Update node metadata
            self._metadata[event.id] = event.metadata

            # Ensure adjacency list exists
            if event.id not in self._adj:
                self._adj[event.id] = []

            # Add outgoing edges
            for corr in event.correlations:
                self._adj[event.id].append((corr.target_id, corr.weight))
                # Ensure target node exists in adjacency dict (even if no outgoing edges yet)
                if corr.target_id not in self._adj:
                    self._adj[corr.target_id] = []

            # Invalidate cache because graph changed
            self.clear_cache()

    def _dijkstra(self, source: str) -> Tuple[Dict[str, float], Dict[str, Optional[str]]]:
        """
        Compute shortest distances from source to all reachable nodes.
        Returns:
            distances: dict node -> distance (float)
            predecessors: dict node -> previous node on shortest path (or None for source)
        """
        distances: Dict[str, float] = {source: 0.0}
        predecessors: Dict[str, Optional[str]] = {source: None}
        heap: List[Tuple[float, str]] = [(0.0, source)]

        while heap:
            cur_dist, u = heapq.heappop(heap)
            if cur_dist > distances.get(u, float("inf")):
                continue  # stale entry
            for v, weight in self._adj.get(u, []):
                alt = cur_dist + weight
                if alt < distances.get(v, float("inf")):
                    distances[v] = alt
                    predecessors[v] = u
                    heapq.heappush(heap, (alt, v))
        return distances, predecessors

    def shortest_path(self, source: str, target: str) -> Tuple[List[str], float]:
        """
        Return the shortest path from source to target and its total weight.
        Uses cached result if available.
        """
        cache_key = ("shortest_path", source, target)
        with self._lock:
            if cache_key in self._cache:
                return self._cache[cache_key]

            if source not in self._adj:
                raise KeyError(f"Source node '{source}' not found")
            if target not in self._adj:
                raise KeyError(f"Target node '{target}' not found")

            distances, predecessors = self._dijkstra(source)

            if target not in distances:
                raise KeyError(f"No path from '{source}' to '{target}'")

            # Reconstruct path
            path: List[str] = []
            node: Optional[str] = target
            while node is not None:
                path.append(node)
                node = predecessors[node]
            path.reverse()
            total_weight = distances[target]

            self._cache[cache_key] = (path, total_weight)
            return path, total_weight

    def influence_score(self, source: str) -> float:
        """
        Compute influence score for a source node.
        Influence = Σ_{v reachable, v≠s} 1 / d(s, v)
        Cached per source node.
        """
        cache_key = ("influence_score", source)
        with self._lock:
            if cache_key in self._cache:
                return self._cache[cache_key]

            if source not in self._adj:
                raise KeyError(f"Source node '{source}' not found")

            distances, _ = self._dijkstra(source)

            # Exclude source itself (distance 0) to avoid division by zero
            score = sum(1.0 / d for node, d in distances.items() if node != source and d > 0)

            self._cache[cache_key] = score
            return score

    def get_node_metadata(self, node_id: str) -> Dict[str, str]:
        with self._lock:
            if node_id not in self._metadata:
                raise KeyError(f"Metadata for node '{node_id}' not found")
            return self._metadata[node_id]


# Global graph instance
graph = KnowledgeGraph()


@app.post("/anomalies/ingest", status_code=201, summary="Ingest anomaly events")
def ingest_events(events: List[AnomalyEvent]):
    if not events:
        raise HTTPException(status_code=400, detail="Empty event list")
    for ev in events:
        try:
            graph.add_event(ev)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to ingest event {ev.id}: {str(exc)}")
    return {"status": "success", "ingested": len(events)}


@app.get("/
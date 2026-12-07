import json
from datetime import datetime
from typing import List, Tuple, Dict, Any, Optional

import numpy as np
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, validator, root_validator
from pgmpy.models import BayesianModel
from pgmpy.factors.discrete import TabularCPD
from pgmpy.inference import VariableElimination

app = FastAPI(title="Anomaly Correlation Root-Cause Service")


# --------------------------- Pydantic Models ---------------------------

class Anomaly(BaseModel):
    id: str = Field(..., description="Unique identifier of the anomaly")
    metric: str = Field(..., description="Metric name that triggered the anomaly")
    value: float = Field(..., description="Observed value of the metric")
    timestamp: datetime = Field(..., description="Timestamp of the anomaly occurrence")
    node: str = Field(..., description="Corresponding node name in the Bayesian network")

    @validator("id", "metric", "node")
    def non_empty_str(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("must be a non‑empty string")
        return v


class Prior(BaseModel):
    node: str = Field(..., description="Node name in the Bayesian network")
    probability: float = Field(..., ge=0.0, le=1.0, description="Prior probability that the node is true")

    @validator("node")
    def non_empty_node(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("node name must be non‑empty")
        return v


class Edge(BaseModel):
    parent: str = Field(..., description="Parent node name")
    child: str = Field(..., description="Child node name")

    @validator("parent", "child")
    def non_empty_edge(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("edge node name must be non‑empty")
        return v


class RootCauseRequest(BaseModel):
    anomalies: List[Anomaly] = Field(..., description="List of detected anomalies")
    priors: List[Prior] = Field(..., description="Prior probabilities for nodes")
    edges: List[Edge] = Field(default_factory=list, description="Directed edges defining the network topology")

    @root_validator
    def check_consistency(cls, values: Dict[str, Any]) -> Dict[str, Any]:
        anomalies = values.get("anomalies", [])
        priors = values.get("priors", [])
        nodes_from_anomalies = {a.node for a in anomalies}
        nodes_from_priors = {p.node for p in priors}
        all_nodes = nodes_from_anomalies.union(nodes_from_priors)

        # Ensure every node referenced in edges exists
        edges = values.get("edges", [])
        for e in edges:
            if e.parent not in all_nodes or e.child not in all_nodes:
                raise ValueError(f"Edge ({e.parent} -> {e.child}) references undefined node")
        return values


class RankedCause(BaseModel):
    node: str = Field(..., description="Root cause node name")
    probability: float = Field(..., ge=0.0, le=1.0, description="Posterior probability that this node is the root cause")


class RootCauseResponse(BaseModel):
    ranked_causes: List[RankedCause] = Field(..., description="Root causes sorted by descending probability")
    inference_time_ms: float = Field(..., description="Time taken for inference in milliseconds")


# --------------------------- Helper Functions ---------------------------

def _create_cpd(node: str, prior: Optional[float], parents: List[str]) -> TabularCPD:
    """
    Create a TabularCPD for a node.
    - If the node has no parents, use the provided prior (or uniform if None).
    - If the node has parents, use a uniform conditional distribution.
    Binary states are assumed: 0 (False), 1 (True).
    """
    variable_card = 2  # binary
    if not parents:
        p_true = prior if prior is not None else 0.5
        # Values matrix shape: (variable_card, 1)
        values = np.array([[1 - p_true], [p_true]])
        cpd = TabularCPD(variable=node, variable_card=variable_card, values=values)
    else:
        # Uniform distribution over all parent configurations
        evidence_card = [2] * len(parents)
        num_combinations = 2 ** len(parents)
        # Each column must sum to 1; assign 0.5 to each state.
        values = np.full((variable_card, num_combinations), 0.5)
        cpd = TabularCPD(
            variable=node,
            variable_card=variable_card,
            values=values,
            evidence=parents,
            evidence_card=evidence_card,
        )
    return cpd


def build_bayesian_network(
    priors: List[Prior],
    edges: List[Edge],
) -> BayesianModel:
    """
    Construct a BayesianModel from priors and edges.
    Nodes are extracted from priors; edges define dependencies.
    """
    model = BayesianModel()
    # Add nodes
    for prior in priors:
        model.add_node(prior.node)

    # Add edges
    for edge in edges:
        model.add_edge(edge.parent, edge.child)

    # Verify DAG
    if not model.check_model():
        raise ValueError("The provided edges create a cyclic graph or invalid CPDs")

    # Create CPDs
    cpds = []
    for node in model.nodes():
        prior_entry = next((p for p in priors if p.node == node), None)
        prior_val = prior_entry.probability if prior_entry else None
        parents = list(model.get_parents(node))
        cpd = _create_cpd(node, prior_val, parents)
        cpds.append(cpd)

    model.add_cpds(*cpds)

    # Validate CPDs
    if not model.check_model():
        raise ValueError("Invalid CPDs after construction")
    return model


def run_inference(
    model: BayesianModel,
    evidence: Dict[str, int],
) -> Dict[str, float]:
    """
    Perform
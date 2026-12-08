import json
import math
import shutil
from numbers import Real
from typing import Any, Literal

import networkx as nx
import pandas as pd
import sumolib
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from config import (
    CLASS_NAMES,
    DATASET_DIR,
    FEATURE_COLUMNS,
    METRICS_FILE,
    MODEL_FILE,
    N_LAYERS,
    N_QUBITS,
    NETWORK_FILE,
    ROUTING_EDGES,
    SAMPLE_INTERVAL,
    SCALER_FILE,
    SIMULATION_DURATION,
    SUMO_CONFIG,
    TRAINING_HISTORY_FILE,
    WARMUP_STEPS,
)
from api.state import simulation_lock
from evaluation.compare import run_comparison
from quantum.predict import CongestionPredictor
from routing.graph_builder import build_graph


router = APIRouter(prefix="/api")


class SimulationRequest(BaseModel):
    scenario: Literal[
        "low",
        "medium",
        "high",
        "mixed",
        "upper_busy",
        "lower_busy",
    ] = "mixed"
    seed: int = Field(default=42, ge=0, le=2147483647)
    departure_time: int = Field(
        default=240,
        ge=WARMUP_STEPS,
        le=SIMULATION_DURATION - SAMPLE_INTERVAL,
    )


def _json_safe(value: Any) -> Any:
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, Real):
        return value if math.isfinite(value) else None
    if hasattr(value, "item"):
        return _json_safe(value.item())
    return value


def _read_json(path, label):
    if not path.exists():
        raise HTTPException(
            status_code=404,
            detail=f"{label} not found.",
        )

    try:
        with path.open(encoding="utf-8") as file:
            return _json_safe(json.load(file))
    except (OSError, json.JSONDecodeError) as error:
        raise HTTPException(
            status_code=500,
            detail=f"Unable to read {label}: {error}",
        ) from error


@router.get("/status")
def get_status():
    sumo_available = shutil.which("sumo") is not None
    network_available = NETWORK_FILE.is_file()
    config_available = SUMO_CONFIG.is_file()
    simulation_ready = (
        sumo_available and network_available and config_available
    )

    model_files_available = MODEL_FILE.is_file() and SCALER_FILE.is_file()
    inference_status = "not_run"
    inference_error = None

    if model_files_available:
        try:
            predictor = CongestionPredictor()
            predictor.predict(
                {
                    "edge_id": "readiness_check",
                    "density": 0.0,
                    "average_speed": 0.0,
                    "queue_length": 0,
                    "occupancy": 0.0,
                }
            )
            inference_status = "success"
        except Exception as error:
            inference_status = "failed"
            inference_error = str(error)

    routing_ready = False
    routing_error = None
    try:
        graph = build_graph()
        routing_ready = (
            graph.number_of_edges() > 0
            and nx.has_path(graph, "S", "H")
        )
        if not routing_ready:
            routing_error = "Routing graph does not connect S to H."
    except Exception as error:
        routing_error = str(error)

    model_ready = model_files_available and inference_status == "success"
    return {
        "backend": "Connected",
        "simulation": "Ready" if simulation_ready else "Not ready",
        "vqc": (
            "Inference ready"
            if model_ready
            else (
                "Inference failed"
                if model_files_available
                else "Model files missing"
            )
        ),
        "routing": "Ready" if routing_ready else "Not ready",
        "readiness": {
            "backend": True,
            "sumo_available": sumo_available,
            "network_available": network_available,
            "sumo_config_available": config_available,
            "simulation_ready": simulation_ready,
            "model_files_available": model_files_available,
            "model_inference": inference_status,
            "model_inference_error": inference_error,
            "routing_ready": routing_ready,
            "routing_error": routing_error,
        },
    }


@router.get("/network")
def get_network():
    try:
        graph = build_graph()
        network = sumolib.net.readNet(str(NETWORK_FILE))
    except (FileNotFoundError, ImportError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error)) from error

    node_records = {}
    edges = []
    for edge in network.getEdges():
        edge_id = edge.getID()
        if edge.getFunction() == "internal" or edge_id.startswith(":"):
            continue

        source_node = edge.getFromNode()
        target_node = edge.getToNode()
        source = source_node.getID()
        target = target_node.getID()
        length = float(edge.getLength())
        speed_limit = float(edge.getSpeed())
        baseline_cost = length / speed_limit
        route_data = graph.get_edge_data(source, target) or {}

        for node in (source_node, target_node):
            x, y = node.getCoord()
            node_records[node.getID()] = {
                "id": node.getID(),
                "x": float(x),
                "y": float(y),
            }

        edges.append(
            {
                "id": edge_id,
                "edge_id": edge_id,
                "source": source,
                "target": target,
                "length": length,
                "length_m": length,
                "speed_limit": speed_limit,
                "baseline_cost": baseline_cost,
                "dynamic_cost": route_data.get(
                    "dynamic_cost", baseline_cost
                ),
                "congestion": route_data.get("congestion", "Unknown"),
                "geometry": [
                    [float(x), float(y)]
                    for x, y in edge.getShape()
                ],
                "is_routing_edge": edge_id in ROUTING_EDGES,
            }
        )

    nodes = list(node_records.values())
    return {
        "nodes": nodes,
        "edges": _json_safe(edges),
        "junction_count": len(nodes),
        "road_segment_count": len(edges),
        "routing_junction_count": graph.number_of_nodes(),
        "routing_road_segment_count": graph.number_of_edges(),
    }


@router.get("/model/metrics")
def get_model_metrics():
    metrics = _read_json(METRICS_FILE, "Model metrics")
    history = (
        _read_json(TRAINING_HISTORY_FILE, "Training history")
        if TRAINING_HISTORY_FILE.exists()
        else []
    )
    return {
        **metrics,
        "architecture": (
            "AngleEmbedding (Y) → StronglyEntanglingLayers → linear output"
        ),
        "feature_columns": FEATURE_COLUMNS,
        "num_qubits": N_QUBITS,
        "variational_layers": N_LAYERS,
        "class_names": metrics.get("class_names", CLASS_NAMES),
        "quantum_simulator": "PennyLane default.qubit",
        "training_history": history,
    }


@router.get("/predictions/latest")
def get_latest_predictions():
    if not simulation_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="SUMO is reserved by an active simulation or route plan.",
        )
    try:
        return _read_json(
            DATASET_DIR / "live_predictions.json",
            "Congestion predictions",
        )
    finally:
        simulation_lock.release()


@router.get("/results/latest")
def get_latest_results():
    if not simulation_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="SUMO is reserved by an active simulation or route plan.",
        )
    try:
        return _read_json(
            DATASET_DIR / "comparison_results.json",
            "Comparison results",
        )
    finally:
        simulation_lock.release()


@router.get("/research/results")
def get_research_results():
    result_file = DATASET_DIR / "research_results.csv"
    if not result_file.is_file():
        raise HTTPException(
            status_code=404,
            detail="Research results not found.",
        )

    try:
        results = pd.read_csv(result_file).to_dict(orient="records")
    except (
        OSError,
        pd.errors.EmptyDataError,
        pd.errors.ParserError,
        UnicodeDecodeError,
    ) as error:
        raise HTTPException(
            status_code=500,
            detail=f"Unable to read research results: {error}",
        ) from error

    return _json_safe(
        {
            "total_experiments": len(results),
            "results": results,
        }
    )


@router.post("/compare")
def compare(request: SimulationRequest):
    if not simulation_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="Simulation already running.",
        )

    try:
        result = run_comparison(
            scenario=request.scenario,
            seed=request.seed,
            departure_time=request.departure_time,
            gui=False,
        )
        return _json_safe(result)
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error)) from error
    finally:
        simulation_lock.release()

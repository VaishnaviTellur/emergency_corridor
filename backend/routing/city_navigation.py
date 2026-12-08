import atexit
import hashlib
import json
import logging
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from time import perf_counter
from typing import Any
from uuid import uuid4

import networkx as nx
import sumolib
import traci
import traci.constants as tc

from config import (
    CITY_MAX_SNAP_METERS,
    CITY_NETWORK_FILE,
    CITY_SIMULATION_DURATION,
    CLASS_NAMES,
)
from api.state import simulation_lock
from quantum.predict import CongestionPredictor
from routing.edge_cost import CONGESTION_PENALTIES


TRAFFIC_PERIODS = {
    "light": 10.0,
    "typical": 5.0,
    "busy": 2.5,
}
PREDICTION_DEPARTURE_TIME = 180
AMBULANCE_LENGTH_METERS = 5.5
MAX_SNAP_CANDIDATES = 8
MODEL_LIMITATION = (
    "The VQC was trained on the project's synthetic network. "
    "Its predictions on OSM-based simulated traffic are exploratory "
    "and have not been validated against city traffic observations."
)
PLAN_TTL_SECONDS = 600
AMBULANCE_TYPE_ID = "emergency_ambulance"
logger = logging.getLogger(__name__)
_TRAFFIC_CACHE_DIRECTORY = tempfile.TemporaryDirectory(
    prefix="tumakuru-traffic-cache-"
)
_TRAFFIC_CACHE_ROOT = Path(_TRAFFIC_CACHE_DIRECTORY.name)
_TRAFFIC_ROUTE_FILES: dict[tuple[str, int, int, int], Path] = {}
_TRAFFIC_CACHE_LOCK = threading.Lock()
_PLAN_LOCK = threading.RLock()
_ACTIVE_PLANS: dict[str, "CityRoutePlan"] = {}


@dataclass
class CityRoutePlan:
    plan_id: str
    created_at: float
    traffic: str
    seed: int
    departure_time: int
    route_file: Path
    network: Any
    edges: list[Any]
    edge_graph: nx.DiGraph
    source_snap: dict[str, Any]
    destination_snap: dict[str, Any]
    predictions: dict[str, dict[str, Any]]
    baseline: dict[str, Any]
    enhanced: dict[str, Any]
    initial_state_fingerprint: str
    response: dict[str, Any]
    simulation_directory: Any | None = None
    baseline_tripinfo_file: Path | None = None
    connection_open: bool = True
    started: bool = False
    cleaned: bool = False
    lock_reserved: bool = True
    expiry_timer: threading.Timer | None = None


@lru_cache(maxsize=2)
def _read_city_network(path: str, modified_ns: int) -> Any:
    _ = modified_ns
    network = sumolib.net.readNet(
        path,
        withInternal=False,
    )
    try:
        network.convertLonLat2XY(77.1265622, 13.3285139)
    except (ImportError, RuntimeError) as error:
        raise RuntimeError(
            "The city network has no usable geographic projection. "
            "Install pyproj in the backend environment and rebuild it "
            "with netconvert --proj.utm."
        ) from error
    return network


def load_city_network() -> Any:
    if not CITY_NETWORK_FILE.is_file():
        raise FileNotFoundError(
            "Tumakuru SUMO network is not imported. Follow the "
            "Tumakuru OSM import steps in the README."
        )
    stat = CITY_NETWORK_FILE.stat()
    return _read_city_network(
        str(CITY_NETWORK_FILE),
        stat.st_mtime_ns,
    )


def _traffic_route_file(traffic: str, seed: int) -> tuple[Path, bool]:
    if traffic not in TRAFFIC_PERIODS:
        raise ValueError(f"Unknown simulated traffic level: {traffic}")
    if not CITY_NETWORK_FILE.is_file():
        raise FileNotFoundError(
            "Tumakuru SUMO network is not imported. Follow the "
            "Tumakuru OSM import steps in the README."
        )

    network_mtime = CITY_NETWORK_FILE.stat().st_mtime_ns
    cache_key = (
        traffic,
        seed,
        CITY_SIMULATION_DURATION,
        network_mtime,
    )
    with _TRAFFIC_CACHE_LOCK:
        cached_path = _TRAFFIC_ROUTE_FILES.get(cache_key)
        if cached_path is not None and cached_path.is_file():
            return cached_path, True

        route_file = _TRAFFIC_CACHE_ROOT / (
            f"{traffic}-{seed}-{CITY_SIMULATION_DURATION}-"
            f"{network_mtime}.rou.xml"
        )
        _generate_background_routes(route_file, traffic, seed)
        _TRAFFIC_ROUTE_FILES[cache_key] = route_file
        return route_file, False


def _random_trips_script() -> Path:
    candidates = []
    sumo_home = os.environ.get("SUMO_HOME")
    if sumo_home:
        candidates.append(Path(sumo_home) / "tools" / "randomTrips.py")

    for python_root in {Path(sys.prefix), Path(sys.base_prefix)}:
        candidates.extend(
            [
                python_root / "tools" / "randomTrips.py",
                python_root
                / "Lib"
                / "site-packages"
                / "sumo"
                / "tools"
                / "randomTrips.py",
                python_root
                / "lib"
                / "python"
                / "site-packages"
                / "sumo"
                / "tools"
                / "randomTrips.py",
            ]
        )

    netconvert = shutil.which("netconvert")
    if netconvert:
        sumo_root = Path(netconvert).resolve().parent.parent
        candidates.append(
            sumo_root
            / "Lib"
            / "site-packages"
            / "sumo"
            / "tools"
            / "randomTrips.py"
        )

    for candidate in candidates:
        if candidate.is_file():
            return candidate

    raise FileNotFoundError(
        "SUMO tools/randomTrips.py was not found. Set SUMO_HOME to the "
        "SUMO installation directory or install the SUMO Python tools."
    )


def _generate_background_routes(
    route_file: Path,
    traffic: str,
    seed: int,
) -> None:
    if traffic not in TRAFFIC_PERIODS:
        raise ValueError(f"Unknown simulated traffic level: {traffic}")

    command = [
        sys.executable,
        str(_random_trips_script()),
        "--net-file",
        str(CITY_NETWORK_FILE),
        "--output-trip-file",
        str(route_file.with_suffix(".trips.xml")),
        "--route-file",
        str(route_file),
        "--begin",
        "0",
        "--end",
        str(CITY_SIMULATION_DURATION),
        "--period",
        str(TRAFFIC_PERIODS[traffic]),
        "--seed",
        str(seed),
        "--min-distance",
        "200",
        "--max-distance",
        "10000",
        "--min-success-rate",
        "0.8",
        "--maxtries",
        "100",
        "--poisson",
    ]

    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip()
        raise RuntimeError(
            f"SUMO random traffic generation failed: {detail}"
        )
    if not route_file.is_file():
        raise RuntimeError(
            "SUMO randomTrips completed without creating a route file."
        )

    tree = ET.parse(route_file)
    root = tree.getroot()
    root.insert(
        0,
        ET.Element(
            "vType",
            {
                "id": "emergency_ambulance",
                "vClass": "emergency",
                "accel": "2.6",
                "decel": "4.5",
                "sigma": "0.0",
                "length": str(AMBULANCE_LENGTH_METERS),
                "minGap": "2.5",
                "maxSpeed": "16.67",
                "speedFactor": "1.0",
                "speedDev": "0.0",
                "guiShape": "emergency",
                "color": "255,40,40",
            },
        ),
    )
    tree.write(
        route_file,
        encoding="utf-8",
        xml_declaration=True,
    )


def _routable_edges(network: Any) -> list[Any]:
    return [
        edge
        for edge in network.getEdges()
        if edge.getFunction() != "internal"
        and not edge.getID().startswith(":")
        and edge.getLength() > AMBULANCE_LENGTH_METERS
        and edge.getSpeed() > 0
        and edge.allows("emergency")
    ]


def _subscribe_traffic(
    connection: Any,
    edges: list[Any],
) -> None:
    variables = [
        tc.LAST_STEP_VEHICLE_NUMBER,
        tc.LAST_STEP_MEAN_SPEED,
        tc.LAST_STEP_VEHICLE_HALTING_NUMBER,
        tc.LAST_STEP_OCCUPANCY,
    ]
    for edge in edges:
        connection.edge.subscribe(edge.getID(), variables)


def _traffic_features(
    connection: Any,
    edges: list[Any],
) -> list[dict[str, Any]]:
    features = []
    for edge in edges:
        edge_id = edge.getID()
        observed = connection.edge.getSubscriptionResults(edge_id)
        if observed is None:
            raise RuntimeError(
                f"SUMO returned no traffic subscription for {edge_id}."
            )

        vehicle_count = int(
            observed[tc.LAST_STEP_VEHICLE_NUMBER]
        )
        speed = float(observed[tc.LAST_STEP_MEAN_SPEED])
        queue_length = int(
            observed[tc.LAST_STEP_VEHICLE_HALTING_NUMBER]
        )
        occupancy_percent = float(
            observed[tc.LAST_STEP_OCCUPANCY]
        )
        if not math.isfinite(occupancy_percent) or occupancy_percent < 0:
            raise RuntimeError(
                f"SUMO returned invalid occupancy for {edge_id}."
            )

        lanes = len(edge.getLanes())
        length = float(edge.getLength())
        free_flow_speed = float(edge.getSpeed())
        if lanes <= 0 or length <= 0 or free_flow_speed <= 0:
            continue
        if vehicle_count == 0 or speed < 0:
            speed = free_flow_speed

        features.append(
            {
                "edge_id": edge_id,
                "density": vehicle_count / (length / 1000 * lanes),
                "average_speed": speed,
                "queue_length": queue_length,
                "occupancy": occupancy_percent / 100.0,
                "vehicle_count": vehicle_count,
                "free_flow_speed": free_flow_speed,
                "length_m": length,
            }
        )

    return features


@lru_cache(maxsize=1)
def _get_predictor() -> CongestionPredictor:
    return CongestionPredictor()


def _predict_congestion(
    features: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    observed_features = [
        feature for feature in features if feature["vehicle_count"] > 0
    ]
    if not observed_features:
        raise RuntimeError(
            "No background vehicles were observed at dispatch time. "
            "Choose a busier traffic level or a different seed."
        )

    model_predictions = _get_predictor().predict_many(observed_features)
    predictions = {
        prediction["edge_id"]: {
            **prediction,
            "prediction_source": "vqc",
        }
        for prediction in model_predictions
    }

    for feature in features:
        edge_id = feature["edge_id"]
        if edge_id not in predictions:
            predictions[edge_id] = {
                "edge_id": edge_id,
                "class_id": 0,
                "congestion": CLASS_NAMES[0],
                "confidence": None,
                "probabilities": None,
                "prediction_source": "no-vehicles-observed",
            }

    return predictions


def _build_edge_graph(
    edges: list[Any],
) -> nx.DiGraph:
    edge_ids = {edge.getID() for edge in edges}
    graph = nx.DiGraph()

    for edge in edges:
        graph.add_node(
            edge.getID(),
            edge=edge,
            position=edge.getToNode().getCoord(),
        )

    for edge in edges:
        for next_edge, connections in edge.getOutgoing().items():
            next_id = next_edge.getID()
            has_emergency_connection = any(
                connection.allows("emergency")
                and connection.getFromLane().allows("emergency")
                and connection.getToLane().allows("emergency")
                for connection in connections
            )
            if next_id in edge_ids and has_emergency_connection:
                graph.add_edge(edge.getID(), next_id)

    return graph


@lru_cache(maxsize=2)
def _cached_routable_edges(
    network_path: str,
    network_mtime_ns: int,
) -> tuple[Any, ...]:
    network = _read_city_network(network_path, network_mtime_ns)
    return tuple(_routable_edges(network))


@lru_cache(maxsize=2)
def _cached_edge_graph(
    network_path: str,
    network_mtime_ns: int,
) -> nx.DiGraph:
    return _build_edge_graph(
        list(_cached_routable_edges(network_path, network_mtime_ns))
    )


def _city_network_revision() -> tuple[str, int]:
    if not CITY_NETWORK_FILE.is_file():
        raise FileNotFoundError(
            "Tumakuru SUMO network is not imported. Follow the "
            "Tumakuru OSM import steps in the README."
        )
    return (
        str(CITY_NETWORK_FILE),
        CITY_NETWORK_FILE.stat().st_mtime_ns,
    )


@lru_cache(maxsize=8192)
def _cached_edge_shape(
    edge_id: str,
    network_mtime_ns: int,
) -> tuple[tuple[float, float], ...]:
    _ = network_mtime_ns
    edge = load_city_network().getEdge(edge_id)
    return tuple(
        (float(x), float(y))
        for x, y in edge.getShape()
    )


def _snap_candidates(
    network: Any,
    edges: list[Any],
    latitude: float,
    longitude: float,
) -> list[dict[str, Any]]:
    x, y = network.convertLonLat2XY(longitude, latitude)
    eligible_ids = {edge.getID() for edge in edges}
    neighboring = network.getNeighboringEdges(
        x,
        y,
        r=CITY_MAX_SNAP_METERS,
        includeJunctions=False,
    )

    candidates = []
    seen = set()
    for edge, _ in neighboring:
        edge_id = edge.getID()
        if edge_id not in eligible_ids or edge_id in seen:
            continue
        seen.add(edge_id)

        lane_candidates = []
        for lane in edge.getLanes():
            if not lane.allows("emergency"):
                continue
            position, distance = lane.getClosestLanePosAndDist((x, y))
            lane_candidates.append((distance, position, lane))
        if not lane_candidates:
            continue

        distance, position, lane = min(
            lane_candidates,
            key=lambda item: item[0],
        )
        if distance <= CITY_MAX_SNAP_METERS:
            candidates.append(
                {
                    "edge": edge,
                    "edge_id": edge_id,
                    "lane": lane,
                    "position": float(position),
                    "distance_m": float(distance),
                }
            )

    candidates.sort(
        key=lambda item: (item["distance_m"], item["edge_id"])
    )
    return candidates[:MAX_SNAP_CANDIDATES]


def _point_at_offset(
    shape: tuple[tuple[float, float], ...],
    offset: float,
) -> tuple[float, float]:
    if not shape:
        raise ValueError("SUMO lane has no geometry.")
    remaining = max(0.0, offset)
    for start, end in zip(shape[:-1], shape[1:]):
        segment_length = math.dist(start, end)
        if remaining <= segment_length or segment_length == 0:
            fraction = (
                0.0
                if segment_length == 0
                else remaining / segment_length
            )
            return (
                start[0] + (end[0] - start[0]) * fraction,
                start[1] + (end[1] - start[1]) * fraction,
            )
        remaining -= segment_length
    return shape[-1]


def _shape_segment(
    shape: tuple[tuple[float, float], ...],
    start_offset: float,
    end_offset: float,
    reference_length: float,
) -> list[tuple[float, float]]:
    if not shape:
        raise ValueError("SUMO road geometry is empty.")
    if reference_length <= 0:
        raise ValueError("SUMO road length must be positive.")
    if start_offset < 0 or end_offset < start_offset:
        raise ValueError("Road segment positions are invalid.")

    shape_length = sum(
        math.dist(start, end)
        for start, end in zip(shape[:-1], shape[1:])
    )
    if shape_length <= 0:
        return [shape[0]]

    scale = shape_length / reference_length
    start_distance = min(shape_length, start_offset * scale)
    end_distance = min(shape_length, end_offset * scale)
    if end_distance < start_distance:
        raise ValueError("Destination is behind the source on this road.")

    result = [_point_at_offset(shape, start_distance)]
    distance = 0.0
    for point, next_point in zip(shape[:-1], shape[1:]):
        distance += math.dist(point, next_point)
        if start_distance < distance < end_distance:
            result.append(next_point)
    result.append(_point_at_offset(shape, end_distance))
    return result


def _snap_projected_point(
    snap: dict[str, Any],
) -> tuple[float, float]:
    shape = tuple(snap["lane"].getShape())
    position = float(snap["position"])
    lane_length = float(snap["lane"].getLength())
    return tuple(
        _shape_segment(shape, position, position, lane_length)[0]
    )


def _edge_position(snap: dict[str, Any]) -> float:
    lane_length = float(snap["lane"].getLength())
    if lane_length <= 0:
        raise ValueError("Snapped SUMO lane has an invalid length.")
    edge_length = float(snap["edge"].getLength())
    return min(
        edge_length,
        max(0.0, float(snap["position"]) / lane_length * edge_length),
    )


def _location_for_snap(network: Any, snap: dict[str, Any]) -> dict[str, float]:
    x, y = _snap_projected_point(snap)
    longitude, latitude = network.convertXY2LonLat(x, y)
    return {
        "latitude": float(latitude),
        "longitude": float(longitude),
        "snap_distance_m": round(snap["distance_m"], 2),
        "edge_id": snap["edge_id"],
        "lane_id": snap["lane"].getID(),
        "lane_index": int(snap["lane"].getIndex()),
        "position_m": round(snap["position"], 3),
    }


def _route_between_edges(
    graph: nx.DiGraph,
    source: dict[str, Any],
    destination: dict[str, Any],
    edge_costs: dict[str, float],
) -> dict[str, Any]:
    source_id = source["edge_id"]
    destination_id = destination["edge_id"]
    source_edge = source["edge"]
    destination_edge = destination["edge"]
    source_position = _edge_position(source)
    destination_position = _edge_position(destination)

    max_speed = max(
        data["edge"].getSpeed()
        for _, data in graph.nodes(data=True)
    )
    destination_xy = _snap_projected_point(destination)

    def heuristic(edge_id: str, target_id: str) -> float:
        _ = target_id
        if edge_id == destination_id:
            return 0.0
        edge_end = graph.nodes[edge_id]["position"]
        return math.dist(edge_end, destination_xy) / max_speed

    destination_fraction = destination_position / destination_edge.getLength()

    def weight(
        source_id: str,
        target_id: str,
        data: dict[str, Any],
    ) -> float:
        _ = source_id, data
        fraction = (
            destination_fraction
            if target_id == destination_id
            else 1.0
        )
        return edge_costs[target_id] * fraction

    if source_id == destination_id and destination_position >= source_position:
        fraction = (
            destination_position - source_position
        ) / source_edge.getLength()
        return {
            "edge_ids": [source_id],
            "distance_m": (
                destination_position - source_position
            ),
            "estimated_time_s": edge_costs[source_id] * fraction,
        }
    if source_id == destination_id:
        loop_routes = []
        for next_edge in graph.successors(source_id):
            try:
                loop = nx.astar_path(
                    graph,
                    source=next_edge,
                    target=destination_id,
                    heuristic=heuristic,
                    weight=weight,
                )
            except nx.NetworkXNoPath:
                continue
            path = [source_id, *loop]
            source_fraction = (
                source_edge.getLength() - source_position
            ) / source_edge.getLength()
            estimated_time = (
                edge_costs[source_id] * source_fraction
                + sum(
                    edge_costs[edge_id]
                    * (
                        destination_fraction
                        if index == len(path) - 1
                        else 1.0
                    )
                    for index, edge_id in enumerate(path[1:], start=1)
                )
            )
            distance = (
                source_edge.getLength() - source_position
                + sum(
                    graph.nodes[edge_id]["edge"].getLength()
                    for edge_id in path[1:-1]
                )
                + destination_position
            )
            loop_routes.append(
                {
                    "edge_ids": path,
                    "distance_m": distance,
                    "estimated_time_s": estimated_time,
                }
            )
        if not loop_routes:
            raise nx.NetworkXNoPath
        return min(
            loop_routes,
            key=lambda route: route["estimated_time_s"],
        )

    path = nx.astar_path(
        graph,
        source=source_id,
        target=destination_id,
        heuristic=heuristic,
        weight=weight,
    )
    source_fraction = (
        source_edge.getLength() - source_position
    ) / source_edge.getLength()
    estimated_time = (
        edge_costs[source_id] * source_fraction
        + sum(
            edge_costs[edge_id]
            for edge_id in path[1:-1]
        )
        + edge_costs[destination_id] * destination_fraction
    )
    distance = (
        source_edge.getLength() - source_position
        + sum(
            graph.nodes[edge_id]["edge"].getLength()
            for edge_id in path[1:-1]
        )
        + destination_position
    )

    return {
        "edge_ids": path,
        "distance_m": distance,
        "estimated_time_s": estimated_time,
    }


def _route_geometry(
    network: Any,
    edge_graph: nx.DiGraph,
    edge_ids: list[str],
    source: dict[str, Any],
    destination: dict[str, Any],
    network_mtime_ns: int,
) -> tuple[list[list[float]], list[list[float]]]:
    projected_geometry: list[list[float]] = []
    for index, edge_id in enumerate(edge_ids):
        edge = edge_graph.nodes[edge_id]["edge"]
        start_offset = (
            _edge_position(source)
            if index == 0
            else 0.0
        )
        end_offset = (
            _edge_position(destination)
            if index == len(edge_ids) - 1
            else edge.getLength()
        )
        shape = _cached_edge_shape(edge_id, network_mtime_ns)
        segment = _shape_segment(
            shape,
            start_offset,
            end_offset,
            float(edge.getLength()),
        )
        if index == 0:
            segment[0] = _snap_projected_point(source)
        if index == len(edge_ids) - 1:
            segment[-1] = _snap_projected_point(destination)
        for x, y in segment:
            point = [float(x), float(y)]
            if not projected_geometry or point != projected_geometry[-1]:
                projected_geometry.append(point)

    geographic_geometry = []
    for x, y in projected_geometry:
        longitude, latitude = network.convertXY2LonLat(x, y)
        geographic_geometry.append([float(latitude), float(longitude)])
    return geographic_geometry, projected_geometry


def _route_result(
    network: Any,
    edge_graph: nx.DiGraph,
    route: dict[str, Any],
    source: dict[str, Any],
    destination: dict[str, Any],
    predictions: dict[str, dict[str, Any]],
    network_mtime_ns: int,
) -> dict[str, Any]:
    edge_ids = route["edge_ids"]
    geometry, projected_geometry = _route_geometry(
        network,
        edge_graph,
        edge_ids,
        source,
        destination,
        network_mtime_ns,
    )
    congestion_counts = Counter(
        predictions[edge_id]["congestion"]
        for edge_id in edge_ids
    )
    return {
        "edge_ids": edge_ids,
        "geometry": geometry,
        "projected_geometry": projected_geometry,
        "distance_m": round(route["distance_m"], 2),
        "estimated_time_s": round(route["estimated_time_s"], 2),
        "predicted_congestion_counts": {
            name: congestion_counts.get(name, 0)
            for name in CLASS_NAMES
        },
        "predictions": [
            predictions[edge_id]
            for edge_id in edge_ids
        ],
    }


def _record_duration(
    timings: dict[str, float],
    stage: str,
    started_at: float,
) -> None:
    timings[stage] = timings.get(stage, 0.0) + (
        perf_counter() - started_at
    )


def _find_routes(
    network: Any,
    edge_graph: nx.DiGraph,
    edges: list[Any],
    source_candidates: list[dict[str, Any]],
    destination_candidates: list[dict[str, Any]],
    predictions: dict[str, dict[str, Any]],
    network_mtime_ns: int,
    timings: dict[str, float],
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any]]:
    baseline_costs = {
        edge.getID(): edge.getLength() / edge.getSpeed()
        for edge in edges
    }
    dynamic_costs = {
        edge.getID(): baseline_costs[edge.getID()]
        * CONGESTION_PENALTIES[
            predictions[edge.getID()]["congestion"]
        ]
        for edge in edges
    }

    pairs = sorted(
        (
            (source, destination)
            for source in source_candidates
            for destination in destination_candidates
        ),
        key=lambda pair: (
            pair[0]["distance_m"] + pair[1]["distance_m"],
            pair[0]["edge_id"],
            pair[1]["edge_id"],
        ),
    )

    for source, destination in pairs:
        try:
            started_at = perf_counter()
            baseline = _route_between_edges(
                edge_graph,
                source,
                destination,
                baseline_costs,
            )
            _record_duration(
                timings,
                "conventional_astar",
                started_at,
            )
            started_at = perf_counter()
            enhanced = _route_between_edges(
                edge_graph,
                source,
                destination,
                dynamic_costs,
            )
            _record_duration(
                timings,
                "vqc_enhanced_astar",
                started_at,
            )
        except nx.NetworkXNoPath:
            continue

        started_at = perf_counter()
        baseline_result = _route_result(
            network,
            edge_graph,
            baseline,
            source,
            destination,
            predictions,
            network_mtime_ns,
        )
        _record_duration(timings, "route_geometry_generation", started_at)
        started_at = perf_counter()
        enhanced_result = _route_result(
            network,
            edge_graph,
            enhanced,
            source,
            destination,
            predictions,
            network_mtime_ns,
        )
        _record_duration(timings, "route_geometry_generation", started_at)
        return baseline_result, enhanced_result, source, destination

    raise ValueError(
        "No directed emergency-access route connects the selected "
        "locations in the imported OSM network."
    )


def _sumo_command(
    route_file: Path,
    seed: int,
    tripinfo_file: Path | None = None,
) -> list[str]:
    binary = shutil.which("sumo")
    if binary is None:
        raise FileNotFoundError(
            "SUMO executable was not found on PATH."
        )
    command = [
        binary,
        "--net-file",
        str(CITY_NETWORK_FILE),
        "--route-files",
        str(route_file),
        "--begin",
        "0",
        "--end",
        str(CITY_SIMULATION_DURATION),
        "--step-length",
        "1",
        "--seed",
        str(seed),
        "--time-to-teleport",
        "-1",
        "--device.rerouting.probability",
        "0",
        "--no-step-log",
        "true",
        "--duration-log.disable",
        "true",
    ]
    if tripinfo_file is not None:
        command.extend(
            [
                "--tripinfo-output",
                str(tripinfo_file),
                "--tripinfo-output.write-unfinished",
                "true",
            ]
        )
    return command


def _traffic_state_fingerprint(connection: Any) -> str:
    states = []
    for vehicle_id in sorted(connection.vehicle.getIDList()):
        x, y = connection.vehicle.getPosition(vehicle_id)
        states.append(
            (
                vehicle_id,
                float(x),
                float(y),
                float(connection.vehicle.getSpeed(vehicle_id)),
                float(connection.vehicle.getAngle(vehicle_id)),
                connection.vehicle.getRoadID(vehicle_id),
                connection.vehicle.getLaneID(vehicle_id),
                float(connection.vehicle.getLanePosition(vehicle_id)),
                tuple(connection.vehicle.getRoute(vehicle_id)),
            )
        )
    traffic_lights = [
        (
            light_id,
            connection.trafficlight.getRedYellowGreenState(light_id),
            int(connection.trafficlight.getPhase(light_id)),
            float(connection.trafficlight.getNextSwitch(light_id)),
        )
        for light_id in sorted(connection.trafficlight.getIDList())
    ]
    serialized = json.dumps(
        {"vehicles": states, "traffic_lights": traffic_lights},
        separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _public_location(
    network: Any,
    selected: dict[str, Any],
    snapped: dict[str, Any],
) -> dict[str, Any]:
    return {
        "selected": {
            "label": selected["label"],
            "latitude": selected["latitude"],
            "longitude": selected["longitude"],
        },
        "snapped": _location_for_snap(network, snapped),
    }


def prepare_city_navigation(
    source_latitude: float,
    source_longitude: float,
    destination_latitude: float,
    destination_longitude: float,
    source_label: str = "Selected map point",
    destination_label: str = "Selected map point",
    traffic: str = "typical",
    seed: int = 42,
    departure_time: int = PREDICTION_DEPARTURE_TIME,
) -> CityRoutePlan:
    started_at = perf_counter()
    timings: dict[str, float] = {}
    connection_open = False

    coordinates = (
        source_latitude,
        source_longitude,
        destination_latitude,
        destination_longitude,
    )
    if not all(math.isfinite(value) for value in coordinates):
        raise ValueError("Source and destination coordinates must be finite.")
    if not 0 <= departure_time < CITY_SIMULATION_DURATION - 1:
        raise ValueError("Dispatch time is outside the city simulation.")
    if traffic not in TRAFFIC_PERIODS:
        raise ValueError(f"Unknown simulated traffic level: {traffic}")

    network_path, network_mtime_ns = _city_network_revision()
    stage_started = perf_counter()
    network = _read_city_network(network_path, network_mtime_ns)
    emergency_edges = list(
        _cached_routable_edges(network_path, network_mtime_ns)
    )
    _record_duration(timings, "network_loading", stage_started)
    if not emergency_edges:
        raise RuntimeError(
            "The imported SUMO network has no emergency-access road edges."
        )

    stage_started = perf_counter()
    source_candidates = _snap_candidates(
        network,
        emergency_edges,
        source_latitude,
        source_longitude,
    )
    destination_candidates = _snap_candidates(
        network,
        emergency_edges,
        destination_latitude,
        destination_longitude,
    )
    _record_duration(timings, "location_snapping", stage_started)
    if not source_candidates:
        raise ValueError(
            f"No emergency-access road was found within "
            f"{CITY_MAX_SNAP_METERS:.0f} m of the source."
        )
    if not destination_candidates:
        raise ValueError(
            f"No emergency-access road was found within "
            f"{CITY_MAX_SNAP_METERS:.0f} m of the destination."
        )

    stage_started = perf_counter()
    edge_graph = _cached_edge_graph(
        network_path,
        network_mtime_ns,
    )
    _record_duration(timings, "graph_construction", stage_started)

    stage_started = perf_counter()
    route_file, route_cache_hit = _traffic_route_file(traffic, seed)
    _record_duration(timings, "traffic_generation", stage_started)

    plan_created = False
    simulation_directory = None
    try:
        simulation_directory = tempfile.TemporaryDirectory(
            prefix="tumakuru-plan-",
            dir=_TRAFFIC_CACHE_ROOT,
        )
        baseline_tripinfo_file = (
            Path(simulation_directory.name) / "baseline.tripinfo.xml"
        )
        stage_started = perf_counter()
        traci.start(
            _sumo_command(
                route_file,
                seed,
                baseline_tripinfo_file,
            )
        )
        connection_open = True
        _record_duration(timings, "sumo_initialization", stage_started)

        connection = traci
        _subscribe_traffic(connection, emergency_edges)
        stage_started = perf_counter()
        connection.simulationStep(float(departure_time))
        _record_duration(timings, "traffic_warmup", stage_started)

        stage_started = perf_counter()
        features = _traffic_features(connection, emergency_edges)
        _record_duration(timings, "traffic_feature_extraction", stage_started)

        stage_started = perf_counter()
        predictions = _predict_congestion(features)
        _record_duration(timings, "vqc_inference", stage_started)

        initial_state_fingerprint = _traffic_state_fingerprint(connection)
        prediction_sources = Counter(
            item["prediction_source"]
            for item in predictions.values()
        )
        predicted_classes = Counter(
            item["congestion"]
            for item in predictions.values()
            if item["prediction_source"] == "vqc"
        )
        baseline, enhanced, source_snap, destination_snap = _find_routes(
            network,
            edge_graph,
            emergency_edges,
            source_candidates,
            destination_candidates,
            predictions,
            network_mtime_ns,
            timings,
        )

        if (
            source_snap["edge_id"] == destination_snap["edge_id"]
            and abs(
                source_snap["position"] - destination_snap["position"]
            ) < 0.01
        ):
            raise ValueError(
                "The selected source and destination resolve to the "
                "same road position."
            )

        source = _public_location(
            network,
            {
                "label": source_label,
                "latitude": source_latitude,
                "longitude": source_longitude,
            },
            source_snap,
        )
        destination = _public_location(
            network,
            {
                "label": destination_label,
                "latitude": destination_latitude,
                "longitude": destination_longitude,
            },
            destination_snap,
        )

        plan_id = uuid4().hex
        timings["total_route_planning"] = perf_counter() - started_at
        response = {
            "plan_id": plan_id,
            "traffic": traffic,
            "seed": seed,
            "observation_time": departure_time,
            "dispatch_time": departure_time,
            "network": {
                "source": "OpenStreetMap",
                "edge_count": len(emergency_edges),
            },
            "source": source,
            "destination": destination,
            "baseline": baseline,
            "enhanced": enhanced,
            "route_changed": baseline["edge_ids"] != enhanced["edge_ids"],
            "prediction_summary": {
                "vqc_scored_edges": prediction_sources.get("vqc", 0),
                "empty_edges": prediction_sources.get(
                    "no-vehicles-observed",
                    0,
                ),
                "vqc_scored_route_edges": sum(
                    item["prediction_source"] == "vqc"
                    for item in enhanced["predictions"]
                ),
                "vqc_class_counts": {
                    name: predicted_classes.get(name, 0)
                    for name in CLASS_NAMES
                },
            },
            "timings": timings,
            "traffic_cache_hit": route_cache_hit,
            "expires_in_s": PLAN_TTL_SECONDS,
            "traffic_note": (
                "Traffic is generated by seeded SUMO random trips on "
                "the imported OSM network; it is not live or observed "
                "city traffic."
            ),
            "model_limitation": MODEL_LIMITATION,
        }
        plan = CityRoutePlan(
            plan_id=plan_id,
            created_at=perf_counter(),
            traffic=traffic,
            seed=seed,
            departure_time=departure_time,
            route_file=route_file,
            network=network,
            edges=emergency_edges,
            edge_graph=edge_graph,
            source_snap=source_snap,
            destination_snap=destination_snap,
            predictions=predictions,
            baseline=baseline,
            enhanced=enhanced,
            initial_state_fingerprint=initial_state_fingerprint,
            response=response,
            simulation_directory=simulation_directory,
            baseline_tripinfo_file=baseline_tripinfo_file,
        )
        plan_created = True
        return plan
    finally:
        if connection_open and not plan_created:
            _close_traci_connection()
        if simulation_directory is not None and not plan_created:
            simulation_directory.cleanup()


def register_city_plan(plan: CityRoutePlan) -> None:
    with _PLAN_LOCK:
        if _ACTIVE_PLANS:
            raise RuntimeError("Another city route plan is still active.")
        _ACTIVE_PLANS[plan.plan_id] = plan
        timer = threading.Timer(
            PLAN_TTL_SECONDS,
            _expire_city_plan,
            args=(plan.plan_id,),
        )
        timer.daemon = True
        plan.expiry_timer = timer
        timer.start()


def claim_city_plan(plan_id: str) -> CityRoutePlan | None:
    with _PLAN_LOCK:
        plan = _ACTIVE_PLANS.get(plan_id)
        if plan is None or plan.cleaned or plan.started:
            return None
        plan.started = True
        if plan.expiry_timer is not None:
            plan.expiry_timer.cancel()
        return plan


def _close_city_plan(plan: CityRoutePlan) -> None:
    if plan.connection_open:
        _close_traci_connection(plan.plan_id)
        plan.connection_open = False

    if plan.lock_reserved:
        plan.lock_reserved = False
        simulation_lock.release()


def finish_city_plan(plan: CityRoutePlan) -> None:
    with _PLAN_LOCK:
        if plan.cleaned:
            return
        plan.cleaned = True
        _ACTIVE_PLANS.pop(plan.plan_id, None)
        if plan.expiry_timer is not None:
            plan.expiry_timer.cancel()
    _close_city_plan(plan)
    if plan.simulation_directory is not None:
        try:
            plan.simulation_directory.cleanup()
        except OSError as error:
            logger.warning(
                "Unable to clean temporary files for route plan %s: %s",
                plan.plan_id,
                error,
            )


def _expire_city_plan(plan_id: str) -> None:
    with _PLAN_LOCK:
        plan = _ACTIVE_PLANS.get(plan_id)
        if plan is None or plan.started or plan.cleaned:
            return
        plan.cleaned = True
        _ACTIVE_PLANS.pop(plan_id, None)
    logger.info("Expired idle Tumakuru route plan %s", plan_id)
    _close_city_plan(plan)
    if plan.simulation_directory is not None:
        try:
            plan.simulation_directory.cleanup()
        except OSError as error:
            logger.warning(
                "Unable to clean temporary files for route plan %s: %s",
                plan.plan_id,
                error,
            )


def cancel_city_plan(plan_id: str) -> bool:
    with _PLAN_LOCK:
        plan = _ACTIVE_PLANS.get(plan_id)
        if plan is None or plan.started or plan.cleaned:
            return False
        plan.cleaned = True
        _ACTIVE_PLANS.pop(plan_id, None)
        if plan.expiry_timer is not None:
            plan.expiry_timer.cancel()
    _close_city_plan(plan)
    if plan.simulation_directory is not None:
        try:
            plan.simulation_directory.cleanup()
        except OSError as error:
            logger.warning(
                "Unable to clean temporary files for route plan %s: %s",
                plan.plan_id,
                error,
            )
    return True


def _cleanup_city_plans() -> None:
    with _PLAN_LOCK:
        plans = list(_ACTIVE_PLANS.values())
        for plan in plans:
            plan.cleaned = True
        _ACTIVE_PLANS.clear()
    for plan in plans:
        _close_city_plan(plan)
        if plan.simulation_directory is not None:
            try:
                plan.simulation_directory.cleanup()
            except OSError as error:
                logger.warning(
                    "Unable to clean temporary files for route plan %s: %s",
                    plan.plan_id,
                    error,
                )


atexit.register(_cleanup_city_plans)


def _close_traci_connection(plan_id: str | None = None) -> None:
    try:
        traci.close()
    except traci.exceptions.TraCIException as error:
        logger.warning(
            "Unable to close SUMO%s: %s",
            f" for route plan {plan_id}" if plan_id else "",
            error,
        )


def _remaining_route_distance(
    connection: Any,
    vehicle_id: str,
    edge_graph: nx.DiGraph,
    route_edge_ids: list[str],
    destination_position: float,
) -> float:
    route_index = int(connection.vehicle.getRouteIndex(vehicle_id))
    lane_position = float(
        connection.vehicle.getLanePosition(vehicle_id)
    )
    if route_index < 0 or route_index >= len(route_edge_ids):
        raise RuntimeError(
            "SUMO returned an invalid ambulance route index."
        )
    current_edge = edge_graph.nodes[route_edge_ids[route_index]]["edge"]
    lane_index = int(connection.vehicle.getLaneIndex(vehicle_id))
    current_lane = current_edge.getLanes()[lane_index]
    current_edge_position = (
        lane_position / float(current_lane.getLength())
        * float(current_edge.getLength())
    )
    if route_index == len(route_edge_ids) - 1:
        return max(0.0, destination_position - current_edge_position)
    remaining = max(
        0.0,
        current_edge.getLength() - current_edge_position,
    )
    remaining += sum(
        edge_graph.nodes[edge_id]["edge"].getLength()
        for edge_id in route_edge_ids[route_index + 1 : -1]
    )
    remaining += destination_position
    return max(0.0, remaining)


def _vehicle_snapshot(
    connection: Any,
    network: Any,
    vehicle_id: str,
    edge_graph: nx.DiGraph,
    route_edge_ids: list[str] | None = None,
    destination_position: float | None = None,
) -> dict[str, Any]:
    x, y = connection.vehicle.getPosition(vehicle_id)
    speed_mps = float(connection.vehicle.getSpeed(vehicle_id))
    state = {
        "vehicle_id": vehicle_id,
        "x": float(x),
        "y": float(y),
        "latitude": None,
        "longitude": None,
        "speed_mps": speed_mps,
        "speed_kmh": speed_mps * 3.6,
        "heading_deg": float(connection.vehicle.getAngle(vehicle_id)),
        "edge_id": connection.vehicle.getRoadID(vehicle_id),
        "lane_id": connection.vehicle.getLaneID(vehicle_id),
        "lane_position_m": float(
            connection.vehicle.getLanePosition(vehicle_id)
        ),
        "distance_travelled_m": float(
            connection.vehicle.getDistance(vehicle_id)
        ),
        "remaining_distance_m": None,
        "departed": True,
        "arrived": False,
    }
    longitude, latitude = network.convertXY2LonLat(x, y)
    state["latitude"] = float(latitude)
    state["longitude"] = float(longitude)
    if route_edge_ids is not None and destination_position is not None:
        state["remaining_distance_m"] = _remaining_route_distance(
            connection,
            vehicle_id,
            edge_graph,
            route_edge_ids,
            destination_position,
        )
    return state


def _background_vehicle_snapshots(
    connection: Any,
    network: Any,
    ambulance_id: str,
) -> list[dict[str, Any]]:
    vehicles = []
    for vehicle_id in connection.vehicle.getIDList():
        if vehicle_id == ambulance_id:
            continue
        x, y = connection.vehicle.getPosition(vehicle_id)
        longitude, latitude = network.convertXY2LonLat(x, y)
        vehicles.append(
            {
                "vehicle_id": vehicle_id,
                "x": float(x),
                "y": float(y),
                "latitude": float(latitude),
                "longitude": float(longitude),
                "speed_mps": float(
                    connection.vehicle.getSpeed(vehicle_id)
                ),
                "heading_deg": float(
                    connection.vehicle.getAngle(vehicle_id)
                ),
                "edge_id": connection.vehicle.getRoadID(vehicle_id),
                "lane_id": connection.vehicle.getLaneID(vehicle_id),
                "lane_position_m": float(
                    connection.vehicle.getLanePosition(vehicle_id)
                ),
            }
        )
    return vehicles


def _traffic_light_states(connection: Any) -> dict[str, str]:
    return {
        light_id: connection.trafficlight.getRedYellowGreenState(light_id)
        for light_id in connection.trafficlight.getIDList()
    }


def _arrival_snapshot(
    plan: CityRoutePlan,
    session_id: str,
    sequence: int,
    simulation_time: float,
    ambulance_id: str,
    last_observed_state: dict[str, Any] | None,
) -> dict[str, Any]:
    x, y = _snap_projected_point(plan.destination_snap)
    location = _location_for_snap(plan.network, plan.destination_snap)
    return {
        "session_id": session_id,
        "sequence": sequence,
        "time": simulation_time,
        "ambulance": {
            "vehicle_id": ambulance_id,
            "x": float(x),
            "y": float(y),
            "latitude": location["latitude"],
            "longitude": location["longitude"],
            "speed_mps": None,
            "speed_kmh": None,
            "heading_deg": (
                last_observed_state["heading_deg"]
                if last_observed_state is not None
                else None
            ),
            "heading_source": (
                "last_observed_traci_state"
                if last_observed_state is not None
                else None
            ),
            "edge_id": plan.destination_snap["edge_id"],
            "lane_id": plan.destination_snap["lane"].getID(),
            "lane_position_m": plan.destination_snap["position"],
            "distance_travelled_m": None,
            "remaining_distance_m": 0.0,
            "departed": True,
            "arrived": True,
            "position_source": "configured_arrival_position",
        },
        "background_vehicles": _background_vehicle_snapshots(
            traci,
            plan.network,
            ambulance_id,
        ),
        "traffic_lights": _traffic_light_states(traci),
    }


def _tripinfo_metrics(
    tripinfo_file: Path,
    ambulance_id: str,
) -> dict[str, float] | None:
    if not tripinfo_file.is_file():
        return None
    try:
        root = ET.parse(tripinfo_file).getroot()
    except (OSError, ET.ParseError) as error:
        raise RuntimeError(
            f"Unable to read SUMO trip information: {error}"
        ) from error
    for record in root.findall("tripinfo"):
        if record.get("id") != ambulance_id:
            continue
        try:
            return {
                "distance_m": float(record.attrib["routeLength"]),
                "travel_time_s": float(record.attrib["duration"]),
                "waiting_time_s": float(record.attrib["waitingTime"]),
            }
        except (KeyError, ValueError) as error:
            raise RuntimeError(
                "SUMO returned invalid ambulance trip information."
            ) from error
    return None


def _simulate_planned_route(
    plan: CityRoutePlan,
    algorithm: str,
) -> dict[str, Any]:
    route_result = (
        plan.baseline
        if algorithm == "baseline"
        else plan.enhanced
    )
    session_id = uuid4().hex
    ambulance_id = f"ambulance_{algorithm}_{session_id[:8]}"
    route_id = f"route_{algorithm}_{session_id[:8]}"
    route_edge_ids = route_result["edge_ids"]
    connection = traci
    connection.route.add(route_id, route_edge_ids)
    connection.vehicle.add(
        vehID=ambulance_id,
        routeID=route_id,
        typeID=AMBULANCE_TYPE_ID,
        depart="now",
        departLane=str(plan.source_snap["lane"].getIndex()),
        departPos=str(plan.source_snap["position"]),
        departSpeed="max",
        arrivalLane=str(plan.destination_snap["lane"].getIndex()),
        arrivalPos=str(plan.destination_snap["position"]),
        arrivalSpeed="current",
    )

    frames: list[dict[str, Any]] = []
    actual_departure = None
    arrival_time = None
    expected_route_verified = False
    actual_route_edge_ids: list[str] | None = None
    last_observed_ambulance_state = None
    insertion_deadline = min(
        CITY_SIMULATION_DURATION,
        plan.departure_time + 120,
    )
    for _ in range(plan.departure_time, CITY_SIMULATION_DURATION):
        connection.simulationStep()
        simulation_time = float(connection.simulation.getTime())
        departed_ids = connection.simulation.getDepartedIDList()
        arrived_ids = connection.simulation.getArrivedIDList()
        vehicle_ids = set(connection.vehicle.getIDList())

        if ambulance_id in departed_ids:
            actual_departure = float(
                connection.vehicle.getDeparture(ambulance_id)
            )
        ambulance_state = None
        if ambulance_id in vehicle_ids:
            actual_route = list(connection.vehicle.getRoute(ambulance_id))
            if not expected_route_verified:
                if actual_route != route_edge_ids:
                    raise RuntimeError(
                        "SUMO changed the planned ambulance route."
                    )
                expected_route_verified = True
            actual_route_edge_ids = actual_route
            ambulance_state = _vehicle_snapshot(
                connection,
                plan.network,
                ambulance_id,
                plan.edge_graph,
                route_edge_ids,
                _edge_position(plan.destination_snap),
            )
            last_observed_ambulance_state = ambulance_state
        if ambulance_id in arrived_ids:
            arrival_time = simulation_time
            frames.append(
                _arrival_snapshot(
                    plan,
                    session_id,
                    len(frames),
                    simulation_time,
                    ambulance_id,
                    last_observed_ambulance_state,
                )
            )
            break

        if ambulance_id not in vehicle_ids and simulation_time >= insertion_deadline:
            raise RuntimeError(
                "SUMO did not insert the ambulance within 120 seconds."
            )

        frames.append(
            {
                "session_id": session_id,
                "sequence": len(frames),
                "time": simulation_time,
                "ambulance": ambulance_state,
                "background_vehicles": _background_vehicle_snapshots(
                    connection,
                    plan.network,
                    ambulance_id,
                ),
                "traffic_lights": _traffic_light_states(connection),
            }
        )

    if not expected_route_verified:
        raise RuntimeError(
            "SUMO never departed the ambulance on the planned route."
        )

    return {
        "session_id": session_id,
        "ambulance_id": ambulance_id,
        "algorithm": algorithm,
        "route_edge_ids": route_edge_ids,
        "actual_route_edge_ids": actual_route_edge_ids,
        "route_verified": True,
        "completed": arrival_time is not None,
        "actual_departure_time": actual_departure,
        "arrival_time": arrival_time,
        "dispatch_to_arrival_s": (
            arrival_time - plan.departure_time
            if arrival_time is not None
            else None
        ),
        "simulation_end_time": float(connection.simulation.getTime()),
        "frames": frames,
        "frame_count": len(frames),
        "route_distance_m": route_result["distance_m"],
        "estimated_time_s": route_result["estimated_time_s"],
    }


def run_city_simulations(plan: CityRoutePlan) -> dict[str, Any]:
    if not plan.connection_open:
        raise RuntimeError("The route plan's SUMO session is no longer active.")
    if (
        plan.baseline_tripinfo_file is None
        or plan.simulation_directory is None
    ):
        raise RuntimeError("The route plan is missing its SUMO output files.")

    started_at = perf_counter()
    baseline_tripinfo = plan.baseline_tripinfo_file
    enhanced_tripinfo = (
        Path(plan.simulation_directory.name) / "enhanced.tripinfo.xml"
    )
    started = perf_counter()
    try:
        baseline_result = _simulate_planned_route(plan, "baseline")
    finally:
        _close_traci_connection(plan.plan_id)
        plan.connection_open = False
    baseline_trip = _tripinfo_metrics(
        baseline_tripinfo,
        baseline_result["ambulance_id"],
    )
    baseline_result["tripinfo"] = baseline_trip
    baseline_result["simulation_duration_s"] = perf_counter() - started

    stage_started = perf_counter()
    traci.start(
        _sumo_command(
            plan.route_file,
            plan.seed,
            enhanced_tripinfo,
        )
    )
    plan.connection_open = True
    connection = traci
    connection.simulationStep(float(plan.departure_time))
    replay_fingerprint = _traffic_state_fingerprint(connection)
    if replay_fingerprint != plan.initial_state_fingerprint:
        raise RuntimeError(
            "Seeded SUMO traffic could not reproduce the planned "
            "departure state; comparison simulation was stopped."
        )
    second_warmup_s = perf_counter() - stage_started

    started = perf_counter()
    try:
        enhanced_result = _simulate_planned_route(plan, "enhanced")
    finally:
        _close_traci_connection(plan.plan_id)
        plan.connection_open = False
    enhanced_trip = _tripinfo_metrics(
        enhanced_tripinfo,
        enhanced_result["ambulance_id"],
    )
    enhanced_result["tripinfo"] = enhanced_trip
    enhanced_result["simulation_duration_s"] = perf_counter() - started

    baseline_result["actual_distance_m"] = (
        baseline_trip["distance_m"]
        if baseline_trip is not None
        else None
    )
    baseline_result["travel_time_s"] = (
        baseline_trip["travel_time_s"]
        if baseline_trip is not None and baseline_result["completed"]
        else None
    )
    enhanced_result["actual_distance_m"] = (
        enhanced_trip["distance_m"]
        if enhanced_trip is not None
        else None
    )
    enhanced_result["travel_time_s"] = (
        enhanced_trip["travel_time_s"]
        if enhanced_trip is not None and enhanced_result["completed"]
        else None
    )
    baseline_result.pop("tripinfo", None)
    enhanced_result.pop("tripinfo", None)
    if (
        baseline_result["completed"]
        and baseline_result["travel_time_s"] is None
    ):
        raise RuntimeError(
            "SUMO reported baseline arrival without trip information."
        )
    if (
        enhanced_result["completed"]
        and enhanced_result["travel_time_s"] is None
    ):
        raise RuntimeError(
            "SUMO reported enhanced arrival without trip information."
        )

    comparison = {
        "baseline_travel_time_s": baseline_result["travel_time_s"],
        "enhanced_travel_time_s": enhanced_result["travel_time_s"],
        "baseline_distance_m": baseline_result["actual_distance_m"],
        "enhanced_distance_m": enhanced_result["actual_distance_m"],
        "time_saved_s": None,
        "improvement_percent": None,
    }
    if (
        baseline_result["completed"]
        and enhanced_result["completed"]
        and baseline_result["travel_time_s"] is not None
        and enhanced_result["travel_time_s"] is not None
    ):
        comparison["time_saved_s"] = round(
            baseline_result["travel_time_s"]
            - enhanced_result["travel_time_s"],
            2,
        )
        if baseline_result["travel_time_s"] > 0:
            comparison["improvement_percent"] = round(
                comparison["time_saved_s"]
                / baseline_result["travel_time_s"]
                * 100,
                2,
            )

    return {
        "plan_id": plan.plan_id,
        "observation_time": plan.departure_time,
        "runs": {
            "baseline": baseline_result,
            "enhanced": enhanced_result,
        },
        "comparison": comparison,
        "same_initial_traffic_state": True,
        "initial_state_fingerprint": plan.initial_state_fingerprint,
        "timings": {
            "baseline_simulation": baseline_result[
                "simulation_duration_s"
            ],
            "enhanced_simulation": enhanced_result[
                "simulation_duration_s"
            ],
            "enhanced_state_recreation_warmup": second_warmup_s,
            "total_paired_simulation": perf_counter() - started_at,
        },
        "traffic_note": (
            "Each trajectory is recorded from TraCI in a separate SUMO "
            "session with the same seeded traffic state. Playback is "
            "recorded simulation, not live traffic."
        ),
    }


def city_network_visualization() -> dict[str, Any]:
    network_path, network_mtime_ns = _city_network_revision()
    return _cached_network_visualization(
        network_path,
        network_mtime_ns,
    )


@lru_cache(maxsize=2)
def _cached_network_visualization(
    network_path: str,
    network_mtime_ns: int,
) -> dict[str, Any]:
    network = _read_city_network(network_path, network_mtime_ns)
    lanes = []
    junctions = []
    xs = []
    ys = []
    for edge in network.getEdges():
        if edge.getFunction() == "internal" or edge.getID().startswith(":"):
            continue
        for lane in edge.getLanes():
            shape = [
                [float(x), float(y)]
                for x, y in lane.getShape()
            ]
            if len(shape) < 2:
                continue
            xs.extend(point[0] for point in shape)
            ys.extend(point[1] for point in shape)
            lanes.append(
                {
                    "id": lane.getID(),
                    "edge_id": edge.getID(),
                    "shape": shape,
                    "width": float(lane.getWidth()),
                    "allows_emergency": lane.allows("emergency"),
                }
            )
    for node in network.getNodes():
        shape = [
            [float(x), float(y)]
            for x, y in node.getShape()
        ]
        if not shape:
            continue
        xs.extend(point[0] for point in shape)
        ys.extend(point[1] for point in shape)
        junctions.append(
            {
                "id": node.getID(),
                "type": node.getType(),
                "shape": shape,
            }
        )
    if not xs or not ys:
        raise RuntimeError("The imported SUMO network has no drawable geometry.")
    traffic_lights = sorted(
        node.getID()
        for node in network.getNodes()
        if node.getType() == "traffic_light"
    )
    return {
        "source": "OpenStreetMap SUMO network",
        "bounds": {
            "min_x": min(xs),
            "max_x": max(xs),
            "min_y": min(ys),
            "max_y": max(ys),
        },
        "lanes": lanes,
        "junctions": junctions,
        "traffic_lights": traffic_lights,
    }

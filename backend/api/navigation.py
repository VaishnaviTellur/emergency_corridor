import json
import math
import shutil
import threading
import time
from time import perf_counter
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from typing import Literal

import traci
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from api.state import simulation_lock
from config import (
    CITY_CENTER_LATITUDE,
    CITY_CENTER_LONGITUDE,
    CITY_NETWORK_FILE,
    CITY_OSM_FILE,
)
from routing.city_navigation import (
    cancel_city_plan,
    city_network_visualization,
    claim_city_plan,
    finish_city_plan,
    load_city_network,
    prepare_city_navigation,
    register_city_plan,
    run_city_simulations,
)


router = APIRouter(prefix="/api/navigation", tags=["city navigation"])
_GEOCODER_LOCK = threading.Lock()
_GEOCODER_CACHE: dict[str, list[dict[str, str | float]]] = {}
_LAST_GEOCODER_REQUEST = 0.0

IMPORT_COMMAND = (
    "netconvert --osm-files backend\\sumo\\tumakuru-city.osm.xml "
    "--output-file backend\\sumo\\tumakuru-city.net.xml --proj.utm"
)


class NavigationRequest(BaseModel):
    source_latitude: float = Field(ge=-90, le=90)
    source_longitude: float = Field(ge=-180, le=180)
    destination_latitude: float = Field(ge=-90, le=90)
    destination_longitude: float = Field(ge=-180, le=180)
    source_label: str = Field(default="Selected map point", max_length=250)
    destination_label: str = Field(
        default="Selected map point",
        max_length=250,
    )
    traffic: Literal["light", "typical", "busy"] = "typical"
    seed: int = Field(default=42, ge=0, le=2147483647)
    departure_time: int = Field(default=180, ge=60, le=1200)


class CitySimulationRequest(BaseModel):
    plan_id: str = Field(min_length=32, max_length=32)


def _network_status() -> dict:
    status = {
        "available": False,
        "network_file": CITY_NETWORK_FILE.name,
        "osm_source_file": CITY_OSM_FILE.name,
        "center": {
            "latitude": CITY_CENTER_LATITUDE,
            "longitude": CITY_CENTER_LONGITUDE,
        },
        "edge_count": 0,
        "reason": None,
        "import_command": IMPORT_COMMAND,
    }
    if not CITY_NETWORK_FILE.is_file():
        status["reason"] = (
            "The Tumakuru OSM SUMO network has not been imported."
        )
        return status

    if not CITY_OSM_FILE.is_file():
        status["reason"] = (
            "The SUMO network exists but its OSM source extract is missing."
        )
        return status

    if not shutil.which("sumo"):
        status["reason"] = "The SUMO executable is not on PATH."
        return status

    try:
        network = load_city_network()
    except (OSError, ImportError, RuntimeError, ValueError) as error:
        status["reason"] = str(error)
        return status

    status["available"] = True
    status["edge_count"] = sum(
        edge.getFunction() != "internal"
        and edge.allows("emergency")
        for edge in network.getEdges()
    )
    return status


@router.get("/status")
def get_navigation_status():
    return _network_status()


@router.get("/network")
def get_navigation_network():
    if not _network_status()["available"]:
        raise HTTPException(
            status_code=503,
            detail="Tumakuru SUMO network is unavailable.",
        )
    try:
        return city_network_visualization()
    except (OSError, ImportError, RuntimeError, ValueError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@router.get("/search")
def search_locations(
    query: str = Query(min_length=3, max_length=150),
):
    global _LAST_GEOCODER_REQUEST

    normalized_query = query.strip()
    if len(normalized_query) < 3:
        raise HTTPException(
            status_code=422,
            detail="Enter at least three characters to search.",
        )

    cache_key = normalized_query.casefold()
    with _GEOCODER_LOCK:
        cached = _GEOCODER_CACHE.get(cache_key)
        if cached is not None:
            return {"provider": "OpenStreetMap Nominatim", "results": cached}

        wait = 1.0 - (time.monotonic() - _LAST_GEOCODER_REQUEST)
        if wait > 0:
            time.sleep(wait)

        parameters = urlencode(
            {
                "format": "jsonv2",
                "q": normalized_query,
                "limit": 5,
                "countrycodes": "in",
                "viewbox": "77.073190,13.343861,77.186167,13.283838",
                "bounded": 1,
            }
        )
        request = Request(
            f"https://nominatim.openstreetmap.org/search?{parameters}",
            headers={
                "User-Agent": (
                    "SmartEmergencyCorridor/1.0 "
                    "(Tumakuru research navigation prototype)"
                ),
                "Accept": "application/json",
            },
        )
        _LAST_GEOCODER_REQUEST = time.monotonic()
        try:
            with urlopen(request, timeout=15) as response:
                records = json.loads(response.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError) as error:
            raise HTTPException(
                status_code=502,
                detail=f"OpenStreetMap location search failed: {error}",
            ) from error
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise HTTPException(
                status_code=502,
                detail="OpenStreetMap returned an invalid search response.",
            ) from error

        results = []
        for record in records:
            try:
                latitude = float(record["lat"])
                longitude = float(record["lon"])
            except (KeyError, TypeError, ValueError) as error:
                raise HTTPException(
                    status_code=502,
                    detail="OpenStreetMap returned an invalid location.",
                ) from error
            if not (
                math.isfinite(latitude)
                and math.isfinite(longitude)
            ):
                raise HTTPException(
                    status_code=502,
                    detail="OpenStreetMap returned non-finite coordinates.",
                )
            results.append(
                {
                    "label": str(record.get("display_name", "")),
                    "latitude": latitude,
                    "longitude": longitude,
                }
            )

        _GEOCODER_CACHE[cache_key] = results
        if len(_GEOCODER_CACHE) > 100:
            _GEOCODER_CACHE.pop(next(iter(_GEOCODER_CACHE)))

    return {"provider": "OpenStreetMap Nominatim", "results": results}


@router.post("/route")
def plan_city_route(request: NavigationRequest):
    if not simulation_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="Another SUMO simulation or route plan is active.",
        )
    plan = None
    plan_registered = False
    try:
        plan = prepare_city_navigation(
            source_latitude=request.source_latitude,
            source_longitude=request.source_longitude,
            destination_latitude=request.destination_latitude,
            destination_longitude=request.destination_longitude,
            source_label=request.source_label,
            destination_label=request.destination_label,
            traffic=request.traffic,
            seed=request.seed,
            departure_time=request.departure_time,
        )
        serialization_started = perf_counter()
        json.dumps(
            plan.response,
            separators=(",", ":"),
            allow_nan=False,
        )
        plan.response["timings"]["response_serialization"] = (
            perf_counter() - serialization_started
        )
        register_city_plan(plan)
        plan_registered = True
        return plan.response
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except traci.exceptions.TraCIException as error:
        raise HTTPException(
            status_code=502,
            detail=f"SUMO/TraCI failed: {error}",
        ) from error
    finally:
        if not plan_registered:
            if plan is not None:
                finish_city_plan(plan)
            else:
                simulation_lock.release()


@router.post("/simulation")
def start_city_simulation(request: CitySimulationRequest):
    plan = claim_city_plan(request.plan_id)
    if plan is None:
        raise HTTPException(
            status_code=410,
            detail="This route plan has expired or was already simulated.",
        )
    try:
        result = run_city_simulations(plan)
        serialization_started = perf_counter()
        json.dumps(result, separators=(",", ":"), allow_nan=False)
        result["timings"]["response_serialization"] = (
            perf_counter() - serialization_started
        )
        return result
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except traci.exceptions.TraCIException as error:
        raise HTTPException(
            status_code=502,
            detail=f"SUMO/TraCI failed: {error}",
        ) from error
    finally:
        finish_city_plan(plan)


@router.delete("/plan/{plan_id}")
def delete_city_plan(plan_id: str):
    if not cancel_city_plan(plan_id):
        raise HTTPException(
            status_code=404,
            detail="Route plan was not found or is already being simulated.",
        )
    return {"deleted": True}

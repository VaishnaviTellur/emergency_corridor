import unittest
from types import SimpleNamespace
from unittest.mock import patch

import networkx as nx

from routing.city_navigation import (
    _arrival_snapshot,
    _edge_position,
    _route_between_edges,
    _shape_segment,
)


class FakeLane:
    def __init__(self, length):
        self.length = length

    def getLength(self):
        return self.length

    def getShape(self):
        return ((0.0, 0.0), (self.length, 0.0))

    def getID(self):
        return "lane"

    def getIndex(self):
        return 0


class FakeEdge:
    def __init__(self, edge_id, length=100.0, speed=10.0):
        self.edge_id = edge_id
        self.length = length
        self.speed = speed

    def getID(self):
        return self.edge_id

    def getLength(self):
        return self.length

    def getSpeed(self):
        return self.speed


def make_snap(edge, position):
    return {
        "edge": edge,
        "edge_id": edge.getID(),
        "lane": FakeLane(edge.getLength()),
        "position": position,
    }


class CityRouteGeometryTests(unittest.TestCase):
    def test_shape_segment_clips_both_endpoints(self):
        segment = _shape_segment(
            ((0.0, 0.0), (100.0, 0.0)),
            20.0,
            80.0,
            100.0,
        )

        self.assertEqual(segment, [(20.0, 0.0), (80.0, 0.0)])

    def test_lane_position_is_scaled_to_edge_length(self):
        edge = FakeEdge("edge", length=100.0)
        snap = {
            "edge": edge,
            "lane": FakeLane(80.0),
            "position": 40.0,
        }

        self.assertEqual(_edge_position(snap), 50.0)


class DirectedEdgeRouteTests(unittest.TestCase):
    def setUp(self):
        self.edge_a = FakeEdge("A")
        self.edge_b = FakeEdge("B")
        self.graph = nx.DiGraph()
        self.graph.add_node("A", edge=self.edge_a, position=(100.0, 0.0))
        self.graph.add_node("B", edge=self.edge_b, position=(0.0, 0.0))
        self.costs = {"A": 10.0, "B": 10.0}

    def test_same_edge_route_ends_at_forward_destination_position(self):
        route = _route_between_edges(
            self.graph,
            make_snap(self.edge_a, 20.0),
            make_snap(self.edge_a, 45.0),
            self.costs,
        )

        self.assertEqual(route["edge_ids"], ["A"])
        self.assertEqual(route["distance_m"], 25.0)
        self.assertEqual(route["estimated_time_s"], 2.5)

    def test_same_edge_backward_route_uses_a_directed_loop(self):
        self.graph.add_edge("A", "B")
        self.graph.add_edge("B", "A")

        route = _route_between_edges(
            self.graph,
            make_snap(self.edge_a, 80.0),
            make_snap(self.edge_a, 20.0),
            self.costs,
        )

        self.assertEqual(route["edge_ids"], ["A", "B", "A"])
        self.assertEqual(route["distance_m"], 140.0)
        self.assertEqual(route["estimated_time_s"], 14.0)

    def test_same_edge_backward_route_rejects_missing_directed_loop(self):
        self.graph.add_edge("A", "B")

        with self.assertRaises(nx.NetworkXNoPath):
            _route_between_edges(
                self.graph,
                make_snap(self.edge_a, 80.0),
                make_snap(self.edge_a, 20.0),
                self.costs,
            )


class ArrivalSnapshotTests(unittest.TestCase):
    def test_arrival_keeps_last_observed_heading_without_inventing_speed(self):
        lane = FakeLane(100.0)
        destination_snap = {
            "lane": lane,
            "position": 30.0,
            "edge_id": "destination",
            "distance_m": 0.0,
        }
        plan = SimpleNamespace(
            network=SimpleNamespace(
                convertXY2LonLat=lambda x, y: (77.0, 13.0),
            ),
            destination_snap=destination_snap,
        )
        observed_state = {"heading_deg": 90.0}

        with (
            patch(
                "routing.city_navigation._background_vehicle_snapshots",
                return_value=[],
            ),
            patch("routing.city_navigation._traffic_light_states", return_value=[]),
        ):
            snapshot = _arrival_snapshot(
                plan,
                "session",
                1,
                216.0,
                "ambulance",
                observed_state,
            )

        self.assertEqual(snapshot["ambulance"]["heading_deg"], 90.0)
        self.assertEqual(
            snapshot["ambulance"]["heading_source"],
            "last_observed_traci_state",
        )
        self.assertIsNone(snapshot["ambulance"]["speed_mps"])
        self.assertTrue(snapshot["ambulance"]["arrived"])


if __name__ == "__main__":
    unittest.main()

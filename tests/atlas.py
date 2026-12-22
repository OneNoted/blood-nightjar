import argparse
import itertools
import json
import random
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from oracle import ROOT, add_scopes, apply_closures, build_case, clock, date, run_cli, write_table


def panel_results(panel, source, target, lo, hi, reverse):
    labels = set()
    for item in panel["journeys"]:
        if (item["from"], item["to"]) != (source, target) or item["start"] < lo or item["end"] > hi:
            continue
        time = hi - item["start"] if reverse else item["end"] - lo
        labels.add((time, item["rides"], item["walk"]))
    for walk in panel["walks"]:
        if (walk["from"], walk["to"]) == (source, target) and walk["seconds"] <= hi - lo:
            labels.add((walk["seconds"], 0, walk["seconds"]))
    return sorted(a for a in labels if not any(a != b and all(x <= y for x, y in zip(b, a)) for b in labels))


def audit(data, panel):
    stops = data["sites"]
    assert [r["at"] for r in panel["board"]] == sorted(r["at"] for r in panel["board"])
    for departure in panel["board"]:
        ride = departure["ride"]
        assert data["trips"][ride["trip"]]["stops"][ride["board"]] == departure["stop"]
        assert 0 <= departure["at"] <= data["duration"]
    walks = {(item["from"], item["to"]): item["seconds"] for item in panel["walks"]}
    trials = [(row, False) for row in panel["journeys"]]
    trials += [(b["remaining"], True) for b in panel["backups"] if b["remaining"]]
    for row, resumed in trials:
        current, time = row["from"], row["start"]
        if not resumed:
            direct = walks.get((current, row["to"]))
            assert direct is None or direct > min(row["walk"], row["end"] - time)
            assert current in stops and row["to"] != current
            assert len(row["backups"]) == row["rides"] - 1
        else:
            assert not row["backups"]
        assert row["to"] in stops
        assert 0 <= time <= row["end"] <= data["duration"]
        walk = rides = 0
        previous = time if resumed else None
        for index in row["legs"]:
            leg = panel["legs"][index]
            assert leg["from"] == current and time <= leg["start"] <= leg["end"]
            if ride := leg["ride"]:
                trip = data["trips"][ride["trip"]]
                assert trip["stops"][ride["board"]] == current
                assert trip["stops"][ride["alight"]] == leg["to"]
                assert ride["board"] < ride["alight"]
                assert [v["stop"] for v in leg["via"]] == trip["stops"][ride["board"] + 1:ride["alight"]]
                last = leg["start"]
                for visit in leg["via"]:
                    assert last <= visit["arrive"] <= visit["depart"] <= leg["end"]
                    last = visit["depart"]
                if previous is not None:
                    change = leg["change"]
                    assert change["interval_seconds"] == leg["start"] - previous
                    assert change["minimum_seconds"] + change["spare_seconds"] == change["interval_seconds"]
                previous = leg["end"]
                rides += 1
            else:
                duration = leg["end"] - leg["start"]
                if leg["paths"]:
                    cost = 0
                    for path in leg["paths"]:
                        edge = data["paths"][path]
                        assert edge["from"] == current
                        current, cost = edge["to"], cost + edge["seconds"]
                    assert current == leg["to"] and cost == duration
                walk += duration
            current, time = leg["to"], leg["end"]
        assert (current, time, walk, rides) == (row["to"], row["end"], row["walk"], row["rides"])


def check_backups(data, panel, graph, start):
    for item in panel["journeys"]:
        rides = [panel["legs"][i] for i in item["legs"] if panel["legs"][i]["ride"]]
        for j, index in enumerate(item["backups"]):
            incoming, change = rides[j], rides[j + 1]["change"]
            prior = data["trips"][incoming["ride"]["trip"]]["id"]
            node, target = incoming["to"], item["to"]
            ready = incoming["end"] + change["spare_seconds"] + 1
            backup = panel["backups"][index]
            assert backup["available"] == ready
            outcomes = graph.outcomes(node, target, start + ready, prior_trip=prior, spent_rides=1)
            outcomes = [(t - start, n - 1, w) for t, n, w in outcomes if t - start <= data["duration"]]
            remaining = backup["remaining"]
            if outcomes:
                assert remaining and (remaining["start"], remaining["from"], remaining["to"]) == (ready, node, target)
                assert (remaining["end"], remaining["rides"], remaining["walk"]) == outcomes[0]
            else:
                assert remaining is None


def random_network(binary, folder, seed):
    graph, src, dst, start, trips = build_case(folder, seed, updated=True)
    add_scopes(folder, graph, trips, seed)
    apply_closures(folder, graph, trips, seed, src, dst)
    layers = folder / "variants.txt"
    write_table(folder, "variants", "name updates scenario", [("Mixed", "updates.json", "closures.txt")])
    output = folder / "small.json"
    run_cli(binary, "atlas", folder, date(0), clock(start), 90, output, "--replace", "--variants", layers, "--with-recovery")
    data = json.loads(output.read_text())
    panel = data["layers"][1]["standard"]
    audit(data, panel)
    check_backups(data, panel, graph, start)
    rev = graph.reversed()
    checks = 0
    rng = random.Random(seed ^ 0xAF)
    for a, b in itertools.permutations(range(graph.size), 2):
        for lo, hi in [(0, 5400), (rng.randrange(900), rng.randrange(1200, 4800))]:
            for reverse in [False, True]:
                t = -(start + hi) if reverse else start + lo
                answers = rev.outcomes(b, a, t) if reverse else graph.outcomes(a, b, t)
                expected = [(at - t, rides, walk) for at, rides, walk in answers if at - t <= hi - lo]
                actual = panel_results(panel, a, b, lo, hi, reverse)
                assert actual == expected, (seed, a, b, lo, hi, reverse, actual, expected)
                checks += 1
    return checks


def check_board(binary, data, panel, fixture, stop, flags):
    base = datetime.fromisoformat(data["start"])
    board = json.loads(run_cli(binary, "board", fixture, stop, "20261221", "07:00", 100, "--json", "--calls", *flags))
    expected = [entry for entry in board["departures"] if entry["departure"] <= data["end"]]
    records = [row for row in panel["board"] if data["stops"][row["stop"]]["stop_id"] == stop]
    for event, entry in zip(records, expected, strict=True):
        ride = event["ride"]
        trip = data["trips"][ride["trip"]]
        pattern = panel["patterns"][event["pattern"]]
        assert event["at"] == (datetime.fromisoformat(entry["departure"]) - base).total_seconds()
        assert trip["id"] == entry["run"]["trip_id"] and ride["start_time"] == entry["run"]["start_time"]
        assert len(trip["stops"]) == len(pattern) == ride["board"] + 1 + len(entry["calls"])
        at = event["at"] - pattern[ride["board"]]["depart"]
        for i, call in enumerate(entry["calls"], ride["board"] + 1):
            offset = pattern[i]
            assert data["stops"][trip["stops"][i]] == call["stop"]
            assert all(offset[key] == call[key] for key in ["sequence", "status", "estimated"])
            if call["status"] == "skipped":
                assert call["arrival"] is None and call["departure"] is None
            else:
                assert at + offset["arrive"] == (datetime.fromisoformat(call["arrival"]) - base).total_seconds()
                assert at + offset["depart"] == (datetime.fromisoformat(call["departure"]) - base).total_seconds()


def bracken(binary, folder):
    fixture = "examples/bracken"
    output = folder / "bracken.json"
    demand = "examples/operations/demand.csv"
    capacity = "examples/operations/capacity.csv"
    delays = "examples/operations/delays.csv"
    args = ("atlas", fixture, "20261221", "07:00", 300, output, "--variants", "examples/guide.csv",
            "--include-step-free", "--with-recovery", "--demand", demand, "--capacity", capacity, "--delays", delays)
    run_cli(binary, *args)
    raw = output.read_bytes()
    rejected = subprocess.run([binary, "run", "--", *map(str, args)], cwd=ROOT, capture_output=True, timeout=10)
    assert rejected.returncode == 2 and b"already exists" in rejected.stderr and output.read_bytes() == raw
    run_cli(binary, *args, "--replace")
    assert output.read_bytes() == raw
    data = json.loads(raw)
    assert data["duration"] == 18000 and len(data["sites"]) == 13
    base = datetime.fromisoformat(data["start"])
    indices = {stop["stop_id"]: i for i, stop in enumerate(data["stops"])}
    changes = [[], ["--updates", "examples/updates/channel.json"], ["--scenario", "examples/updates/lift.csv"],
               ["--scenario", "examples/updates/storm.csv"],
               ["--updates", "examples/updates/channel.json", "--dispatch", "examples/operations/protect.csv"]]
    assert len(data["layers"]) == len(changes)
    held = data["layers"][-1]
    assert all(layer["study"] is layer["stress"] is None for layer in data["layers"][:-1])
    study = json.loads(run_cli(binary, "study", fixture, "examples/operations/protect.csv", demand,
                               "--updates", "examples/updates/channel.json", "--capacity", capacity, "--json"))
    assert held["study"] == study
    stress = json.loads(run_cli(binary, "stress", fixture, "examples/operations/protect.csv", demand, delays,
                                "--updates", "examples/updates/channel.json", "--capacity", capacity, "--json"))
    assert held["stress"] == stress and stress["samples"][0]["change"] == study["change"]
    assert stress["searches"] == 2 * len(stress["samples"]) * study["baseline"]["totals"]["searches"]
    assert held["reference_layer"] == 1 and held["dispatch"]["total_hold_seconds"] == 240
    assert [data["trips"][item["trip"]]["id"] for item in held["operations"]] == ["F0833", "R0835", "L0850", "F0852"]
    for change in held["operations"]:
        assert change["at"] == change["before"] + change["hold_seconds"] + change["vehicle_seconds"]
        assert any(row["ride"]["trip"] == change["trip"] and row["at"] == change["at"]
                   and row["stop"] == change["stop"] for row in held["standard"]["board"])
    trials = 0
    for layer, flags in zip(data["layers"], changes):
        for mode, rider in [("standard", []), ("step_free", ["--step-free"])]:
            panel = layer[mode]
            audit(data, panel)
            for source, target, at in [("RID", "PARK", "07:56"), ("RID", "JB", "07:56"), ("DE", "ISL", "08:10"),
                                       ("RID", "HOS", "08:45"), ("RID", "PARK", "10:30"), ("DR", "PIER", "11:42")]:
                reverse = at > "08:30"
                direct = json.loads(run_cli(binary, "plan", fixture, source, target, "20261221", at,
                                            "--alternatives", 50, "--json", *flags, *rider, *(["--arrive-by"] if reverse else [])))
                offset = int((datetime.fromisoformat(f"2026-12-21T{at}") - base).total_seconds())
                lo, hi = (0, offset) if reverse else (offset, data["duration"])
                expected = []
                for item in direct["journeys"]:
                    dep = int((datetime.fromisoformat(item["departure"]) - base).total_seconds())
                    arr = int((datetime.fromisoformat(item["arrival"]) - base).total_seconds())
                    if dep >= lo and arr <= hi:
                        expected.append((hi - dep if reverse else arr - lo, item["rides"], item["walk_seconds"]))
                actual = panel_results(panel, indices[source], indices[target], lo, hi, reverse)
                assert actual == expected, (layer["name"], mode, source, target, at, actual, expected)
                trials += 1
            for stop in ["RID", "PIER", "ART", "JB"]:
                check_board(binary, data, panel, fixture, stop, flags + rider)
    return trials, sum(len(layer[k]["journeys"]) for k in ("standard", "step_free") for layer in data["layers"])


def main():
    parser = argparse.ArgumentParser(description="Cross-check offline atlas panels against fresh searches")
    parser.add_argument("--seed", type=int, default=1900)
    parser.add_argument("--cases", type=int, default=20)
    args = parser.parse_args()
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        checks, journeys = bracken(binary, Path(tmp))
        print(f"{journeys} journey chains, {checks} live CLI comparisons and onward calls from 40 boards passed")
        queries = sum(random_network(binary, Path(tmp), args.seed + i) for i in range(args.cases))
        print(f"{queries} atlas queries matched time-expanded results on {args.cases} mixed networks")


if __name__ == "__main__":
    main()

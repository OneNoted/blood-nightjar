import argparse
import csv
import json
import random
import subprocess
import tempfile
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from dispatch import local_time, reference, schedule
from oracle import Event, Graph, MIDNIGHT, ROOT, clock, date, run_cli, write_table


STOPS = "ABCD"


def network(folder, jobs, times):
    with (folder / "transfers.txt").open(newline="") as stream:
        rules = {(STOPS.index(row["from_stop_id"]), STOPS.index(row["to_stop_id"])): int(row["min_transfer_time"])
                 for row in csv.DictReader(stream)}
    rides = []
    for name, work in jobs.items():
        events = times[name]
        for j in range(len(work.stops)):
            start = Event(STOPS.index(work.stops[j]), events[2 * j + 1])
            for k in range(j + 1, len(work.stops)):
                end = Event(STOPS.index(work.stops[k]), events[2 * k])
                rides.append((start, end, name))
    return Graph(len(STOPS), [], rules, rides)


def seconds(value):
    return int((datetime.fromisoformat(value) - MIDNIGHT).total_seconds())


def groups_for(folder, anchor, seed):
    rng = random.Random(seed ^ 789)
    groups = []
    for origin in STOPS:
        ready = anchor + rng.randrange(-90, 900)
        for goal in STOPS:
            if origin == goal:
                continue
            for budget in (rng.randint(2, 20), rng.randint(25, 75)):
                groups.append((origin, goal, ready, budget, rng.randint(1, 16)))
    rng.shuffle(groups)
    write_table(folder, "groups", "group_id from_stop_id to_stop_id ready minutes passengers step_free",
                [(f"sample-{i}", a, b, clock(t), minutes, count, 0)
                 for i, (a, b, t, minutes, count) in enumerate(groups)])
    capacity = rng.randint(8, 24)
    write_table(folder, "capacity", "route_id capacity", [("r", capacity)])
    return groups, capacity


def exposure(intervals, capacity):
    events = Counter()
    for start, end, passengers in intervals:
        events[start] += passengers
        events[end] -= passengers
    aboard = peak = total = excess = previous = 0
    for at in sorted(events):
        total += (at - previous) * aboard
        excess += (at - previous) * max(0, aboard - capacity)
        previous = at
        aboard += events[at]
        peak = max(peak, aboard)
    assert aboard == 0
    return peak, total, excess


def review(report, graph, groups, jobs, times, capacity):
    expected = Counter()
    intervals = defaultdict(list)
    arrivals = []
    for i, (group, row) in enumerate(zip(groups, report["groups"], strict=True)):
        a, b, ready, minutes, count = group
        assert row["group_id"] == f"sample-{i}" and row["passengers"] == count
        expected["passengers"] += count
        candidates = graph.outcomes(STOPS.index(a), STOPS.index(b), ready)
        journey = row["journey"]
        if not candidates or candidates[0][0] > ready + minutes * 60:
            assert journey is None and row["origin_wait_seconds"] is None
            expected["unserved"] += count
            arrivals.append(None)
            continue
        arrival, rides, walk = candidates[0]
        arrivals.append(arrival)
        assert journey and (seconds(journey["arrival"]), journey["rides"], journey["walk_seconds"]) == candidates[0]
        expected["served"] += count
        expected["walk_seconds"] += walk * count
        expected["boardings"] += rides * count
        prior = ready
        stop = a
        for leg in journey["legs"]:
            start, end = seconds(leg["departure"]), seconds(leg["arrival"])
            assert prior <= start <= end and leg["from"]["stop_id"] == stop
            expected["wait_seconds"] += count * (start - prior)
            prior = end
            stop = leg["to"]["stop_id"]
            if not (run := leg["run"]):
                continue
            name = run["trip_id"]
            first, last = run["board_sequence"] // 10, run["alight_sequence"] // 10
            assert jobs[name].stops[first] == leg["from"]["stop_id"] and jobs[name].stops[last] == stop
            assert (times[name][first * 2 + 1], times[name][last * 2]) == (start, end)
            intervals[name].append((start, end, count))
            expected["ride_seconds"] += count * (end - start)
        assert prior == arrival and stop == b
    assert report["totals"]["searches"] == len(STOPS)
    for key, value in expected.items():
        assert report["totals"][key] == value, (key, value, report["totals"])
    loads = report["loads"]
    assert loads["checked_runs"] == len(intervals) == len(loads["runs"])
    overloaded = extra = peak_excess = 0
    for load in loads["runs"]:
        name = load["trip_id"]
        peak, total, excess = exposure(intervals.pop(name), capacity)
        assert (peak, total, excess) == (load["peak"], load["passenger_seconds"], load["excess_passenger_seconds"])
        assert load["capacity"] == capacity
        assert max(row["onward"] for row in load["calls"]) == peak and load["calls"][-1]["onward"] == 0
        overloaded += peak > capacity
        peak_excess = max(peak_excess, peak - capacity)
        extra += excess
    assert not intervals
    assert (overloaded, extra, peak_excess) == (loads["overloaded_runs"], loads["excess_passenger_seconds"], loads["peak_excess"])
    return arrivals


def compare(study, before, after, groups):
    counts = Counter()
    for a, b, group, row in zip(before, after, groups, study["groups"], strict=True):
        count = group[-1]
        assert row["before"] == (local_time(a) if a is not None else None)
        assert row["after"] == (local_time(b) if b is not None else None)
        if a is None:
            outcome = "unavailable" if b is None else "gained"
        elif b is None:
            outcome = "lost"
        else:
            outcome = "same" if a == b else "earlier" if a > b else "later"
            counts["comparable"] += count
            counts["added_seconds"] += max(0, b - a) * count
            counts["saved_seconds"] += max(0, a - b) * count
            counts["net_saved_seconds"] += (a - b) * count
        assert row["outcome"] == outcome
        counts[outcome] += count
    assert all(value == counts[key] for key, value in study["change"].items())


def exercise(binary, folder, seed):
    jobs, requests, turn, anchor = schedule(folder, seed)
    groups, capacity = groups_for(folder, anchor, seed)
    policy = folder / "dispatch.txt"
    source = folder / "groups.txt"
    flags = ["--json", "--updates", folder / "delay.json", "--capacity", folder / "capacity.txt"]
    study = json.loads(run_cli(binary, "study", folder, policy, source, *flags))
    baseline = {name: job.times for name, job in jobs.items()}
    revised = reference(jobs, requests, turn)
    results = []
    for key, times, options in [("baseline", baseline, []), ("proposed", revised, ["--dispatch", policy])]:
        report = json.loads(run_cli(binary, "demand", folder, date(0), source, *flags, *options))
        assert report["totals"] == study[key]["totals"] and report["dispatch"] == study[key]["dispatch"]
        graph = network(folder, jobs, times)
        results.append(review(report, graph, groups, jobs, times, capacity))
    compare(study, *results, groups)
    return len(groups)


def main():
    parser = argparse.ArgumentParser(description="Check demand against passenger journeys and onboard time intervals")
    parser.add_argument("--cases", type=int, default=24)
    parser.add_argument("--seed", type=int, default=246)
    args = parser.parse_args()
    if args.cases < 1:
        parser.error("--cases must be positive")
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    total = 0
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        for i in range(args.seed, args.seed + args.cases):
            try:
                total += exercise(binary, Path(tmp), i)
            except AssertionError as issue:
                raise AssertionError(f"passenger mismatch at seed {i}") from issue
    print(f"{2 * total} group assignments, {total} comparisons and all vehicle load intervals matched")


if __name__ == "__main__":
    main()

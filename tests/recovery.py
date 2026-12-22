import argparse
import itertools
import json
import random
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from oracle import (
    DAY, MIDNIGHT, ROOT, Constraints, add_scopes, apply_closures, build_case, clock, date, run_cli,
)


def absolute(value):
    return int((datetime.fromisoformat(value) - MIDNIGHT).total_seconds())


def choose_transfer(graph, at, reverse):
    search = graph.reversed() if reverse else graph
    for a, b in itertools.permutations(range(graph.size), 2):
        paths = search.outcomes(a, b, -at if reverse else at)
        if paths and paths[0][1] > 1:
            return (b, a) if reverse else (a, b)
    return None


def audit_changes(report, graph, dst, late):
    original = report["plan"]["journeys"][0]
    legs = original["legs"]
    sequence = [i for i, leg in enumerate(legs) if leg["run"]]
    assert len(sequence) - 1 == len(report["changes"]) > 0
    for i, issue in enumerate(report["changes"]):
        before, after = sequence[i:i + 2]
        arriving, departing = legs[before], legs[after]
        assert [issue["inbound_leg"], issue["onward_leg"]] == [before, after]
        used = sum(absolute(leg["arrival"]) - absolute(leg["departure"])
                   for leg in legs[:before] if not leg["run"])
        assert issue["spent_rides"] == i + 1 and issue["spent_walk_seconds"] == used
        transferred = sum(absolute(leg["arrival"]) - absolute(leg["departure"])
                          for leg in legs[before + 1:after])
        stop, other = int(arriving["to"]["stop_id"]), int(departing["from"]["stop_id"])
        inbound, onward = arriving["run"]["trip_id"], departing["run"]["trip_id"]
        minimum = graph.transfer(stop, other, inbound, onward)
        required = max(minimum, transferred, graph.limits.minimum) + graph.limits.buffer
        margin = absolute(departing["departure"]) - absolute(arriving["arrival"]) - required
        extra = margin + 1 if late is None else late
        assert issue["spare_seconds"] == margin and issue["extra_seconds"] == extra
        assert issue["connection_possible"] == (margin >= extra)
        available = absolute(arriving["arrival"]) + extra
        assert absolute(issue["available"]) == available
        answers = graph.outcomes(stop, dst, available, prior_trip=inbound, spent_rides=i + 1, spent_walk=used)
        cutoff = absolute(report["cutoff"])
        expected = [(t, r - i - 1, w - used) for t, r, w in answers if t <= cutoff]
        actual = []
        for row in issue["remaining"]:
            assert absolute(row["departure"]) == available
            assert int(row["from_stop_id"]) == stop and int(row["to_stop_id"]) == dst
            actual.append((absolute(row["arrival"]), row["rides"], row["walk_seconds"]))
        assert actual == expected[:50], (issue, actual, expected)
        delta = expected[0][0] - absolute(original["arrival"]) if expected else None
        assert issue["arrival_change_seconds"] == delta
    return len(sequence) - 1


def trial(binary, root, seed):
    graph, src, dst, start, trips = build_case(root, seed, updated=True)
    add_scopes(root, graph, trips, seed)
    flags = ["--json", "--alternatives", 50, "--updates", root / "updates.json"]
    if seed % 3 == 0:
        apply_closures(root, graph, trips, seed, src, dst)
        flags.extend(["--scenario", root / "closures.txt"])
    rng = random.Random(seed ^ 0x141)
    graph.limits = Constraints(rng.choice([0, 30, 75]), rng.choice([0, 15, 60]), rng.choice([2, 4, 8]),
                               rng.choice([60, 300, 1800]))
    limits = graph.limits
    flags.extend(["--max-rides", limits.rides, "--max-walk", limits.walk, "--buffer", limits.buffer,
                  "--min-change", limits.minimum])
    reverse = bool(seed % 2)
    at = start + 3600 if reverse else start
    pair = choose_transfer(graph, at, reverse)
    if pair is None:
        return 0
    src, dst = pair
    late = rng.choice([None, 0, 30, 90, 300])
    if late is not None:
        flags.extend(["--late", late])
    if reverse:
        flags.extend(["--arrive-by", "--overrun", "60"])
    report = json.loads(run_cli(binary, "recover", root, src, dst, date(at // DAY), clock(at % DAY), *flags))
    try:
        return audit_changes(report, graph, dst, late)
    except AssertionError as error:
        raise AssertionError(f"case {seed} from {src} to {dst}, reverse {reverse}, late {late}") from error


def bracken(binary):
    args = ("recover", "examples/bracken", "RID", "PARK", "20261221", "09:00",
            "--arrive-by", "--step-free", "--json")
    strict = json.loads(run_cli(binary, *args))
    assert all(not x["remaining"] for x in strict["changes"])
    relaxed = json.loads(run_cli(binary, *args, "--overrun", 30))
    changes = relaxed["changes"]
    assert [row["extra_seconds"] for row in changes] == [31, 61]
    assert [row["spent_walk_seconds"] for row in changes] == [0, 270]
    assert [row["arrival_change_seconds"] for row in changes] == [1680, 1680]
    assert changes[0]["remaining"][0]["legs"][0]["pathways"][0]["mode"] == "lift"
    same = json.loads(run_cli(binary, *args, "--late", 30))
    assert all(item["connection_possible"] and item["arrival_change_seconds"] == 0 for item in same["changes"])


def main():
    parser = argparse.ArgumentParser(description="Check setback searches against a time-expanded reference graph")
    parser.add_argument("--cases", type=int, default=45)
    parser.add_argument("--seed", type=int, default=2600)
    args = parser.parse_args()
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    bracken(binary)
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as directory:
        checks = [trial(binary, Path(directory), i) for i in range(args.seed, args.seed + args.cases)]
    print(f"{sum(checks)} missed or retained connections on {sum(x > 0 for x in checks)} connecting networks matched")


if __name__ == "__main__":
    main()

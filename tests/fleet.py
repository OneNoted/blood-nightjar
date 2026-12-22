import argparse
import itertools
import json
import random
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

from oracle import ROOT, clock, date, run_cli, write_table


class Job(NamedTuple):
    trip: str
    agency: str
    mode: str
    origin: str
    destination: str
    start: int
    end: int


def movement(before, after, moves):
    if (before.agency, before.mode) != (after.agency, after.mode):
        return None
    if before.destination == after.origin:
        return 0
    return moves.get((before.mode, before.destination, after.origin))


def minimum(jobs, moves, turnaround):
    @lru_cache(None)
    def assign(index, tails):
        if index == len(jobs):
            return len(tails)
        after = jobs[index]
        best = assign(index + 1, tails + (index,))
        for i, current in enumerate(tails):
            before = jobs[current]
            seconds = movement(before, after, moves)
            if seconds is None or before.end + seconds + turnaround > after.start:
                continue
            best = min(best, assign(index + 1, tails[:i] + tails[i + 1:] + (index,)))
        return best

    return assign(0, ())


def specimen(folder, seed):
    rng = random.Random(seed)
    stops = "ABCD"
    routes = [("a", "One", "bus", 3), ("b", "One", "bus", 3), ("c", "Two", "bus", 3), ("d", "One", "rail", 2)]
    write_table(folder, "stops", "stop_id stop_name", [(name, f"Terminal {name}") for name in stops])
    write_table(folder, "agency", "agency_id agency_name agency_timezone",
                [("One", "Hill", "UTC"), ("Two", "Port", "UTC")])
    write_table(folder, "calendar_dates", "service_id date exception_type", [("s", date(0), 1)])
    write_table(folder, "routes", "route_id agency_id route_type route_short_name",
                [(route, agency, kind, route.upper()) for route, agency, _, kind in routes])
    moves = {}
    if seed % 4:
        for mode in ("bus", "rail"):
            for start, end in itertools.permutations(stops, 2):
                if rng.random() < 0.55:
                    moves[mode, start, end] = rng.randrange(1, 6) * 60
        write_table(folder, "moves", "mode from_stop_id to_stop_id seconds",
                    [(*key, seconds) for key, seconds in moves.items()])
    turnaround = rng.choice([0, 0, 60, 120, 300])
    jobs, trips, calls = [], [], []
    anchor = rng.choice([0, 8 * 3600, 23 * 3600 + 3000])
    for i in range(rng.randint(5, 10)):
        trip = f"R{i}"
        route, agency, mode, _ = rng.choice(routes[:2] if seed % 3 else routes)
        a, b = rng.sample(stops, 2)
        start = anchor + rng.randrange(24) * 60
        depart = start + rng.choice([0, 0, 30, 60])
        arrive = depart + rng.randrange(1, 8) * 60
        end = arrive + rng.choice([0, 0, 30])
        jobs.append(Job(trip, agency, mode, a, b, start, end))
        trips.append((trip, route, "s", f"b{rng.randint(1, 3)}"))
        calls.extend([(trip, a, 1, clock(start), clock(depart)), (trip, b, 2, clock(arrive), clock(end))])
    write_table(folder, "trips", "trip_id route_id service_id block_id", trips)
    write_table(folder, "stop_times", "trip_id stop_id stop_sequence arrival_time departure_time", calls)
    return sorted(jobs, key=lambda job: job.start), moves, turnaround


def exercise(binary, folder, seed):
    jobs, moves, turnaround = specimen(folder, seed)
    extra = ["--moves", folder / "moves.txt"] if moves else []
    report = json.loads(run_cli(binary, "fleet", folder, date(0), "--turnaround", turnaround, "--json", *extra))
    expected = minimum(jobs, moves, turnaround)
    assert report["vehicles"] == len(report["duties"]) == expected, (seed, expected, report)
    assert sum(group["vehicles"] for group in report["classes"]) == expected
    assert sum(group["runs"] for group in report["classes"]) == len(jobs)
    assert sum(group["occupied_seconds"] for group in report["classes"]) == sum(job.end - job.start for job in jobs)
    remaining = {job.trip: job for job in jobs}
    empty = spare = 0
    for duty in report["duties"]:
        assert duty["runs"]
        previous = None
        for row in duty["runs"]:
            job = remaining.pop(row["trip_id"])
            assert (row["occupied_from"], row["occupied_until"]) == (clock(job.start), clock(job.end))
            assert (row["from_stop_id"], row["to_stop_id"]) == (job.origin, job.destination)
            assert (row["agency_id"], row["mode"]) == (job.agency, job.mode)
            turn = row["turn_before"]
            if previous:
                move = movement(previous, job, moves)
                assert move is not None
                margin = job.start - previous.end - move - turnaround
                assert margin >= 0 and turn["margin_seconds"] == margin
                assert turn["movement_seconds"] == move and turn["status"] == "ready"
                empty += move
                spare += margin
            else:
                assert turn is None
            previous = job
    assert not remaining
    assert sum(group["movement_seconds"] for group in report["classes"]) == empty
    assert sum(group["spare_seconds"] for group in report["classes"]) == spare


def main():
    parser = argparse.ArgumentParser(description="Enumerate valid assignments on tiny vehicle scheduling problems")
    parser.add_argument("--cases", type=int, default=64)
    parser.add_argument("--seed", type=int, default=1141)
    args = parser.parse_args()
    if args.cases < 1:
        parser.error("--cases must be positive")
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        for seed in range(args.seed, args.seed + args.cases):
            exercise(binary, Path(tmp), seed)
    print(f"{args.cases} minimum fleet sizes and reconstructed duties matched exhaustive assignment")


if __name__ == "__main__":
    main()

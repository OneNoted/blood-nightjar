import json
import random
import subprocess
import tempfile
from collections import defaultdict
from datetime import timedelta
from pathlib import Path

from oracle import DAY, MIDNIGHT, ROOT, clock, date, run_cli, write_table


def timestamp(seconds):
    return (MIDNIGHT + timedelta(seconds=seconds)).isoformat()


def specimen(folder, seed):
    rng = random.Random(seed)
    write_table(folder, "stops", "stop_id stop_name location_type parent_station",
                [("P", "Rail", 0, "S"), ("Q", "Coach", 0, "S"), ("S", "Exchange", 1, None), ("D", "Pier", 0, None)])
    write_table(folder, "routes", "route_id route_type route_short_name", [("r", 2, "R"), ("b", 3, "B")])
    write_table(folder, "calendar_dates", "service_id date exception_type", [(d, date(d), 1) for d in (-1, 0)])
    trips, calls, bands = [], [], []
    expected = defaultdict(list)
    for i in range(24):
        trip = f"T{i}"
        day = rng.choice([-1, 0])
        stop, direction = rng.choice(["P", "Q"]), rng.choice([None, 0, 1])
        route = rng.choice(["r", "b"])
        trips.append((trip, route, day, direction))
        first = rng.randrange(61) * 90
        step = rng.choice([30, 60, 120, 330, 600, 900])
        repeat = rng.choice([1, 1, 6, 12, 21])
        departure = first - day * DAY
        estimated = repeat > 1 and rng.randrange(2) == 1
        if repeat > 1:
            bands.append((trip, clock(departure), clock(departure + repeat * step), step, int(not estimated)))
            departure = 0
        calls.extend([(trip, stop, 1, clock(departure), clock(departure)),
                      (trip, "D", 2, clock(departure + 720), clock(departure + 720))])
        for at in range(first, first + repeat * step, step):
            if 900 <= at <= 5400:
                expected[stop, route, direction].append((at, estimated))
    write_table(folder, "trips", "trip_id route_id service_id direction_id", trips)
    write_table(folder, "stop_times", "trip_id stop_id stop_sequence arrival_time departure_time", calls)
    write_table(folder, "frequencies", "trip_id start_time end_time headway_secs exact_times", bands)
    return expected


def verify_row(row, events):
    unique = sorted({at for at, _ in events})
    gaps = list(zip([900, *unique], [*unique, 5400]))
    lo, hi = max(gaps, key=lambda gap: gap[1] - gap[0])
    headway = (unique[-1] - unique[0]) / (len(unique) - 1) if len(unique) > 1 else None
    covered = unique[-1] - 900
    wait = sum((b - a) ** 2 for a, b in gaps[:-1]) / (2 * covered) if covered else None
    assert row["mean_headway_seconds"] == headway and row["mean_wait_seconds"] == wait
    assert row["longest_gap_seconds"] == hi - lo and row["gap_start"] == timestamp(lo) and row["gap_end"] == timestamp(hi)
    assert row["first"] == timestamp(unique[0]) and row["last"] == timestamp(unique[-1])
    assert row["distinct_times"] == len(unique) and row["unserved_tail_seconds"] == 5400 - unique[-1]
    assert row["scheduled_departures"] == row["departures"] == len(events)
    assert row["estimated_departures"] == sum(estimate for _, estimate in events)


def main():
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    total = 0
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        folder = Path(tmp)
        for seed in range(48):
            expected = specimen(folder, seed)
            report = json.loads(run_cli(binary, "headways", folder, "S", date(0), "00:15", 75, "--json"))
            for row in report["groups"]:
                key = row["stop_id"], row["route_id"], row["direction_id"]
                verify_row(row, expected.pop(key))
                total += 1
            assert not expected, (seed, expected)
    print(f"{total} headway groups matched independently expanded departure times")


if __name__ == "__main__":
    main()

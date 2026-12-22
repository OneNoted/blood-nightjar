import argparse
import itertools
import json
import random
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path

from oracle import MIDNIGHT, ROOT, clock, date, run_cli, write_table


@dataclass
class Work:
    stops: list[str]
    times: list[int]
    block: str
    incoming: str = ""
    move: int = 0


@dataclass(frozen=True)
class Request:
    source: str
    arrival: int
    target: str
    departure: int
    seconds: int
    cap: int


def schedule(folder, seed):
    rng = random.Random(seed)
    names = "ABCD"
    anchor = rng.choice([8 * 3600, 23 * 3600 + 51 * 60, 25 * 3600])
    turn = rng.choice([0, 60, 120, 300])
    minimum = {(a, b): rng.randrange(0, 210) for a, b in itertools.product(names, repeat=2)}
    moves = {(a, b): rng.randint(15, 180) for a, b in itertools.permutations(names, 2)}
    jobs, tails = {}, {}
    trips, times, revisions = [], [], []
    for i in range(rng.randint(6, 12)):
        name = f"R{i}"
        block = rng.choice(["red", "blue", "green", "", ""])
        stops = rng.sample(names, rng.randint(2, 4))
        calls = []
        time = anchor + 5 * 60 * i
        for seq, stop in enumerate(stops):
            depart = time + rng.randint(0, 45)
            times.append((name, stop, 10 * seq, clock(time), clock(depart)))
            calls.extend([time, depart])
            time = depart + rng.randint(90, 300)
        trips.append((name, "r", "s", block))
        delay = rng.choice([0, 0, rng.randint(-90, 550)])
        if delay:
            update = {"trip": {"tripId": name, "startDate": date(0)}, "delay": delay}
            revisions.append({"id": f"change-{name}", "tripUpdate": update})
        job = Work(stops, [t + delay for t in calls], block)
        if block:
            if block in tails:
                job.incoming = tails[block]
                job.move = moves.get((jobs[job.incoming].stops[-1], stops[0]), 0)
            tails[block] = name
        jobs[name] = job
    requests = []
    for i, (name, job) in enumerate(jobs.items()):
        if not i:
            continue
        origins = list(jobs)[max(0, i - 3):i]
        for j, stop in enumerate(job.stops[:-1]):
            cap = rng.choice([0, 30, 120, 240, 450])
            for incoming in rng.sample(origins, rng.randint(1, len(origins))):
                source = jobs[incoming]
                k = rng.randrange(1, len(source.stops))
                requests.append(Request(incoming, k, name, j, minimum[source.stops[k], stop], cap))
    rng.shuffle(trips)
    rng.shuffle(times)
    rng.shuffle(requests)
    write_table(folder, "stops", "stop_id stop_name", [(s, f"Stop {s}") for s in names])
    write_table(folder, "calendar_dates", "service_id date exception_type", [("s", date(0), 1)])
    write_table(folder, "routes", "route_id route_type route_short_name", [("r", 3, "Bus")])
    write_table(folder, "trips", "trip_id route_id service_id block_id", trips)
    write_table(folder, "stop_times", "trip_id stop_id stop_sequence arrival_time departure_time", times)
    write_table(folder, "moves", "mode from_stop_id to_stop_id seconds", [("bus", *k, v) for k, v in moves.items()])
    write_table(folder, "transfers", "from_stop_id to_stop_id transfer_type min_transfer_time",
                [(*k, 2, v) for k, v in minimum.items()])
    write_table(folder, "requests", "from_trip_id from_sequence to_trip_id to_sequence max_hold_seconds step_free",
                [(r.source, 10 * r.arrival, r.target, 10 * r.departure, r.cap, 0) for r in requests])
    write_table(folder, "dispatch", "service_date turnaround_seconds moves connections",
                [(date(0), turn, "moves.txt", "requests.txt")])
    header = {"gtfsRealtimeVersion": "2.0", "timestamp": "1000"}
    (folder / "delay.json").write_text(json.dumps({"header": header, "entity": revisions}))
    return jobs, requests, turn, anchor


def reference(jobs, requests, turn):
    times = {key: value.times for key, value in jobs.items()}
    incoming = {}
    for request in requests:
        incoming.setdefault((request.target, request.departure), []).append(request)
    for _ in range(1 + sum(len(row) for row in times.values())):
        projected = {}
        for key, work in jobs.items():
            first = work.times[0]
            if work.incoming:
                first = max(first, times[work.incoming][-1] + work.move + turn)
            row = [first]
            for i in range(1, len(work.times)):
                event = times[key][i - 1] + work.times[i] - work.times[i - 1]
                earliest = event
                if i % 2:
                    for request in incoming.get((key, i // 2), []):
                        ready = times[request.source][2 * request.arrival] + request.seconds
                        if ready - earliest <= request.cap:
                            event = max(event, ready)
                row.append(event)
            projected[key] = row
        if projected == times:
            return times
        times = projected
    raise AssertionError("event clocks did not settle")


def baseline_departure(work, final, call):
    return final[2 * call] + work.times[2 * call + 1] - work.times[2 * call]


def verify_shifts(report, jobs, solved):
    shifts = {shift["trip_id"]: shift for shift in report["shifts"]}
    assert len(shifts) == len(report["shifts"])
    total = held = extra = 0
    for name, row in solved.items():
        job = jobs[name]
        delay = row[-1] - job.times[-1]
        if not delay:
            assert name not in shifts
            continue
        shift = shifts.pop(name)
        total += delay
        assert shift["start_delay_seconds"] == row[0] - job.times[0]
        assert shift["delay_seconds"] == delay and shift["movement_seconds"] == job.move
        assert shift["occupied_until"] == clock(row[-1]) and shift["occupied_from"] == clock(row[0])
        assert shift["block_id"] == job.block and shift["predecessor"] == job.incoming
        expected = []
        for i, stop in enumerate(job.stops):
            before, after = baseline_departure(job, row, i), row[2 * i + 1]
            if after > before:
                expected.append({"sequence": i * 10, "stop_id": stop, "extra_seconds": after - before,
                                 "before": clock(before), "after": clock(after)})
                held += 1
                extra += after - before
        assert shift["holds"] == expected
    assert not shifts and report["total_shift_seconds"] == total
    assert report["held_departures"] == held and report["total_hold_seconds"] == extra
    return held


def verify_decisions(report, requests, jobs, solved):
    for decision, request in zip(report["decisions"], requests, strict=True):
        ready = solved[request.source][2 * request.arrival] + request.seconds
        final = solved[request.target]
        before = baseline_departure(jobs[request.target], final, request.departure)
        after = final[2 * request.departure + 1]
        status = "ready" if ready <= before else "held" if ready <= after else "too_late"
        assert decision["status"] == status
        assert decision["margin_before_seconds"] == before - ready
        assert decision["margin_after_seconds"] == after - ready
        assert decision["extra_seconds"] == after - before <= request.cap


def local_time(seconds):
    return (MIDNIGHT + timedelta(seconds=seconds)).isoformat()


def verify_board(binary, folder, extra, jobs, solved, anchor, stop):
    board = json.loads(run_cli(binary, "board", folder, stop, date(0), clock(anchor - 300), 100,
                               "--calls", "--dispatch", folder / "dispatch.txt", *extra))
    observed = {}
    for entry in board["departures"]:
        name = entry["run"]["trip_id"]
        observed[name] = (entry["departure"], [(c["arrival"], c["departure"]) for c in entry["calls"]])
    expected = {}
    for name, job in jobs.items():
        if stop not in job.stops[:-1]:
            continue
        at = 2 * job.stops.index(stop) + 1
        row = solved[name]
        expected[name] = (local_time(row[at]), [(local_time(row[i]), local_time(row[i + 1]))
                                               for i in range(at + 1, len(row), 2)])
    assert observed == expected


def main():
    parser = argparse.ArgumentParser(description="Compare dispatch with repeated updates to every timetable event")
    parser.add_argument("--cases", type=int, default=36)
    parser.add_argument("--seed", type=int, default=950)
    args = parser.parse_args()
    if args.cases < 1:
        parser.error("--cases must be positive")
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    total = held = 0
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        folder = Path(tmp)
        for seed in range(args.seed, args.seed + args.cases):
            jobs, requests, turnaround, anchor = schedule(folder, seed)
            solved = reference(jobs, requests, turnaround)
            extra = ["--updates", folder / "delay.json", "--json"]
            report = json.loads(run_cli(binary, "dispatch", folder, folder / "dispatch.txt", *extra))
            try:
                held += verify_shifts(report, jobs, solved)
                verify_decisions(report, requests, jobs, solved)
                verify_board(binary, folder, extra, jobs, solved, anchor, "ABCD"[seed % 4])
                total += len(requests)
            except AssertionError as error:
                raise AssertionError(f"dispatch mismatch at seed {seed}") from error
    print(f"{total} decisions, {held} bounded holds and {args.cases} boards matched independent event simulation")


if __name__ == "__main__":
    main()

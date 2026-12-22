import argparse
import csv
import heapq
import itertools
import json
import random
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
MIDNIGHT = datetime(2026, 12, 25)
DAY = 86400
INF = 10**12


class Event(NamedTuple):
    stop: int
    time: int


@dataclass(frozen=True)
class Constraints:
    minimum: int = 0
    buffer: int = 0
    rides: int = INF
    walk: int = INF


@dataclass
class Graph:
    size: int
    paths: list[tuple[int, int, int]]
    rules: dict[tuple[int, int], int | None]
    rides: list[tuple[Event, Event, str]]

    blocked: frozenset[int] = frozenset()
    limits: Constraints = Constraints()
    exceptions: dict[tuple[int, int, str, str], int | None] = field(default_factory=dict)

    def transfer(self, a, b, first, second):
        return self.exceptions.get((a, b, first, second), self.rules.get((a, b), -1))

    def distances(self):
        cost = [[INF] * self.size for _ in range(self.size)]
        for node in range(self.size):
            cost[node][node] = 0
        for i, (a, b, seconds) in enumerate(self.paths):
            if i in self.blocked:
                continue
            cost[a][b] = min(cost[a][b], seconds)
        for k, i, j in itertools.product(range(self.size), repeat=3):
            cost[i][j] = min(cost[i][j], cost[i][k] + cost[k][j])
        return cost

    def reversed(self):
        return Graph(
            self.size,
            [(b, a, cost) for a, b, cost in self.paths],
            {(b, a): minimum for (a, b), minimum in self.rules.items()},
            [(Event(b.stop, -b.time), Event(a.stop, -a.time), trip) for a, b, trip in self.rides],
            self.blocked,
            self.limits,
            {(b, a, y, x): minimum for (a, b, x, y), minimum in self.exceptions.items()},
        )

    def outcomes(self, src, dst, start, require_ride=False, *, prior_trip="", spent_rides=0, spent_walk=0):
        walk = self.distances()
        candidates = set()
        heap = [(spent_rides, spent_walk, Event(src, start), prior_trip)]
        least_walked = {}
        while heap:
            rides, walked, event, prior = heapq.heappop(heap)
            key = event, prior
            if least_walked.get(key, INF) <= walked:
                continue
            least_walked[key] = walked
            home = walk[event.stop][dst]
            if (rides or not require_ride) and event.time + home <= start + DAY and walked + home <= self.limits.walk:
                candidates.add((event.time + home, rides, walked + home))
            if rides >= self.limits.rides:
                continue
            for board, alight, trip in self.rides:
                distance = duration = walk[event.stop][board.stop]
                minimum = self.transfer(event.stop, board.stop, prior, trip)
                if rides and minimum != -1:
                    if minimum is None:
                        continue
                    if distance == INF:
                        distance = minimum
                    duration = max(distance, minimum)
                if rides:
                    duration = max(duration, self.limits.minimum) + self.limits.buffer
                if event.time + duration <= board.time and walked + distance <= self.limits.walk:
                    heapq.heappush(heap, (rides + 1, walked + distance, alight, trip))
        best = []
        for label in sorted(candidates):
            if not any(n <= label[1] and w <= label[2] for _, n, w in best):
                best.append(label)
        return best

    def profile(self, src, dst, start, end):
        walk = self.distances()[src]
        possible = {board.time - walk[board.stop] for board, _, _ in self.rides}
        earliest = end + 1
        pairs = []
        for departure in sorted(possible, reverse=True):
            if start <= departure <= end:
                outcomes = self.outcomes(src, dst, departure, require_ride=True)
                if outcomes and outcomes[0][0] < earliest:
                    earliest = outcomes[0][0]
                    pairs.append((departure, earliest))
        return list(reversed(pairs)), walk[dst] if walk[dst] <= min(end - start, self.limits.walk) else None


def date(day):
    return (MIDNIGHT + timedelta(days=day)).strftime("%Y%m%d")


def clock(seconds):
    return f"{seconds // 3600:02}:{seconds // 60 % 60:02}:{seconds % 60:02}"


def seconds(stamp):
    return int((datetime.strptime(stamp, "%Y%m%d %H:%M:%S") - MIDNIGHT).total_seconds())


def write_table(folder, name, columns, rows):
    with (folder / f"{name}.txt").open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(columns.split())
        writer.writerows(rows)


def disruptions(rng, entities, trip, day, first, repeat, step, stops):
    runs = []
    for index in range(repeat):
        start = first + index * step
        action = rng.choice(["schedule", "delay", "skip", "cancel", "schedule"])
        if action == "schedule":
            runs.append((day * DAY + start, None))
            continue
        descriptor = {"tripId": trip, "startDate": date(day), "startTime": clock(start)}
        change = {"trip": descriptor}
        entities.append({"id": f"change-{trip}-{index}", "tripUpdate": change})
        if action == "cancel":
            descriptor["scheduleRelationship"] = "CANCELED"
            continue
        delay = max(-start, rng.choice([-60, 30, 120, 450]))
        change["delay"] = delay
        skip = None
        if action == "skip":
            skip = rng.randrange(stops)
            change["stopTimeUpdate"] = [{"stopSequence": skip * 10, "scheduleRelationship": "SKIPPED"}]
        runs.append((day * DAY + start + delay, skip))
    return runs


def apply_closures(folder, graph, trips, seed, src, dst):
    rng = random.Random(seed ^ 0x184)
    trip = rng.choice(trips)[0]
    rows = [("trip", trip, "Vehicle failure")]
    stop = None
    blocked = set()
    if rng.randrange(2):
        stop = rng.choice([node for node in range(graph.size) if node not in (src, dst)])
        rows.append(("stop", stop, "Platform works"))
        blocked.update(i for i, (a, b, _) in enumerate(graph.paths) if stop in (a, b))
    if graph.paths:
        path = rng.randrange(len(graph.paths))
        rows.append(("pathway", f"p{path}", "Closed gate"))
        blocked.add(path)
    write_table(folder, "closures", "kind id reason", rows)
    before = graph.distances()
    graph.blocked = frozenset(blocked)
    after = graph.distances()
    graph.rides = [(a, b, t) for a, b, t in graph.rides if t != trip and stop not in (a.stop, b.stop)]
    for rules in [graph.rules, graph.exceptions]:
        for pair in rules:
            a, b = pair[:2]
            if before[a][b] < INF and after[a][b] == INF:
                rules[pair] = None
    return [f"Closed {kind} {key}  {reason}" for kind, key, reason in rows]


def add_scopes(folder, graph, trips, seed):
    rng = random.Random(seed ^ 0xC93)
    lines = {t: ("r", "q")[i % 2] for i, (t, _, _) in enumerate(trips)}
    write_table(folder, "routes", "route_id route_type route_short_name", [("r", 2, "R"), ("q", 3, "Q")])
    write_table(folder, "trips", "trip_id route_id service_id", [(t, lines[t], day) for t, _, day in trips])
    rows = [(a, b, 3 if m is None else 2, m, "", "", "", "") for (a, b), m in graph.rules.items()]
    active = {(arrive.stop, depart.stop, first, second)
              for _, arrive, first in graph.rides for depart, _, second in graph.rides
              if 0 <= depart.time - arrive.time <= 1200 and first != second}
    seen = set()
    for a, b, first, second in rng.sample(sorted(active), min(20, len(active))):
        if (a, b) in seen:
            continue
        seen.add((a, b))
        x, y = lines[first], lines[second]
        for selectors in [(x, y, "", ""), ("", "", first, ""), ("", "", first, second)]:
            if rng.randrange(4) == 0:
                continue
            minimum = rng.choice([None, 0, 20, 200, 540, None])
            rows.append((a, b, 3 if minimum is None else 2, minimum, *selectors))
            for left, right in itertools.product(lines, repeat=2):
                actual = (lines[left], lines[right], left, right)
                if all(not wanted or wanted == value for wanted, value in zip(selectors, actual)):
                    graph.exceptions[a, b, left, right] = minimum
    rng.shuffle(rows)
    columns = "from_stop_id to_stop_id transfer_type min_transfer_time from_route_id to_route_id from_trip_id to_trip_id"
    write_table(folder, "transfers", columns, rows)


def build_case(folder, seed, updated):
    rng = random.Random(seed)
    size = rng.randint(3, 7)
    src, dst = rng.sample(range(size), 2)
    start = rng.choice([240, 8 * 3600, DAY - 600]) + rng.randrange(60)
    pairs = list(itertools.permutations(range(size), 2))
    paths = [(a, b, rng.choice([0, 60, 120, 420])) for a, b in rng.sample(pairs, rng.randrange(size))]
    rules = {
        pair: rng.choice([None, 0, 30, 180])
        for pair in rng.sample(list(itertools.product(range(size), repeat=2)), rng.randrange(2 * size))
    }
    write_table(folder, "stops", "stop_id stop_name", [(i, f'Stop "{i}", Bay') for i in range(size)])
    write_table(folder, "routes", "route_id route_type route_short_name", [("r", 2, "R")])
    write_table(folder, "calendar_dates", "service_id date exception_type", [(d, date(d), 1) for d in (-1, 0, 1)])
    write_table(folder, "pathways", "pathway_id from_stop_id to_stop_id pathway_mode is_bidirectional traversal_time",
                [(f"p{i}", a, b, 1, 0, w) for i, (a, b, w) in enumerate(paths)])
    write_table(folder, "transfers", "from_stop_id to_stop_id transfer_type min_transfer_time",
                [(a, b, 3 if m is None else 2, m) for (a, b), m in rules.items()])
    rides, trips, calls, bands = [], [], [], []
    entities = []
    live = random.Random(seed ^ 0xD05)
    for t in range(rng.randint(5, 14)):
        trip = f"T{t}"
        base = start + rng.randrange(-8, 24) * 60
        day = base // DAY
        if 0 <= base % DAY < 1200 and day >= 0 and rng.random() < 0.6:
            day -= 1
        trips.append((trip, "r", day))
        repeat = rng.choice([1, 1, 1, 2, 4])
        step = rng.choice([60, 120, 300, 600])
        anchor = base - day * DAY
        exact = rng.randrange(2) if repeat > 1 else 1
        count = rng.randint(2, 6)
        runs = [(base + run * step, None) for run in range(repeat)]
        if updated and exact:
            runs = disruptions(live, entities, trip, day, anchor, repeat, step, count)
        if repeat > 1:
            bands.append((trip, clock(anchor), clock(anchor + step * (repeat - 1) + 1), step, exact))
            anchor = 0
        onboard = []
        previous = None
        elapsed = 0
        for i in range(count):
            stop = rng.choice([s for s in range(size) if s != previous])
            previous = stop
            arrival = elapsed
            elapsed += rng.choice([0, 0, 30, 60]) if i else 0
            pickup = rng.random() < 0.8
            dropoff = rng.random() < 0.8
            calls.append((trip, stop, i * 10, clock(anchor + arrival), clock(anchor + elapsed),
                          int(not pickup), int(not dropoff)))
            if dropoff:
                for origin, departure, pos in onboard:
                    for at, skip in runs:
                        if skip not in (pos, i):
                            rides.append((Event(origin, at + departure), Event(stop, at + arrival), trip))
            if pickup:
                onboard.append((stop, elapsed, i))
            elapsed += rng.choice([0, 60, 120, 300, 600])
    rng.shuffle(calls)
    write_table(folder, "trips", "trip_id route_id service_id", trips)
    write_table(folder, "frequencies", "trip_id start_time end_time headway_secs exact_times", bands)
    write_table(folder, "stop_times", "trip_id stop_id stop_sequence arrival_time departure_time pickup_type drop_off_type", calls)
    if updated:
        message = {"header": {"gtfsRealtimeVersion": "2.0", "timestamp": "1000"}, "entity": entities}
        (folder / "updates.json").write_text(json.dumps(message))
    return Graph(size, paths, rules, rides), src, dst, start, trips


def run_cli(binary, *args):
    command = [binary, "run", "--", *map(str, args)]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=10)
    if result.returncode or result.stderr:
        raise AssertionError(f"Failed {args}: {result.stderr}\n{result.stdout}")
    return result.stdout.strip()


def check_result(text, graph, src, dst, start):
    if text.startswith("No journey"):
        return None
    summary, *details = text.splitlines()
    stamp = r"(\d{8} \d{2}:\d{2}:\d{2})"
    match = re.fullmatch(rf"{src} -> {dst}  {stamp} to {stamp}  (\d+) rides?  (\d+)s walking", summary)
    if not match:
        raise AssertionError(summary)
    begin, end, rides, walk = match.groups()
    cursor, location = start, src
    n_rides = walked = 0
    alighted = margin = synthetic = None
    prior = ""
    prior_walk = 0
    first = True
    for line in details:
        if line.startswith("  wait "):
            continue
        if line.startswith("  change "):
            assert margin is None and alighted
            margin = tuple(map(int, re.findall(r"(\d+)s", line)))
            continue
        leg = re.match(rf"  {stamp} -> {stamp}  (.*?)  (\d+) \(.*\) -> (\d+) \(.*\)$", line)
        if not leg:
            raise AssertionError(line)
        departure, arrival, mode, a, b = leg.groups()
        a, b = int(a), int(b)
        departure, arrival = seconds(departure), seconds(arrival)
        assert a == location and cursor <= departure <= arrival
        if first:
            assert departure == seconds(begin)
            first = False
        if trip := re.search(r"\[(T\d+)\]", mode):
            assert (Event(a, departure), Event(b, arrival), trip[1]) in graph.rides
            if alighted:
                minimum = graph.transfer(alighted.stop, a, prior, trip[1])
                assert minimum is not None
                if synthetic is not None:
                    assert synthetic == minimum
                    synthetic = None
                interval = departure - alighted.time
                minimum = max(minimum, walked - prior_walk, graph.limits.minimum)
                spare = interval - minimum - graph.limits.buffer
                assert spare >= 0 and margin == (interval, minimum, graph.limits.buffer, spare)
                margin = None
            prior_walk = walked
            alighted = Event(b, arrival)
            prior = trip[1]
            n_rides += 1
        elif mode == "transfer":
            assert alighted and synthetic is None
            synthetic = arrival - departure
            walked += arrival - departure
        else:
            at = a
            cost = 0
            for index in re.findall(r"\[p(\d+) walk\]", mode):
                assert int(index) not in graph.blocked
                origin, target, delay = graph.paths[int(index)]
                assert origin == at
                at = target
                cost += delay
            assert (at, cost) == (b, arrival - departure)
            walked += cost
        cursor, location = arrival, b
    assert (location, cursor) == (dst, seconds(end))
    assert (n_rides, walked) == (int(rides), int(walk))
    assert margin is None and synthetic is None and walked <= graph.limits.walk and n_rides <= graph.limits.rides
    assert cursor <= start + DAY
    return seconds(begin), cursor, n_rides, walked


def check_reach(binary, folder, graph, root, at, flags, changes):
    text = run_cli(binary, "reach", folder, root, date(at // DAY), clock(at % DAY), 1440, "--json", *flags, *changes)
    rows = json.loads(text)["stops"]
    start = -at if flags else at
    expected = {}
    for goal in range(graph.size):
        labels = graph.outcomes(root, goal, start)
        if labels:
            time, rides, walk = labels[0]
            expected[goal] = time - start, rides, walk
    actual = {}
    for row in rows:
        stop = int(row["stop"]["stop_id"])
        assert stop not in actual
        actual[stop] = row["elapsed_seconds"], row["rides"], row["walk_seconds"]
        instant = int((datetime.fromisoformat(row["time"]) - MIDNIGHT).total_seconds())
        assert row["elapsed_seconds"] == (at - instant if flags else instant - at)
    assert actual == expected, (actual, expected)


def check_profile(binary, folder, graph, src, dst, start, changes, seed):
    expected, walk = graph.profile(src, dst, start, start + 5400)
    args = ("profile", folder, src, dst, date(start // DAY), clock(start % DAY), 90, "--json", "--limit", 3, *changes)
    offset = 0
    pairs = []
    while True:
        document = json.loads(run_cli(binary, *args, "--offset", offset))
        assert document["offset_seconds"] == offset and document["direct_walk_seconds"] == walk
        for row in document["plan"]["journeys"]:
            assert row["rides"] > 0
            pairs.append(tuple(int((datetime.fromisoformat(row[key]) - MIDNIGHT).total_seconds())
                               for key in ("departure", "arrival")))
        next_offset = document["next_offset_seconds"]
        if next_offset is None:
            break
        assert next_offset == pairs[-1][0] - start + 1 and next_offset > offset
        offset = next_offset
    assert pairs == expected, (seed, pairs, expected)


def exercise(binary, folder, seed, options):
    updated, scenario, reach, profile = options.updates, options.scenario, options.reach, options.profile
    graph, src, dst, start, trips = build_case(folder, seed, updated)
    if options.scoped:
        add_scopes(folder, graph, trips, seed)
    changes = ["--updates", folder / "updates.json"] if updated else []
    headings = ["Snapshot 1000"] if updated else []
    if scenario:
        changes.extend(["--scenario", folder / "closures.txt"])
        headings.extend(apply_closures(folder, graph, trips, seed, src, dst))
    if options.constraints:
        rng = random.Random(seed ^ 0xD36)
        limits = Constraints(rng.choice([0, 30, 120]), rng.choice([0, 15, 60, 120]),
                             rng.choice([0, 1, 2, 4, 10, 10]), rng.choice([0, 90, 300, 1800]))
        graph.limits = limits
        changes.extend(["--buffer", limits.buffer, "--min-change", limits.minimum,
                        "--max-walk", limits.walk, "--max-rides", limits.rides])
    if profile:
        check_profile(binary, folder, graph, src, dst, start, changes, seed)
    deadline = start + 1800 + seed % 27 * 60
    forward = graph.outcomes(src, dst, start)
    reverse = graph.reversed().outcomes(dst, src, -deadline)
    for at, flags, expected in [(start, [], forward), (deadline, ["--arrive-by"], reverse)]:
        text = run_cli(binary, "plan", folder, src, dst, date(at // DAY), clock(at % DAY), "--alternatives", 50, *flags, *changes)
        for expected_line in headings:
            heading, text = text.split("\n", 1)
            assert heading == expected_line
        try:
            if reach:
                check_reach(binary, folder, graph.reversed() if flags else graph, dst if flags else src, at, flags, changes)
            actual = []
            for part in text.split("\n\n"):
                journey = check_result(part, graph, src, dst, at - DAY if flags else at)
                if journey:
                    begin, end, rides, walked = journey
                    actual.append((-begin if flags else end, rides, walked))
            if actual != expected[:50]:
                raise AssertionError(f"expected {expected}, got {actual}")
        except AssertionError as error:
            raise AssertionError(f"case {seed}, {src} to {dst} at {clock(at)} {flags}: {error}\n{text}") from error
    return bool(forward) + bool(reverse)


def main():
    parser = argparse.ArgumentParser(description="Cross-check the planner against a small time-expanded graph")
    parser.add_argument("--seed", type=int, default=907)
    parser.add_argument("--cases", type=int, default=100)
    parser.add_argument("--updates", action="store_true", help="apply randomized per-run delays, cancellations and skipped stops")
    parser.add_argument("--scoped", action="store_true", help="compare route and trip transfer exceptions")
    parser.add_argument("--scenario", action="store_true", help="close a trip, a walkway and sometimes a platform")
    parser.add_argument("--reach", action="store_true", help="also check every reachable platform in both directions")
    parser.add_argument("--profile", action="store_true", help="compare against every feasible first boarding time")
    parser.add_argument("--constraints", action="store_true", help="vary transfer, buffer, walk and boarding limits")
    args = parser.parse_args()
    if args.cases < 1:
        parser.error("--cases must be positive")
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        found = sum(exercise(binary, Path(tmp), args.seed + i, args) for i in range(args.cases))
    print(f"{args.cases * 2} time-expanded queries passed ({found} reachable, {args.cases * 2 - found} unreachable)")
    if args.reach:
        print(f"{args.cases * 2} complete reachability comparisons passed")
    if args.profile:
        print(f"{args.cases} complete departure profiles matched all first boardings")


if __name__ == "__main__":
    main()

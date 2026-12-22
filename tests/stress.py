import argparse
import json
import random
import subprocess
import tempfile
from dataclasses import replace
from pathlib import Path

from demand import STOPS, groups_for, network
from dispatch import local_time, reference, schedule, verify_decisions
from oracle import ROOT, clock, date, run_cli, write_table


def arrivals(folder, jobs, times, groups):
    graph = network(folder, jobs, times)
    rows = []
    for origin, target, ready, limit, _ in groups:
        choices = graph.outcomes(STOPS.index(origin), STOPS.index(target), ready)
        rows.append(local_time(choices[0][0]) if choices and choices[0][0] <= ready + limit * 60 else None)
    return rows


def exercise(binary, folder, seed):
    jobs, requests, turn, anchor = schedule(folder, seed)
    groups, _ = groups_for(folder, anchor, seed)
    rng = random.Random(seed ^ 374)
    target = rng.choice(requests)
    job = jobs[target.source]
    position = 2 * target.arrival
    tests = [(extra, rng.randint(1, 25)) for extra in [0, *sorted(rng.sample(range(1, 720), 5))]]
    write_table(folder, "samples", "trip_id stop_sequence extra_seconds weight",
                [(target.source, 10 * target.arrival, extra, weight) for extra, weight in tests])
    flags = ["--json", "--updates", folder / "delay.json"]
    if seed % 2:
        write_table(folder, "turns", "service_date turnaround_seconds moves", [(date(0), turn, "moves.txt")])
        flags += ["--against", folder / "turns.txt"]
    report = json.loads(run_cli(binary, "stress", folder, folder / "dispatch.txt",
                                folder / "groups.txt", folder / "samples.txt", *flags))
    assert report["total_weight"] == sum(w for _, w in tests)
    assert report["searches"] == 2 * len(tests) * len(STOPS)
    assert report["stop_id"] == job.stops[target.arrival] and report["stop_sequence"] == 10 * target.arrival
    assert len(report["groups"]) == len(groups)
    success = {key: [0] * len(groups) for key in ["baseline", "proposed"]}
    scores = {key: [] for key in success}
    for i, ((extra, weight), sample) in enumerate(zip(tests, report["samples"], strict=True)):
        times = job.times[:position] + [t + extra for t in job.times[position:]]
        changed = {**jobs, target.source: replace(job, times=times)}
        before = reference(changed, [], turn) if seed % 2 else {k: v.times for k, v in changed.items()}
        after = reference(changed, requests, turn)
        assert sample["input_arrival"] == clock(times[position])
        assert (sample["extra_seconds"], sample["weight"]) == (extra, weight)
        decisions = []
        for link, req in zip(sample["connections"], requests, strict=True):
            assert link["departure"] == clock(after[req.target][2 * req.departure + 1])
            decisions.append({**link, "margin_before_seconds": link["margin_after_seconds"] - link["extra_seconds"]})
        verify_decisions({"decisions": decisions}, requests, changed, after)
        for side, field, network_times in [("baseline", "before", before), ("proposed", "after", after)]:
            answer = arrivals(folder, changed, network_times, groups)
            count = 0
            for j, value in enumerate(answer):
                assert report["groups"][j]["arrivals"][i][field] == value, (side, extra, j, value)
                if value:
                    success[side][j] += weight
                    count += groups[j][-1]
            assert sample[side]["served"] == count
            scores[side].append((count, extra))
    for side, hits in success.items():
        total = report[side]
        assert total["served_weight"] == sum(g[-1] * score for g, score in zip(groups, hits, strict=True))
        assert (total["worst_served"], total["worst_extra_seconds"]) == min(scores[side])
        assert [row[f"{side}_weight"] for row in report["groups"]] == hits
    return 2 * len(groups) * len(tests), len(tests) * len(requests)


def bracken(binary, folder):
    base = ROOT / "examples"
    ops = base / "operations"
    source = base / "updates" / "channel.json"
    args = [base / "bracken", ops / "protect.csv", ops / "demand.csv"]
    flags = ["--capacity", ops / "capacity.csv", "--json", "--updates"]
    report = json.loads(run_cli(binary, "stress", *args, ops / "delays.csv", *flags, source))
    assert report["proposed"]["served_weight"] == 14920 and report["proposed"]["overload_weight"] == 60
    assert report["proposed"]["worst_extra_seconds"] == 31
    assert report["samples"][3]["connections"][0]["extra_seconds"] == 180
    assert report["samples"][4]["connections"][0]["status"] == "too_late"
    for i in [0, 3, 4, len(report["samples"]) - 1]:
        sample = report["samples"][i]
        update = json.loads(source.read_text())
        delta = 180 + sample["extra_seconds"]
        update["entity"][0]["tripUpdate"]["stopTimeUpdate"].append(
            {"stopSequence": 40, "arrival": {"delay": delta}, "departure": {"delay": delta}})
        file = folder / "replay.json"
        file.write_text(json.dumps(update))
        study = json.loads(run_cli(binary, "study", *args, *flags, file))
        assert sample["change"] == study["change"]
        for side in ["baseline", "proposed"]:
            assert sample[side]["dispatch"] == study[side]["dispatch"]
            measured = sample[side]["loads"]
            for key in ["overloaded_runs", "peak_excess", "excess_passenger_seconds", "checked_runs"]:
                assert measured[key] == study[side]["loads"][key]
        for group, actual in zip(report["groups"], study["groups"], strict=True):
            assert group["arrivals"][i] == {key: actual[key] for key in ("before", "after")}


def main():
    parser = argparse.ArgumentParser(description="Rebuild independent event graphs across weighted delay samples")
    parser.add_argument("--cases", type=int, default=16)
    parser.add_argument("--seed", type=int, default=431)
    args = parser.parse_args()
    if args.cases < 1:
        parser.error("--cases must be positive")
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    (ROOT / "build").mkdir(exist_ok=True)
    total = links = 0
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as directory:
        folder = Path(directory)
        bracken(binary, folder)
        for seed in range(args.seed, args.seed + args.cases):
            try:
                assignments, decisions = exercise(binary, folder, seed)
                total += assignments
                links += decisions
            except AssertionError as issue:
                raise AssertionError(f"delay study mismatch at seed {seed}") from issue
    print(f"{total} sampled arrivals, {links} protection decisions and four independent snapshot replays matched")


if __name__ == "__main__":
    main()

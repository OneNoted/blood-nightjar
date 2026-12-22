import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from maps import check_maps
from oracle import ROOT, run_cli


def main():
    binary = subprocess.check_output(["mise", "which", "transfusion"], cwd=ROOT, text=True).strip()
    fixture = "examples/bracken"
    manifest = (ROOT / "package.blood").read_text()
    version = re.search(r'version: "([^"]+)"', manifest)[1]
    assert run_cli(binary, "--version") == f"nightjar {version}"

    def run(command, *args):
        return run_cli(binary, command, fixture, *args)

    def rejected(expected, *args):
        result = subprocess.run([binary, "run", "--", *map(str, args)], cwd=ROOT, text=True,
                                capture_output=True, timeout=10)
        assert result.returncode == 2, result
        assert result.stdout == "" and expected in result.stderr, result

    assert "26 trips, 74 calls" in run("validate")
    assert "MARKET  added" in run("services", "20261225")
    assert "RIDGE  rail  6" in run("routes", "20261221")
    assert "PIER  Bracken Ferry, Pier 3" in run("stops", "303")
    assert "08:06:00  08:06:00  MIL  Mill Lane  ~estimated" in run("trip", "R0800")
    assert "240s" in run("walk", "DR", "PIER")
    assert "[DL]" in run("walk", "DR", "PIER", "--step-free")
    assert "270s minimum  240s walking" in run("changes", "PIER")
    assert "service 20261225" in run("board", "PIER", "20261226", "00:01", 1)
    assert "~estimated" in run("board", "ART", "20261221", "12:04", 1)
    changes = "examples/updates/channel.json"
    assert "skip #20" in run("updates", changes)
    updated = json.loads(run("plan", "RID", "PARK", "20261221", "07:56", "--updates", changes, "--json"))
    assert updated["snapshot_timestamp"] == 1797839700
    assert updated["journeys"][0]["arrival"] == "2026-12-21T10:23:00"
    change = updated["journeys"][0]["legs"][0]["run"]["update"]
    assert change == {"simulated": False, "entity_id": "signal-delay", "departure_delay_seconds": 60, "arrival_delay_seconds": 180}
    assert "[F0900]" not in run("board", "PIER", "20261221", "08:40", 1, "--updates", changes)
    rejected("missing file", "board", fixture, "PIER", "20261221", "08:40", "--updates")
    impact_args = ("impact", "RID", "PARK", "20261221", "07:56", "--updates", changes, "--json")
    impact = json.loads(run(*impact_args))
    assert impact["revised"] == updated and impact["scheduled"]["snapshot_timestamp"] is None
    assert impact["outcome"] == "comparable"
    assert impact["change"] == {"arrival_seconds": 5100, "departure_seconds": 60, "rides": 0,
                                "walk_seconds": 0, "path_changed": True}
    lost = json.loads(run(*impact_args, "--hours", 2))
    assert lost["change"] is None and lost["outcome"] == "lost"
    assert "First choice  departure" in run("impact", "RID", "DR", "20261221", "08:40",
                                              "--updates", changes, "--arrive-by")
    rejected("impact requires", "impact", fixture, "RID", "PARK", "20261221", "07:56")
    profile_args = ("profile", "RID", "PARK", "20261221", "07:00", 240, "--json")
    profile = json.loads(run(*profile_args))
    page = json.loads(run(*profile_args, "--limit", 1))
    continuation = json.loads(run(*profile_args, "--offset", page["next_offset_seconds"]))
    assert page["plan"]["journeys"] + continuation["plan"]["journeys"] == profile["plan"]["journeys"]
    assert continuation["next_offset_seconds"] is None
    changed = json.loads(run(*profile_args, "--updates", changes))
    assert [row["departure"][-8:] for row in profile["plan"]["journeys"]] == ["08:00:00", "08:14:00", "09:00:00"]
    assert [row["departure"][-8:] for row in changed["plan"]["journeys"]] == ["07:10:00", "09:00:00"]
    rejected("profile does not take", "profile", fixture, "A", "B", "20261225", "07:00", 120, "--arrive-by")
    block_args = ("blocks", "20261221", "--turnaround", 300, "--issues-only", "--json")
    regular = json.loads(run(*block_args))
    assert regular["block_count"] == 10 and regular["issues"] == 1
    assert (regular["assigned_runs"], regular["unassigned_runs"], regular["excluded_estimates"]) == (20, 26, 12)
    assert regular["blocks"][0]["runs"][1]["turn_before"]["status"] == "unlinked"
    blocks = json.loads(run(*block_args, "--updates", changes))
    assert blocks["assigned_runs"] == 19 and blocks["issues"] == 2
    train, bus = blocks["blocks"]
    assert train["id"] == "Train2" and train["runs"][1]["turn_before"]["margin_seconds"] == -60
    assert bus == regular["blocks"][0]
    moves = "examples/operations/moves.csv"
    moved = json.loads(run(*block_args, "--moves", moves))
    assert moved["movement_count"] == 5 and not moved["blocks"] and not moved["issues"]
    delayed = json.loads(run(*block_args, "--moves", moves, "--updates", changes))
    assert delayed["blocks"] == [train]
    fleet_args = ("fleet", "20261221", "--turnaround", 300, "--json")
    assert json.loads(run(*fleet_args, "--summary"))["vehicles"] == 36
    fleet = json.loads(run(*fleet_args, "--moves", moves))
    assert fleet["vehicles"] == 8 and fleet["runs"] == 46 and fleet["excluded_estimates"] == 12
    assert {group["mode"]: group["vehicles"] for group in fleet["classes"]} == {"rail": 2, "bus": 4, "ferry": 2}
    jobs = [job for duty in fleet["duties"] for job in duty["runs"]]
    assert len({(job["trip_id"], job["start_time"]) for job in jobs}) == 46
    updated_fleet = json.loads(run(*fleet_args, "--moves", moves, "--updates", changes, "--summary"))
    assert not updated_fleet["duties"] and updated_fleet["vehicles"] == 9 and updated_fleet["runs"] == 45
    headways = json.loads(run("headways", "PIER", "20261221", "08:30", 90, "--updates", changes, "--json"))
    ferry_service, = headways["groups"]
    assert ferry_service["departures"] == 2 and ferry_service["scheduled_departures"] == 3
    assert ferry_service["longest_gap_seconds"] == 3720 and ferry_service["unserved_tail_seconds"] == 1500
    rejected("unknown headways option", "headways", fixture, "PIER", "20261221", "08:30", 90, "--arrive-by")
    policy = "examples/operations/turns.csv"
    dispatch = json.loads(run("dispatch", policy, "--json", "--updates", changes))
    assert dispatch["turns"] == 10 and dispatch["total_shift_seconds"] == 60
    assert [row["trip_id"] for row in dispatch["shifts"]] == ["R0835"]
    projected = ("--dispatch", policy, "--updates", changes, "--json")
    solved = json.loads(run("blocks", "20261221", "--issues-only", *projected))
    assert solved["issues"] == 0 and solved["turnaround_seconds"] == 300 and solved["movement_count"] == 5
    assert solved["dispatch"]["shifted_runs"] == 1
    assert json.loads(run("blocks", "20261221", "--turnaround", 0, *projected))["turnaround_seconds"] == 0
    predicted = json.loads(run("board", "DR", "20261221", "08:35", 1, *projected))
    assert predicted["departures"][0]["departure"] == "2026-12-21T08:36:00"
    assert predicted["departures"][0]["run"]["update"]["simulated"]
    assert predicted["dispatch"] == solved["dispatch"]
    rejected("policy is for service", "blocks", fixture, "20261222", *projected)
    rejected("unknown dispatch option", "dispatch", fixture, policy, *projected)
    protective = "examples/operations/protect.csv"
    requests = "examples/operations/connections.csv"
    hold = json.loads(run("dispatch", protective, "--updates", changes, "--json"))
    assert [row["status"] for row in hold["decisions"]] == ["held", "held", "ready"]
    assert hold["held_departures"] == 2 and hold["total_hold_seconds"] == 240
    assert {row["trip_id"]: row["delay_seconds"] for row in hold["shifts"]} == {
        "F0833": 150, "R0835": 60, "L0850": 90, "F0852": 150}
    flags = ("--dispatch", protective, "--updates", changes, "--json")
    checked = json.loads(run("connections", "20261221", requests, *flags))
    assert [row["margin_seconds"] for row in checked["connections"]] == [0, 0, 60]
    held = json.loads(run("plan", "RID", "PARK", "20261221", "07:56", "--step-free", *flags))
    assert held["journeys"][0]["arrival"] == "2026-12-21T08:59:30"
    reverse = json.loads(run("plan", "RID", "PARK", "20261221", "09:00", "--step-free", "--arrive-by", *flags))
    assert reverse["journeys"][0]["departure"] == "2026-12-21T08:01:00"
    assert not json.loads(run("blocks", "20261221", "--issues-only", *flags))["issues"]
    assert not json.loads(run("plan", "RID", "PARK", "20261221", "09:00", "--step-free", "--buffer", 1,
                              "--hours", 1, "--arrive-by", *flags))["journeys"]
    groups = "examples/operations/demand.csv"
    capacity = "examples/operations/capacity.csv"
    case = ("study", protective, groups, "--updates", changes, "--capacity", capacity, "--json")
    study = json.loads(run(*case))
    assert study["change"] == {
        "earlier": 17, "later": 111, "same": 14, "unavailable": 0, "gained": 8, "lost": 6,
        "saved_seconds": 64020, "added_seconds": 13980, "net_saved_seconds": 50040, "comparable": 142}
    assert [study[side]["totals"]["served"] for side in ["baseline", "proposed"]] == [148, 150]
    assert [study[side]["loads"]["overloaded_runs"] for side in ["baseline", "proposed"]] == [0, 2]
    assert study["proposed"]["loads"]["excess_passenger_seconds"] == 7320
    reference = json.loads(run(*case, "--against", policy))
    assert reference["baseline"]["dispatch"]["shifted_runs"] == 1
    assert reference["proposed"] == study["proposed"]
    rejected("missing file", "demand", fixture, "20261221", groups, "--capacity")
    rejected("policy is for service", "demand", fixture, "20261225", groups, "--dispatch", policy)
    lift = "examples/updates/lift.csv"
    disabled = json.loads(run("dispatch", protective, "--updates", changes, "--scenario", lift, "--json"))
    assert disabled["held_departures"] == 0 and disabled["decisions"][0]["status"] == "no_path"
    storm = "examples/updates/storm.csv"
    detour = run("plan", "RID", "PARK", "20261221", "07:56", "--step-free", "--scenario", lift)
    assert "[B0810]" in detour and "09:26:00" in detour and "lift out of service" in detour
    board = json.loads(run("board", "PIER", "20261221", "08:40", "--updates", changes, "--scenario", storm, "--json"))
    assert [row["id"] for row in board["closures"]] == ["CHANNEL", "OLD", "R0814"]
    assert board["snapshot_timestamp"] == updated["snapshot_timestamp"] and not board["departures"]
    rejected("duplicate option", "plan", fixture, "A", "B", "20261225", "07:00", "--scenario", storm, "--scenario", lift)
    reach = json.loads(run("reach", "RID", "20261221", "07:56", 62, "--json"))
    assert len(reach["stops"]) == 12 and reach["stops"][-1]["stop"]["stop_id"] == "PARK"
    assert reach["stops"][-1]["elapsed_seconds"] == 62 * 60 and reach["stops"][1]["estimated"]
    assert "PARK" not in run("reach", "RID", "20261221", "07:56", 62, "--step-free", "--scenario", lift)
    assert "RID" in run("reach", "PARK", "20261221", "09:00", 60, "--arrive-by")
    rejected("minutes", "reach", fixture, "RID", "20261221", "07:56", 0)
    daytime = run("plan", "RID", "PARK", "20261221", "07:56")
    assert "08:58:00  3 rides  240s walking" in daytime
    assert all(f"[{trip}]" in daytime for trip in ("R0800", "F0833", "L0850"))
    overnight = run("plan", "RID", "PARK", "20261225", "23:40")
    assert "20261226 00:48:00" in overnight and "[F2420] service 20261225" in overnight
    exact = run("changes", "JCT", "--between", "R0800", "C0825")
    assert "240s minimum  120s walking" in exact and "trip R0800 to trip C0825" in exact
    general = run("changes", "JCT", "--step-free", "--between", "R0710", "C0825")
    assert "480s minimum" in general and "route RIDGE to route CROSS" in general
    for flags, at in [([], "07:56"), (["--arrive-by"], "08:42")]:
        result = run("plan", "RID", "HOS", "20261221", at, *flags)
        assert "change 420s  minimum 240s  buffer 0s  spare 180s" in result
    routes = run("plan", "RID", "JB", "20261221", "07:56", "--alternatives", 4)
    assert routes.count("RID -> JB") == 2 and routes.index("[R0800]") < routes.index("[B0810]")
    assert "[B0810]" in run("plan", "RID", "JB", "20261221", "07:56", "--prefer", "walk")
    assert "[R0800]" not in run("plan", "RID", "JB", "20261221", "07:56", "--max-walk", 119)
    accessible = run("plan", "RID", "PARK", "20261221", "07:56", "--step-free")
    assert "[DL lift]" in accessible and "wait 30s at PIER" in accessible
    buffered = ("plan", "RID", "PARK", "20261221", "07:56", "--step-free", "--buffer")
    boundary = json.loads(run(*buffered, 30, "--json"))["journeys"][0]
    assert boundary["legs"][2]["connection_before"] == {
        "interval_seconds": 300, "minimum_seconds": 270, "walk_seconds": 270, "buffer_seconds": 30, "spare_seconds": 0,
    }
    assert boundary["legs"][3]["connection_before"]["spare_seconds"] == 30
    assert "[F0900]" in run(*buffered, 31)
    assert "R0814" not in run("board", "RID", "20261221", "08:00", 3, "--step-free", "--bike")
    assert "No journey" in run("plan", "RID", "PARK", "20261221", "07:56", "--max-rides", 2)
    rejected("unknown board option", "board", fixture, "PIER", "20261221", "08:00", "--arrive-by")
    latest = run("plan", "RID", "PARK", "20261226", "00:48", "--arrive-by", "--hours", 2)
    assert latest.splitlines()[0] == overnight.splitlines()[0]
    assert "No journey" in run("plan", "RID", "ISL", "20300101", "06:00")
    assert not json.loads(run("plan", "RID", "ISL", "20300101", "06:00", "--json"))["journeys"]
    plan = json.loads(run("plan", "RID", "PARK", "20261226", "00:48", "--arrive-by", "--json"))
    board = json.loads(run("board", "PIER", "20261226", "00:01", 1, "--json"))
    assert plan["version"] == board["version"] == 1
    assert plan["arrive_by"] and plan["timezone"] == "Europe/London"
    journey = plan["journeys"][0]
    assert journey["wait_seconds"] == sum(leg["wait_before_seconds"] for leg in journey["legs"])
    assert journey["walk_seconds"] == sum(p["seconds"] for leg in journey["legs"] for p in leg["pathways"])
    assert journey["duration_seconds"] == 58 * 60
    ferry = journey["legs"][2]
    first = board["departures"][0]
    assert ferry["departure"] == first["departure"] == "2026-12-26T00:20:00"
    assert ferry["from"] == first["stop"] and ferry["run"]["alight_sequence"] == 2
    assert {**ferry["run"], "alight_sequence": None} == first["run"]
    assert first["run"]["service_date"] == "20261225" and first["run"]["start_time"] == "24:20:00"
    assert "No journey" in run("plan", "RID", "PARK", "20261221", "07:00", "--hours", 1)
    assert "20260101 07:10:00" in run("plan", "RID", "DR", "20251230", "00:00", "--hours", 64)
    rejected("duplicate option", "plan", fixture, "A", "B", "20261225", "07:00", "--arrive-by", "--arrive-by")
    rejected("unknown stop_id", "plan", fixture, "nonexistent", "ISL", "20261221", "08:00")
    rejected("invalid date", "services", fixture, "20260229")
    rejected("limit", "board", fixture, "PIER", "20261225", "08:00", 0)
    rejected("usage", "plan", fixture)
    (ROOT / "build").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as tmp:
        folder = Path(tmp) / "feed"
        shutil.copytree(ROOT / fixture, folder)
        shapes = folder / "shapes.txt"
        shapes.write_text(shapes.read_text().replace("RIDGE_OUT", "UNKNOWN"))
        rejected("unknown shape_id 'RIDGE_OUT'", "validate", folder)
        rejected("unknown shape_id 'RIDGE_OUT'", "plan", folder, "RID", "JR", "20261221", "07:56", "--geojson")
        assert "08:18:00" in run_cli(binary, "plan", folder, "RID", "JR", "20261221", "07:56")
        shutil.copyfile(ROOT / fixture / "shapes.txt", shapes)
        times = folder / "stop_times.txt"
        times.write_text(times.read_text().replace(",RID,10,", ",XX,10,", 1))
        rejected("stop_times.txt:2: unknown stop_id 'XX'", "validate", folder)
        times.write_bytes(b"bad \xff")
        rejected("as UTF-8", "validate", folder)
        times.unlink()
        rejected("stop_times.txt", "validate", folder)
    check_maps(run)
    print("Bracken journeys, boards, map layers and invalid input diagnostics passed")


if __name__ == "__main__":
    main()

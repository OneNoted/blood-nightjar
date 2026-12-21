import json


def compare_reach(run, *args):
    rows = json.loads(run("reach", *args, "--json"))
    points = json.loads(run("reach", *args, "--geojson"))
    assert points["type"] == "FeatureCollection" and points["stop_id"] == rows["stop_id"]
    assert points["context"] == {key: rows[key] for key in points["context"]}
    for row, feature in zip(rows["stops"], points["features"], strict=True):
        assert feature["type"] == "Feature"
        props, geom = feature["properties"], feature["geometry"]
        stop = row["stop"]
        point = stop["point"]
        assert geom == {"type": "Point", "coordinates": [point["lon"], point["lat"]]}
        assert props["stop_id"] == stop["stop_id"] and props["name"] == stop["name"]
        assert all(props[name] == value for name, value in row.items() if name != "stop")


def compare_plan(run, *args):
    plan = json.loads(run("plan", *args, "--json"))
    lines = json.loads(run("plan", *args, "--geojson"))
    assert lines["type"] == "FeatureCollection" and lines["journey_count"] == len(plan["journeys"])
    assert lines["context"] == {key: plan[key] for key in lines["context"]}
    legs = [(i, j, leg) for i, trip in enumerate(plan["journeys"], 1) for j, leg in enumerate(trip["legs"], 1)]
    for (i, j, leg), feature in zip(legs, lines["features"], strict=True):
        assert feature["type"] == "Feature"
        props, geom = feature["properties"], feature["geometry"]
        assert (props["journey"], props["leg"]) == (i, j)
        for key in ["kind", "departure", "arrival", "wait_before_seconds"]:
            assert props[key] == leg[key]
        assert geom["type"] == "LineString" and len(geom["coordinates"]) >= 2
        for key, index in [("from", 0), ("to", -1)]:
            p = leg[key]["point"]
            assert props[f"{key}_stop_id"] == leg[key]["stop_id"]
            assert geom["coordinates"][index] == [p["lon"], p["lat"]]
        if leg["run"]:
            for key in ["route_id", "trip_id", "label", "mode", "service_date", "start_time", "estimated"]:
                assert props[key] == leg["run"][key]
        else:
            assert props["pathway_ids"] == [path["pathway_id"] for path in leg["pathways"]]
            assert len(geom["coordinates"]) == len(leg["pathways"]) + 1
    return lines


def check_maps(run):
    compare_reach(run, "RID", "20261221", "07:56", 45)
    compare_reach(run, "PARK", "20261221", "09:30", 120, "--arrive-by", "--scenario", "examples/updates/lift.csv")
    partial = compare_plan(run, "MIL", "JR", "20261221", "08:02")["features"][0]
    assert partial["properties"]["shape_id"] == "RIDGE_OUT"
    assert partial["properties"]["geometry_source"] == "shape"
    assert partial["geometry"]["coordinates"] == [
        [-2.3085, 54.8234], [-2.3058, 54.8207], [-2.3011, 54.8188], [-2.2983, 54.8172], [-2.2928, 54.818]
    ]
    compare_plan(run, "RID", "JB", "20261221", "07:56", "--alternatives", 4)
    compare_plan(run, "RID", "PARK", "20261221", "07:56", "--updates", "examples/updates/channel.json")
    overnight = compare_plan(run, "RID", "PARK", "20261226", "00:48", "--arrive-by", "--step-free")
    assert overnight["features"][2]["properties"]["service_date"] == "20261225"
    assert overnight["features"][2]["properties"]["shape_id"] == "EAST"
    assert len(overnight["features"][2]["geometry"]["coordinates"]) == 5
    assert overnight["features"][1]["properties"]["pathway_ids"] == ["DL", "DF"]
    assert compare_plan(run, "RID", "RID", "20261221", "07:56")["features"] == []
    assert compare_plan(run, "RID", "PARK", "20261221", "07:56", "--hours", 1)["journey_count"] == 0

# Mapping journeys and reachable stops

```sh
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --geojson > trip.geojson
mise run run -- reach examples/bracken RID 20261221 07:56 45 --geojson > stops.geojson
```

Open the files as vector layers in a GIS. Style legs by `kind` or
`mode`, and reachable stops by `elapsed_seconds`. Each command emits a
GeoJSON FeatureCollection to stdout, with coordinates in longitude,
latitude order. The collection's `context` gives the agency timezone,
search window, direction, snapshot timestamp and closure notices.

## Stop points

`reach` emits one Point per reachable platform. Its properties include
the stop ID, name, effective wheelchair boarding code, arrival or
departure time, elapsed seconds, rides, walk seconds and estimate flag.
A location without coordinates has null geometry. Every row still
counts toward reachability. These are boarding locations, with no
assumptions about the surrounding street network.

## Coverage changes

```sh
mise run run -- coverage examples/bracken PARK 20261221 09:00 60 --arrive-by --step-free --scenario examples/updates/lift.csv --geojson > outage.geojson
```

Use the `outcome` field to distinguish the five lost origins from the
four still in reach. From Dock Street, riders can still walk through
the hall to catch the 08:33 sailing. See [coverage fields](output.md#coverage)
for the sign of a time penalty.

## Journey lines

`plan` emits one feature per leg, in travel order even in arrive-by
mode. Use the one-based `journey` and `leg` properties to group the
results of `--alternatives`. Each feature includes the original stop
IDs, local times and wait before the leg. Ride features carry route
and trip IDs, service date, scheduled first departure, label, mode
and estimate flag. Connecting rides include the remaining margin as
`connection_spare_seconds`. Walk features give pathway IDs in order.

Check `geometry_source` before using a line.

- `shape` follows a measured line from shapes.txt. The `shape_id`
  property names the original line. A binary search locates each
  endpoint by distance along the shape. An endpoint between vertices
  is interpolated linearly in longitude and latitude. Only the part
  traveled is included.
- `calls` connects the scheduled stops from boarding to alighting,
  including intermediate stops passed without boarding.
- `pathways` connects each endpoint of the walking links.
- `none` indicates null geometry. An unlocated point anywhere on a
  leg or a transfer without physical links leaves that leg unmapped.

For a measured partial ride, try
`plan examples/bracken MIL JR 20261221 08:02 --geojson`. At Mill Lane
the distance is 3, between two points at distances 2 and 4. The ride
ends at the shape vertex for Junction Rail, at distance 9.

Lines from calls and pathways are schematic. Measured shapes follow the
feed's geometry and can be offset from platform coordinates. The map
export assumes regional lines that do not cross the antimeridian.
The collection includes `journey_count`, so a
journey within one platform (one result and no legs) is distinct from
an unreachable destination (zero results).

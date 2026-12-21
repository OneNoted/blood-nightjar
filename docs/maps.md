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

## Journey lines

`plan` emits one feature per leg, in travel order even in arrive-by
mode. Use the one-based `journey` and `leg` properties to group the
results of `--alternatives`. Each feature includes the original stop
IDs, local times and wait before the leg. Ride features carry route
and trip IDs, service date, scheduled first departure, label, mode
and estimate flag. Walk features give pathway IDs in order.

Check `geometry_source` before using a line.

- `calls` connects the scheduled stops from boarding to alighting,
  including intermediate stops passed without boarding.
- `pathways` connects each endpoint of the walking links.
- `none` indicates null geometry. An unlocated point anywhere on a
  leg or a transfer without physical links leaves that leg unmapped.

The lines between locations are schematic. Avoid using them to measure
distance or to navigate. The collection includes `journey_count`, so a
journey within one platform (one result and no legs) is distinct from
an unreachable destination (zero results).

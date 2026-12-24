# Passenger guide and atlas export

## Use the guide

Open the downloaded `bracken.html` in a recent browser with JavaScript
enabled. It contains the timetable, a schematic of Bracken Bay and a
local passenger planner for Monday 21 December 2026, 07:00 through noon.
The timetable is fictional. Everything runs in the file.

1. Choose two stops and a time. Leave after finds the earliest arrival.
   Arrive by works backwards from the deadline. The search includes
   exact times at both ends of the window.
2. Use the arrows above the itinerary to compare departures. Choose
   fewer changes or less walking in the sort menu. Each option shows
   the actual departure from the origin. A walk to a train starts as
   late as possible without missing the train.
3. Select a ride in the itinerary for its trip ID, intermediate calls,
   estimates and minimum transfer times. The spare time includes the
   cost of walking between platforms.
4. Play the journey or drag the time slider to inspect a connection.
   The marker follows the schematic between timetable events. It uses
   intermediate dwell times and directed walking durations. Movement
   between those points is illustrative.
5. Select a stop on the map or open Departures. Use **From here** or
   **To here** to plan a trip from that board. When zoomed in, drag
   the map to pan. The stop menus also work without a pointer.
6. Select a scenario under the map. Each figure compares the first
   option for the current search and sorting preference, independent
   of which individual departure you have paged to. In Departures,
   the figures compare the next boardable service. Open a row for
   later calls, including any closures, skips and estimates.
7. For journeys with a transfer, open **Missed connections** and
   select one missed departure. The map and replay start at the
   inbound platform after the setback. Each choice is independent.
   The guide shows the earliest recovery through noon even if
   it exceeds your deadline. Use **Original trip** to compare.
8. Select **Signal fault** or **Fault + holds** and open **Compare
   holds**. Compare the first choice under each policy. Select a
   departure to open its board with the revised call expanded.
   Open the file with `#layer=4&inspect=1` to go straight to this
   comparison.
9. Open **Passengers** to filter the study by outcome or requirement
   for step-free travel. Expand a group to see its deadline. Select
   a feasible arrival to restore its origin, destination, ready time,
   access and scenario in the planner. The planner uses the rest of
   the morning window, so other alternatives can miss that deadline.
10. In **Capacity**, choose either case and select a peak to open that
    board. The dark tick marks the planning limit. Red indicates
    excess demand. The passenger and load views also have direct
    links at `#layer=4&inspect=2` and `#layer=4&inspect=3`.
11. Use **Delays** or **Test delays** from an expanded group to
    explore late arrivals at Dock Rail. The bars, slider and arrows
    choose among the sampled delays. Select a different group to
    compare journeys in the same case. The URL fragment keeps the
    extra seconds and zero-based group index. Try
    `#layer=4&inspect=4&delay=31&group=9`. This experiment does
    not change other views.

Only journeys entirely inside the window appear. A departure board may
include a vehicle whose last stop falls outside it. A scenario applies
to the whole window. The guide never checks the network for changes.
A stop marked as closed can still be passed on board. Step-free mode
requires affirmative access data on trips and boarding platforms.
It cannot measure slopes, widths or actual conditions at the station.

## Reproduce an itinerary

The guide starts at Ridge Gardens with Lantern Park selected and a
07:56 lower bound. Check the scheduled journey, then simulate a lift
failure for a passenger who needs a step-free transfer.

```sh
build/nightjar plan examples/bracken RID PARK 20261221 07:56
build/nightjar plan examples/bracken RID PARK 20261221 07:56 --step-free --scenario examples/updates/lift.csv
build/nightjar board examples/bracken RID 20261221 07:56 1 --calls --updates examples/updates/channel.json
build/nightjar recover examples/bracken RID PARK 20261221 07:56
```

Look for the same arrival time, boarding count and walking duration.
The CLI normally searches for 24 hours. Restrict results to the guide's
morning window when comparing. On a tie the guide can show a later
departure for the same arrival, boarding count and walking time.

## Create an atlas

```sh
build/nightjar atlas examples/bracken 20261221 07:00 300 build/morning.json --variants examples/guide.csv --include-step-free
build/nightjar atlas examples/bracken 20261225 23:40 90 build/overnight.json
```

Use a feed directory, start date, local start time, window in minutes
and an output path. The default file is JSON. The exporter creates
missing directories and refuses to replace an existing file unless
`--replace` is present. Select a regular file outside the feed.

The default endpoints are boarding platforms and entrances. Supply
`--sites FILE` for a smaller set. The CSV needs one `stop_id` per row.
Use individual platforms at stations. Unlisted stops can still serve
as transfer points. The atlas includes the feed's full lists of routes,
stops, paths and trip patterns, including ones outside the search
window. Review these lists before sharing the file.

```csv
stop_id
RID
PIER
ISL
PARK
```

`--variants FILE` adds named comparisons to the usual timetable.
Include the columns `name,updates,scenario`. An optional `description`
appears with the comparison. Paths resolve beside the CSV. Each
variant must name a [snapshot or closure file](updates.md), a
[dispatch policy](dispatch.md) in the optional `dispatch` column,
or a combination of these.
See [the example](../examples/guide.csv). Every variant uses the same
base feed, endpoints and time window. `--include-step-free` adds a
separate accessible index to every layer.

`--with-recovery` includes the earliest onward journey after each
[missed connection](recovery.md). The exporter shares one additional
search across destinations with the same inbound trip, platform,
available time and spent rides and walking. These searches and
their results count against the same export limits.

Use `--demand FILE` with at least one dispatch variant for a
[passenger study](demand.md). Add `--capacity FILE` for peak loads.
Each study compares that policy against its own snapshot and closures
before dispatch. Include this matching baseline as a separate layer
to enable the comparison controls in the guide. All requests must
fit inside the atlas window. Each batch adds two searches for every
policy layer. The exported file includes group labels, endpoints,
access requirements and times even for groups outside the selected
sites. Use only inputs suitable for sharing.

Add `--delays FILE` with `--demand FILE` to include a
[delay study](stress.md) for each dispatch layer. All sampled
arrivals must fit inside the window before dispatch. The first
sample reuses the ordinary study. Each further sample adds two
searches per batch. These counts share the overall export limit.

## Why the index works

For each origin, the exporter finds every platform reachable on foot.
Subtracting the shortest walk from each boardable departure gives the
latest possible starts. Every vehicle journey has a first boarding.
No additional vehicle journey can become possible between these times.

The exporter sweeps these starts from latest to earliest, running one
search to all destinations at each distinct time. A journey is kept
when no later start has an equal or earlier arrival with as few rides
and as little walking. Direct walks participate in dominance and are
stored separately because they can start at any instant. Filtering
the resulting set by a lower departure bound or an upper arrival
bound preserves all optimal clock, ride and walk trade-offs. Equivalent
itineraries may share one representative.

This is a small-network export. Each build accepts 2 to 100 endpoints,
at most 8 variants including the timetable, 50,000 reachable boarding
events, 5,000 distinct origin and time searches, and 50,000 transit
journeys. These work limits apply across the accessibility settings
and scenarios. Shorten the window or choose fewer endpoints if a
limit is exceeded. A regular `plan` search needs no atlas or expansion
of all frequency departures.

## JSON version 1

Indices are zero-based. The top-level `start` and `end` are ISO local
times in the agency's `timezone`. All absolute event times, including journey
and leg `start` and `end`, board `at` and intermediate `arrive` and
`depart`, are seconds from the inclusive lower bound. `duration` is
the upper bound in the same units. No UTC conversion is applied.

| Field | Use |
| --- | --- |
| `sites` | Selectable indices into `stops`. |
| `stops` | IDs, names, access and optional coordinates. |
| `routes`, `trips` | Service names and trip patterns. A trip references a route and an ordered array of stop indices. |
| `paths` | Directed edges referenced by walk segments. Each has a mode and duration in seconds. |
| `layers` | One per variant. The first is scheduled service. Each holds its name, description, optional update timestamp and closures. |
| `standard`, `step_free` | Per-layer passenger panels. The second is null unless requested. |
| `panel.board` | Sorted departures with a stop index, a pattern index and ride metadata. |
| `panel.patterns` | Arrays of shared call offsets, stop sequences, estimates and drop-off status. |
| `panel.walks` | Flexible direct walks with endpoint indices, seconds and path references. |
| `panel.journeys` | Endpoints, times, ride count, walk seconds and ordered indices into `panel.legs`. |
| `panel.legs` | Shared actions with endpoints, times, paths, optional ride, intermediate visits and the preceding connection margin. |
| `panel.backups` | Shared recoveries indexed by each journey's `backups` in change order. |

Each backup gives the passenger's `available` time in seconds from
the lower bound and one `remaining` journey, or null if none fits.
The latter reuses the panel's leg array and has no backups of its own.

For a board row, get `pattern = panel.patterns[row.pattern]`. Subtract
`pattern[row.ride.board].depart` from `row.at`, then add each later
call's `arrive` or `depart` to obtain the event time. The offsets are
relative to the first arrival on the vehicle. Ignore times for a
skipped call. See [board status codes](output.md#boards).

A ride identifies its trip, original service date and scheduled first
departure, including extended times. The board and alight positions
index the trip's call pattern. A board entry has no alighting position.
The optional `update` field identifies the snapshot entity and signed
delay. An intermediate visit distinguishes a skipped call, a closed
platform and an estimated time. Connection fields use the same units
as [plan JSON](output.md).

## Operating changes

A policy layer includes a `dispatch` summary and a list of
`operations` sorted by actual departure. The optional `reference_layer`
is the index of the first layer with the same snapshot and closures
and no dispatch simulation. Matching uses the resolved file names.
The guide uses that pair for **Compare holds**.

Every operating change identifies a `trip`, a `stop` and an original
stop `sequence`. The new departure `at` is inside the atlas window.
The earlier `before` is measured on the same axis and may be negative.
The difference is the sum of `hold_seconds` and `vehicle_seconds`
added at this particular call. A `predecessor` trip required the
incoming vehicle. The trip indices in `held_for` identify passengers'
inbound services. A later call carrying only inherited delay has no
separate entry. The dispatch summary covers the whole service date.

When present, the layer's `study` uses the full
[study document](demand.md#compare-two-policies) with local ISO
arrival times and service-clock departures. These times differ
from the relative seconds in `operations`. The optional `stress`
field is the matching [delay report](stress.md#json-version-1).

## HTML templates

`mise run demo` builds `build/bracken.html` from the Bracken fixture,
[scenario list](../examples/guide.csv) and [local template](../web).
Use that template with the included network and window. The map is
hand-drawn for its particular routes and stops.

To package a custom client, add `--guide DIR` to an atlas command.
The directory supplies `index.html` and any other files it needs. Put
`{{guide.css}}` or `{{guide.js}}` in the HTML, each once, and Nightjar
inserts the complete style and script elements. `{{atlas.json}}` becomes
a script element with the ID `atlas-data`. A page that plans by itself
takes `{{inputs.json}}` with every file the atlas was made from, ID
`inputs-data`, and `{{nightjar.wasm}}` with the library given as
`--engine build/nightjar.wasm`, ID `nightjar-wasm`. JSON text encodes
less-than signs to keep feed strings inside the data element. Use
only trusted templates. The client must treat timetable strings as
text. The bundled template does not fetch remote assets.

With Node and Chromium installed, run `mise run test-demo`.
For a different browser path, build the demo and use
`node tests/page.mjs build/bracken.html /path/to/chromium`.
The checks use an isolated browser profile and a temporary copy of
the HTML at four viewport sizes.

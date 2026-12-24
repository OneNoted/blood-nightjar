# The town guide and the atlas

The [guide to Bracken Bay](https://onenoted.github.io/blood-nightjar/guide/) is one HTML file with the timetable, the planner and a page around them. Save it and it works without a connection. `mise run demo` builds the same file as `build/bracken.html`.

## Using the guide

- **Plan a trip** takes two stops and a time, as a departure or a deadline. The arrows above the trip go through the other choices, and the menu beside them sorts by arrival, changes or walking.
- **Departures** is the board of one stop. Select a stop on the map to open it. Each row unfolds into the stops that follow.
- **The date** in the header opens a calendar. The guide covers 2026 and 2027, between 07:00 and 12:00. Signal fault and held connections exist only for Monday 21 December 2026, the other days have the two closures.
- **Play** moves a marker along the trip. Between two stops its position is a drawing, not a measurement.
- **The five cards** under the map show the same question under five conditions, always with the first choice of each.
- **Missed connections** shows the earliest way on after each change that fails by one second.
- **Compare holds** opens the study of the waiting ferry: changed departures, passenger groups, loads and a slider for the delay of the train. [Holding connections](dispatch.md), [passenger groups](demand.md) and [late arrivals](stress.md) explain the numbers.

Only trips that begin and end between 07:00 and 12:00 appear. The guide never looks for changes on the network.

The address keeps what you selected. These go straight to a view:

| After the `#` | View |
| --- | --- |
| `day=20261226&from=RID&to=ISL` | Another day and another trip |
| `view=board&board=JR` | The board of Junction Rail |
| `layer=1` | The signal fault. 0 to 4 are the cards from left to right. |
| `layer=4&inspect=2` | The study, with 1 for services, 2 for passengers, 3 for loads and 4 for delays |
| `layer=4&inspect=4&delay=31&group=9` | A delay in seconds and a passenger group, counted from 0 |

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

The arrival, the number of rides and the walking time are the same as
in the guide. The command line normally searches 24 hours, the guide
only its morning. Among equal trips the guide can show one that leaves
later.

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

`--guide FOLDER` writes a page instead of JSON. The folder holds an
`index.html` with places to fill in, and the other files it names. Each
place may appear once.

| In `index.html` | Becomes |
| --- | --- |
| `{{guide.css}}`, `{{guide.js}}` or any other file in the folder | A complete style or script element |
| `{{atlas.json}}` | A script element with the ID `atlas-data`, for a page that shows a finished atlas |
| `{{inputs.json}}` | A script element with the ID `inputs-data` that holds every file the atlas was made from, for a page that plans by itself |
| `{{nightjar.wasm}}` | A script element with the ID `nightjar-wasm` that holds the library named by `--engine`, in base64 |

JSON text encodes less-than signs, so names in a feed cannot close the
element. A page still has to treat them as text, not as HTML. Use only
templates you trust. [Nightjar in a web page](browser.md) describes the
library.

The guide in [`web`](../web) fits Bracken Bay only: its map is drawn by
hand in `town.js`. With Node and Chromium installed, `mise run test-demo`
uses it like a passenger at four window sizes.

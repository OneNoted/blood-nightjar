# Nightjar

Nightjar plans public transport journeys from an unpacked GTFS Schedule
directory. It runs locally in Blood. Try the fictional Bracken Bay timetable
to catch a train, walk to a ferry and connect to the island bus.

## Open the passenger guide

Download `bracken.html` from the 0.12.0 release and open it directly in
a browser with JavaScript enabled. The [guide](docs/atlas.md) contains
the whole morning timetable, an interactive schematic, journey replay
and comparisons with three disruptions. Select a stop on the map for
departures. Open **Missed connections** to try the next ferry, or
compare step-free journeys during the lift outage. Select **Signal fault**
and **Compare holds** to see how protecting the ferry affects the
return train, ferry and island bus. Switch to **Passengers** to see
who misses a deadline and **Capacity** to find overloaded services.
In **Delays**, try adding 30 seconds to the train, then 31 seconds.

To build the same file from source, install the tools below and run
`mise run demo`. Open `build/bracken.html` locally. No server, map
service or network connection is needed to use it.

## First trip

Install [mise](https://mise.jdx.dev/), Git and the build tools for Rust.
Mise installs the pinned Rust toolchain and builds the pinned
[Transfusion](https://github.com/AfkaraLP/transfusion) interpreter once.

```sh
mise install
mise run test
mise run run -- validate examples/bracken
mise run run -- plan examples/bracken RID PARK 20261221 07:56
```

Leave Ridge Gardens at 08:00, reach Dock Rail at 08:28 and walk four
minutes to Pier 3. The 08:33 ferry reaches Glass Island at 08:47. The
08:50 island bus gets to Lantern Park at 08:58. Try starting one second
after 08:00 to see the missed connection.

## Explore the timetable

```sh
mise run run -- stops examples/bracken dock
mise run run -- services examples/bracken 20261225
mise run run -- routes examples/bracken 20261221
mise run run -- trip examples/bracken R0800
mise run run -- board examples/bracken JCT 20261221 08:15 5
mise run run -- board examples/bracken RID 20261221 07:56 1 --calls --updates examples/updates/channel.json
mise run run -- changes examples/bracken DOC
mise run run -- changes examples/bracken JCT --between R0800 C0825
mise run run -- walk examples/bracken DR PIER --step-free
mise run run -- when 20261225 24:20:00
mise run run -- plan examples/bracken RID PARK 20261225 23:40
mise run run -- plan examples/bracken RID PARK 20261226 00:48 --arrive-by --hours 3
```

`stops` searches names, IDs and public codes. Use the ID in the first
column as the origin or destination. A station stands for any of its
platforms. Use an entrance ID to include the walk inside the station.

`plan` finds the earliest arrival over the next 24 hours. With
`--arrive-by` the time is a deadline and the search finds the latest
departure. Set `--hours N` to search 1 to 168 hours in either direction.
`board` lists up to ten boardable departures by default, or 1 to 100
if you give a limit. Add `--calls` for remaining stops on each run,
including revised times, skipped stops and drop-off restrictions. Enter a date as YYYYMMDD and local agency time as HH:MM or
H:MM:SS. Extended service hours are valid up to 47:59:59. An estimate
appears as `~estimated` in text. Times describe the timetable, with
no timezone conversion or daylight-saving adjustment.

Check the [connection rules](docs/feeds.md#service-exceptions) with
`changes`. At Bracken Junction the 08:00 train has a four-minute
minimum change to the 08:25 bus, half the usual time between those
lines. Use `plan` to check the actual wait on your travel date.

### What if I miss the ferry?

```sh
mise run run -- recover examples/bracken RID PARK 20261221 07:56
mise run run -- recover examples/bracken RID PARK 20261221 09:00 --arrive-by --overrun 30 --step-free
```

The train leaves a minute to spare for the 08:33 ferry. Lose 61 seconds
after alighting and the next crossing gets you to the park at 09:26.
The [recovery report](docs/recovery.md) tests each change independently.
Try `--late 30` to see which connections survive a fixed delay.

### Choose when to leave

```sh
mise run run -- profile examples/bracken RID PARK 20261221 07:00 240
```

The [departure profile](docs/service.md#departure-profiles) finds three
useful departures between 07:00 and 11:00. Take the 08:00 train to arrive
at 08:58 or leave at 08:14 or 09:00 for later connections. A slower trip
that leaves earlier and arrives at the same time is skipped. Use this
view for timing choices and `plan --alternatives` for trade-offs with
walking and transfers.

### Check a vehicle assignment

```sh
mise run run -- blocks examples/bracken 20261221 --turnaround 300 --issues-only --updates examples/updates/channel.json
```

The [block audit](docs/vehicles.md) shows that the delayed train is
one minute short of its five-minute turnaround. It also finds a bus
that finishes at a different stop from its next assignment. Add
`--moves examples/operations/moves.csv` to allow a timed empty bus
movement between those stops.

### Protect a connection

```sh
mise run run -- connections examples/bracken 20261221 examples/operations/connections.csv --updates examples/updates/channel.json
mise run run -- dispatch examples/bracken examples/operations/protect.csv --updates examples/updates/channel.json
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --step-free --updates examples/updates/channel.json --dispatch examples/operations/protect.csv
```

With the signal fault, the train leaves just two minutes to catch
the ferry. The [dispatch policy](docs/dispatch.md) allows the boat
to wait up to three minutes. A hold of 150 seconds makes the lift
transfer possible. The island bus waits another 90 seconds and reaches
Lantern Park at 08:59:30. This policy also delays the returning train
and ferry. The ordinary timetable and input snapshot remain intact.

### Measure passenger impact

```sh
mise run run -- demand examples/bracken 20261221 examples/operations/demand.csv --loads
mise run run -- study examples/bracken examples/operations/protect.csv examples/operations/demand.csv --updates examples/updates/channel.json --capacity examples/operations/capacity.csv
```

The [passenger study](docs/demand.md) tests twelve groups against
their own travel budgets. Holding connections brings eight people
within their deadlines and puts six outside theirs. The protected
ferry carries seven more people than its example capacity. The
island bus carries three extra. Capacity is a diagnostic only.

### Test a hold limit

```sh
mise run run -- stress examples/bracken examples/operations/protect.csv examples/operations/demand.csv examples/operations/delays.csv --updates examples/updates/channel.json --capacity examples/operations/capacity.csv
```

The [delay study](docs/stress.md) reruns both timetables for thirteen
different train arrivals at Dock Rail. At 08:31:30 the crew can still
hold the ferry. One second later the transfer exceeds the limit and
the ferry leaves on schedule. Compare the Island shift and School pickup
groups to see how this decision changes who arrives on time.

### Plan a fleet

```sh
mise run run -- fleet examples/bracken 20261221 --turnaround 300 --moves examples/operations/moves.csv --summary
```

Nightjar finds [vehicle duties](docs/vehicles.md#plan-a-fleet) for all
46 fixed-time runs, including individual exact frequency departures.
With these movement times the minimum is four buses, two trains and
two ferries. Twelve modeled departures without exact times are excluded.
Omit `--summary` to see each chain of trips.

### Check gaps in service

```sh
mise run run -- headways examples/bracken PIER 20261221 08:30 90 --updates examples/updates/channel.json
```

The cancelled 09:00 ferry leaves a 62-minute gap between sailings.
The [service report](docs/service.md) groups departures by platform,
route and direction. It includes a time-weighted average wait and
reports the part of the window after the final departure separately.

### Find every stop in reach

```sh
mise run run -- reach examples/bracken RID 20261221 07:56 35
mise run run -- reach examples/bracken PARK 20261221 09:00 60 --arrive-by
```

The first query gives all six boarding locations within 35 minutes
of Ridge Gardens, including the origin. The second finds all places
where leaving at or after 08:00 can get you to Lantern Park by 09:00.
It lists each possible origin with its latest departure. The minute
budget includes waiting. The search covers a single platform, station
or entrance and runs once across the network.

Use a budget of 1 to 10,080 minutes. Rider preferences, updates,
closures and `--prefer` work as in `plan`. One choice per platform is
shown. The origin or destination station itself can contribute
multiple zero-minute platforms.

### Measure a disruption across the network

```sh
mise run run -- coverage examples/bracken RID 20261221 07:56 65 --updates examples/updates/channel.json
```

Compare all reachable platforms under the same budget. The revised
morning service puts two stops out of reach, adds time to six and
leaves four at their original elapsed time. The text view lists
changes. Use [JSON](docs/output.md#coverage) or [GeoJSON](docs/maps.md)
to include unaffected locations too.

### Compare alternatives

```sh
mise run run -- plan examples/bracken RID JB 20261221 07:56 --alternatives 4
```

The train and a two-minute walk reach Junction Bus at 08:20. The
direct bus arrives at 08:27 without any walking. These are the two
trade-offs here. Nightjar keeps one journey per distinct combination
of time, boardings and walking that no other journey matches or
beats on every measure. Arrive-by queries favor later departures.

`--alternatives N` returns up to 50 choices. `--prefer rides` ranks
the fewest boardings first, and `--prefer walk` prioritizes the least
walking. `--prefer time` is the default. Ties use time, then boardings,
then walking seconds.

### Rider preferences

Add `--step-free` to `plan` or `board` to require affirmative wheelchair
information for both vehicle and boarding stop. On a journey, alighting
stops and walking connections must also pass this check. Try
`plan examples/bracken RID PARK 20261221 07:56 --step-free` to use the
lift and reach the ferry with 30 seconds to spare.

- `--bike` requires explicit bicycle permission on every vehicle.
- `--scheduled-only` skips headway estimates and estimated boarding
  or alighting times. It still permits riding through untimed stops.
- `--min-change SECONDS` sets a floor on the total time between two
  rides. It includes the walk and any transfer time in the feed.
- `--buffer SECONDS` reserves extra time after the walking and transfer
  requirements. With `--step-free` on the first trip, a 30-second buffer
  still catches the 08:33 ferry. A 31-second buffer means waiting for
  the 09:00 sailing.
- `--max-rides N` limits boardings. Zero allows walking only.
- `--max-walk SECONDS` sets a total budget across the entire journey.

The last four options apply to journeys, profiles and network reach.
None of the access flags establish current equipment availability.

The command returns 0 for a valid query, including an empty result.
Malformed input returns 2 with a diagnostic on stderr. Run
`mise run run -- --help` for all commands.

## Service updates

Inspect a snapshot, then pass the same file to `plan` or `board`.

```sh
mise run run -- updates examples/bracken examples/updates/channel.json
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --updates examples/updates/channel.json
```

With a delayed train and a cancelled ferry, the example now reaches
Lantern Park at 10:23. The file is read once per command. Check the
snapshot timestamp before relying on predictions. See the [accepted
TripUpdate profile](docs/updates.md).

Try a lift outage with `--step-free --scenario examples/updates/lift.csv`
on the original 07:56 query. The accessible route now starts on bus 6 and
gets to Lantern Park at 09:26. The [scenario format](docs/updates.md#closures)
can also close a stop, a trip or an entire route.

Use `impact` with the same options to compare both timetables.

```sh
mise run run -- impact examples/bracken RID PARK 20261221 07:56 --updates examples/updates/channel.json
```

The train is three minutes late at the dock. The resulting arrival
at the park is 85 minutes later. Try `--hours 2` to see the connection
disappear from the shorter search window.

## Machine-readable results

Add `--json` to `plan`, `recover`, `reach`, `board` or `impact` for one versioned document on stdout.
Local timestamps include the calendar date. Each vehicle run also has
its service date and extended first-stop time. See the [output fields](docs/output.md).

Use `--geojson` with `plan` or `reach` for [journey lines or reachable
stop points](docs/maps.md). Each leg and stop retains its place in the
results even if the feed has no coordinates. Measured lines from
`shapes.txt` are clipped to the portion of the route you ride.

## Use your own feed

Extract the text files into a directory, then run
`mise run run -- validate DIR`. See [the input profile](docs/feeds.md)
for required fields, interpolation, access rules and limitations.
The examples contain original fictional data.

## Verification

`mise run test` checks the package and runs the Blood suite.
With Python 3.10 or later, `mise run verify` also exercises the CLI and
compares 100 static networks, 40 with service updates and 30 with both
updates and closures against an independent time-expanded reference.
A further 35 networks combine those disruptions with route and trip
transfer rules, checked against explicit pairs of connecting trips.
The suite independently expands headways in 48 schedules and checks
64 small fleet plans against exhaustive vehicle assignment. For
dispatch it recalculates every arrival and departure to convergence
on 36 more schedules, checking vehicle turns, decisions and boards.
Another 24 schedules test passenger group assignments and count
onboard passengers independently from their boarding intervals.
The delay study repeats those event calculations over six extra
running times on each of 16 networks and checks four separate
snapshot replays of the Bracken example.
The mixed cases compare every reachable platform and enumerate possible
first boarding times to check departure profiles. CLI examples cross-check
GeoJSON layers against the corresponding JSON. Atlas verification
reconstructs every saved Bracken journey, compares boards and itineraries
with fresh CLI searches and samples all endpoint pairs in 20 small
networks. Another 45 random schedules test how journeys continue
from a missed connection. With local Chromium installed, `mise run test-demo` also
exercises the complete HTML file at four viewport sizes, including
every sample group journey, load link and delay outcome.
To reproduce a single static case, pass its seed to
`python3 tests/oracle.py --seed 907 --cases 1`.

## Releases

- [0.12.0 · Weighted delay studies and interactive hold limits](docs/releases/v0.12.0.md)
- [0.11.0 · Passenger demand, policy comparisons and vehicle loads](docs/releases/v0.11.0.md)
- [0.10.0 · Protected connections and vehicle delay simulation](docs/releases/v0.10.0.md)
- [0.9.0 · Missed connections and updated stops on departure boards](docs/releases/v0.9.0.md)
- [0.8.0 · Offline passenger map, journey replay and atlas export](docs/releases/v0.8.0.md)
- [0.7.0 · Service-specific transfers and interchange inspection](docs/releases/v0.7.0.md)
- [0.6.0 · Block audits, empty movements and vehicle scheduling](docs/releases/v0.6.0.md)
- [0.5.0 · Headways, departure profiles and connection margins](docs/releases/v0.5.0.md)
- [0.4.0 · Reachability, network coverage and map layers](docs/releases/v0.4.0.md)
- [0.3.0 · Service updates, closures and journey impact](docs/releases/v0.3.0.md)
- [0.2.0 · Arrive by, rider preferences and alternatives](docs/releases/v0.2.0.md)
- [0.1.0 · Timetables and earliest arrival](docs/releases/v0.1.0.md)

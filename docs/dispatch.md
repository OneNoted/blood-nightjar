# Holding connections and turning vehicles

The train to Dock Rail arrives three minutes late. Can a passenger
using the lift still catch the ferry? Which other trips would have
to wait? Nightjar can compare a proposed operating policy with the
same timetable, snapshot and closures without it. All changes are
local simulations. The commands never send instructions to vehicles.

## Inspect the connections first

```sh
mise run run -- connections examples/bracken 20261221 examples/operations/connections.csv --updates examples/updates/channel.json
```

The [request list](../examples/operations/connections.csv) contains
three changes. The first is from train R0800 at Dock Rail to ferry
F0833 at Pier 3. The second connects this ferry to bus L0850 at Glass
Island. The third checks a change to Crosstown at Bracken Junction.

The 08:31 train arrival is 120 seconds before the scheduled sailing.
A step-free change needs 270 seconds. The shortfall of 150 seconds
fits the first request's 180-second limit. Before any holds, the
island bus and the Crosstown bus each have 60 seconds spare.

```csv
from_trip_id,from_sequence,to_trip_id,to_sequence,max_hold_seconds,step_free
R0800,40,F0833,1,180,1
F0833,2,L0850,1,120,1
R0800,30,C0825,10,30,0
```

Identify individual calls by their original `stop_sequence` values
in stop_times.txt. Use `trip` to check a pattern and `changes --between`
to inspect the [transfer rule](feeds.md#service-exceptions). Each
pair must join two different fixed trips on the same service date.
The arrival must permit ordinary drop-off and the departure must
permit boarding. Frequency templates do not identify a unique run.
The last two columns give the additional wait allowed at that
departure, from 0 to 86400 seconds, and a 1 for confirmed step-free
access or a 0 for ordinary transfers. A blank access flag means 0.

A pair can appear once. Several arrivals may request the same
departure, provided their caps agree. The change minimum incorporates
the fastest appropriate walking path and the applicable trip, route or
stop rule. A zero cap monitors a connection without requesting a hold.

## Run a simulation

```sh
mise run run -- dispatch examples/bracken examples/operations/protect.csv --updates examples/updates/channel.json
```

The [policy](../examples/operations/protect.csv) has one data record.

```csv
service_date,turnaround_seconds,moves,connections
20261221,300,moves.csv,connections.csv
```

The first two fields set the date and vehicle turnaround, from 0 to
86400 seconds. The `moves` column names a [directed vehicle movement
table](vehicles.md#allow-a-vehicle-move). Leave it blank if vehicles
can only continue from the same platform. The `connections` column
is optional. Leave it out or blank to model only turnarounds, as in
[turns.csv](../examples/operations/turns.csv). Paths resolve relative
to the policy file. Files and column names are case-sensitive.

| Run | Before | Projected | Reason |
| --- | --- | --- | --- |
| F0833 | 08:33 | 08:35:30 | A 150-second wait lets passengers from R0800 reach the ferry. |
| R0835 | 08:35 | 08:36 | The train needs five minutes at Dock Rail after R0800. |
| L0850 | 08:50 | 08:51:30 | The ferry now arrives at 08:49:30. Changing takes two minutes. |
| F0852 | 08:52 | 08:54:30 | The returning boat also needs five minutes. |

These times are feasible under the model. The projected transfer
margins at both ferry terminals are exactly zero. The holds leave no
extra time for slower walking or uncertainty.

## Use the projected service

```sh
mise run run -- connections examples/bracken 20261221 examples/operations/connections.csv --updates examples/updates/channel.json --dispatch examples/operations/protect.csv
mise run run -- blocks examples/bracken 20261221 --updates examples/updates/channel.json --dispatch examples/operations/protect.csv --issues-only
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --step-free --updates examples/updates/channel.json --dispatch examples/operations/protect.csv
```

Run the planner again without `--dispatch` to compare against the
same fault. The protected arrival at Lantern Park is 08:59:30,
compared with 10:23. The [passenger guide](atlas.md) contains both
options. An `impact` or `coverage` command always compares with the
original timetable, before any updates or closures.

All commands that accept a snapshot, except `dispatch` itself, can
apply a policy with `--dispatch FILE`. Routing outside its service
date uses ordinary service. The simulation changes only the specified
date, including its trips after midnight. A passenger's `--buffer`,
`--min-change` and access preferences apply to journey selection.
They never cause a vehicle to wait longer.

## How delays propagate

First load the scheduled service, then apply predictions and closures.
Order active [block assignments](vehicles.md) by original departure.
The next job on each block can start when its vehicle finishes the
previous job, moves to the start platform and completes the turnaround.
A shortfall shifts the whole next trip, including its first arrival.
Slack between jobs can absorb earlier delays. Changing vehicle
classes or omitting a necessary empty move is an error.

At a protected departure, calculate each incoming passenger's ready
time using the revised arrival and the transfer minimum. Compare
with the departure after inherited vehicle delays. Ignore requests
that need more than the allowed wait. Hold until the latest remaining
passenger is ready, applying the cap once to the whole departure.
The hold adds dwell. It leaves arrival at that call and all earlier
events unchanged. Later calls retain their running and dwell times.

A dependency graph stores the start of each affected trip and each
protected departure. An incoming arrival depends only on holds
strictly before that call. Two trips can exchange passengers more
than once. If a sequence of positive holding requests and vehicle
links would depend on its own result, the simulation rejects that
cycle. Every projected time must fit the 48-hour service clock.

## Read the reports

Both commands accept `--json`. A `connections` report measures the
operating times supplied to it. Its `margin_seconds` is departure
minus arrival minus `minimum_seconds`. A negative margin is
`within_limit` or `too_late`. A nonnegative one is `ready`.
Unavailable calls identify the inbound or outbound side. Missing
links and transfer bans are `no_path` and `prohibited`.

A `dispatch` report keeps the initial review in each decision's
`connection`. The two new margins bracket the shared hold, after
earlier delays have propagated. A rescued connection is `held`.
Several requests may report the same `extra_seconds`. Sum the holds
in `shifts` or use `total_hold_seconds` to count each wait once.
Each shift has a `start_delay_seconds` due to vehicle availability,
a list of held departures and the final `delay_seconds` at release.
The sum of release delays includes downstream effects. It is not a
passenger-weighted cost. To measure changes in passenger travel time
and compare deadlines, use a [policy study](demand.md#compare-two-policies).

The model assumes no running time recovery, capacity limits, reserve
vehicles, crew constraints or platform conflicts. It does not infer a
hold from a timed transfer in transfers.txt. Passenger access closures
can rule out a change without removing the vehicle from its block.
A cancellation or withdrawal can create a new positioning movement.

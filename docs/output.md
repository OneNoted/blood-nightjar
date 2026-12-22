# JSON output

```sh
mise run run -- board examples/bracken PIER 20261226 00:01 1 --json
mise run run -- plan examples/bracken RID PARK 20261226 00:48 --arrive-by --json
```

These commands return one UTF-8 JSON object with `version` 1. Treat new
fields as optional additions. The `timezone` field comes from agency.txt
or is empty. Timestamps such as `2026-12-26T00:20:00` describe local
calendar dates and times, without a UTC offset. The inclusive `earliest`
and `latest` values bound the query. A valid query that finds nothing
returns an empty result array. Input errors still use stderr and status 2.

When using [dispatch](dispatch.md), the optional `dispatch` summary
identifies the simulated service date, turnaround, shifted runs, extra
release time across those runs and totals for direct holds. The input
snapshot timestamp stays unchanged. A run's `update.simulated` flag
distinguishes a simulated revision from an ordinary prediction. The
entity ID stays intact for revised snapshot entries. For a newly
projected run it takes the form `dispatch/YYYYMMDD/TRIP_ID`.

The [passenger reports](demand.md) use the same local time convention.
A demand report includes one optional journey per group and an
optional list of used runs with call loads. A policy study includes
both sets of arrivals and passenger counts by outcome. A
[delay report](stress.md#json-version-1) includes the modeled
outcomes of every sample and exact integer weights.

## Plans

The top level gives the requested `from` and `to` IDs, the `arrive_by`
flag and a ranked array of `journeys`. A station may resolve to a
different platform in each journey.

Each journey has `from_stop_id`, `to_stop_id`, `departure`, `arrival`,
`duration_seconds`, `rides`, `walk_seconds`, `wait_seconds` and
chronological `legs`. Duration starts when you leave. Waiting counts
only the gaps between legs. Each leg records `from` and `to` stop
objects, `departure`, `arrival` and `wait_before_seconds`.

- A `ride` includes a `run` and an empty `pathways` array.
- A `walk` has a null run and ordered pathway segments. Each segment
  has a pathway ID, endpoints, mode and duration in seconds.
- A `transfer` with no physical pathway uses a duration from an explicit
  minimum-transfer rule. Both the run and the pathway list are empty.
  The duration counts toward the walking budget.

Every ride after the first has a `connection_before` object. The
`interval_seconds` run from the previous vehicle's arrival to this
departure. The `minimum_seconds` are the largest of the intervening
`walk_seconds`, the transfer rule and the rider's `--min-change` floor.
Deduct that minimum and the requested `buffer_seconds` from the interval
to get `spare_seconds`. This is the remaining margin after all constraints.
A zero means an exact fit. The object is null on the first ride and
on walking and transfer legs. Wait before the leg can exceed the
remaining margin.

## Boards

The top level identifies the requested `stop_id`. Each entry in
`departures` contains the exact boarding `stop`, `departure` and
`run`. A stop object holds the original stop ID and name, effective
wheelchair boarding code and a `point` containing latitude and longitude
or null when no coordinates are available.

With `--calls`, each departure includes a `calls` array of subsequent
stops on the run, in order. Otherwise the field is null. A call has a
`stop`, original `sequence`, local `arrival` and `departure`, an
`estimated` flag and a drop-off `status`.

| Status | Meaning |
| --- | --- |
| `open` | Ordinary drop-off is possible with these rider options. |
| `skipped` | The update removed this call. Both timestamps are null. |
| `closed` | The platform or its station is closed in the scenario. |
| `restricted` | The service does not allow ordinary drop-off. |
| `inaccessible`, `access_unknown` | The step-free filter excludes this platform. |
| `estimate_excluded` | The scheduled-only filter excludes this time. |
| `outside_calendar` | Arrival falls beyond year 9999. Unsupported timestamps are null. |

## Recovery

A [recovery report](recovery.md) wraps the first choice in a `plan`
document and gives the inclusive `cutoff` for fallback journeys.
Each element of `changes` describes a separate setback. The zero-based
`inbound_leg` and `onward_leg` index rides in the original itinerary.
An intervening walk has yet to start. At the `available` instant the
passenger has used `spent_rides` and `spent_walk_seconds`.

`connection_possible` is true if `extra_seconds` fits in
`spare_seconds`. Each journey in `remaining` starts at `available`
and includes the initial wait. Its first ride still has a connection
margin. `arrival_change_seconds` compares the first option's arrival
to the original arrival. It is null if the array is empty. No changes
are listed for a direct journey or an empty plan.

## Reach

A reach document has a `stop_id` for the requested anchor, an
`arrive_by` flag and an array of `stops` in order of increasing
`elapsed_seconds`. Each row includes a `stop` object, `rides`,
`walk_seconds` and an `estimated` flag for the selected journey.
Only boarding locations are listed. Parents and concourse nodes
may still be used by the search.

For a forward search the row's `time` is the arrival and elapsed
time runs from the requested start. In reverse it is the departure
and elapsed time runs up to the requested deadline. This includes
waiting before the first ride or spare time after the last ride.

## Coverage

`coverage` takes the same arguments as `reach` and requires
`--updates FILE`, `--scenario FILE` or both. Its `context` gives the
search window, direction, timezone, update timestamp and closures.
The `totals` object records scheduled and revised reach counts as
well as the number of stops in each outcome. The `stops` list includes
each boarding location reachable in either search, once in feed order.

The row's `scheduled_seconds` and `revised_seconds` are elapsed times
from the corresponding reach query. Either can be null when a stop is
`lost` or `gained`. The two estimate flags follow the same convention.
For all other rows, `change_seconds` is the difference. A positive
change is `slower` in either direction. A negative change is `faster`.
The `unchanged` outcome refers to elapsed time alone. A route or the
number of transfers can still differ. The text view lists changed
stops only and marks estimated times with a trailing tilde.

## Matching vehicle runs

Use the combination of `trip_id`, `service_date` and `start_time` to
match runs across commands. The example ferry's local departure is
December 26 at 00:20, but its service date is `20261225` and its first
departure time is `24:20:00`. Frequency templates can have many runs
per service day.

The `run` object also carries `route_id`, `label`, `mode`, `headsign`,
`board_sequence`, `alight_sequence` (null on boards), `estimated`,
`wheelchair_accessible` and `bikes_allowed`. Sequence numbers refer
to the original stop_times rows, including gaps. Access and bicycle
codes use 0 for unknown, 1 for yes and 2 for no.

When applying an [update snapshot](updates.md), `snapshot_timestamp`
holds its Unix timestamp. It is null for a static query. The run's
`start_time` remains the scheduled identity. The departure and arrival
timestamps show predictions. A revised run has an `update` object with
`entity_id`, signed `departure_delay_seconds` and signed
`arrival_delay_seconds` (null on boards). For unchanged runs, `update`
is null.

The `closures` array lists each active scenario row as `kind`, `id`
and `reason` in file order. It is empty without a scenario.

## Impact

`impact` takes the same arguments as `plan` and requires at least one
of `--updates` and `--scenario`. Its version 1 document embeds two plan
documents under `scheduled` and `revised`. Both use the same time window,
rider preferences and ranking. The scheduled plan ignores both files.

When both plans have a journey the `outcome` is `comparable`. The
`change` object compares only their first choices, even if additional
alternatives were requested. Negative `departure_seconds` means leaving
earlier, including in an arrive-by query. The same revised-minus-scheduled
convention applies to `arrival_seconds`, `walk_seconds` and `rides`.
`path_changed` tests the exact scheduled runs, boarding and alighting
calls, stops and pathways. A delay on the same run alone leaves it false.

Otherwise `change` is null. The `outcome` is `lost` if only the scheduled
query found a journey, `gained` if only the revised query did, or
`unavailable` when neither one did. All three are relative to the given
time window and constraints.

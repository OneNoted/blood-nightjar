# JSON output

```sh
mise run run -- board examples/bracken PIER 20261226 00:01 1 --json
mise run run -- plan examples/bracken RID PARK 20261226 00:48 --arrive-by --json
```

Both commands return one UTF-8 JSON object with `version` 1. Treat new
fields as optional additions. The `timezone` field comes from agency.txt
or is empty. Timestamps such as `2026-12-26T00:20:00` describe local
calendar dates and times, without a UTC offset. The inclusive `earliest`
and `latest` values bound the query. A valid query that finds nothing
returns an empty result array. Input errors still use stderr and status 2.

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

## Boards

The top level identifies the requested `stop_id`. Each entry in
`departures` contains the exact boarding `stop`, `departure` and
`run`. A stop object holds the original stop ID and name, effective
wheelchair boarding code and a `point` containing latitude and longitude
or null when no coordinates are available.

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

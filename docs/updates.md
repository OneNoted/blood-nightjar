# Service updates

```sh
mise run run -- updates examples/bracken examples/updates/channel.json
```

The example is an original local snapshot. It delays a train, skips
Mill Lane, cancels the 09:00 ferry and holds a single departure of
an exact-frequency bus. The command checks each entity against the
same static feed before showing a summary. One invalid update rejects
the snapshot. Static tables are never modified.

Use the file for a single invocation with `--updates FILE` on either
`plan` or `board`. A changed train may become reachable even after
the originally scheduled time, and another bus can overtake a delayed
frequency run. The search evaluates both possibilities. A cancellation
applies only on the service date and to the named run.

In text, the snapshot timestamp appears first. Changed rides show the
entity ID and signed changes in departure and arrival time. For example,
`[signal-delay +60s/+180s]` means leaving one minute late and reaching
the alighting stop three minutes late. The board shows just the
departure offset. With `--json`, see [the structured fields](output.md).

## Accepted messages

Supply JSON with lower-camel-case field names. The supported GTFS
Realtime subset is a `FULL_DATASET` TripUpdate message. See
[the example](../examples/updates/channel.json) for the complete shape.

- The header requires `gtfsRealtimeVersion` equal to `2.0` and a Unix
  timestamp in seconds, as a number or a decimal string. Each entity
  needs a unique ID and a `tripUpdate`. An optional update timestamp
  cannot be later than the header. No network download or wall clock
  freshness check is performed.
- Give the trip descriptor a `tripId` and `startDate` (YYYYMMDD).
  Supply the scheduled first departure as `startTime` for an exact
  frequency instance. A template with estimated headways has no
  addressable scheduled run. An optional route or direction must
  agree with the timetable. Identify each run at most once.
- Use `scheduleRelationship` of `CANCELED` to remove one run without
  timing data. For scheduled service, specify a signed trip-level
  `delay` in seconds, individual `stopTimeUpdate` entries or both.
- A stop update needs a `stopSequence` or unambiguous `stopId`.
  If both are given they must identify the same call. An arrival
  delay applies from that arrival onward, a departure delay from that
  departure onward. A positive uncertainty marks affected times as
  estimated. `SKIPPED` prevents boarding or alighting at the call.
  `NO_DATA` restores scheduled timing from that stop onward.
- Adjustments may be up to a day early or late. Calls must remain
  ordered and within the original 48-hour service clock.

Binary protobuf, differential feeds, vehicle positions, service alerts,
added trips, changed platforms and absolute arrival or departure
timestamps are outside this profile. Use delay fields. Unknown keys
and conflicting records are rejected. Vehicle labels and feed version
metadata do not affect routing.

## Closures

```sh
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --scenario examples/updates/lift.csv --step-free
mise run run -- board examples/bracken PIER 20261221 08:40 --scenario examples/updates/storm.csv
```

A local scenario CSV gives one closure per row in the three columns
`kind,id,reason`. Use the original feed ID, and quote reasons containing
commas. The scenario applies throughout the whole query across every
service date. Use a TripUpdate cancellation for a particular run.
You can supply both files. The snapshot is validated first and closures
take precedence over predictions.

- `route` suspends every trip on that route.
- `trip` suspends the named trip, including all its frequency runs.
- `stop` prevents walking through, boarding or alighting at this
  location or any of its descendants. Vehicles can still pass through.
- `pathway` removes the link in both directions. An existing minimum
  transfer time cannot replace a closed link. If another route through
  the station is open, it must satisfy the same minimum.

Each reason appears in the output, including when no journey is
available. Nightjar rejects an empty scenario, unknown IDs, duplicate
closures and additional columns. The file models hypothetical closures
locally and carries no information about when service resumes.

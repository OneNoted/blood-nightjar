# Service updates

```sh
mise run run -- updates examples/bracken examples/updates/channel.json
```

The example is an original local snapshot. It delays a train, skips
Mill Lane, cancels the 09:00 ferry and holds a single departure of
an exact-frequency bus. The command checks each entity against the
same static feed before showing a summary. One invalid update rejects
the snapshot. Static tables are never modified.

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

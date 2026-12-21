# Service analysis

## Headways and waits

```sh
mise run run -- headways examples/bracken PIER 20261221 08:30 90
mise run run -- headways examples/bracken PIER 20261221 08:30 90 --updates examples/updates/channel.json
```

The example window starts at 08:30 and ends at 10:00. Both boundaries
are inclusive. The scheduled ferry departures are 08:33, 09:00 and
09:35. Removing the middle departure creates a 62-minute gap between
sailings and leaves a 25-minute tail after the last boat.

Choose a window from 1 to 10,080 minutes. The command accepts the
`board` filters, `--updates` and `--scenario`. Only pickups are counted.
Each group has a platform, route and direction, with null for unspecified
direction in JSON. A group can still contain different branches or
destinations. It measures service at the boarding location. Check
`plan` for connectivity to a particular destination.

A revised report includes groups present in either timetable. A
suspension can reduce a group's count to zero. A delay can put a
previously unavailable departure inside the window. An empty list
means neither timetable had eligible service there.

### Reading a row

The version 1 JSON document has a `groups` array. Use the local
timestamps `first` and `last` for the first and last departures.

- `scheduled_departures` counts eligible departures before changes.
  `departures` counts them after changes. `estimated_departures` is
  the subset that depends on frequency estimates or uncertain calls.
- `distinct_times` counts vehicles leaving at the same second once.
  `mean_headway_seconds` is the elapsed time between the first and
  last departures divided by one less than that distinct count.
  It is null with fewer than two times.
- `longest_gap_seconds` includes the gap before the first departure
  and the tail after the last. Ties use the first interval.
  `gap_start` and `gap_end` give its endpoints.
- `unserved_tail_seconds` measures the time after the last departure.
  With no service it covers the entire window.
- `mean_wait_seconds` assumes evenly distributed passenger arrivals
  between the window opening and the last departure. For an interval
  of length *g* ending in a departure, the average wait is *g / 2*.
  Weight these averages by their interval lengths. Equivalently, divide
  the sum of squared intervals by twice the covered time. This mean is
  null when the covered time is zero.

The mean excludes the tail because the window supplies no next vehicle
there. Read the two values together. The text view rounds means to the
nearest second. JSON retains fractional seconds. Service counts use
the same modeled departures as the board, with no passenger counts,
capacity or reliability assumptions.

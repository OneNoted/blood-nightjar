# Service analysis

## Leave time for a connection

```sh
mise run run -- plan examples/bracken RID PARK 20261221 07:56 --step-free --buffer 30
```

The train and ferry are five minutes apart. Taking the lift consumes
270 seconds and reserving 30 more leaves zero seconds spare. The ferry
and island bus are three minutes apart. Their same-stop transfer has a
two-minute minimum, leaving 30 seconds spare after the same buffer.
A later train prediction can still break either connection.

A buffer is additional time at every change of vehicle. It does not
apply to the initial walk or the final walk. A total minimum such as
`--min-change 180` can be combined with the buffer. See the [reported
connection fields](output.md#plans) for how the two interact.

## Departure profiles

```sh
mise run run -- profile examples/bracken RID PARK 20261221 07:00 240
mise run run -- profile examples/bracken RID PARK 20261221 07:00 240 --updates examples/updates/channel.json
```

A profile identifies the last possible start for each useful arrival.
Both departure and arrival must fall within the window, from 1 to
10,080 minutes. In the first example, the last departure that still
reaches Lantern Park by 08:58 is at 08:00. With the delay and ferry
cancellation, getting there at 08:58 requires the 07:10 train.

Every row uses a vehicle. A direct walk, when available, has a
continuous range of possible start times and appears separately.
The vehicle list can include a slower ride even if a direct walk
beats it. Use the same access, bicycle, walking and transfer constraints
as `plan`. In this view the objectives are later departure and earlier
arrival. Ties use fewer rides, then less walking.

The search works to the second. A forward pass finds the first possible
arrival. A reverse pass then finds the latest departure that attains it.
No earlier departure can improve either endpoint. The next pass begins
one second later, reusing the two timetable indexes. It never needs a
sampling interval. Each additional result requires another pair of
searches. Use a short window and the page limit on large feeds.

```sh
mise run run -- profile examples/bracken ART HOS 20261221 09:00 120 --limit 3
mise run run -- profile examples/bracken ART HOS 20261221 09:00 120 --limit 3 --offset 3781
```

The default page has up to 25 journeys. Set `--limit` from 1 to 200.
Keep the same input files, flags and original window when resuming.
The offset is seconds from the original start and applies only to
vehicle journeys. The last acceptable arrival stays fixed.

With `--json`, version 1 includes a [complete plan](output.md#plans)
under `plan`, the current `offset_seconds`, the next page's
`next_offset_seconds` or null, and `direct_walk_seconds` or null.
In text, each row shows the departure, arrival, duration, walking time
and trip IDs in order. A tilde marks an estimated ride.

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

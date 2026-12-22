# Passenger groups and vehicle loads

Use a demand file to test who can reach their destination on time.
Each row represents people making the same request, including their
time budget and access needs. The included [Bracken demand](../examples/operations/demand.csv)
is fictional. It covers the trips of 156 people on one morning.

## Check a timetable

```sh
mise run run -- demand examples/bracken 20261221 examples/operations/demand.csv
mise run run -- demand examples/bracken 20261221 examples/operations/demand.csv --updates examples/updates/channel.json --dispatch examples/operations/protect.csv --capacity examples/operations/capacity.csv
```

The first command reports the scheduled journeys. The second routes the
same requests during a signal fault, with a policy to hold connections.
It also shows people boarding, leaving and remaining on each vehicle.
Add `--json` to see full itineraries or `--scenario FILE` to test closures.
A dispatch policy must match the demand date.

Supply the seven columns below with 1 to 10,000 rows. IDs are local to
the feed or file. Use anonymous group labels. Each exported report
and any guide built with this demand include the requests.

```csv
group_id,from_stop_id,to_stop_id,ready,minutes,passengers,step_free
Island shift,RID,PARK,07:56,90,8,1
Walking club,RID,PARK,07:56,180,10,0
School pickup,PIER,ISL,08:31,17,6,0
```

| Column | Meaning |
| --- | --- |
| `group_id` | Unique, nonempty label. |
| `from_stop_id`, `to_stop_id` | Two distinct feed IDs. Stations expand to their platforms as in `plan`. |
| `ready` | Earliest possible departure, in local service time. Use HH:MM or HH:MM:SS through 47:59:59. |
| `minutes` | Whole minutes from readiness to the inclusive arrival deadline, from 1 to 10,080. Includes all waiting and walking. |
| `passengers` | People in this group, from 1 to 1,000,000. |
| `step_free` | 1 requires confirmed access. 0 or an empty cell permits ordinary journeys. |

Groups with the same origin, ready time and access requirement share a
single search through the latest deadline. Each group then receives
the earliest arrival at its own destination within its own budget.
Ties favor fewer boardings, then less walking. All members take the
same journey. Equal choices can concentrate demand on one service.
No group competes with another for places.

A group's departure can be later than its ready time. The `totals`
object counts people and boardings, plus passenger-seconds of waiting,
walking and riding across served groups. Waiting includes time at
the origin. The total of these three durations equals the sum over
served groups of their size times the interval from readiness to
arrival. Each row has an optional `journey` in the [plan format](output.md#plans)
and its `origin_wait_seconds`. A group that misses its deadline has
null for both fields. People using any estimated ride count once in
`estimated_passengers`.

## Inspect crowding

Use `--loads` for onboard counts alone. Supply `--capacity FILE` to
include load reporting and compare peaks against a planning limit
per route. Supply at least one route, with no duplicates, and an
integer limit from 1 to 1,000,000. Missing routes have unknown capacity.

```csv
route_id,capacity
CHANNEL,55
ISLAND,30
```

Only runs carrying people from the demand file appear. Each run keeps
its trip ID, service date and original first departure, even after
a delay. The stop clocks show actual service times for that case.
At a call, alighting happens on arrival. Through passengers stay
aboard during the dwell. Boarding happens at departure. `onward`
is the count after both steps. If several stops share a peak, the
first one supplies `peak_sequence`.

`excess_passenger_seconds` integrates the number above the limit over
each interval. In the example the ferry carries seven extra people
for 840 seconds, then the island bus carries three extra people for
480 seconds. Together they account for 7,320 passenger-seconds over
the two limits. This measure counts the same passenger on both
vehicles if applicable. An overloaded run identifies a planning
problem. The model does not deny boarding or move anyone to another
departure.

## Compare two policies

```sh
mise run run -- study examples/bracken examples/operations/protect.csv examples/operations/demand.csv --updates examples/updates/channel.json --capacity examples/operations/capacity.csv
mise run run -- study examples/bracken examples/operations/protect.csv examples/operations/demand.csv --against examples/operations/turns.csv --updates examples/updates/channel.json
```

The proposed [policy](dispatch.md) sets the demand date. Both sides
start from the same timetable, predictions and closures. By default
the baseline has no simulated dispatch. Use `--against POLICY` to
apply a second policy to the baseline on the same date. The second
example includes vehicle turnaround on both sides, isolating the
effect of the holds. Net time saved falls from 13 h 54 min to
13 h 10 min when that extra waiting is already in the baseline.

The `--json` report has `baseline` and `proposed` totals, dispatch
summaries and, with capacities, a peak per used run. Each group
has `before` and `after` arrival times. A null means there was no
journey within the group's window. The `change` counts weight each
group by size. The `step_free` object gives the same breakdown for
groups that require accessible travel.

| Outcome | Deadline met |
| --- | --- |
| `earlier`, `same`, `later` | In both cases. The signed `arrival_change_seconds` is proposed minus baseline. |
| `gained` | Only in the proposal. |
| `lost` | Only in the baseline. |
| `unavailable` | In neither case. |

For the first three outcomes, `path_changed` compares the actual
vehicle runs, boarding and alighting positions and walking paths.
A delay alone leaves the path unchanged. Only these comparable
journeys contribute to `saved_seconds`, `added_seconds` and their
difference `net_saved_seconds`. Always check the gains and losses
alongside this number. For example, School pickup loses its feasible
crossing even though the full study saves time.

See [the offline guide](atlas.md) for the corresponding passenger
filters and links from peaks to departure boards. A
[delay study](stress.md) repeats the comparison across a range of
possible arrival times at one stop.

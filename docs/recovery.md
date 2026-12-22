# Planning for a missed connection

```sh
mise run run -- recover examples/bracken RID PARK 20261221 07:56
mise run run -- recover examples/bracken RID PARK 20261221 07:56 --late 30 --step-free
mise run run -- recover examples/bracken RID PARK 20261221 09:00 --arrive-by --overrun 30 --step-free
```

The first trip in Bracken has two changes. Suppose you lose a minute
looking for the correct exit at Dock Rail. The ordinary four-minute
walk still reaches the 08:33 ferry exactly. The step-free path takes
30 seconds more and misses the sailing. The next one leaves at 09:00.

## How to read a result

Nightjar takes the first journey that `plan` would recommend. For
each pair of successive rides it asks what happens if you lose time
immediately after leaving the first vehicle. Each calculation starts
again from the original journey. Missing the ferry and missing the
island bus are different experiments.

The default delay is the spare margin plus one second, just long
enough to invalidate this specific change. Set `--late SECONDS` from
0 to 86400 to test the same delay at every change. An exact fit is
feasible. A miss refers to the original connection. A different route
or boarding at another platform could still meet the original arrival.

The new search starts at the alighting stop before walking to the
next platform. The clock moves forward by the delay. The search
remembers the arriving service for trip and route transfer rules.
Rides and walking already completed count against their respective
limits. Rider filters, change times, buffers, updates, closures and
sorting preferences still apply. The text shows only the remaining
journey for each case. Its duration includes any wait after becoming
available. The signed change compares final arrivals.

## Time limits and alternatives

For a forward departure the original `--hours` horizon applies to
the new arrivals as well. With `--arrive-by`, the original plan must
meet the requested deadline. Recovery also has this bound unless you
specify `--overrun MINUTES` from 1 to 10080. A late arrival then shows
both the time lost against the original plan and the time past the
deadline. All endpoints are inclusive.

Use `--alternatives N` to see up to 50 Pareto choices per change.
Only the original plan's first journey is tested. For structured
results use [JSON](output.md#recovery). See the [offline guide](atlas.md)
for replay and comparisons inside a fixed window.

## Scope

This models a delay affecting one passenger. No service is held
or retimed. To change the service itself, use [updates](updates.md).
A change between two scheduled runs counts even when a vehicle might
continue in service. No recovery is reported for a direct journey,
a walking trip or a query without any original journey.

# Test the effect of a late arrival

What if the delayed train loses another half minute on its approach
to Dock Rail? Run a [passenger study](demand.md) again for each delay
you want to try. The `stress` command keeps the baseline, proposed
policy, passenger groups and operating conditions paired at every
sample.

```sh
mise run run -- stress examples/bracken examples/operations/protect.csv examples/operations/demand.csv examples/operations/delays.csv --updates examples/updates/channel.json --capacity examples/operations/capacity.csv
```

The example starts with the train three minutes late at Dock Rail.
The ferry's scheduled departure is 08:33. The lift transfer needs
270 seconds and the crew can wait up to 180 seconds.

| Extra time | Train arrival | Ready at Pier 3 | Ferry departure | Island shift |
| --- | --- | --- | --- | --- |
| 0 s | 08:31:00 | 08:35:30 | 08:35:30 | At the park by 08:59:30 |
| 30 s | 08:31:30 | 08:36:00 | 08:36:00 | At the park by 09:00:00 |
| 31 s | 08:31:31 | 08:36:01 | 08:33:00 | Misses the deadline |

At 31 seconds the requested hold exceeds the cap. The policy releases
the ferry on time. The island bus can also leave on time. The six
passengers in School pickup can now make their 08:48 deadline at
Glass Island. Opening the [offline guide](atlas.md) with
`#layer=4&inspect=4&delay=30&group=0` starts one second before this
change. Move one step to the right, then change the group.

## Specify the experiment

Pass an unpacked feed directory, one [dispatch policy](dispatch.md),
a [group file](demand.md#check-a-timetable) and a delay CSV in that
order. The policy supplies the service date. Use the same four
columns as [the sample](../examples/operations/delays.csv).

```csv
trip_id,stop_sequence,extra_seconds,weight
R0800,40,0,5
R0800,40,30,3
R0800,40,31,2
```

- Select one scheduled trip and one arrival after its first call.
  Every row must refer to the same trip and sequence. The call must
  be active, open and served. Frequency templates are unsupported.
- List 2 to 128 samples in strictly increasing order of whole extra
  seconds. Start at zero. Times for the run and its downstream
  assignments must remain within the 48-hour service clock.
- Give each sample a positive integer weight. Their sum must be at
  most 1,000. The three rows above represent 50%, 30% and 20%.
  Equal weights give each outcome equal influence.

All samples start from the same feed after the optional
`--updates FILE` and `--scenario FILE`. Each sample lengthens the
running time immediately before the arrival. It moves the arrival,
departure and all later calls by that amount. Earlier events,
including the original first departure, stay in place. Existing
predictions, skipped calls and cancellations on other trips still
apply. Both policies then run independently on this timetable.

By default the baseline uses those input times directly. To include
vehicle turnaround on both sides, add
`--against examples/operations/turns.csv` in the Bracken example.
To test how the lift changes the outcome, add
`--scenario examples/updates/lift.csv`. The requested accessible
connection is then unavailable at every sample, so the ferry never
waits for that train.

## Interpret the results

Every group takes the earliest feasible journey under each sampled
timetable. This assumes passengers know which services are available
and can change plans. The results describe these hypothetical inputs.
They do not estimate the probability of a real disruption. No values
are interpolated between samples. Several groups can switch at once.
A larger delay can improve some journeys by changing a dispatch decision.

For each group, sum the weights of samples meeting its deadline and
divide by the total weight. With the full sample file the first four
delays have weights 30, 12, 10 and 8. Together they give Island shift
60% coverage under the proposal. School pickup has 40%. The weighted
mean number of passengers served under the proposal is
`(60 × 150 + 40 × 148) / 100 = 149.2`. Capacity limits only flag
excess demand. They never remove a passenger from a journey.

## JSON version 1

Use `--json` to retain every group outcome and decision. The report
identifies the service date, time zone, snapshot, closures and the
target trip, stop and sequence. Divide weights by `total_weight`
only when interpreting the results. Displayed means in text are
rounded to three decimal places.

| Field | Meaning |
| --- | --- |
| `baseline`, `proposed` | `served_weight` and `step_free_served_weight` sum each served passenger count times its sample weight. `worst_served` is the minimum count and `worst_extra_seconds` the earliest tested delay attaining it. |
| `with_capacity` | With limits, `overload_weight` counts samples with any measured overload by weight. `unchecked_weight` covers samples with any used run missing a limit. These can overlap. Ignore both fields without limits. |
| `samples` | Ordered delays, weights and `input_arrival` on the service clock before dispatch. Each side gives its service and access counts, estimates, optional dispatch summary and optional crowding measures. |
| `samples[].change` | [Passenger outcomes](demand.md#compare-two-policies) for this sample. Time saved and added count people served in both cases. |
| `samples[].connections` | The proposed policy's requests in input order. Includes final departure when available, status, remaining margin, limit and shared hold. Use the dispatch summary to count one hold per departure. |
| `groups` | Label, size, access, deadline, baseline and proposed success weights. Each `arrivals` array follows sample order. The `before` and `after` fields are local timestamps or null when no journey meets the deadline. |

The command permits up to 5,000 passenger searches, 20,000 pairs of
groups and samples, and 20,000 pairs of transfer requests and samples
across both policies. Each sample uses two searches per distinct
combination of origin, ready time and access. A clock overflow or
infeasible dispatch stops the experiment and identifies the delay.

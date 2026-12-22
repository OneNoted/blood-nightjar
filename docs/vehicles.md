# Vehicle work

## Check published blocks

```sh
mise run run -- blocks examples/bracken 20261221 --turnaround 300 --issues-only
mise run run -- blocks examples/bracken 20261221 --turnaround 300 --issues-only --updates examples/updates/channel.json
```

A block is the sequence of trips assigned to a vehicle using
`block_id` in trips.txt. The report checks a single service date
including work after midnight on that service clock. The default
turnaround is zero seconds. Supply the minimum time you require
between trips, up to 86,400 seconds. This is a vehicle constraint
independent of passenger transfer rules.

The audit sorts runs by their original first departure. Delaying one
run keeps its original place in the sequence. A cancellation removes
the run and puts its neighbors next to one another. A route or trip
closure removes that work. Passenger access closures do not imply
the vehicle stopped running. A skipped passenger call keeps its
scheduled location in the vehicle path.

Nightjar counts a vehicle as occupied from arrival at its first
location through departure from its final one. Each adjacent pair
has a signed gap from release to next occupation. A negative gap is
an `overlap`. A change of agency or mode is `incompatible`. Between
two different platform IDs, `unlinked` means a vehicle move needs
to be established. A passenger walkway cannot establish it.

When one trip finishes where the next begins, the margin is the gap
less the turnaround. A negative margin indicates a `short_turn`.
A feasible pair is marked `ready`. These checks describe consecutive
assignments. They do not propagate delays forward or examine work
on neighboring service dates. For a simulation that propagates
delays through the rest of each block, try [dispatch](dispatch.md).
Pass `--dispatch FILE` to audit the resulting work or optimize a
new fleet for it. The policy must use the requested service date.
Both vehicle commands inherit its movement table and turnaround.
Explicit `--moves` or `--turnaround` options override these assumptions
in the subsequent audit or optimization only.

In Bracken the island bus finishes at Lantern Park at 08:58. Its next
assignment starts at Glass Island at 09:18. This pair needs a vehicle
move. With the update snapshot, Train2 also has only four minutes at
Dock Rail before its next trip, one minute below the example minimum.

## Allow a vehicle move

```sh
mise run run -- blocks examples/bracken 20261221 --turnaround 300 --moves examples/operations/moves.csv --issues-only
```

The example movement file gives the bus eight minutes from Lantern
Park back to Glass Island. With the five-minute turnaround there are
seven minutes spare. All ten scheduled blocks now pass the local
checks. Add the prediction snapshot to see the remaining train issue.

Supply a CSV with exactly `mode,from_stop_id,to_stop_id,seconds`.
Use a mode from the routes listing, two distinct boarding location IDs
and 1 to 86,400 seconds. Define each directed movement once per mode.
An empty movement file, unknown ID, station parent or repeated rule
is an error. Empty vehicles use the given direction only. No path is
inferred through a chain of movements, from a walking path or from
a shared station parent. A vehicle in the same location needs zero
movement time. Turnaround applies on top of any movement.

## Scope of block counts

Trips without a block are unassigned. Exact frequency runs are
counted individually as unassigned, even if a template has a block
ID. A template alone cannot identify how its many instances should
be distributed among vehicles. Non-exact headways give modeled counts
under `excluded_estimates` and provide no specific vehicle assignment.
An individual run with uncertain endpoint times stays in the schedule
with `estimated` set.

Use `--json` for the individual runs and their `turn_before` records.
Times are service clocks, including extended hours. `start_time` is
the scheduled identity. The occupation times reflect any predictions.
The first run of a duty has no turn. A null margin means the movement
is unknown or the vehicles are incompatible. `--issues-only` suppresses
clean blocks while keeping the totals for all blocks.

## Plan a fleet

```sh
mise run run -- fleet examples/bracken 20261221 --turnaround 300 --moves examples/operations/moves.csv --summary
mise run run -- fleet examples/bracken 20261221 --turnaround 300 --moves examples/operations/moves.csv --updates examples/updates/channel.json --json
```

The optimizer assigns all fixed and exact-frequency work afresh,
independent of published block IDs. It minimizes vehicle count for
the chosen service date. A vehicle can continue on another route
with the same agency and mode. Its previous run must finish early
enough to make the specified move and turnaround before the next
occupation starts. A movement table is often important for routes
where only one direction carries passengers.

At Bracken, the 46 fixed-time runs need 36 vehicles if every
continuation must start where its predecessor finishes. This exposes
the effect of missing return trips on the island and hospital routes.
Add the five empty movements in the sample and eight vehicles suffice.
Under the prediction snapshot the new minimum is nine. The late
railway and shuttle departures each require one more vehicle, while
the ferry cancellation frees one. Both results exclude 12 modeled
departures without exact times. They cannot establish the fleet
needed for the entire operating day.

### How the minimum is found

Each run has a release and a start. Matching a release to a later
start joins two jobs into one duty and saves one vehicle. Every
release and start can be matched at most once. Links always point
forward in start order, so following them cannot produce cycles.
Simultaneous zero-duration work follows feed order.

The scheduler indexes possible starts by agency, mode and location.
For a release and a possible destination, a binary search finds the
first eligible start. The entire suffix is available without storing
every possible pair. At a single terminal the scheduler pairs earlier
releases with earlier feasible starts. With additional moves, a search
for alternating paths can reassign earlier matches to connect another
pair. A maximum matching gives the minimum number of duties under these
constraints. The schedule minimizes neither idle time nor empty running.

### Read the result

The `classes` in the version 1 JSON document count vehicles and runs
per agency and mode. Occupation includes terminal dwell. Movement
time covers empty trips. Spare time covers the intervals between
jobs after deducting movement and turnaround. Before the first job
and after the last, no depot movement or waiting is charged.
`duties` gives the numbered sequences with the same run and turn
fields as the audit. `--summary` returns the totals with an empty
duty list.

This is a planning model. It assumes vehicles within each class are
interchangeable. Check depot access, vehicle equipment, capacity,
fuel or charge, crew rules, simultaneous platform use and adjacent
service dates separately. No stock or staff roster is inferred.

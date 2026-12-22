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
on neighboring service dates.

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

## Scope of the counts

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

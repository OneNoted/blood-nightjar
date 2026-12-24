# Changelog

## 0.13.0

Nightjar builds with [Blood](https://blood-lang.org) itself, and it has a [web page](https://onenoted.github.io/blood-nightjar/) that plans trips without installing anything.

New:

- The page plans trips in Bracken Bay on a map and in a timetable diagram, with five service conditions and the way on after every missed connection.
- A second page [opens GTFS files](https://onenoted.github.io/blood-nightjar/open/) of real cities, draws their lines and the travel time to every stop, and plans trips between any two of them. The files are not uploaded.
- A WebAssembly library with a small JavaScript class for your own pages.
- The offline guide plans by itself and covers every day of 2026 and 2027. It used to carry the finished trips of one morning.
- Every command has `--help`, and there is `--version`.
- Text output is new: aligned columns, stop names in every heading, durations such as `4 min 30 s`.
- An unknown stop gets suggestions, and days may be written as `2026-12-21`.
- Feeds with extended route types, with empty transfer types, with in-seat transfers and with repeated points in a shape are read.
- `validate` says which commands a mistake in `shapes.txt` concerns.
- Programs for Linux and macOS.

Changed:

- A wrong argument ends with exit code 2 and a reason.
- `--alternatives` and the length of a board go up to 200.
- Of two walks that take equally long, the one with fewer parts is taken.
- Coordinates that are not finite numbers are refused.
- `--json` has two more fields. All others are unchanged.

Gone:

- The command `clock`.
- The Python scripts. What they checked is now tested in Blood.

## Earlier versions

- 0.12.0: delay studies with weighted samples
- 0.11.0: passenger groups, policy comparisons and vehicle loads
- 0.10.0: protected connections and delays carried on by vehicles
- 0.9.0: the way on after missed connections, and following stops on boards
- 0.8.0: the offline guide and atlas export
- 0.7.0: transfer rules for lines and trips
- 0.6.0: checks of vehicle blocks, empty movements and the smallest fleet
- 0.5.0: gaps in service, departure profiles and margins at changes
- 0.4.0: stops in reach, coverage and layers for maps
- 0.3.0: delays, cancellations, closures and their impact
- 0.2.0: arrive by, options for riders and alternatives
- 0.1.0: timetables and earliest arrival

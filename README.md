# Nightjar

A public transport trip planner for GTFS timetables. It runs in the browser and on the command line, and it knows about delays, closures and connections you might miss.

**[Try it in the browser](https://onenoted.github.io/blood-nightjar/)** | [Guides](#guides) | [Releases](https://github.com/OneNoted/blood-nightjar/releases/latest) | [![CI](https://github.com/OneNoted/blood-nightjar/actions/workflows/ci.yml/badge.svg)](https://github.com/OneNoted/blood-nightjar/actions/workflows/ci.yml)

[![A trip from Ridge Gardens to Lantern Park by train, ferry and bus, drawn on a town map and below it in a diagram where every line is a vehicle](docs/planner.webp)](https://onenoted.github.io/blood-nightjar/)

Bracken Bay is a made-up town with a real problem: the train leaves you one minute to catch the ferry. Pick two stops, drag the time, break the lift or let the wind blow, and see what is left of the trip.

## What you can do

- **Open the timetable of a real city.** Choose the GTFS file of a transport company [on this page](https://onenoted.github.io/blood-nightjar/open/), and it draws the lines and the travel time to every stop and plans trips between them. The New York City subway opens in about a second. The file stays on your computer.
- **Plan a trip** by departure or deadline, without steps, with a bicycle, with fewer rides or less walking: `nightjar plan`. See [planning trips](docs/planning.md).
- **Ask what happens if you miss a connection**: `nightjar recover` finds the way on for every change. See [missed connections](docs/recovery.md).
- **Apply delays and closures** from a file and compare: `nightjar impact` for one trip, `nightjar coverage` for every stop in reach. See [service updates](docs/updates.md).
- **Decide whether the ferry should wait**: `nightjar study` holds connections, carries the delay on to the next runs and counts who arrives in time. See [holding connections](docs/dispatch.md).
- **Count vehicles**: `nightjar fleet` finds the smallest number that can run a day. See [vehicle work](docs/vehicles.md).

## Install

The browser version needs nothing. For the terminal, take `nightjar-linux-x86_64.tar.gz`, `nightjar-linux-arm64.tar.gz` or `nightjar-macos-arm64.tar.gz` from the [latest release](https://github.com/OneNoted/blood-nightjar/releases/latest).

Or build it with [Blood](https://blood-lang.org). On Linux you also need Clang.

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
git clone https://github.com/OneNoted/blood-nightjar
cd blood-nightjar
blood pkg update
mkdir -p build && blood build -o build/nightjar
export PATH="$PWD/build:$PATH"
```

## A first session

The example town is in `examples/bracken`. What if you lose a minute on the way to the ferry?

```console
$ nightjar recover examples/bracken RID PARK 2026-12-21 07:56
Mon 21 Dec 2026 08:00 to 08:58  58 min  3 rides  4 min on foot
  08:00  08:28  rail R   Ridge Gardens (RID) to Dock Rail (DR)               [R0800]
  08:28  08:32  walk     Dock Rail (DR) to Bracken Ferry, Pier 3 (PIER)      stairs, walk
  08:33  08:47  ferry F  Bracken Ferry, Pier 3 (PIER) to Glass Island (ISL)  [F0833]  1 min to spare
  08:50  08:58  bus L    Glass Island (ISL) to Lantern Park (PARK)           [L0850]  1 min to spare

Lose 1 min 1 s at Dock Rail and you miss the 08:33 ferry, arriving 28 min later
Mon 21 Dec 2026 08:29:01 to 09:26  56 min 59 s  2 rides  4 min on foot
...
```

Whom does a storm cut off?

```console
$ nightjar coverage examples/bracken RID 2026-12-21 08:00 60 --scenario examples/updates/storm.csv
Closed route CHANNEL: Channel crossings suspended during high winds
Closed stop OLD: Loose masonry near Old Steps
Closed trip R0814: Express train withdrawn

Reach from Ridge Gardens (RID), Mon 21 Dec 2026 08:00 to 09:00
12 stops by the timetable, 9 with the changes
3 lost, 0 gained, 0 slower, 0 faster, 9 unchanged
  lost  Old Steps (OLD)      36 min 30 s  -
  lost  Glass Island (ISL)   47 min       -
  lost  Lantern Park (PARK)  58 min       -
```

For your own city, unpack its GTFS file into a folder and start with `nightjar validate FOLDER` and `nightjar stops FOLDER NAME`.

## How it works

The search goes in rounds, one ride per round, and keeps for every stop the arrivals that no other one beats in time, rides and walking together. Nothing is computed in advance, so a delay is simply another timetable.

| Folder | What is in it |
| --- | --- |
| [`core`](core) | The planner: feeds, search, live changes, dispatch, passengers, vehicles |
| [`load`](load) | Reads the files a question needs |
| [`cli`](cli) | The program and its text output |
| [`wasm`](wasm) | The same planner as a WebAssembly library |
| [`web`](web), [`site`](site) | The town guide and the web page |

If you read it for the Blood: days, times, stops and trips are types of their own, so they cannot be mixed up. A function that touches files, the clock or the network has to declare it with `needs`, the compiler checks that, and `core` has no such function. `core/plan/property_tests.blood` builds 800 random towns and compares every plan with an exhaustive search. `mise run test` runs all tests, `mise run test-site` uses the web page in Chromium.

## Limits

Nightjar walks only where the feed has a path or a transfer, not along streets. It has no fares, no time zones and no live connection to a transport company. Some feeds are refused, with the file and line that is the reason: [the input profile](docs/feeds.md) lists what is read. Blood is pre-alpha, and so is this.

## Guides

[Planning trips](docs/planning.md), [missed connections](docs/recovery.md), [gaps and departure profiles](docs/service.md), [service updates](docs/updates.md), [holding connections](docs/dispatch.md), [passenger groups](docs/demand.md), [late arrivals](docs/stress.md), [vehicle work](docs/vehicles.md), [the town guide and the atlas](docs/atlas.md), [GeoJSON](docs/maps.md), [JSON](docs/output.md), [your own web page](docs/browser.md), [what is read from a feed](docs/feeds.md). The [changelog](CHANGELOG.md) lists the versions.

The tables in a GTFS file are CSV: [Quarry](https://github.com/OneNoted/blood-quarry) runs SQL on them, and [Folio](https://github.com/OneNoted/blood-folio) opens them as a spreadsheet. Both belong to [a collection of 24 programs in Blood](https://github.com/OneNoted/blood-transfusions-boogaloo).

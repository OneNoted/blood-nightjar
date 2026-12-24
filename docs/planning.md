# Planning trips

All examples use the made-up town of Bracken Bay in `examples/bracken`. Give a folder with the unpacked files of your own feed instead. [Input profile](feeds.md) says what has to be in it.

## Stops, days and times

```sh
build/nightjar validate examples/bracken
build/nightjar stops examples/bracken dock
build/nightjar routes examples/bracken 2026-12-21
build/nightjar services examples/bracken 2026-12-25
build/nightjar trip examples/bracken R0800
```

Commands take stop IDs, the first column of `stops`. The search looks at names, IDs and public codes. A station stands for all of its platforms, and an entrance includes the way through the station.

A day is `2026-12-21` or `20261221`, a time `07:56` or `07:56:30`. Times are on the clock of the transport company, without time zones or daylight saving. After midnight a service day goes on to 47:59:59, and `when` says what that is on the calendar:

```sh
build/nightjar when 2026-12-25 24:20
```

## A trip

```sh
build/nightjar plan examples/bracken RID PARK 2026-12-21 07:56
build/nightjar plan examples/bracken RID PARK 2026-12-26 00:48 --arrive-by --hours 3
build/nightjar plan examples/bracken RID JB 2026-12-21 07:56 --alternatives 4
```

`plan` finds the earliest arrival within 24 hours. With `--arrive-by` the time is a deadline, and it finds the latest departure. `--hours` sets how far to look, from 1 to 168.

`--alternatives` shows up to 200 choices, each better than all others in time, number of rides or walking. In the example the train needs a two-minute walk and arrives at 08:20, and the direct bus arrives at 08:27. `--prefer rides` or `--prefer walk` changes the order.

| Option | Effect |
| --- | --- |
| `--step-free` | Only vehicles, stops and walks that the feed marks as accessible |
| `--bike` | Only vehicles that the feed allows bicycles on |
| `--scheduled-only` | Never board or get off at an estimated time |
| `--min-change SECONDS` | At least this long between two rides, walking included |
| `--buffer SECONDS` | This much left over after walking and the rules of the feed |
| `--max-rides N` | At most N vehicles, 0 for walking only |
| `--max-walk SECONDS` | At most this much walking in the whole trip |

With `--step-free --buffer 30` you still catch the 08:33 ferry. With 31 seconds you take the one at 09:00. The access flags come from the feed. They do not know whether a lift works today.

Two more views answer when to leave and what a missed connection costs: [departure profiles](service.md#departure-profiles) and [missed connections](recovery.md).

## Departures

```sh
build/nightjar board examples/bracken JCT 2026-12-21 08:15 5
build/nightjar board examples/bracken RID 2026-12-21 07:56 1 --calls --updates examples/updates/channel.json
```

`board` lists the next 10 departures, or as many as you ask for up to 200. `--calls` adds the stops that follow, with delays, skipped stops and places where you cannot get off.

## Everywhere at once

```sh
build/nightjar reach examples/bracken RID 2026-12-21 07:56 35
build/nightjar reach examples/bracken PARK 2026-12-21 09:00 60 --arrive-by
```

The first command lists the six stops within 35 minutes of Ridge Gardens, itself included. The second lists every place from which you can still leave at 08:00 or later and be at Lantern Park by 09:00, with the latest departure from each. Waiting counts. The options for riders work as in `plan`.

## When something changes

```sh
build/nightjar plan examples/bracken RID PARK 2026-12-21 07:56 --updates examples/updates/channel.json
build/nightjar impact examples/bracken RID PARK 2026-12-21 07:56 --updates examples/updates/channel.json
build/nightjar coverage examples/bracken RID 2026-12-21 07:56 65 --updates examples/updates/channel.json
```

`--updates` reads delays and cancellations, `--scenario` closed stops, lines and paths. [Service updates](updates.md) describes both files. `impact` shows a trip before and after, `coverage` does it for every stop in reach.

## Changing vehicles

```sh
build/nightjar changes examples/bracken JCT
build/nightjar changes examples/bracken JCT --between R0800 C0825
build/nightjar walk examples/bracken DR PIER --step-free
```

`changes` shows how long a change takes and which rule of the feed says so. The rules can depend on the two trips: from the 08:00 train to the 08:25 bus, four minutes are enough, half of what these two lines usually need. `walk` shows the way on foot between two places.

## Results for other programs

Add `--json` for a document that is described in [JSON output](output.md), or `--geojson` to `plan`, `reach` and `coverage` for [layers on a map](maps.md). The exit code is 0 for every valid question, also when there is no trip, and 2 for a mistake, which is explained on standard error.

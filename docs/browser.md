# Nightjar in a web page

The planner is also a WebAssembly library. `mise run wasm` builds it into `build/nightjar.wasm`, and `web/nightjar.js` is the class that talks to it. It imports nothing and makes no requests. This page plans a trip in the files of `examples/bracken`, copied to a folder `town` beside it:

```html
<script src="nightjar.js"></script>
<script type="module">
  const library = await (await fetch("nightjar.wasm")).arrayBuffer();
  const files = {};
  for (const name of ["agency", "stops", "routes", "trips", "stop_times", "calendar", "calendar_dates", "frequencies", "pathways", "transfers"]) {
    files["town/" + name + ".txt"] = await (await fetch("town/" + name + ".txt")).text();
  }
  const planner = await Nightjar.open(library, files);
  const answer = planner.ask({
    feed: "town", date: "20261221", time: "07:56:00",
    ask: { about: "trip", from: "RID", to: "PARK" }
  });
  console.log(answer.journeys[0].arrival);
</script>
```

`Nightjar.open` takes the bytes of the library and an object with the text of every file. Tables that your feed does not have can be left out. The first question about a feed reads and checks it, so a mistake in a table appears there as an `Error` with the file and the line. Later questions about it are quick: under a millisecond for Bracken Bay, a tenth of a second for the New York City subway. Put a large feed in a worker, as [`site/open/worker.js`](../site/open/worker.js) does.

## Questions

| `ask` | Answer |
| --- | --- |
| `{ about: "trip", from, to }` | [Plan](output.md#plans) |
| `{ about: "recovery", from, to, late: null }` | [Recovery](output.md#recovery) |
| `{ about: "board", stop, limit: 10, calls: false }` | [Board](output.md#boards) |
| `{ about: "reach", stop }` | [Reach](output.md#reach) |

A question needs `feed`, `date` and `time`. These fields are optional and work like the options of the [command line](planning.md): `arrive_by`, `minutes` (how far to look, 1440), `alternatives`, `prefer` (`"time"`, `"rides"` or `"walk"`), `step_free`, `bike`, `scheduled_only`, `max_rides`, `max_walk`, `min_change`, `buffer`, and the names of files from `open` as `updates`, `scenario` and `dispatch`.

`planner.atlas(request)` computes every trip in a window at once, as [the town guide](atlas.md) uses it. `planner.close()` frees the memory.

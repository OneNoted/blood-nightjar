import "../nightjar.js";
import { network } from "./tables.js";
import { unzip } from "./zip.js";

const needed = ["stops.txt", "routes.txt", "trips.txt", "stop_times.txt"];
const useful = new Set([...needed, "calendar.txt", "calendar_dates.txt", "agency.txt", "frequencies.txt", "pathways.txt", "transfers.txt"]);
const MOST = 400_000_000;
let library, planner, tables;

async function gather(files) {
  const zip = files.find(file => /\.zip$/i.test(file.name)) ?? (files.length === 1 && !/\.txt$/i.test(files[0].name) ? files[0] : null);
  const found = zip ? await unzip(zip, useful) : new Map(files.filter(file => useful.has(file.name)).map(file => [file.name, { size: file.size, text: () => file.text() }]));
  const missing = needed.filter(name => !found.has(name));
  if (missing.length) throw new Error((zip ? zip.name + " has no " : "Also choose ") + missing.join(", ") + (zip ? ", so it is not a GTFS timetable" : ""));
  const size = [...found.values()].reduce((sum, entry) => sum + entry.size, 0);
  if (size > MOST) throw new Error("This timetable has " + Math.round(size / 1e6) + " MB of tables, too much for a page. The command line can read it.");
  const texts = new Map();
  for (const [name, entry] of found) texts.set(name, await entry.text());
  return texts;
}

async function load() {
  library ??= await (await fetch(new URL("../nightjar.wasm", import.meta.url))).arrayBuffer();
  const files = Object.fromEntries([...tables].map(([name, text]) => ["feed/" + name, text]));
  const opened = await Nightjar.open(library, files);
  const drawn = network(tables);
  const [first] = [...drawn.days.keys()];
  opened.ask({ feed: "feed", date: first ?? "20260101", time: "12:00:00", minutes: 1, ask: { about: "board", stop: drawn.stops.find(stop => stop.calls && stop.kind !== "2")?.id ?? drawn.stops[0].id } });
  planner = opened;
  return drawn;
}

const tasks = {
  async open({ files }) {
    tables = await gather(files);
    return load();
  },
  async sample() {
    const files = await (await fetch(new URL("../bracken.json", import.meta.url))).json();
    tables = new Map(Object.entries(files).filter(([path]) => path.startsWith("examples/bracken/")).map(([path, text]) => [path.split("/").at(-1), text]));
    return load();
  },
  async without({ name }) {
    tables.delete(name);
    return load();
  },
  async ask({ questions }) {
    return questions.map(question => planner.ask({ feed: "feed", ...question }));
  }
};

let last = Promise.resolve();
self.onmessage = ({ data: { id, task, ...input } }) => {
  last = last.then(async () => {
    const begun = performance.now();
    try { postMessage({ id, answer: await tasks[task](input), took: performance.now() - begun }); }
    catch (error) { postMessage({ id, problem: error.message.replace(/^feed\//, "") }); }
  });
};

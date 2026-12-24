import { Strings, ladder, runsOf } from "../strings.js";
import { clock, element, headline, lightness, seconds, tripRows } from "../trip.js";
import { Chart, steps } from "./chart.js";

const byId = id => document.getElementById(id);
const HOUR = 3600;
const optional = /^(pathways|transfers|frequencies)\.txt/;
const spare = ["#c62349", "#b85905", "#7647bc", "#075fb9", "#047651"];
const worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" });
const waiting = new Map();
let calls = 0;
worker.onmessage = ({ data }) => {
  const [done, fail] = waiting.get(data.id);
  waiting.delete(data.id);
  data.problem === undefined ? done(data) : fail(new Error(data.problem));
};
worker.onerror = event => { for (const [, fail] of waiting.values()) fail(new Error(event.message || "the planner could not start")); };
const send = (task, input = {}) => new Promise((done, fail) => { waiting.set(++calls, [done, fail]); worker.postMessage({ id: calls, task, ...input }); });

let net = null, ids, labels, names, chart, diagram, windowOf = [0, 0];
let state = {}, shown = {}, runs = new Map(), runsKey = "", wanted = 0, busy = false;

const top = id => {
  const index = ids.get(id);
  return ids.get(net.stops[index]?.parent) ?? index;
};
const colorOf = run => {
  const color = net.routes[run.route_id]?.color;
  if (color && color.toLowerCase() !== "#ffffff") return shade(color);
  return spare[Object.keys(net.routes).indexOf(run.route_id) % spare.length];
};
const shade = color => lightness(color) < .5 ? color : "#" + [1, 3, 5].map(at => Math.round(parseInt(color.slice(at, at + 2), 16) * .82).toString(16).padStart(2, "0")).join("");
const isoDay = () => state.day.replace(/^(....)(..)(..)$/, "$1-$2-$3");
const longDay = day => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.parse(day.replace(/^(....)(..)(..)$/, "$1-$2-$3") + "T00:00:00Z"));
const count = (n, noun) => n.toLocaleString("en") + " " + noun + (n === 1 ? "" : "s");

function say(text) {
  byId("busy").textContent = text;
  byId("busy").hidden = !text;
}

async function open(title, task, input) {
  say("Reading " + title);
  document.body.classList.add("reading");
  try {
    const { answer, took } = await send(task, input);
    await take(answer, title);
    document.documentElement.dataset.took = Math.round(took);
    return true;
  } catch (error) {
    refuse(title, error.message);
    return false;
  } finally {
    say("");
    document.body.classList.remove("reading");
  }
}

function refuse(title, problem) {
  const table = problem.match(optional)?.[0];
  const text = element("span", { class: "problem", text: title + " was not opened. " + problem + (/[.!]$/.test(problem) ? "" : ".") });
  byId("about").replaceChildren(text);
  if (!table) return;
  byId("about").append(" ", element("button", { type: "button", text: "Open it without " + table, onclick: () => open(title, "without", { name: table }) }));
}

async function take(network, title) {
  net = network;
  ids = new Map(net.stops.map((stop, index) => [stop.id, index]));
  const used = [...net.stops.entries()].filter(([, stop]) => stop.calls).sort((a, b) => b[1].calls - a[1].calls);
  if (!used.length) throw new Error("No trip in it stops anywhere");
  const often = new Map();
  for (const [, stop] of used) often.set(stop.name, (often.get(stop.name) ?? 0) + 1);
  labels = new Map(used.map(([index, stop]) => [index, often.get(stop.name) > 1 ? stop.name + " (" + stop.id + ")" : stop.name]));
  names = [...labels].map(([index, label]) => [label.toLowerCase(), index]);
  const days = [...net.days].filter(([, trips]) => trips);
  if (!days.length) throw new Error("No service runs on any day of its calendar");
  byId("day").min = days[0][0].replace(/^(....)(..)(..)$/, "$1-$2-$3");
  byId("day").max = days.at(-1)[0].replace(/^(....)(..)(..)$/, "$1-$2-$3");
  byId("about").textContent = title + ": " + count(net.trips, "trip") + " on " + count(Object.keys(net.routes).length, "route") + " at " + count(used.length, "stop") +
    ", from " + longDay(days[0][0]) + " to " + longDay(days.at(-1)[0]) + ".";
  runsKey = "";
  shown = {};
  chart.open(net);
  state = { day: goodDay(days), at: 8 * HOUR, from: used[0][0], to: used.at(-1)[0], missed: -1 };
  if (ids.has("RID") && ids.has("PARK")) Object.assign(state, { day: "20261221", at: 7 * HOUR + 56 * 60, from: ids.get("RID"), to: ids.get("PARK") });
  else await chooseEnds(used.slice(0, 6).map(([index]) => index));
  await plan();
  chart.frame([...shown.times.keys()]);
}

function goodDay(days) {
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("");
  const most = days.reduce((max, [, trips]) => Math.max(max, trips), 0);
  const good = days.filter(([, trips]) => trips > most * .7).map(([day]) => day);
  return good.find(day => day >= today) ?? good.at(-1);
}

const question = (ask, more = {}) => ({ date: state.day, time: clock(state.at % 86400, true), ask, ...more });
const reachFrom = stop => question({ about: "reach", stop: net.stops[stop].id }, { minutes: 90 });

async function chooseEnds(busiest) {
  for (const start of busiest) {
    const { answer: [found] } = await send("ask", { questions: [reachFrom(start)] });
    const far = found.stops.filter(item => item.elapsed_seconds < 75 * 60 && top(item.stop.stop_id) !== start).at(-1);
    if (!far) continue;
    Object.assign(state, { from: start, to: top(far.stop.stop_id) });
    if (found.stops.length > 25) return;
  }
}

function change(next) {
  Object.assign(state, { missed: -1 }, next);
  plan().catch(error => refuse("The question", error.message));
}

async function plan() {
  wanted++;
  fields();
  if (busy) return;
  busy = true;
  try {
    while (wanted) {
      wanted = 0;
      const now = { ...state };
      const key = [now.day, now.at, now.from].join();
      const questions = [question({ about: "recovery", from: net.stops[now.from].id, to: net.stops[now.to].id, late: null })];
      if (key !== shown.key) questions.push(reachFrom(now.from));
      const { answer: [found, reached] } = await send("ask", { questions });
      if (reached) {
        shown.times = new Map();
        for (const item of reached.stops) {
          const stop = top(item.stop.stop_id);
          if (!(shown.times.get(stop) <= item.elapsed_seconds)) shown.times.set(stop, item.elapsed_seconds);
        }
        shown.key = key;
      }
      const journey = found.plan.journeys[0];
      await loadRuns(journey, now);
      if (wanted) continue;
      shown.found = found;
      render();
    }
  } finally { busy = false; }
}

async function loadRuns(journey, now) {
  if (!journey) return;
  const end = seconds(journey.arrival, isoDay());
  const [from, to] = windowOf;
  if (now.at < from || now.at > to - 1200 || end > to || to - from > 2.5 * Math.max(HOUR, end - now.at)) {
    const start = Math.floor((now.at - 300) / 1800) * 1800;
    windowOf = [Math.max(0, start), start + Math.ceil(Math.min(12 * HOUR, Math.max(2 * HOUR, (end - start) * 1.35)) / 1800) * 1800];
    diagram.setWindow(...windowOf);
  }
  const starts = journey.legs.filter(leg => leg.run).map(leg => leg.from.stop_id);
  const key = [now.day, ...windowOf, ...starts].join();
  if (key === runsKey) return;
  const more = { time: clock(windowOf[0], true), minutes: Math.ceil((windowOf[1] - windowOf[0]) / 60) };
  const { answer } = await send("ask", { questions: starts.map(stop => question({ about: "board", stop, limit: 200, calls: true }, more)) });
  runs = runsOf(answer, isoDay(), colorOf);
  runsKey = key;
}

function fields() {
  byId("from").value = labels.get(state.from);
  byId("to").value = labels.get(state.to);
  byId("day").value = isoDay();
  byId("time").value = clock(state.at);
}

function render() {
  const { plan: { journeys: [journey] }, changes } = shown.found;
  const day = isoDay();
  if (journey) {
    byId("headline").replaceChildren(...headline(journey, day));
    byId("trip").replaceChildren(...tripRows(journey, { day, colorOf, setbacks: changes, missed: state.missed, onMiss: missed => { state.missed = missed; render(); } }));
  } else {
    byId("headline").replaceChildren(element("p", { class: "times" }, element("strong", { text: state.from === state.to ? "Already there" : "No trip found" })),
      element("p", { class: "facts", text: state.from === state.to ? "Choose another stop." : "Nothing leads there within 24 hours. The two stops may not be connected in this file." }));
    byId("trip").replaceChildren();
  }
  const setback = changes[state.missed];
  diagram.show({
    day, at: state.at, colorOf, journey, runs: journey ? runs : new Map(),
    placeOf: top, rungs: journey ? ladder(journey, runs, day, top) : [state.from, state.to].map((place, after) => ({ place, name: net.stops[place].name, after, main: true })),
    other: setback?.remaining[0] && { journey: setback.remaining[0], at: seconds(setback.available, day) }
  });
  chart.show({ times: shown.times, from: state.from, to: state.to, legs: (journey?.legs ?? []).map(drawnLeg) });
}

function drawnLeg(leg) {
  const ends = [ids.get(leg.from.stop_id), ids.get(leg.to.stop_id)];
  if (!leg.run) return { walk: true, color: "#102f4c", stops: ends };
  const run = runs.get([leg.run.trip_id, leg.run.service_date, leg.run.start_time].join(" "));
  const all = (run?.calls ?? []).map(call => ids.get(call.id));
  const [a, b] = [all.indexOf(ends[0]), all.lastIndexOf(ends[1])];
  return { color: colorOf(leg.run), stops: a >= 0 && b > a ? all.slice(a, b + 1) : ends };
}

function search(text) {
  const words = text.trim().toLowerCase();
  if (!words) return [];
  const rank = label => label === words ? 0 : label.startsWith(words) ? 1 : label.includes(" " + words) ? 2 : label.includes(words) ? 3 : 4;
  return names.map(([label, index], order) => [rank(label), order, index]).filter(([place]) => place < 4).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 40).map(([, , index]) => index);
}

function installEnd(end) {
  const field = byId(end);
  const list = byId(end + "-names");
  field.addEventListener("focus", () => field.select());
  field.addEventListener("input", () => list.replaceChildren(...search(field.value).map(index => element("option", { value: labels.get(index) }))));
  field.addEventListener("change", () => {
    const [stop] = search(field.value);
    if (stop === undefined) return fields();
    goTo(stop, end);
  });
}

function goTo(stop, end = "to") {
  const other = end === "to" ? "from" : "to";
  if (state[end] === stop) return fields();
  change(state[other] === stop ? { [end]: stop, [other]: state[end] } : { [end]: stop });
}

function install() {
  chart = new Chart(byId("chart"), { onPick: stop => goTo(stop), onDrag: (end, stop) => { if (stop !== state.from && stop !== state.to) goTo(stop, end); } });
  diagram = new Strings(byId("strings"), { from: 7 * HOUR, to: 10 * HOUR, onTime: at => change({ at }) });
  installEnd("from");
  installEnd("to");
  byId("swap").onclick = () => change({ from: state.to, to: state.from });
  byId("day").onchange = event => { if (event.target.value) change({ day: event.target.value.replaceAll("-", "") }); };
  byId("time").onchange = event => { if (event.target.value) change({ at: event.target.valueAsNumber / 1000 }); };
  byId("closer").onclick = () => chart.zoom(1.6);
  byId("wider").onclick = () => chart.zoom(1 / 1.6);
  byId("whole").onclick = () => chart.whole();
  byId("legend").append("Minutes from A ", ...steps.map(([minutes, color]) => element("span", { "--step": color, text: String(minutes) })));
  const choose = files => { if (files.length) open(files.length === 1 ? files[0].name : count(files.length, "file"), "open", { files: [...files] }); };
  byId("files").onchange = event => { choose(event.target.files); event.target.value = ""; };
  addEventListener("dragover", event => { event.preventDefault(); document.body.classList.add("over"); });
  addEventListener("dragleave", event => { if (!event.relatedTarget) document.body.classList.remove("over"); });
  addEventListener("drop", event => { event.preventDefault(); document.body.classList.remove("over"); choose(event.dataTransfer.files); });
  document.body.classList.add("ready");
}

install();
open("Bracken Bay, a made-up town", "sample");

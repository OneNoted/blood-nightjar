import "./nightjar.js";
import "./town.js";
import { Strings, ladder, runsOf } from "./strings.js";
import { clock, dayAfter, element, headline, seconds, tripRows } from "./trip.js";

const byId = id => document.getElementById(id);
const DAY = "2026-12-21";
const HOUR = 3600;
const ENTRANCE = "DE";
const cases = [
  { name: "As planned" },
  { name: "Signal fault", updates: "examples/updates/channel.json", note: "The 08:00 train runs late to the docks and the 09:00 ferry is cancelled." },
  { name: "Fault, ferry waits", updates: "examples/updates/channel.json", dispatch: "examples/operations/protect.csv", note: "The same fault. The 08:33 ferry and the island bus wait for passengers from the train." },
  { name: "Lift broken", scenario: "examples/updates/lift.csv", note: "The lift at Dock Rail is out of service. That matters if you travel step-free." },
  { name: "High winds", scenario: "examples/updates/storm.csv", note: "No ferries. The 08:14 train is withdrawn and Old Steps is closed." }
];
const first = { from: "RID", to: "PARK", at: 7 * HOUR + 56 * 60, layer: 0, access: false };
const state = { ...first, missed: -1 };
const colorOf = run => Town.colors[run.route_id];
let planner, town, diagram, runs, usualRuns, answer, frame = null;
const stations = new Map();
const markers = {};

function ask(about, extra = {}, layer = state.layer) {
  const { updates, scenario, dispatch } = cases[layer];
  return planner.ask({
    feed: "examples/bracken", date: DAY.replaceAll("-", ""), time: clock(state.at, true),
    step_free: state.access, updates, scenario, dispatch, ask: about, ...extra
  });
}

const trip = layer => ask({ about: "trip", from: state.from, to: state.to }, {}, layer).journeys[0];

function loadRuns() {
  const boards = [...stations.keys()].filter(stop => stop !== ENTRANCE).map(stop => ask({ about: "board", stop, limit: 200, calls: true }, { time: "05:00:00", step_free: false, minutes: 8 * 60 }));
  runs = runsOf(boards, DAY, colorOf);
  usualRuns ??= runs;
}

function change(next) {
  stop();
  const reload = "layer" in next && next.layer !== state.layer;
  Object.assign(state, { missed: -1 }, next);
  if (reload) loadRuns();
  render();
}

function goTo(stop, end = "to") {
  const other = end === "to" ? "from" : "to";
  if (state[end] === stop) return;
  change(state[other] === stop ? { [end]: stop, [other]: state[end] } : { [end]: stop });
}

function render() {
  answer = ask({ about: "recovery", from: state.from, to: state.to });
  const journey = answer.plan.journeys[0];
  const setback = answer.changes[state.missed];
  const usual = journey ?? trip(0);
  byId("from").value = state.from;
  byId("to").value = state.to;
  byId("access").checked = state.access;
  byId("again").hidden = Object.keys(first).every(key => state[key] === first[key]);
  if (!journey) {
    byId("headline").replaceChildren(element("p", { class: "times" }, element("strong", { text: "No way there" })), element("p", { class: "facts" }, ...whyNot(usual)));
    byId("trip").replaceChildren();
  } else {
    byId("headline").replaceChildren(...headline(journey, DAY));
    byId("trip").replaceChildren(...tripRows(journey, {
      day: DAY, colorOf, setbacks: answer.changes, missed: state.missed, onMiss: missed => { stop(); state.missed = missed; render(); }
    }));
  }
  byId("ride").hidden = !journey || seconds(journey.departure, DAY) > 11 * HOUR;
  showCases();
  diagram.show({
    day: DAY, at: state.at, runs, colorOf, journey,
    rungs: usual ? ladder(usual, journey ? runs : usualRuns, DAY) : [state.from, state.to].map((place, after) => ({ place, name: nameOf(place), after, main: true })),
    other: setback?.remaining[0] && { journey: setback.remaining[0], at: seconds(setback.available, DAY) }
  });
  drawMap(journey);
  showClock(state.at);
}

function whyNot(usual) {
  if (usual) return ["Not within 24 hours. As planned you would arrive at " + clock(seconds(usual.arrival, DAY)) + "."];
  if (leavesFrom(state.from)) return ["Not within 24 hours" + (state.access ? " without steps" : "") + "."];
  const reason = "Nothing leaves from " + nameOf(state.from) + " in this timetable. ";
  const start = startBefore(state.from);
  return start ? [reason, element("button", { type: "button", class: "offer", text: "Start at " + nameOf(start), onclick: () => goTo(start, "from") })] : [reason + "Pick another start."];
}

const leavesFrom = stop => [...runs.values()].some(run => run.calls.slice(0, -1).some(call => call.id === stop));

function startBefore(stop) {
  const way = ask({ about: "trip", from: state.to, to: stop }).journeys[0];
  const last = way?.legs.findLast(leg => leg.run)?.from.stop_id;
  return last !== state.to && ask({ about: "trip", from: last ?? stop, to: state.to }).journeys.length ? last : undefined;
}

const nameOf = id => stations.get(id).name;

function showCases() {
  for (const [index, button] of [...byId("cases").children].entries()) {
    const found = trip(index);
    const late = found && dayAfter(found.arrival, DAY);
    button.setAttribute("aria-pressed", String(index === state.layer));
    button.lastElementChild.textContent = found ? (late ? late + " " : "") + clock(seconds(found.arrival, DAY)) : "no way";
  }
  byId("note").textContent = cases[state.layer].note ?? "Every line is one train, bus or ferry: it moves right with the time and down along your way. Your trip is the thick one.";
}

function drawMap(journey) {
  const used = new Set();
  for (const leg of journey?.legs ?? []) {
    const line = leg.run ? leg.run.route_id : "walk";
    const hops = leg.run ? [[leg.from.stop_id, leg.to.stop_id]] : leg.pathways.map(path => [path.from_stop_id, path.to_stop_id]);
    for (const [a, b] of hops) for (const { edge } of town.track(line, a, b)) used.add(edge);
  }
  const closed = new Set(answer.plan.closures.map(item => item.id));
  const lines = new Set([...used].map(edge => edge.line));
  for (const edge of town.edges.values()) {
    const shut = closed.has(edge.line);
    edge.path.setAttribute("opacity", shut ? .12 : used.has(edge) ? 1 : .4);
    edge.border.setAttribute("opacity", used.has(edge) ? 1 : .5);
  }
  for (const [line, shield] of town.shields) shield.setAttribute("opacity", closed.has(line) ? .2 : lines.has(line) ? 1 : .75);
  for (const [id, { group }] of stations) group.classList.toggle("closed", closed.has(id));
  for (const [end, marker] of Object.entries(markers)) placeMarker(marker, state[end]);
}

function placeMarker(marker, stop) {
  const [x, y] = Town.stops[stop];
  marker.setAttribute("transform", "translate(" + x + " " + y + ")");
}

function showClock(at) {
  byId("clock").textContent = clock(at);
  const moving = [];
  for (const run of runs.values()) {
    const next = run.calls.findIndex(call => call.arrive >= at);
    if (next < 0 || run.calls[0].depart > at) continue;
    const to = run.calls[next];
    const from = run.calls[next - 1] ?? to;
    const track = town.track(run.line, from.id, to.id);
    const share = at <= from.depart ? 0 : (at - from.depart) / Math.max(1, to.arrive - from.depart);
    moving.push([run, Town.pointAlong(track, share) ?? Town.stops[to.id]]);
  }
  byId("traffic").replaceChildren(...moving.map(([run, [x, y]]) => {
    const group = Town.draw("g", { transform: "translate(" + x + " " + y + ")", class: "moving" });
    group.append(Town.draw("circle", { r: 13, fill: run.color }));
    const label = Town.draw("text", { y: 5.5, "text-anchor": "middle" });
    label.textContent = run.label;
    group.append(label);
    return group;
  }));
}

function passenger(at) {
  const journey = answer.plan.journeys[0];
  let place = Town.stops[state.from];
  for (const leg of journey.legs) {
    const start = seconds(leg.departure, DAY);
    const end = seconds(leg.arrival, DAY);
    if (at < start) break;
    if (at >= end) { place = Town.stops[leg.to.stop_id]; continue; }
    if (leg.run) {
      const calls = runs.get([leg.run.trip_id, leg.run.service_date, leg.run.start_time].join(" ")).calls;
      const next = calls.findIndex(call => call.arrive >= at);
      const [a, b] = [calls[Math.max(0, next - 1)], calls[next]];
      return Town.pointAlong(town.track(leg.run.route_id, a.id, b.id), (at - a.depart) / Math.max(1, b.arrive - a.depart)) ?? Town.stops[b.id];
    }
    let from = start;
    for (const path of leg.pathways) {
      if (at < from + path.seconds) return Town.pointAlong(town.track("walk", path.from_stop_id, path.to_stop_id), (at - from) / path.seconds) ?? place;
      from += path.seconds;
    }
  }
  return place;
}

function stop() {
  if (frame === null) return;
  cancelAnimationFrame(frame);
  frame = null;
  byId("rider").setAttribute("visibility", "hidden");
  byId("ride").setAttribute("aria-pressed", "false");
  byId("ride").lastElementChild.textContent = "Ride along";
  diagram.sweep(null);
  showClock(state.at);
}

function ride() {
  if (frame !== null) return stop();
  const end = seconds(answer.plan.journeys[0].arrival, DAY);
  const speed = Math.max(60, (end - state.at) / 11);
  const begun = performance.now();
  byId("ride").setAttribute("aria-pressed", "true");
  byId("ride").lastElementChild.textContent = "Stop";
  byId("rider").setAttribute("visibility", "visible");
  const tick = now => {
    const at = Math.min(end, state.at + Math.max(0, now - begun) / 1000 * speed);
    showClock(at - at % 1);
    byId("clock").textContent = clock(Math.floor(at / 60) * 60);
    diagram.sweep(at);
    const [x, y] = passenger(at);
    byId("rider").setAttribute("transform", "translate(" + x + " " + y + ")");
    if (now - begun > (end - state.at) / speed * 1000 + 1200) stop();
    else frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

function installMap() {
  const labels = { RIDGE: "R", STEPS: "6", CROSS: "9", CHANNEL: "F", ISLAND: "L" };
  const chart = byId("map");
  chart.removeAttribute("aria-labelledby");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", "Map of Bracken Bay with your trip. The two menus choose the same stops.");
  chart.querySelector("title").remove();
  town = new Town(byId("paths"), byId("badges"), line => labels[line]);
  for (const [id, station] of stations) {
    const [x, y, dx, dy, align, short] = Town.stops[id];
    station.group = Town.draw("g", { class: "station", transform: "translate(" + x + " " + y + ")", "data-stop": id });
    const label = Town.draw("text", { x: dx, y: dy, "text-anchor": align });
    label.textContent = short ?? station.name;
    station.group.append(Town.draw("circle", { r: 26, class: "hit" }), Town.draw("circle", { r: 9, class: "ring" }), label);
    station.group.addEventListener("click", () => goTo(id));
    byId("stations").append(station.group);
  }
  byId("vehicle").remove();
  const traffic = Town.draw("g", { id: "traffic" });
  chart.append(traffic);
  for (const [end, letter] of [["from", "A"], ["to", "B"]]) {
    const marker = Town.draw("g", { class: "marker " + end });
    const text = Town.draw("text", { y: 7, "text-anchor": "middle" });
    text.textContent = letter;
    marker.append(Town.draw("circle", { r: 30, class: "hit" }), Town.draw("circle", { r: 18 }), text);
    dragMarker(chart, marker, end);
    chart.append(marker);
    markers[end] = marker;
  }
  const rider = Town.draw("g", { id: "rider", visibility: "hidden" });
  rider.append(Town.draw("circle", { r: 19 }), Town.draw("circle", { r: 8, class: "core" }));
  chart.append(rider);
  const fit = () => {
    const { width, height } = chart.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = width / height;
    const wide = Math.max(960, 590 * ratio);
    const high = wide / ratio;
    chart.setAttribute("viewBox", [500 - wide / 2, 318 - high / 2 + Math.max(0, high - 640) * .4, wide, high].join(" "));
  };
  new ResizeObserver(fit).observe(chart);
  fit();
}

function dragMarker(chart, marker, end) {
  let held = false;
  marker.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button) return;
    event.preventDefault();
    held = true;
    marker.setPointerCapture(event.pointerId);
    marker.classList.add("held");
  });
  marker.addEventListener("pointermove", event => {
    if (!held) return;
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(chart.getScreenCTM().inverse());
    const near = [...stations.keys()].map(id => [Math.hypot(Town.stops[id][0] - at.x, Town.stops[id][1] - at.y), id]).sort((a, b) => a[0] - b[0])[0];
    if (near[0] < 70 && near[1] !== state.from && near[1] !== state.to) goTo(near[1], end);
    marker.setAttribute("transform", "translate(" + at.x + " " + at.y + ")");
  });
  marker.addEventListener("lostpointercapture", () => {
    held = false;
    marker.classList.remove("held");
    placeMarker(marker, state[end]);
  });
}

async function start() {
  const [library, files] = await Promise.all([
    fetch("nightjar.wasm").then(reply => reply.arrayBuffer()), fetch("bracken.json").then(reply => reply.json())
  ]);
  planner = await Nightjar.open(library, files);
  for (const option of byId("from").options) stations.set(option.value, { name: option.text });
  installMap();
  loadRuns();
  byId("cases").replaceChildren(...cases.map((item, index) => element("button", { type: "button", onclick: () => change({ layer: index }) },
    element("span", { text: item.name }), element("strong"))));
  diagram = new Strings(byId("strings"), { from: 7 * HOUR, to: 11 * HOUR, onTime: at => change({ at }) });
  byId("from").onchange = event => goTo(event.target.value, "from");
  byId("to").onchange = event => goTo(event.target.value);
  byId("swap").onclick = () => change({ from: state.to, to: state.from });
  byId("access").onchange = event => change({ access: event.target.checked });
  byId("ride").onclick = ride;
  byId("again").onclick = () => { change(first); byId("from").focus(); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  document.body.classList.add("ready");
  render();
}

start().catch(error => {
  byId("headline").replaceChildren(element("p", { class: "facts", text: "The planner could not start: " + error.message }));
  throw error;
});

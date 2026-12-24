"use strict";

const byId = id => document.getElementById(id);
const inputs = JSON.parse(byId("inputs-data").textContent);
let planner, atlas, stops, sites, routes, trips, paths, layers, duration, codes, base, baseTime;
const code = i => stops[i].stop_id;
const nameOf = i => stops[i].name;
const routeOf = ride => routes[trips[ride.trip].route];
const ink = "#102f4c";
const routeColor = {
  RIDGE: "#c62349", STEPS: "#b85905", CROSS: "#7647bc", CHANNEL: "#075fb9", ISLAND: "#047651", walk: "#526979"
};

function element(tag, style = "", label = "") {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (label !== "") node.textContent = label;
  return node;
}

function drawing(tag, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function icon(id, extra = "") {
  const svg = drawing("svg", { class: "icon " + extra, "aria-hidden": "true" });
  svg.append(drawing("use", { href: "#i-" + id }));
  return svg;
}

function clock(value, full = false) {
  const at = baseTime + Math.floor(value);
  const two = n => String(n).padStart(2, "0");
  const short = two(Math.floor(at / 3600) % 24) + ":" + two(Math.floor(at / 60) % 60);
  return full || at % 60 ? short + ":" + two(at % 60) : short;
}

function elapsed(seconds, compact = false) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  const result = [];
  if (h) result.push(h + (compact ? "h" : " h"));
  if (m || !h && !s) result.push(m + (compact ? "m" : " min"));
  if (s) result.push(s + (compact ? "s" : " s"));
  return result.join(" ");
}

function quantity(value, noun) {
  return value + " " + noun + (value === 1 ? "" : "s");
}

function openDay(day) {
  const own = day === inputs.request.date;
  const { feed, time, minutes, variants, sites: offered, step_free, recovery } = inputs.request;
  atlas = planner.atlas(own ? inputs.request : { feed, date: day, time, minutes, variants, sites: offered, step_free, recovery });
  if (!own) atlas.layers = atlas.layers.filter(layer => layer.snapshot_timestamp == null && !layer.dispatch);
  ({ stops, sites, routes, trips, paths, layers, duration } = atlas);
  codes = new Map(stops.map(({ stop_id }, i) => [stop_id, i]));
  base = new Date(atlas.start + "Z");
  baseTime = base.getUTCHours() * 3600 + base.getUTCMinutes() * 60 + base.getUTCSeconds();
}

function initialState() {
  return {
    day: inputs.request.date,
    from: codes.get("RID"), to: codes.get("PARK"), board: codes.get("PIER"),
    at: 7 * 3600 + 56 * 60 - baseTime, reverse: false, access: false,
    layer: 0, index: 0, recovery: -1, view: "plan", sort: "time"
  };
}

let state;
let activeJourney = null;
let original = null;
let choices = [];
const isBoard = () => state.view === "board";
const panelFor = layer => state.access ? layer.step_free : layer.standard;
const currentPanel = () => panelFor(layers[state.layer]);

function readLink() {
  const values = new URLSearchParams(location.hash.slice(1));
  const day = values.get("day") ?? inputs.request.date;
  if (day !== state?.day) showDay(/^\d{8}$/.test(day) ? day : inputs.request.date);
  state = { ...initialState(), day: state.day };
  for (const key of ["from", "to", "board"]) {
    const stop = codes.get(values.get(key));
    if (sites.includes(stop)) state[key] = stop;
  }
  for (const key of ["at", "layer", "index", "recovery"]) {
    const n = Number(values.get(key));
    if (!values.has(key) || !Number.isSafeInteger(n) || n < 0) continue;
    if (key === "layer" && n >= layers.length || key === "at" && n > duration) continue;
    state[key] = n;
  }
  state.access = values.get("access") === "1" && layers.every(layer => layer.step_free);
  state.reverse = values.get("reverse") === "1";
  if (values.get("view") === "board") state.view = "board";
  if (["rides", "walk"].includes(values.get("sort"))) state.sort = values.get("sort");
}

function showDay(day) {
  try {
    openDay(day);
  } catch {
    day = inputs.request.date;
    openDay(day);
  }
  state = { ...initialState(), day };
  const format = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  byId("date").textContent = format.format(base).replace(",", "");
  byId("hours").textContent = clock(0) + " to " + clock(duration);
  byId("day").value = day.replace(/^(....)(..)(..)$/, "$1-$2-$3");
  byId("cases").replaceChildren(...layers.map((layer, i) => {
    const button = element("button");
    button.addEventListener("click", () => setState({ layer: i }));
    return button;
  }));
}

function chooseDay() {
  const day = byId("day").value.replaceAll("-", "");
  if (!day || day === state.day) return;
  const { from, to, board, at, view, reverse, access, sort } = state;
  showDay(day);
  setState({ from, to, board, at, view, reverse, access, sort });
}

function writeLink() {
  const params = new URLSearchParams();
  const defaults = initialState();
  for (const [key, value] of Object.entries(state)) {
    if (value === defaults[key]) continue;
    if (["from", "to", "board"].includes(key)) params.set(key, code(value));
    else params.set(key, typeof value === "boolean" ? Number(value) : value);
  }
  const dialog = byId("dispatch-dialog");
  if (dialog.open) {
    params.set("inspect", dialog.dataset.panel);
    if (dialog.dataset.panel === "4") {
      params.set("delay", byId("delay-index").dataset.seconds);
      params.set("group", byId("delay-group").value);
    }
  }
  const link = location.href.split("#")[0] + (params.size ? "#" + params : "");
  try { history.replaceState(null, "", link); } catch {}
}

function compareJourneys(a, b) {
  const changedAt = state.reverse ? b.start - a.start : a.end - b.end;
  const rides = a.rides - b.rides;
  const walking = a.walk - b.walk;
  const order = state.sort === "rides" ? rides : state.sort === "walk" ? walking : 0;
  return order || changedAt || rides || walking || (state.reverse ? a.end - b.end : b.start - a.start);
}

function journeyOptions(panel) {
  const { from, to, at, reverse } = state;
  if (from === to) return [];
  const matches = item => item.from === from && item.to === to;
  const result = panel.journeys.filter(j => matches(j) && (reverse ? j.end <= at : j.start >= at));
  const path = panel.walks.find(matches);
  if (path) {
    const start = reverse ? at - path.seconds : at;
    const end = start + path.seconds;
    if (start >= 0 && end <= duration) {
      const leg = { from, to, start, end, paths: path.paths };
      result.push({ from, to, start, end, rides: 0, walk: path.seconds, direct: leg });
    }
  }
  return result.sort(compareJourneys);
}

function legList(journey, panel) {
  return journey.direct ? [journey.direct] : journey.legs.map(i => panel.legs[i]);
}

function boardOptions(panel) {
  return panel.board.filter(event => event.stop === state.board && event.at >= state.at);
}

function setState(change, keepChoice = false) {
  if (!keepChoice) state.index = 0;
  if (!("recovery" in change)) state.recovery = -1;
  Object.assign(state, change);
  render();
  writeLink();
}

function showBoard(stop) {
  setState({ board: stop, view: "board" });
  if (matchMedia("(max-width: 880px)").matches) byId("results").scrollIntoView({ block: "nearest" });
}

function pickStop(key) {
  const other = key === "from" ? "to" : "from";
  const update = { view: "plan", [key]: state.board };
  if (state[other] === state.board) update[other] = state[key];
  setState(update);
}

function linePill(ride) {
  const route = routeOf(ride);
  const tag = element("span", "pill");
  tag.style.setProperty("--route", routeColor[route.id]);
  tag.setAttribute("aria-label", route.mode + " " + route.label);
  tag.append(icon(route.mode), route.label);
  return tag;
}

function rideName(ride) {
  const trip = trips[ride.trip];
  return trip.headsign || nameOf(trip.stops.at(-1));
}

function boardCalls(event) {
  const pattern = currentPanel().patterns[event.pattern];
  const trip = trips[event.ride.trip];
  const offset = event.at - pattern[event.ride.board].depart;
  const list = element("ul");
  const status = {
    closed: "closed", restricted: "no regular drop-off", access_unknown: "access unconfirmed",
    inaccessible: "no step-free access", estimate_excluded: "estimate excluded"
  };
  for (let i = event.ride.board + 1; i < pattern.length; i++) {
    const call = pattern[i];
    const label = nameOf(trip.stops[i]);
    if (call.status === "skipped") {
      list.append(element("li", "delay", label + " skipped"));
      continue;
    }
    const arrival = offset + call.arrive;
    const departure = offset + call.depart;
    const time = clock(arrival) + (departure > arrival ? " to " + clock(departure) : "");
    const note = status[call.status] || (call.estimated ? "estimated" : "");
    const suffix = note ? " (" + note + ")" : "";
    list.append(element("li", call.status === "open" ? "" : "delay", time + "  " + label + suffix));
  }
  return list;
}

function serviceDetail(ride, leg, event) {
  const trip = trips[ride.trip];
  const info = element("div", "detail");
  info.append(element("p", "", routeOf(ride).name + " (" + trip.id + ")"));
  if (ride.estimated) info.append(element("p", "", "Timing is estimated."));
  if (ride.update) {
    const delay = ride.update.departure_delay_seconds;
    const message = delay === 0 ? "On time at departure" : elapsed(Math.abs(delay)) + (delay > 0 ? " late" : " early");
    info.append(element("p", "delay", message));
    if (ride.update.simulated) {
      const current = layers[state.layer].operations.find(item => item.trip === ride.trip && item.at === (leg?.start ?? event?.at));
      info.append(element("p", "", current ? changeReason(current) : "This service includes a simulated delay."));
    }
  }
  if (leg?.via.length) {
    const list = element("ul");
    for (const visit of leg.via) {
      if (visit.skipped) {
        list.append(element("li", "delay", nameOf(visit.stop) + " (skipped)"));
        continue;
      }
      const mark = visit.closed ? " (closed)" : visit.estimated ? " (estimated)" : "";
      const time = clock(visit.arrive) + (visit.depart > visit.arrive ? " to " + clock(visit.depart) : "");
      list.append(element("li", "", time + "  " + nameOf(visit.stop) + mark));
    }
    info.append(list);
  }
  if (leg?.change) {
    const change = leg.change;
    info.append(element("p", "", "Change time " + elapsed(change.interval_seconds) + ", minimum " + elapsed(change.minimum_seconds) + "."));
  }
  if (event) info.append(boardCalls(event));
  return info;
}

function describeWalk(leg) {
  const modes = new Set(leg.paths.map(i => paths[i].mode));
  let noun = leg.paths.length ? "Walk" : "Transfer";
  for (const mode of ["stairs", "lift", "fare gate", "escalator", "moving walkway"]) {
    if (modes.has(mode)) noun += " via " + (mode === "stairs" ? "" : "the ") + mode;
  }
  return noun + " for " + elapsed(leg.end - leg.start);
}

function stopRow(stop, at) {
  const heading = element("div", "stop");
  heading.append(element("time", "", clock(at)), element("i", "node"), element("span", "", nameOf(stop)));
  return heading;
}

function itineraryStep(leg, prior, resumed) {
  const row = element("div", "trip-step" + (leg.ride ? "" : " on-foot"));
  const line = leg.ride ? routeColor[routeOf(leg.ride).id] : routeColor.walk;
  row.style.setProperty("--route", line);
  row.append(stopRow(leg.from, leg.start));
  if (leg.ride) {
    const details = element("details");
    const summary = element("summary", "line-heading");
    let title = rideName(leg.ride);
    if (leg.ride.estimated) title += " (est.)";
    summary.append(linePill(leg.ride), element("span", "", title), icon("arrow", "down"));
    details.append(summary, serviceDetail(leg.ride, leg));
    if (leg.change) {
      const spare = leg.change.spare_seconds;
      const waited = leg.start - prior;
      const wait = waited ? (resumed ? "Ready " : "Arrive ") + clock(prior) + ", " + elapsed(waited) + " wait" : "No wait";
      row.append(element("div", "connection" + (spare < 60 ? " tight" : ""),
        wait + ", " + elapsed(spare) + " spare"));
    }
    row.append(details);
  } else {
    const walk = element("div", "walk-info line-heading");
    walk.append(icon("walk"), describeWalk(leg));
    row.append(walk);
  }
  return row;
}

function itinerary(journey) {
  const overview = element("div", "overview");
  overview.append(element("h2", "", clock(journey.start) + " – " + clock(journey.end)),
    element("span", "duration", elapsed(journey.end - journey.start)));
  const meta = element("p", "journey-summary");
  const changes = journey.rides > 1 ? quantity(journey.rides - 1, "change") : journey.rides ? "Direct ride" : "Walking only";
  meta.append(element("span", "", changes));
  if (journey.rides && journey.walk) meta.append(element("span", "", elapsed(journey.walk) + " walk"));
  if (state.recovery <= 0 && journey.start > state.at && !state.reverse) meta.append(element("span", "", "Leave in " + elapsed(journey.start - state.at)));
  byId("summary").replaceChildren(overview, meta);
  const legs = legList(journey, currentPanel());
  const steps = byId("steps");
  steps.classList.toggle("seconds", legs.some(leg => (baseTime + leg.start) % 60 || (baseTime + leg.end) % 60));
  for (const [index, leg] of legs.entries()) {
    steps.append(itineraryStep(leg, index ? legs[index - 1].end : journey.start, index === 0 && state.recovery > 0));
  }
  const final = element("div", "trip-step");
  final.append(stopRow(journey.to, journey.end));
  steps.append(final);
}

function emptyResults(title, message, action, change) {
  const note = element("div", "empty");
  note.append(element("h2", "", title), element("p", "", message));
  if (action) {
    const button = element("button", "", action);
    button.onclick = () => setState(change);
    note.append(button);
  }
  byId("summary").replaceChildren(note);
}

function noJourney() {
  if (state.from === state.to) {
    emptyResults("Already there", "Choose another destination to plan a trip.", "See departures", { view: "board", board: state.from });
  } else if (state.access && journeyOptions(layers[state.layer].standard).length) {
    emptyResults("No step-free journey", "This journey has no confirmed step-free option in the selected window.",
      "Show all journeys", { access: false });
  } else if (state.layer && journeyOptions(panelFor(layers[0])).length) {
    emptyResults("No trip in this scenario", layers[state.layer].description, "Use the timetable", { layer: 0 });
  } else {
    const other = state.reverse ? duration : 0;
    const message = "This guide covers " + clock(0) + " to " + clock(duration) + ". Try another time or swap the stops.";
    emptyResults("No journey in this window", message,
      state.at === other ? "Swap stops" : "Use the full window",
      state.at === other ? { from: state.to, to: state.from } : { at: other });
  }
}

function departures() {
  const rows = boardOptions(currentPanel());
  byId("summary").replaceChildren(element("h2", "", nameOf(state.board)),
    element("p", "journey-summary", quantity(rows.length, "departure") + " through " + clock(duration)));
  if (!rows.length) {
    const hint = state.access ? "No confirmed step-free departures. Try another stop or show all service." :
      "Check another stop or an earlier time. Terminal arrivals are not shown.";
    const reset = state.access ? "Show all service" : state.at ? "Use the full window" : "";
    emptyResults("No departures from " + nameOf(state.board), hint, reset, state.access ? { access: false } : { at: 0 });
  }
  for (const event of rows) {
    const { ride, at } = event;
    const row = element("details", "board-row");
    row.dataset.trip = ride.trip;
    row.dataset.at = at;
    row.dataset.day = ride.service_date;
    row.dataset.start = ride.start_time;
    const heading = element("summary", "line-heading");
    heading.append(element("time", "", clock(at)), linePill(ride), element("span", "", rideName(ride)), icon("arrow", "down"));
    row.append(heading);
    if (ride.update || ride.estimated) {
      const change = ride.update?.departure_delay_seconds;
      const copy = change ? elapsed(Math.abs(change)) + (change > 0 ? " late" : " early") : ride.estimated ? "Estimated" : "On time";
      heading.lastElementChild.before(element("small", "delay", copy));
    }
    row.append(serviceDetail(ride, null, event));
    byId("steps").append(row);
  }
}

function compareOutcome(item, name, selected, value, baseline) {
  const label = element("span", "", name);
  if (selected) label.append(icon("check"));
  const outcome = element("span");
  outcome.append(element("strong", "", value == null ? "No trip" : clock(value)));
  if (baseline != null && value != null && value !== baseline) {
    const difference = elapsed(Math.abs(value - baseline), true);
    outcome.append(element("small", "", (value > baseline ? "+" : "−") + difference));
  }
  item.setAttribute("aria-pressed", selected);
  item.replaceChildren(label, outcome);
}

function showBackups() {
  const panel = currentPanel();
  const rides = legList(original, panel).filter(leg => leg.ride);
  const items = byId("backups");
  byId("compare-heading").textContent = "Missed connections";
  const detail = byId("case-detail");
  detail.hidden = false;
  const prefix = state.layer ? layers[state.layer].name + ". " : "";
  detail.textContent = prefix + "See the earliest arrival if you miss a single connection by one second.";
  const keepFocus = items.contains(document.activeElement);
  items.replaceChildren();
  for (let i = 0; i < rides.length; i++) {
    const button = element("button");
    button.onclick = () => setState({ recovery: i }, true);
    let name = "Original trip";
    let at = original.end;
    if (i > 0) {
      const current = rides[i];
      const item = panel.backups[original.backups[i - 1]];
      const mode = routeOf(current.ride).mode;
      name = "Miss " + clock(current.start) + " " + (mode === "rail" ? "train" : mode);
      at = item.remaining?.end;
      if (state.recovery === i) {
        const lost = current.change.spare_seconds + 1;
        const stop = nameOf(rides[i - 1].to);
        const reason = "Lose " + elapsed(lost) + " at " + stop + ". ";
        const late = state.reverse && at > state.at;
        detail.textContent = prefix + reason + (at == null ? "No recovery through " + clock(duration) + "." :
          "Continue from " + clock(item.available) + (late ? " and arrive " + elapsed(at - state.at) + " after the deadline." : "."));
      }
    }
    compareOutcome(button, name, state.recovery === i, at, original.end);
    items.append(button);
  }
  if (keepFocus) items.children[state.recovery].focus({ preventScroll: true });
}

function firstResult(layer) {
  const panel = panelFor(layer);
  if (isBoard()) return boardOptions(panel)[0]?.at ?? null;
  const first = journeyOptions(panel)[0];
  return !first ? null : state.reverse ? first.start : first.end;
}

function compareService() {
  const hasBackups = !!original?.backups?.length;
  const inRecovery = state.recovery >= 0;
  byId("miss").hidden = !hasBackups;
  byId("miss").firstElementChild.textContent = inRecovery ? "Service scenarios" : "Missed connections";
  byId("cases").hidden = inRecovery;
  byId("backups").hidden = !inRecovery;
  byId("compare-note").hidden = hasBackups;
  byId("dispatch-info").hidden = inRecovery || dispatchLayer() < 0;
  if (inRecovery) return showBackups();
  const board = isBoard();
  const reverse = !board && state.reverse;
  byId("compare-heading").textContent = board ? "Next departure" : reverse ? "Compare departures" : "Compare arrivals";
  byId("compare-note").textContent = board ? nameOf(state.board) :
    state.sort === "time" ? (reverse ? "Latest start per case" : "Earliest arrival per case") :
    state.sort === "walk" ? "Least walking per case" : "Fewest changes per case";
  const cases = byId("cases");
  let baseline = null;
  for (const [i, layer] of layers.entries()) {
    const value = firstResult(layer);
    if (i === 0) baseline = value;
    compareOutcome(cases.children[i], layer.name, state.layer === i, value, baseline);
  }
  byId("case-detail").hidden = state.layer === 0;
  byId("case-detail").textContent = layers[state.layer].description;
}

function dispatchLayer() {
  const current = layers[state.layer];
  if (current.reference_layer != null) return state.layer;
  return layers.findIndex(layer => layer.reference_layer === state.layer);
}

function changeReason(event) {
  const reasons = [];
  if (event.hold_seconds) {
    const from = event.held_for.map(index => trips[index].id).join(", ");
    reasons.push("Held " + elapsed(event.hold_seconds) + " for passengers from " + from);
  }
  if (event.vehicle_seconds) {
    const previous = trips[event.predecessor].id;
    reasons.push("Turnaround after " + previous + " adds " + elapsed(event.vehicle_seconds));
  }
  return reasons.join(". ") + ".";
}

function openChangedService(index, event) {
  byId("dispatch-dialog").close();
  setState({ layer: index, board: event.stop, view: "board", at: Math.floor(event.at / 60) * 60 });
  const result = Array.from(byId("steps").children).find(row =>
    Number(row.dataset.trip) === event.trip && Number(row.dataset.at) === event.at &&
    (!event.day || row.dataset.day === event.day && row.dataset.start === event.start));
  if (result) {
    result.open = true;
    result.querySelector("summary").focus({ preventScroll: true });
    result.scrollIntoView({ block: "nearest" });
  }
}

function changeRow(event, index) {
  const layer = layers[index];
  const row = element("li");
  const button = element("button");
  const time = element("span", "change-times");
  time.append(element("strong", "", clock(event.at)), element("s", "", clock(event.before)));
  const label = element("span", "change-label");
  const service = element("span");
  service.append(linePill(event), trips[event.trip].id + " at " + nameOf(event.stop));
  label.append(service, element("small", "", changeReason(event)));
  button.append(time, label);
  const offered = panelFor(layer).board.some(item => item.stop === event.stop && item.ride.trip === event.trip && item.at === event.at);
  if (offered) {
    button.append(icon("arrow"));
    button.onclick = () => openChangedService(index, event);
  } else button.disabled = true;
  row.append(button);
  return row;
}

function dispatchOutcome(index, at) {
  const button = element("button");
  compareOutcome(button, layers[index].name, index === state.layer, at, null);
  button.onclick = () => {
    byId("dispatch-dialog").close();
    setState({ layer: index });
    byId("cases").children[index].focus({ preventScroll: true });
  };
  return button;
}

function compareDispatch(panel = "1") {
  const index = dispatchLayer();
  if (index < 0 || state.recovery >= 0) return;
  pause();
  const layer = layers[index];
  const baseIndex = layer.reference_layer;
  const a = firstResult(layers[baseIndex]);
  const b = firstResult(layer);
  const heading = isBoard() ? "Next departure at " + nameOf(state.board) :
    (state.reverse ? "Departure" : "Arrival") + " for " + nameOf(state.from) + " → " + nameOf(state.to);
  byId("dispatch-journey").textContent = heading;
  byId("dispatch-outcomes").replaceChildren(dispatchOutcome(baseIndex, a), dispatchOutcome(index, b));
  let summary = "No service in either scenario.";
  if (a != null && b != null) {
    summary = a === b ? "The time stays the same." :
      elapsed(Math.abs(b - a)) + (b < a ? " earlier" : " later") + " with holds.";
  } else if (a != null || b != null) {
    summary = b != null ? "Only the protected option fits." : "Only the original option fits.";
  }
  byId("dispatch-result").textContent = summary;
  byId("dispatch-changes").textContent = quantity(layer.operations.length, "changed departure");
  const timing = layer.dispatch;
  const verb = timing.held_departures === 1 ? " adds " : " add ";
  byId("dispatch-reason").textContent = quantity(timing.held_departures, "hold") + verb +
    elapsed(timing.total_hold_seconds) + " of waiting. Each vehicle needs " + elapsed(timing.turnaround_seconds) + " to turn around.";
  byId("dispatch-events").replaceChildren(...layer.operations.map(item => changeRow(item, index)));
  const dialog = byId("dispatch-dialog");
  byId("study-menu").hidden = !layer.study;
  byId("study-menu").querySelector('[data-panel="2"]').hidden = !layer.study;
  byId("study-menu").querySelector('[data-panel="3"]').hidden = !layer.study?.proposed.loads;
  byId("study-menu").querySelector('[data-panel="4"]').hidden = !layer.stress;
  byId("sample-access").checked = false;
  byId("sample-access").onchange = () => showPassengers(layer.study);
  dialog.showModal();
  showStudyPanel(panel);
}

const outcomes = [
  ["earlier", "Earlier"], ["same", "Same time"], ["later", "Later"],
  ["gained", "Gained"], ["lost", "Lost"], ["unavailable", "Neither"]
];

function showStudyPanel(value, group = null) {
  const index = dispatchLayer();
  const layer = layers[index];
  const choices = [...byId("study-menu").children];
  const selected = choices.find(button => !button.hidden && button.dataset.panel === value) || choices[0];
  const dialog = byId("dispatch-dialog");
  dialog.dataset.panel = selected.dataset.panel;
  for (const button of choices) {
    button.setAttribute("aria-pressed", button === selected);
    byId(button.getAttribute("aria-controls")).hidden = button !== selected;
  }
  if (dialog.dataset.panel === "2") showPassengers(layer.study);
  if (dialog.dataset.panel === "3") installLoads(index);
  if (dialog.dataset.panel === "4") installDelays(layer.stress, group);
  dialog.scrollTop = 0;
  writeLink();
}

function briefTime(iso) {
  return iso ? clock((Date.parse(iso + "Z") - base) / 1000) : "No trip";
}

function groupDetails(row) {
  const details = element("details");
  const heading = element("summary");
  const name = element("span", "", row.group_id);
  name.append(element("small", "", quantity(row.passengers, "passenger") + (row.step_free ? " · Step-free" : "")));
  const times = element("span", "arrival-change", briefTime(row.before) + " → " + briefTime(row.after));
  const delta = row.arrival_change_seconds;
  const direction = outcomes.find(([key]) => key === row.outcome)[1];
  times.append(element("small", row.outcome, delta ? elapsed(Math.abs(delta), true) + " " + direction.toLowerCase() : direction));
  heading.append(name, times, icon("arrow", "down"));
  const from = codes.get(row.from_stop_id);
  const to = codes.get(row.to_stop_id);
  const route = nameOf(from) + " → " + nameOf(to);
  const bounds = "Ready at " + briefTime(row.ready) + " · Arrive by " + briefTime(row.latest);
  const detail = element("div", "group-description");
  detail.append(element("strong", "", route), element("p", "", bounds));
  const index = dispatchLayer();
  for (const [value, layer] of [[row.before, layers[index].reference_layer], [row.after, index]]) {
    if (!value || !sites.includes(from) || !sites.includes(to) || (row.step_free && !layers[layer].step_free)) continue;
    const link = element("button", "group-journey", layers[layer].name + " · " + briefTime(value));
    const at = (Date.parse(row.ready + "Z") - base) / 1000;
    link.append(icon("arrow"));
    link.onclick = () => {
      byId("dispatch-dialog").close();
      setState({ from, to, at, layer, view: "plan", access: row.step_free, sort: "time", reverse: false });
      byId("results").scrollIntoView({ block: "nearest" });
    };
    detail.append(link);
  }
  if (layers[index].stress) {
    const explore = element("button", "group-delays", "Test delays");
    explore.append(icon("arrow"));
    explore.onclick = () => {
      showStudyPanel("4", row.group_id);
      byId("delay-group").focus({ preventScroll: true });
    };
    detail.append(explore);
  }
  details.append(heading, detail);
  return details;
}

function showPassengers(study) {
  const access = byId("sample-access").checked;
  const change = access ? study.step_free : study.change;
  const size = access ? "step_free_passengers" : "passengers";
  const count = access ? "step_free_served" : "served";
  const total = study.baseline.totals[size];
  const before = study.baseline.totals[count];
  const after = study.proposed.totals[count];
  byId("passenger-count").textContent = quantity(total, "passenger");
  byId("served-count").textContent = before + " meet their deadline without holds, " + after + " with holds.";
  const bar = byId("outcome-bar");
  const filters = byId("outcome-filters");
  const list = byId("sample-groups");
  bar.replaceChildren();
  filters.replaceChildren();
  bar.hidden = !total;
  const filter = selected => {
    const groups = study.groups.filter(row => (!access || row.step_free) && (!selected || row.outcome === selected));
    for (const button of filters.children) button.setAttribute("aria-pressed", button.dataset.outcome === selected);
    byId("group-heading").textContent = quantity(groups.length, "group") + " · arrivals before and after holds";
    list.replaceChildren(...groups.map(groupDetails));
  };
  for (const [key, label] of [["", "All"], ...outcomes]) {
    const n = change[key];
    if (key && !n) continue;
    if (key) {
      const strip = element("span", key);
      strip.style.flex = String(n);
      bar.append(strip);
    }
    const button = element("button", key, key ? label + " " + n : label);
    button.dataset.outcome = key;
    button.onclick = () => filter(key);
    filters.append(button);
  }
  const net = change.net_saved_seconds;
  byId("time-effect").textContent = change.comparable ?
    elapsed(Math.abs(net)) + (net < 0 ? " added" : " saved") + " across " +
      quantity(change.comparable, "passenger") + " served in both cases." : "No passengers served in both cases.";
  filter("");
}

const loadRatio = row => row.capacity ? row.peak / row.capacity : 0;

function displayLoads(index, loads, scale) {
  const list = byId("load-list");
  list.replaceChildren();
  const available = new Set(panelFor(layers[index]).board.map(row =>
    [row.ride.trip, row.ride.service_date, row.ride.start_time, row.stop, row.at].join("/")));
  const outcome = loads.overloaded_runs ? quantity(loads.overloaded_runs, "run") + " over capacity" : "No measured overloads";
  byId("load-heading").textContent = outcome;
  byId("load-note").textContent = "Peak passengers aboard. Checked " + loads.checked_runs + " of " + loads.peaks.length + " used runs.";
  const peaks = [...loads.peaks].sort((a, b) => loadRatio(b) - loadRatio(a));
  list.style.setProperty("--limit", 100 / scale + "%");
  for (const peak of peaks) {
    const row = element("li");
    const trip = trips.findIndex(item => item.id === peak.trip_id);
    const stop = codes.get(peak.stop_id);
    const [hour, minute, second] = peak.departure.split(":").map(Number);
    const day = peak.service_date;
    const midnight = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6)));
    const at = (midnight - base) / 1000 + hour * 3600 + minute * 60 + second;
    const button = element("button");
    const name = element("span", "peak-service");
    name.append(linePill({ trip }), peak.trip_id);
    const summary = element("span", "peak-summary");
    const description = clock(at) + " · " + nameOf(stop) + (peak.estimated ? " (estimated)" : "");
    summary.append(element("small", "", description));
    const total = element("span", "peak-total", peak.peak + " / " + (peak.capacity ?? "—"));
    if (peak.capacity) {
      const track = element("span", "peak-track");
      const fill = element("span");
      fill.style.width = 100 * Math.min(1, peak.peak / peak.capacity) / scale + "%";
      track.append(fill);
      if (peak.peak > peak.capacity) {
        const over = element("span", "over");
        over.style.width = 100 * (peak.peak / peak.capacity - 1) / scale + "%";
        track.append(over);
        total.append(element("small", "lost", "+" + (peak.peak - peak.capacity) + " over"));
      }
      summary.append(track);
    }
    button.append(name, summary, total);
    const start = peak.start_time;
    if (available.has([trip, day, start, stop, at].join("/"))) {
      button.onclick = () => openChangedService(index, { trip, stop, at, day, start });
    } else button.disabled = true;
    row.append(button);
    list.append(row);
  }
}

function installLoads(index) {
  const layer = layers[index];
  const menu = byId("load-choice");
  menu.replaceChildren();
  const cases = [[layer.reference_layer, layer.study.baseline], [index, layer.study.proposed]];
  const scale = cases.reduce((max, [, data]) =>
    data.loads.peaks.reduce((peak, row) => Math.max(peak, loadRatio(row)), max), 1);
  for (const [id, data] of cases) {
    const button = element("button", "", layers[id].name);
    button.onclick = () => {
      for (const toggle of menu.children) toggle.setAttribute("aria-pressed", button === toggle);
      displayLoads(id, data.loads, scale);
    };
    menu.append(button);
  }
  menu.lastElementChild.click();
}

function probability(weight, total) {
  return Math.round(1000 * weight / total) / 10 + "%";
}

function sampleResult(label, arrival, weight, total) {
  const box = element("div");
  box.append(element("span", "", label), element("strong", arrival ? "hit" : "miss", arrival ? briefTime(arrival) : "Missed"),
    element("small", "", probability(weight, total) + " on time overall"));
  return box;
}

function sampleConnection(link) {
  const item = element("li");
  const pair = element("span", "", link.from_trip_id + " → " + link.to_trip_id);
  const timing = link.departure ? " at " + link.departure : "";
  let status = link.status.replaceAll("_", " ");
  if (link.status === "held") status = "Held " + elapsed(link.extra_seconds) + timing;
  else if (link.status === "ready") status = "Connects" + timing;
  else if (link.status === "too_late") {
    const short = -link.margin_after_seconds;
    const over = short + link.extra_seconds - link.max_hold_seconds;
    status = over > 0 ? elapsed(over) + " over hold limit" : "Missed";
  }
  const available = link.margin_after_seconds != null && link.margin_after_seconds >= 0;
  item.append(pair, element("span", available ? "hit" : "miss", status));
  return item;
}

function drawSamples(report, group) {
  const bars = byId("delay-bars");
  const maximum = Math.max(...report.samples.map(row => row.weight));
  byId("delay-panel").style.setProperty("--samples", report.samples.length);
  bars.replaceChildren(...report.samples.map((row, i) => {
    const met = !!group.arrivals[i].after;
    const bar = element("button", met ? "hit" : "miss");
    bar.tabIndex = -1;
    bar.title = (row.extra_seconds ? "+" + elapsed(row.extra_seconds) : "No extra delay") + " · " + probability(row.weight, report.total_weight) +
      (met ? " · On time" : " · Missed");
    bar.setAttribute("aria-label", bar.title);
    const fill = element("span");
    fill.style.height = 100 * row.weight / maximum + "%";
    bar.append(fill);
    bar.onclick = () => {
      byId("delay-index").value = i;
      showDelay(report, group);
    };
    return bar;
  }));
}

function showDelay(report, group) {
  const slider = byId("delay-index");
  const index = Number(slider.value);
  const row = report.samples[index];
  const result = group.arrivals[index];
  const amount = row.extra_seconds ? "+" + elapsed(row.extra_seconds) : "No extra delay";
  const label = amount + " · " + probability(row.weight, report.total_weight) + " of cases";
  slider.dataset.seconds = row.extra_seconds;
  slider.setAttribute("aria-valuetext", label);
  byId("delay-less").disabled = index === 0;
  byId("delay-more").disabled = index + 1 === report.samples.length;
  for (const [i, bar] of [...byId("delay-bars").children].entries()) {
    bar.setAttribute("aria-pressed", index === i);
  }
  byId("delay-amount").textContent = label;
  byId("delay-clock").textContent = "Arrival at " + nameOf(codes.get(report.stop_id)) + " " + row.input_arrival;
  byId("delay-arrivals").replaceChildren(
    sampleResult("Without holds", result.before, group.baseline_weight, report.total_weight),
    sampleResult("With holds", result.after, group.proposed_weight, report.total_weight));
  const service = row.proposed;
  const load = service.loads ? " · " + quantity(service.loads.overloaded_runs, "run") + " over capacity" : "";
  byId("delay-service").textContent = service.served + " of " + report.passengers + " passengers on time" + load;
  byId("delay-links").replaceChildren(...row.connections.map(sampleConnection));
  writeLink();
}

function installDelays(report, groupId) {
  const selection = new URLSearchParams(location.hash.slice(1));
  byId("delay-heading").textContent = report.trip_id + " arriving at " + nameOf(codes.get(report.stop_id));
  byId("delay-intro").textContent = "Choose a group and vary the arrival delay.";
  const menu = byId("delay-group");
  menu.replaceChildren(...report.groups.map((group, i) => new Option(group.group_id + " · " + group.passengers, i)));
  const group = groupId == null ? Number(selection.get("group")) : report.groups.findIndex(entry => entry.group_id === groupId);
  menu.selectedIndex = Number.isSafeInteger(group) && group >= 0 && group < menu.options.length ? group : 0;
  const slider = byId("delay-index");
  slider.max = report.samples.length - 1;
  slider.value = Math.max(0, report.samples.findIndex(sample => sample.extra_seconds === Number(selection.get("delay"))));
  const average = side => Math.round(1000 * side.served_weight / report.total_weight) / 1000;
  byId("delay-expected").textContent = "Across all samples, an average of " + average(report.baseline) +
    " passengers meet their deadlines without holds and " + average(report.proposed) + " with holds.";
  byId("delay-less").onclick = () => { slider.stepDown(); slider.oninput(); };
  byId("delay-more").onclick = () => { slider.stepUp(); slider.oninput(); };
  menu.onchange = () => {
    const current = report.groups[menu.selectedIndex];
    byId("delay-deadline").textContent = (current.step_free ? "Step-free · " : "") + "By " + briefTime(current.latest);
    drawSamples(report, current);
    slider.oninput = () => showDelay(report, current);
    slider.oninput();
  };
  menu.onchange();
}

const layout = {
  RID: [111, 106, 0, -31, "middle"],
  MIL: [269, 106, 0, -28, "middle"],
  JR: [378, 220, -24, 7, "end", "Junction Rail"],
  JB: [467, 220, 22, -24, "start", "Junction Bus"],
  OLD: [564, 316, 24, 6, "start"],
  DB: [564, 388, 24, 6, "start"],
  DR: [378, 380, -24, 6, "end"],
  DE: [252, 440, -23, 6, "end"],
  DH: [435, 432, 0, 0, "middle"],
  PIER: [477, 485, -26, 24, "end", "Pier 3"],
  ISL: [727, 510, 0, 42, "middle"],
  PARK: [880, 431, 0, -30, "middle"],
  ART: [709, 220, 18, 30, "middle"],
  HOS: [830, 99, -10, -27, "middle"]
};
const corridors = [
  ["RIDGE", "RID", "MIL", "M111 106 Q125 113 140 113 H244 Q259 113 269 106"],
  ["RIDGE", "MIL", "JR", "M269 106 Q280 113 290 113 L367 190 Q378 201 378 220"],
  ["RIDGE", "JR", "DR", "M378 220 V380"],
  ["STEPS", "RID", "MIL", "M111 106 Q125 99 140 99 H244 Q259 99 269 106"],
  ["STEPS", "MIL", "JB", "M269 106 Q280 99 290 99 H331 Q346 99 358 111 L467 220"],
  ["STEPS", "JB", "OLD", "M467 220 L564 316"],
  ["STEPS", "OLD", "DB", "M564 316 V388"],
  ["CROSS", "JB", "ART", "M467 220 H709"],
  ["CROSS", "ART", "HOS", "M709 220 L830 99"],
  ["CHANNEL", "PIER", "ISL", "M477 485 Q518 522 569 522 H649 Q698 522 727 510"],
  ["ISLAND", "ISL", "PARK", "M727 510 H783 Q801 510 815 496 L880 431"],
  ["walk", "JR", "JB", "M378 220 H467"],
  ["walk", "DR", "DH", "M378 380 L435 432"],
  ["walk", "DH", "PIER", "M435 432 L477 485"],
  ["walk", "DB", "DH", "M564 388 H502 Q489 388 479 398 L435 432"],
  ["walk", "DE", "DH", "M252 440 H373 L435 432"]
];
const lineOrder = {
  RIDGE: ["RID", "MIL", "JR", "DR"], STEPS: ["RID", "MIL", "JB", "OLD", "DB"],
  CROSS: ["JB", "ART", "HOS"], CHANNEL: ["PIER", "ISL"], ISLAND: ["ISL", "PARK"]
};
const shields = [
  ["RIDGE", 378, 306], ["STEPS", 398, 151], ["CROSS", 629, 220],
  ["CHANNEL", 603, 522], ["ISLAND", 820, 491]
];
const chart = byId("map");
const edges = new Map();
const stationNodes = new Map();
const lineKeys = new Map();
const baseMap = { x: 500, y: 310, zoom: 1 };
let camera = { ...baseMap };
let drag = null;

function addCorridor([line, a, b, d]) {
  const size = line === "walk" ? 5 : line === "CHANNEL" ? 9 : 10;
  const dash = line === "walk" ? "1 10" : line === "CHANNEL" ? "15 13" : "none";
  const attrs = { d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
  const border = drawing("path", { ...attrs, stroke: "#fff", "stroke-width": size + 5, "stroke-opacity": 0.9 });
  const path = drawing("path", { ...attrs, stroke: routeColor[line], "stroke-width": size, "stroke-dasharray": dash });
  byId("paths").append(border, path);
  const piece = { line, a, b, path, border, length: path.getTotalLength() };
  edges.set(line + a + b, piece);
}

function addShield([id, x, y]) {
  const route = routes.find(row => row.id === id);
  const group = drawing("g", { transform: "translate(" + x + " " + y + ")" });
  group.append(drawing("rect", { x: -17, y: -14, width: 34, height: 28, rx: 7, fill: routeColor[id], stroke: "white", "stroke-width": 2.5 }));
  const label = drawing("text", { y: 6, class: "shield" });
  label.textContent = route.label;
  group.append(label);
  byId("badges").append(group);
  lineKeys.set(id, group);
}

function addStation(i) {
  const id = code(i);
  const [x, y, dx, dy, align, title] = layout[id];
  const group = drawing("g", {
    class: "station", tabindex: 0, role: "button", "aria-label": "Departures from " + nameOf(i),
    transform: "translate(" + x + " " + y + ")", "data-stop": id
  });
  const hit = drawing("circle", { class: "hit", r: 23 });
  const circle = drawing("circle", { class: "ring", r: 9 });
  const label = drawing("text", { class: "station-name", x: dx, y: dy, "text-anchor": align });
  const badge = drawing("text", { class: "badge", y: 6.5, "text-anchor": "middle" });
  const cross = drawing("path", { d: "M-6 -6 6 6M-6 6 6-6", stroke: "#af2940", "stroke-width": 4, "stroke-linecap": "round" });
  label.textContent = title || nameOf(i);
  group.append(hit, circle, label, badge, cross);
  group.addEventListener("click", () => showBoard(i));
  group.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      showBoard(i);
    }
  });
  byId("stations").append(group);
  stationNodes.set(i, { group, circle, badge, cross });
}

function trackBetween(line, from, to) {
  const start = code(from);
  const end = code(to);
  const order = line === "walk" ? [start, end] : lineOrder[line];
  const a = order.indexOf(start);
  const b = order.indexOf(end);
  if (a < 0 || b < 0 || a === b) return [];
  const step = a < b ? 1 : -1;
  const pieces = [];
  for (let i = a; i !== b; i += step) {
    const fwd = edges.get(line + order[i] + order[i + step]);
    const edge = fwd || edges.get(line + order[i + step] + order[i]);
    if (edge) pieces.push({ edge, reverse: !fwd });
  }
  return pieces;
}

function segments(leg) {
  const result = [];
  let from = leg.from;
  let start = leg.start;
  const line = leg.ride ? routeOf(leg.ride).id : "walk";
  const advance = (to, end) => {
    const tracks = trackBetween(line, from, to);
    const length = tracks.reduce((n, track) => n + track.edge.length, 0);
    result.push({ line, from, to, start, end, tracks, length, ride: leg.ride });
    from = to;
    start = end;
  };
  if (leg.ride) {
    for (const visit of leg.via) {
      advance(visit.stop, visit.arrive);
      start = visit.depart;
    }
  } else {
    for (const index of leg.paths) {
      const path = paths[index];
      advance(path.to, start + path.seconds);
    }
  }
  if (from !== leg.to || start < leg.end) advance(leg.to, leg.end);
  return result;
}

function drawSelection(parts) {
  const selected = new Set(parts.flatMap(part => part.tracks.map(track => track.edge)));
  const active = new Set([...selected].map(edge => edge.line));
  const closures = layers[state.layer].closures;
  const closed = new Set(closures.filter(event => event.kind === "stop").map(event => event.id));
  const suspended = new Set(closures.filter(event => event.kind === "route").map(event => event.id));
  const boardLines = new Set(isBoard() ? boardOptions(currentPanel()).map(row => routeOf(row.ride).id) : []);
  for (const edge of edges.values()) {
    const focus = selected.has(edge) || boardLines.has(edge.line);
    const off = suspended.has(edge.line) || state.access && edge.a === "DR" && edge.b === "DH" &&
      closures.some(event => event.kind === "pathway" && event.id === "DL");
    const opacity = off ? .12 : focus || !selected.size && !isBoard() ? 1 : .44;
    edge.path.setAttribute("opacity", opacity);
    edge.border.setAttribute("opacity", focus ? 1 : .55);
  }
  for (const [id, node] of lineKeys) {
    node.setAttribute("opacity", suspended.has(id) ? .22 : !selected.size || active.has(id) ? 1 : .78);
  }
  const source = state.recovery > 0 ? legList(original, currentPanel()).filter(leg => leg.ride)[state.recovery - 1].to : state.from;
  for (const [i, station] of stationNodes) {
    const baseMarker = i === state.from ? "A" : i === state.to ? "B" : "";
    const marker = isBoard() ? (i === state.board ? "•" : "") : state.recovery > 0 && i === source ? "!" : baseMarker;
    const unavailable = closed.has(code(i));
    const selected = !!marker;
    station.circle.setAttribute("r", selected ? 18 : 9);
    station.circle.style.fill = !selected ? "#fff" : marker === "!" ? "#a64600" : marker === "B" ? "#006a72" : ink;
    station.circle.style.stroke = selected ? "#fff" : unavailable ? "#af2940" : ink;
    station.badge.textContent = marker;
    station.cross.setAttribute("visibility", unavailable && !selected ? "visible" : "hidden");
    station.group.classList.toggle("closed", unavailable);
    station.group.setAttribute("aria-label", "Departures from " + nameOf(i) + (unavailable ? ", closed" : ""));
  }
}

function positionMap() {
  if (!chart.clientWidth || !chart.clientHeight) return;
  const ratio = chart.clientWidth / chart.clientHeight;
  const width = Math.max(1000, 648 * ratio) / camera.zoom;
  const height = width / ratio;
  const xRoom = Math.max(0, 540 - width / 2);
  const yRoom = Math.max(0, 350 - height / 2);
  camera.x = Math.min(500 + xRoom, Math.max(500 - xRoom, camera.x));
  camera.y = Math.min(310 + yRoom, Math.max(310 - yRoom, camera.y));
  chart.setAttribute("viewBox", [camera.x - width / 2, camera.y - height / 2, width, height].join(" "));
  chart.classList.toggle("zoomed", camera.zoom > 1);
  byId("minus").disabled = camera.zoom <= 1;
  byId("plus").disabled = camera.zoom >= 3;
}

function zoom(multiplier) {
  camera.zoom = Math.min(3, Math.max(1, camera.zoom * multiplier));
  if (camera.zoom === 1) camera = { ...baseMap };
  positionMap();
}

function mapEvents() {
  byId("plus").onclick = () => zoom(1.5);
  byId("minus").onclick = () => zoom(1 / 1.5);
  byId("fit").onclick = () => { camera = { ...baseMap }; positionMap(); };
  chart.addEventListener("pointerdown", event => {
    if (camera.zoom <= 1 || event.target.closest(".station") || !event.isPrimary) return;
    drag = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y, scale: chart.viewBox.baseVal.width / chart.clientWidth };
    chart.setPointerCapture(event.pointerId);
    chart.classList.add("dragging");
  });
  chart.addEventListener("pointermove", event => {
    if (!drag || !event.isPrimary) return;
    camera.x = drag.cx - (event.clientX - drag.x) * drag.scale;
    camera.y = drag.cy - (event.clientY - drag.y) * drag.scale;
    positionMap();
  });
  chart.addEventListener("lostpointercapture", () => { drag = null; chart.classList.remove("dragging"); });
  new ResizeObserver(positionMap).observe(chart);
}

let timeline = [];
let frame = null;
const seek = byId("seek");

function markerPosition(part, at) {
  const ratio = (at - part.start) / Math.max(1, part.end - part.start);
  let length = Math.max(0, Math.min(1, ratio)) * part.length;
  for (const { edge, reverse } of part.tracks) {
    if (length <= edge.length) {
      const point = edge.path.getPointAtLength(reverse ? edge.length - length : length);
      return [point.x, point.y];
    }
    length -= edge.length;
  }
  return layout[code(part.to)];
}

function seekTo(at, show = true) {
  if (!activeJourney) return;
  const time = Math.min(activeJourney.end, Math.max(activeJourney.start, at));
  const next = timeline.find(part => part.end > time);
  let position = layout[code(activeJourney.to)];
  let color = "#006a72";
  let note = "Arrive at " + nameOf(activeJourney.to);
  if (next) {
    color = routeColor[next.line];
    if (time < next.start) {
      position = layout[code(next.from)];
      note = "At " + nameOf(next.from);
    } else {
      position = markerPosition(next, time);
      const mode = next.ride ? routeOf(next.ride).label : "Walk";
      note = mode + " to " + nameOf(next.to);
    }
  }
  byId("vehicle-fill").setAttribute("fill", color);
  byId("vehicle").setAttribute("transform", "translate(" + position[0] + " " + position[1] + ")");
  byId("vehicle").setAttribute("visibility", show ? "visible" : "hidden");
  byId("now").textContent = clock(time, true);
  byId("playing").textContent = show ? note : "Replay journey";
  byId("playing").title = note;
  seek.value = Math.floor(time);
  seek.setAttribute("aria-valuetext", clock(time, true) + ". " + note);
}

function playbackState(running) {
  const button = byId("play");
  button.title = running ? "Pause journey" : "Play journey";
  button.setAttribute("aria-label", button.title);
  button.replaceChildren(icon(running ? "pause" : "play"));
}

function pause() {
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  playbackState(false);
}

function play() {
  if (frame !== null) return pause();
  if (!activeJourney) return;
  const initial = Number(seek.value) >= activeJourney.end ? activeJourney.start : Number(seek.value);
  const started = performance.now();
  const speed = Math.max(5, Math.min(240, (activeJourney.end - activeJourney.start) / 22));
  playbackState(true);
  const tick = time => {
    const at = initial + (time - started) * speed / 1000;
    seekTo(at);
    if (at >= activeJourney.end) pause();
    else frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

function renderMap() {
  timeline = activeJourney ? legList(activeJourney, currentPanel()).flatMap(segments) : [];
  drawSelection(timeline);
  const playable = activeJourney && activeJourney.end > activeJourney.start;
  byId("player").hidden = !playable;
  byId("map-help").hidden = !!playable;
  byId("vehicle").setAttribute("visibility", "hidden");
  if (playable) {
    seek.min = activeJourney.start;
    seek.max = activeJourney.end;
    seekTo(activeJourney.start, false);
  }
  positionMap();
}

function controls() {
  const board = isBoard();
  byId("plan-tab").setAttribute("aria-pressed", !board);
  byId("board-tab").setAttribute("aria-pressed", board);
  byId("endpoints").hidden = board;
  byId("board-options").hidden = !board;
  byId("direction").hidden = board;
  byId("board-time").hidden = !board;
  byId("from").value = state.from;
  byId("to").value = state.to;
  byId("board-stop").value = state.board;
  byId("mode").value = state.reverse ? "arrive" : "leave";
  byId("access").checked = state.access;
  byId("time").step = state.at % 60 ? "1" : "60";
  byId("time").value = clock(state.at);
  byId("time-error").hidden = true;
  byId("sort").options[0].text = state.reverse ? "Latest departure" : "Earliest arrival";
  byId("sort").value = state.sort;
}

function render() {
  pause();
  controls();
  const panel = currentPanel();
  choices = isBoard() ? [] : journeyOptions(panel);
  if (state.index >= choices.length) state.index = 0;
  original = choices[state.index] || null;
  if (!original?.backups?.length || state.recovery > original.backups.length) state.recovery = -1;
  const remaining = state.recovery > 0;
  activeJourney = remaining ? panel.backups[original.backups[state.recovery - 1]].remaining : original;
  byId("original").hidden = !remaining;
  if (remaining) byId("original").lastElementChild.textContent = "Back to the " + clock(original.start) + " trip";
  byId("steps").replaceChildren();
  byId("summary").replaceChildren();
  byId("sort-label").parentElement.hidden = !activeJourney || remaining;
  byId("results").scrollTop = 0;
  byId("results").setAttribute("aria-label", isBoard() ? "Departures" : "Journey details");
  if (activeJourney) {
    byId("prev").disabled = state.index === 0;
    byId("next").disabled = state.index + 1 >= choices.length;
    byId("count").textContent = state.index + 1 + " of " + choices.length;
    itinerary(activeJourney);
  } else if (remaining) {
    emptyResults("No recovery in this window", "The guide ends at " + clock(duration) + ". Check later service before travelling.");
  } else if (isBoard()) departures();
  else noJourney();
  renderMap();
  compareService();
}

function chooseTime() {
  const input = byId("time");
  const seconds = input.valueAsNumber / 1000 - baseTime;
  const message = byId("time-error");
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > duration) {
    message.textContent = "Choose a time between " + clock(0) + " and " + clock(duration) + ". Showing " + clock(state.at) + ".";
    message.hidden = false;
    return;
  }
  setState({ at: seconds });
}

function install() {
  if (atlas.version !== 1 || sites.some(i => !layout[code(i)])) {
    throw new Error("The Bracken Bay template requires the matching stop layout.");
  }
  byId("dispatch-info").onclick = () => compareDispatch();
  for (const button of byId("study-menu").children) {
    button.onclick = () => showStudyPanel(button.dataset.panel);
  }
  byId("dispatch-close").onclick = () => byId("dispatch-dialog").close();
  byId("dispatch-dialog").onclose = writeLink;
  byId("date").onclick = () => byId("day").showPicker();
  byId("day").onchange = chooseDay;
  for (const id of ["from", "to", "board-stop"]) {
    const menu = byId(id);
    for (const i of [...sites].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "en"))) {
      menu.add(new Option(nameOf(i), String(i)));
    }
  }
  corridors.forEach(addCorridor);
  shields.forEach(addShield);
  sites.forEach(addStation);
  mapEvents();
  byId("access").disabled = !layers.every(layer => layer.step_free);
  byId("plan-tab").onclick = () => setState({ view: "plan" });
  byId("board-tab").onclick = () => setState({ view: "board" });
  byId("board-stop").onchange = e => setState({ board: Number(e.target.value) });
  byId("pick-from").onclick = () => pickStop("from");
  byId("pick-to").onclick = () => pickStop("to");
  byId("from").onchange = e => setState({ from: Number(e.target.value) });
  byId("to").onchange = e => setState({ to: Number(e.target.value) });
  byId("swap").onclick = () => setState({ from: state.to, to: state.from });
  byId("mode").onchange = e => setState({ reverse: e.target.value === "arrive" });
  byId("sort").onchange = e => setState({ sort: e.target.value });
  byId("access").onchange = e => setState({ access: e.target.checked });
  byId("time").min = clock(0);
  byId("time").max = clock(duration);
  byId("time").onchange = chooseTime;
  byId("miss").onclick = () => setState({ recovery: state.recovery >= 0 ? -1 : 0 }, true);
  byId("original").onclick = () => setState({ recovery: 0 }, true);
  byId("prev").onclick = () => setState({ index: state.index - 1 }, true);
  byId("next").onclick = () => setState({ index: state.index + 1 }, true);
  byId("print").onclick = () => { pause(); window.print(); };
  byId("reset").onclick = () => {
    camera = { ...baseMap };
    if (state.day !== inputs.request.date) showDay(inputs.request.date);
    setState(initialState());
  };
  byId("play").onclick = play;
  seek.oninput = () => { pause(); seekTo(Number(seek.value)); };
  window.addEventListener("hashchange", openLink);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  openLink();
}

function openLink() {
  byId("dispatch-dialog").close();
  const inspect = new URLSearchParams(location.hash.slice(1)).get("inspect");
  readLink();
  render();
  if (["1", "2", "3", "4"].includes(inspect)) compareDispatch(inspect);
}

async function start() {
  const bytes = Uint8Array.from(atob(byId("nightjar-wasm").textContent), letter => letter.charCodeAt(0));
  planner = await Nightjar.open(bytes, inputs.files);
  showDay(inputs.request.date);
  install();
}

start().catch(error => {
  byId("summary").textContent = "This guide could not load its timetable. Open the complete Bracken Bay HTML file.";
  throw error;
});

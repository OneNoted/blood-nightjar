import { clock, seconds } from "./trip.js";

const draw = (tag, attributes = {}, text) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
};

export function ladder(journey, runs, day, placeOf = id => id) {
  const rungs = [];
  const add = ({ id, name }, after, main) => {
    const place = placeOf(id);
    if (rungs.at(-1)?.place === place) rungs.at(-1).main ||= main;
    else rungs.push({ place, name, after: Math.max(0, after), main });
  };
  for (const leg of journey.legs) {
    let left = seconds(leg.departure, day);
    add({ id: leg.from.stop_id, name: leg.from.name }, 0, true);
    if (leg.run) for (const call of callsBetween(leg, runs, day).slice(1, -1)) {
      add(call, call.arrive - left, false);
      left = call.depart;
    }
    add({ id: leg.to.stop_id, name: leg.to.name }, seconds(leg.arrival, day) - left, true);
  }
  return rungs;
}

export const runKey = run => run.trip_id + " " + run.service_date + " " + run.start_time;

export function runsOf(boards, day, colorOf) {
  const runs = new Map();
  for (const row of boards.flatMap(board => board.departures)) {
    const key = runKey(row.run);
    if (runs.get(key)?.calls.length > row.calls.length) continue;
    const at = seconds(row.departure, day);
    const calls = [{ id: row.stop.stop_id, name: row.stop.name, arrive: at, depart: at }];
    for (const call of row.calls) {
      if (!call.arrival) continue;
      const arrive = seconds(call.arrival, day);
      calls.push({ id: call.stop.stop_id, name: call.stop.name, arrive, depart: call.departure ? seconds(call.departure, day) : arrive });
    }
    runs.set(key, { key, line: row.run.route_id, label: row.run.label, toward: row.run.destination, color: colorOf(row.run), calls });
  }
  return runs;
}

function callsBetween(leg, runs, day) {
  const from = { id: leg.from.stop_id, name: leg.from.name, arrive: seconds(leg.departure, day), depart: seconds(leg.departure, day) };
  const to = { id: leg.to.stop_id, name: leg.to.name, arrive: seconds(leg.arrival, day), depart: seconds(leg.arrival, day) };
  const calls = runs.get(runKey(leg.run))?.calls ?? [];
  const inside = calls.filter(call => call.arrive > from.depart && call.depart < to.arrive);
  return [from, ...inside, to];
}

export class Strings {
  #root; #svg; #range; #tag; #from; #to; #view; #x; #y; #placeOf; #frame; #sweep;

  constructor(root, { from, to, onTime }) {
    this.#root = root;
    this.#svg = root.querySelector("svg");
    this.#range = root.querySelector("input");
    this.#tag = root.querySelector("output");
    this.setWindow(from, to);
    this.#range.addEventListener("input", () => onTime(Number(this.#range.value)));
    let held = false;
    const pick = event => {
      const box = this.#svg.getBoundingClientRect();
      const share = (event.clientX - box.left - this.#frame.left) / (this.#frame.right - this.#frame.left);
      const at = Math.round((this.#from + Math.max(0, Math.min(1, share)) * (this.#to - this.#from)) / 60) * 60;
      if (at !== Number(this.#range.value)) onTime(at);
    };
    this.#svg.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button) return;
      held = true;
      this.#svg.setPointerCapture(event.pointerId);
      if (event.pointerType === "mouse") pick(event);
    });
    this.#svg.addEventListener("pointermove", event => { if (held && event.isPrimary) pick(event); });
    this.#svg.addEventListener("click", pick);
    this.#svg.addEventListener("lostpointercapture", () => { held = false; });
    new ResizeObserver(() => { if (this.#view) this.show(this.#view); }).observe(this.#svg);
  }

  setWindow(from, to) {
    [this.#from, this.#to] = [from, to];
    this.#range.min = from;
    this.#range.max = to;
  }

  show(view) {
    this.#view = view;
    const { width, height } = this.#svg.getBoundingClientRect();
    if (!width || !height) return;
    const { rungs, runs, journey, other, at, day, placeOf = id => id } = view;
    this.#placeOf = placeOf;
    const wide = width > 560;
    this.#frame = { left: wide ? 166 : 14, right: width - (wide ? 26 : 14), top: 40, bottom: height - (wide ? 16 : 14) };
    const { left, right, top, bottom } = this.#frame;
    this.#x = time => left + (time - this.#from) / (this.#to - this.#from) * (right - left);
    this.#range.value = at;
    this.#range.setAttribute("aria-valuetext", clock(at));
    this.#root.style.setProperty("--left", left + "px");
    this.#root.style.setProperty("--right", width - right + "px");
    this.#root.style.setProperty("--at", this.#x(at) + "px");
    this.#tag.textContent = clock(at);
    this.#svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    this.#svg.replaceChildren();
    this.#axis(wide, at);
    const first = wide ? top + 18 : top + 26;
    const space = bottom - first;
    const least = Math.min(wide ? 19 : 21, space / Math.max(1, rungs.length - 1));
    const total = rungs.reduce((sum, rung) => sum + rung.after, 0) || 1;
    const spread = space - least * (rungs.length - 1);
    this.#y = new Map();
    let y = first;
    const tight = least < 14;
    const names = draw("g");
    let labelled = -99;
    for (const [index, rung] of rungs.entries()) {
      if (index) y += least + spread * rung.after / total;
      this.#y.set(rung.place, y);
      this.#svg.append(draw("line", { x1: left, x2: right, y1: y, y2: y, class: rung.main ? "rung main" : "rung" }));
      if (((tight || !wide) && !rung.main) || (y - labelled < 11 && index)) continue;
      labelled = y;
      const name = rung.name.length > 23 && wide ? rung.name.slice(0, 22).trimEnd() + "…" : rung.name;
      names.append(draw("text", wide ? { x: left - 12, y: y + 4.5, class: rung.main ? "name main" : "name", "text-anchor": "end" }
        : { x: left, y: y - 5, class: rung.main ? "name main" : "name" }, name));
    }
    const strings = draw("g", { class: "runs" });
    for (const run of runs.values()) {
      const d = this.#path(run.calls);
      if (!d) continue;
      const line = draw("path", { d, stroke: run.color });
      line.append(draw("title", {}, clock(run.calls[0].depart) + " " + run.label + " to " + run.toward));
      strings.append(line);
    }
    this.#svg.append(strings);
    this.#svg.append(draw("line", { x1: this.#x(at), x2: this.#x(at), y1: top - 8, y2: bottom + 6, class: "cursor" }));
    if (journey) this.#trip(journey, runs, at, day, "trip");
    if (other) this.#trip(other.journey, runs, other.at, day, "other");
    this.#svg.append(names);
    this.#sweep = draw("line", { y1: top, y2: bottom + 6, class: "sweep", visibility: "hidden" });
    this.#svg.append(this.#sweep);
  }

  sweep(time) {
    if (!this.#sweep) return;
    this.#sweep.setAttribute("visibility", time === null ? "hidden" : "visible");
    if (time === null) return;
    this.#sweep.setAttribute("x1", this.#x(time));
    this.#sweep.setAttribute("x2", this.#x(time));
  }

  #axis(wide, flag) {
    const { top, bottom } = this.#frame;
    const span = this.#to - this.#from;
    const step = [600, 900, 1800, 3600, 7200].find(size => span / size * (wide ? 9 : 14) < (wide ? 130 : 100)) ?? 14400;
    const named = step < 3600 && !wide ? 3600 : Math.max(step, 1800);
    for (let at = Math.ceil(this.#from / step) * step; at <= this.#to; at += step) {
      const x = this.#x(at);
      this.#svg.append(draw("line", { x1: x, x2: x, y1: top, y2: bottom + 6, class: at % 3600 ? "tick" : "tick hour" }));
      const anchor = !wide && at === this.#from ? "start" : !wide && at === this.#to ? "end" : "middle";
      const middle = x + { start: 20, end: -20, middle: 0 }[anchor];
      if (at % named || Math.abs(middle - Math.max(58, this.#x(flag))) < 80) continue;
      this.#svg.append(draw("text", { x, y: top - 14, class: "hour", "text-anchor": anchor }, clock(at)));
    }
  }

  #path(calls) {
    let d = "";
    let last = null;
    for (const call of calls) {
      const y = this.#y.get(this.#placeOf(call.id));
      if (y === undefined || call.depart < this.#from || call.arrive > this.#to) { last = null; continue; }
      const point = this.#x(call.arrive).toFixed(1) + " " + y.toFixed(1);
      const leave = " H" + this.#x(Math.min(call.depart, this.#to)).toFixed(1);
      d += last ? " L" + point + leave : " M" + point + leave;
      last = call;
    }
    return d.includes("L") ? d : "";
  }

  #trip(journey, runs, from, day, style) {
    const group = draw("g", { class: style });
    let at = from;
    const mark = (d, extra) => group.append(draw("path", { d, ...extra }));
    const lines = [];
    for (const leg of journey.legs) {
      const start = seconds(leg.departure, day);
      const end = seconds(leg.arrival, day);
      const a = this.#y.get(this.#placeOf(leg.from.stop_id));
      const b = this.#y.get(this.#placeOf(leg.to.stop_id));
      if (a === undefined) { at = end; continue; }
      if (start > at) mark("M" + this.#x(at) + " " + a + " H" + this.#x(Math.min(start, this.#to)), { class: "wait" });
      if (leg.run) {
        const d = this.#path(callsBetween(leg, runs, day));
        if (d) lines.push([d, this.#view.colorOf(leg.run)]);
      } else if (b !== undefined && end <= this.#to) mark("M" + this.#x(start) + " " + a + " L" + this.#x(end) + " " + b, { class: "foot" });
      at = end;
    }
    for (const [d] of lines) mark(d, { class: "casing" });
    for (const [d, color] of lines) mark(d, { class: "line", stroke: color });
    const y = this.#y.get(this.#placeOf(journey.legs.at(-1)?.to.stop_id));
    if (y !== undefined && at <= this.#to) {
      group.append(draw("circle", { cx: this.#x(at), cy: y, r: style === "trip" ? 6 : 4.5, class: "end" }));
      const before = this.#x(at) > this.#frame.right - 52;
      group.append(draw("text", { x: this.#x(at) + (before ? -11 : 11), y: y - 7, class: "arrival", "text-anchor": before ? "end" : "start" }, clock(at)));
    }
    this.#svg.append(group);
  }
}

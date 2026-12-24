export const seconds = (iso, day) => (Date.parse(iso + "Z") - Date.parse(day + "T00:00:00Z")) / 1000;

const two = n => String(n).padStart(2, "0");

export function clock(at, full = false) {
  const second = Math.round(at) % 60;
  const text = two(Math.floor(at / 3600) % 24) + ":" + two(Math.floor(at / 60) % 60);
  return full || second ? text + ":" + two(second) : text;
}

export function elapsed(length) {
  const size = Math.abs(Math.round(length));
  const parts = [[Math.floor(size / 3600), "h"], [Math.floor(size / 60) % 60, "min"], [size % 60, "s"]].filter(([n]) => n);
  return parts.map(([n, unit]) => n + " " + unit).join(" ") || "0 min";
}

export function element(tag, { class: style, text, ...rest } = {}, ...children) {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(rest)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key.startsWith("--")) node.style.setProperty(key, value);
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });

export function dayAfter(iso, day) {
  const date = iso.slice(0, 10);
  if (date === day) return "";
  return seconds(iso, day) < 172800 ? "tomorrow" : "on " + dayName.format(Date.parse(date + "T00:00:00Z"));
}

const onFoot = (leg, length) => {
  if (leg.from.name === leg.to.name) return elapsed(length) + " to change";
  const ways = [...new Set(leg.pathways.map(path => path.mode))].filter(mode => mode !== "walk");
  return elapsed(length) + " on foot" + (ways.length ? ", " + ways.join(", ") : "");
};

export function lightness(color) {
  const [r, g, b] = [1, 3, 5].map(at => (parseInt(color.slice(at, at + 2), 16) / 255) ** 2.2);
  return .2126 * r + .7152 * g + .0722 * b;
}

function pill(run, color) {
  return element("span", { class: "pill", text: run.label, title: run.label, "--line": color, "--on-line": lightness(color) > .33 ? "#102f4c" : "#fff" });
}

function stopRow(at, name) {
  return element("div", { class: "stop" }, element("time", { class: at % 60 ? "exact" : "", text: clock(at) }), element("i"), element("b", { text: name }));
}

export function tripRows(journey, { day, colorOf, setbacks = [], missed, onMiss }) {
  const rows = [];
  for (const [index, leg] of journey.legs.entries()) {
    const start = seconds(leg.departure, day);
    const length = seconds(leg.arrival, day) - start;
    if (!leg.run && !length && leg.from.name === leg.to.name) continue;
    const row = element("li", { class: leg.run ? "ride" : "walk", "--line": leg.run ? colorOf(leg.run) : "var(--muted)" }, stopRow(start, leg.from.name));
    if (leg.run) {
      const late = leg.run.update?.departure_delay_seconds;
      const ride = element("p", { class: "leg" }, pill(leg.run, colorOf(leg.run)), leg.run.estimated ? "about " + elapsed(Math.round(length / 60) * 60) : elapsed(length));
      if (leg.run.destination && leg.run.destination !== leg.to.name) ride.append(element("span", { text: (/^to /i.test(leg.run.destination) ? "" : "towards ") + leg.run.destination }));
      if (late) ride.append(element("strong", { class: "late", text: elapsed(late) + (late > 0 ? " late" : " early") }));
      row.append(ride);
      const spare = leg.connection_before?.spare_seconds;
      if (spare !== undefined) row.append(margin(spare, setbacks.findIndex(item => item.onward_leg === index), { setbacks, missed, onMiss, day }));
    } else row.append(element("p", { class: "leg", text: onFoot(leg, length) }));
    rows.push(row);
  }
  rows.push(element("li", {}, stopRow(seconds(journey.arrival, day), journey.legs.at(-1).to.name)));
  return rows;
}

function margin(spare, which, { setbacks, missed, onMiss, day }) {
  const line = element("p", { class: spare <= 120 ? "margin tight" : "margin", text: (spare ? elapsed(spare) : "No time") + " to spare. " });
  if (which < 0) return line;
  const next = setbacks[which].remaining[0];
  if (!next) line.append("Miss it and there is no other way.");
  else {
    const late = dayAfter(next.arrival, day);
    const button = element("button", { type: "button", "aria-pressed": String(missed === which), onclick: () => onMiss(missed === which ? -1 : which) });
    button.textContent = "Miss it: arrive " + (late ? late + " " : "") + clock(seconds(next.arrival, day));
    line.append(button);
  }
  return line;
}

export function headline(journey, day) {
  const start = seconds(journey.departure, day);
  const end = seconds(journey.arrival, day);
  const changes = journey.rides - 1;
  const facts = [journey.rides ? (changes ? changes + (changes === 1 ? " change" : " changes") : "no change") : "on foot"];
  if (journey.rides && journey.walk_seconds) facts.push(elapsed(journey.walk_seconds) + " on foot");
  const when = dayAfter(journey.departure, day);
  return [
    element("p", { class: "times" }, element("strong", { class: start % 60 || end % 60 ? "exact" : "", text: clock(start) + " to " + clock(end) }), element("span", { text: elapsed(end - start) })),
    element("p", { class: "facts", text: (when ? "Leaves " + when + ", " : "") + facts.join(", ") })
  ];
}

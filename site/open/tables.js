export function* records(text) {
  const plain = !text.includes('"');
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (at < text.length) {
    let end = text.indexOf("\n", at);
    if (end < 0) end = text.length;
    const line = text.slice(at, text.charCodeAt(end - 1) === 13 ? end - 1 : end);
    at = end + 1;
    if (line.trim()) yield plain || !line.includes('"') ? line.split(",") : quoted(line);
  }
}

function quoted(line) {
  const fields = [];
  for (let at = 0; at <= line.length;) {
    let value = "";
    while (line[at] === '"') {
      const end = line.indexOf('"', at + 1);
      value += line.slice(at + 1, end < 0 ? undefined : end);
      at = end < 0 ? line.length : end + 1;
      if (line[at] === '"') value += '"';
    }
    const next = line.indexOf(",", at);
    fields.push(value + line.slice(at, next < 0 ? undefined : next));
    at = next < 0 ? line.length + 1 : next + 1;
  }
  return fields;
}

export function* rows(text, names) {
  if (!text) return;
  const lines = records(text);
  const head = (lines.next().value ?? []).map(name => name.trim());
  const places = names.map(name => head.indexOf(name));
  for (const line of lines) yield places.map(place => place < 0 ? "" : (line[place] ?? "").trim());
}

const isoDay = time => new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
const timeOf = day => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6)));
const DAY = 86_400_000;

export function servedDays(tables, tripsOf) {
  const week = [...rows(tables.get("calendar.txt"), ["service_id", "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "start_date", "end_date"])];
  const exceptions = [...rows(tables.get("calendar_dates.txt"), ["service_id", "date", "exception_type"])];
  const bounds = [...week.flatMap(row => [row[8], row[9]]), ...exceptions.map(row => row[1])].filter(day => /^\d{8}$/.test(day)).sort();
  if (!bounds.length) return new Map();
  const first = timeOf(bounds[0]);
  const last = Math.min(timeOf(bounds.at(-1)), first + 1100 * DAY);
  const counts = new Map();
  for (let time = first; time <= last; time += DAY) {
    const day = isoDay(time);
    const column = 1 + new Date(time).getUTCDay();
    let count = 0;
    for (const row of week) if (row[column] === "1" && row[8] <= day && day <= row[9]) count += tripsOf.get(row[0]) ?? 0;
    counts.set(day, count);
  }
  const running = new Map(week.map(row => [row[0], row]));
  for (const [service, day, kind] of exceptions) {
    if (!counts.has(day)) continue;
    const row = running.get(service);
    const usual = !!row && row[1 + new Date(timeOf(day)).getUTCDay()] === "1" && row[8] <= day && day <= row[9];
    if (kind === "1" && !usual) counts.set(day, counts.get(day) + (tripsOf.get(service) ?? 0));
    if (kind === "2" && usual) counts.set(day, counts.get(day) - (tripsOf.get(service) ?? 0));
  }
  return counts;
}

export function network(tables) {
  const ids = new Map();
  const stops = [];
  for (const [id, name, lat, lon, kind, parent] of rows(tables.get("stops.txt"), ["stop_id", "stop_name", "stop_lat", "stop_lon", "location_type", "parent_station"])) {
    ids.set(id, stops.length);
    stops.push({ id, name, lat: lat === "" ? null : Number(lat), lon: lon === "" ? null : Number(lon), kind: kind || "0", parent, calls: 0 });
  }
  const top = index => {
    const parent = ids.get(stops[index].parent);
    return parent === undefined ? index : parent;
  };
  const routes = {};
  for (const [id, short, long, color] of rows(tables.get("routes.txt"), ["route_id", "route_short_name", "route_long_name", "route_color"])) {
    routes[id] = { label: short || long, color: /^[0-9a-f]{6}$/i.test(color) ? "#" + color : "" };
  }
  const tripsOf = new Map();
  const shapeOf = new Map();
  for (const [route, service, trip, direction, shape] of rows(tables.get("trips.txt"), ["route_id", "service_id", "trip_id", "direction_id", "shape_id"])) {
    tripsOf.set(service, (tripsOf.get(service) ?? 0) + 1);
    shapeOf.set(trip, route + "\n" + (shape || direction));
  }
  const patterns = new Map();
  let current = "", calls = [];
  const close = () => {
    const shape = shapeOf.get(current);
    if (shape !== undefined && calls.length > (patterns.get(shape)?.length ?? 1)) patterns.set(shape, calls);
  };
  for (const [trip, stop, sequence] of rows(tables.get("stop_times.txt"), ["trip_id", "stop_id", "stop_sequence"])) {
    if (trip !== current) { close(); current = trip; calls = []; }
    const index = ids.get(stop);
    if (index === undefined) continue;
    calls.push([Number(sequence), index]);
    stops[top(index)].calls++;
  }
  close();
  const lines = [...patterns].map(([shape, list]) => ({ route: shape.split("\n")[0], stops: list.sort((a, b) => a[0] - b[0]).map(([, index]) => index) }));
  return { stops, routes, lines, days: servedDays(tables, tripsOf), trips: shapeOf.size };
}

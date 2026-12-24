export const steps = [[10, "#00363d"], [20, "#006a72"], [30, "#2d9196"], [45, "#69b6b4"], [60, "#a3d2ca"], [90, "#d0e6df"]];

const stepOf = seconds => steps.find(([minutes]) => seconds <= minutes * 60)?.[1];

export class Chart {
  #canvas; #network; #points; #shown = {}; #fit; #camera; #frame = 0; #held = new Map(); #moved = 0; #end = null; #count = 0;

  constructor(canvas, { onPick, onDrag }) {
    this.#canvas = canvas;
    new ResizeObserver(() => { this.#measure(); this.#draw(); }).observe(canvas);
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      this.zoom(Math.exp(-event.deltaY * (event.deltaMode ? .05 : .0016)), event.offsetX, event.offsetY);
    }, { passive: false });
    canvas.addEventListener("pointerdown", event => {
      if (event.button) return;
      canvas.setPointerCapture(event.pointerId);
      this.#held.set(event.pointerId, [event.offsetX, event.offsetY]);
      this.#moved = this.#held.size > 1 ? 99 : 0;
      this.#end = this.#held.size === 1 ? this.#marker(event.offsetX, event.offsetY) : null;
    });
    canvas.addEventListener("pointermove", event => {
      if (!this.#held.has(event.pointerId)) {
        canvas.style.cursor = this.#marker(event.offsetX, event.offsetY) ? "grab" : this.near(event.offsetX, event.offsetY, 14) === null ? "default" : "pointer";
        return;
      }
      const before = [...this.#held.values()];
      const [x, y] = this.#held.get(event.pointerId);
      this.#held.set(event.pointerId, [event.offsetX, event.offsetY]);
      this.#moved += Math.hypot(event.offsetX - x, event.offsetY - y);
      if (this.#moved < 5) return;
      if (this.#end) {
        const stop = this.near(event.offsetX, event.offsetY, 40);
        if (stop !== null) onDrag(this.#end, stop);
      } else if (this.#held.size === 2) {
        const after = [...this.#held.values()];
        const middle = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const size = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        this.#pan(middle(after)[0] - middle(before)[0], middle(after)[1] - middle(before)[1]);
        this.zoom(size(after) / Math.max(1, size(before)), ...middle(after));
      } else this.#pan(event.offsetX - x, event.offsetY - y);
    });
    const release = event => {
      if (!this.#held.delete(event.pointerId) || event.type !== "pointerup") return;
      if (this.#moved < 5) {
        const stop = this.near(event.offsetX, event.offsetY, event.pointerType === "mouse" ? 14 : 24);
        if (stop !== null) onPick(stop);
      }
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
  }

  open(network) {
    this.#network = network;
    const placed = network.stops.filter(stop => stop.lat !== null && stop.calls);
    this.#count = placed.length;
    const sorted = key => placed.map(stop => stop[key]).sort((a, b) => a - b);
    const lats = sorted("lat");
    const shrink = Math.cos((lats[lats.length >> 1] ?? 0) * Math.PI / 180);
    this.#points = network.stops.map(stop => stop.lat === null ? null : [stop.lon * shrink, -stop.lat]);
    const xs = sorted("lon").map(lon => lon * shrink);
    this.#fit = xs.length ? [xs[0], -lats.at(-1), xs.at(-1), -lats[0]] : [0, 0, 1, 1];
    this.#camera = null;
    this.#measure();
  }

  show(shown) {
    this.#shown = shown;
    this.#draw();
  }

  whole() {
    this.#camera = null;
    this.#measure();
    this.#draw();
  }

  frame(stops) {
    const points = stops.map(stop => this.#points[stop]).filter(Boolean);
    if (points.length < 2) return;
    const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    this.#look(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), .84);
    this.#draw();
  }

  zoom(factor, x = this.#canvas.clientWidth / 2, y = this.#canvas.clientHeight / 2) {
    if (!this.#camera) return;
    const scale = Math.max(this.#camera.least * .6, Math.min(this.#camera.least * 220, this.#camera.scale * factor));
    const ratio = scale / this.#camera.scale;
    this.#camera.x = x - (x - this.#camera.x) * ratio;
    this.#camera.y = y - (y - this.#camera.y) * ratio;
    this.#camera.scale = scale;
    this.#draw();
  }

  near(x, y, reach) {
    let best = null, least = reach;
    for (const [index, point] of (this.#points ?? []).entries()) {
      if (!point || !this.#network.stops[index].calls) continue;
      const [a, b] = this.#at(point);
      const away = Math.hypot(a - x, b - y);
      if (away < least) [best, least] = [index, away];
    }
    return best;
  }

  #marker(x, y) {
    for (const end of ["to", "from"]) {
      const point = this.#points?.[this.#shown[end]];
      if (point && Math.hypot(this.#at(point)[0] - x, this.#at(point)[1] - y) < 17) return end;
    }
    return null;
  }

  #pan(x, y) {
    this.#camera.x += x;
    this.#camera.y += y;
    this.#draw();
  }

  #at([x, y]) { return [x * this.#camera.scale + this.#camera.x, y * this.#camera.scale + this.#camera.y]; }

  #look(left, top, right, bottom, share) {
    const width = this.#canvas.clientWidth;
    const height = this.#canvas.clientHeight - 46;
    const scale = share * Math.min(width / Math.max(1e-6, right - left), height / Math.max(1e-6, bottom - top));
    this.#camera = { scale, least: this.#camera?.least ?? scale, x: width / 2 - (left + right) / 2 * scale, y: height / 2 - (top + bottom) / 2 * scale };
  }

  #measure() {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    const density = devicePixelRatio || 1;
    this.#canvas.width = Math.round(width * density);
    this.#canvas.height = Math.round(height * density);
    if (this.#fit && width && !this.#camera) this.#look(...this.#fit, .88);
  }

  #draw() {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#paint());
  }

  #paint() {
    if (!this.#camera || !this.#network) return;
    const paper = this.#canvas.getContext("2d");
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    const density = devicePixelRatio || 1;
    const { times, legs = [], from, to } = this.#shown;
    const { stops, lines } = this.#network;
    paper.setTransform(density, 0, 0, density, 0, 0);
    paper.clearRect(0, 0, width, height);
    paper.lineJoin = paper.lineCap = "round";
    paper.strokeStyle = "#c3d0d6";
    paper.lineWidth = 1.5;
    paper.beginPath();
    for (const line of lines) this.#trace(paper, line.stops);
    paper.stroke();
    const seen = point => point[0] > -20 && point[1] > -20 && point[0] < width + 20 && point[1] < height + 20;
    const close = this.#camera.scale / this.#camera.least;
    const size = Math.min(6, (this.#count > 900 ? 1.7 : this.#count > 200 ? 2.5 : 4) * Math.sqrt(Math.max(1, close)));
    for (const pass of [0, 1]) for (const [index, stop] of stops.entries()) {
      const color = times?.get(index);
      if (!stop.calls || !this.#points[index] || (color === undefined) !== !pass) continue;
      const point = this.#at(this.#points[index]);
      if (!seen(point)) continue;
      paper.beginPath();
      paper.arc(...point, pass ? size : size * .72, 0, 7);
      paper.fillStyle = pass ? stepOf(color) ?? "#fff" : "#fff";
      paper.fill();
      paper.strokeStyle = pass ? "#ffffffb0" : "#93a5b0";
      paper.lineWidth = pass ? .8 : 1;
      paper.stroke();
    }
    for (const [color, thick] of [["#fff", 9], [null, 5]]) for (const leg of legs) {
      paper.beginPath();
      this.#trace(paper, leg.stops);
      paper.strokeStyle = color ?? leg.color;
      paper.lineWidth = thick;
      paper.setLineDash(leg.walk && !color ? [1, 8] : []);
      paper.stroke();
    }
    paper.setLineDash([]);
    if (close > 1.6 || stops.length < 60) this.#names(paper, seen, size, close);
    for (const [index, letter, color] of [[from, "A", "#102f4c"], [to, "B", "#006a72"]]) {
      const point = this.#points[index];
      if (!point) continue;
      const [x, y] = this.#at(point);
      paper.beginPath();
      paper.arc(x, y, 13, 0, 7);
      paper.fillStyle = color;
      paper.fill();
      paper.strokeStyle = "#fff";
      paper.lineWidth = 3;
      paper.stroke();
      paper.fillStyle = "#fff";
      paper.font = '750 15px "Sofia Sans", sans-serif';
      paper.textAlign = "center";
      paper.fillText(letter, x, y + 5);
      this.#name(paper, stops[index].name, x + (x > width - 170 ? -18 : 18), y + 5, true, x > width - 170);
    }
  }

  #trace(paper, list) {
    let open = false;
    for (const stop of list) {
      const point = this.#points[stop];
      if (!point) continue;
      if (open) paper.lineTo(...this.#at(point));
      else paper.moveTo(...this.#at(point));
      open = true;
    }
  }

  #names(paper, seen, size, close) {
    const taken = [];
    const order = [...this.#network.stops.entries()].filter(([index, stop]) => stop.calls && this.#points[index]).sort((a, b) => b[1].calls - a[1].calls);
    for (const [index, stop] of order) {
      if (index === this.#shown.from || index === this.#shown.to) continue;
      const [x, y] = this.#at(this.#points[index]);
      if (!seen([x, y])) continue;
      const box = [x, y - 10, x + 14 + stop.name.length * 7, y + 10];
      if (taken.some(other => box[0] < other[2] && other[0] < box[2] && box[1] < other[3] && other[1] < box[3])) continue;
      taken.push(box);
      this.#name(paper, stop.name, x + size + 4, y + 4.5, false);
      if (taken.length > 34 * Math.max(1, Math.log2(close))) return;
    }
  }

  #name(paper, text, x, y, strong, before = false) {
    paper.font = (strong ? "700 16px" : "550 13.5px") + ' "Sofia Sans", sans-serif';
    paper.textAlign = before ? "right" : "left";
    paper.strokeStyle = "#ffffffe8";
    paper.lineWidth = 4;
    paper.strokeText(text, x, y);
    paper.fillStyle = strong ? "#102f4c" : "#4d6375";
    paper.fillText(text, x, y);
  }
}

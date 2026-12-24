"use strict";

globalThis.Town = class Town {
  static colors = {
    RIDGE: "#c62349", STEPS: "#b85905", CROSS: "#7647bc", CHANNEL: "#075fb9", ISLAND: "#047651", walk: "#526979"
  };

  static stops = {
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

  static #corridors = [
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

  static #order = {
    RIDGE: ["RID", "MIL", "JR", "DR"], STEPS: ["RID", "MIL", "JB", "OLD", "DB"],
    CROSS: ["JB", "ART", "HOS"], CHANNEL: ["PIER", "ISL"], ISLAND: ["ISL", "PARK"]
  };

  static #shields = [
    ["RIDGE", 378, 306], ["STEPS", 398, 151], ["CROSS", 629, 220],
    ["CHANNEL", 603, 522], ["ISLAND", 820, 491]
  ];

  edges = new Map();
  shields = new Map();

  constructor(paths, badges, labelOf) {
    for (const corridor of Town.#corridors) this.#addCorridor(paths, corridor);
    for (const [line, x, y] of Town.#shields) this.#addShield(badges, line, x, y, labelOf(line));
  }

  static draw(tag, attributes = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  track(line, start, end) {
    const order = line === "walk" ? [start, end] : Town.#order[line];
    const a = order.indexOf(start);
    const b = order.indexOf(end);
    if (a < 0 || b < 0 || a === b) return [];
    const step = a < b ? 1 : -1;
    const pieces = [];
    for (let i = a; i !== b; i += step) {
      const forward = this.edges.get(line + order[i] + order[i + step]);
      const edge = forward || this.edges.get(line + order[i + step] + order[i]);
      if (edge) pieces.push({ edge, reverse: !forward });
    }
    return pieces;
  }

  static pointAlong(track, ratio) {
    let left = Math.max(0, Math.min(1, ratio)) * track.reduce((sum, piece) => sum + piece.edge.length, 0);
    for (const { edge, reverse } of track) {
      if (left <= edge.length) {
        const point = edge.path.getPointAtLength(reverse ? edge.length - left : left);
        return [point.x, point.y];
      }
      left -= edge.length;
    }
    return null;
  }

  #addCorridor(paths, [line, a, b, d]) {
    const size = line === "walk" ? 5 : line === "CHANNEL" ? 9 : 10;
    const dash = line === "walk" ? "1 10" : line === "CHANNEL" ? "15 13" : "none";
    const shape = { d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
    const border = Town.draw("path", { ...shape, stroke: "#fff", "stroke-width": size + 5, "stroke-opacity": 0.9 });
    const path = Town.draw("path", { ...shape, stroke: Town.colors[line], "stroke-width": size, "stroke-dasharray": dash });
    paths.append(border, path);
    this.edges.set(line + a + b, { line, a, b, path, border, length: path.getTotalLength() });
  }

  #addShield(badges, line, x, y, label) {
    const group = Town.draw("g", { transform: "translate(" + x + " " + y + ")" });
    group.append(Town.draw("rect", { x: -17, y: -14, width: 34, height: 28, rx: 7, fill: Town.colors[line], stroke: "white", "stroke-width": 2.5 }));
    const text = Town.draw("text", { y: 6, class: "shield" });
    text.textContent = label;
    group.append(text);
    badges.append(group);
    this.shields.set(line, group);
  }
};

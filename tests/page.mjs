import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function probe() {
  const report = { checks: 0 };
  const get = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const click = selector => get(selector).click();
  const text = selector => get(selector).textContent;
  const set = (selector, value, type = "change") => {
    const field = get(selector);
    field.value = value;
    field.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const select = (selector, name) => {
    const option = [...get(selector).options].find(row => row.text === name);
    set(selector, option.value);
  };
  const station = id => get('[data-stop="' + id + '"]');
  const expect = (condition, message) => {
    if (!condition) throw new Error(message);
    report.checks += 1;
  };
  const fits = label => {
    expect(document.documentElement.scrollWidth <= document.documentElement.clientWidth, label + " page overflow");
    for (const selector of [".controls", "#results", "#cases", "#player"]) {
      const area = get(selector);
      expect(area.scrollWidth <= area.clientWidth + 1, label + " " + selector + " overflow");
    }
  };
  try {
    for (let i = 0; i < 400 && !all(".station").length; i++) await new Promise(resolve => setTimeout(resolve, 25));
    expect(text("#summary").includes("08:00 – 08:58"), "default timetable");
    expect(text("#count") === "1 of 3" && get("#prev").disabled, "three options");
    expect(all(".trip-step").length === 5 && all(".station").length === 13, "journey steps and platforms");
    expect(all("#cases strong").map(node => node.textContent).join("/") === "08:58/10:23/08:58/No trip/08:59:30", "arrival comparison");
    fits("timetable");
    click("#miss");
    expect(text("#compare-heading") === "Missed connections" && all("#backups button").length === 3, "recovery options");
    click("#backups button:nth-child(2)");
    expect(text("#summary").includes("08:29:01 – 09:26") && text("#case-detail").includes("1 min 1 s at Dock Rail"), "new ferry trip");
    expect(station("DR").querySelector(".badge").textContent === "!", "delay marked at rail platform");
    expect(text("#steps").includes("09:00") && text("#steps").includes("09:18"), "later sailing and island bus");
    fits("ferry fallback");
    click("#backups button:nth-child(3)");
    expect(text("#summary").includes("08:48:01 – 09:26") && text("#steps").includes("Ready 08:48:01"), "island bus wait");
    set("#seek", 6600, "input");
    expect(text("#playing") === "At Glass Island", "waiting for a replacement");
    click("#original");
    expect(text("#summary").includes("08:00 – 08:58"), "restore original trip");
    click("#miss");
    click("#steps summary");
    expect(text("#steps details[open]").includes("Mill Lane (estimated)"), "intermediate stop");
    set("#seek", 4710, "input");
    expect(text("#now") === "08:18:30" && text("#playing").includes("Junction Rail"), "train dwelling at junction");
    expect(get("#vehicle").getAttribute("transform") === "translate(378 220)", "marker at rail station");
    set("#seek", 5340, "input");
    expect(text("#now") === "08:29:00" && text("#playing") === "Walk to Bracken Ferry, Pier 3", "at the pier walkway");
    set("#seek", 6000, "input");
    expect(text("#playing") === "F to Glass Island", "crossing the channel");
    click("#play");
    expect(get("#play").title === "Pause journey", "start replay");
    click("#play");
    expect(get("#play").title === "Play journey", "pause replay");
    click("#next");
    expect(text("#count") === "2 of 3" && text("#summary").includes("08:14 – 09:26"), "next journey");
    expect(get("#vehicle").getAttribute("visibility") === "hidden", "stale marker cleared");
    click("#prev");
    click("#access");
    expect(text("#steps").includes("via the lift") && text("#steps").includes("30 s spare"), "step-free margin");
    click("#cases button:nth-child(3)");
    expect(text("#summary").includes("08:10 – 09:26") && text("#steps").includes("Dock Street"), "lift outage detour");
    fits("lift");
    click("#cases button:nth-child(2)");
    expect(text("#summary").includes("10:23") && text("#case-detail").includes("cancelled"), "signal fault");
    fits("signal");
    click("#cases button:nth-child(5)");
    expect(text("#summary").includes("08:01 – 08:59:30"), "protected connection under the fault");
    expect(text("#steps").includes("08:35:30") && text("#steps").includes("08:51:30"), "both revised departures");
    fits("protected connection");
    click("#dispatch-info");
    expect(get("#dispatch-dialog").open && text("#dispatch-result").includes("1 h 23 min 30 s earlier"), "compare hold benefit");
    expect(text("#dispatch-reason").includes("4 min") && all("#dispatch-events button").length === 4, "operating costs");
    expect(text("#dispatch-events li:first-child").includes("passengers from R0800"), "ferry hold explanation");
    expect(text("#dispatch-events li:last-child").includes("Turnaround after F0833"), "vehicle delay explanation");
    expect(get("#dispatch-dialog").scrollWidth <= get("#dispatch-dialog").clientWidth + 1, "dialog width");
    click('#study-menu button[data-panel="2"]');
    expect(text("#passenger-count") === "156 passengers" && text("#served-count").includes("148 meet"), "group coverage");
    expect(all("#sample-groups details").length === 12 && text("#time-effect").includes("13 h 54 min saved"), "net passenger time");
    click('#outcome-filters button[data-outcome="lost"]');
    expect(all("#sample-groups details").length === 1 && text("#sample-groups").includes("School pickup"), "lost service filter");
    click("#sample-groups summary");
    expect(text("#sample-groups details[open]").includes("Arrive by 08:48"), "group deadline");
    click("#sample-groups details[open] .group-delays");
    expect(get("#delay-group").selectedOptions[0].text.includes("School pickup") && text("#delay-deadline") === "By 08:48", "group to delay study");
    expect(text("#delay-arrivals").includes("40% on time overall") && text("#delay-arrivals").includes("Missed"), "weighted group reliability");
    expect(get("#delay-less").disabled && all("#delay-bars button").length === 13, "delay range");
    click("#delay-bars button:nth-child(4)");
    expect(text("#delay-amount").includes("+30 s") && text("#delay-clock").includes("08:31:30"), "last protected arrival");
    expect(text("#delay-links").includes("Held 3 min") && text("#delay-links").includes("Held 2 min"), "both holds at limit");
    expect(text("#delay-service").includes("2 runs over capacity"), "sample load effects");
    click("#delay-more");
    expect(text("#delay-clock").includes("08:31:31") && text("#delay-links").includes("1 s over hold limit"), "hold limit crossed");
    expect(text("#delay-arrivals div:last-child strong") === "08:47" && text("#delay-service").includes("148 of 156"), "school transfer returns");
    set("#delay-group", 0);
    expect(text("#delay-arrivals div:last-child strong") === "Missed" && text("#delay-arrivals").includes("60% on time"), "shift loses departure");
    click("#delay-less");
    expect(text("#delay-arrivals div:last-child strong") === "09:00" && text("#delay-expected").includes("149.2"), "last saved arrival");
    expect(new URLSearchParams(location.hash.slice(1)).get("delay") === "30", "link stores seconds");
    set("#delay-index", 12, "input");
    expect(get("#delay-more").disabled && text("#delay-clock").includes("08:39:00"), "largest delay");
    expect(get("#dispatch-dialog").scrollWidth <= get("#dispatch-dialog").clientWidth + 1, "delay panel width");
    click('#study-menu button[data-panel="2"]');
    click("#sample-access");
    expect(text("#passenger-count") === "17 passengers" && text("#served-count").includes("17 with holds"), "accessible demand");
    expect(get("#dispatch-dialog").scrollWidth <= get("#dispatch-dialog").clientWidth + 1, "passenger panel width");
    click('#study-menu button[data-panel="3"]');
    expect(text("#load-heading").includes("2 runs") && text("#load-list").includes("62 / 55"), "projected loads");
    expect(all("#load-list .over").length === 2, "overloaded runs");
    click("#load-choice button:first-child");
    expect(text("#load-heading").includes("No measured") && all("#load-list .over").length === 0, "base loads");
    expect(get("#dispatch-dialog").scrollWidth <= get("#dispatch-dialog").clientWidth + 1, "capacity panel width");
    click('#study-menu button[data-panel="1"]');
    click("#dispatch-outcomes button:first-child");
    expect(!get("#dispatch-dialog").open && text("#summary").includes("10:23"), "choose signal fault alone");
    click("#dispatch-info");
    click("#dispatch-events li:first-child button");
    expect(get("#board-tab").getAttribute("aria-pressed") === "true", "open held departure");
    expect(text("#steps .board-row[open]").includes("Held 2 min 30 s for passengers from R0800"), "hold reason in board");
    click("#dispatch-info");
    click('#study-menu button[data-panel="3"]');
    click("#load-list li:nth-child(2) button");
    expect(text("#steps .board-row[open]").includes("08:51:30"), "peak load links to the island bus");
    click("#dispatch-info");
    click('#study-menu button[data-panel="2"]');
    click("#sample-groups details:nth-child(8) summary");
    all("#sample-groups details[open] .group-journey").at(-1).click();
    expect(text("#summary").includes("09:03") && get("#time").value === "08:35:10" && get("#time").validity.valid, "exact group ready time");
    fits("group arrival");
    click("#dispatch-info");
    click('#study-menu button[data-panel="2"]');
    click("#sample-groups summary");
    click("#sample-groups details[open] .group-journey");
    expect(text("#summary").includes("08:59:30") && get("#access").checked, "step-free group restore");
    click("#dispatch-info");
    click("#dispatch-close");
    expect(!get("#dispatch-dialog").open, "close holds");
    click("#reset");
    click("#cases button:nth-child(4)");
    expect(text("#summary").includes("No trip") && get("#player").hidden, "storm");
    click("#summary button");
    expect(text("#summary").includes("08:58") && !get("#player").hidden, "restore service");
    click("#reset");
    station("PIER").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(get("#board-tab").getAttribute("aria-pressed") === "true", "map opens board");
    expect(text("#steps").includes("08:33") && text("#steps").includes("09:00"), "pier departures");
    click("#cases button:nth-child(2)");
    expect(!text("#steps").includes("09:00"), "cancellation absent from board");
    station("RID").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    click("#steps .board-row summary");
    expect(text("#steps .board-row[open]").includes("Mill Lane skipped"), "removed stop on delayed service");
    expect(text("#steps .board-row[open]").includes("08:20 to 08:22"), "actual dwell on delayed service");
    station("JR").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(text("#steps").includes("08:22") && text("#steps").includes("3 min late"), "keyboard stop and prediction");
    fits("departures");
    click("#pick-from");
    expect(get("#from").selectedOptions[0].text.includes("Junction Rail"), "set origin from departure board");
    click("#reset");
    set("#time", "09:00");
    set("#mode", "arrive");
    expect(text("#summary").includes("08:00 – 08:58") && text("#compare-heading") === "Compare departures", "arrive by");
    click("#miss");
    click("#backups button:nth-child(2)");
    expect(text("#case-detail").includes("26 min after the deadline"), "arrival deadline overrun");
    click("#swap");
    expect(get("#to").selectedOptions[0].text === "Ridge Gardens", "reverse endpoints");
    click("#reset");
    select("#to", "Bracken Junction Bus");
    expect(text("#steps").includes("Dock Rail"), "earliest arrival by rail");
    set("#sort", "walk");
    expect(text("#steps").includes("Dock Street") && !text("#summary").includes("walk"), "least walking by bus");
    select("#to", "Bracken Ferry, Pier 3");
    select("#from", "Dock Rail");
    click("#access");
    expect(get("#miss").hidden, "no recovery analysis for direct walks");
    expect(text("#count") === "1 of 1" && text("#summary").includes("08:00:30"), "continuous walk only");
    const final = get(".trip-step:last-child time").getBoundingClientRect();
    expect(final.right < get(".trip-step:last-child .node").getBoundingClientRect().left, "precise times clear the stop marker");
    fits("walk");
    select("#to", "Dock Rail");
    expect(text("#summary").includes("Already there"), "same endpoint");
    set("#time", "06:00");
    expect(!get("#time-error").hidden && text("#time-error").includes("07:00"), "out-of-range time");
    click("#reset");
    click("#plus");
    expect(get("#map").classList.contains("zoomed") && !get("#minus").disabled, "zoom in");
    click("#fit");
    expect(!get("#map").classList.contains("zoomed") && get("#minus").disabled, "reset zoom");
    click("#reset");
    set("#day", "2026-12-26");
    expect(text("#date") === "Sat 26 Dec 2026" && all("#cases button").length === 3, "another day keeps the closures only");
    expect(new URLSearchParams(location.hash.slice(1)).get("day") === "20261226", "link stores the day");
    expect(text("#count").includes(" of ") && text("#steps").includes("Glass Island"), "saturday journey");
    fits("another day");
    set("#day", "2026-12-21");
    expect(text("#date") === "Mon 21 Dec 2026" && all("#cases button").length === 5 && text("#summary").includes("08:00 – 08:58"), "back to the first day");
    click("#reset");
    const source = atlas;
    const scenario = source.layers.findIndex(layer => layer.study);
    const study = source.layers[scenario].study;
    const cases = [source.layers[scenario].reference_layer, scenario];
    click("#cases button:nth-child(" + (scenario + 1) + ")");
    for (const [i, group] of study.groups.entries()) {
      for (const [side, arrival] of [group.before, group.after].entries()) {
        if (!arrival) continue;
        click("#dispatch-info");
        click('#study-menu button[data-panel="2"]');
        const details = all("#sample-groups details")[i];
        details.querySelector("summary").click();
        const option = side === 1 && group.before ? 1 : 0;
        details.querySelectorAll(".group-journey")[option].click();
        const expected = arrival.slice(11, arrival.endsWith(":00") ? 16 : 19);
        const label = group.group_id + " / " + source.layers[cases[side]].name;
        expect(text(".trip-step:last-child time") === expected && get("#access").checked === group.step_free, label);
        expect(all("#cases button")[cases[side]].getAttribute("aria-pressed") === "true", label + " scenario");
      }
    }
    if (get("#access").checked) click("#access");
    for (const [side, report] of [study.baseline, study.proposed].entries()) {
      for (const expected of report.loads.peaks) {
        click("#dispatch-info");
        click('#study-menu button[data-panel="3"]');
        all("#load-choice button")[side].click();
        const service = all("#load-list button").find(row =>
          row.querySelector(".peak-service").textContent.endsWith(expected.trip_id) &&
          row.querySelector(".peak-summary").textContent.startsWith(expected.departure.replace(/^(..:..):00$/, "$1")));
        service.click();
        const row = get("#steps .board-row[open]");
        expect(row && source.trips[Number(row.dataset.trip)].id === expected.trip_id &&
          row.dataset.start === expected.start_time && row.dataset.day === expected.service_date, expected.trip_id + " load link");
      }
    }
    click("#dispatch-info");
    click('#study-menu button[data-panel="4"]');
    const risk = source.layers[scenario].stress;
    const displayed = iso => !iso ? "Missed" : iso.slice(11, iso.endsWith(":00") ? 16 : 19);
    for (const [i, group] of risk.groups.entries()) {
      set("#delay-group", i);
      for (const [j, times] of group.arrivals.entries()) {
        set("#delay-index", j, "input");
        const values = all("#delay-arrivals strong").map(node => node.textContent);
        const selected = get('#delay-bars button[aria-pressed="true"]');
        expect(values[0] === displayed(times.before) && values[1] === displayed(times.after) &&
          selected.classList.contains(times.after ? "hit" : "miss"), group.group_id + " sample " + j);
      }
    }
    expect(get("#dispatch-dialog").scrollWidth <= get("#dispatch-dialog").clientWidth + 1, "full delay menu width");
    click("#dispatch-close");
    expect(performance.getEntriesByType("resource").every(entry => !entry.name.startsWith("http")), "no network loads");
  } catch (error) {
    report.error = error.stack || error.message;
  }
  const result = document.createElement("pre");
  result.id = "verification";
  result.textContent = JSON.stringify(report);
  document.head.replaceChildren();
  document.body.replaceChildren(result);
}

const [file = "build/bracken.html", browser = process.env.CHROMIUM ?? "chromium"] = process.argv.slice(2);
const page = readFileSync(file, "utf8");
if (/<script src=|<link /.test(page)) throw new Error(file + " loads something from outside");
const folder = mkdtempSync(join(tmpdir(), "nightjar-"));
try {
  const probed = join(folder, "guide.html");
  writeFileSync(probed, page.replace("</body>", () => "<script>(" + probe + ")()</script></body>"));
  for (const size of ["1366,850", "920,740", "390,844", "320,680"]) {
    const run = spawnSync(browser, [
      "--headless=new", "--disable-gpu", "--disable-extensions", "--disable-background-networking", "--no-first-run",
      "--virtual-time-budget=30000", "--window-size=" + size, "--user-data-dir=" + join(folder, "profile"), "--dump-dom", pathToFileURL(probed).href,
    ], { encoding: "utf8", timeout: 90000, maxBuffer: 64 << 20 });
    const found = /<pre id="verification">(.*?)<\/pre>/s.exec(run.stdout ?? "");
    if (!found) throw new Error("no result at " + size + "\n" + (run.stderr ?? run.error).slice(-1500));
    const report = JSON.parse(found[1].replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
    if (report.error) throw new Error(size + ": " + report.error);
    console.log(size.replace(",", " x ") + ": " + report.checks + " checks passed");
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

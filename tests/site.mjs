import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const [root = "build/site", browser = process.env.CHROMIUM ?? "chromium"] = process.argv.slice(2);
const prefix = "/blood-nightjar/";
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".json": "application/json" };
const strays = [];
const server = createServer((request, reply) => {
  const path = join(root, request.url.replace(prefix, "/").replace(/\/$/, "/index.html"));
  if (!request.url.startsWith(prefix) || !existsSync(path)) {
    strays.push(request.url);
    return reply.writeHead(404).end();
  }
  reply.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(readFileSync(path));
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const home = "http://127.0.0.1:" + server.address().port + prefix;

function zip(folder, change = (name, text) => text) {
  const files = [], directory = [];
  let at = 0;
  for (const name of readdirSync(folder)) {
    const bytes = Buffer.from(change(name, readFileSync(join(folder, name), "utf8")));
    const packed = deflateRawSync(bytes);
    const facts = Buffer.alloc(26);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(8, 4);
    facts.writeUInt32LE(crc32(bytes), 10);
    facts.writeUInt32LE(packed.length, 14);
    facts.writeUInt32LE(bytes.length, 18);
    facts.writeUInt16LE(name.length, 22);
    const where = Buffer.alloc(14);
    where.writeUInt32LE(at, 10);
    files.push(Buffer.from("PK\x03\x04", "latin1"), facts, Buffer.from(name), packed);
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), facts, where, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...files, list, Buffer.from("PK\x05\x06", "latin1"), end]);
}

const folder = mkdtempSync(join(tmpdir(), "nightjar-"));
const program = spawn(browser, ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + join(folder, "profile"), "--no-first-run", "--disable-extensions", "about:blank"],
  { stdio: ["ignore", "ignore", "pipe"] });
let checks = 0;
try {
  const port = await new Promise((done, fail) => {
    let text = "";
    program.on("error", fail);
    program.stderr.on("data", part => {
      text += part;
      const found = text.match(/ws:\/\/[^:]+:(\d+)/);
      if (found) done(found[1]);
    });
  });
  const [tab] = (await (await fetch("http://127.0.0.1:" + port + "/json")).json()).filter(item => item.type === "page");
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(done => { socket.onopen = done; });
  const waiting = new Map();
  let calls = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === "Runtime.exceptionThrown") strays.push(params.exceptionDetails.exception?.description);
    if (method === "Network.requestWillBeSent" && !/^(data|blob):/.test(params.request.url) && !params.request.url.startsWith(home)) strays.push(params.request.url);
    if (id) waiting.get(id)(error ? { error } : result);
  };
  const call = async (method, params = {}) => {
    const result = await new Promise(done => { waiting.set(++calls, done); socket.send(JSON.stringify({ id: calls, method, params })); });
    if (result.error) throw new Error(method + ": " + result.error.message);
    return result;
  };
  const run = async expression => {
    const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    return result.value;
  };
  const until = async (condition, what) => {
    for (let i = 0; i < 400; i++) {
      if (await run(condition).catch(() => false)) { checks++; return; }
      await new Promise(done => setTimeout(done, 25));
    }
    throw new Error("not seen: " + what);
  };
  const says = (place, text) => until("document.querySelector(" + JSON.stringify(place) + ").textContent.includes(" + JSON.stringify(text) + ")", place + " with " + text);
  const set = (id, value, type = "change") => run("{ const field = document.getElementById(" + JSON.stringify(id) + "); field.value = " + JSON.stringify(value) + "; field.dispatchEvent(new Event('" + type + "')); } 0");
  const press = place => run("document.querySelector(" + JSON.stringify(place) + ").click()");
  const fits = async width => {
    if (await run("document.documentElement.scrollWidth > innerWidth")) throw new Error("the page is wider than " + width);
    checks++;
  };
  for (const domain of ["Page", "Runtime", "Network", "DOM"]) await call(domain + ".enable");
  for (const width of [1280, 768, 390, 360]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
    await call("Page.navigate", { url: home });
    await says("#headline", "08:00 to 08:58");
    await until("document.querySelectorAll('#strings .trip .line').length === 3", "three rides in the diagram");
    await fits(width);
    await press("#cases button:nth-child(2)");
    await says("#headline", "08:01 to 10:23");
    await press("#cases button:nth-child(5)");
    await says("#headline", "No way there");
    await press("#again");
    await says("#headline", "08:00 to 08:58");
    await press("#swap");
    await says("#headline", "Nothing leaves from Lantern Park");
    await press("#headline button");
    await says("#headline", "08:10 to 09:02");
    await press("#again");
    await press(".margin button");
    await says("#strings .other .arrival", "09:26");
    await set("to", "HOS");
    await says("#headline", "08:00 to 08:41");
    await run("document.querySelector('[data-stop=ISL]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
    await says("#headline", "08:00 to 08:47");
    await run("{ const time = document.querySelector('.leave input'); time.value = 30000; time.dispatchEvent(new Event('input')); } 0");
    await says("#headline", "09:00 to 09:49");
    await call("Page.navigate", { url: home + "open/" });
    await says("#headline", "08:00 to 08:58");
    await fits(width);
    for (const [name, content, place, text] of [
      ["bay.zip", zip("examples/bracken", (table, rows) => table === "routes.txt" ? rows.replace(",4\n", ",1000\n") : rows), "#about", "bay.zip: 26 trips on 5 routes"],
      ["steps.zip", zip("examples/bracken", (table, rows) => table === "pathways.txt" ? rows.replace(",120\n", ",\n") : rows), "#about button", "Open it without pathways.txt"],
      ["<img src=file onerror=stop()>.zip", zip("examples/bracken", (table, rows) => rows.replaceAll("Ridge Gardens", "<img src=stop onerror=stop()>").replaceAll("Dock Rail", "<img src=trip onerror=stop()>")), "#trip", "<img src=stop onerror=stop()>"],
      ["notes.zip", Buffer.from("not a timetable"), "#about", "notes.zip is not a ZIP file"],
    ]) {
      writeFileSync(join(folder, name), content);
      const { root: { nodeId } } = await call("DOM.getDocument");
      const field = await call("DOM.querySelector", { nodeId, selector: "#files" });
      await call("DOM.setFileInputFiles", { nodeId: field.nodeId, files: [resolve(folder, name)] });
      await says(place, text);
    }
    await set("to", "north hosp");
    await says("#headline", "08:00 to 08:41");
    await call("Page.navigate", { url: home + "guide/" });
    await says("#summary", "08:00 – 08:58");
    await fits(width);
  }
  if (strays.length) throw new Error("unexpected: " + strays.join("\n"));
  console.log(checks + " checks passed");
  socket.close();
} finally {
  program.kill();
  server.close();
  await new Promise(done => setTimeout(done, 300));
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}

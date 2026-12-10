/*
 * Acceptance checks for FIXES.md, run in the dev build after the boards are imported:
 *   const { importBoards, run } = await import("/test/diagrams/acceptance.js"); await importBoards();
 *   await run({ baseline: true });   // before
 *   const { run } = await import("/test/diagrams/acceptance.js"); await run();                     // after (compares R1)
 */
const ARROW_LENGTH = 14;
/** Boards whose items were redrawn for the limits (ink diamonds became diamond shapes), so R1 has nothing to compare. */
const REDRAWN = ["07-bpmn-pizza", "11-chen-er-1976"];
const FILES = ["01-tcp-state-machine", "02-dfa-div3", "03-java-collections", "04-gof-composite-observer", "05-oauth2-auth-code", "06-tls13-handshake", "07-bpmn-pizza", "08-us-government", "09-git-flow", "10-koenigsberg-bridges", "11-chen-er-1976", "12-data-science-venn", "13-osi-tcpip", "14-feynman", "15-petri-dining-philosophers", "16-periodic-table", "17-ishikawa", "18-unix-history", "19-kubernetes-components", "20-c4-internet-banking", "21-atm-use-cases", "22-darwin-i-think", "23-tcp-header", "24-solar-system-to-scale", "25-un-six-languages", "26-wheatstone-bridge", "27-bitcoin-whitepaper", "28-taxonomy-nested-frames", "29-hasse-diagrams"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const contains = (o, i) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const firstStrong = (s) => (/[֐-ࣿ]|[A-Za-zЀ-ӿ一-鿿]/.exec(s)?.[0] ?? "");
const rtl = (c) => /[֐-ࣿ]/.test(c);

async function open(name) {
  const select = document.querySelector("select");
  const option = [...select.options].find((o) => o.text === name);
  if (!option) throw new Error(`board not imported: ${name}`);
  select.value = option.value;
  select.dispatchEvent(new Event("change"));
  for (let i = 0; i < 100; i++) {
    await sleep(50);
    if (document.querySelector(`input[aria-label="Rename board"], #board-name`)?.value === name || [...document.querySelectorAll("g.item")].length) break;
  }
  await sleep(400);
  document.querySelector('[data-action="fit"]').click();
  await frame();
  await sleep(150);
}

async function exportSvgText() {
  const original = URL.createObjectURL;
  let blob;
  URL.createObjectURL = (b) => ((blob = b), "blob:none");
  try {
    document.querySelector('[data-action="export-svg"]').click();
    await sleep(100);
  } finally {
    URL.createObjectURL = original;
  }
  return blob ? blob.text() : undefined;
}

/** The arrowheads of a connector as [tip, base, base] triples, from the new path or the old polygon. */
function arrowHeads(g) {
  const path = g.querySelector(".connector-arrows");
  if (path) return (path.getAttribute("d") ?? "").split("M").filter(Boolean).map((part) => part.replace("Z", "").split("L").map((p) => p.trim().split(/[ ,]+/).map(Number)));
  const polygon = g.querySelector("polygon");
  return polygon ? [polygon.getAttribute("points").split(" ").map((p) => p.split(",").map(Number))] : [];
}

/** Checks for the limits that are about item looks: diamonds (L3), see-through fills (L4), monospace (L5). */
function checkLooks(board, name) {
  const fails = [];
  for (const item of board.items) {
    const g = document.querySelector(`g[data-id="${item.id}"]`);
    if (!g) continue;
    if (item.kind === "shape" && item.shape === "diamond" && !g.querySelector("polygon.shape-body")) fails.push(`AC-L3 ${item.id}: diamond drawn without a diamond outline`);
    if (item.kind === "shape" && item.fillOpacity !== undefined && g.querySelector(".shape-body")?.getAttribute("fill-opacity") !== String(item.fillOpacity))
      fails.push(`AC-L4 ${item.id}: fill-opacity not drawn`);
    if (item.font === "mono") {
      const label = g.querySelector(".label");
      const probe = document.createElement("span");
      probe.style.font = getComputedStyle(label).font;
      probe.style.whiteSpace = "pre";
      document.body.append(probe);
      const width = (text) => ((probe.textContent = text), probe.getBoundingClientRect().width);
      const [narrow, wide] = [width("iiiiiiiiii"), width("MMMMMMMMMM")];
      probe.remove();
      if (Math.abs(narrow - wide) > 0.5) fails.push(`AC-L5 ${item.id}: not monospace (i×10 ${narrow.toFixed(1)} vs M×10 ${wide.toFixed(1)})`);
    }
  }
  const expect = { "12-data-science-venn": (b) => b.items.some((i) => i.fillOpacity), "06-tls13-handshake": (b) => b.items.some((i) => i.font === "mono"), "07-bpmn-pizza": (b) => b.items.some((i) => i.shape === "diamond"), "11-chen-er-1976": (b) => b.items.some((i) => i.shape === "diamond"), "10-koenigsberg-bridges": (b) => b.items.some((i) => i.ends === "none") };
  if (expect[name] && !expect[name](board)) fails.push(`AC-L ${name}: board does not use the new option yet`);
  return fails;
}

function checkBoard(board, baseline) {
  const fails = [];
  const byId = new Map(board.items.map((i) => [i.id, i]));
  const connectors = board.items.filter((i) => i.kind === "connector");
  const paths = {};
  const groups = new Map();
  for (const c of connectors) {
    const key = [c.from, c.to].sort().join("|");
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  for (const c of connectors) {
    const g = document.querySelector(`g.connector[data-id="${c.id}"]`);
    if (!g) continue;
    const line = g.querySelector(".connector-line");
    const length = line.getTotalLength();
    const d = line.getAttribute("d");
    paths[c.id] = { d, length };
    const from = byId.get(c.from);
    const to = byId.get(c.to);
    const heads = arrowHeads(g);
    const arrow = Math.max(0, ...heads.map(([tip, b1, b2]) => Math.hypot(tip[0] - (b1[0] + b2[0]) / 2, tip[1] - (b1[1] + b2[1]) / 2)));
    const wanted = { none: 0, both: 2 }[c.ends] ?? 1;
    if (heads.length !== wanted) fails.push(`AC-L1 ${c.id}: ${heads.length} arrowheads, expected ${wanted} (ends ${c.ends ?? "end"})`);
    const curved = (item) => item.kind === "shape" && item.shape !== "rect";
    if ((c.route ?? "straight") === "straight" && c.from !== c.to && groups.get([c.from, c.to].sort().join("|")).length === 1) {
      const pts = [line.getPointAtLength(0), line.getPointAtLength(length)];
      for (const [item, p] of [[from, pts[0]], [to, pts[1]]]) {
        if (!curved(item) || contains(from, to) || contains(to, from)) continue;
        const u = Math.abs((p.x - item.x - item.w / 2) / (item.w / 2));
        const v = Math.abs((p.y - item.y - item.h / 2) / (item.h / 2));
        const off = item.shape === "ellipse" ? Math.abs(Math.hypot(u, v) - 1) * Math.min(item.w, item.h) / 2 : Math.abs(u + v - 1) * Math.min(item.w, item.h) / 2;
        if (off > 1) fails.push(`AC-L2 ${c.id}: end ${off.toFixed(1)} px off the ${item.shape} ${item.id}`);
      }
    }
    if (c.from === c.to) {
      const label = g.querySelector("foreignObject");
      const center = { x: +label.getAttribute("x") + 100, y: +label.getAttribute("y") + 30 };
      const inside = center.x > from.x && center.x < from.x + from.w && center.y > from.y && center.y < from.y + from.h;
      if (length < 4 * ARROW_LENGTH || inside) fails.push(`AC1 ${c.id}: self-loop length ${length.toFixed(1)}, label ${inside ? "inside" : "outside"} the item`);
    } else if (!contains(from, to) && !contains(to, from) && length < ARROW_LENGTH) {
      fails.push(`AC2 ${c.id}: drawn length ${length.toFixed(1)} < ${ARROW_LENGTH}`);
    }
    if (arrow > length + 0.5) fails.push(`AC3 ${c.id}: arrowhead ${arrow.toFixed(1)} > path ${length.toFixed(1)}`);
    const exempt = c.ends === "both" || ((c.route ?? "straight") === "straight" && (curved(from) || curved(to)));
    if (!exempt && baseline?.[c.id] && baseline[c.id].length >= ARROW_LENGTH && groups.get([c.from, c.to].sort().join("|")).length === 1 && c.from !== c.to && baseline[c.id].d !== d)
      fails.push(`R1 ${c.id}: path changed ${baseline[c.id].d.slice(0, 60)} → ${d.slice(0, 60)}`);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const mids = group.map((c) => {
      const line = document.querySelector(`g.connector[data-id="${c.id}"] .connector-line`);
      return line.getPointAtLength(line.getTotalLength() / 2);
    });
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        const gap = Math.hypot(mids[i].x - mids[j].x, mids[i].y - mids[j].y);
        if (gap < 10) fails.push(`AC4 ${group[i].id} & ${group[j].id}: midpoints ${gap.toFixed(1)} px apart`);
        const [a, b] = [group[i], group[j]].map((c) => document.querySelector(`g.connector[data-id="${c.id}"] .connector-label`));
        if (a.textContent && b.textContent && overlap(a.getBoundingClientRect(), b.getBoundingClientRect())) fails.push(`AC4 ${group[i].id} & ${group[j].id}: labels overlap`);
      }
  }
  for (const item of board.items) {
    if ((item.kind === "sticky" || item.kind === "shape") && Math.min(item.w, item.h) >= 24) {
      const label = document.querySelector(`g[data-id="${item.id}"] .label`);
      if (label && (label.scrollHeight > label.clientHeight + 1 || label.scrollWidth > label.clientWidth + 1))
        fails.push(`AC5 ${item.id}: "${item.text.slice(0, 20)}" clipped (${label.scrollWidth}×${label.scrollHeight} in ${label.clientWidth}×${label.clientHeight})`);
    }
    if (item.kind === "ink") {
      const svg = document.querySelector(`g[data-id="${item.id}"] svg`);
      const sizes = svg ? [svg.getAttribute("width"), svg.getAttribute("height"), ...svg.getAttribute("viewBox").split(" ").slice(2)].map(Number) : [0];
      if (sizes.some((n) => !(n > 0))) fails.push(`AC6 ${item.id}: ink viewport has no extent (${svg?.getAttribute("viewBox")}), so nothing renders`);
    }
  }
  for (const label of document.querySelectorAll("g.item .label")) {
    const c = firstStrong(label.textContent);
    if (!c) continue;
    const dir = getComputedStyle(label).direction;
    if ((rtl(c) ? "rtl" : "ltr") !== dir) fails.push(`AC10 ${label.closest("g.item").dataset.id}: "${label.textContent.slice(0, 20)}" is ${dir}`);
  }
  const view = document.querySelector("svg.canvas").getBoundingClientRect();
  const visible = [...document.querySelectorAll("g.item:not(.connector)")].some((g) => overlap(g.getBoundingClientRect(), view));
  if (!visible) fails.push("AC7 fit shows no item");
  return { fails, paths };
}

function checkExport(svg) {
  const fails = [];
  const [x, y, w, h] = /viewBox="([^"]+)"/.exec(svg)[1].split(" ").map(Number);
  const view = { x, y, w, h };
  for (const g of document.querySelectorAll("g.connector")) {
    const b = g.querySelector(".connector-line").getBBox();
    const boxes = [{ x: b.x, y: b.y, w: b.width, h: b.height }];
    const label = g.querySelector(".connector-label");
    if (label.textContent) {
      const fo = g.querySelector("foreignObject");
      const cx = +fo.getAttribute("x") + 100;
      const cy = +fo.getAttribute("y") + 30;
      boxes.push({ x: cx - label.offsetWidth / 2, y: cy - label.offsetHeight / 2, w: label.offsetWidth, h: label.offsetHeight });
    }
    for (const box of boxes) if (!contains(view, box)) fails.push(`AC8 ${g.dataset.id}: ${box === boxes[0] ? "path" : "label"} outside the exported SVG`);
  }
  return fails;
}

async function checkRasterExport() {
  const original = URL.createObjectURL;
  let downloaded = false;
  URL.createObjectURL = () => ((downloaded = true), "blob:none");
  try {
    document.querySelector('[data-action="export-png"]').click();
    await sleep(3000);
  } finally {
    URL.createObjectURL = original;
  }
  return downloaded ? ["AC7 solar system: raster export downloaded a sliver instead of failing"] : [];
}

export async function run({ baseline = false } = {}) {
  window.acceptanceDone = false;
  const before = baseline ? undefined : JSON.parse(localStorage.getItem("acceptance-baseline") ?? "null");
  const record = {};
  const report = {};
  for (const file of FILES) {
    const board = await (await fetch(`/test/diagrams/boards/${file}.tafel.json`)).json();
    await open(board.name);
    const { fails, paths } = checkBoard(board, REDRAWN.includes(file) ? undefined : before?.[file]);
    fails.push(...checkLooks(board, file));
    record[file] = paths;
    const svg = await exportSvgText();
    if (svg) fails.push(...checkExport(svg));
    if (file === "24-solar-system-to-scale") fails.push(...(await checkRasterExport()));
    report[file] = fails;
  }
  window.acceptanceDone = true;
  if (baseline) localStorage.setItem("acceptance-baseline", JSON.stringify(record));
  const all = Object.values(report).flat();
  const byCriterion = {};
  for (const f of all) byCriterion[f.split(" ")[0]] = (byCriterion[f.split(" ")[0]] ?? 0) + 1;
  window.acceptanceReport = report;
  return { failures: all.length, byCriterion, report: Object.fromEntries(Object.entries(report).filter(([, f]) => f.length)) };
}

/** Imports every board through the Import button's file input (into this origin's IndexedDB). */
export async function importBoards() {
  const transfer = new DataTransfer();
  for (const file of FILES) transfer.items.add(new File([await (await fetch(`/test/diagrams/boards/${file}.tafel.json`)).text()], `${file}.tafel.json`, { type: "application/json" }));
  const input = document.querySelector("#import-input");
  input.files = transfer.files;
  input.dispatchEvent(new Event("change"));
  await sleep(6000);
  return document.querySelector("select").options.length;
}

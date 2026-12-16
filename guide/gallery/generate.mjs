import { seeded } from "../../test/diagrams/lib.mjs";
import { Board, GREY, INK, turn, writeBoards } from "./board.mjs";
import { ICONS } from "./icons.mjs";

const boards = [];
const add = (slug, name) => {
  const board = new Board(slug, name);
  boards.push(board);
  return board;
};

/** Southwest's napkin: handwriting and a pen on one turned shape, nothing else. */
function texasNapkin() {
  const b = add("texas-napkin", "An airline on a napkin");
  const middle = [450, 400];
  const tilt = -4;
  const on = (x, y) => turn([x, y], tilt, middle);
  const line = (from, to, bend) => b.pen([on(...from), on((from[0] + to[0]) / 2 + bend, (from[1] + to[1]) / 2 + bend / 2), on(...to)], { color: "#1565c0" });
  const write = (x, y, w, h, text, size) => {
    const [cx, cy] = on(x + w / 2, y + h / 2);
    b.text(cx - w / 2, cy - h / 2, w, h, text, { font: "hand", size, color: "#1565c0", angle: tilt });
  };
  b.heading(60, -60, 1000, "As the story goes, two men sketched Southwest Airlines in a San Antonio bar: three cities, three lines.");
  b.shape(60, 70, 780, 660, "", { angle: tilt, lineColor: "#cfd8dc", lineWidth: 2 });
  line([500, 220], [660, 590], 8);
  line([655, 596], [235, 560], -7);
  line([232, 552], [494, 222], 6);
  write(440, 140, 180, 60, "Dallas", 44);
  write(590, 610, 200, 60, "Houston", 44);
  write(110, 580, 270, 60, "San Antonio", 44);
}

/** The repair flowchart: two questions, three answers. */
function doesItMove() {
  const b = add("does-it-move", "Does it move?");
  b.heading(0, -150, 900, "How to fix anything. An old engineers' joke, author unknown.");
  const ask = (x, y, text) => b.shape(x, y, 260, 150, text, { shape: "diamond", color: "#fff9c4", size: 24 });
  const answer = (x, text, color) => b.shape(x, 500, 260, 100, text, { color, size: 28 });
  const moves = ask(400, 0, "Does it\nmove?");
  const left = ask(0, 230, "Should\nit?");
  const right = ask(800, 230, "Should\nit?");
  const tape = answer(0, "Duct tape", "#cfd8dc");
  const fine = answer(400, "No problem", "#a5d6a7");
  const spray = answer(800, "WD-40", "#90caf9");
  const go = (from, to, label) => b.link(from, to, { label });
  go(moves, left, "yes");
  go(moves, right, "no");
  go(left, tape, "no");
  go(left, fine, "yes");
  go(right, spray, "yes");
  go(right, fine, "no");
}

/** Venn diagram: see-through fills with thick outlines. */
function canYouHearMe() {
  const b = add("can-you-hear-me", "Can you hear me?");
  b.heading(-470, 60, 420, "What toddlers, cats and\nvideo calls have in common.", { gap: 70 });
  const size = 500;
  const circle = (x, y, color, lineColor) => b.shape(x, y, size, size, "", { shape: "ellipse", color, lineColor, lineWidth: 5, fillOpacity: 0.5 });
  circle(0, 0, "#f48fb1", "#c2185b");
  circle(310, 0, "#90caf9", "#1565c0");
  circle(155, 268, "#fff176", "#f9a825");
  const say = (x, y, w, text, o = {}) => b.text(x, y, w, 80, text, { size: 22, ...o });
  say(52, 190, 180, "**Toddlers**", { size: 32 });
  say(650, 190, 120, "**Cats**", { size: 32 });
  say(318, 630, 220, "**Video calls**", { size: 32 });
  say(347, 120, 130, "What's in\nyour mouth?");
  say(196, 400, 110, "Wave\nbye-bye!");
  say(518, 400, 125, "Get off the\nkeyboard!");
  say(341, 300, 150, "**Can you\nhear me?**", { size: 28 });
}

/** Mind map: rounded lines without arrowheads, icons, finished things struck through. */
function moving() {
  const b = add("moving", "We're moving!");
  b.heading(-810, -500, 600, "A mind map. What is done is struck through.");
  const center = b.shape(-150, -70, 300, 140, "**We're moving!**", { shape: "ellipse", color: "#fff176", size: 30, lineWidth: 4, lineColor: "#f9a825" });
  const branch = (side, row, icon, name, color, line, leaves) => {
    const w = 220;
    const x = side > 0 ? 250 : -250 - w;
    const y = row * 270;
    const id = b.shape(x, y - 36, w, 72, `**${name}**`, { color, lineColor: line, lineWidth: 2, size: 24 });
    b.icon(x + w / 2 - 22, y - 86, 44, ICONS[icon], line);
    b.link(center, id, { route: "rounded", ends: "none", color: line });
    leaves.forEach((leaf, i) => {
      const leafX = side > 0 ? x + w + 90 : x - 90 - 250;
      const leafId = b.shape(leafX, y - 25 + (i - (leaves.length - 1) / 2) * 68, 250, 50, leaf, { color: "#ffffff", lineColor: line, lineWidth: 1.5, size: 20 });
      b.link(id, leafId, { route: "rounded", ends: "none", color: line });
    });
  };
  branch(-1, -1, "key", "Old apartment", "#ffccbc", "#d84315", ["~~Give notice~~", "~~Paint the walls~~", "Find all the keys"]);
  branch(-1, 0, "box", "Boxes", "#ffe0b2", "#ef6c00", ["~~Books~~", "Kitchen", "“Misc” 1 to 14"]);
  branch(-1, 1, "paper", "Paperwork", "#e1bee7", "#7b1fa2", ["~~New address~~", "Internet", "Insurance"]);
  branch(1, -1, "van", "Moving day", "#bbdefb", "#1565c0", ["~~Rent a van~~", "Ask strong friends", "Pizza for everyone"]);
  branch(1, 0, "house", "New home", "#c8e6c9", "#2e7d32", ["Measure the sofa", "Measure the door", "Coffee machine first"]);
  branch(1, 1, "heart", "Goodbyes", "#f8bbd0", "#c2185b", ["Farewell party", "Return Tom's drill", "Water the plants"]);
}

/** Water cycle: a picture made of shapes and pen strokes, with turned labels. */
function waterCycle() {
  const b = add("water-cycle", "The water cycle");
  b.heading(330, -160, 900, "The same water, over and over. A classic from every science class.");
  const blue = "#1565c0";
  b.shape(30, -170, 190, 190, "Sun", { shape: "star", color: "#ffd54f", lineColor: "#f9a825", lineWidth: 3, size: 24 });
  const slope = 41;
  b.shape(640, 250, 760, 330, "", { shape: "triangle", color: "#bdbdbd", lineWidth: 0 });
  b.shape(928, 250, 184, 80, "", { shape: "triangle", color: "#ffffff", lineWidth: 0 });
  b.shape(580, 575, 860, 165, "", { color: "#aed581", lineWidth: 0 });
  const sea = b.shape(0, 600, 620, 140, "**Sea**", { color: "#64b5f6", lineWidth: 0, size: 28 });
  const vapor = b.shape(150, 130, 320, 170, "**Condensation**", { shape: "cloud", color: "#ffffff", lineColor: "#90a4ae", size: 22 });
  const rain = b.shape(850, -60, 340, 180, "**Precipitation**", { shape: "cloud", color: "#cfd8dc", lineColor: "#607d8b", size: 22 });
  b.link(sea, vapor, { label: "**Evaporation**", color: "#e53935" });
  b.link(vapor, rain, { route: "rounded", label: "Wind carries the clouds", color: "#607d8b" });
  for (let i = 0; i < 7; i++) b.pen([[900 + i * 38, 134 + (i % 2) * 14], [888 + i * 38, 176 + (i % 2) * 14]], { color: "#1e88e5" });
  const down = [[960, 318], [925, 342], [900, 372], [862, 396], [830, 430], [786, 462], [752, 502], [706, 534], [660, 590], [600, 622]];
  b.pen(down, { color: "#1e88e5", width: 7 });
  b.text(690, 372, 160, 40, "**Runoff**", { size: 26, color: blue, angle: -slope });
  b.pen([[1180, 420], [1172, 480], [1180, 540], [1168, 612]], { color: blue });
  b.pen([[1152, 592], [1168, 613]], { color: blue });
  b.pen([[1186, 596], [1168, 613]], { color: blue });
  b.text(1050, 480, 120, 40, "**Seepage**", { size: 24, color: blue });
  b.pen([[1140, 690], [1000, 700], [860, 688], [740, 696], [634, 680]], { color: blue });
  b.pen([[656, 664], [633, 680]], { color: blue });
  b.pen([[654, 700], [633, 680]], { color: blue });
  b.text(800, 640, 220, 40, "**Groundwater**", { size: 24, color: blue, angle: 2 });
}

/** Seating plan: tables and names turned to where people sit. */
function seatingPlan() {
  const b = add("seating-plan", "Anna and Ben's wedding");
  b.heading(0, -170, 900, "Seating plan, version 7. Nobody move.", { font: "serif" });
  b.frame(0, 0, 1400, 820, "The old barn", { color: "#fffdf7", lineColor: "#8d6e63", lineWidth: 6 });
  const upright = (angle) => {
    const a = ((angle % 360) + 360) % 360;
    return a > 90 && a < 270 ? a - 180 : a;
  };
  const seat = (cx, cy, name, angle, o = {}) => b.shape(cx - 42, cy - 19, 84, 38, name, { color: "#ffffff", size: 18, angle: upright(angle), ...o });
  const round = (cx, cy, label, color, names) => {
    const group = `table-${label}`;
    b.shape(cx - 66, cy - 66, 132, 132, `**${label}**`, { shape: "ellipse", color, size: 30, group });
    names.forEach((name, i) => {
      const a = (i * 360) / names.length;
      const [x, y] = turn([cx, cy - 92], a, [cx, cy]);
      seat(x, y, name, a, { group });
    });
  };
  const square = (cx, cy, label, color, names) => {
    const group = `table-${label}`;
    b.shape(cx - 60, cy - 60, 120, 120, `**${label}**`, { color, size: 30, angle: 45, group });
    names.forEach((name, i) => {
      const a = 45 + i * 90;
      const [x, y] = turn([cx, cy - 86], a, [cx, cy]);
      seat(x, y, name, a, { group });
    });
  };
  b.shape(480, 78, 440, 64, "**Head table**", { color: "#f8bbd0", group: "head" });
  ["Grandma", "**Anna**", "**Ben**", "Grandpa"].forEach((name, i) => seat(535 + i * 110, 54, name, 0, { group: "head", ...(i === 1 || i === 2 ? { color: "#fff176" } : {}) }));
  b.shape(540, 270, 320, 240, "Dance floor", { color: "#f3e5f5", lineColor: "#8e24aa", lineWidth: 4, lineStyle: "dashed", size: 28, font: "serif" });
  round(220, 230, "1", "#c8e6c9", ["Mia", "Paul", "Lena", "Omar", "Ida", "Noah"]);
  round(220, 610, "2", "#bbdefb", ["Ada", "Bob", "Tim", "Zoe", "Max", "Eva"]);
  round(1130, 230, "3", "#ffe0b2", ["Carla", "~~Bob~~", "Finn", "Ruth", "Sam", "Lily"]);
  round(1130, 610, "4", "#d1c4e9", ["Jo", "Emil", "Nora", "Ali", "Kim", "Theo"]);
  square(520, 660, "5", "#b2dfdb", ["Leo", "Marie", "Hugo", "Emma"]);
  square(840, 660, "6", "#ffccbc", ["Yuki", "Jan", "Rosa", "Luis"]);
  b.shape(1215, 194, 280, 70, "**Bar**", { color: "#bcaaa4", size: 28, angle: 90 });
  b.sticky(1440, 330, 210, 190, "Uncle Bob sits as far from the bar as possible!", { font: "hand", size: 26, angle: 6 });
}

/** Darwin's sketch: pen strokes, and his words in handwriting. */
function darwinIThink() {
  const b = add("darwin-i-think", "Darwin's “I think”");
  b.heading(-330, -260, 1000, "Charles Darwin, Notebook B (1837), page 36: his first tree of life, drawn freely after the original.");
  const rand = seeded(1837);
  const brown = "#3e2723";
  const tips = [];
  const grow = (x, y, angle, length, depth) => {
    const x2 = x + Math.cos(angle) * length;
    const y2 = y - Math.sin(angle) * length;
    b.pen([[x, y], [(x + x2) / 2 + (rand() - 0.5) * 16, (y + y2) / 2 + (rand() - 0.5) * 16], [x2, y2]], { color: brown });
    if (depth === 0) {
      tips.push([x2, y2]);
      if (rand() < 0.6) b.pen([[x2 - 11, y2], [x2 + 11, y2 + 1]], { color: brown });
      return;
    }
    const n = 2 + (rand() < 0.3 ? 1 : 0);
    for (let i = 0; i < n; i++) grow(x2, y2, angle + (i - (n - 1) / 2) * 0.55 + (rand() - 0.5) * 0.3, length * (0.62 + rand() * 0.2), depth - 1);
  };
  grow(150, 600, Math.PI / 2 + 0.2, 215, 4);
  const write = (x, y, w, h, text, size) => b.text(x, y, w, h, text, { font: "hand", size, color: brown });
  write(-330, -90, 260, 90, "I think", 64);
  write(165, 580, 40, 50, "1", 36);
  const left = tips.reduce((a, z) => (z[0] < a[0] ? z : a));
  const right = tips.reduce((a, z) => (z[0] > a[0] ? z : a));
  const top = tips.reduce((a, z) => (z[1] < a[1] ? z : a));
  write(left[0] - 44, left[1] - 30, 40, 50, "A", 36);
  write(top[0] - 10, top[1] - 58, 40, 50, "B", 36);
  const third = [...tips].sort((a, z) => a[0] - z[0])[Math.round(tips.length * 0.82)];
  write(third[0] + 14, third[1] - 50, 40, 50, "C", 36);
  write(right[0] + 18, right[1] - 30, 40, 50, "D", 36);
  write(430, 290, 420, 280, "Case must be that one generation then should be as many living as now. To do this & to have many species in same genus (as is) requires extinction.", 26);
}

/** Periodic table: 118 cells whose labels shrink until they fit. */
function periodicTable() {
  const b = add("periodic-table", "Periodic table of the elements");
  b.heading(0, -130, 1400, "IUPAC Periodic Table of the Elements (2022), 118 elements.");
  const names = "H Hydrogen,He Helium,Li Lithium,Be Beryllium,B Boron,C Carbon,N Nitrogen,O Oxygen,F Fluorine,Ne Neon,Na Sodium,Mg Magnesium,Al Aluminium,Si Silicon,P Phosphorus,S Sulfur,Cl Chlorine,Ar Argon,K Potassium,Ca Calcium,Sc Scandium,Ti Titanium,V Vanadium,Cr Chromium,Mn Manganese,Fe Iron,Co Cobalt,Ni Nickel,Cu Copper,Zn Zinc,Ga Gallium,Ge Germanium,As Arsenic,Se Selenium,Br Bromine,Kr Krypton,Rb Rubidium,Sr Strontium,Y Yttrium,Zr Zirconium,Nb Niobium,Mo Molybdenum,Tc Technetium,Ru Ruthenium,Rh Rhodium,Pd Palladium,Ag Silver,Cd Cadmium,In Indium,Sn Tin,Sb Antimony,Te Tellurium,I Iodine,Xe Xenon,Cs Caesium,Ba Barium,La Lanthanum,Ce Cerium,Pr Praseodymium,Nd Neodymium,Pm Promethium,Sm Samarium,Eu Europium,Gd Gadolinium,Tb Terbium,Dy Dysprosium,Ho Holmium,Er Erbium,Tm Thulium,Yb Ytterbium,Lu Lutetium,Hf Hafnium,Ta Tantalum,W Tungsten,Re Rhenium,Os Osmium,Ir Iridium,Pt Platinum,Au Gold,Hg Mercury,Tl Thallium,Pb Lead,Bi Bismuth,Po Polonium,At Astatine,Rn Radon,Fr Francium,Ra Radium,Ac Actinium,Th Thorium,Pa Protactinium,U Uranium,Np Neptunium,Pu Plutonium,Am Americium,Cm Curium,Bk Berkelium,Cf Californium,Es Einsteinium,Fm Fermium,Md Mendelevium,No Nobelium,Lr Lawrencium,Rf Rutherfordium,Db Dubnium,Sg Seaborgium,Bh Bohrium,Hs Hassium,Mt Meitnerium,Ds Darmstadtium,Rg Roentgenium,Cn Copernicium,Nh Nihonium,Fl Flerovium,Mc Moscovium,Lv Livermorium,Ts Tennessine,Og Oganesson".split(",").map((s) => s.split(" "));
  const sets = { alkali: [3, 11, 19, 37, 55, 87], earth: [4, 12, 20, 38, 56, 88], noble: [2, 10, 18, 36, 54, 86, 118], halogen: [9, 17, 35, 53, 85, 117], metalloid: [5, 14, 32, 33, 51, 52], nonmetal: [1, 6, 7, 8, 15, 16, 34] };
  const colors = { alkali: "#ffccbc", earth: "#ffe0b2", noble: "#d1c4e9", halogen: "#b2ebf2", metalloid: "#dcedc8", nonmetal: "#c8e6c9", lanthanide: "#f8bbd0", actinide: "#e1bee7", transition: "#bbdefb", post: "#cfd8dc" };
  const starts = [[3, 2], [11, 3], [19, 4], [37, 5], [55, 6], [87, 7]];
  const cell = (z) => {
    if (z <= 2) return [1, z === 1 ? 1 : 18];
    const [start, period] = starts.filter(([first]) => z >= first).pop();
    const k = z - start;
    if (period <= 3) return [period, k < 2 ? k + 1 : k + 11];
    if (period <= 5 || k < 2) return [period, k + 1];
    return k < 17 ? [period + 3, k + 1] : [period, k - 13];
  };
  names.forEach(([symbol, name], i) => {
    const z = i + 1;
    const [row, column] = cell(z);
    const kind = Object.keys(sets).find((k) => sets[k].includes(z)) ?? (z >= 57 && z <= 71 ? "lanthanide" : z >= 89 && z <= 103 ? "actinide" : column >= 3 && column <= 12 ? "transition" : "post");
    b.shape((column - 1) * 111, (row - 1) * 86 + (row > 7 ? -50 : 0), 106, 80, `${z}\n${symbol}\n${name}`, { color: colors[kind], size: 18 });
  });
}

/** BPMN: pools and lanes as frames, events told apart by their outline as the standard asks. */
function pizzaOrder() {
  const b = add("pizza-order", "Ordering a pizza");
  b.heading(0, -170, 1400, "A BPMN process with two parties. After OMG, “BPMN 2.0 by Example” (2010).");
  const task = (x, y, text) => b.shape(x, y, 170, 84, text, { color: "#fff9c4", size: 20 });
  const gate = (x, y, mark) => b.shape(x, y, 64, 64, mark, { shape: "diamond", color: "#ffffff", size: 20, lineWidth: 2 });
  const EVENTS = { start: { lineWidth: 2, lineColor: "#2e7d32", color: "#c8e6c9" }, wait: { lineWidth: 3, lineColor: "#ef6c00", color: "#ffe0b2" }, end: { lineWidth: 6, lineColor: "#b71c1c", color: "#ffccbc" } };
  const event = (x, y, kind, caption, mark = "") => {
    const id = b.shape(x, y, 48, 48, mark, { shape: "ellipse", size: 18, ...EVENTS[kind] });
    if (caption) b.text(x + 20 - caption.length * 4.2, y - 32, caption.length * 8.4 + 20, 28, caption, { size: 17 });
    return id;
  };
  const flow = (from, to, o = {}) => b.link(from, to, { route: "angled", color: INK, ...o });
  const message = (from, to, label) => b.link(from, to, { route: "angled", color: "#1e88e5", label });

  b.frame(0, 0, 1500, 290, "Customer", { color: "#e3f2fd" });
  const hungry = event(50, 183, "start", "Hungry");
  const order = task(170, 165, "Order a pizza");
  const either = gate(440, 175, "");
  const timer = event(590, 53, "wait", "60 minutes");
  const ask = task(740, 35, "Ask where it is");
  const arrived = event(590, 183, "wait", "Pizza is here");
  const pay = task(960, 165, "Pay");
  const eat = task(1190, 165, "Eat");
  const full = event(1405, 183, "end", "Happy");
  flow(hungry, order);
  flow(order, either);
  flow(either, timer);
  flow(timer, ask);
  flow(either, arrived);
  flow(arrived, pay);
  flow(pay, eat);
  flow(eat, full);

  b.frame(0, 390, 1500, 540, "Pizzeria", { color: "#fff3e0" });
  b.frame(30, 440, 1440, 120, "Clerk");
  b.frame(30, 610, 1440, 120, "Chef");
  b.frame(30, 780, 1440, 120, "Delivery");
  const received = event(231, 476, "start", "");
  const calm = task(740, 458, "“It's on its way!”");
  const bake = task(300, 628, "Bake the pizza");
  const deliver = task(529, 798, "Deliver it");
  const cash = task(960, 798, "Take payment");
  const done = event(1405, 816, "end", "");
  flow(received, bake);
  flow(bake, deliver);
  flow(deliver, cash);
  flow(cash, done);
  message(order, received, "order");
  message(ask, calm, "Where is my pizza?");
  message(deliver, arrived, "pizza");
  message(pay, cash, "money");
}

/** Kubernetes: frames inside frames, with dashed outlines for what comes and goes. */
function kubernetes() {
  const b = add("kubernetes", "Components of Kubernetes");
  b.heading(0, -170, 1400, "What runs where in a cluster. After the architecture figure on kubernetes.io.");
  b.frame(0, 0, 1500, 960, "Cluster", { color: "#fafafa", lineWidth: 3, lineColor: "#1565c0" });
  b.frame(40, 60, 1420, 330, "Control plane", { color: "#e3f2fd" });
  const etcd = b.shape(80, 245, 170, 120, "etcd", { shape: "cylinder", color: "#fff9c4", size: 24 });
  const api = b.shape(600, 260, 300, 90, "**API server**", { color: "#90caf9", size: 26, lineWidth: 3, lineColor: "#1565c0" });
  const scheduler = b.shape(330, 100, 240, 80, "Scheduler", { color: "#bbdefb", size: 22 });
  const manager = b.shape(630, 100, 240, 80, "Controller manager", { color: "#bbdefb", size: 22 });
  const cloudManager = b.shape(1180, 100, 240, 80, "Cloud controller manager", { color: "#bbdefb", size: 22 });
  const cloud = b.shape(1580, 60, 260, 160, "Cloud provider", { shape: "cloud", color: "#ffffff", size: 22, lineColor: "#607d8b", lineWidth: 2 });
  const link = (from, to, o = {}) => b.link(from, to, { route: "angled", ...o });
  link(api, etcd);
  link(scheduler, api);
  link(manager, api);
  link(cloudManager, api);
  link(cloudManager, cloud);
  for (let k = 0; k < 3; k++) {
    const x = 40 + k * 485;
    b.frame(x, 500, 450, 430, `Node ${k + 1}`, { color: "#f1f8e9" });
    const kubelet = b.shape(x + 25, 530, 185, 64, "kubelet", { color: "#a5d6a7", size: 22 });
    b.shape(x + 240, 530, 185, 64, "kube-proxy", { color: "#a5d6a7", size: 22 });
    const pod = b.frame(x + 25, 690, 400, 210, "Pod", { color: "#fffde7", lineStyle: "dashed", lineWidth: 3, lineColor: "#f9a825" });
    b.shape(x + 45, 720, 170, 70, "Container", { size: 20 });
    b.shape(x + 235, 720, 170, 70, "Container", { size: 20 });
    b.shape(x + 45, 810, 360, 64, "Volume", { color: "#eeeeee", size: 20 });
    link(api, kubelet, { ends: "both" });
    link(kubelet, pod);
  }
}

/** TLS 1.3: a sequence diagram with formatted labels, next to the RFC's own drawing in a fixed-width font. */
function tlsHandshake() {
  const b = add("tls-handshake", "TLS 1.3: how a secure connection starts");
  b.heading(0, -150, 1300, "RFC 8446 (2018), figure 1, as a sequence diagram and in the original.");
  const lanes = [100, 580];
  const top = 84;
  const messages = [
    [0, "**ClientHello**\n__+ key_share*__\n__+ signature_algorithms*__\n__+ psk_key_exchange_modes*__\n__+ pre_shared_key*__", 80],
    [1, "**ServerHello**\n__+ key_share*__\n__+ pre_shared_key*__", 110],
    [1, "{**EncryptedExtensions**}\n{CertificateRequest*}", 90],
    [1, "{Certificate*}\n{CertificateVerify*}\n{**Finished**}", 90],
    [1, "[Application Data*]", 70],
    [0, "{Certificate*}\n{CertificateVerify*}\n{**Finished**}", 85],
    [0, "[**Application Data**]", 75, "both"],
  ];
  const height = messages.reduce((sum, [, , step]) => sum + step, 0) + 50;
  ["Client", "Server"].forEach((name, i) => {
    b.shape(lanes[i] - 100, 0, 200, 68, `**${name}**`, { color: i ? "#b2dfdb" : "#e1bee7", size: 24 });
    b.shape(lanes[i] - 1, 68, 2, height, "", { color: "#9e9e9e", lineWidth: 0 });
  });
  let y = top;
  for (const [from, label, step, ends] of messages) {
    y += step;
    b.link(b.anchor(lanes[from], y), b.anchor(lanes[1 - from], y), { label, ends, color: from ? "#00695c" : "#7b1fa2" });
  }
  b.shape(760, 0, 680, 400, "");
  b.text(785, 20, 640, 360, [
    "       Client                                           Server",
    "",
    "Key  ^ ClientHello",
    "Exch | + key_share*",
    "     | + signature_algorithms*",
    "     | + psk_key_exchange_modes*",
    "     v + pre_shared_key*       -------->",
    "                                                  ServerHello  ^ Key",
    "                                                 + key_share*  | Exch",
    "                                            + pre_shared_key*  v",
    "                                        {EncryptedExtensions}  ^  Server",
    "                                        {CertificateRequest*}  v  Params",
    "                                               {Certificate*}  ^",
    "                                         {CertificateVerify*}  | Auth",
    "                                                   {Finished}  v",
    "                               <--------  [Application Data*]",
    "     ^ {Certificate*}",
    "Auth | {CertificateVerify*}",
    "     v {Finished}              -------->",
    "       [Application Data]      <------->  [Application Data]",
  ].join("\n"), { size: 14, font: "mono" });
  b.text(760, 480, 660, 180, "**Bold** is the message, __italic__ what it carries along.\n* only sent in some handshakes\n{ } encrypted with the handshake keys\n[ ] encrypted with the keys for the data", { size: 22 });
}

/** United Nations: the org chart, in six languages and four scripts. */
function unitedNations() {
  const b = add("united-nations", "The United Nations in six languages");
  b.heading(0, -170, 1500, "Principal organs under Article 7 of the Charter, in all official languages. Dashed: suspended since 1994.", { font: "serif", gap: 66 });
  const organs = [
    ["General Assembly", "الجمعية العامة", "大会", "Assemblée générale", "Генеральная Ассамблея", "Asamblea General"],
    ["Security Council", "مجلس الأمن", "安全理事会", "Conseil de sécurité", "Совет Безопасности", "Consejo de Seguridad"],
    ["Economic and Social Council", "المجلس الاقتصادي والاجتماعي", "经济及社会理事会", "Conseil économique et social", "Экономический и Социальный Совет", "Consejo Económico y Social"],
    ["Trusteeship Council", "مجلس الوصاية", "托管理事会", "Conseil de tutelle", "Совет по Опеке", "Consejo de Administración Fiduciaria"],
    ["International Court of Justice", "محكمة العدل الدولية", "国际法院", "Cour internationale de Justice", "Международный Суд", "Corte Internacional de Justicia"],
    ["Secretariat", "الأمانة العامة", "秘书处", "Secrétariat", "Секретариат", "Secretaría"],
  ];
  const label = ([first, ...rest]) => [`**${first}**`, ...rest].join("\n");
  const charter = b.shape(490, 0, 560, 210, label(["Charter of the United Nations", "ميثاق الأمم المتحدة", "联合国宪章", "Charte des Nations Unies", "Устав Организации Объединённых Наций", "Carta de las Naciones Unidas"]), { color: "#90caf9", size: 22, lineWidth: 3, lineColor: "#1565c0" });
  organs.forEach((names, i) => {
    const suspended = names[0].startsWith("Trusteeship") ? { lineStyle: "dashed", lineWidth: 3, lineColor: GREY, color: "#f5f5f5" } : {};
    b.link(charter, b.shape(i * 260, 350, 240, 330, label(names), { color: "#e3f2fd", size: 20, ...suspended }), { route: "rounded" });
  });
}

for (const build of [texasNapkin, doesItMove, canYouHearMe, moving, waterCycle, seatingPlan, darwinIThink, periodicTable, pizzaOrder, kubernetes, tlsHandshake, unitedNations]) build();
writeBoards(new URL("../public/boards", import.meta.url).pathname, boards);
console.log(boards.map((b) => `${b.slug}: ${b.items.length} items`).join("\n"));

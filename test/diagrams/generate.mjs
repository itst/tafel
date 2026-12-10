import { writeFileSync } from "node:fs";
import { Board, seeded, sequence, writeBoards } from "./lib.mjs";

const boards = [];
const add = (b) => (boards.push(b), b);

/* 1 ─ TCP connection state machine (RFC 793, Figure 6) */
{
  const b = add(new Board("tcp-state-machine", "TCP connection states (RFC 793, Fig. 6)", "Source: RFC 793 (1981), Figure 6 'TCP Connection State Diagram'.", "three-line fraction labels taller than the 60 px label box, bidirectional pairs (LISTEN↔CLOSED, LISTEN↔SYN RCVD), rounded routes around 12 ellipses."));
  const s = {};
  const st = (k, x, y, label = k) => (s[k] = b.ellipse(x, y, 170, 70, label, { color: "#b2ebf2" }));
  st("CLOSED", 600, 0); st("LISTEN", 600, 220); st("SYN RCVD", 150, 440); st("SYN SENT", 1050, 440);
  st("ESTAB", 600, 660); st("FIN WAIT-1", 150, 900); st("CLOSE WAIT", 1050, 900); st("FIN WAIT-2", 150, 1180);
  st("CLOSING", 600, 1060); st("LAST-ACK", 1050, 1180); st("TIME WAIT", 600, 1380); st("CLOSED2", 1050, 1460, "CLOSED");
  const t = (a, z, ev, act) => b.link(s[a], s[z], { route: "rounded", label: `${ev}\n-------\n${act}` });
  t("CLOSED", "LISTEN", "passive OPEN", "create TCB");
  t("LISTEN", "CLOSED", "CLOSE", "delete TCB");
  t("CLOSED", "SYN SENT", "active OPEN", "create TCB\nsnd SYN");
  t("LISTEN", "SYN RCVD", "rcv SYN", "snd SYN,ACK");
  t("SYN RCVD", "LISTEN", "rcv RST", "x");
  t("LISTEN", "SYN SENT", "SEND", "snd SYN");
  t("SYN SENT", "SYN RCVD", "rcv SYN", "snd ACK");
  t("SYN SENT", "CLOSED", "CLOSE", "delete TCB");
  t("SYN RCVD", "ESTAB", "rcv ACK of SYN", "x");
  t("SYN SENT", "ESTAB", "rcv SYN,ACK", "snd ACK");
  t("SYN RCVD", "FIN WAIT-1", "CLOSE", "snd FIN");
  t("ESTAB", "FIN WAIT-1", "CLOSE", "snd FIN");
  t("ESTAB", "CLOSE WAIT", "rcv FIN", "snd ACK");
  t("FIN WAIT-1", "FIN WAIT-2", "rcv ACK of FIN", "x");
  t("FIN WAIT-1", "CLOSING", "rcv FIN", "snd ACK");
  t("CLOSE WAIT", "LAST-ACK", "CLOSE", "snd FIN");
  t("FIN WAIT-2", "TIME WAIT", "rcv FIN", "snd ACK");
  t("CLOSING", "TIME WAIT", "rcv ACK of FIN", "x");
  t("LAST-ACK", "CLOSED2", "rcv ACK of FIN", "x");
  t("TIME WAIT", "CLOSED2", "Timeout=2MSL", "delete TCB");
}

/* 2 ─ DFA for binary numbers divisible by 3, in all three route styles */
{
  const b = add(new Board("dfa-div3", "DFA: binary numbers divisible by 3", "Source: the textbook automaton (e.g. Sipser, Introduction to the Theory of Computation; Wikipedia 'Deterministic finite automaton').", "self-loops (connector from a state to itself), bidirectional pairs, the accepting state drawn as an ellipse inside an ellipse (the inner one becomes a routing obstacle over the outer one's ports), once per route style."));
  ["straight", "angled", "rounded"].forEach((route, r) => {
    const y = r * 360;
    b.text(-260, y - 70, 400, 30, `route: ${route}`, { color: "#757575" });
    const s0 = b.ellipse(0, y, 110, 110, "", { color: "#c8e6c9" });
    b.ellipse(9, y + 9, 92, 92, "S0", { color: "#c8e6c9" });
    const s1 = b.ellipse(320, y, 110, 110, "S1", { color: "#c8e6c9" });
    const s2 = b.ellipse(640, y, 110, 110, "S2", { color: "#c8e6c9" });
    const start = b.text(-240, y + 40, 90, 30, "start");
    b.link(start, s0, { route });
    b.link(s0, s0, { route, label: "0" });
    b.link(s0, s1, { route, label: "1" });
    b.link(s1, s0, { route, label: "1" });
    b.link(s1, s2, { route, label: "0" });
    b.link(s2, s1, { route, label: "0" });
    b.link(s2, s2, { route, label: "1" });
  });
}

/* 3 ─ Java Collections Framework class diagram */
{
  const b = add(new Board("java-collections", "Java Collections Framework (UML class diagram)", "Source: java.util API (JDK 21); the hierarchy every Java textbook draws.", "class boxes with compartments as multi-line text, many generalisation edges converging on one interface, classes with 2–3 parents, angled routes through a dense layered grid."));
  const N = {};
  const iface = (k, x, y, ops) => (N[k] = b.shape(x, y, 230, 140, `«interface»\n${k}<E>\n──────────\n${ops}`, { color: "#c5cae9", size: 14 }));
  const cls = (k, x, y, ops, abs) => (N[k] = b.shape(x, y, 230, 140, `${abs ? "{abstract}\n" : ""}${k}<E>\n──────────\n${ops}`, { color: abs ? "#e0e0e0" : "#ffffff", size: 14 }));
  const X = (c) => c * 290;
  iface("Iterable", X(3), 0, "+ iterator(): Iterator<E>");
  iface("Collection", X(3), 240, "+ add(e: E): boolean\n+ size(): int\n+ stream(): Stream<E>");
  iface("List", X(0), 480, "+ get(i: int): E\n+ set(i: int, e: E): E");
  iface("Set", X(2), 480, "");
  iface("Queue", X(4), 480, "+ offer(e: E): boolean\n+ poll(): E");
  cls("AbstractCollection", X(6), 480, "# AbstractCollection()", true);
  iface("SortedSet", X(2), 720, "+ first(): E\n+ last(): E");
  iface("Deque", X(4), 720, "+ push(e: E)\n+ pop(): E");
  cls("AbstractList", X(0), 720, "# modCount: int", true);
  cls("AbstractSet", X(6), 720, "", true);
  cls("AbstractQueue", X(7), 720, "", true);
  iface("NavigableSet", X(2), 960, "+ ceiling(e: E): E");
  cls("AbstractSequentialList", X(1), 960, "", true);
  cls("ArrayList", X(-1), 960, "- elementData: Object[]");
  cls("Vector", X(0), 960, "# elementData: Object[]");
  cls("HashSet", X(5), 960, "- map: HashMap<E,Object>");
  cls("PriorityQueue", X(7), 960, "- queue: Object[]");
  cls("ArrayDeque", X(4), 960, "- head: int\n- tail: int");
  cls("TreeSet", X(3), 1200, "- m: NavigableMap<E,Object>");
  cls("LinkedList", X(1), 1200, "- first: Node<E>\n- last: Node<E>");
  cls("Stack", X(0), 1200, "+ push(e: E): E");
  cls("LinkedHashSet", X(5), 1200, "");
  const ext = [
    ["Collection", "Iterable"], ["List", "Collection"], ["Set", "Collection"], ["Queue", "Collection"], ["SortedSet", "Set"],
    ["NavigableSet", "SortedSet"], ["Deque", "Queue"], ["AbstractCollection", "Collection"], ["AbstractList", "AbstractCollection"],
    ["AbstractList", "List"], ["AbstractSequentialList", "AbstractList"], ["AbstractSet", "AbstractCollection"], ["AbstractSet", "Set"],
    ["AbstractQueue", "AbstractCollection"], ["AbstractQueue", "Queue"], ["ArrayList", "AbstractList"], ["ArrayList", "List"],
    ["LinkedList", "AbstractSequentialList"], ["LinkedList", "List"], ["LinkedList", "Deque"], ["Vector", "AbstractList"], ["Stack", "Vector"],
    ["HashSet", "AbstractSet"], ["HashSet", "Set"], ["LinkedHashSet", "HashSet"], ["LinkedHashSet", "Set"], ["TreeSet", "AbstractSet"],
    ["TreeSet", "NavigableSet"], ["PriorityQueue", "AbstractQueue"], ["ArrayDeque", "AbstractCollection"], ["ArrayDeque", "Deque"],
  ];
  for (const [a, z] of ext) b.link(N[a], N[z], { route: "angled" });
}

/* 4 ─ GoF Composite and Observer */
{
  const b = add(new Board("gof-composite-observer", "GoF: Composite and Observer (UML class diagrams)", "Source: Gamma, Helm, Johnson, Vlissides, Design Patterns (1994), structure diagrams of Composite and Observer.", "two connectors between the same pair (Composite is-a Component and has children: Component), crossing associations, connector labels with multiplicities."));
  b.frame(0, 0, 1000, 760, "Composite");
  const client = b.shape(40, 60, 180, 70, "Client", { color: "#ffffff" });
  const comp = b.shape(380, 50, 240, 150, "{abstract}\nComponent\n──────────\n+ operation()\n+ add(c: Component)\n+ remove(c: Component)\n+ getChild(i: int)", { color: "#e0e0e0", size: 14 });
  const leaf = b.shape(200, 420, 220, 90, "Leaf\n──────────\n+ operation()", { color: "#ffffff", size: 14 });
  const compo = b.shape(600, 420, 260, 140, "Composite\n──────────\n- children: Component[*]\n+ operation()\n+ add(c: Component)", { color: "#ffffff", size: 14 });
  b.link(client, comp, { route: "angled" });
  b.link(leaf, comp, { route: "angled" });
  b.link(compo, comp, { route: "angled" });
  b.link(compo, comp, { route: "angled", label: "children 0..*" });
  b.frame(1100, 0, 1100, 760, "Observer");
  const subj = b.shape(1140, 60, 260, 130, "{abstract}\nSubject\n──────────\n+ attach(o: Observer)\n+ detach(o: Observer)\n+ notify()", { color: "#e0e0e0", size: 14 });
  const obs = b.shape(1860, 60, 240, 100, "{abstract}\nObserver\n──────────\n+ update()", { color: "#e0e0e0", size: 14 });
  const cs = b.shape(1140, 450, 260, 120, "ConcreteSubject\n──────────\n- subjectState\n+ getState()", { color: "#ffffff", size: 14 });
  const co = b.shape(1860, 450, 240, 120, "ConcreteObserver\n──────────\n- observerState\n+ update()", { color: "#ffffff", size: 14 });
  b.link(subj, obs, { route: "rounded", label: "observers 0..*" });
  b.link(cs, subj, { route: "rounded" });
  b.link(co, obs, { route: "rounded" });
  b.link(co, cs, { route: "rounded", label: "subject" });
  b.link(subj, co, { label: "for all o in observers { o.update() }" });
}

/* 5 ─ OAuth 2.0 authorization code grant */
{
  const b = add(new Board("oauth2-auth-code", "OAuth 2.0 authorization code grant (sequence)", "Source: RFC 6749 (2012), §4.1 and the example requests in §4.1.1–4.1.4.", "sequence diagram built from 2 px lifelines and zero-size anchor items, messages in both directions, labels that are long unbreakable URLs and JSON, a self-message drawn as an angled route between two anchors on one lifeline."));
  sequence(b, 0, 0, ["Resource Owner", "User-Agent", "Client", "Authorization Server", "Resource Server"], [
    [2, 1, "302 Location: https://server.example.com/authorize?response_type=code&client_id=s6BhdRkqt3&state=xyz&redirect_uri=https%3A%2F%2Fclient%2Eexample%2Ecom%2Fcb"],
    [1, 3, "GET /authorize?response_type=code&client_id=s6BhdRkqt3&state=xyz"],
    [3, 0, "login and consent page"],
    [0, 3, "credentials, approve"],
    [3, 1, "302 Location: https://client.example.com/cb?code=SplxlOBeZQQYbYS6WxSbIA&state=xyz"],
    [1, 2, "GET /cb?code=SplxlOBeZQQYbYS6WxSbIA&state=xyz"],
    [2, 3, "POST /token\ngrant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA&redirect_uri=https%3A%2F%2Fclient%2Eexample%2Ecom%2Fcb"],
    [3, 3, "validate code, client and redirect_uri"],
    [3, 2, '200 OK\n{"access_token":"2YotnFZFEjr1zCsicMWpAA","token_type":"example","expires_in":3600,"refresh_token":"tGzv3JOkF0XG5Qx2TlKWIA"}'],
    [2, 4, "GET /resource\nAuthorization: Bearer 2YotnFZFEjr1zCsicMWpAA"],
    [4, 2, "200 OK"],
  ]);
}

/* 6 ─ TLS 1.3 full handshake */
{
  const b = add(new Board("tls13-handshake", "TLS 1.3 full handshake (sequence + ASCII art)", "Source: RFC 8446 (2018), §2 Figure 1 'Message Flow for Full TLS Handshake'.", "messages with 3–5 line labels, a bidirectional message (two connectors over the same two anchors, labels on top of each other), and the RFC's ASCII art pasted as a monospace text item."));
  sequence(b, 0, 0, ["Client", "Server"], [
    [0, 1, "ClientHello\n+ key_share*\n+ signature_algorithms*\n+ psk_key_exchange_modes*\n+ pre_shared_key*"],
    [1, 0, "ServerHello\n+ key_share*\n+ pre_shared_key*"],
    [1, 0, "{EncryptedExtensions}\n{CertificateRequest*}"],
    [1, 0, "{Certificate*}\n{CertificateVerify*}\n{Finished}"],
    [1, 0, "[Application Data*]"],
    [0, 1, "{Certificate*}\n{CertificateVerify*}\n{Finished}"],
    [0, 1, "[Application Data]", { back: "[Application Data]" }],
  ], { gap: 700, step: 150 });
  b.text(1150, 0, 820, 640, [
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
}

/* 7 ─ BPMN pizza collaboration */
{
  const b = add(new Board("bpmn-pizza", "BPMN 2.0: pizza order collaboration", "Source: OMG, BPMN 2.0 by Example (dtc/2010-06-02), §'Pizza' collaboration (customer and vendor pools).", "pools and lanes as nested frames, gateways as diamond shapes, events as 40 px ellipses with captions below, loops, message flows crossing pool borders and frame title bands."));
  const task = (x, y, t) => b.shape(x, y, 150, 80, t, { color: "#fff9c4", size: 15 });
  const ev = (x, y, t, mark = "") => {
    const id = b.ellipse(x, y, 40, 40, mark, { color: "#ffffff", size: 14 });
    b.text(x - 40, y + 44, 120, 40, t, { size: 12 });
    return id;
  };
  const gw = (x, y, mark) => {
    return b.shape(x, y, 56, 56, mark, { shape: "diamond", color: "#ffffff", size: 18 });
  };
  const seq = (a, z, label) => b.link(a, z, { route: "angled", color: "#212121", label });
  const msg = (a, z, label) => b.link(a, z, { route: "angled", color: "#9e9e9e", label });
  b.frame(0, 0, 1500, 320, "Pizza Customer");
  const c0 = ev(60, 140, "Hungry for pizza");
  const c1 = task(160, 120, "Select a pizza");
  const c2 = task(360, 120, "Order a pizza");
  const cg = gw(580, 132, "⬠");
  const timer = ev(720, 40, "60 minutes", "⏱");
  const ask = task(840, 20, "Ask for the pizza");
  const recv = ev(720, 220, "pizza received", "✉");
  const pay = task(860, 200, "Pay the pizza");
  const eat = task(1060, 200, "Eat the pizza");
  const c9 = ev(1280, 220, "Hunger satisfied");
  seq(c0, c1); seq(c1, c2); seq(c2, cg); seq(cg, timer); seq(cg, recv); seq(timer, ask); seq(ask, cg); seq(recv, pay); seq(pay, eat); seq(eat, c9);
  b.frame(0, 460, 1500, 780, "Pizza vendor");
  b.frame(40, 500, 1420, 200, "clerk");
  b.frame(40, 760, 1420, 200, "pizza chef");
  b.frame(40, 1020, 1420, 200, "delivery boy");
  const v0 = ev(80, 580, "Order received", "✉");
  const vg = gw(180, 572, "+");
  const where = ev(340, 530, "„Where is my pizza?“", "✉");
  const calm = task(460, 510, "Calm customer");
  const bake = task(340, 820, "Bake the pizza");
  const deliver = task(700, 1080, "Deliver the pizza");
  const receive = task(920, 1080, "Receive payment");
  const v9 = ev(1140, 1100, "");
  seq(v0, vg); seq(vg, where); seq(vg, bake); seq(where, calm); seq(calm, where); seq(bake, deliver); seq(deliver, receive); seq(receive, v9);
  msg(c2, v0, "pizza order"); msg(ask, where); msg(calm, ask); msg(deliver, recv, "pizza"); msg(pay, receive, "money"); msg(receive, pay, "receipt");
}

/* 8 ─ US federal government org chart */
{
  const b = add(new Board("us-government", "The Government of the United States (org chart)", "Source: U.S. Government Manual, 'The Government of the United States' chart.", "fan-out of 15 angled connectors from one box, a column of 7 children routed past each other, 55 text items packed in a frame (label fitting for many items at once)."));
  const box = (x, y, w, h, t, color = "#e3f2fd") => b.shape(x, y, w, h, t, { color, size: 15 });
  const con = box(1150, 0, 300, 70, "THE CONSTITUTION", "#fff9c4");
  const leg = box(100, 200, 420, 110, "LEGISLATIVE BRANCH\nThe Congress\nSenate · House", "#ffccbc");
  const exe = box(1090, 200, 420, 110, "EXECUTIVE BRANCH\nThe President\nThe Vice President", "#bbdefb");
  const jud = box(2150, 200, 420, 110, "JUDICIAL BRANCH\nThe Supreme Court of the United States", "#c8e6c9");
  for (const x of [leg, exe, jud]) b.link(con, x, { route: "angled" });
  ["Architect of the Capitol", "United States Botanic Garden", "Government Accountability Office", "Government Publishing Office", "Library of Congress", "Congressional Budget Office", "U.S. Capitol Police"].forEach((t, i) =>
    b.link(leg, box(250, 380 + i * 74, 300, 54, t, "#fbe9e7"), { route: "angled" }));
  ["United States Courts of Appeals", "United States District Courts", "Territorial Courts", "United States Court of International Trade", "United States Court of Federal Claims", "Administrative Office of the U.S. Courts", "Federal Judicial Center", "United States Sentencing Commission"].forEach((t, i) =>
    b.link(jud, box(2650, 380 + i * 74, 320, 54, t, "#e8f5e9"), { route: "angled" }));
  b.link(exe, box(1100, 380, 400, 70, "Executive Office of the President"), { route: "angled" });
  ["Agriculture", "Commerce", "Defense", "Education", "Energy", "Health and Human Services", "Homeland Security", "Housing and Urban Development", "the Interior", "Justice", "Labor", "State", "Transportation", "the Treasury", "Veterans Affairs"].forEach((t, i) =>
    b.link(exe, box(i * 170, 1000, 150, 100, `Department of ${t}`), { route: "angled" }));
  b.frame(0, 1260, 2550, 560, "INDEPENDENT ESTABLISHMENTS AND GOVERNMENT CORPORATIONS");
  const agencies = ["AmeriCorps", "Central Intelligence Agency", "Commodity Futures Trading Commission", "Consumer Financial Protection Bureau", "Consumer Product Safety Commission", "Defense Nuclear Facilities Safety Board", "Environmental Protection Agency", "Equal Employment Opportunity Commission", "Export-Import Bank of the United States", "Farm Credit Administration", "Federal Communications Commission", "Federal Deposit Insurance Corporation", "Federal Election Commission", "Federal Housing Finance Agency", "Federal Labor Relations Authority", "Federal Maritime Commission", "Federal Mediation and Conciliation Service", "Federal Mine Safety and Health Review Commission", "Federal Reserve System", "Federal Retirement Thrift Investment Board", "Federal Trade Commission", "General Services Administration", "Inter-American Foundation", "Merit Systems Protection Board", "National Aeronautics and Space Administration", "National Archives and Records Administration", "National Capital Planning Commission", "National Credit Union Administration", "National Foundation on the Arts and the Humanities", "National Labor Relations Board", "National Mediation Board", "National Railroad Passenger Corporation (Amtrak)", "National Science Foundation", "National Transportation Safety Board", "Nuclear Regulatory Commission", "Occupational Safety and Health Review Commission", "Office of the Director of National Intelligence", "Office of Government Ethics", "Office of Personnel Management", "Office of Special Counsel", "Peace Corps", "Pension Benefit Guaranty Corporation", "Postal Regulatory Commission", "Railroad Retirement Board", "Securities and Exchange Commission", "Selective Service System", "Small Business Administration", "Social Security Administration", "Tennessee Valley Authority", "U.S. Trade and Development Agency", "U.S. Agency for International Development", "U.S. Commission on Civil Rights", "U.S. International Development Finance Corporation", "U.S. International Trade Commission", "U.S. Postal Service"];
  agencies.forEach((t, i) => b.shape(20 + (i % 6) * 420, 1290 + Math.floor(i / 6) * 54, 400, 44, t, { color: "#f5f5f5", size: 14 }));
}

/* 9 ─ git-flow branching model */
{
  const b = add(new Board("git-flow", "A successful Git branching model (git-flow)", "Source: Vincent Driessen, 'A successful Git branching model' (nvie.com, 2010), the branch/commit figure.", "28 px commit circles joined by short connectors (one gap of 4 px, shorter than the 14 px arrowhead), diagonal merges, tall narrow lane frames, small tag stickies."));
  const lanes = { feat1: 0, feat2: 130, develop: 320, release: 520, hotfix: 720, master: 920 };
  for (const [name, x] of Object.entries(lanes)) b.frame(x - 46, 40, 120, 880, name, { color: name === "master" ? "#e3f2fd" : name === "develop" ? "#fff8e1" : "#f5f5f5" });
  const c = {};
  const commit = (k, lane, y, tag) => {
    c[k] = b.ellipse(lanes[lane], y, 28, 28, "", { color: { master: "#64b5f6", develop: "#ffd54f", release: "#81c784", hotfix: "#f06292" }[lane] ?? "#ce93d8" });
    if (tag) b.sticky(lanes[lane] + 36, y, 50, 26, tag, { size: 12, color: "#ffffff" });
  };
  commit("m1", "master", 80, "0.1"); commit("d1", "develop", 140); commit("h1", "hotfix", 180); commit("h2", "hotfix", 212);
  commit("f1", "feat1", 200); commit("g1", "feat2", 240); commit("f2", "feat1", 260); commit("m2", "master", 300, "0.2");
  commit("d2", "develop", 330); commit("g2", "feat2", 360); commit("f3", "feat1", 400); commit("d3", "develop", 460);
  commit("r1", "release", 520); commit("g3", "feat2", 540); commit("r2", "release", 600); commit("d4", "develop", 680);
  commit("m3", "master", 680, "1.0"); commit("g4", "feat2", 740); commit("d5", "develop", 820);
  for (const [a, z] of [["m1", "h1"], ["h1", "h2"], ["h2", "m2"], ["m1", "m2"], ["h2", "d2"], ["m1", "d1"], ["d1", "d2"], ["d1", "f1"], ["f1", "f2"], ["f2", "f3"], ["f3", "d3"], ["d2", "d3"], ["d1", "g1"], ["g1", "g2"], ["g2", "g3"], ["g3", "g4"], ["g4", "d5"], ["d3", "r1"], ["r1", "r2"], ["r2", "d4"], ["r2", "m3"], ["m2", "m3"], ["d3", "d4"], ["d4", "d5"]])
    b.link(c[a], c[z], { color: "#212121" });
}

/* 10 ─ Seven Bridges of Königsberg */
{
  const b = add(new Board("koenigsberg-bridges", "Seven Bridges of Königsberg (multigraph)", "Source: Leonhard Euler, 'Solutio problematis ad geometriam situs pertinentis' (1736); the land masses A–D and seven bridges.", "parallel edges: two bridges each between A–B and A–C, so pairs of connectors share both endpoints (identical paths, labels stacked); one copy per route style."));
  const bridges = [["A", "B", "Krämerbrücke"], ["A", "B", "Schmiedebrücke"], ["A", "C", "Grüne Brücke"], ["A", "C", "Köttelbrücke"], ["A", "D", "Honigbrücke"], ["B", "D", "Holzbrücke"], ["C", "D", "Hohe Brücke"]];
  ["straight", "angled", "rounded"].forEach((route, i) => {
    const x = i * 1100;
    b.frame(x, 0, 1000, 700, `route: ${route}`);
    const n = {
      B: b.shape(x + 200, 40, 420, 70, "B · Altstadt (north bank)", { color: "#c8e6c9" }),
      A: b.ellipse(x + 200, 300, 200, 90, "A · Kneiphof", { color: "#fff59d" }),
      D: b.shape(x + 700, 300, 200, 90, "D · Lomse", { color: "#c8e6c9" }),
      C: b.shape(x + 200, 590, 420, 70, "C · Vorstadt (south bank)", { color: "#c8e6c9" }),
    };
    for (const [a, z, label] of bridges) b.link(n[a], n[z], { route, label, ends: "none" });
  });
}

/* 11 ─ Chen's ER diagram */
{
  const b = add(new Board("chen-er-1976", "Entity–relationship diagram (Chen, 1976)", "Source: Peter Chen, 'The Entity-Relationship Model—Toward a Unified View of Data', ACM TODS 1(1), 1976, Figs. 3 and 11.", "relationship diamonds as diamond shapes with plain (arrowless) lines, ternary and recursive relationships (two connectors between PART and COMPONENT), attribute ellipses fanning out, angled routes."));
  const ent = (x, y, t) => b.shape(x, y, 190, 70, t, { color: "#ffffff" });
  const rel = (x, y, t) => {
    return b.shape(x, y, 200, 100, t, { shape: "diamond", color: "#ffffff", size: 13 });
  };
  const attr = (x, y, t, to) => b.link(b.ellipse(x, y, 150, 50, t, { color: "#ffffff", size: 13 }), to, { route: "angled", ends: "none" });
  const dept = ent(0, 0, "DEPARTMENT");
  const emp = ent(0, 330, "EMPLOYEE");
  const proj = ent(760, 330, "PROJECT");
  const sup = ent(760, -320, "SUPPLIER");
  const part = ent(1400, 330, "PART");
  const de = rel(-5, 150, "DEPARTMENT-\nEMPLOYEE");
  const pw = rel(360, 300, "PROJECT-WORKER");
  const pm = rel(360, 470, "PROJECT-MANAGER");
  const spp = rel(1080, -120, "SUPPLIER-\nPROJECT-PART");
  const pp = rel(1080, 330, "PROJECT-PART");
  const cmp = rel(1400, 600, "COMPONENT");
  const r = (a, z, label) => b.link(a, z, { route: "angled", label, ends: "none" });
  r(dept, de, "1"); r(de, emp, "N"); r(emp, pw, "M"); r(pw, proj, "N"); r(emp, pm, "1"); r(pm, proj, "N");
  r(sup, spp, "M"); r(spp, proj, "N"); r(spp, part, "P"); r(proj, pp, "M"); r(pp, part, "N"); r(part, cmp, "M"); r(cmp, part, "N");
  attr(-360, 230, "EMPLOYEE-NO", emp); attr(-360, 330, "NAME", emp); attr(-360, 430, "AGE", emp); attr(-180, 520, "ADDRESS", emp);
  const nm = b.ellipse(-640, 280, 150, 50, "FIRST-NAME", { color: "#ffffff", size: 13 });
  const ln = b.ellipse(-640, 380, 150, 50, "LAST-NAME", { color: "#ffffff", size: 13 });
  const name = b.items.find((i) => i.text === "NAME").id;
  r(nm, name); r(ln, name);
  attr(700, 560, "PROJECT-NO", proj); attr(900, 560, "BUDGET", proj); attr(1640, 230, "PART-NO", part); attr(1640, 430, "WEIGHT", part);
}

/* 12 ─ Data science Venn diagram */
{
  const b = add(new Board("data-science-venn", "The Data Science Venn Diagram (Conway)", "Source: Drew Conway, 'The Data Science Venn Diagram' (2010).", "three large overlapping see-through ellipses, and each circle's own centred label lands under the next circle; the right copy uses separate text items instead."));
  const venn = (x0, own) => {
    const c = [["Hacking\nSkills", "#f48fb1", x0, 0], ["Math &\nStatistics\nKnowledge", "#a5d6a7", x0 + 330, 0], ["Substantive\nExpertise", "#90caf9", x0 + 165, 290]];
    for (const [t, color, x, y] of c) b.ellipse(x, y, 520, 520, own ? t : "", { color, size: 28, fillOpacity: 0.5 });
    if (!own) {
      b.text(x0 + 60, 200, 200, 90, "Hacking\nSkills", { size: 28 });
      b.text(x0 + 640, 200, 200, 120, "Math &\nStatistics\nKnowledge", { size: 28 });
      b.text(x0 + 330, 640, 240, 90, "Substantive\nExpertise", { size: 28 });
    }
    b.text(x0 + 360, 120, 200, 70, "Machine\nLearning", { size: 22 });
    b.text(x0 + 180, 430, 140, 70, "Danger\nZone!", { size: 22, color: "#b71c1c" });
    b.text(x0 + 560, 430, 160, 70, "Traditional\nResearch", { size: 22 });
    b.text(x0 + 380, 330, 160, 70, "Data\nScience", { size: 26 });
  };
  venn(0, true);
  venn(1200, false);
}

/* 13 ─ OSI vs TCP/IP */
{
  const b = add(new Board("osi-tcpip", "OSI reference model vs. TCP/IP", "Source: ISO/IEC 7498-1 (OSI) and RFC 1122 (Internet host layers); the standard comparison figure.", "stacks of touching boxes (gap 0): connectors between neighbours have zero length (straight) or no room for ports (angled); many-to-one mapping into tall boxes; peer-to-peer arrows between two hosts."));
  const osi = ["7 Application", "6 Presentation", "5 Session", "4 Transport", "3 Network", "2 Data link", "1 Physical"];
  const pdu = ["Data", "Data", "Data", "Segment", "Packet", "Frame", "Bit"];
  const hostA = osi.map((t, i) => b.shape(0, i * 60, 260, 60, t, { color: "#e1bee7" }));
  const hostB = osi.map((t, i) => b.shape(-800, i * 60, 260, 60, t, { color: "#e1bee7" }));
  const tcp = [["Application", 0, 180], ["Transport", 180, 60], ["Internet", 240, 60], ["Link", 300, 120]].map(([t, y, h]) => b.shape(600, y, 260, h, t, { color: "#b2dfdb" }));
  const map = [0, 0, 0, 1, 2, 3, 3];
  hostA.forEach((id, i) => b.link(id, tcp[map[i]]));
  hostA.slice(1).forEach((id, i) => b.link(hostA[i], id));
  hostB.slice(1).forEach((id, i) => b.link(hostB[i], id, { route: "angled" }));
  hostB.forEach((id, i) => b.link(id, hostA[i], { label: pdu[i], route: i % 2 ? "rounded" : "straight" }));
  b.text(-800, -60, 260, 30, "Host B", { size: 18 });
  b.text(0, -60, 260, 30, "Host A", { size: 18 });
  b.text(600, -60, 260, 30, "TCP/IP (RFC 1122)", { size: 18 });
}

/* 14 ─ Feynman diagrams */
{
  const b = add(new Board("feynman", "Feynman diagrams: e⁺e⁻ → μ⁺μ⁻ and electron self-energy", "Source: Feynman, 'Space-Time Approach to Quantum Electrodynamics', Phys. Rev. 76 (1949); the standard s-channel annihilation diagram.", "zero-size vertices as connector ends, a wavy photon drawn as one ink Q-curve, an ink item 0 px tall (a perfectly horizontal stroke: viewBox height 0), Greek and superscript labels."));
  const v1 = b.anchor(300, 200, { tag: "vertex" });
  const v2 = b.anchor(640, 200, { tag: "vertex" });
  const em = b.text(60, 40, 60, 30, "e⁻", { size: 22 });
  const ep = b.text(60, 340, 60, 30, "e⁺", { size: 22 });
  const mm = b.text(840, 40, 60, 30, "μ⁻", { size: 22 });
  const mp = b.text(840, 340, 60, 30, "μ⁺", { size: 22 });
  b.link(em, v1, { color: "#212121" });
  b.link(v1, ep, { color: "#212121" });
  b.link(v2, mm, { color: "#212121" });
  b.link(mp, v2, { color: "#212121" });
  let wave = "M0 10";
  for (let i = 0; i < 12; i++) wave += `Q${i * 28.3 + 7.1} ${i % 2 ? 20 : 0} ${(i + 1) * 28.3 - 14.2} 10Q${(i + 1) * 28.3 - 7.1} ${i % 2 ? 0 : 20} ${(i + 1) * 28.3} 10`;
  b.inkPath(300, 190, 340, 20, wave, { vw: 340, vh: 20, color: "#1565c0" });
  b.text(450, 150, 40, 30, "γ", { size: 22, color: "#1565c0" });
  b.inkPath(40, 460, 860, 0, "M0 0L860 0", { vw: 860, vh: 0, width: 2 });
  b.text(860, 470, 80, 30, "time →", { size: 14, color: "#757575" });
  const a = b.anchor(1100, 200, { tag: "vertex" });
  const z = b.anchor(1400, 200, { tag: "vertex" });
  const i0 = b.text(1000, 185, 40, 30, "e⁻", { size: 22 });
  const o0 = b.text(1500, 185, 40, 30, "e⁻", { size: 22 });
  b.link(i0, a, { color: "#212121" });
  b.link(a, z, { color: "#212121" });
  b.link(z, o0, { color: "#212121" });
  let arc = "M0 120";
  for (let i = 0; i < 10; i++) {
    const t0 = Math.PI - (i * Math.PI) / 10;
    const t1 = Math.PI - ((i + 1) * Math.PI) / 10;
    const tm = (t0 + t1) / 2;
    const r = 150 + (i % 2 ? 10 : -10);
    arc += `Q${(150 + Math.cos(tm) * r).toFixed(1)} ${(120 - Math.sin(tm) * r).toFixed(1)} ${(150 + Math.cos(t1) * 150).toFixed(1)} ${(120 - Math.sin(t1) * 150).toFixed(1)}`;
  }
  b.inkPath(1100, 80, 300, 120, arc, { vw: 300, vh: 120, color: "#1565c0" });
}

/* 15 ─ Dining philosophers Petri net */
{
  const b = add(new Board("petri-dining-philosophers", "Dining philosophers (Petri net)", "Source: E. W. Dijkstra's problem (1965) in the Petri-net form used by Reisig, 'Petri Nets: An Introduction' (1985).", "40 arcs on a ring of 15 places and 10 transitions drawn as 14 px bars, rounded routes squeezing between close obstacles, token glyphs in labels."));
  const P = 5;
  const at = (r, deg) => [Math.round(r * Math.cos((deg * Math.PI) / 180)), Math.round(r * Math.sin((deg * Math.PI) / 180))];
  const place = (r, deg, t) => {
    const [x, y] = at(r, deg);
    return b.ellipse(x - 40, y - 40, 80, 80, t, { color: "#ffffff", size: 13 });
  };
  const trans = (r, deg, t) => {
    const [x, y] = at(r, deg);
    const id = b.shape(x - 7, y - 30, 14, 60, "", { color: "#424242" });
    b.text(x + 10, y - 10, 70, 22, t, { size: 12 });
    return id;
  };
  const think = [], eat = [], take = [], rel = [], fork = [];
  for (let i = 0; i < P; i++) {
    const deg = -90 + i * 72;
    think.push(place(640, deg, `think ${i + 1}\n●`));
    take.push(trans(470, deg - 16, `take ${i + 1}`));
    eat.push(place(320, deg, `eat ${i + 1}`));
    rel.push(trans(470, deg + 16, `put ${i + 1}`));
    fork.push(place(560, deg + 36, `fork ${i + 1}\n●`));
  }
  for (let i = 0; i < P; i++) {
    const left = fork[(i + P - 1) % P];
    const right = fork[i];
    const r = (a, z) => b.link(a, z, { route: "rounded", color: "#212121" });
    r(think[i], take[i]); r(left, take[i]); r(right, take[i]); r(take[i], eat[i]);
    r(eat[i], rel[i]); r(rel[i], think[i]); r(rel[i], left); r(rel[i], right);
  }
}

/* 16 ─ Periodic table */
{
  const b = add(new Board("periodic-table", "Periodic table of the elements", "Source: IUPAC Periodic Table of the Elements (2022), 118 elements.", "118 small shapes whose three-line labels must be shrunk to fit at once (long names like Rutherfordium in an 84 px cell), the lanthanide/actinide rows."));
  const names = "H Hydrogen,He Helium,Li Lithium,Be Beryllium,B Boron,C Carbon,N Nitrogen,O Oxygen,F Fluorine,Ne Neon,Na Sodium,Mg Magnesium,Al Aluminium,Si Silicon,P Phosphorus,S Sulfur,Cl Chlorine,Ar Argon,K Potassium,Ca Calcium,Sc Scandium,Ti Titanium,V Vanadium,Cr Chromium,Mn Manganese,Fe Iron,Co Cobalt,Ni Nickel,Cu Copper,Zn Zinc,Ga Gallium,Ge Germanium,As Arsenic,Se Selenium,Br Bromine,Kr Krypton,Rb Rubidium,Sr Strontium,Y Yttrium,Zr Zirconium,Nb Niobium,Mo Molybdenum,Tc Technetium,Ru Ruthenium,Rh Rhodium,Pd Palladium,Ag Silver,Cd Cadmium,In Indium,Sn Tin,Sb Antimony,Te Tellurium,I Iodine,Xe Xenon,Cs Caesium,Ba Barium,La Lanthanum,Ce Cerium,Pr Praseodymium,Nd Neodymium,Pm Promethium,Sm Samarium,Eu Europium,Gd Gadolinium,Tb Terbium,Dy Dysprosium,Ho Holmium,Er Erbium,Tm Thulium,Yb Ytterbium,Lu Lutetium,Hf Hafnium,Ta Tantalum,W Tungsten,Re Rhenium,Os Osmium,Ir Iridium,Pt Platinum,Au Gold,Hg Mercury,Tl Thallium,Pb Lead,Bi Bismuth,Po Polonium,At Astatine,Rn Radon,Fr Francium,Ra Radium,Ac Actinium,Th Thorium,Pa Protactinium,U Uranium,Np Neptunium,Pu Plutonium,Am Americium,Cm Curium,Bk Berkelium,Cf Californium,Es Einsteinium,Fm Fermium,Md Mendelevium,No Nobelium,Lr Lawrencium,Rf Rutherfordium,Db Dubnium,Sg Seaborgium,Bh Bohrium,Hs Hassium,Mt Meitnerium,Ds Darmstadtium,Rg Roentgenium,Cn Copernicium,Nh Nihonium,Fl Flerovium,Mc Moscovium,Lv Livermorium,Ts Tennessine,Og Oganesson".split(",").map((s) => s.split(" "));
  const sets = { alkali: [3, 11, 19, 37, 55, 87], earth: [4, 12, 20, 38, 56, 88], noble: [2, 10, 18, 36, 54, 86, 118], halogen: [9, 17, 35, 53, 85, 117], metalloid: [5, 14, 32, 33, 51, 52], nonmetal: [1, 6, 7, 8, 15, 16, 34] };
  const colors = { alkali: "#ffccbc", earth: "#ffe0b2", noble: "#d1c4e9", halogen: "#b2ebf2", metalloid: "#dcedc8", nonmetal: "#c8e6c9", lanthanide: "#f8bbd0", actinide: "#e1bee7", transition: "#bbdefb", post: "#cfd8dc" };
  const pos = (z) => {
    if (z === 1) return [1, 1];
    if (z === 2) return [1, 18];
    const starts = [[3, 2], [11, 3], [19, 4], [37, 5], [55, 6], [87, 7]];
    const [start, period] = starts.filter(([s]) => z >= s).pop();
    const k = z - start;
    if (period <= 3) return [period, k < 2 ? k + 1 : k + 11];
    if (period <= 5) return [period, k + 1];
    if (k < 2) return [period, k + 1];
    if (k < 17) return [period + 3, k + 1];
    return [period, k - 13];
  };
  names.forEach(([sym, name], i) => {
    const z = i + 1;
    const [row, col] = pos(z);
    const cat = Object.keys(sets).find((k) => sets[k].includes(z)) ?? (z >= 57 && z <= 71 ? "lanthanide" : z >= 89 && z <= 103 ? "actinide" : col >= 3 && col <= 12 ? "transition" : "post");
    b.shape((col - 1) * 90, (row - 1) * 90 + (row > 7 ? 30 : 0), 84, 84, `${z}\n${sym}\n${name}`, { color: colors[cat], size: 18 });
  });
}

/* 17 ─ Ishikawa diagram */
{
  const b = add(new Board("ishikawa", "Ishikawa (fishbone) diagram, 6M", "Source: Kaoru Ishikawa, 'Guide to Quality Control' (1968); the 6M cause-and-effect layout.", "bones as chains of connectors through zero-size anchors (an arrowhead at every joint, since connectors cannot be headless), two bones meeting in one anchor, a spine drawn as a 0 px-tall ink line."));
  const head = b.shape(1120, 260, 240, 120, "Effect:\nscratched housings", { color: "#f48fb1" });
  b.inkPath(80, 320, 1040, 0, "M0 0L1040 0", { vw: 1040, vh: 0, width: 4 });
  const spineEnd = b.anchor(1080, 320);
  b.link(spineEnd, head, { color: "#212121" });
  const cats = [["Man", 140, 40, 300, ["Training", "Fatigue"]], ["Machine", 460, 40, 620, ["Worn fixture", "Spindle runout"]], ["Method", 780, 40, 940, ["No handling SOP"]],
    ["Material", 140, 540, 300, ["Soft alloy batch"]], ["Measurement", 460, 540, 620, ["Gauge not calibrated", "Visual check only"]], ["Mother Nature", 780, 540, 940, ["Dust", "Humidity"]]];
  for (const [t, x, y, sx, causes] of cats) {
    const cat = b.shape(x, y, 170, 60, t, { color: "#ffffff" });
    const spine = b.anchor(sx, 320);
    const mid = b.anchor((x + 85 + sx) / 2, (y + 30 + 320) / 2);
    b.link(cat, mid, { color: "#212121", ends: "none" });
    b.link(mid, spine, { color: "#212121" });
    causes.forEach((c, i) => b.link(b.text((x + 85 + sx) / 2 - 220, (y + 30 + 320) / 2 - 20 + (i ? (y < 320 ? -50 : 50) : 0), 180, 30, c, { size: 14 }), mid, { color: "#757575", ends: "none" }));
  }
}

/* 18 ─ Unix history */
{
  const b = add(new Board("unix-history", "Unix history (simplified family tree)", "Source: Éric Lévénez, 'Unix History' chart, and Wikipedia 'Unix-history-simple.svg'.", "a 3 400 px tall timeline with 36 nodes and 40 angled edges that cross several columns (Minix ← V6, Darwin ← FreeBSD/NeXTSTEP), year labels as obstacles along the side."));
  const Y = (y) => (y - 1969) * 85;
  const col = { r: 0, bsd: 330, bsd2: 600, sv: 900, com: 1190, gnu: 1500, apple: 1800 };
  const n = {};
  const node = (k, t, year, c) => (n[k] = b.shape(col[c], Y(year), 220, 56, `${t} (${year})`, { color: { r: "#ffe0b2", bsd: "#ffcdd2", bsd2: "#ffcdd2", sv: "#c5cae9", com: "#d1c4e9", gnu: "#c8e6c9", apple: "#e0e0e0" }[c], size: 15 }));
  for (let y = 1969; y <= 2010; y += 2) b.text(-200, Y(y) + 10, 80, 30, String(y), { color: "#9e9e9e" });
  node("unics", "Unics", 1969, "r"); node("v1", "UNIX V1–V4", 1971, "r"); node("v5", "UNIX V5", 1974, "r"); node("v6", "UNIX V6", 1975, "r");
  node("bsd1", "1BSD", 1978, "bsd"); node("v7", "UNIX V7", 1979, "r"); node("bsd2", "2BSD", 1979, "bsd2"); node("bsd3", "3BSD", 1980, "bsd");
  node("xenix", "Xenix", 1980, "com"); node("bsd41", "4.1BSD", 1981, "bsd"); node("sys3", "System III", 1981, "sv"); node("sunos", "SunOS", 1982, "bsd2");
  node("sysv", "System V", 1983, "sv"); node("bsd42", "4.2BSD", 1983, "bsd"); node("gnu", "GNU Project", 1983, "gnu"); node("hpux", "HP-UX", 1984, "com");
  node("aix", "AIX", 1986, "com"); node("bsd43", "4.3BSD", 1986, "bsd"); node("minix", "Minix", 1987, "gnu"); node("svr4", "System V R4", 1988, "sv");
  node("next", "NeXTSTEP", 1989, "apple"); node("linux", "Linux", 1991, "gnu"); node("bsd386", "386BSD", 1992, "bsd2"); node("solaris", "Solaris", 1992, "sv");
  node("netbsd", "NetBSD", 1993, "bsd2"); node("freebsd", "FreeBSD", 1993, "bsd"); node("bsd44", "4.4BSD", 1994, "bsd"); node("openbsd", "OpenBSD", 1995, "bsd2");
  node("darwin", "Darwin", 2000, "apple"); node("macosx", "Mac OS X", 2001, "apple"); node("dragonfly", "DragonFly BSD", 2003, "bsd"); node("ios", "iOS", 2007, "apple");
  node("android", "Android", 2008, "gnu"); node("opensolaris", "OpenSolaris", 2008, "sv"); node("illumos", "illumos", 2010, "sv");
  for (const [a, z] of [["unics", "v1"], ["v1", "v5"], ["v5", "v6"], ["v6", "bsd1"], ["v6", "v7"], ["bsd1", "bsd2"], ["v7", "bsd3"], ["bsd2", "bsd3"], ["v7", "xenix"], ["v7", "sys3"], ["bsd3", "bsd41"], ["sys3", "sysv"], ["bsd41", "sunos"], ["bsd41", "bsd42"], ["sysv", "hpux"], ["sysv", "aix"], ["bsd42", "bsd43"], ["sysv", "svr4"], ["sunos", "svr4"], ["bsd43", "svr4"], ["bsd43", "next"], ["bsd43", "bsd386"], ["bsd43", "bsd44"], ["bsd386", "netbsd"], ["bsd386", "freebsd"], ["bsd44", "freebsd"], ["bsd44", "netbsd"], ["netbsd", "openbsd"], ["svr4", "solaris"], ["v6", "minix"], ["minix", "linux"], ["gnu", "linux"], ["freebsd", "darwin"], ["next", "darwin"], ["darwin", "macosx"], ["freebsd", "dragonfly"], ["darwin", "ios"], ["linux", "android"], ["solaris", "opensolaris"], ["opensolaris", "illumos"]])
    b.link(n[a], n[z], { route: "angled" });
}

/* 19 ─ Kubernetes components */
{
  const b = add(new Board("kubernetes-components", "Components of Kubernetes", "Source: kubernetes.io, 'Kubernetes Components' (cluster architecture figure).", "frames nested four deep (cluster › node › pod › containers), connectors between items in different nested frames, a connector from a frame to a box inside it and from a box to a frame."));
  b.frame(0, 0, 1900, 1200, "Kubernetes cluster");
  b.frame(40, 70, 820, 470, "Control plane", { color: "#e3f2fd" });
  const api = b.shape(320, 260, 220, 80, "kube-apiserver", { color: "#90caf9" });
  const etcd = b.ellipse(80, 400, 180, 90, "etcd", { color: "#ffffff" });
  const sched = b.shape(80, 120, 200, 70, "kube-scheduler", { color: "#bbdefb" });
  const cm = b.shape(330, 120, 200, 70, "kube-controller-manager", { color: "#bbdefb" });
  const ccm = b.shape(600, 120, 220, 70, "cloud-controller-manager", { color: "#bbdefb" });
  const cloud = b.ellipse(2050, 100, 220, 110, "Cloud provider API", { color: "#ffffff" });
  b.link(api, etcd, { route: "angled" });
  for (const x of [sched, cm, ccm]) b.link(x, api, { route: "angled" });
  b.link(ccm, cloud, { route: "angled" });
  const cp = b.items.find((i) => i.text === "Control plane").id;
  for (let k = 0; k < 3; k++) {
    const x = 40 + k * 620;
    const node = b.frame(x, 640, 580, 520, `Node ${k + 1}`, { color: "#f1f8e9" });
    const kubelet = b.shape(x + 30, 680, 220, 70, "kubelet", { color: "#a5d6a7" });
    const proxy = b.shape(x + 320, 680, 220, 70, "kube-proxy", { color: "#a5d6a7" });
    const pod = b.frame(x + 30, 820, 520, 300, `Pod ${k + 1}`, { color: "#fffde7" });
    const c1 = b.shape(x + 60, 860, 200, 90, "container\n(app)", { color: "#ffffff" });
    b.shape(x + 300, 860, 220, 90, "container\n(sidecar)", { color: "#ffffff" });
    b.shape(x + 60, 1000, 460, 80, "volume: config", { color: "#f5f5f5" });
    b.link(kubelet, api, { route: "angled" });
    b.link(proxy, api, { route: "angled" });
    b.link(kubelet, pod, { route: "angled" });
    if (k === 0) {
      b.link(node, c1, { route: "angled" });
      b.link(cp, node, { route: "angled", label: "schedules" });
    }
  }
}

/* 20 ─ C4 container diagram */
{
  const b = add(new Board("c4-internet-banking", "C4 container diagram: Internet Banking System", "Source: Simon Brown, c4model.com, the 'Internet Banking System' example (container diagram).", "long multi-line relationship labels (wider and taller than the 200×60 label box), boxes with three-part text, a system boundary frame, a dark-blue colour scheme that light-only fills cannot reproduce."));
  const box = (x, y, t, kind, desc, color = "#bbdefb") => b.shape(x, y, 300, 180, `${t}\n[${kind}]\n\n${desc}`, { color, size: 15 });
  const cust = box(560, -320, "Personal Banking Customer", "Person", "A customer of the bank, with personal bank accounts.", "#90caf9");
  b.frame(0, 0, 1460, 1060, "Internet Banking System [Software System]");
  const web = box(60, 60, "Web Application", "Container: Java and Spring MVC", "Delivers the static content and the Internet banking single page application.");
  const spa = box(560, 60, "Single-Page Application", "Container: JavaScript and Angular", "Provides all of the Internet banking functionality to customers via their web browser.");
  const mob = box(1080, 60, "Mobile App", "Container: Xamarin", "Provides a limited subset of the Internet banking functionality to customers via their mobile device.");
  const apiApp = box(560, 420, "API Application", "Container: Java and Spring MVC", "Provides Internet banking functionality via a JSON/HTTPS API.");
  const db = b.ellipse(560, 780, 300, 200, "Database\n[Container: Oracle Database Schema]\n\nStores user registration information, hashed authentication credentials, access logs, etc.", { color: "#bbdefb", size: 15 });
  const mail = box(1620, 420, "E-mail System", "Software System", "The internal Microsoft Exchange e-mail system.", "#e0e0e0");
  const main = box(1620, 780, "Mainframe Banking System", "Software System", "Stores all of the core banking information about customers, accounts, transactions, etc.", "#e0e0e0");
  b.link(cust, web, { label: "Visits bigbank.com/ib using\n[HTTPS]" });
  b.link(cust, spa, { label: "Views account balances, and makes payments using" });
  b.link(cust, mob, { label: "Views account balances, and makes payments using" });
  b.link(web, spa, { label: "Delivers to the customer's web browser" });
  b.link(spa, apiApp, { label: "Makes API calls to\n[JSON/HTTPS]" });
  b.link(mob, apiApp, { label: "Makes API calls to\n[JSON/HTTPS]" });
  b.link(apiApp, db, { label: "Reads from and writes to\n[JDBC]" });
  b.link(apiApp, main, { label: "Makes API calls to\n[XML/HTTPS]" });
  b.link(apiApp, mail, { label: "Sends e-mail using\n[SMTP]" });
  b.link(mail, cust, { label: "Sends e-mails to" });
}

/* 21 ─ ATM use cases */
{
  const b = add(new Board("atm-use-cases", "ATM system (UML use case diagram)", "Source: the ATM case study used throughout UML teaching (e.g. Bjork, 'ATM Simulation', Gordon College; Rumbaugh et al. OMT).", "stick-figure actors drawn in ink as connector ends (ink is not a routing obstacle), «include»/«extend» labels, a system boundary frame crossed by connectors, associations that need no arrowhead."));
  b.frame(300, 0, 760, 900, "ATM System");
  const uc = (x, y, t) => b.ellipse(x, y, 240, 80, t, { color: "#ffffff" });
  const withdraw = uc(360, 40, "Withdraw cash");
  const balance = uc(360, 170, "Check balance");
  const deposit = uc(360, 300, "Deposit funds");
  const transfer = uc(360, 430, "Transfer funds");
  const auth = uc(760, 240, "Authenticate");
  const receipt = uc(760, 40, "Print receipt");
  const maint = uc(360, 640, "Perform maintenance");
  const repair = uc(360, 770, "Repair");
  const actor = (x, y, t) => {
    const id = b.stickFigure(x, y);
    b.text(x - 30, y + 116, 120, 30, t);
    return id;
  };
  const cust = actor(80, 220, "Customer");
  const bank = actor(1200, 220, "Bank");
  const tech = actor(80, 660, "Technician");
  for (const u of [withdraw, balance, deposit, transfer]) {
    b.link(cust, u, { ends: "none" });
    b.link(u, auth, { label: "«include»", color: "#9e9e9e" });
    b.link(bank, u, { ends: "none" });
  }
  b.link(receipt, withdraw, { label: "«extend»", color: "#9e9e9e" });
  b.link(tech, maint, { ends: "none" });
  b.link(tech, repair, { ends: "none" });
}

/* 22 ─ Darwin's tree of life sketch */
{
  const b = add(new Board("darwin-i-think", "Darwin's 'I think' tree (Notebook B, 1837)", "Source: Charles Darwin, Notebook B: Transmutation of species (1837–1838), p. 36 (Cambridge University Library, public domain).", "a hand-drawn tree as ~70 ink strokes, crossbars at living tips that are exactly horizontal (ink with h = 0 and a 0-height viewBox), letters placed next to tips, a long two-line caption."));
  const rand = seeded(1837);
  const tips = [];
  const grow = (x, y, angle, len, depth) => {
    const x2 = x + Math.cos(angle) * len;
    const y2 = y - Math.sin(angle) * len;
    const mx = (x + x2) / 2 + (rand() - 0.5) * 12;
    const my = (y + y2) / 2 + (rand() - 0.5) * 12;
    b.stroke([[x, y], [mx, my], [x2, y2]], { width: 2.2, color: "#3e2723" });
    if (depth === 0) {
      tips.push([x2, y2]);
      if (rand() < 0.6) b.inkPath(x2 - 8, y2, 16, 0, "M0 0L16 0", { vw: 16, vh: 0, width: 2.2, color: "#3e2723" });
      return;
    }
    const n = 2 + (rand() < 0.3 ? 1 : 0);
    for (let i = 0; i < n; i++) grow(x2, y2, angle + (i - (n - 1) / 2) * 0.55 + (rand() - 0.5) * 0.3, len * (0.62 + rand() * 0.2), depth - 1);
  };
  grow(300, 600, Math.PI / 2 + 0.2, 150, 4);
  b.text(120, 590, 40, 40, "1", { size: 28 });
  b.text(-40, 0, 260, 70, "I think", { size: 48 });
  ["A", "B", "C", "D"].forEach((t, i) => {
    const [x, y] = tips[Math.floor(((i + 0.5) * tips.length) / 4)];
    b.text(x + 10, y - 40, 40, 40, t, { size: 28 });
  });
  b.text(520, 560, 520, 90, "Case must be that one generation then should be as many living as now. To do this & to have many species in same genus (as is) requires extinction.", { size: 15, color: "#5d4037" });
}

/* 23 ─ TCP header */
{
  const b = add(new Board("tcp-header", "TCP header format (RFC 793, §3.1)", "Source: RFC 793 (1981), §3.1 'Header Format'.", "bit fields as shapes one bit (28 px) wide: the 12 px label padding leaves 4 px for text, so URG/ACK/PSH/RST/SYN/FIN break into single letters and get clipped; a 32-cell bit ruler."));
  const bit = 28;
  for (let i = 0; i < 32; i++) b.text(i * bit, -36, bit, 30, String(i), { size: 12, color: "#757575" });
  const rows = [
    [["Source Port", 16], ["Destination Port", 16]],
    [["Sequence Number", 32]],
    [["Acknowledgment Number", 32]],
    [["Data Offset", 4], ["Reserved", 6], ["URG", 1], ["ACK", 1], ["PSH", 1], ["RST", 1], ["SYN", 1], ["FIN", 1], ["Window", 16]],
    [["Checksum", 16], ["Urgent Pointer", 16]],
    [["Options", 24], ["Padding", 8]],
    [["data", 32]],
  ];
  rows.forEach((fields, r) => {
    let x = 0;
    for (const [t, bits] of fields) {
      b.shape(x, r * 56, bits * bit, 56, t, { color: bits === 1 ? "#ffe0b2" : "#ffffff", size: 18 });
      x += bits * bit;
    }
  });
}

/* 24 ─ Solar system to scale */
{
  const b = add(new Board("solar-system-to-scale", "The solar system to scale (1 px = 1 000 km)", "Source: NASA Planetary Fact Sheet (semi-major axes and diameters), drawn at 1 px = 1 000 km.", "coordinates up to 5.9 million px and one item at 9 999 000 (near the 10 M limit), bodies smaller than MIN_SIZE (Moon 3.5 px, Pluto 2.4 px), connectors millions of px long, a board far larger than the 0.1 minimum zoom can show; Voyager 1 at its true distance is outside the limit and must be skipped on import."));
  const sun = b.ellipse(-696, -696, 1392, 1392, "Sun", { color: "#ffd54f", size: 96 });
  const bodies = [["Mercury", 57909, 4.879], ["Venus", 108209, 12.104], ["Earth", 149598, 12.756], ["Mars", 227939, 6.792], ["Jupiter", 778570, 142.984], ["Saturn", 1433530, 120.536], ["Uranus", 2872460, 51.118], ["Neptune", 4495060, 49.528], ["Pluto", 5906380, 2.377]];
  for (const [name, d, size] of bodies) {
    const id = b.ellipse(d - size / 2, -size / 2, size, size, "", { color: "#90caf9" });
    b.link(b.text(d - 100, -400, 200, 40, name, { size: 24 }), id);
    if (name === "Earth") {
      const moon = b.ellipse(d + 384.4 - 1.74, -1.74, 3.475, 3.475, "", { color: "#e0e0e0" });
      b.link(b.text(d + 300, 200, 200, 40, "Moon", { size: 24 }), moon);
    }
  }
  b.link(b.text(-300, -1000, 600, 40, "Sun (1 392 px)", { size: 24 }), sun);
  b.text(9_999_000, 0, 600, 40, "9 999 000 px: the edge of what Tafel stores", { size: 24 });
  b.text(24_900_000, 0, 600, 40, "Voyager 1 (24.9 billion km, Dec 2026)", { size: 24 });
}

/* 25 ─ UN principal organs in six languages */
{
  const b = add(new Board("un-six-languages", "United Nations principal organs in its six official languages", "Source: Charter of the United Nations, Art. 7; organ names in Arabic, Chinese, English, French, Russian and Spanish as used on un.org.", "right-to-left Arabic mixed with left-to-right scripts in one label, CJK, Cyrillic, long French/Spanish names that wrap, an Arabic frame title (nowrap ellipsis, which side?), emoji with skin-tone and ZWJ sequences."));
  const org = [
    ["General Assembly", "الجمعية العامة", "大会", "Assemblée générale", "Генеральная Ассамблея", "Asamblea General"],
    ["Security Council", "مجلس الأمن", "安全理事会", "Conseil de sécurité", "Совет Безопасности", "Consejo de Seguridad"],
    ["Economic and Social Council", "المجلس الاقتصادي والاجتماعي", "经济及社会理事会", "Conseil économique et social", "Экономический и Социальный Совет", "Consejo Económico y Social"],
    ["Trusteeship Council", "مجلس الوصاية", "托管理事会", "Conseil de tutelle", "Совет по Опеке", "Consejo de Administración Fiduciaria"],
    ["International Court of Justice", "محكمة العدل الدولية", "国际法院", "Cour internationale de Justice", "Международный Суд", "Corte Internacional de Justicia"],
    ["Secretariat", "الأمانة العامة", "秘书处", "Secrétariat", "Секретариат", "Secretaría"],
  ];
  b.frame(-40, -40, 2080, 900, "الأمم المتحدة · 联合国 · United Nations · Organisation des Nations Unies · Организация Объединённых Наций · Naciones Unidas");
  const charter = b.shape(760, 0, 480, 120, "ميثاق الأمم المتحدة\nCharter of the United Nations\n联合国宪章", { color: "#bbdefb", size: 18 });
  org.forEach((names, i) => {
    const id = b.shape(i * 340, 360, 300, 260, names.join("\n"), { color: "#e3f2fd", size: 16 });
    b.link(charter, id, { route: "rounded", label: `المادة ٧ · Art. 7 (${i + 1})` });
  });
  b.sticky(0, 700, 300, 120, "🇺🇳 🕊️ 👩🏽‍⚖️ 👨‍👩‍👧‍👦\nZWJ & flags", { size: 24 });
  b.sticky(340, 700, 300, 120, "Z̤͔ͧ̑̓ä͖̭̈̇lͮ̒ͫǧ̗͚̚o̙̔ͮ̇͐̇ (combining marks)", { size: 24, color: "#ffcc80" });
  b.text(700, 720, 600, 40, "‏מזכירות‏ — שפה שאינה רשמית (Hebrew, RTL)", { size: 20 });
}

/* 26 ─ Wheatstone bridge */
{
  const b = add(new Board("wheatstone-bridge", "Wheatstone bridge (circuit schematic)", "Source: S. H. Christie (1833) / C. Wheatstone (1843); the textbook diamond schematic.", "a circuit as a ring of junction dots (12 px) and components, so every wire is a connector with an arrowhead; angled routes in a tight diamond, a battery wire that must go around the whole bridge."));
  const j = (x, y) => b.ellipse(x - 6, y - 6, 12, 12, "", { color: "#424242" });
  const res = (x, y, t) => b.shape(x, y, 90, 40, t, { color: "#ffffff" });
  const A = j(300, 0), B = j(0, 300), C = j(600, 300), D = j(300, 600);
  const r1 = res(105, 130, "R1"), r2 = res(405, 130, "R2"), r3 = res(105, 430, "R3"), rx = res(405, 430, "Rx");
  const g = b.ellipse(270, 270, 60, 60, "G", { color: "#ffffff" });
  const bat = b.shape(-260, 260, 50, 80, "+\nE\n−", { color: "#ffffff", size: 14 });
  const w = (a, z) => b.link(a, z, { route: "angled", color: "#212121", ends: "none" });
  w(A, r1); w(r1, B); w(A, r2); w(r2, C); w(B, r3); w(r3, D); w(C, rx); w(rx, D); w(B, g); w(g, C); w(bat, A); w(D, bat);
}

/* 27 ─ Bitcoin whitepaper figures */
{
  const b = add(new Board("bitcoin-whitepaper", "Bitcoin whitepaper: transactions and Merkle tree", "Source: Satoshi Nakamoto, 'Bitcoin: A Peer-to-Peer Electronic Cash System' (2008), §2 'Transactions' and §7 'Reclaiming Disk Space'.", "shapes nested inside shapes (the container's own centred label ends up under its children), connectors between children of different containers, a binary tree drawn bottom-up."));
  for (let k = 0; k < 3; k++) {
    const x = k * 420;
    b.shape(x, 0, 300, 330, "Transaction", { color: "#f5f5f5" });
    b.shape(x + 20, 30, 260, 60, `Owner ${k + 1}'s\nPublic Key`, { color: "#ffffff" });
    b.ellipse(x + 20, 130, 260, 60, "Hash", { color: "#ffffff" });
    b.shape(x + 20, 240, 260, 60, `Owner ${k}'s\nSignature`, { color: "#ffffff" });
    b.ellipse(x + 20, 420, 260, 60, `Owner ${k}'s\nPrivate Key`, { color: "#fff9c4" });
  }
  const byText = (t, nth = 0) => b.items.filter((i) => i.text === t)[nth].id;
  for (let k = 0; k < 2; k++) {
    b.link(byText(`Owner ${k + 1}'s\nPublic Key`), byText("Hash", k + 1), { route: "rounded" });
    b.link(byText("Hash", k + 1), byText(`Owner ${k + 1}'s\nSignature`), { route: "rounded" });
    b.link(byText(`Owner ${k + 1}'s\nPrivate Key`), byText(`Owner ${k + 1}'s\nSignature`), { route: "rounded", label: "Sign" });
    b.link(byText(`Owner ${k + 1}'s\nPublic Key`), byText(`Owner ${k + 1}'s\nSignature`), { label: "Verify", color: "#9e9e9e" });
  }
  b.shape(0, 640, 900, 200, "Block Header (Block Hash)", { color: "#f5f5f5", size: 20 });
  b.shape(30, 700, 200, 60, "Prev Hash", { color: "#ffffff" });
  b.shape(260, 700, 200, 60, "Nonce", { color: "#ffffff" });
  const root = b.shape(560, 700, 300, 60, "Root Hash", { color: "#ffffff" });
  const h01 = b.ellipse(260, 920, 200, 60, "Hash01", { color: "#ffffff" });
  const h23 = b.ellipse(660, 920, 200, 60, "Hash23", { color: "#ffffff" });
  b.link(h01, root, { route: "angled" });
  b.link(h23, root, { route: "angled" });
  for (let i = 0; i < 4; i++) {
    const h = b.ellipse(80 + i * 220, 1080, 180, 60, `Hash${i}`, { color: "#ffffff" });
    const tx = b.shape(80 + i * 220, 1220, 180, 60, `Tx${i}`, { color: "#e3f2fd" });
    b.link(tx, h, { route: "angled" });
    b.link(h, i < 2 ? h01 : h23, { route: "angled" });
  }
}

/* 28 ─ Taxonomy of Homo sapiens */
{
  const b = add(new Board("taxonomy-nested-frames", "Taxonomy of Homo sapiens (frames nested 8 deep)", "Source: Linnaean classification of Homo sapiens (Linnaeus, Systema Naturae, 1758; ranks per ITIS).", "frames nested eight deep with siblings at each level; the right copy nests with 6 px margins so each frame's title band sits on its parent's, plus a frame with exactly its parent's box and a title too long for its frame."));
  const ranks = [["Domain Eukarya — organisms whose cells have a nucleus enclosed within membranes", ["Bacteria", "Archaea"]], ["Kingdom Animalia", ["Plantae", "Fungi"]], ["Phylum Chordata", ["Arthropoda", "Mollusca"]], ["Class Mammalia", ["Aves", "Reptilia"]], ["Order Primates", ["Carnivora", "Rodentia"]], ["Family Hominidae", ["Hylobatidae", "Cercopithecidae"]], ["Genus Homo", ["Pan", "Gorilla"]], ["Species", ["H. neanderthalensis †"]]];
  const nest = (x0, inset, top, same) => {
    let box = { x: x0, y: 0, w: 1700, h: 1300 };
    ranks.forEach(([t, siblings], i) => {
      b.frame(box.x, box.y, box.w, box.h, t, { color: ["#eceff1", "#e3f2fd", "#e8f5e9", "#fff8e1", "#fce4ec", "#ede7f6", "#e0f7fa", "#fffde7"][i] });
      if (same && i === 5) b.frame(box.x, box.y, box.w, box.h, "Subfamily Homininae", { color: "#ede7f6" });
      siblings.forEach((s, k) => b.sticky(box.x + box.w - 130, box.y + top + 10 + k * 70, 120, 60, s, { size: 14, color: "#ffffff" }));
      box = { x: box.x + inset, y: box.y + top, w: box.w - inset - 140, h: box.h - top - inset };
    });
    b.sticky(box.x + 10, box.y + 10, 160, 100, "Homo sapiens", { size: 18 });
  };
  nest(0, 24, 60, false);
  nest(1900, 6, 6, true);
}

/* 29 ─ Hasse diagrams */
{
  const b = add(new Board("hasse-diagrams", "Hasse diagrams: P({x,y,z}) and divisors of 60", "Source: the standard examples in Davey & Priestley, 'Introduction to Lattices and Order' (2002).", "set notation (∅, braces) as labels, edges that must stay straight and parallel, many edges into the top element; also checks that straight connectors between same-level neighbours never touch."));
  const sets = { "∅": [300, 600], "{x}": [100, 400], "{y}": [300, 400], "{z}": [500, 400], "{x,y}": [100, 200], "{x,z}": [300, 200], "{y,z}": [500, 200], "{x,y,z}": [300, 0] };
  const id = {};
  for (const [t, [x, y]] of Object.entries(sets)) id[t] = b.ellipse(x - 50, y - 25, 100, 50, t, { color: "#ffffff" });
  const subset = (a, z) => [...a.replace(/[{}∅]/g, "")].filter((c) => c !== ",").every((c) => z.includes(c));
  const size = (t) => t.replace(/[{}∅,]/g, "").length;
  for (const a of Object.keys(sets)) for (const z of Object.keys(sets)) if (size(z) === size(a) + 1 && subset(a, z)) b.link(id[a], id[z], { color: "#212121", ends: "none" });
  const divs = [1, 2, 3, 5, 4, 6, 10, 15, 12, 20, 30, 60];
  const level = (n) => { let k = 0; for (let p = 2; n > 1; ) { if (n % p === 0) { n /= p; k++; } else p++; } return k; };
  const byLevel = {};
  const did = {};
  for (const d of divs) (byLevel[level(d)] ??= []).push(d);
  for (const [lv, ds] of Object.entries(byLevel)) ds.forEach((d, i) => (did[d] = b.ellipse(900 + i * 160 - (ds.length - 1) * 80 + 240, 600 - lv * 150, 70, 46, String(d), { color: "#ffffff" })));
  for (const a of divs) for (const z of divs) if (z % a === 0 && [2, 3, 5].includes(z / a)) b.link(did[a], did[z], { color: "#212121", ends: "none" });
}

writeBoards(new URL("./boards", import.meta.url).pathname, boards);
const rows = boards.map((b) => `| [${b.file.replace(".tafel.json", "")}](boards/${b.file}) | ${b.name} | ${b.items.length} | ${b.stresses} |`);
writeFileSync(new URL("./boards.md", import.meta.url).pathname, `| Board | Diagram | Items | What it stresses |\n| --- | --- | --- | --- |\n${rows.join("\n")}\n`);
console.log(`${boards.length} boards, ${boards.reduce((n, b) => n + b.items.length, 0)} items`);

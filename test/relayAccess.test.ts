import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type WebSocket from "ws";
import { answerTo, boardId, configOf, connect, logins, startRelay, verifierOf, writeBoard, type Relay } from "./relay";

let relay: Relay;

beforeEach(async () => {
  relay = await startRelay();
});

afterEach(async () => {
  await relay.stop();
});

describe("limiting failed logins", () => {
  const MAX_FAILURES = 10;
  const from = (forwarded: string): WebSocket.ClientOptions => ({ headers: { "x-forwarded-for": forwarded } });

  it("tells an address with too many wrong passwords to wait, also when the password is right", async () => {
    const { right, wrong } = await logins(relay);
    for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(relay.port, wrong)).toBe("denied");
    expect(await answerTo(relay.port, right)).toBe("limited");
  });

  it("limits wrong passwords sent all at once", async () => {
    const { wrong } = await logins(relay);
    const answers = await Promise.all(Array.from({ length: 3 * MAX_FAILURES }, () => answerTo(relay.port, wrong)));
    expect(answers.filter((answer) => answer === "denied")).toHaveLength(MAX_FAILURES);
  });

  it("counts by the address the proxy saw, not by one the client claims", async () => {
    const proxied = await startRelay({ env: { TRUST_PROXY: "1" } });
    try {
      const { right, wrong } = await logins(proxied);
      for (let i = 0; i < MAX_FAILURES; i++) await answerTo(proxied.port, wrong, from(`10.0.0.${i}, 198.51.100.7`));
      expect(await answerTo(proxied.port, right, from("10.0.1.1, 198.51.100.7"))).toBe("limited");
      expect(await answerTo(proxied.port, right, from("198.51.100.7, 203.0.113.9"))).toBe("welcome");
    } finally {
      await proxied.stop();
    }
  });

  it("skips the addresses of further trusted proxies", async () => {
    const proxied = await startRelay({ env: { TRUST_PROXY: "2" } });
    try {
      const { right, wrong } = await logins(proxied);
      for (let i = 0; i < MAX_FAILURES; i++) await answerTo(proxied.port, wrong, from(`10.0.0.${i}, 198.51.100.7, 192.0.2.1`));
      expect(await answerTo(proxied.port, right, from("198.51.100.7, 192.0.2.1"))).toBe("limited");
      expect(await answerTo(proxied.port, right, from("203.0.113.9, 192.0.2.1"))).toBe("welcome");
    } finally {
      await proxied.stop();
    }
  });

  it("refuses to start when TRUST_PROXY is not a number of proxies", async () => {
    await expect(startRelay({ env: { TRUST_PROXY: "yes" } })).rejects.toThrow("TRUST_PROXY");
  });
});

describe("who may connect and create", () => {
  it("refuses a page from another site, and accepts its own behind a proxy that passes on the host", async () => {
    const { right } = await logins(relay);
    const origin = "https://example.com";
    await expect(answerTo(relay.port, right, { origin })).rejects.toThrow("403");
    expect(await answerTo(relay.port, right, { origin, headers: { host: "example.com" } })).toBe("welcome");
  });

  it("refuses a board id that is no text, which would open a second copy of the board", async () => {
    const { right } = await logins(relay);
    const first = await connect(relay.port, right);
    expect(await first.next()).toMatchObject({ t: "welcome" });
    const second = await connect(relay.port, { ...right, board: [right.board] });
    expect(await new Promise<number>((resolve) => second.socket.once("close", resolve))).toBe(1003);
    await expect(second.next()).rejects.toThrow("socket closed");
    first.socket.close();
  });

  it("creates a board only with the right token, and calls a board nobody created missing", async () => {
    const withToken = await startRelay({ env: { CREATE_TOKEN: "token" } });
    try {
      const hello = { board: boardId(), verifier: verifierOf("secret") };
      expect(await answerTo(withToken.port, { ...hello, create: true, token: "guess" })).toBe("denied");
      expect(await answerTo(withToken.port, hello)).toBe("missing");
      expect(await answerTo(withToken.port, { ...hello, create: true, token: "token" })).toBe("welcome");
      expect(await answerTo(withToken.port, hello)).toBe("welcome");
    } finally {
      await withToken.stop();
    }
  });
});

describe("named create tokens", () => {
  const withEnv = async (env: Record<string, string>, test: (relay: Relay) => Promise<void>): Promise<void> => {
    const other = await startRelay({ env });
    try {
      await test(other);
    } finally {
      await other.stop();
    }
  };
  const creating = (token: string): Record<string, unknown> => ({ board: boardId(), verifier: verifierOf("secret"), create: true, token });
  it("creates a board with either of two named tokens and not with a third", async () => {
    await withEnv({ CREATE_TOKENS: "anna:first-token, team_2:second-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("first-token"))).toBe("welcome");
      expect(await answerTo(port, creating("second-token"))).toBe("welcome");
      expect(await answerTo(port, creating("third-token"))).toBe("denied");
      expect(await answerTo(port, creating("anna"))).toBe("denied");
      expect(await answerTo(port, creating(""))).toBe("denied");
      expect(await configOf(port)).toMatchObject({ createTokenRequired: true });
    });
  });

  it("still accepts CREATE_TOKEN alone, and next to named tokens", async () => {
    await withEnv({ CREATE_TOKEN: "old-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("old-token"))).toBe("welcome");
    });
    await withEnv({ CREATE_TOKEN: "old-token", CREATE_TOKENS: "anna:first-token" }, async ({ port }) => {
      expect(await answerTo(port, creating("old-token"))).toBe("welcome");
      expect(await answerTo(port, creating("first-token"))).toBe("welcome");
    });
  });

  it("logs which token created a board", async () => {
    await withEnv({ CREATE_TOKENS: "anna:first-token,ben:second-token" }, async (named) => {
      const hello = creating("first-token");
      expect(await answerTo(named.port, hello)).toBe("welcome");
      await expect.poll(() => named.output()).toContain(`Created board ${String(hello.board)} (token "anna")`);
      expect(named.output()).not.toContain("first-token");
    });
    const hello = creating("");
    expect(await answerTo(relay.port, hello)).toBe("welcome");
    await expect.poll(() => relay.output()).toContain(`Created board ${String(hello.board)}\n`);
  });

  it("requires no token without any, and says so", async () => {
    expect(await configOf(relay.port)).toMatchObject({ createTokenRequired: false });
  });

  it("refuses to start with two tokens of one name, a malformed entry or a token that is too long", { timeout: 20_000 }, async () => {
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:one,anna:two" } })).rejects.toThrow('CREATE_TOKENS names "anna" twice');
    await expect(startRelay({ env: { CREATE_TOKEN: "one", CREATE_TOKENS: "default:two" } })).rejects.toThrow('"default" twice');
    await expect(startRelay({ env: { CREATE_TOKENS: "no-colon" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: "bad name:token" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:" } })).rejects.toThrow("CREATE_TOKENS");
    await expect(startRelay({ env: { CREATE_TOKENS: `anna:${"x".repeat(257)}` } })).rejects.toThrow("CREATE_TOKENS");
  });

  it("never prints a token when it refuses to start", async () => {
    await expect(startRelay({ env: { CREATE_TOKENS: "anna:secret-one,anna:secret-two" } })).rejects.not.toThrow("secret-one");
  });
});

describe("limiting wrong passwords per board", () => {
  const MAX_FAILURES = 10;
  const MAX_ADDRESS_FAILURES = 100;

  it("keeps an address that mistyped one board's password too often out of that board only", async () => {
    const mistyped = await logins(relay);
    const other = await logins(relay);
    for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(relay.port, mistyped.wrong)).toBe("denied");
    expect(await answerTo(relay.port, mistyped.right)).toBe("limited");
    expect(await answerTo(relay.port, other.right)).toBe("welcome");
  });

  it("makes an address wait that tries wrong passwords on many boards", { timeout: 20_000 }, async () => {
    const perBoard = MAX_FAILURES - 1;
    for (let tried = 0; tried < MAX_ADDRESS_FAILURES; ) {
      const { wrong } = await logins(relay);
      for (let i = 0; i < perBoard && tried < MAX_ADDRESS_FAILURES; i++, tried++) expect(await answerTo(relay.port, wrong)).toBe("denied");
    }
    expect(await answerTo(relay.port, (await logins(relay)).right)).toBe("limited");
  });

  it("still counts wrong create tokens by address, whatever board they name, but lets that address join boards", async () => {
    const withToken = await startRelay({ env: { CREATE_TOKEN: "token" } });
    try {
      const guess = (): Record<string, unknown> => ({ board: boardId(), verifier: verifierOf("secret"), create: true, token: "guess" });
      for (let i = 0; i < MAX_FAILURES; i++) expect(await answerTo(withToken.port, guess())).toBe("denied");
      expect(await answerTo(withToken.port, { ...guess(), token: "token" })).toBe("limited");
      expect(await answerTo(withToken.port, (await logins(withToken)).right)).toBe("welcome");
    } finally {
      await withToken.stop();
    }
  });

  it("warns once when a proxy's header arrives although TRUST_PROXY is 0", async () => {
    const { right } = await logins(relay);
    const proxied = { headers: { "x-forwarded-for": "203.0.113.9" } };
    expect(await answerTo(relay.port, right)).toBe("welcome");
    expect(relay.output()).not.toContain("X-Forwarded-For");
    expect(await answerTo(relay.port, right, proxied)).toBe("welcome");
    expect(await answerTo(relay.port, right, proxied)).toBe("welcome");
    expect(relay.output().split("X-Forwarded-For")).toHaveLength(2);
    expect(relay.output()).toContain("TRUST_PROXY");
  });
});

describe("a wrong password", () => {
  it("is turned away before the board's log is read", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const log = join(relay.dataDir, `${id}.log`);
    await rm(log);
    await mkdir(log);
    expect(await answerTo(relay.port, { board: id, verifier: verifierOf("wrong") })).toBe("denied");
  });

  it("is still turned away while the board is open", async () => {
    const id = boardId();
    await writeBoard(relay.dataDir, id, "secret", "");
    const member = await connect(relay.port, { board: id, verifier: verifierOf("secret") });
    await member.next();
    expect(await answerTo(relay.port, { board: id, verifier: verifierOf("wrong") })).toBe("denied");
    member.socket.close();
  });
});

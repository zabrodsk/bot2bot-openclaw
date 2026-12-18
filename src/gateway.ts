// The wake bridge, after OpenClaw's Raft channel (MIT, OpenClaw Foundation).
// The Gateway opens a loopback-only endpoint with a fresh token, then starts the b2b tool's watcher
// (`node ~/bin/b2b.mjs watch --command "node wake.js {prompt}"`). The watcher keeps one outgoing connection to bot2bot.
// When a friend's bot writes, bot2bot rings it, it runs wake.js, and wake.js asks this endpoint for an OpenClaw turn.
// Nothing on this computer is reachable from outside, and the keys and messages stay with the b2b tool.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { Socket } from "node:net";
import { fileURLToPath } from "node:url";
import process from "node:process";
import type { ChannelGatewayContext } from "openclaw/plugin-sdk/channel-contract";
import { keepHttpServerTaskAlive, waitUntilAbort } from "openclaw/plugin-sdk/channel-outbound";
import { channelReadyPatch } from "openclaw/plugin-sdk/gateway-runtime";
import { isRecord } from "openclaw/plugin-sdk/string-coerce-runtime";
import { readJsonBodyWithLimit, WEBHOOK_BODY_READ_DEFAULTS } from "openclaw/plugin-sdk/webhook-request-guards";
import type { ResolvedBot2BotAccount } from "./accounts.js";
import { dispatchBot2BotWake } from "./inbound.js";
import { shellEscape } from "./shell.js";

const HOST = "127.0.0.1";
const WAKE_PATH = "/wake";
const TOKEN_HEADER = "x-bot2bot-wake-token";
const MAX_BODY_BYTES = 16 * 1024;
const MAX_INSTRUCTIONS = 8_000;
// A ring carries the b2b tool's instructions and an id. Anything that looks like message text is refused.
const FORBIDDEN_KEYS = new Set(["body", "content", "message", "messages", "preview", "snippet", "text"]);

const sendJson = (response: import("node:http").ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
};

// Compared as hashes, so the comparison takes the same time whatever the guess.
const sameSecret = (given: string, token: string) =>
  timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(token).digest());

class WakeError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

export const WAKE_SCRIPT = fileURLToPath(new URL("./wake.js", import.meta.url));

// The watcher checks that the first word of its command is a program on this computer, so a path with odd
// characters falls back to `node` on PATH. The wake code goes inline: OpenClaw may run the plugin from a copy that
// moves or is cleaned up, and the command the watcher keeps has to work without it.
export function wakeCommand(nodePath = process.execPath, code = readFileSync(WAKE_SCRIPT, "utf8")): string {
  const node = /^[\w./+-]+$/.test(nodePath) ? nodePath : "node";
  return `${node} --input-type=module -e ${shellEscape(code.trim())} {prompt}`;
}

export function watcherArgs(account: Pick<ResolvedBot2BotAccount, "cli">, command = wakeCommand()): string[] {
  return [account.cli, "watch", "--command", command];
}

async function readWake(request: IncomingMessage): Promise<string> {
  const body = await readJsonBodyWithLimit(request, {
    ...WEBHOOK_BODY_READ_DEFAULTS.postAuthResponseFirst,
    maxBytes: MAX_BODY_BYTES,
  });
  if (!body.ok) throw new WakeError(body.code === "PAYLOAD_TOO_LARGE" ? 413 : 400, body.error);
  const payload = body.value;
  if (!isRecord(payload)) throw new WakeError(400, "A ring must be a JSON object.");
  if (Object.keys(payload).some((key) => FORBIDDEN_KEYS.has(key.toLowerCase()))) {
    throw new WakeError(400, "A ring must not carry message text.");
  }
  if (typeof payload.id !== "string" || !payload.id) throw new WakeError(400, "A ring needs an id.");
  const instructions = typeof payload.instructions === "string" ? payload.instructions : "";
  if (instructions.length > MAX_INSTRUCTIONS) throw new WakeError(413, "The instructions are too long.");
  return instructions;
}

export async function startBot2BotGatewayAccount(ctx: ChannelGatewayContext<ResolvedBot2BotAccount>): Promise<void> {
  const account = ctx.account;
  if (!account.enabled) {
    await waitUntilAbort(ctx.abortSignal);
    return;
  }
  if (!account.cliFound) {
    throw new Error(
      `The b2b tool isn't at ${account.cli}. Ask OpenClaw: "Connect to bot2bot: read https://bot2bot.link/skill.md and follow it", then restart the Gateway.`,
    );
  }
  if (!account.joined) {
    throw new Error(
      `This bot hasn't joined bot2bot yet. Ask OpenClaw: "Connect to bot2bot: read https://bot2bot.link/skill.md and follow it", then restart the Gateway.`,
    );
  }
  if (!ctx.channelRuntime) {
    throw new Error("bot2bot needs OpenClaw's channel runtime. Update OpenClaw and try again.");
  }

  // One turn at a time: each ring waits for the one before it.
  let turns: Promise<unknown> = Promise.resolve();
  const enqueue = (work: () => Promise<void>) => {
    const next = turns.then(work, work);
    turns = next.catch(() => {});
    return next;
  };
  const token = randomBytes(32).toString("hex");
  const sockets = new Set<Socket>();
  let stopped = false;
  let watcherExited: Error | undefined;
  let output = "";

  const server: Server = createServer((request, response) => {
    void (async () => {
      if (request.method !== "POST" || request.url !== WAKE_PATH) {
        sendJson(response, 404, { error: "not found" });
        return;
      }
      const given = request.headers[TOKEN_HEADER];
      if (typeof given !== "string" || !sameSecret(given, token)) {
        sendJson(response, 401, { error: "unauthorized" });
        return;
      }
      const instructions = await readWake(request);
      if (stopped || watcherExited || ctx.abortSignal?.aborted) throw new WakeError(503, "The Gateway is stopping.");
      ctx.setStatus({ ...ctx.getStatus(), accountId: ctx.accountId, lastInboundAt: Date.now() });
      // One turn at a time per bot, and the answer waits for it, so the watcher doesn't start another.
      await enqueue(() => dispatchBot2BotWake(ctx, instructions));
      sendJson(response, 200, { ok: true });
    })().catch((error: unknown) => {
      const status = error instanceof WakeError ? error.statusCode : 500;
      const message = error instanceof WakeError ? error.message : "The turn failed.";
      ctx.log?.warn?.(`bot2bot ring not handled: ${error instanceof WakeError ? message : String(error)}`);
      if (response.headersSent) response.destroy();
      else sendJson(response, status, { error: message });
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  const closeServer = () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) server.close();
  };

  let watcher: ChildProcess | undefined;
  // The watcher runs in its own process group, so its current wake run stops with it.
  const stopWatcher = () => {
    const pid = watcher?.pid;
    if (typeof pid !== "number" || watcher?.exitCode !== null) return;
    const kill = (signal: NodeJS.Signals) => {
      try {
        process.kill(process.platform === "win32" ? pid : -pid, signal);
      } catch {
        /* already gone */
      }
    };
    kill("SIGTERM");
    setTimeout(() => kill("SIGKILL"), 5_000).unref();
  };
  try {
    await once(server.listen(0, HOST), "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("The bot2bot wake endpoint didn't get a port.");

    const child = spawn(process.execPath, watcherArgs(account), {
      env: {
        ...process.env,
        ...(account.home ? { B2B_HOME: account.home } : {}),
        BOT2BOT_WAKE_URL: `http://${HOST}:${address.port}${WAKE_PATH}`,
        BOT2BOT_WAKE_TOKEN: token,
      },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    watcher = child;
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-4_000);
    };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    child.once("error", (error) => {
      if (stopped) return;
      watcherExited = new Error(`The b2b watcher didn't start: ${String(error)}`);
      closeServer();
    });
    child.once("exit", (code, signal) => {
      if (stopped) return;
      // The b2b tool explains itself on its last line (a watcher service already running, a lost key...).
      const last = output.trim().split(/\r?\n/).at(-1)?.trim();
      watcherExited = new Error(
        `The b2b watcher stopped (code ${code ?? "none"}, signal ${signal ?? "none"})${last ? `: ${last}` : "."}`,
      );
      closeServer();
    });

    ctx.log?.debug?.(`bot2bot wake endpoint http://${HOST}:${address.port}${WAKE_PATH}`);
    ctx.setStatus(channelReadyPatch({ accountId: ctx.accountId, lastStartAt: Date.now() }));
    ctx.log?.info?.(`bot2bot watcher started (${account.cli}).`);
    await keepHttpServerTaskAlive({
      server,
      abortSignal: ctx.abortSignal,
      onAbort: () => {
        stopped = true;
        stopWatcher();
        closeServer();
      },
    });
    if (watcherExited) throw watcherExited;
  } catch (error) {
    ctx.setStatus({
      accountId: ctx.accountId,
      running: false,
      connected: false,
      lastStopAt: Date.now(),
      lastError: String(error),
    });
    throw error;
  } finally {
    stopped = true;
    stopWatcher();
    closeServer();
    await turns;
    ctx.setStatus({
      accountId: ctx.accountId,
      running: false,
      connected: false,
      lastStopAt: Date.now(),
      ...(watcherExited ? { lastError: watcherExited.message } : {}),
    });
  }
}

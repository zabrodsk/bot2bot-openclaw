// What the b2b watcher runs when bot2bot rings. The channel passes this file's code inline (`node -e <code> <instructions>`),
// so the watcher never depends on where OpenClaw keeps the plugin; `node wake.js <instructions>` works the same.
// It hands the ring to the bot2bot channel in the OpenClaw Gateway that started the watcher, over loopback,
// and waits until OpenClaw's turn is done, so the watcher runs one turn at a time.
// The instructions come from the b2b tool on this computer. They say how to read the inbox; they never hold messages.
import { randomUUID } from "node:crypto";

const url = process.env.BOT2BOT_WAKE_URL;
const token = process.env.BOT2BOT_WAKE_TOKEN;
// With -e there is no script path in argv: the instructions come right after node.
const instructions = (process.argv[process.argv[1]?.endsWith("wake.js") ? 2 : 1] ?? "").slice(0, 8_000);

if (!url || !token || !/^http:\/\/127\.0\.0\.1:\d+\/wake$/.test(url)) {
  console.error("bot2bot: this runs from the OpenClaw bot2bot channel. Restart the OpenClaw Gateway.");
  process.exit(2);
}

try {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-bot2bot-wake-token": token },
    body: JSON.stringify({ id: randomUUID(), instructions }),
    signal: AbortSignal.timeout(14 * 60_000),
  });
  if (!res.ok) {
    console.error(`bot2bot: the OpenClaw channel refused the ring (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`bot2bot: couldn't reach the OpenClaw channel: ${String(error)}`);
  process.exit(1);
}

// One command for playing with friends on other networks:
// opens a free Cloudflare quick tunnel (no account), then starts the game with
// PUBLIC_URL set so the TV's QR code points at the tunnel.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const PORT = process.env.PORT || "3000";
const local = path.join(homedir(), ".local/bin/cloudflared");
const BIN = process.env.CLOUDFLARED || (existsSync(local) ? local : "cloudflared");

const kids: ChildProcess[] = [];
const quit = (code = 0) => {
  for (const k of kids) k.kill("SIGTERM");
  process.exit(code);
};
process.on("SIGINT", () => quit());
process.on("SIGTERM", () => quit());

console.log("  opening a Cloudflare tunnel…");
const tunnel = spawn(BIN, ["tunnel", "--no-autoupdate", "--url", `http://localhost:${PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
kids.push(tunnel);
tunnel.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "ENOENT" ? "  cloudflared isn't installed. See the README (Friends on other networks)." : e);
  quit(1);
});
tunnel.on("exit", (code) => {
  console.error(`  the tunnel closed (exit ${code}).`);
  quit(1);
});

let started = false;
const timeout = setTimeout(() => {
  if (!started) {
    console.error("  no tunnel link after 30s. Check your internet connection, then try again.");
    quit(1);
  }
}, 30_000);

const onOutput = (buf: Buffer) => {
  const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(buf.toString());
  if (!m || started) return;
  started = true;
  clearTimeout(timeout);
  startWhenLive(m[0]);
};

/** Start the game only once the link resolves, so the TV never shows a QR code that isn't live yet. */
async function startWhenLive(url: string) {
  console.log("  waiting for the link to go live…");
  await waitForDns(url);
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    stdio: "inherit",
    env: { ...process.env, PORT, PUBLIC_URL: url },
  });
  kids.push(server);
  server.on("exit", (code) => quit(code ?? 0));
  setTimeout(() => {
    console.log(`\n  friends anywhere can join at: ${url}`);
    console.log("  (the TV's QR code uses it too. The link changes every run. Ctrl-C to stop.)\n");
  }, 1500);
}
tunnel.stdout!.on("data", onOutput);
tunnel.stderr!.on("data", onOutput);

/**
 * A new trycloudflare link takes a few seconds to exist in DNS. A phone that opens it
 * earlier gets "can't find server" and may remember that for minutes.
 */
async function waitForDns(url: string) {
  const host = new URL(url).hostname;
  const started = Date.now();
  // Ask Cloudflare's own resolver (sees its new links first) and Google's; either is enough.
  const resolvers = [
    `https://cloudflare-dns.com/dns-query?name=${host}&type=A`,
    `https://dns.google/resolve?name=${host}&type=A`,
  ];
  const resolves = async (u: string) => {
    try {
      const r = await fetch(u, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
      const j = (await r.json()) as { Answer?: unknown[] };
      return !!j.Answer?.length;
    } catch {
      return false;
    }
  };
  let lastNote = 0;
  while (Date.now() - started < 120_000) {
    if ((await Promise.all(resolvers.map(resolves))).some(Boolean)) break;
    const secs = Math.round((Date.now() - started) / 1000);
    if (secs - lastNote >= 10) {
      lastNote = secs;
      console.log(`  still waiting (${secs}s). Cloudflare sometimes takes a minute or two…`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (Date.now() - started >= 120_000) console.log("  the link still isn't live after 2 min. Starting anyway. If phones can't connect, Ctrl-C and run it again.");
  await new Promise((r) => setTimeout(r, 3000));
}

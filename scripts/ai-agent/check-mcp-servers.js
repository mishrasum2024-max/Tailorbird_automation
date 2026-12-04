const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

/*
 * ============================================================
 * CHECK MCP SERVERS — start every server in an .mcp.json the way
 * Claude Code does (all at once) and prove each one works.
 * ============================================================
 *
 * Per server:
 *   1. MCP "initialize" answered within CONNECT_LIMIT_MS (Claude
 *      Code's default MCP connect timeout is 30s; slower = the
 *      agent sees the server as failed).
 *   2. tools/list returns browser_navigate.
 *   3. browser_navigate to DASHBOARD_URL (or BASE_URL) succeeds.
 *   4. The page is not a sign-in page (storage state was loaded) —
 *      only for servers started with --storage-state.
 *
 * Usage:
 *   node scripts/ai-agent/check-mcp-servers.js [path/to/.mcp.json]
 *   env: CONNECT_LIMIT_MS (default 30000), SERVER_TIMEOUT_MS (180000),
 *        PLAYWRIGHT_MCP_CLI (Windows only: path to @playwright/mcp/cli.js)
 *
 * Exit code 0 only when every server passes all four checks.
 * ============================================================
 */

require("dotenv").config({ quiet: true });

const ROOT = path.join(__dirname, "..", "..");
const CONFIG = path.resolve(process.argv[2] || path.join(ROOT, ".mcp.json"));
const CONNECT_LIMIT_MS = Number(process.env.CONNECT_LIMIT_MS || 30000);
const SERVER_TIMEOUT_MS = Number(process.env.SERVER_TIMEOUT_MS || 180000);
const TARGET_URL = process.env.DASHBOARD_URL || process.env.BASE_URL;
const SIGN_IN = /authkit|sign[\s-]?in|log[\s-]?in to|continue with email/i;

// Only the pinned MCP binary is ever started, never a command read from
// the config (semgrep detect-child-process / spawn-shell-true). The
// config's args are accepted only when every one is a known flag or a
// plain *.json storage-state file name.
const MCP_BINARY = "playwright-mcp";
const ALLOWED_FLAGS = new Set(["--headless", "--isolated", "--storage-state"]);
const STATE_FILE = /^[\w.-]+\.json$/;

// Without a shell, Windows cannot start the npm .cmd shim. Locally on
// Windows set PLAYWRIGHT_MCP_CLI to the package's cli.js, e.g.
//   <npm root -g>/@playwright/mcp/cli.js
// and it runs under this Node. CI (Linux) starts the binary directly.
const MCP_CLI = process.env.PLAYWRIGHT_MCP_CLI || "";

function launchArgs(spec) {
  const args = Array.isArray(spec.args) ? spec.args : [];
  const safe = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = String(args[i]);
    if (ALLOWED_FLAGS.has(arg)) {
      safe.push(arg);
    } else if (args[i - 1] === "--storage-state" && STATE_FILE.test(arg)) {
      safe.push(arg);
    } else {
      return { error: `unsupported argument "${arg}"` };
    }
  }
  if (spec.command !== MCP_BINARY) {
    return { error: `command must be "${MCP_BINARY}" (got "${spec.command}")` };
  }
  return { args: safe };
}

function checkServer(name, spec) {
  return new Promise(resolve => {
    const started = Date.now();
    const result = { name, ok: false, steps: [], stderr: "" };
    const launch = launchArgs(spec);
    if (launch.error) {
      result.steps.push(`FAIL: ${launch.error}`);
      result.totalMs = 0;
      resolve(result);
      return;
    }
    const child = MCP_CLI
      ? spawn(process.execPath, [MCP_CLI, ...launch.args], {
          cwd: ROOT,
          env: process.env,
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
        })
      : spawn(MCP_BINARY, launch.args, {
          cwd: ROOT,
          env: process.env,
          shell: false,
          stdio: ["pipe", "pipe", "pipe"],
        });

    let buffer = "";
    let nextId = 1;
    const pending = new Map();
    let finished = false;

    const finish = (ok, reason) => {
      if (finished) return;
      finished = true;
      result.ok = ok;
      if (reason) result.steps.push(reason);
      result.totalMs = Date.now() - started;
      try {
        child.stdin.end();
      } catch (error) {
        /* already closed */
      }
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        child.kill("SIGKILL");
      }
      resolve(result);
    };

    const timer = setTimeout(() => finish(false, `FAIL: no result within ${SERVER_TIMEOUT_MS} ms`), SERVER_TIMEOUT_MS);

    const request = (method, params) =>
      new Promise((res, rej) => {
        const id = nextId++;
        pending.set(id, { res, rej });
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });

    child.stderr.on("data", chunk => {
      result.stderr += chunk.toString();
    });
    child.stdout.on("data", chunk => {
      buffer += chunk.toString();
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch (error) {
          continue;
        }
        const waiter = pending.get(message.id);
        if (!waiter) continue;
        pending.delete(message.id);
        if (message.error) waiter.rej(new Error(JSON.stringify(message.error)));
        else waiter.res(message.result);
      }
    });
    child.on("exit", code => {
      clearTimeout(timer);
      finish(false, `FAIL: process exited early with code ${code} (this is CONNECTION_CLOSED in Claude Code)`);
    });
    child.on("error", error => finish(false, `FAIL: could not start: ${error.message}`));

    (async () => {
      const init = await request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "check-mcp-servers", version: "1" },
      });
      const initMs = Date.now() - started;
      result.initMs = initMs;
      const version = init?.serverInfo?.version || "?";
      if (initMs > CONNECT_LIMIT_MS) {
        clearTimeout(timer);
        return finish(false, `FAIL: initialize took ${initMs} ms (> ${CONNECT_LIMIT_MS} ms Claude connect limit), server ${version}`);
      }
      result.steps.push(`ok: initialize in ${initMs} ms (server ${version})`);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

      const tools = await request("tools/list", {});
      const names = (tools?.tools || []).map(tool => tool.name);
      if (!names.includes("browser_navigate")) {
        clearTimeout(timer);
        return finish(false, `FAIL: tools/list has no browser_navigate (${names.length} tools)`);
      }
      result.steps.push(`ok: ${names.length} tools listed`);

      if (!TARGET_URL) {
        clearTimeout(timer);
        return finish(false, "FAIL: DASHBOARD_URL / BASE_URL not set, cannot test the browser");
      }
      const nav = await request("tools/call", { name: "browser_navigate", arguments: { url: TARGET_URL } });
      const text = (nav?.content || []).map(part => part.text || "").join("\n");
      if (nav?.isError) {
        clearTimeout(timer);
        return finish(false, `FAIL: browser_navigate error: ${text.slice(0, 400)}`);
      }
      const urlLine = (text.match(/Page URL:\s*(\S+)/) || [])[1] || "?";
      const titleLine = (text.match(/Page Title:\s*(.*)/) || [])[1] || "?";
      const hasSession = (spec.args || []).includes("--storage-state");
      if (!hasSession) {
        result.steps.push(`ok: browser opened (no --storage-state, login not expected; title "${titleLine.trim()}")`);
        await request("tools/call", { name: "browser_close", arguments: {} }).catch(() => {});
        clearTimeout(timer);
        return finish(true);
      }
      if (SIGN_IN.test(urlLine) || SIGN_IN.test(titleLine)) {
        clearTimeout(timer);
        return finish(false, `FAIL: landed on a sign-in page (${titleLine}) — storage state not loaded or expired`);
      }
      const urlPath = (() => {
        try {
          return new URL(urlLine).pathname;
        } catch (error) {
          return urlLine;
        }
      })();
      result.steps.push(`ok: browser opened, logged in (path ${urlPath}, title "${titleLine.trim()}")`);

      await request("tools/call", { name: "browser_close", arguments: {} }).catch(() => {});
      clearTimeout(timer);
      finish(true);
    })().catch(error => {
      clearTimeout(timer);
      finish(false, `FAIL: ${error.message}`);
    });
  });
}

async function main() {
  const config = JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  const servers = Object.entries(config.mcpServers || {});
  console.log("======================================");
  console.log(`CHECKING ${servers.length} MCP SERVER(S) IN PARALLEL`);
  console.log(`config: ${CONFIG}`);
  console.log(`connect limit: ${CONNECT_LIMIT_MS} ms`);
  console.log("======================================");

  const results = await Promise.all(servers.map(([name, spec]) => checkServer(name, spec)));

  let allOk = true;
  results.forEach(result => {
    allOk = allOk && result.ok;
    console.log(`\n${result.ok ? "PASS" : "FAIL"}  ${result.name}  (${result.totalMs} ms)`);
    result.steps.forEach(step => console.log(`   ${step}`));
    if (!result.ok && result.stderr.trim()) {
      console.log("   stderr:");
      result.stderr
        .trim()
        .split("\n")
        .slice(-15)
        .forEach(line => console.log(`     ${line}`));
    }
  });

  console.log(`\nmcp_ok=${allOk}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `mcp_ok=${allOk}\n`);
  process.exit(allOk ? 0 : 1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});

require("dotenv").config({ quiet: true });

/*
 * ============================================================
 * MISSED TICKETS ("📋 Show missed tickets" button → ai-missed-tickets.yml)
 * ============================================================
 *
 * Lists the tickets the ticket picker posted to Slack on or after
 * MISSED_TICKETS_SINCE that still have no automation:
 *
 *   ⚪ never picked — posted, but the agent never ran for it
 *   🟡 picked, no PR — the agent ran (test cases posted / a run
 *      failed / "No PR created"), but there is no agent PR
 *
 * and summarises the rest (✅ automated, 🧩 partial / ⚠️ needs review,
 * 🚫 hidden as "can't be automated").
 *
 * Read-only. Sources (all already produced by the agent):
 *   - Slack channel history: picker messages ("AI Automation Agent -
 *     Select a ticket"; radio values "<ID>|owner/repo") and any later
 *     agent message that names the ticket (= it was picked up)
 *   - annotate-automation-status.js statusFor(): agent PRs + batch records
 *   - the not-automatable list (AI_NOT_AUTOMATABLE_DIR)
 *
 * Posts the answer in REPLY_THREAD_TS (the picker message the button
 * was clicked on) or as a new message when no thread is given.
 *
 * Env: SLACK_BOT_TOKEN, SLACK_CHANNEL_ID, GH_TOKEN, GH_REPO,
 *      MISSED_TICKETS_SINCE (YYYY-MM-DD, Asia/Kolkata midnight),
 *      REPLY_CHANNEL_ID, REPLY_THREAD_TS, AI_NOT_AUTOMATABLE_DIR
 * ============================================================
 */

const { WebClient } = require("@slack/web-api");
const { hiddenIds } = require("./lib/notAutomatableList");

const GH_REPO = String(process.env.GH_REPO || "").trim();
const CHANNEL_ID = String(process.env.REPLY_CHANNEL_ID || process.env.SLACK_CHANNEL_ID || "").trim();
const THREAD_TS = String(process.env.REPLY_THREAD_TS || "").trim();
const SINCE = String(process.env.MISSED_TICKETS_SINCE || "2026-12-02").trim();

const PICKER_TEXT = "AI Automation Agent - Select a ticket";
const TICKET_ID_PATTERN = /^[A-Za-z0-9]{0,20}-\d{1,9}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LISTED = 25;

const slack = new WebClient(process.env.SLACK_BOT_TOKEN);

function sinceEpochSeconds() {
  if (!DATE_PATTERN.test(SINCE)) throw new Error(`MISSED_TICKETS_SINCE must be YYYY-MM-DD (got "${SINCE}")`);
  return Math.floor(Date.parse(`${SINCE}T00:00:00+05:30`) / 1000);
}

function dayLabel(ts) {
  return new Date(Number(ts) * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

async function channelHistory(oldest) {
  const messages = [];
  let cursor;
  do {
    const page = await slack.conversations.history({ channel: CHANNEL_ID, oldest: String(oldest), limit: 200, cursor });
    messages.push(...(page.messages || []));
    cursor = page.response_metadata?.next_cursor || undefined;
  } while (cursor);
  return messages.sort((a, b) => Number(a.ts) - Number(b.ts));
}

// "[icon ]P1 | FEAT-123 | Title…" → "Title…"
function titleFromLabel(label) {
  const parts = String(label || "").split(" | ");
  return parts.length >= 3 ? parts.slice(2).join(" | ") : "";
}

// Tickets offered in picker messages of THIS repo: id → {title, firstTs, times}.
function postedTickets(messages) {
  const tickets = new Map();
  messages
    .filter(m => m.text === PICKER_TEXT)
    .forEach(m => {
      const block = (m.blocks || []).find(b => b.block_id === "ticket_selection");
      const options = block?.elements?.[0]?.options || [];
      options.forEach(option => {
        const [id, repo] = String(option.value || "").split("|");
        if (!TICKET_ID_PATTERN.test(id || "")) return;
        if (repo && GH_REPO && repo !== GH_REPO) return; // another repo's picker in a shared channel
        const entry = tickets.get(id) || { id, title: "", firstTs: m.ts, times: 0 };
        entry.times++;
        entry.title = entry.title || titleFromLabel(option.text?.text);
        tickets.set(id, entry);
      });
    });
  return tickets;
}

// True when a later non-picker agent message names the ticket (it was picked up).
function wasPickedUp(id, firstTs, messages) {
  return messages.some(m => {
    if (m.text === PICKER_TEXT || Number(m.ts) < Number(firstTs)) return false;
    const haystack = `${m.text || ""} ${JSON.stringify(m.blocks || [])}`;
    let at = haystack.indexOf(id);
    while (at !== -1) {
      const next = haystack.charAt(at + id.length);
      if (!/\d/.test(next)) return true; // FEAT-12 must not match FEAT-123
      at = haystack.indexOf(id, at + 1);
    }
    return false;
  });
}

function automationStatus(id) {
  if (!GH_REPO || !process.env.GH_TOKEN) return { error: "GH_REPO / GH_TOKEN not set" };
  try {
    // Loaded lazily: it reads GH_REPO from the environment when required.
    const { statusFor } = require("./annotate-automation-status");
    return { status: statusFor(id) };
  } catch (error) {
    return { error: error.message.split("\n")[0] };
  }
}

function line(t) {
  const title = t.title ? ` ${t.title}` : "";
  const times = t.times > 1 ? `, ${t.times}×` : "";
  return `• *${t.id}*${title} _(posted ${dayLabel(t.firstTs)}${times})_`;
}

function section(icon, label, list) {
  if (!list.length) return [];
  const shown = list.slice(0, MAX_LISTED).map(line);
  if (list.length > MAX_LISTED) shown.push(`• … and ${list.length - MAX_LISTED} more`);
  return [`${icon} *${label} (${list.length})*`, ...shown, ""];
}

async function post(text) {
  await slack.chat.postMessage({
    channel: CHANNEL_ID,
    ...(THREAD_TS ? { thread_ts: THREAD_TS } : {}),
    text,
    unfurl_links: false,
  });
}

async function main() {
  if (!process.env.SLACK_BOT_TOKEN || !CHANNEL_ID) throw new Error("SLACK_BOT_TOKEN and SLACK_CHANNEL_ID are required.");

  const oldest = sinceEpochSeconds();
  let messages;
  try {
    messages = await channelHistory(oldest);
  } catch (error) {
    const reason = error.data?.error || error.message;
    await post(
      `❌ Could not read this channel's history (\`${reason}\`), so missed tickets cannot be listed.` +
        (reason === "missing_scope" ? " The Slack app needs the `channels:history` / `groups:history` scope." : "")
    );
    throw error;
  }

  const tickets = [...postedTickets(messages).values()];
  const sinceLabel = dayLabel(oldest);

  if (!tickets.length) {
    await post(`📋 *Missed tickets since ${sinceLabel}:* no tickets were posted in this channel since then.`);
    console.log("No picker messages since", SINCE);
    return;
  }

  const hidden = hiddenIds("ticket");
  const buckets = { never: [], pickedNoPr: [], automated: [], attention: [], hidden: [], unknown: [] };

  tickets.forEach(t => {
    if (hidden.has(t.id)) return buckets.hidden.push(t);
    const { status, error } = automationStatus(t.id);
    if (error) {
      t.note = error;
      return buckets.unknown.push(t);
    }
    if (status?.state === "automated") return buckets.automated.push(t);
    if (status) {
      t.statusLabel = status.label;
      return buckets.attention.push(t);
    }
    (wasPickedUp(t.id, t.firstTs, messages) ? buckets.pickedNoPr : buckets.never).push(t);
  });

  const missed = buckets.never.length + buckets.pickedNoPr.length;
  const lines = [
    `📋 *Missed tickets since ${sinceLabel}* — *${missed}* of ${tickets.length} ticket(s) posted in Slack have no automation PR yet`,
    "",
    ...section("⚪", "Never picked", buckets.never),
    ...section("🟡", "Picked up, but no PR", buckets.pickedNoPr),
    ...section("❔", "Status could not be checked", buckets.unknown),
    [
      `✅ Automated: ${buckets.automated.length}`,
      buckets.attention.length
        ? `🧩 PR needs attention: ${buckets.attention.length} (${buckets.attention.map(t => t.id).join(", ")})`
        : "",
      `🚫 Hidden as not automatable: ${buckets.hidden.length}`,
    ]
      .filter(Boolean)
      .join("  ·  "),
  ];

  if (!missed && !buckets.unknown.length) lines.splice(1, 0, "🎉 Nothing missed.");

  await post(lines.join("\n").slice(0, 3900));

  console.log(
    `Posted: ${tickets.length} posted, ${missed} missed (never ${buckets.never.length}, picked ${buckets.pickedNoPr.length}), ` +
      `automated ${buckets.automated.length}, attention ${buckets.attention.length}, hidden ${buckets.hidden.length}, unknown ${buckets.unknown.length}.`
  );
}

main().catch(error => {
  console.error(`❌ Missed-tickets report failed: ${error.data?.error || error.message}`);
  process.exit(1);
});

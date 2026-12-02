require("dotenv").config();

/*
 * ============================================================
 * PROCESS APPROVED TICKET — read the WHOLE Notion ticket
 * ============================================================
 *
 * Writes data/current-ticket-context.json for the test-case generator
 * (ai-generate-testcases.yml) and the automation run
 * (ai-approved-ticket.yml). Everything the ticket holds is captured:
 *
 *   - every page property (status, priority, people, dates, files …)
 *   - the body as Markdown, recursing into nested blocks (toggles,
 *     sub-bullets, columns, synced blocks, sub-pages, tables), with the
 *     text formatting kept (**bold**, _italic_, ~~strikethrough~~, `code`,
 *     links) and checkbox state ([x] / [ ])
 *   - comments: page-level discussions and inline comments on blocks
 *     (needs the integration's "Read comments" capability — reported in
 *     the output when it is missing, never silently skipped)
 *   - images, videos, PDFs and other files (body, file properties and
 *     comment attachments) downloaded into data/ticket-media/ so Claude
 *     can open them with its Read tool; videos also get still frames
 *     extracted with ffmpeg when it is installed
 *
 * pageContent (the Markdown) contains the comments and a media list too,
 * so every prompt that already embeds pageContent gets all of it.
 *
 * Env:
 *   NOTION_API_KEY, NOTION_DATA_SOURCE_ID, TICKET_ID
 *   TICKET_MEDIA_DOWNLOAD  "false" skips downloads (default: download)
 * ============================================================
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { Client } = require("@notionhq/client");

const notion = new Client({
  auth: process.env.NOTION_API_KEY,
});

const CONTEXT_FILE = path.join(
  __dirname,
  "..",
  "..",
  "data",
  "current-ticket-context.json"
);

const MEDIA_DIR = path.join(__dirname, "..", "..", "data", "ticket-media");
const MEDIA_REL = "data/ticket-media";

const DATA_SOURCE_ID =
  process.env.NOTION_DATA_SOURCE_ID ||
  "201aef20-7051-80c9-96fe-000b582249cd";

const TICKET_ID = process.env.TICKET_ID;

const DOWNLOAD_MEDIA = process.env.TICKET_MEDIA_DOWNLOAD !== "false";

const LIMITS = {
  maxBlocks: 2500,
  maxDepth: 8,
  maxCommentTargets: 300,
  videoFrames: 8,
  bytes: {
    image: 25 * 1024 * 1024,
    video: 300 * 1024 * 1024,
    pdf: 50 * 1024 * 1024,
    file: 50 * 1024 * 1024,
    audio: 0, // Claude cannot listen to audio — listed, never downloaded
  },
};

const DEFAULT_EXT = { image: "png", video: "mp4", pdf: "pdf", file: "bin", audio: "mp3" };

const CONTENT_TYPE_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "application/pdf": "pdf",
  "text/csv": "csv",
  "application/json": "json",
};

/* ------------------------------------------------------------
 * Small helpers
 * ------------------------------------------------------------ */

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Retries Notion rate limits / transient 5xx; anything else is thrown.
async function withRetry(fn) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const transient =
        error?.code === "rate_limited" ||
        error?.status === 429 ||
        (error?.status >= 500 && error?.status < 600);
      if (!transient) throw error;
      await sleep(1000 * attempt * attempt);
    }
  }
  throw lastError;
}

// Wraps the visible text in a Markdown marker, keeping surrounding spaces
// outside it ("**word** " not "**word **", which would not render).
function wrap(text, marker) {
  const leading = text.length - text.trimStart().length;
  const trailing = text.length - text.trimEnd().length;
  const core = text.trim();
  if (!core) return text;
  return (
    text.slice(0, leading) +
    marker +
    core +
    marker +
    text.slice(text.length - trailing)
  );
}

function plainText(richText = []) {
  return richText.map(item => item.plain_text || "").join("");
}

// Notion rich text → Markdown, keeping bold/italic/strikethrough/code/links.
function richTextToMarkdown(richText = []) {
  return richText
    .map(item => {
      let text = item.plain_text || "";
      if (!text) return "";
      const a = item.annotations || {};
      if (a.code) text = wrap(text, "`");
      if (a.bold) text = wrap(text, "**");
      if (a.italic) text = wrap(text, "_");
      if (a.strikethrough) text = wrap(text, "~~");
      const href = item.href || item.text?.link?.url;
      if (href && item.type !== "mention") text = `[${text}](${href})`;
      return text;
    })
    .join("");
}

function getText(property) {
  if (!property) return "";

  if (property.type === "title") {
    return (
      property.title
        ?.map(item => item.plain_text)
        .join("") || ""
    );
  }

  if (property.type === "rich_text") {
    return (
      property.rich_text
        ?.map(item => item.plain_text)
        .join("") || ""
    );
  }

  return "";
}

function getSelect(property) {
  return property?.select?.name || "";
}

function getStatus(property) {
  return property?.status?.name || "";
}

function getUrl(property) {
  return property?.url || "";
}

function getUniqueId(property) {
  if (!property?.unique_id) {
    return "";
  }

  const prefix = property.unique_id.prefix || "";
  const number = property.unique_id.number || "";

  return `${prefix}-${number}`;
}

function personName(user) {
  if (!user) return "";
  return user.name || user.person?.email || (user.id ? `user ${user.id.slice(0, 8)}` : "");
}

/* ------------------------------------------------------------
 * Page properties → Markdown (every property, generically)
 * ------------------------------------------------------------ */

function renderPropertyValue(prop, name, media) {
  if (!prop) return "";

  switch (prop.type) {
    case "title":
      return richTextToMarkdown(prop.title);
    case "rich_text":
      return richTextToMarkdown(prop.rich_text);
    case "select":
      return prop.select?.name || "";
    case "status":
      return prop.status?.name || "";
    case "multi_select":
      return (prop.multi_select || []).map(o => o.name).join(", ");
    case "date":
      if (!prop.date?.start) return "";
      return prop.date.end ? `${prop.date.start} → ${prop.date.end}` : prop.date.start;
    case "checkbox":
      return prop.checkbox ? "Yes" : "No";
    case "number":
      return prop.number === null || prop.number === undefined ? "" : String(prop.number);
    case "url":
      return prop.url || "";
    case "email":
      return prop.email || "";
    case "phone_number":
      return prop.phone_number || "";
    case "people":
      return (prop.people || []).map(personName).filter(Boolean).join(", ");
    case "relation":
      return prop.relation?.length ? `${prop.relation.length} linked page(s)` : "";
    case "created_time":
      return prop.created_time || "";
    case "last_edited_time":
      return prop.last_edited_time || "";
    case "created_by":
      return personName(prop.created_by);
    case "last_edited_by":
      return personName(prop.last_edited_by);
    case "unique_id":
      return getUniqueId(prop);
    case "formula": {
      const f = prop.formula || {};
      const value = f[f.type];
      if (value === null || value === undefined) return "";
      return typeof value === "object" ? value.start || JSON.stringify(value) : String(value);
    }
    case "rollup": {
      const r = prop.rollup || {};
      if (r.type === "array") return r.array?.length ? `${r.array.length} item(s)` : "";
      const value = r[r.type];
      if (value === null || value === undefined) return "";
      return typeof value === "object" ? value.start || JSON.stringify(value) : String(value);
    }
    case "files":
      return (prop.files || [])
        .map(file => {
          const url = file.type === "external" ? file.external?.url : file.file?.url;
          if (url) {
            media.push({
              kind: kindFromName(file.name || url),
              url,
              caption: file.name || "",
              location: `property "${name}"`,
            });
          }
          return file.name || "(file)";
        })
        .join(", ");
    default:
      return "";
  }
}

function renderProperties(properties, media) {
  return Object.entries(properties || {})
    .map(([name, prop]) => {
      const value = renderPropertyValue(prop, name, media);
      return value ? `- **${name}:** ${value}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

/* ------------------------------------------------------------
 * Media download (+ video frames)
 * ------------------------------------------------------------ */

function kindFromName(nameOrUrl) {
  const ext = extFromUrl(nameOrUrl);
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) return "image";
  if (["mp4", "mov", "webm", "mkv", "avi", "m4v"].includes(ext)) return "video";
  if (ext === "pdf") return "pdf";
  if (["mp3", "wav", "m4a", "ogg"].includes(ext)) return "audio";
  return "file";
}

function extFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;
    const ext = pathname.split(".").pop().toLowerCase();
    return /^[a-z0-9]{1,5}$/.test(ext) && pathname.includes(".") ? ext : "";
  } catch (error) {
    const ext = String(url).split("?")[0].split(".").pop().toLowerCase();
    return /^[a-z0-9]{1,5}$/.test(ext) ? ext : "";
  }
}

let ffmpegAvailable = null;

function hasFfmpeg() {
  if (ffmpegAvailable === null) {
    try {
      execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
      execFileSync("ffprobe", ["-version"], { stdio: "ignore" });
      ffmpegAvailable = true;
    } catch (error) {
      ffmpegAvailable = false;
    }
  }
  return ffmpegAvailable;
}

// Extracts up to LIMITS.videoFrames evenly spaced stills from a video.
function extractVideoFrames(videoFile, baseName) {
  if (!hasFfmpeg()) {
    return { frames: [], note: "ffmpeg is not installed — no frames extracted; the video was NOT reviewed" };
  }

  try {
    const duration = parseFloat(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoFile],
        { encoding: "utf8", timeout: 60000 }
      ).trim()
    );
    const seconds = Number.isFinite(duration) && duration > 0 ? duration : 10;
    const interval = Math.max(1, seconds / (LIMITS.videoFrames + 1));

    execFileSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        videoFile,
        "-vf",
        `fps=1/${interval.toFixed(2)},scale='min(1280,iw)':-2`,
        "-frames:v",
        String(LIMITS.videoFrames),
        `${MEDIA_DIR}/${baseName}-frame-%02d.png`,
      ],
      { stdio: "ignore", timeout: 180000 }
    );

    const frames = fs
      .readdirSync(MEDIA_DIR)
      .filter(name => name.startsWith(`${baseName}-frame-`))
      .sort()
      .map(name => `${MEDIA_REL}/${name}`);

    return {
      frames,
      note: `${frames.length} frame(s), one every ~${interval.toFixed(0)}s of a ~${seconds.toFixed(0)}s video`,
    };
  } catch (error) {
    return { frames: [], note: `frame extraction failed (${error.message.split("\n")[0]}) — the video was NOT reviewed` };
  }
}

async function downloadMedia(item, index) {
  const baseName = `${String(index).padStart(2, "0")}-${item.kind}`;

  if (item.kind === "audio") {
    return { ...item, status: "not downloaded", note: "audio cannot be reviewed — ask for a transcript if it matters" };
  }

  if (!DOWNLOAD_MEDIA) {
    return { ...item, status: "not downloaded", note: "TICKET_MEDIA_DOWNLOAD=false" };
  }

  try {
    const response = await fetch(item.url, { redirect: "follow" });
    if (!response.ok) {
      return { ...item, status: "failed", note: `HTTP ${response.status}` };
    }

    const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType === "text/html") {
      // A page (YouTube, Loom, Drive viewer …), not a direct file.
      return { ...item, status: "link only", note: "the URL is a web page, not a file — open it manually if needed" };
    }

    const limit = LIMITS.bytes[item.kind] || LIMITS.bytes.file;
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared && declared > limit) {
      return { ...item, status: "skipped", note: `too large (${Math.round(declared / 1048576)} MB)` };
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > limit) {
      return { ...item, status: "skipped", note: `too large (${Math.round(buffer.length / 1048576)} MB)` };
    }

    const ext = CONTENT_TYPE_EXT[contentType] || extFromUrl(item.url) || DEFAULT_EXT[item.kind] || "bin";
    const fileName = `${baseName}.${ext}`;
    fs.writeFileSync(`${MEDIA_DIR}/${fileName}`, buffer);

    const saved = { ...item, status: "downloaded", file: `${MEDIA_REL}/${fileName}` };

    if (item.kind === "video") {
      const { frames, note } = extractVideoFrames(`${MEDIA_DIR}/${fileName}`, baseName);
      saved.frames = frames;
      saved.note = note;
    }

    return saved;
  } catch (error) {
    return { ...item, status: "failed", note: error.message };
  }
}

/* ------------------------------------------------------------
 * Blocks → Markdown (recursive)
 * ------------------------------------------------------------ */

const state = {
  blockCount: 0,
  truncated: false,
  commentTargets: [], // {id, label}
  media: [], // collected before download
};

async function listChildren(blockId) {
  const blocks = [];
  let cursor;
  do {
    const response = await withRetry(() =>
      notion.blocks.children.list({ block_id: blockId, start_cursor: cursor, page_size: 100 })
    );
    blocks.push(...response.results);
    cursor = response.has_more ? response.next_cursor : undefined;
  } while (cursor);
  return blocks;
}

function addMedia(kind, content, location) {
  const url = content?.type === "external" ? content.external?.url : content?.file?.url;
  const caption = plainText(content?.caption) || content?.name || "";
  state.media.push({ kind, url: url || "", caption, location });
  return state.media.length; // 1-based placeholder number, resolved later
}

function snippet(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > 70 ? `${clean.slice(0, 67)}...` : clean;
}

async function renderTable(block, indent, lines) {
  const rows = await listChildren(block.id);
  const hasHeader = Boolean(block.table?.has_column_header);
  rows.forEach((row, i) => {
    const cells = (row.table_row?.cells || []).map(cell => richTextToMarkdown(cell).replace(/\|/g, "\\|"));
    lines.push(`${indent}| ${cells.join(" | ")} |`);
    if (i === 0 && hasHeader) lines.push(`${indent}| ${cells.map(() => "---").join(" | ")} |`);
  });
  lines.push("");
}

async function renderChildren(blockId, depth, lines) {
  if (depth > LIMITS.maxDepth) {
    lines.push(`${"  ".repeat(depth)}(deeper nesting not read)`);
    return;
  }

  const blocks = await listChildren(blockId);
  let numbered = 0;

  for (const block of blocks) {
    if (state.blockCount >= LIMITS.maxBlocks) {
      state.truncated = true;
      return;
    }
    state.blockCount++;
    numbered = block.type === "numbered_list_item" ? numbered + 1 : 0;
    await renderBlock(block, depth, lines, numbered);
  }
}

async function renderBlock(block, depth, lines, numbered) {
  const type = block.type;
  const content = block[type] || {};
  const indent = "  ".repeat(depth);
  const text = richTextToMarkdown(content.rich_text || content.text || []);
  let recurse = block.has_children;
  let childDepth = depth + 1;

  switch (type) {
    case "paragraph":
      lines.push(text ? `${indent}${text}` : "");
      break;
    case "heading_1":
    case "heading_2":
    case "heading_3":
      lines.push("", `${"#".repeat(Number(type.slice(-1)) + 1)} ${text}`);
      childDepth = depth;
      break;
    case "bulleted_list_item":
      lines.push(`${indent}- ${text}`);
      break;
    case "numbered_list_item":
      lines.push(`${indent}${numbered}. ${text}`);
      break;
    case "to_do":
      lines.push(`${indent}- [${content.checked ? "x" : " "}] ${text}`);
      break;
    case "toggle":
      lines.push(`${indent}- ▸ ${text}`);
      break;
    case "quote":
      lines.push(`${indent}> ${text}`);
      break;
    case "callout":
      lines.push(`${indent}> ${content.icon?.emoji || "💡"} ${text}`);
      break;
    case "code":
      lines.push(`${indent}\`\`\`${content.language || ""}`, plainText(content.rich_text), `${indent}\`\`\``);
      break;
    case "equation":
      lines.push(`${indent}$${content.expression || ""}$`);
      break;
    case "divider":
      lines.push(`${indent}---`);
      break;
    case "image":
    case "video":
    case "pdf":
    case "file":
    case "audio": {
      const n = addMedia(type, content, "ticket body");
      lines.push(`${indent}{{MEDIA_${n}}}`);
      break;
    }
    case "bookmark":
    case "embed":
    case "link_preview": {
      const caption = plainText(content.caption);
      lines.push(`${indent}[Link${caption ? `: ${caption}` : ""}](${content.url || ""})`);
      break;
    }
    case "table":
      await renderTable(block, indent, lines);
      recurse = false;
      break;
    case "child_page":
      lines.push("", `${indent}### Sub-page: ${content.title || "(untitled)"}`);
      break;
    case "child_database":
      lines.push(`${indent}[Database: ${content.title || "(untitled)"} — rows not read]`);
      recurse = false;
      break;
    case "link_to_page":
      lines.push(`${indent}[Linked page ${content.page_id || content.database_id || ""}]`);
      break;
    case "synced_block":
      if (content.synced_from?.block_id) {
        await renderChildren(content.synced_from.block_id, depth, lines);
        recurse = false;
      } else {
        childDepth = depth;
      }
      break;
    case "column_list":
    case "column":
      childDepth = depth;
      break;
    case "table_of_contents":
    case "breadcrumb":
      break;
    default:
      lines.push(text ? `${indent}${text}` : `${indent}[${type} block]`);
  }

  // Inline comments can sit on any block with content (or on media).
  const label = ["image", "video", "pdf", "file"].includes(type)
    ? `${type} block`
    : snippet(plainText(content.rich_text || []));
  if (label) state.commentTargets.push({ id: block.id, label });

  if (recurse) await renderChildren(block.id, childDepth, lines);
}

/* ------------------------------------------------------------
 * Comments (page-level discussions + inline block comments)
 * ------------------------------------------------------------ */

const userNameCache = new Map();

async function userName(user) {
  if (!user?.id) return "unknown";
  if (user.name) return user.name;
  if (userNameCache.has(user.id)) return userNameCache.get(user.id);
  let name = `user ${user.id.slice(0, 8)}`;
  try {
    const full = await withRetry(() => notion.users.retrieve({ user_id: user.id }));
    name = personName(full) || name;
  } catch (error) {
    // No user-information capability — keep the short id.
  }
  userNameCache.set(user.id, name);
  return name;
}

async function fetchComments(pageId) {
  const result = { status: "ok", note: "", items: [] };
  const targets = [{ id: pageId, label: "page" }, ...state.commentTargets];

  if (targets.length > LIMITS.maxCommentTargets) {
    result.note = `Only the first ${LIMITS.maxCommentTargets} of ${targets.length} blocks were checked for inline comments.`;
  }

  for (const target of targets.slice(0, LIMITS.maxCommentTargets)) {
    let cursor;
    try {
      do {
        const response = await withRetry(() =>
          notion.comments.list({ block_id: target.id, start_cursor: cursor, page_size: 100 })
        );
        for (const comment of response.results) {
          result.items.push({
            discussion: comment.discussion_id || "",
            on: target.label,
            created: comment.created_time || "",
            author: await userName(comment.created_by),
            text: richTextToMarkdown(comment.rich_text),
            attachments: comment.attachments || [],
          });
        }
        cursor = response.has_more ? response.next_cursor : undefined;
      } while (cursor);
    } catch (error) {
      if (error?.status === 403 || error?.code === "restricted_resource" || error?.code === "unauthorized") {
        result.status = "no-permission";
        result.note =
          'The Notion integration does not have the "Read comments" capability, so ticket comments could NOT be read. ' +
          "Enable it in Notion → Settings → Connections → (integration) → Capabilities.";
        result.items = [];
        return result;
      }
      // A block that cannot hold comments (or vanished) — skip it.
    }
  }

  result.items.sort((a, b) => String(a.created).localeCompare(String(b.created)));
  return result;
}

function renderComments(comments) {
  if (comments.status === "no-permission") {
    return `⚠️ ${comments.note}`;
  }
  if (!comments.items.length) {
    return "(No open comments on this ticket.)" + (comments.note ? `\n${comments.note}` : "");
  }

  const byDiscussion = new Map();
  for (const item of comments.items) {
    const key = item.discussion || `${item.on}-${item.created}`;
    if (!byDiscussion.has(key)) byDiscussion.set(key, []);
    byDiscussion.get(key).push(item);
  }

  const parts = [];
  let n = 0;
  for (const thread of byDiscussion.values()) {
    n++;
    const where = thread[0].on === "page" ? "on the page" : `on "${thread[0].on}"`;
    parts.push(`**Thread ${n}** (${where})`);
    for (const item of thread) {
      const attach = item.attachments.length ? ` _(+${item.attachments.length} attachment(s), see media)_` : "";
      parts.push(`- [${item.created.slice(0, 16).replace("T", " ")}] **${item.author}:** ${item.text}${attach}`);
    }
    parts.push("");
  }
  if (comments.note) parts.push(comments.note);
  return parts.join("\n").trim();
}

/* ------------------------------------------------------------
 * Ticket lookup
 * ------------------------------------------------------------ */

function saveTicketContext(ticket) {
  const outputDir = path.dirname(CONTEXT_FILE);

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  fs.writeFileSync(
    CONTEXT_FILE,
    JSON.stringify(ticket, null, 2),
    "utf8"
  );
}

async function findTicket() {
  console.log(`🔎 Looking for approved ticket: ${TICKET_ID}`);

  let cursor = undefined;

  do {
    const response = await withRetry(() =>
      notion.dataSources.query({
        data_source_id: DATA_SOURCE_ID,
        start_cursor: cursor,
        page_size: 100,
      })
    );

    for (const page of response.results) {
      const properties = page.properties;

      const id = getUniqueId(properties["ID"]);

      if (id === TICKET_ID) {
        return {
          ticket: {
            id,
            title: getText(properties["Name"]),
            status: getStatus(properties["Status"]),
            issueType: getSelect(properties["Issue Type"]),
            priority: getSelect(properties["Priority"]),
            testType: getText(properties["Test_TYPE"]),
            createdTime:
              properties["Created time"]?.created_time || "",
            url:
              getUrl(properties["URL"]) ||
              page.url,
            notionPageId: page.id,
          },
          properties,
        };
      }
    }

    cursor = response.has_more
      ? response.next_cursor
      : undefined;

  } while (cursor);

  return null;
}

/* ------------------------------------------------------------
 * Main
 * ------------------------------------------------------------ */

function mediaLabel(item, number) {
  return `${item.kind.toUpperCase()} ${number}`;
}

function describeMedia(item, number) {
  const label = mediaLabel(item, number);
  const caption = item.caption ? ` "${item.caption}"` : "";
  const where = item.file ? `→ \`${item.file}\`` : item.url ? `→ ${item.url}` : "";
  const frames = item.frames?.length ? `\n  - frames: ${item.frames.map(f => `\`${f}\``).join(", ")}` : "";
  const note = item.note ? ` _(${item.status}: ${item.note})_` : ` _(${item.status})_`;
  return `- **[${label}]**${caption} — ${item.location} ${where}${note}${frames}`;
}

async function main() {
  try {
    if (!TICKET_ID) {
      throw new Error("TICKET_ID was not provided.");
    }

    const found = await findTicket();

    if (!found) {
      throw new Error(
        `Ticket ${TICKET_ID} was not found in Notion.`
      );
    }

    const { ticket, properties } = found;

    console.log("");
    console.log("======================================");
    console.log("APPROVED TICKET RECEIVED");
    console.log("======================================");
    console.log(`ID:       ${ticket.id}`);
    console.log(`Title:    ${ticket.title}`);
    console.log(`Status:   ${ticket.status}`);
    console.log(`Priority: ${ticket.priority || "N/A"}`);
    console.log(`Type:     ${ticket.issueType || "N/A"}`);
    console.log(`URL:      ${ticket.url}`);
    console.log("======================================");

    fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
    fs.mkdirSync(MEDIA_DIR, { recursive: true });

    console.log("");
    console.log("📖 Reading the whole ticket (properties, nested blocks, comments, media)...");

    const propertyMedia = [];
    const propertiesMarkdown = renderProperties(properties, propertyMedia);

    const bodyLines = [];
    await renderChildren(ticket.notionPageId, 0, bodyLines);

    const comments = await fetchComments(ticket.notionPageId);

    // Comment attachments are media too.
    const commentMedia = [];
    for (const item of comments.items) {
      for (const attachment of item.attachments) {
        const url = attachment.file?.url || attachment.external?.url;
        if (url) {
          commentMedia.push({
            kind: attachment.category === "image" ? "image" : kindFromName(url),
            url,
            caption: `comment by ${item.author}`,
            location: `comment on ${item.on === "page" ? "the page" : `"${item.on}"`}`,
          });
        }
      }
    }

    // Download everything (body first so its {{MEDIA_n}} numbers stay stable).
    const allMedia = [...state.media, ...propertyMedia, ...commentMedia];
    const downloaded = [];
    for (let i = 0; i < allMedia.length; i++) {
      downloaded.push(allMedia[i].url ? await downloadMedia(allMedia[i], i + 1) : { ...allMedia[i], status: "no url" });
    }

    // Per-kind numbering ("IMAGE 1", "VIDEO 1") for the Markdown.
    const perKind = {};
    const numbers = downloaded.map(item => (perKind[item.kind] = (perKind[item.kind] || 0) + 1));

    const body = bodyLines
      .join("\n")
      .replace(/\{\{MEDIA_(\d+)\}\}/g, (match, n) => {
        const i = Number(n) - 1;
        const item = downloaded[i];
        if (!item) return match;
        const caption = item.caption ? ` "${item.caption}"` : "";
        return `[${mediaLabel(item, numbers[i])}${caption} — see "Media and attachments"]`;
      })
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const notes = [];
    if (state.truncated) notes.push(`The body was cut at ${LIMITS.maxBlocks} blocks — the rest was not read.`);
    if (comments.status !== "ok") notes.push(comments.note);
    const unreviewed = downloaded.filter(m => m.status !== "downloaded" || (m.kind === "video" && !m.frames?.length));
    if (unreviewed.length) {
      notes.push(`${unreviewed.length} media item(s) could not be reviewed (see their status above).`);
    }

    const pageContent = [
      `# ${ticket.id}: ${ticket.title}`,
      "",
      "## Ticket properties",
      "",
      propertiesMarkdown || "(none)",
      "",
      "## Ticket body",
      "",
      body || "(empty)",
      "",
      `## Comments (${comments.items.length})`,
      "",
      renderComments(comments),
      "",
      `## Media and attachments (${downloaded.length})`,
      "",
      downloaded.length
        ? "Open every downloaded image, PDF and video frame below with the Read tool before writing test cases.\n\n" +
          downloaded.map((item, i) => describeMedia(item, numbers[i])).join("\n")
        : "(No images, videos or files on this ticket.)",
      "",
      "## Extraction notes",
      "",
      notes.length ? notes.map(n => `- ${n}`).join("\n") : "- Everything on the ticket was read.",
    ].join("\n");

    saveTicketContext({
      ...ticket,
      pageContent,
      comments: comments.items.map(({ attachments, ...rest }) => rest),
      media: downloaded.map(({ url, ...rest }, i) => ({ ...rest, label: mediaLabel(rest, numbers[i]) })),
      extraction: {
        blocks: state.blockCount,
        truncated: state.truncated,
        commentsStatus: comments.status,
        mediaDownloaded: downloaded.filter(m => m.status === "downloaded").length,
        mediaTotal: downloaded.length,
        ffmpeg: ffmpegAvailable === null ? "not needed" : ffmpegAvailable,
      },
    });

    console.log(`   Blocks read:   ${state.blockCount}${state.truncated ? " (truncated)" : ""}`);
    console.log(`   Comments:      ${comments.items.length} (${comments.status})`);
    console.log(`   Media:         ${downloaded.filter(m => m.status === "downloaded").length}/${downloaded.length} downloaded`);
    notes.forEach(n => console.log(`   ⚠️ ${n}`));
    console.log(`💾 Saved ticket context to: ${CONTEXT_FILE}`);
    console.log("");
    console.log("✅ Ticket successfully received from Slack approval.");
    console.log("➡️ Ready for the next AI agent step.");

  } catch (error) {
    console.error(
      "\n❌ Failed to process approved ticket."
    );

    console.error(
      error.body?.message ||
      error.message ||
      error
    );

    process.exit(1);
  }
}

main();

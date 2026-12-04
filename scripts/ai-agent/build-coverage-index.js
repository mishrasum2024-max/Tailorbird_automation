/*
 * ============================================================
 * BUILD COVERAGE INDEX (for the test-case generator)
 * ============================================================
 *
 * Writes data/coverage-index.md: per component, which scenarios of the
 * QA coverage map are COVERED (a linked test exists in tests/ today) or
 * MISSING, plus the tests that exist but are not linked to any scenario
 * yet (newer suites the map has not caught up with).
 *
 * Used by .claude/skills/coverage-gap-analysis/SKILL.md so generated
 * test cases close real gaps instead of duplicating existing tests.
 *
 * Sources (read-only):
 *   - coverage map: $COVERAGE_MAP_FILE, else
 *     ai-qa-report-agent/data/coverage-map.json (in CI the workflow
 *     copies it from the ai-qa-report-data branch first)
 *   - component ↔ spec config: ai-qa-report-agent/config/components.json
 *   - tests/*.spec.js, parsed with the QA agent's spec parser
 *
 * Never fails the workflow: without a coverage map it still writes the
 * per-component test inventory and says the map was unavailable.
 * ============================================================
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const TESTS_DIR = path.join(ROOT, "tests");
const OUTPUT_FILE = path.join(ROOT, "data", "coverage-index.md");
const DEFAULT_MAP_FILE = path.join(ROOT, "ai-qa-report-agent", "data", "coverage-map.json");

const { parseSpecText } = require("../../ai-qa-report-agent/scripts/lib/specParser");
const { loadComponents, componentForSpec, UNMAPPED } = require("../../ai-qa-report-agent/scripts/lib/components");

// Specs newer than ai-qa-report-agent/config/components.json. Used only
// when that config does not map the spec yet.
const EXTRA_SPEC_COMPONENTS = {
  TC36_FEAT1236_ColumnTerminology: "Capex",
  TC37_ReconciliationHub: "Reconciliation Hub",
  TC38_ReconcileInvoiceDrawer: "Reconciliation Hub",
};

const MAX_TITLE = 110;

// LLM-based coverage lives in a separate repository and is NEVER part of
// this coverage: whole components that are LLM-driven, plus any scenario or
// test about AI chat / Piper / AI generation / bid levelling / prompts.
// ("confirmation prompt" dialogs are not LLM features.)
const EXCLUDED_COMPONENTS = new Set(["Reports"]);
const LLM_PATTERN = /\b(AI|LLM|Piper|chat\w*|levell?ing|bid book|takeoffs)\b|(?<!confirmation )\bprompts?\b/i;

function isLlmBased(...texts) {
  return texts.some(text => LLM_PATTERN.test(String(text || "").replace(/[-_.]/g, " ")));
}

function shorten(text, max = MAX_TITLE) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

// "TC610 @regression @reconciliationHub : RH-01 Opens …" → "RH-01 Opens …"
function readableTitle(title) {
  return shorten(
    String(title)
      .replace(/^(FEAT-\d+-)?TC\d+[A-Za-z]?\s*/, "")
      .replace(/@[\w:-]+/g, "")
      .replace(/^\s*:\s*/, "")
  );
}

function readCoverageMap() {
  const file = process.env.COVERAGE_MAP_FILE || DEFAULT_MAP_FILE;
  if (!fs.existsSync(file)) return { map: null, file };
  try {
    return { map: JSON.parse(fs.readFileSync(file, "utf8")), file };
  } catch (error) {
    console.warn(`⚠️ Coverage map unreadable (${error.message}).`);
    return { map: null, file };
  }
}

function collectTests(components) {
  const tests = [];
  for (const fileName of fs.readdirSync(TESTS_DIR).filter(f => f.endsWith(".spec.js")).sort()) {
    const spec = fileName.replace(/\.spec\.js$/, "");
    const text = fs.readFileSync(path.join(TESTS_DIR, fileName), "utf8");
    let component = componentForSpec(components, spec);
    if (component === UNMAPPED && EXTRA_SPEC_COMPONENTS[spec]) component = EXTRA_SPEC_COMPONENTS[spec];
    for (const test of parseSpecText(spec, text)) {
      // TC34_ReportPage also holds the (non-AI) user-role CSV import test.
      const own = (test.tags || []).includes("@userRoleImport") ? "Organization, Team & Roles" : component;
      tests.push({ ...test, component: own });
    }
  }
  return tests;
}

function main() {
  const components = loadComponents();
  const tests = collectTests(components);
  const testsByKey = new Map(tests.map(t => [t.key, t]));
  const { map, file: mapFile } = readCoverageMap();

  const linkedKeys = new Set();
  const sections = [];
  const summary = [];
  const excluded = { components: [], scenarios: 0, tests: 0 };

  const componentNames = [
    ...new Set([
      ...(map?.components || []).map(c => c.name),
      ...components.map(c => c.name),
      ...tests.map(t => t.component),
    ]),
  ];

  for (const name of componentNames) {
    const mapComponent = (map?.components || []).find(c => c.name === name);
    if (EXCLUDED_COMPONENTS.has(name)) {
      excluded.components.push(name);
      continue;
    }
    const allScenarios = mapComponent?.scenarios || [];
    const allTests = tests.filter(t => t.component === name);
    const scenarios = allScenarios.filter(s => !isLlmBased(s.id, s.title));
    const componentTests = allTests.filter(t => !isLlmBased(t.title));
    excluded.scenarios += allScenarios.length - scenarios.length;
    excluded.tests += allTests.length - componentTests.length;
    if (!scenarios.length && !componentTests.length) continue;

    const covered = [];
    const missing = [];
    for (const scenario of scenarios) {
      const existing = (scenario.tests || []).filter(key => testsByKey.has(key));
      existing.forEach(key => linkedKeys.add(key));
      if (existing.length) {
        covered.push({ scenario, ids: existing.map(key => testsByKey.get(key).tcId || key.split(":")[1]) });
      } else {
        missing.push(scenario);
      }
    }

    const unlinked = componentTests.filter(t => !linkedKeys.has(t.key));
    const specs = [...new Set(componentTests.map(t => t.spec))];

    summary.push(
      `| ${name} | ${scenarios.length ? `${covered.length}/${scenarios.length}` : "—"} | ${missing.length} | ${componentTests.length} | ${unlinked.length} |`
    );

    const lines = [
      `## ${name}`,
      "",
      `Specs: ${specs.length ? specs.map(s => `\`${s}\``).join(", ") : "(none yet)"} · tests today: ${componentTests.length}` +
        (scenarios.length ? ` · scenarios covered: ${covered.length}/${scenarios.length}` : ""),
      "",
    ];

    if (missing.length) {
      lines.push(`### ❌ Missing (${missing.length}) — prefer these when the ticket touches them`, "");
      missing.forEach(s => lines.push(`- \`${s.id}\` — ${shorten(s.title)}`));
      lines.push("");
    }

    if (covered.length) {
      lines.push(`### ✅ Covered (${covered.length}) — do not duplicate unless the ticket changes the behaviour`, "");
      covered.forEach(({ scenario, ids }) => lines.push(`- ${shorten(scenario.title)} — ${ids.join(", ")}`));
      lines.push("");
    }

    if (unlinked.length) {
      lines.push(`### Tests not linked to a scenario yet (${unlinked.length}) — also existing coverage`, "");
      unlinked.forEach(t => lines.push(`- ${t.tcId || "(no id)"} \`${t.spec}\`: ${readableTitle(t.title)}`));
      lines.push("");
    }

    sections.push(lines.join("\n"));
  }

  const header = [
    "# Coverage index",
    "",
    `Built ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC from tests/ (${tests.length} tests) and ` +
      (map
        ? `the QA coverage map (updated ${String(map.updatedAt || map.generatedAt || "unknown").slice(0, 10)}).`
        : `NO coverage map (not found at ${path.relative(ROOT, mapFile)}) — only the test inventory is listed.`),
    "",
    "A scenario is ✅ covered only when one of its linked tests exists in tests/ today.",
    "How to use this file: `.claude/skills/coverage-gap-analysis/SKILL.md`.",
    "",
    `**LLM-based coverage is out of scope here** (it lives in a separate repository): left out — ` +
      `component(s) ${excluded.components.join(", ") || "none"}, ${excluded.scenarios} AI/LLM scenario(s), ` +
      `${excluded.tests} AI/LLM test(s). Never write test cases for them.`,
    "",
    "| Component | Covered | Missing | Tests today | Not linked |",
    "|---|---|---|---|---|",
    ...summary,
    "",
  ].join("\n");

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, `${header}\n${sections.join("\n")}`, "utf8");

  console.log(`✅ Coverage index written: ${path.relative(ROOT, OUTPUT_FILE)}`);
  console.log(`   Tests parsed: ${tests.length} · coverage map: ${map ? "yes" : "NO"}`);
}

try {
  main();
} catch (error) {
  // Never block generation over the index.
  console.warn(`⚠️ Coverage index not built: ${error.message}`);
  try {
    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(
      OUTPUT_FILE,
      `# Coverage index\n\nNot available this run (${error.message}). Search tests/ for the feature area instead.\n`,
      "utf8"
    );
  } catch (writeError) {
    // ignore
  }
}

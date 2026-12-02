const fs = require("fs");
const { expect } = require("@playwright/test");
const { Logger } = require("../utils/logger");
const { healingLocator } = require("../utils/locatorHealer");
const { ensureLeftPanelExpanded } = require("../utils/leftPanelExpander");
const { LoginPage } = require("./loginPage");
const { ReconciliationHubPage, fillTemplate, maskEmail, normalize } = require("./reconciliationHubPage");
const data = require("../fixture/reconcileDrawer.json");
const L = require("../locators/reconcileDrawerLocator");

const T = data.timeouts;
const D = data.drawer;

function formatAmount(value) {
  return `$${Number(value).toLocaleString(data.formats.locale)}`;
}

function formatMoney(value) {
  if (value == null) return null;
  const n = Number(value);
  const body = Math.abs(n).toLocaleString(data.formats.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "-" : ""}$${body}`;
}

function formatIsoDate(value) {
  if (value == null) return null;
  const [y, m, d] = String(value).slice(0, 10).split("-");
  return d ? `${m}/${d}/${y}` : String(value);
}

class ReconcileDrawerPage {
  constructor(page) {
    this.page = page;
    this.baseUrl = String(process.env.BASE_URL || "").replace(/\/+$/, "");
    this.hub = new ReconciliationHubPage(page);
    this.drawer = healingLocator(L.drawerStrategies(page, D.title));
    this.drawerClose = healingLocator(L.drawerCloseStrategies(this.drawer));
    this.pencilButtons = this.hub.rowAction("reconcile");
    this.archiveButtons = this.hub.rowAction("archive");
    this.pencilTooltip = healingLocator(L.namedTooltipStrategies(page, data.hub.rowActionTooltip));
    this.pmsAlert = healingLocator(L.namedAlertStrategies(this.drawer, page, D.pmsMessageTitle));
    this.selectJobAlert = healingLocator(L.textAlertStrategies(this.drawer, page, D.selectJobAlert));
    this.jobInput = healingLocator(L.textboxStrategies(this.drawer, D.placeholders.job));
    this.vendorInput = healingLocator(L.textboxStrategies(this.drawer, D.placeholders.vendor));
    this.reconcileButton = healingLocator(L.drawerButtonStrategies(this.drawer, page, D.reconcileButton));
    this.listbox = healingLocator(L.openListboxStrategies(page));
    this.options = healingLocator(L.listboxOptionsStrategies(this.listbox));
    this.payableTable = healingLocator(L.payableTableStrategies(this.drawer));
    this.writeRequests = [];
    this._onRequest = request => {
      const url = request.url();
      if (!url.startsWith(this.baseUrl) || !url.includes("/api/") || ["GET", "HEAD", "OPTIONS"].includes(request.method())) return;
      const path = url.slice(this.baseUrl.length);
      if (data.api.readOnlyPosts.some(p => path.split("?")[0] === p)) return;
      this.writeRequests.push(`${request.method()} ${path}`);
    };
  }

  static hasSession() {
    return fs.existsSync(data.sessionFile);
  }

  // Signs in again when the session file is missing, expired, or points at another organization.
  static async ensureSession(browser) {
    if (ReconcileDrawerPage.hasSession()) {
      const probe = await browser.newContext({ storageState: data.sessionFile });
      try {
        // Added 2026-12-02 (insert-only). TC622 (3-worker headed run): this probe got a transient 400 (org null)
        // — the same backend DB blip that 400'd POST /api/bird-table/rows in TC438 ("Failed query ...
        // organization_membership") — so a still-valid session was treated as expired; the next worker's probe
        // was valid again. Re-probe up to 4× (5s apart) while it answers ≥400 or fails, before the check below.
        for (let probeAttempt = 1; probeAttempt <= 4; probeAttempt++) {
          const early = await probe.request
            .get(`${String(process.env.BASE_URL || "").replace(/\/+$/, "")}${data.api.currentOrganization}`)
            .catch(() => null);
          if (early && early.status() < 400) break;
          Logger.info(`Session probe answered ${early ? early.status() : "no response"} — re-probing in 5s (${probeAttempt}/4)`);
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
        const res = await probe.request.get(`${String(process.env.BASE_URL || "").replace(/\/+$/, "")}${data.api.currentOrganization}`);
        const name = res.status() === 200 ? (await res.json().catch(() => ({}))).name : null;
        if (name === data.organizationName) {
          Logger.info(`${data.sessionFile} is valid for "${name}"`);
          return;
        }
        Logger.info(`${data.sessionFile} is not usable (status ${res.status()}, org "${name}") - signing in again`);
      } finally {
        await probe.close();
      }
    } else {
      Logger.info(`No ${data.sessionFile} yet - signing in`);
    }
    // Added 2026-12-02 (insert-only). Headed run with the session file deleted: TC38's
    // test.use({ storageState: data.sessionFile }) also applies to this browser.newContext(), so it
    // threw "ENOENT ... ReconciliationUserSessionState.json" before the login below could create it.
    // Seed an empty (logged-out) state first; loginAndSaveSession() then overwrites it.
    if (!ReconcileDrawerPage.hasSession()) {
      fs.writeFileSync(data.sessionFile, JSON.stringify({ cookies: [], origins: [] }));
    }
    const context = await browser.newContext();
    try {
      await new ReconcileDrawerPage(await context.newPage()).loginAndSaveSession();
    } finally {
      await context.close();
    }
  }

  async loginAndSaveSession() {
    const email = process.env[data.env.email];
    const password = process.env[data.env.password];
    expect(email, `FAIL: ${data.env.email} must be set in .env`).toBeTruthy();
    expect(password, `FAIL: ${data.env.password} must be set in .env`).toBeTruthy();
    const login = new LoginPage(this.page);
    Logger.info("Opening the login page for the reconciliation user");
    await this.page.goto(process.env.LOGIN_URL, { waitUntil: "load" });
    // Added 2026-12-02 (insert-only). This context inherits TC38's test.use storageState, so when the session
    // is in fact still valid (see the transient-probe note in ensureSession) LOGIN_URL never shows the form.
    // MCP-verified live: with ReconciliationUserSessionState.json, LOGIN_URL → beta.tailorbird.com/ →
    // /financials/capex as the reconciliation user, no email field (TC622 waited 90s on it). If we land in
    // the app already signed into the expected organization, re-save that session and skip the form.
    const landedInApp = await Promise.race([
      login.emailInput.waitFor({ state: "visible", timeout: 60000 }).then(() => false),
      this.page.waitForURL(url => url.pathname.startsWith(data.paths.dashboard), { timeout: 60000 }).then(() => true),
    ]).catch(() => false);
    if (landedInApp) {
      const signedIn = await this.page.request
        .get(`${this.baseUrl}${data.api.currentOrganization}`)
        .then(r => (r.status() === 200 ? r.json() : {}))
        .catch(() => ({}));
      if (signedIn.name === data.organizationName) {
        Logger.info(`LOGIN_URL redirected into the app already signed into "${signedIn.name}" — re-saving the session`);
        await this.page.context().storageState({ path: data.sessionFile });
        Logger.success(`Session saved to ${data.sessionFile}`);
        return;
      }
    }
    await expect(login.emailInput, "FAIL: login email field must be visible").toBeVisible({ timeout: T.login });
    await login.emailInput.fill(email);
    Logger.info(`Email entered: ${maskEmail(email)}`);
    await login.continueButton.click();
    await expect(login.passwordInput, "FAIL: password field must appear after Continue").toBeVisible({ timeout: T.login });
    await login.passwordInput.fill(password);
    Logger.info("Password entered (masked)");
    await login.signInButton.click();
    await this.page.waitForURL(url => url.href.includes(data.paths.organizationSelection), { timeout: T.login });
    Logger.info(`Selecting organization "${data.organizationName}"`);
    const organization = healingLocator(L.organizationButtonStrategies(this.page, data.organizationName));
    await expect(organization, `FAIL: organization "${data.organizationName}" must be offered`).toBeVisible({ timeout: T.ui });
    await organization.click();
    await this.page.waitForURL(url => url.pathname.startsWith(data.paths.dashboard), { timeout: T.login });
    await ensureLeftPanelExpanded(this.page);
    const current = await this.getJson(data.api.currentOrganization);
    expect(current.name, "FAIL: signed-in organization").toBe(data.organizationName);
    Logger.success(`Signed in as ${maskEmail(email)} in "${current.name}"`);
    await this.page.context().storageState({ path: data.sessionFile });
    Logger.success(`Session saved to ${data.sessionFile}`);
  }

  startWriteMonitor() {
    this.writeRequests = [];
    this.page.on("request", this._onRequest);
  }

  stopWriteMonitor() {
    this.page.off("request", this._onRequest);
    return [...this.writeRequests];
  }

  async getJson(path) {
    const response = await this.page.request.get(`${this.baseUrl}${path}`);
    expect(response.status(), `FAIL: GET ${path} must return 200`).toBe(200);
    return response.json();
  }

  async getInvoice(invoiceId, jobId) {
    const query = jobId ? `${data.api.jobIdParam}${jobId}` : "";
    return this.getJson(`${data.api.reconciliation}${invoiceId}${query}`);
  }

  // The hub list row is read from a different endpoint than the drawer's own data, so it is an independent oracle.
  async getHubRow(invoiceId) {
    const row = ((await this.getJson(data.api.hubList)).rows || []).find(r => Number(r.id) === Number(invoiceId));
    expect(row, `FAIL: invoice id ${invoiceId} must be listed in the hub data`).toBeTruthy();
    return row;
  }

  async openHub() {
    await this.hub.gotoDashboard();
    await this.hub.openFromLeftPanel();
  }

  async pickInvoice(minimumLines = 1) {
    const list = await this.getJson(data.api.hubList);
    const rows = (list.rows || []).filter(r => r.payment_status === data.hub.reconcileNeededStatus && r.is_archived === false);
    Logger.info(`Reconcile-needed invoices available: ${rows.length}`);
    for (const row of rows) {
      const number = String(row.invoice_number);
      const clashes = rows.some(other => other.id !== row.id && [other.invoice_number, other.title].some(v => String(v ?? "").includes(number)));
      if (clashes) continue;
      const detail = await this.getInvoice(row.id);
      if (detail.invoice.property_name !== data.propertyName) continue;
      if ((detail.details || []).length < minimumLines) continue;
      Logger.success(`Using invoice ${number} (id ${row.id}, ${detail.details.length} line item(s))`);
      return { row, detail };
    }
    return null;
  }

  // Precondition helper: fails (never skips) when the shared data the drawer tests need is missing.
  async requireInvoice(minimumLines = 1) {
    const pick = await this.pickInvoice(minimumLines);
    expect(pick, `FAIL: precondition - a reconcile-needed invoice with ${minimumLines}+ line item(s) must exist on "${data.propertyName}" in "${data.organizationName}"`).toBeTruthy();
    return pick;
  }

  async getApprovedJobs(propertyId) {
    const jobs = await this.getJson(`${data.api.jobs}${propertyId}`);
    return jobs.filter(job => job.status === data.jobSelector.approvedStatus);
  }

  jobLabel(job) {
    return `${job.project_title}${data.jobSelector.labelSeparator}${job.title}`;
  }

  async pickJob(invoiceId, propertyId, jobType, isUsable) {
    const jobs = await this.getApprovedJobs(propertyId);
    for (const job of jobs.filter(j => j.job_type === jobType)) {
      const label = this.jobLabel(job);
      if (jobs.filter(j => this.jobLabel(j) === label).length !== 1) continue;
      const detail = await this.getInvoice(invoiceId, job.id);
      if (!isUsable(detail)) continue;
      Logger.success(`Using ${jobType} job "${label}" (id ${job.id})`);
      return { job, detail, label };
    }
    return null;
  }

  async requireJob(invoiceId, propertyId, jobType, isUsable, what) {
    const chosen = await this.pickJob(invoiceId, propertyId, jobType, isUsable);
    expect(chosen, `FAIL: precondition - ${what} must exist on "${data.propertyName}"`).toBeTruthy();
    return chosen;
  }

  async searchInvoice(invoiceNumber) {
    await this.hub.search(String(invoiceNumber));
    await this.hub.expectGridRowCount(1, `FAIL: searching "${invoiceNumber}" must show exactly that invoice`);
    Logger.info(`Hub filtered to invoice ${invoiceNumber}`);
  }

  // The reconcile-needed row must offer exactly the pencil and archive icons. The total count guards against any
  // extra action (Retry PMS Sync, View Invoice, Mark as Paid) even though those buttons have no accessible name.
  async expectReconcileRowActions() {
    await expect(this.hub.allRowActionButtons, `FAIL: the reconcile-needed row must show exactly ${data.hub.reconcileRowActionCount} actions`).toHaveCount(data.hub.reconcileRowActionCount);
    await expect(this.pencilButtons, "FAIL: the reconcile-needed row must show one pencil").toHaveCount(1);
    await expect(this.archiveButtons, "FAIL: the reconcile-needed row must show one archive icon").toHaveCount(1);
    for (const key of data.hub.absentRowActions) {
      await expect(this.hub.rowAction(key), `FAIL: "${key}" must not be offered on a reconcile-needed row`).toHaveCount(0);
      Logger.info(`Row action "${key}" absent as expected`);
    }
    await this.page.mouse.move(0, 0);
    await this.pencilButtons.hover();
    await expect(this.pencilTooltip, `FAIL: pencil tooltip must read "${data.hub.rowActionTooltip}"`).toBeVisible({ timeout: T.ui });
    Logger.success("Reconcile-needed row shows pencil + archive only; tooltip verified");
  }

  async openDrawer(invoiceId) {
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.url().endsWith(`${data.api.reconciliation}${invoiceId}`) && r.request().method() === "GET", { timeout: T.slow }),
      this.pencilButtons.click(),
    ]);
    expect(response.status(), "FAIL: opening the drawer must load the invoice (200)").toBe(200);
    await expect(this.drawer, "FAIL: Reconcile Invoice drawer must open").toBeVisible({ timeout: T.ui });
    await expect(this.jobInput, "FAIL: drawer content must load").toBeVisible({ timeout: T.ui });
    Logger.success(`Reconcile Invoice drawer opened for invoice id ${invoiceId}`);
    return response.json();
  }

  sectionField(title, label) {
    return healingLocator(L.sectionFieldStrategies(this.drawer, this.page, title, label));
  }

  // Value shown next to `label` in section `title` (the field's text without its label).
  async sectionValue(title, label) {
    const field = this.sectionField(title, label);
    await expect(field, `FAIL: label "${label}" must be shown in "${title}"`).toHaveCount(1, { timeout: T.ui });
    const text = normalize(await field.innerText());
    return normalize(text.startsWith(label) ? text.slice(label.length) : text);
  }

  async expectSectionValues(title, expected) {
    for (const [label, value] of Object.entries(expected)) {
      const actual = await this.sectionValue(title, label);
      expect(actual, `FAIL: "${title}" → "${label}"`).toBe(value);
      Logger.info(`${title} → ${label}: "${actual}"`);
    }
  }

  async expectTexts(texts, context) {
    for (const text of texts) {
      await expect(healingLocator(L.exactTextStrategies(this.drawer, text)).filter({ visible: true }), `FAIL: "${text}" must be shown (${context})`).not.toHaveCount(0);
      Logger.info(`${context}: "${text}" visible`);
    }
  }

  async expectPmsMessage(invoice) {
    const message = invoice.system_remarks?.pms_message;
    if (!message?.message) {
      await expect(this.pmsAlert, "FAIL: no PMS Message alert without a message").toHaveCount(0);
      Logger.info("Invoice has no PMS message — alert absent as expected");
      return;
    }
    await expect(this.pmsAlert, "FAIL: PMS Message alert must be shown").toBeVisible();
    await expect(this.pmsAlert, "FAIL: PMS Message text").toContainText(message.message);
    if (message.timestamp) {
      const shown = await this.page.evaluate(ts => new Date(ts).toLocaleString(), message.timestamp);
      await expect(this.pmsAlert, "FAIL: PMS Message timestamp").toContainText(shown);
    }
    Logger.success(`PMS Message (${message.type}): "${message.message}"`);
  }

  async expectProjectDetailsBeforeJob(invoice) {
    const property = fillTemplate(data.formats.nameWithCode, { name: invoice.property_name, code: invoice.property_code });
    await this.expectSectionValues(D.sections.project, {
      [D.labels.property]: property,
      [D.labels.contractNumber]: D.emptyValue,
      [D.labels.vendor]: D.emptyValue,
    });
    await expect(this.jobInput, "FAIL: Job must start empty").toHaveValue("");
    Logger.success("Project Details before a job verified");
  }

  // Checked against the hub list row (independent endpoint), not the response the drawer rendered.
  async expectInvoiceDetails(hubRow, invoice) {
    expect(Number(invoice.property_id), "FAIL: drawer invoice must belong to the hub row's property").toBe(Number(hubRow.property_id));
    await this.expectSectionValues(D.sections.invoice, {
      [D.labels.invoiceNumber]: String(hubRow.invoice_number),
      [D.labels.invoiceAmount]: hubRow.invoice_amount != null ? formatAmount(hubRow.invoice_amount) : D.emptyValue,
      [D.labels.paidAmount]: hubRow.paid_amount != null ? formatAmount(hubRow.paid_amount) : D.emptyValue,
      [D.labels.referenceNumber]: hubRow.payment_ref_number ?? D.emptyValue,
    });
    Logger.success(`Invoice Details match the hub row for ${hubRow.invoice_number}`);
  }

  lineRows(textboxName) {
    return healingLocator(L.lineRowStrategies(this.drawer, this.page, textboxName));
  }

  lineInput(lineRow, placeholder) {
    return healingLocator(L.textboxStrategies(lineRow, placeholder));
  }

  async expectLineAmounts(textboxName, details) {
    const rows = this.lineRows(textboxName);
    await expect(rows, `FAIL: one line row per invoice line (${details.length})`).toHaveCount(details.length);
    const shown = (await rows.allInnerTexts()).map(normalize);
    for (const detail of details) {
      const amount = formatAmount(detail.invoice_amount);
      expect(shown.some(text => text.includes(amount)), `FAIL: line amount ${amount} must be shown`).toBe(true);
      Logger.info(`Line ${detail.invoice_detail_id}: ${amount}`);
    }
  }

  async expectInitialScope(details) {
    await expect(this.selectJobAlert, "FAIL: yellow 'select a job' alert").toBeVisible();
    await this.expectTexts(D.contractColumns, "scope columns before a job");
    const selects = healingLocator(L.textboxStrategies(this.drawer, D.placeholders.lineBeforeJob));
    await expect(selects, "FAIL: one line select per invoice line").toHaveCount(details.length);
    for (const select of await selects.all()) await expect(select, "FAIL: line select disabled until a job is chosen").toBeDisabled();
    await this.expectLineAmounts(D.placeholders.lineBeforeJob, details);
    await this.expectReconcileState(false, D.hints.contract);
    Logger.success("Invoice Scope Details in their initial state");
  }

  async expectReconcileState(enabled, hint) {
    if (enabled) {
      await expect(this.reconcileButton, `FAIL: "${D.reconcileButton}" must be enabled`).toBeEnabled({ timeout: T.ui });
      for (const text of Object.values(D.hints)) await expect(healingLocator(L.exactTextStrategies(this.drawer, text)), `FAIL: hint "${text}" must be gone`).toHaveCount(0);
      Logger.success(`"${D.reconcileButton}" enabled, no hint shown`);
      return;
    }
    await expect(this.reconcileButton, `FAIL: "${D.reconcileButton}" must be disabled`).toBeDisabled({ timeout: T.ui });
    await expect(healingLocator(L.exactTextStrategies(this.drawer, hint)), `FAIL: hint "${hint}"`).toBeVisible();
    Logger.info(`"${D.reconcileButton}" disabled with hint "${hint}"`);
  }

  async expectPayable(payable) {
    if (!payable) {
      await expect(healingLocator(L.exactTextStrategies(this.drawer, D.sections.payable)), "FAIL: no PMS Payable section without payable data").toHaveCount(0);
      Logger.info("Invoice has no PMS payable — section absent as expected");
      return;
    }
    await this.expectTexts([D.sections.payable, data.payable.providers[payable.provider]], "PMS Payable header");
    const vendor = payable.vendorName
      ? payable.vendorCode ? fillTemplate(data.formats.nameWithCode, { name: payable.vendorName, code: payable.vendorCode }) : payable.vendorName
      : payable.vendorCode ? fillTemplate(data.formats.hashCode, { code: payable.vendorCode }) : null;
    const values = { ...payable, vendor };
    const expected = {};
    for (const field of data.payable.headerFields) {
      const raw = values[field.key];
      if (raw == null) continue;
      expected[field.label] = field.format === "date" ? formatIsoDate(raw) : field.format === "money" ? formatMoney(raw) : normalize(raw);
    }
    await this.expectSectionValues(D.sections.payable, expected);
    await this.expectPayableLines(payable.lines || []);
  }

  async expectPayableLines(lines) {
    if (!lines.length) {
      await expect(this.payableTable, "FAIL: no Line Items table without payable lines").toHaveCount(0);
      return;
    }
    const columns = data.payable.lineColumns.filter(c => c.alwaysShown || lines.some(l => l[c.key] != null));
    const headers = healingLocator(L.tableColumnHeaderStrategies(this.payableTable));
    expect((await headers.allInnerTexts()).map(normalize), "FAIL: PMS line item columns").toEqual(columns.map(c => c.label));
    const rows = healingLocator(L.bodyRowStrategies(this.payableTable));
    await expect(rows, "FAIL: one table row per PMS line").toHaveCount(lines.length);
    const rendered = [];
    for (const row of await rows.all()) rendered.push((await healingLocator(L.tableCellStrategies(row)).allInnerTexts()).map(normalize));
    for (const line of lines) {
      const match = rendered.find(cells => cells[columns.findIndex(c => c.key === "amount")] === formatMoney(line.amount) && (line.lineId == null || cells.includes(String(line.lineId))));
      expect(match, `FAIL: PMS line ${line.lineId} must be listed`).toBeTruthy();
      for (const [index, column] of columns.entries()) {
        if (line[column.key] == null || column.key === "amount") continue;
        expect(match[index], `FAIL: PMS line ${line.lineId} → ${column.label}`).toContain(normalize(line[column.key]));
      }
      Logger.info(`PMS line ${line.lineId}: ${match.join(" | ")}`);
    }
    Logger.success(`PMS Line Items table verified (${lines.length} row(s), ${columns.length} column(s))`);
  }

  async openDropdown(input) {
    await input.click();
    await expect(this.listbox, "FAIL: dropdown must open").toBeVisible({ timeout: T.ui });
  }

  async closeDropdown() {
    await this.page.keyboard.press("Escape");
    await expect(this.listbox, "FAIL: dropdown must close").toBeHidden({ timeout: T.ui });
  }

  async readOptionTexts() {
    return (await this.options.allTextContents()).map(normalize);
  }

  // "Project · Job" label of every option in the open job dropdown.
  async readJobOptionLabels() {
    const out = [];
    for (const option of await this.options.all()) out.push(normalize(await healingLocator(L.jobOptionLabelStrategies(option)).textContent()));
    return out;
  }

  // The job-type badge `badge` inside the option labelled `label`.
  jobOptionBadge(label, badge) {
    return healingLocator(L.jobOptionBadgeStrategies(this.option(label), this.page, badge));
  }

  option(text) {
    return healingLocator(L.optionByTextStrategies(this.listbox, this.page, text));
  }

  group(label) {
    return healingLocator(L.optionGroupStrategies(this.listbox, this.page, label));
  }

  async selectJob(invoiceId, label, jobId) {
    await this.openDropdown(this.jobInput);
    const [response] = await Promise.all([
      this.page.waitForResponse(r => r.url().endsWith(`${data.api.reconciliation}${invoiceId}${data.api.jobIdParam}${jobId}`) && r.request().method() === "GET", { timeout: T.slow }),
      this.option(label).click(),
    ]);
    expect(response.status(), "FAIL: choosing a job must load its options (200)").toBe(200);
    await expect(this.jobInput, "FAIL: chosen job must show in the Job field").toHaveValue(label);
    Logger.success(`Job selected: "${label}"`);
  }

  async clearInput(name) {
    const input = healingLocator(L.textboxStrategies(this.drawer, name));
    await input.hover();
    await healingLocator(L.inputClearStrategies(this.drawer, this.page, name)).click();
    await expect(input, `FAIL: "${name}" must be cleared`).toHaveValue("");
    Logger.info(`Cleared "${name}"`);
  }

  async chooseLineOption(lineRow, placeholder, optionText) {
    const input = this.lineInput(lineRow, placeholder);
    await this.openDropdown(input);
    await this.option(optionText).click();
    await expect(this.listbox, "FAIL: dropdown must close after choosing").toBeHidden({ timeout: T.ui });
    return input;
  }

  // Clicks Reconcile Invoice with its pre-flight request aborted at the network layer, so nothing reaches the server.
  // Returns the request body the drawer tried to send.
  async reconcileWithPreflightAborted() {
    const pattern = `**${data.api.preflight}*`;
    const captured = [];
    await this.page.route(pattern, route => {
      captured.push(route.request().postData());
      return route.abort();
    });
    try {
      await this.reconcileButton.click();
      await expect.poll(() => captured.length, { message: "FAIL: Reconcile must send the pre-flight check", timeout: T.ui }).toBeGreaterThan(0);
      await expect(healingLocator(L.textAlertStrategies(this.page, this.page, data.preflight.failedToastTitle)).first(), "FAIL: an aborted pre-flight must surface its failure").toBeVisible({ timeout: T.ui });
    } finally {
      await this.page.unroute(pattern);
    }
    await expect(this.drawer, "FAIL: the drawer must stay open when the pre-flight fails").toBeVisible();
    Logger.success(`Pre-flight check captured and aborted (${captured.length} request(s))`);
    return JSON.parse(captured[0]);
  }

  async closeWith(method) {
    if (method === "button") await this.drawerClose.click();
    if (method === "escape") await this.page.keyboard.press("Escape");
    if (method === "outside") {
      // Click the overlay at its left edge, which the drawer (anchored right) never covers.
      const overlay = healingLocator(L.drawerOverlayStrategies(this.page));
      const box = await overlay.boundingBox();
      await overlay.click({ position: { x: 10, y: Math.round(box.height / 2) } });
    }
    await expect(this.drawer, `FAIL: drawer must close via ${method}`).toBeHidden({ timeout: T.ui });
    Logger.success(`Drawer closed via ${method}`);
  }

  fill(template, values) {
    return fillTemplate(template, values);
  }
}

module.exports = { ReconcileDrawerPage };

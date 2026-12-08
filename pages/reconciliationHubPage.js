const fs = require("fs");
const { expect } = require("@playwright/test");
const { Logger } = require("../utils/logger");
const { healingLocator } = require("../utils/locatorHealer");
const { ensureLeftPanelExpanded } = require("../utils/leftPanelExpander");
const { waitForReadyRecoveringErrors } = require("../utils/errorLoadingDataRecovery");
const hub = require("../fixture/reconciliationHub.json");
const L = require("../locators/reconciliationHubLocator");

const T = hub.timeouts;

function fillTemplate(template, values) {
  return Object.entries(values).reduce((text, [key, value]) => text.split(`{${key}}`).join(String(value)), template);
}

function isoToUsDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${m}/${d}/${y}`;
}

function isoToChipDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${Number(m)}/${Number(d)}/${y}`;
}

function addDaysIso(iso, days) {
  const dt = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function money(n) {
  return `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function maskEmail(email) {
  const [user, domain] = String(email || "").split("@");
  return domain ? `${user.slice(0, 1)}***@${domain}` : "***";
}

function normalize(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

// RFC-4180 style CSV parsing: quoted fields may contain commas, doubled quotes and line breaks.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = String(text).replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => !(r.length === 1 && r[0] === ""));
}

class ReconciliationHubPage {
  constructor(page) {
    this.page = page;
    this.baseUrl = String(process.env.BASE_URL || "").replace(/\/+$/, "");
    this.createdTitles = [];
    const tb = hub.toolbar;

    this.navItem = healingLocator(L.navItemStrategies(page, hub.leftPanel.label));
    this.navLabels = healingLocator(L.navItemLabelsStrategies(page));
    this.navUserEmail = healingLocator(L.navUserEmailStrategies(page));
    this.breadcrumbHome = healingLocator(L.breadcrumbHomeStrategies(page, hub.breadcrumb.home));
    this.breadcrumbCurrent = healingLocator(L.breadcrumbCurrentStrategies(page, hub.breadcrumb.current));
    this.invoicesTab = healingLocator(L.tabStrategies(page, hub.tabs.invoices));
    this.poTab = healingLocator(L.tabStrategies(page, hub.tabs.po));
    this.invoicesPanel = healingLocator(L.invoicesPanelStrategies(page, hub.tabs.invoices));
    this.searchInput = healingLocator(L.searchInputStrategies(this.invoicesPanel, tb.searchPlaceholder));
    this.searchButton = healingLocator(L.namedButtonStrategies(this.invoicesPanel, tb.searchButton));
    this.clearSearchButton = healingLocator(L.namedButtonStrategies(this.invoicesPanel, tb.clearSearchButton));
    this.filterButton = healingLocator(L.toolbarButtonStrategies(page, tb.filter));
    this.viewButton = healingLocator(L.toolbarButtonStrategies(page, tb.view));
    this.tableButton = healingLocator(L.tableButtonStrategies(page, tb.table, tb.tableTestId));
    this.exportButton = healingLocator(L.toolbarButtonStrategies(page, tb.export));
    this.archiveButton = healingLocator(L.toolbarButtonStrategies(page, tb.archive));
    this.tooltip = healingLocator(L.tooltipStrategies(page)).filter({ visible: true });
    this.grid = healingLocator(L.gridStrategies(page));
    this.columnHeaders = healingLocator(L.allColumnHeadersStrategies(page));
    this.rowCheckboxes = healingLocator(L.rowCheckboxStrategies(page));
    this.headerCheckbox = healingLocator(L.headerCheckboxStrategies(page));
    this.viewInvoiceButtons = this.rowAction("viewInvoice");
    this.markAsPaidButtons = this.rowAction("markAsPaid");
    this.allRowActionButtons = healingLocator(L.allRowActionButtonsStrategies(page));
    this.emptyStateTitle = healingLocator(L.textStrategies(this.invoicesPanel, hub.emptyState.title));
    this.emptyStateSubtitle = healingLocator(L.textStrategies(this.invoicesPanel, hub.emptyState.subtitle));

    const fp = hub.filterPanel;
    this.filterPanel = healingLocator(L.filterPanelStrategies(page, fp.filterOptions, fp.apply));
    this.filterPanelTitle = healingLocator(L.textStrategies(this.filterPanel, fp.title));
    this.filterOptionsTitle = healingLocator(L.textStrategies(this.filterPanel, fp.filterOptions));
    this.resetFiltersButton = healingLocator(L.namedButtonStrategies(this.filterPanel, fp.resetFilters));
    this.applyButton = healingLocator(L.namedButtonStrategies(this.filterPanel, fp.apply));
    this.clearButton = healingLocator(L.namedButtonStrategies(this.filterPanel, fp.clear));
    this.filterPanelClose = healingLocator(L.panelCloseStrategies(this.filterPanel));
    this.chipRemoveButtons = healingLocator(L.allRemoveChipButtonsStrategies(this.filterPanel));
    this.appliedChipBlocks = healingLocator(L.appliedChipStrategies(this.filterPanel));
    this.dateFrom = healingLocator(L.dateInputStrategies(this.filterPanel, fp.fromLabel, fp.fromPlaceholder));
    this.dateTo = healingLocator(L.dateInputStrategies(this.filterPanel, fp.toLabel, fp.toPlaceholder));

    const vp = hub.viewPopover;
    this.viewPopover = healingLocator(L.dialogByTextStrategies(page, vp.title));
    this.viewNameInput = healingLocator(L.placeholderInputStrategies(this.viewPopover, vp.namePlaceholder));
    this.viewSaveIcon = healingLocator(L.iconButtonStrategies(this.viewPopover, vp.saveIcon));
    this.viewCancelIcon = healingLocator(L.iconButtonStrategies(this.viewPopover, vp.cancelIcon));
    this.viewResetToDefault = healingLocator(L.textStrategies(this.viewPopover, vp.resetToDefault));

    const ts = hub.tableSettings;
    this.tableSettings = healingLocator(L.dialogByTextStrategies(page, ts.title));
    this.addColumnNameInput = healingLocator(L.labelledInputStrategies(this.tableSettings, ts.addColumnForm.columnName));
    this.addColumnDescriptionInput = healingLocator(L.labelledInputStrategies(this.tableSettings, ts.addColumnForm.description));

    this.bulkDialog = healingLocator(L.dialogByNameStrategies(page, hub.bulkArchive.modalTitle));
    this.markPaidDialog = healingLocator(L.dialogByNameStrategies(page, hub.markAsPaid.title));
  }

  _apiMatch(fragment, method) {
    return r => r.url().includes(fragment) && r.request().method() === method;
  }

  async _getJson(path) {
    const res = await this.page.request.get(`${this.baseUrl}${path}`);
    expect(res.status(), `FAIL: GET ${path} must succeed`).toBe(200);
    return res.json();
  }

  async getApiRows() {
    const json = await this._getJson(hub.api.listPath);
    return json.rows || [];
  }

  async getApiColumns() {
    const json = await this._getJson(hub.api.listPath);
    return json.columns || [];
  }

  async getCurrentOrganization() {
    return this._getJson(hub.api.currentOrganization);
  }

  // `invoiceNumber` is this run's reference invoice (created in the spec's beforeAll); nothing is hardcoded.
  async getSeedRow(invoiceNumber) {
    const row = (await this.getApiRows()).find(r => r.invoice_number === invoiceNumber);
    expect(row, `FAIL: this run's reference invoice "${invoiceNumber}" must exist in the Reconciliation Hub data`).toBeTruthy();
    Logger.info(`Seed row from API: #${row.id} job ${row.job_id} project ${row.project_id} property ${row.property_id}`);
    return row;
  }

  async getJobInvoices(jobId) {
    const json = await this._getJson(`${hub.api.invoiceTablePath}&job_id=${jobId}`);
    return json.rows || [];
  }

  async getViewConfig() {
    const json = await this._getJson(`${hub.api.viewConfig}?tableName=${hub.api.listTable.split("=")[1]}`);
    return json.config || {};
  }

  // Rows from the grid's own data source (all rows, not only the rendered ones). Rendered cell text is read
  // separately with columnCellTexts().
  async getGridRows() {
    const sources = await this.grid.evaluateAll(grids => Promise.all(grids.map(async g => (await g.getSource()).map(r => ({ ...r })))));
    return sources.flat();
  }

  async headerTexts() {
    return (await this.columnHeaders.allInnerTexts()).map(t => t.trim()).filter(Boolean);
  }

  // Kept local instead of utils/columnResizeHelper.forceGridFullWidth: this grid needs 4000px to mount all 17 columns
  // plus Actions, and the shared helper (3000px, errors swallowed, fixed sleep) would hide a failure to widen.
  async forceGridFullWidth() {
    await this.grid.evaluate(g => {
      g.style.setProperty("width", "4000px", "important");
      g.style.setProperty("min-width", "4000px", "important");
    });
    await expect
      .poll(async () => (await this.headerTexts()).length, { message: "FAIL: widened grid must render every column header", timeout: T.ui })
      .toBeGreaterThanOrEqual(hub.columns.length);
  }

  async restoreGridWidth() {
    await this.grid.evaluate(g => {
      g.style.removeProperty("width");
      g.style.removeProperty("min-width");
    });
  }

  async isToolbarActive() {
    return this.filterButton.evaluate(btn => {
      for (let el = btn; el && el !== document.body; el = el.parentElement) {
        const s = getComputedStyle(el);
        if (s.opacity === "0" || s.visibility === "hidden" || s.display === "none") return false;
      }
      return getComputedStyle(btn).pointerEvents !== "none";
    });
  }

  async expectToolbarActive(active, message) {
    await expect.poll(() => this.isToolbarActive(), { message, timeout: T.ui }).toBe(active);
  }

  // Resets this user's personal layout (labels, order, sort, grouping, pins, filters) for the hub table.
  // The user's own saved views are preserved; only views created by this suite (viewNamePrefix) are removed.
  async resetUserTableConfig() {
    const table = hub.api.listTable.split("=")[1];
    const prefix = hub.viewPopover.viewNamePrefix;
    const labelsRes = await this._getJson(`${hub.api.viewConfig}?tableName=${table}&labels=1`);
    const userLabels = Object.fromEntries((labelsRes.columns || []).filter(c => c.userLabel != null).map(c => [c.columnName, null]));
    const r1 = await this.page.request.put(`${this.baseUrl}${hub.api.viewConfig}?labels=1`, {
      data: { tableName: table, scope: "user", labels: userLabels, columnOrder: null },
    });
    expect(r1.status(), "FAIL: resetting personal labels / column order must succeed").toBe(200);
    const keptViews = ((await this.getViewConfig()).views || []).filter(v => !String(v.name).startsWith(prefix));
    const cols = (await this.getApiColumns()).map(c => c.columnName);
    const r2 = await this.page.request.put(`${this.baseUrl}${hub.api.viewConfig}`, {
      data: {
        tableName: table,
        config: {
          views: keptViews,
          columnLabels: {},
          __defaultConfig: {
            filters: {},
            sorting: { columns: [] },
            grouping: [],
            columnPins: {},
            columnOrder: cols,
            columnSizes: {},
            columnVisibility: Object.fromEntries(cols.map(c => [c, true])),
          },
        },
      },
    });
    expect(r2.status(), "FAIL: resetting the personal layout must succeed").toBe(200);
    const leftovers = ((await this.getViewConfig()).views || []).filter(v => String(v.name).startsWith(prefix));
    for (const v of leftovers) {
      const del = await this.page.request.delete(`${this.baseUrl}${hub.api.viewConfig}?tableName=${table}&viewName=${encodeURIComponent(v.name)}`);
      expect(del.status(), `FAIL: deleting leftover view "${v.name}" must succeed`).toBe(200);
    }
    Logger.info(`Personal hub layout reset (labels cleared: ${Object.keys(userLabels).join(", ") || "none"}; own views kept: ${keptViews.length}; automation views removed: ${leftovers.length})`);
  }

  async tooltipFor(locator) {
    await this.page.mouse.move(0, 0);
    // The previous button's tooltip lingers while it closes; hovering too early reads its text.
    await expect(this.tooltip, "FAIL: the previous tooltip must close").toHaveCount(0, { timeout: T.ui });
    await locator.hover();
    await expect(this.tooltip, "FAIL: a tooltip must appear on hover").toBeVisible({ timeout: T.ui });
    const text = (await this.tooltip.innerText()).trim();
    Logger.info(`Tooltip: "${text}"`);
    return text;
  }

  async expectToast(title, message) {
    const toast = healingLocator(L.toastStrategies(this.page, title)).filter({ hasText: message });
    await expect(toast, `FAIL: toast "${title}" must say "${message}"`).toBeVisible({ timeout: T.ui });
    Logger.success(`Toast: "${title}" / "${message}"`);
  }

  async gotoDashboard() {
    Logger.info("Opening the dashboard");
    await this.page.goto(process.env.DASHBOARD_URL, { waitUntil: "domcontentloaded" });
    await ensureLeftPanelExpanded(this.page);
  }

  async openFromLeftPanel() {
    Logger.info(`Clicking "${hub.leftPanel.label}" in the left panel`);
    await ensureLeftPanelExpanded(this.page);
    await expect(this.navItem, `FAIL: "${hub.leftPanel.label}" must be in the left panel`).toBeVisible({ timeout: T.slow });
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(hub.api.listTable, "GET"), { timeout: T.slow }),
      this.navItem.click(),
    ]);
    expect(res.status(), "FAIL: Reconciliation Hub data API must return 200").toBe(200);
    await this.page.waitForURL(u => u.pathname === hub.path, { timeout: T.ui });
    await waitForReadyRecoveringErrors(this.page, this.searchInput, { label: "Reconciliation Hub", timeout: T.slow });
    Logger.success(`Reconciliation Hub opened (${this.page.url()})`);
    return res;
  }

  async reloadHub() {
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(hub.api.listTable, "GET"), { timeout: T.slow }),
      this.page.reload({ waitUntil: "domcontentloaded" }),
    ]);
    expect(res.status(), "FAIL: Reconciliation Hub data API must return 200 after reload").toBe(200);
    await waitForReadyRecoveringErrors(this.page, this.searchInput, { label: "Reconciliation Hub", timeout: T.slow });
  }

  async signedInUserEmail() {
    await ensureLeftPanelExpanded(this.page);
    const email = this.navUserEmail.first();
    await expect(email, "FAIL: the left panel must show the signed-in user's e-mail").toBeVisible({ timeout: T.ui });
    return normalize(await email.innerText());
  }

  async search(term, { useButton = false } = {}) {
    Logger.info(`Searching "${term}" (${useButton ? "Search button" : "Enter"})`);
    await this.searchInput.fill(term);
    if (useButton) await this.searchButton.click();
    else await this.searchInput.press("Enter");
  }

  async clearSearch() {
    await this.searchInput.fill("");
    await this.searchInput.press("Enter");
  }

  async expectGridRowCount(expected, message) {
    await expect.poll(async () => (await this.getGridRows()).length, { message, timeout: T.ui }).toBe(expected);
  }

  async openFilterPanel() {
    if (await this.filterOptionsTitle.isVisible().catch(() => false)) return;
    await this.filterButton.click();
    await expect(this.filterOptionsTitle, "FAIL: filter panel must open").toBeVisible({ timeout: T.ui });
  }

  async closeFilterPanel() {
    await this.filterPanelClose.click();
    await expect(this.filterOptionsTitle, "FAIL: filter panel must close with its x button").toBeHidden({ timeout: T.ui });
  }

  filterSection(title) {
    return healingLocator(L.filterSectionStrategies(this.filterPanel, this.page, title));
  }

  filterOption(sectionTitle, label) {
    return healingLocator(L.filterOptionCheckboxStrategies(this.filterSection(sectionTitle), label));
  }

  chipRemoveButton(section) {
    const fp = hub.filterPanel;
    return healingLocator(L.removeChipStrategies(this.filterPanel, `${fp.removeChipPrefix}${section}${fp.removeChipSuffix}`));
  }

  // "Applied Filters (n)" heading of the filter panel, matched exactly for the expected count.
  appliedFiltersTitle(count) {
    return healingLocator(L.textStrategies(this.filterPanel, `${hub.filterPanel.appliedPrefix} (${count})`));
  }

  async appliedChips() {
    return (await this.appliedChipBlocks.allInnerTexts()).map(t => normalize(t));
  }

  chipText(section, value) {
    return `${section}${hub.filterPanel.chipSeparator}${value}`;
  }

  async tickFilterOption(sectionTitle, label) {
    const section = this.filterSection(sectionTitle);
    const search = section.getByPlaceholder(hub.filterPanel.optionSearchPlaceholder, { exact: true });
    if (await search.count()) await search.fill(label);
    const option = this.filterOption(sectionTitle, label);
    await option.scrollIntoViewIfNeeded();
    await option.check();
    Logger.info(`Ticked "${label}" under "${sectionTitle}"`);
  }

  async applyFilters() {
    await expect(this.applyButton, "FAIL: Apply must be enabled after choosing a filter").toBeEnabled({ timeout: T.ui });
    await this.applyButton.click();
  }

  async applySingleFilter(sectionTitle, label) {
    await this.applyFilterValues(sectionTitle, [label]);
  }

  // Ticks several values of one section and applies them; the chip lists them joined by ", ".
  async applyFilterValues(sectionTitle, labels) {
    await this.openFilterPanel();
    for (const label of labels) await this.tickFilterOption(sectionTitle, label);
    await this.applyFilters();
    const chip = this.chipText(sectionTitle, labels.join(hub.filterPanel.valueSeparator));
    await expect.poll(async () => this.appliedChips(), { message: `FAIL: chip "${chip}" must be applied`, timeout: T.ui }).toContain(chip);
    return chip;
  }

  // Either side may be null to leave it empty (From-only / Until-only ranges).
  async setDateRange(fromUs, toUs) {
    if (fromUs != null) {
      await this.dateFrom.scrollIntoViewIfNeeded();
      await this.dateFrom.fill(fromUs);
      await this.dateFrom.press("Enter");
    }
    if (toUs != null) {
      await this.dateTo.scrollIntoViewIfNeeded();
      await this.dateTo.fill(toUs);
      await this.dateTo.press("Enter");
    }
  }

  async resetFilters() {
    await this.openFilterPanel();
    await this.resetFiltersButton.click();
  }

  columnHeader(name) {
    return healingLocator(L.columnHeaderStrategies(this.page, name));
  }

  headerButton(name, cssClass) {
    return healingLocator(L.headerButtonStrategies(this.columnHeader(name), cssClass));
  }

  async clickHeaderButton(name, cssClass) {
    const widened = !(await this.columnHeader(name).isVisible().catch(() => false));
    if (widened) await this.forceGridFullWidth();
    await this.columnHeader(name).hover();
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(hub.api.viewConfig, "PUT"), { timeout: T.ui }),
      this.headerButton(name, cssClass).click(),
    ]);
    if (widened) {
      await this.restoreGridWidth();
      await this.page.evaluate(() => window.scrollTo(0, 0));
    }
    expect(res.status(), `FAIL: saving the "${name}" header change must return 200`).toBe(200);
    return JSON.parse(res.request().postData() || "{}");
  }

  // Rendered text of every mounted cell in one column, read inside that column's own grid pane.
  async columnCellTexts(name) {
    const col = await this.columnHeader(name).getAttribute("aria-colindex");
    const cells = healingLocator(L.columnCellsStrategies(this.page, col));
    return (await cells.allInnerTexts()).map(t => normalize(t));
  }

  // Rendered text of several columns at once; widens the grid so every column is mounted, then restores it.
  async renderedCells(names) {
    await this.forceGridFullWidth();
    const out = {};
    try {
      for (const name of names) out[name] = await this.columnCellTexts(name);
    } finally {
      await this.restoreGridWidth();
    }
    return out;
  }

  groupChip(label) {
    return healingLocator(L.groupChipStrategies(this.invoicesPanel, label));
  }

  async removeGrouping(label) {
    const remove = healingLocator(L.groupChipRemoveStrategies(this.invoicesPanel, label));
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(hub.api.viewConfig, "PUT"), { timeout: T.ui }),
      remove.click(),
    ]);
    expect(res.status(), "FAIL: removing grouping must be saved").toBe(200);
    return JSON.parse(res.request().postData() || "{}");
  }

  tsButton(name) {
    return healingLocator(L.namedButtonStrategies(this.tableSettings, name));
  }

  addColumnFormButton(name) {
    return healingLocator(L.addColumnFormButtonStrategies(this.tableSettings, hub.tableSettings.addColumnForm.columnName, name));
  }

  displayNameInput(column) {
    return healingLocator(L.displayNameInputStrategies(this.tableSettings, `${column}${hub.tableSettings.displayNameSuffix}`));
  }

  async openTableSettings() {
    await this.tableButton.click();
    await expect(this.tableSettings, "FAIL: Table settings must open").toBeVisible({ timeout: T.ui });
  }

  // After a save, reopening the drawer reloads the column names; typing before that returns gets overwritten.
  async openTableSettingsAfterSave() {
    const reloaded = this.page
      .waitForResponse(r => r.url().includes(hub.api.viewConfig) && r.url().includes("labels=1") && r.request().method() === "GET", { timeout: 5000 })
      .then(r => r.finished())
      .catch(() => Logger.info("No column-name reload seen after opening Table settings"));
    await this.openTableSettings();
    await reloaded;
  }

  async closeTableSettings() {
    await this.tsButton(hub.tableSettings.close).click();
    await expect(this.tableSettings, "FAIL: Table settings must close").toBeHidden({ timeout: T.ui });
  }

  async clickTableSettingsSaving(buttonName, urlFragment = hub.api.viewConfig) {
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(urlFragment, "PUT"), { timeout: T.ui }),
      this.tsButton(buttonName).click(),
    ]);
    expect(res.status(), `FAIL: "${buttonName}" must be saved (table-view-config 200)`).toBe(200);
    return JSON.parse(res.request().postData() || "{}");
  }

  async openViewPopover() {
    if (await this.viewPopover.isVisible().catch(() => false)) return;
    await this.viewButton.click();
    await expect(this.viewPopover, "FAIL: View popover must open").toBeVisible({ timeout: T.ui });
  }

  savedViewItem(name) {
    return healingLocator(L.savedViewItemStrategies(this.viewPopover, name));
  }

  // Choosing a saved view closes the popover; wait for that so the next openViewPopover() cannot see it mid-close.
  async selectSavedView(name) {
    await this.openViewPopover();
    await this.savedViewItem(name).click();
    await expect(this.viewPopover, "FAIL: choosing a saved view closes the View popover").toBeHidden({ timeout: T.ui });
    Logger.info(`Saved view "${name}" selected`);
  }

  async saveView(name) {
    await this.openViewPopover();
    await expect(this.viewSaveIcon, "FAIL: save-view must be disabled while the name is empty").toBeDisabled();
    await this.viewNameInput.fill(name);
    await expect(this.viewSaveIcon, "FAIL: save-view must enable after typing a name").toBeEnabled();
    // Applying a filter also PUTs this config; wait for the request that carries the new view.
    const isViewSave = r => this._apiMatch(hub.api.viewConfig, "PUT")(r) && (r.request().postData() || "").includes(name);
    const [res] = await Promise.all([
      this.page.waitForResponse(isViewSave, { timeout: T.ui }),
      this.viewSaveIcon.click(),
    ]);
    expect(res.status(), "FAIL: saving the view must return 200").toBe(200);
    return JSON.parse(res.request().postData() || "{}");
  }

  async deleteView(name) {
    await this.openViewPopover();
    const item = this.savedViewItem(name);
    const del = healingLocator(L.savedViewDeleteStrategies(item));
    const [res] = await Promise.all([
      this.page.waitForResponse(this._apiMatch(hub.api.viewConfig, "DELETE"), { timeout: T.ui }),
      del.click(),
    ]);
    expect(res.status(), `FAIL: deleting view "${name}" must return 200`).toBe(200);
  }

  async exportCsv() {
    const [download] = await Promise.all([
      this.page.waitForEvent("download", { timeout: T.ui }),
      this.exportButton.click(),
    ]);
    const filePath = await download.path();
    const [headerRow = [], ...rows] = parseCsv(fs.readFileSync(filePath, "utf8"));
    const header = headerRow.filter((c, i, a) => !(i === a.length - 1 && c === ""));
    const body = rows.map(r => r.slice(0, header.length));
    Logger.info(`Export: ${download.suggestedFilename()} — ${body.length} rows, ${header.length} columns`);
    return { fileName: download.suggestedFilename(), header, rows: body };
  }

  async rowCheckboxFor(invoiceNumber) {
    const index = (await this.getGridRows()).findIndex(r => r.invoice_number === invoiceNumber);
    expect(index, `FAIL: invoice "${invoiceNumber}" must be in the grid`).toBeGreaterThanOrEqual(0);
    return healingLocator(L.rowCheckboxAtStrategies(this.page, index + 1));
  }

  async selectRowFor(invoiceNumber) {
    await (await this.rowCheckboxFor(invoiceNumber)).check({ force: true });
    Logger.info(`Selected row "${invoiceNumber}"`);
  }

  async unselectRowFor(invoiceNumber) {
    await (await this.rowCheckboxFor(invoiceNumber)).uncheck({ force: true });
    Logger.info(`Unselected row "${invoiceNumber}"`);
  }

  async openBulkArchive() {
    await this.archiveButton.click();
    await expect(this.bulkDialog, "FAIL: bulk Archive confirmation must open").toBeVisible({ timeout: T.ui });
  }

  // App PR #1614: the archive confirm lists one warning per invoice, labelled as the server labels it (invoice number, else #id).
  bulkWarning(row) {
    const number = typeof row.invoice_number === "string" ? row.invoice_number.trim() : "";
    return fillTemplate(hub.bulkArchive.itemWarning, { invoiceNumber: number || `#${row.id}` });
  }

  // The archive confirm must name exactly these grid rows, in any order (a contract-amount warning may follow them).
  async expectBulkArchiveWarnings(rows) {
    const b = hub.bulkArchive;
    await expect(this.bulkDialog.getByText(b.warningsHeading, { exact: true }), "FAIL: archive warnings must show").toBeVisible({ timeout: T.ui });
    for (const row of rows) {
      await expect(this.bulkDialog.getByText(this.bulkWarning(row), { exact: true }), `FAIL: archive confirm must name invoice #${row.id}`).toBeVisible({ timeout: T.ui });
    }
    const [head, tail] = b.itemWarning.split("{invoiceNumber}").map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    await expect(this.bulkDialog.getByText(new RegExp(`^${head}.+${tail}$`)), `FAIL: archive confirm must list exactly ${rows.length} invoice(s)`).toHaveCount(rows.length);
    Logger.info(`Archive confirm names ${rows.length} invoice(s)`);
  }

  bulkToast(count) {
    const b = hub.bulkArchive;
    return fillTemplate(count === 1 ? b.toastMessageSingular : b.toastMessagePlural, { count });
  }

  // One row action by its fixture key (viewInvoice, markAsPaid, reconcile, archive); ariaRowIndex limits it to one row.
  rowAction(key, ariaRowIndex) {
    const ra = hub.rowActions;
    return healingLocator(L.rowActionStrategies(this.page, ra[key], ra.icons[key], ariaRowIndex));
  }

  markPaidField(label) {
    return healingLocator(L.labelledInputStrategies(this.markPaidDialog, label, hub.markAsPaid.requiredMarker));
  }

  markPaidButton(name) {
    return healingLocator(L.namedButtonStrategies(this.markPaidDialog, name));
  }

  // dec0cb929 (2026-12-02): Payment Date is a DateField <input> (value MM/DD/YYYY); name kept so callers stay unchanged.
  get markPaidDateButton() {
    return healingLocator(L.paymentDateFieldStrategies(this.markPaidDialog, hub.markAsPaid.labels.paymentDate));
  }

  // Closes an open Payment Date calendar without closing the modal (Escape now closes both — MCP-verified 2026-12-04).
  async closeMarkPaidCalendar() {
    await healingLocator(L.dialogTitleStrategies(this.markPaidDialog)).first().click();
    await expect(this.calendar, "FAIL: the Payment Date calendar must close").toBeHidden({ timeout: T.ui });
    await expect(this.markPaidDialog, "FAIL: Mark as Paid modal must stay open").toBeVisible();
  }

  get markPaidCloseIcon() {
    return healingLocator(L.dialogCloseIconStrategies(this.markPaidDialog));
  }

  // By default exactly one row must be shown; { first: true } opens the modal from the first row for
  // label-only checks that do not depend on which invoice it is.
  async openMarkAsPaid({ first = false } = {}) {
    if (first) {
      const firstRow = this.rowAction("markAsPaid", 1);
      await expect(firstRow, "FAIL: the first row must offer Mark as Paid").toBeVisible({ timeout: T.ui });
      await firstRow.click();
    } else {
      await expect(this.markAsPaidButtons, "FAIL: exactly one row must be shown before opening Mark as Paid").toHaveCount(1);
      await this.markAsPaidButtons.click();
    }
    await expect(this.markPaidDialog, "FAIL: Mark as Paid modal must open").toBeVisible({ timeout: T.ui });
  }

  async expectMarkPaidClosed() {
    await expect(this.markPaidDialog, "FAIL: Mark as Paid modal must close").toBeHidden({ timeout: T.ui });
  }

  get calendar() {
    return healingLocator(L.calendarDropdownStrategies(this.page));
  }

  get calendarNext() {
    return healingLocator(L.calendarArrowStrategies(this.calendar, "next"));
  }

  get calendarPrevious() {
    return healingLocator(L.calendarArrowStrategies(this.calendar, hub.markAsPaid.calendarPrevious));
  }

  calendarDay(dayName) {
    return healingLocator(L.calendarDayStrategies(this.calendar, dayName));
  }

  async disabledCalendarDays() {
    return this.calendar.getByRole("button", { disabled: true }).count();
  }

  // Picks <day> of the previous month in the Payment Date picker and returns its ISO date.
  async pickPastPaymentDate(day) {
    const target = await this.page.evaluate(d => {
      const t = new Date();
      const x = new Date(t.getFullYear(), t.getMonth() - 1, d);
      const pad = n => String(n).padStart(2, "0");
      return {
        dayName: `${x.getDate()} ${x.toLocaleDateString("en-US", { month: "long" })} ${x.getFullYear()}`,
        long: x.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        us: `${pad(x.getMonth() + 1)}/${pad(x.getDate())}/${x.getFullYear()}`,
        iso: `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`,
      };
    }, day);
    await this.markPaidDateButton.click();
    await expect(this.calendar, "FAIL: date picker opens").toBeVisible({ timeout: T.ui });
    await this.calendarPrevious.click();
    await this.calendarDay(target.dayName).click();
    await expect(this.markPaidDateButton, `FAIL: Payment Date must show ${target.us}`).toHaveValue(target.us);
    Logger.info(`Payment Date set to ${target.long}`);
    return target;
  }

  invoiceField(page, placeholder) {
    return healingLocator(L.placeholderInputStrategies(page, placeholder));
  }

  gridText(text) {
    return healingLocator(L.gridTextStrategies(this.page, text));
  }

  mainText(text) {
    return healingLocator(L.mainTextStrategies(this.page, text));
  }

  rowLink(name) {
    return healingLocator(L.rowLinkStrategies(this.page, name));
  }

  // DateField shows MM/DD/YYYY (app commit dec0cb929).
  async browserTodayUs() {
    return this.page.evaluate(() => {
      const t = new Date();
      const pad = n => String(n).padStart(2, "0");
      return `${pad(t.getMonth() + 1)}/${pad(t.getDate())}/${t.getFullYear()}`;
    });
  }

  async browserTodayLong() {
    return this.page.evaluate(() => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }));
  }

  // Date-only ISO values are read as local midnight so the displayed calendar day never shifts with the runner's timezone.
  async browserLocaleDate(iso) {
    return this.page.evaluate(d => new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString(), iso);
  }

  async browserTodayDayName() {
    return this.page.evaluate(() => {
      const t = new Date();
      return `${t.getDate()} ${t.toLocaleDateString("en-US", { month: "long" })} ${t.getFullYear()}`;
    });
  }

  // Opens the permanent PO job (fixture seed.jobName) the way a user does: left panel "Jobs (Contracts & POs)" ->
  // search its title -> the row's job-ID link. Returns the job id read from the URL (never stored).
  async openSeedJob() {
    const page = this.page;
    const s = hub.seed;
    await ensureLeftPanelExpanded(page);
    const jobsNav = healingLocator(L.navItemStrategies(page, s.jobsNavLabel));
    await expect(jobsNav, `FAIL: "${s.jobsNavLabel}" must be in the left panel`).toBeVisible({ timeout: T.slow });
    await jobsNav.click();
    await page.waitForURL(u => u.pathname === s.routes.jobsList, { timeout: T.slow });
    const search = healingLocator(L.searchInputStrategies(page.getByRole("main"), hub.toolbar.searchPlaceholder));
    await waitForReadyRecoveringErrors(page, search, { label: "Jobs list", timeout: T.slow });
    await search.fill(s.jobName);
    await search.press("Enter");
    const jobLink = healingLocator(L.jobIdLinkStrategies(page, s.jobName));
    await expect(jobLink, `FAIL: job "${s.jobName}" (property "${s.propertyName}") must be listed exactly once in Jobs (Contracts & POs)`).toHaveCount(1, { timeout: T.slow });
    await jobLink.click();
    await page.waitForURL(u => u.pathname.startsWith(s.routes.job) && /^\d+$/.test(u.pathname.slice(s.routes.job.length)), { timeout: T.slow });
    const jobId = Number(new URL(page.url()).pathname.slice(s.routes.job.length));
    Logger.info(`Opened job "${s.jobName}" (#${jobId})`);
    return jobId;
  }

  // Creates this run's reference invoice: a new invoice on the permanent job, confirmed and approved on behalf
  // through the property's Invoice template, then read back from the hub data by its id.
  async createReferenceInvoice(runTag) {
    const { ids, jobId } = await this.createConfirmedInvoicesOnSeedJob(1, runTag);
    await this.approveOnBehalf(jobId, ids);
    let row;
    await expect
      .poll(async () => {
        row = (await this.getApiRows()).find(r => Number(r.id) === ids[0]);
        return row ? row.is_archived : undefined;
      }, { message: `FAIL: reference invoice #${ids[0]} must reach the Reconciliation Hub data`, timeout: T.slow, intervals: [3000] })
      .toBe(false);
    const title = `${hub.newInvoice.titlePrefix}${runTag}`;
    Logger.success(`Reference invoice "${row.invoice_number}" (#${row.id}, "${title}") is in the hub`);
    return { row, title };
  }

  async createConfirmedInvoicesOnSeedJob(count, runTag) {
    const ni = hub.newInvoice;
    const page = this.page;
    const jobId = await this.openSeedJob();
    const invoiceTab = healingLocator(L.tabStrategies(page, ni.jobInvoiceTab));
    const createBtn = healingLocator(L.toolbarButtonStrategies(page, ni.createInvoice));
    const ids = [];
    this.createdTitles.push(`${ni.titlePrefix}${runTag}`);
    for (let i = 0; i < count; i++) {
      await invoiceTab.click();
      await waitForReadyRecoveringErrors(page, createBtn, { label: "Job invoice tab", timeout: T.slow });
      const [rowRes] = await Promise.all([
        page.waitForResponse(this._apiMatch(hub.api.birdRows, "POST"), { timeout: T.slow }),
        createBtn.click(),
      ]);
      expect(rowRes.status(), "FAIL: Create Invoice must create the invoice row").toBeLessThan(300);
      const invoicePrefix = `${hub.seed.routes.job}${jobId}${hub.seed.routes.invoiceSegment}`;
      await page.waitForURL(u => u.pathname.startsWith(invoicePrefix), { timeout: T.slow });
      const id = Number(page.url().split(hub.seed.routes.invoiceSegment)[1].split(/[?#/]/)[0]);
      Logger.info(`Invoice #${id} created (draft) on job ${jobId}`);

      const cellPut = col => r => r.url().includes(hub.api.birdCells) && (r.request().postData() || "").includes(`"columnName":"${col}"`);
      const title = healingLocator(L.placeholderInputStrategies(page, ni.titlePlaceholder));
      await expect(title, "FAIL: invoice title field must show").toBeVisible({ timeout: T.slow });
      const titleSaved = page.waitForResponse(cellPut("title"), { timeout: T.ui });
      await title.fill(`${ni.titlePrefix}${runTag}`);
      await title.press("Tab");
      expect((await titleSaved).status(), "FAIL: invoice title must be saved").toBeLessThan(300);

      const amountHeader = this.columnHeader(ni.invoiceAmountColumn);
      await expect(amountHeader, "FAIL: invoice line grid must show the Invoice Amount column").toBeVisible({ timeout: T.slow });
      const col = await amountHeader.getAttribute("aria-colindex");
      const cell = healingLocator(L.columnCellsStrategies(page, col));
      // The cell editor mounts asynchronously after Enter; wait until it is open and focused (re-pressing Enter only
      // while it is not open), then fill it directly instead of typing blind into whatever has focus.
      const editor = healingLocator(L.gridCellEditorStrategies(page));
      await cell.click();
      await expect(async () => {
        if (!(await editor.isVisible())) await page.keyboard.press("Enter");
        await expect(editor).toBeFocused({ timeout: 3000 });
      }, "FAIL: the Invoice Amount cell editor must open").toPass({ timeout: T.ui });
      const amountSaved = page.waitForResponse(cellPut("invoice_amount"), { timeout: T.ui });
      await editor.fill(String(ni.amount));
      await editor.press("Enter");
      const amountRes = await amountSaved;
      expect(amountRes.status(), "FAIL: invoice amount must be saved").toBeLessThan(300);
      expect(Number(JSON.parse(amountRes.request().postData()).value), "FAIL: saved invoice amount").toBe(ni.amount);

      const dateSaved = page.waitForResponse(cellPut("invoice_date"), { timeout: T.ui });
      await healingLocator(L.invoiceDateButtonStrategies(page, ni.invoiceDatePlaceholder)).click();
      await healingLocator(L.todayDayStrategies(page, await this.browserTodayDayName())).click();
      expect((await dateSaved).status(), "FAIL: invoice date must be saved").toBeLessThan(300);

      await page.reload({ waitUntil: "domcontentloaded" });
      const confirm = healingLocator(L.namedButtonStrategies(page, ni.confirmInvoice));
      await expect(confirm, "FAIL: Confirm Invoice must enable after title, amount and date are saved").toBeEnabled({ timeout: T.slow });
      await confirm.click();
      const dialog = healingLocator(L.confirmDialogStrategies(page, ni.confirmDialogTitle, ni.confirmDialogMessage));
      await expect(dialog, "FAIL: Confirm Invoice dialog must open").toBeVisible({ timeout: T.ui });
      await expect(dialog).toContainText(ni.confirmDialogMessage);
      const [statusRes] = await Promise.all([
        page.waitForResponse(cellPut("status"), { timeout: T.slow }),
        healingLocator(L.namedButtonStrategies(dialog, ni.confirmButton)).click(),
      ]);
      expect(statusRes.status(), "FAIL: confirming the invoice must be saved").toBeLessThan(300);
      await page.waitForURL(u => !u.pathname.includes(hub.seed.routes.invoiceSegment), { timeout: T.slow });
      ids.push(id);
      Logger.success(`Invoice #${id} confirmed ($${ni.amount})`);
    }
    return { ids, jobId };
  }

  async expectInvoiceStatus(jobId, id, status) {
    await expect
      .poll(async () => (await this.getJobInvoices(jobId)).find(r => Number(r.id) === Number(id))?.status, {
        message: `FAIL: invoice #${id} must be "${status}"`,
        timeout: T.slow,
        intervals: [3000],
      })
      .toBe(status);
  }

  async approveOnBehalf(jobId, ids) {
    const ap = hub.newInvoice.approvals;
    const page = this.page;
    const approvalsNav = healingLocator(L.navItemStrategies(page, hub.leftPanel.approvalsLabel));
    await ensureLeftPanelExpanded(page);
    await approvalsNav.click();
    await page.waitForURL(u => u.pathname.startsWith(ap.path), { timeout: T.slow });
    const search = healingLocator(L.approvalsSearchStrategies(page, ap.searchPlaceholder));
    await waitForReadyRecoveringErrors(page, search, { label: "Approvals list", timeout: T.slow });
    const drawer = healingLocator(L.dialogByNameStrategies(page, ap.drawerTitle));
    const approveBtn = healingLocator(L.namedButtonStrategies(drawer, ap.approveOnBehalf));
    for (const id of ids) {
      for (let step = 1; step <= ap.maxSteps; step++) {
        await search.fill(String(id));
        await search.press("Enter");
        const row = healingLocator(L.approvalRowStrategies(page, String(id)));
        await expect(row, `FAIL: Approvals must list invoice #${id}`).toBeVisible({ timeout: T.slow });
        const rowIndex = await row.getAttribute("aria-rowindex");
        await healingLocator(L.rowByIndexButtonStrategies(page, rowIndex, ap.viewDetails)).click();
        await expect(drawer, `FAIL: approval details for #${id} must open`).toBeVisible({ timeout: T.slow });
        const offered = await approveBtn.waitFor({ state: "visible", timeout: T.ui }).then(() => true, () => false);
        if (!offered) {
          Logger.info(`#${id}: no "${ap.approveOnBehalf}" left after ${step - 1} step(s)`);
          await page.keyboard.press("Escape");
          break;
        }
        const [res] = await Promise.all([
          page.waitForResponse(
            r => r.request().method() === "POST" && r.url().includes(ap.approvePathPrefix) && r.url().split("?")[0].endsWith(ap.approvePathSuffix),
            { timeout: T.slow }
          ),
          approveBtn.click(),
        ]);
        expect(res.status(), `FAIL: approve on behalf of #${id} (step ${step}) must succeed`).toBeLessThan(300);
        const closedItself = await drawer.waitFor({ state: "hidden", timeout: T.ui }).then(() => true, () => false);
        if (!closedItself) {
          Logger.info(`#${id}: approval drawer stayed open after step ${step}; closing it with Escape`);
          await page.keyboard.press("Escape");
        }
        await expect(drawer, `FAIL: approval details for #${id} must close after step ${step}`).toBeHidden({ timeout: T.ui });
        Logger.info(`#${id}: approved on behalf (step ${step})`);
      }
      await this.expectInvoiceStatus(jobId, id, hub.newInvoice.approvedStatus);
      Logger.success(`Invoice #${id} is ${hub.newInvoice.approvedStatus}`);
    }
  }

  async archiveCreatedInvoices() {
    if (!this.createdTitles.length) return;
    const titles = [...this.createdTitles];
    this.createdTitles = [];
    const rows = await this.getApiRows();
    const leftover = titles.filter(t => rows.some(r => r.title === t && r.is_archived === false));
    if (!leftover.length) return;
    await this.gotoDashboard();
    await this.openFromLeftPanel();
    for (const t of leftover) Logger.info(`Cleanup: archived ${await this.archiveRowsMatching(t)} leftover invoice(s) titled "${t}"`);
  }

  // Bulk-archives every row matching `term`; checks the API status, the archived count and the toast.
  async archiveRowsMatching(term) {
    await this.search(term);
    // Added 2026-12-08 (insert-only). On a freshly opened hub the grid still holds the unfiltered rows for a moment
    // after Enter; reading them then made the archive confirm name invoices other than the searched one.
    // Every caller archives rows it knows are live, so wait until only matching rows remain.
    await expect
      .poll(async () => {
        const shown = await this.getGridRows();
        return shown.length > 0 && shown.every(r => String(r.title).includes(term) || String(r.invoice_number).includes(term));
      }, { message: `FAIL: the hub search must show only rows matching "${term}" before archiving`, timeout: T.ui })
      .toBe(true);
    const rows = await this.getGridRows();
    if (!rows.length) return 0;
    await this.headerCheckbox.check({ force: true });
    await this.openBulkArchive();
    await this.expectBulkArchiveWarnings(rows);
    const [res] = await Promise.all([
      this.page.waitForResponse(r => r.url().includes(hub.api.bulkDelete) && r.request().method() === "POST", { timeout: T.ui }),
      healingLocator(L.namedButtonStrategies(this.bulkDialog, hub.bulkArchive.confirm)).click(),
    ]);
    expect(res.status(), "FAIL: bulk archive must return 200").toBe(200);
    const { deleted } = await res.json();
    expect(deleted, "FAIL: archived count must equal the selected rows").toBe(rows.length);
    await this.expectToast(hub.bulkArchive.toastTitle, this.bulkToast(deleted));
    return deleted;
  }
}

module.exports = { ReconciliationHubPage, fillTemplate, isoToUsDate, isoToChipDate, addDaysIso, money, maskEmail, normalize };

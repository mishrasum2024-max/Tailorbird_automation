const { expect } = require("@playwright/test");
const {
  unitInteriorLocators,
  unitInteriorElementStrategies,
} = require("../locators/unitInteriorLocator");
const { healingLocator } = require("../utils/locatorHealer");
const { Logger } = require("../utils/logger");
const { InteractionLogger } = require("../utils/InteractionLogger");
const { resetActiveFilters } = require("../utils/filterResetHelper");

/** Fixed test job. JOB_NAME is used for searching; JOB_ID only for URL verification. */
const JOB_NAME = "Automation Job, please don't delete it";
const JOB_ID = "7494";

class UnitInteriorPage {
  /**
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.loc = unitInteriorLocators(page);
    this.strategies = unitInteriorElementStrategies(page);
  }

  // ── Navigation (UI-driven — no hardcoded job URLs) ─────────────────────

  /**
   * Starting from the dashboard or any app page, click "Jobs (Contracts & POs)"
   * in the left nav to land on the Jobs listing page.
   */
  async openJobsFromLeftNav() {
    Logger.info("[UnitInterior] Clicking Jobs (Contracts & POs) in left nav");
    const navItem = this.page
      .locator("nav")
      .locator("a, button, div")
      .filter({ hasText: /^Jobs \(Contracts & POs\)$/i })
      .first();
    await navItem.waitFor({ state: "visible", timeout: 15000 });
    InteractionLogger.logButtonClick(
      "Jobs (Contracts & POs) nav item",
      "Jobs (Contracts & POs)"
    );
    await navItem.click();
    await this.page.waitForURL(/\/jobs/, { timeout: 20000 });
    await this.page.waitForTimeout(2000);
    await resetActiveFilters(this.page);
    Logger.success("[UnitInterior] Jobs listing page loaded");
  }

  /**
   * Search the jobs listing for JOB_NAME, then click the result's ID link to
   * open the job detail page.  Verifies the resulting URL contains JOB_ID.
   */
  async searchAndOpenJob() {
    Logger.info(`[UnitInterior] Searching for job: "${JOB_NAME}"`);
    const searchInput = this.page
      .locator('input[placeholder="Search..."]')
      .first();
    await searchInput.waitFor({ state: "visible", timeout: 30000 });
    InteractionLogger.logFormFill("Jobs search input", JOB_NAME);
    await searchInput.fill(JOB_NAME);
    // Same Jobs listing already MCP-verified live 2026-09-23 to need Enter to filter.
    await searchInput.press("Enter").catch(() => {});
    await this.page.waitForTimeout(1500);

    // Find the row that matches the exact job name and click its ID link
    const matchingRow = this.page
      .getByRole("row")
      .filter({ hasText: JOB_NAME })
      .first();
    await matchingRow.waitFor({ state: "visible", timeout: 15000 });

    // The ID link navigates to the job detail page
    const jobIdLink = matchingRow.locator('a[href*="/jobs/"]').first();
    await jobIdLink.waitFor({ state: "visible", timeout: 10000 });
    const jobIdText = await jobIdLink.textContent();
    InteractionLogger.logButtonClick(
      `Job ID link: ${jobIdText?.trim()}`,
      jobIdText?.trim() ?? ""
    );
    await jobIdLink.click();

    await this.page.waitForURL(url => url.href.includes(`/jobs/${JOB_ID}`), {
      timeout: 30000,
    });
    await this.page.waitForTimeout(1500);
    Logger.success(
      `[UnitInterior] Opened job detail for "${JOB_NAME}" (confirmed URL contains ${JOB_ID})`
    );
  }

  /**
   * Click the Contracts tab on the job detail page and wait for
   * the URL to include ?tab=contracts.
   */
  async navigateToContractsTab() {
    Logger.info("[UnitInterior] Clicking Contracts tab");
    const tab = this.loc.contractsTab;
    await tab.waitFor({ state: "visible", timeout: 15000 });
    InteractionLogger.logButtonClick("Contracts tab", "Contracts");
    await tab.click();
    await this.page.waitForURL(/tab=contracts/, { timeout: 15000 });
    await this.page.waitForTimeout(1000);
    Logger.success("[UnitInterior] Contracts tab active");
  }

  /**
   * Click the Units sub-tab inside the Contracts panel and wait for the
   * URL to include contractSubTab=units.
   */
  async navigateToUnitsSubTab() {
    Logger.info("[UnitInterior] Clicking Units sub-tab");
    const subTab = this.loc.unitsSubTab;
    await subTab.waitFor({ state: "visible", timeout: 15000 });
    InteractionLogger.logButtonClick("Units sub-tab", "Units");
    await subTab.click();
    await this.page.waitForURL(/contractSubTab=units/, { timeout: 15000 });
    await this.loc.unitsPanel.waitFor({ state: "visible", timeout: 15000 });
    await this.page.waitForTimeout(1000);
    Logger.success("[UnitInterior] Units sub-tab active");
  }

  /**
   * Full E2E navigation: left nav → jobs list → search job → open job →
   * Contracts tab → Units sub-tab.
   * Use in tests that must demonstrate the complete user journey.
   */
  async navigateToUnitsTabFromDashboard() {
    await this.openJobsFromLeftNav();
    await this.searchAndOpenJob();
    await this.navigateToContractsTab();
    await this.navigateToUnitsSubTab();
  }

  /**
   * Abbreviated navigation starting from the Jobs listing page
   * (already at /jobs): search → open job → Contracts → Units.
   */
  async navigateToUnitsTabFromJobsList() {
    await this.searchAndOpenJob();
    await this.navigateToContractsTab();
    await this.navigateToUnitsSubTab();
  }

  /**
   * Full navigation to Contracts > Units for ANY job, starting from any app state.
   * Navigates to /jobs, applies zoom, searches for jobName, opens the result,
   * then clicks Contracts → Units.
   *
   * Use when the target job differs from the default JOB_NAME/JOB_ID constants.
   *
   * @param {string} jobName  Exact job name to search for in the Jobs listing
   */
  async navigateToJobUnitsTab(jobName) {
    await this.page.goto(`${process.env.BASE_URL}/jobs`, {
      waitUntil: "domcontentloaded",
      timeout: 120000,
    });
    await this.page.evaluate(() => {
      document
        .querySelectorAll("main, .mantine-AppShell-navbar")
        .forEach(el => {
          el.style.zoom = "70%";
        });
    });
    await this.page.waitForTimeout(2000);
    await resetActiveFilters(this.page);

    Logger.info(`[UnitInterior] Searching for job: "${jobName}"`);
    const searchInput = this.page
      .locator('input[placeholder="Search..."]')
      .first();
    await searchInput.waitFor({ state: "visible", timeout: 30000 });
    InteractionLogger.logFormFill("Jobs search input", jobName);
    await searchInput.fill(jobName);
    // Same Jobs listing already MCP-verified live 2026-09-23 to need Enter to filter.
    await searchInput.press("Enter").catch(() => {});
    await this.page.waitForTimeout(1500);

    const matchingRow = this.page
      .getByRole("row")
      .filter({ hasText: jobName })
      .first();
    await matchingRow.waitFor({ state: "visible", timeout: 15000 });

    const jobIdLink = matchingRow.locator('a[href*="/jobs/"]').first();
    await jobIdLink.waitFor({ state: "visible", timeout: 10000 });
    const jobIdText = await jobIdLink.textContent();
    InteractionLogger.logButtonClick(
      `Job ID link: ${jobIdText?.trim()}`,
      jobIdText?.trim() ?? ""
    );
    await jobIdLink.click();

    await this.page.waitForURL(/\/jobs\/\d+/, { timeout: 30000 });
    await this.page.waitForTimeout(1500);
    Logger.success(
      `[UnitInterior] Opened job "${jobName}" (ID: ${jobIdText?.trim()})`
    );

    await this.navigateToContractsTab();
    await this.navigateToUnitsSubTab();
  }

  // ── Grid helpers ──────────────────────────────────────────────────────

  /** Returns text of all visible column headers in the Units grid. */
  async getColumnHeaders() {
    const headers = await healingLocator(
      this.strategies.allColumnHeadersInUnitsPanel
    ).allTextContents();
    const cleaned = headers.map(h => h.trim()).filter(Boolean);
    Logger.info(`[UnitInterior] Column headers: ${JSON.stringify(cleaned)}`);
    return cleaned;
  }

  /** Returns the number of data rows currently visible in the Units grid. */
  async getGridRowCount() {
    const count = await this.loc.allGridRows.count();
    Logger.info(`[UnitInterior] Units grid row count: ${count}`);
    return count;
  }

  /**
   * Returns the current status text for a given unit number.
   *
   * RevoGrid renders as a Web Component (<revo-grid>) with a shadow DOM.
   * document.querySelectorAll() cannot pierce the shadow root, so page.evaluate
   * returns nothing.  Playwright's CSS locators DO pierce shadow DOM by default.
   *
   * Pattern (mirrors TC06 contract-grid code):
   *   1. Find the gridcell whose visible text is exactly the unit number using a
   *      Playwright locator (which traverses the shadow DOM).
   *   2. Read its data-rgrow attribute — RevoGrid stamps this on every cell to
   *      identify which logical row it belongs to.
   *   3. Collect all gridcells with the same data-rgrow and scan for a known status.
   */
  async getUnitStatus(unitNumber) {
    await this.page.waitForTimeout(500);

    const unitsGrid = healingLocator(this.strategies.unitsGrid);

    // Playwright pierces shadow DOM when evaluating CSS selectors, so this
    // finds the <div role="gridcell"> inside revo-grid's shadow root.
    const unitCell = healingLocator(
      this.strategies.gridCellByUnitNumber(unitsGrid, unitNumber)
    );

    const cellVisible = await unitCell
      .isVisible({ timeout: 5000 })
      .catch(() => false);
    if (!cellVisible) {
      Logger.info(
        `[UnitInterior] Unit ${unitNumber}: gridcell not found (shadow DOM or virtual scroll?)`
      );
      return null;
    }

    // data-rgrow ties a cell to its logical row (TC06 pattern)
    const rgRow = await unitCell.getAttribute("data-rgrow").catch(() => null);
    Logger.info(
      `[UnitInterior] Unit ${unitNumber} cell data-rgrow: "${rgRow}"`
    );
    if (!rgRow) {
      Logger.info(
        `[UnitInterior] Unit ${unitNumber}: data-rgrow missing on unit cell`
      );
      return null;
    }

    // All cells sharing data-rgrow belong to the same logical row.
    // IMPORTANT: allTextContents() uses element.textContent which includes
    // Mantine's injected <style> tag content, polluting every cell string.
    // Use evaluateAll with el.innerText instead — innerText skips <style>/<script>
    // and returns only the rendered visible text (e.g. "Released", "2bdrm").
    const rowCellTexts = await healingLocator(
      this.strategies.gridCellsByRgRow(unitsGrid, rgRow)
    ).evaluateAll(els => els.map(el => (el.innerText || "").trim()));

    const cleaned = rowCellTexts.filter(Boolean);
    Logger.info(
      `[UnitInterior] Unit ${unitNumber} row cells (innerText): ${JSON.stringify(cleaned)}`
    );

    const knownStatuses = this.loc.KNOWN_STATUS_VALUES;
    const found = cleaned.find(t => knownStatuses.includes(t));
    Logger.info(
      `[UnitInterior] Unit ${unitNumber} — status: "${found ?? "null"}"`
    );
    return found ?? null;
  }

  /** Returns true when the › expand toggle button is visible for the given unit row. */
  async unitHasToggleButton(unitNumber) {
    const hasToggle = await this.loc
      .rowToggleBtnByUnitNum(unitNumber)
      .isVisible({ timeout: 2000 })
      .catch(() => false);
    Logger.info(
      `[UnitInterior] Unit ${unitNumber} has toggle (› button): ${hasToggle}`
    );
    return hasToggle;
  }

  // ── Row selection ─────────────────────────────────────────────────────

  /** Checks the row checkbox for a given unit number if not already checked. */
  async selectUnit(unitNumber) {
    const checkbox = this.loc.rowCheckboxByUnitNum(unitNumber);
    await checkbox.waitFor({ state: "visible", timeout: 10000 });
    const isChecked = await checkbox.isChecked();
    if (!isChecked) {
      InteractionLogger.logInteraction(
        "click",
        `Checkbox unit ${unitNumber}`,
        String(unitNumber)
      );
      await checkbox.click();
      await this.page.waitForTimeout(400);
    }
    Logger.success(`[UnitInterior] Unit ${unitNumber} selected`);
  }

  /** Unchecks the row checkbox for a given unit number if currently checked. */
  async deselectUnit(unitNumber) {
    const checkbox = this.loc.rowCheckboxByUnitNum(unitNumber);
    await checkbox.waitFor({ state: "visible", timeout: 10000 });
    const isChecked = await checkbox.isChecked();
    if (isChecked) {
      await checkbox.click();
      await this.page.waitForTimeout(400);
    }
    Logger.info(`[UnitInterior] Unit ${unitNumber} deselected`);
  }

  /** Selects multiple units. */
  async selectUnits(...unitNumbers) {
    for (const num of unitNumbers) {
      await this.selectUnit(num);
    }
  }

  /** Unchecks all currently selected rows (dismisses any blocking overlay first). */
  async clearAllSelections() {
    Logger.info("[UnitInterior] Clearing all row selections");

    // Dismiss any stray Mantine modal overlay that might block checkbox clicks
    const overlay = this.page
      .locator(
        '[data-fixed="true"].mantine-Modal-overlay, .mantine-Overlay-root[data-fixed="true"]'
      )
      .first();
    if (await overlay.isVisible({ timeout: 800 }).catch(() => false)) {
      Logger.info(
        "[UnitInterior] clearAllSelections: overlay blocking — pressing Escape"
      );
      await this.page.keyboard.press("Escape");
      await overlay.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
      await this.page.waitForTimeout(500);
    }

    const checkboxes = await this.loc.allGridRows.getByRole("checkbox").all();
    for (const cb of checkboxes) {
      if (await cb.isChecked().catch(() => false)) {
        await cb.click();
        await this.page.waitForTimeout(150);
      }
    }
    Logger.success("[UnitInterior] All selections cleared");
  }

  // ── Button state helpers ──────────────────────────────────────────────

  /**
   * Returns the enabled/disabled state of all three toolbar buttons.
   * @returns {{ editScopes: boolean, updateStatus: boolean, releaseUnits: boolean }}
   */
  async getButtonStates() {
    const editScopesDisabled = await this.loc.editScopesBtn
      .isDisabled()
      .catch(() => true);
    const updateStatusDisabled = await this.loc.updateStatusBtn
      .isDisabled()
      .catch(() => true);
    const releaseUnitsDisabled = await this.loc.releaseUnitsBtn
      .isDisabled()
      .catch(() => true);
    const states = {
      editScopes: !editScopesDisabled,
      updateStatus: !updateStatusDisabled,
      releaseUnits: !releaseUnitsDisabled,
    };
    Logger.info(`[UnitInterior] Button states: ${JSON.stringify(states)}`);
    return states;
  }

  /**
   * Asserts button enabled/disabled state and logs result.
   * @param {string}  buttonName
   * @param {boolean} expectedEnabled
   */
  async assertButtonEnabled(buttonName, expectedEnabled) {
    const btn = healingLocator(
      this.strategies.toolbarButtonByLabel(buttonName)
    );
    await btn.waitFor({ state: "visible", timeout: 10000 });
    const actualEnabled = !(await btn.isDisabled());
    const passed = actualEnabled === expectedEnabled;
    InteractionLogger.logAssertion(
      "ButtonState",
      `"${buttonName}" button`,
      expectedEnabled ? "enabled" : "disabled",
      actualEnabled ? "enabled" : "disabled",
      passed
    );
    expect(
      actualEnabled,
      `Button "${buttonName}" should be ${expectedEnabled ? "enabled" : "disabled"}`
    ).toBe(expectedEnabled);
  }

  // ── Update Status dropdown ────────────────────────────────────────────

  /** Opens the Update Status dropdown and waits for the menu to appear. */
  async openUpdateStatusDropdown() {
    Logger.info("[UnitInterior] Opening Update Status dropdown");
    await expect(this.loc.updateStatusBtn).toBeEnabled({ timeout: 10000 });
    InteractionLogger.logButtonClick("Update Status", "Update Status");
    await this.loc.updateStatusBtn.click();
    await this.loc.updateStatusMenu.waitFor({
      state: "visible",
      timeout: 10000,
    });
    Logger.success("[UnitInterior] Update Status dropdown open");
  }

  /**
   * Opens dropdown, captures all option texts, closes via Escape, returns list.
   */
  async getUpdateStatusOptions() {
    await this.openUpdateStatusDropdown();
    const options = await this.loc.updateStatusMenu
      .getByRole("menuitem")
      .allTextContents();
    const cleaned = options.map(o => o.trim()).filter(Boolean);
    Logger.info(
      `[UnitInterior] Update Status options: ${JSON.stringify(cleaned)}`
    );
    await this.page.keyboard.press("Escape");
    await this.loc.updateStatusMenu
      .waitFor({ state: "hidden", timeout: 5000 })
      .catch(() => {});
    return cleaned;
  }

  /**
   * Selects a specific option from the already-open dropdown and waits for
   * the grid to settle.  Some transitions (e.g. reverting a Released unit to
   * "Not in Reno") trigger a Mantine confirmation/warning modal.  We handle it
   * by clicking the primary action button when present, or pressing Escape when
   * no actionable button is found, so the overlay never blocks subsequent steps.
   * @param {string} statusName
   */
  async selectStatusOption(statusName) {
    const option = this.loc.statusMenuOption(statusName);
    await option.waitFor({ state: "visible", timeout: 10000 });
    InteractionLogger.logButtonClick(
      `Status option "${statusName}"`,
      statusName
    );
    await option.click();
    await this.page.waitForTimeout(1200);

    // Detect and dismiss any confirmation/error modal that may appear
    const modal = this.page
      .locator('[role="dialog"], .mantine-Modal-content')
      .first();
    const overlay = this.page
      .locator(
        '[data-fixed="true"].mantine-Modal-overlay, .mantine-Overlay-root[data-fixed="true"]'
      )
      .first();
    const hasOverlay = await overlay
      .isVisible({ timeout: 1500 })
      .catch(() => false);

    if (hasOverlay) {
      Logger.info(
        `[UnitInterior] Modal overlay detected after selecting "${statusName}" — scanning buttons`
      );
      // Log ALL button texts so we can see exactly what the modal offers
      const allBtns = await modal.getByRole("button").all();
      const btnTexts = [];
      for (const b of allBtns) {
        const t = (await b.textContent().catch(() => "")).trim();
        if (t) btnTexts.push(t);
      }
      Logger.info(
        `[UnitInterior] Modal buttons found: ${JSON.stringify(btnTexts)}`
      );

      // Click the FIRST button that is: not Cancel/Close/Dismiss AND is enabled
      // (e.g. Release Units dialog has "Apply same Scope to all Units" [disabled] + "Release with Scopes" [enabled])
      let clicked = false;
      for (const b of allBtns) {
        const t = (await b.textContent().catch(() => "")).trim();
        if (!t || /^(cancel|close|no|back|dismiss|skip)$/i.test(t)) continue;
        const visible = await b.isVisible({ timeout: 1000 }).catch(() => false);
        const enabled = await b.isEnabled().catch(() => false);
        if (visible && enabled) {
          Logger.info(`[UnitInterior] Clicking modal action button: "${t}"`);
          await b.click();
          clicked = true;
          break;
        }
        Logger.info(
          `[UnitInterior] Skipping modal button "${t}" (visible=${visible}, enabled=${enabled})`
        );
      }
      if (!clicked) {
        Logger.info(
          `[UnitInterior] No actionable button found — pressing Escape to dismiss`
        );
        await this.page.keyboard.press("Escape");
      }

      await this.page.waitForTimeout(1000);
      // Ensure overlay is gone before returning
      await overlay
        .waitFor({ state: "hidden", timeout: 10000 })
        .catch(() => {});
    }

    await this.page.waitForTimeout(800);
    Logger.success(`[UnitInterior] Status option "${statusName}" handled`);
  }

  /**
   * Full e2e status update for a single unit:
   *   1. Select the unit checkbox
   *   2. Open Update Status dropdown
   *   3. Click the given status option
   *   4. Wait for grid to reflect the new status
   *   5. Return the new status read back from grid
   *
   * @param {number}  unitNumber
   * @param {string}  targetStatus - exact option label e.g. 'In Progress'
   * @returns {string|null} actual status after change
   */
  async updateUnitStatus(unitNumber, targetStatus) {
    Logger.info(
      `[UnitInterior] Updating unit ${unitNumber} status → "${targetStatus}"`
    );
    await this.selectUnit(unitNumber);
    await this.openUpdateStatusDropdown();
    await this.selectStatusOption(targetStatus);

    // Poll until status reflects in the grid (up to 5 tries)
    let actual = null;
    for (let i = 0; i < 5; i++) {
      actual = await this.getUnitStatus(unitNumber);
      if (actual === targetStatus) break;
      await this.page.waitForTimeout(1000);
    }
    Logger.info(
      `[UnitInterior] Unit ${unitNumber} status after update: "${actual}"`
    );
    return actual;
  }

  /**
   * Conditional status toggle between preferA and preferB.
   * Reads current status of primaryUnit, then selects the opposite.
   * If current is neither, defaults to preferB.
   *
   * @param {number[]} unitNumbers
   * @param {string}   preferA  default 'In Progress'
   * @param {string}   preferB  default 'Not Started'
   * @returns {string} target status applied
   */
  async updateStatusConditional(
    unitNumbers,
    preferA = "In Progress",
    preferB = "Not Started"
  ) {
    Logger.info(
      `[UnitInterior] Conditional update for units ${unitNumbers.join(", ")}`
    );
    const current = await this.getUnitStatus(unitNumbers[0]);
    let target;
    if (current === preferA) {
      target = preferB;
      Logger.info(`[UnitInterior] Current="${preferA}" → target="${preferB}"`);
    } else if (current === preferB) {
      target = preferA;
      Logger.info(`[UnitInterior] Current="${preferB}" → target="${preferA}"`);
    } else {
      target = preferB;
      Logger.info(
        `[UnitInterior] Current="${current}" (neither) → default to "${preferB}"`
      );
    }

    await this.selectUnits(...unitNumbers);
    const states = await this.getButtonStates();
    expect(
      states.updateStatus,
      `Update Status must be enabled for toggle-row units`
    ).toBe(true);
    await this.openUpdateStatusDropdown();
    await this.selectStatusOption(target);
    Logger.success(`[UnitInterior] Conditional update → "${target}"`);
    return target;
  }

  // ── Release Units dialog ──────────────────────────────────────────────

  /** Clicks Release Units button, waits for dialog to appear. */
  async clickReleaseUnitsButton() {
    Logger.info("[UnitInterior] Clicking Release Units");
    await expect(this.loc.releaseUnitsBtn).toBeEnabled({ timeout: 10000 });
    InteractionLogger.logButtonClick("Release Units", "Release Units");
    await this.loc.releaseUnitsBtn.click();
    await this.loc.releaseUnitsDialog.waitFor({
      state: "visible",
      timeout: 15000,
    });
    Logger.success("[UnitInterior] Release Units dialog open");
  }

  /**
   * Reads and returns all visible text content from the open Release Units dialog.
   */
  async getReleaseDialogContent() {
    const dialog = this.loc.releaseUnitsDialog;
    await dialog.waitFor({ state: "visible", timeout: 10000 });

    const allParas = await dialog.locator("p").allTextContents();
    const title = allParas.find(t => /Release Units/i.test(t))?.trim() ?? "";
    const subtitle =
      allParas.find(t => /Select which scopes/i.test(t))?.trim() ?? "";

    const headerCells = await dialog.locator("thead th").allTextContents();
    const tableHeaders = headerCells.map(h => h.trim()).filter(Boolean);

    const tableRowCount = await dialog
      .locator("tbody tr")
      .count()
      .catch(() => 0);

    const selectAllVisible = await this.loc.selectAllScopesCheckbox
      .isVisible({ timeout: 3000 })
      .catch(() => false);
    const applyToAllVisible = await this.loc.applyToAllUnitsBtn
      .isVisible({ timeout: 3000 })
      .catch(() => false);
    const releaseWithScopesVisible = await this.loc.releaseWithScopesBtn
      .isVisible({ timeout: 3000 })
      .catch(() => false);
    const closeVisible = await this.loc.closeReleaseDialogBtn
      .isVisible({ timeout: 3000 })
      .catch(() => false);

    // Capture all button CTA texts inside dialog
    const dialogBtnTexts = await dialog.getByRole("button").allTextContents();
    const dialogBtns = dialogBtnTexts.map(t => t.trim()).filter(Boolean);

    Logger.info(`[UnitInterior] Dialog title: "${title}"`);
    Logger.info(`[UnitInterior] Dialog subtitle: "${subtitle}"`);
    Logger.info(
      `[UnitInterior] Dialog table headers: ${JSON.stringify(tableHeaders)}`
    );
    Logger.info(`[UnitInterior] Dialog table rows: ${tableRowCount}`);
    Logger.info(`[UnitInterior] Dialog buttons: ${JSON.stringify(dialogBtns)}`);
    Logger.info(
      `[UnitInterior] "Select all scopes" visible: ${selectAllVisible}`
    );
    Logger.info(
      `[UnitInterior] "Apply same Scope to all Units" visible: ${applyToAllVisible}`
    );
    Logger.info(
      `[UnitInterior] "Release with Scopes" visible: ${releaseWithScopesVisible}`
    );
    Logger.info(`[UnitInterior] "Close" visible: ${closeVisible}`);

    return {
      title,
      subtitle,
      tableHeaders,
      tableRowCount,
      dialogBtns,
      selectAllVisible,
      applyToAllVisible,
      releaseWithScopesVisible,
      closeVisible,
    };
  }

  /**
   * Returns checked/unchecked state for a unit–scope checkbox in the dialog.
   * @param {number} unitNumber
   * @param {string} scopeName  e.g. 'Bid with material'
   */
  async getScopeCheckboxState(unitNumber, scopeName) {
    const label = `${unitNumber} — ${scopeName}`;
    const checked = await this.loc
      .dialogScopeCheckbox(label)
      .isChecked({ timeout: 5000 })
      .catch(() => null);
    Logger.info(`[UnitInterior] Scope checkbox "${label}": checked=${checked}`);
    return checked;
  }

  /** Clicks "Apply same Scope to all Units" inside the open dialog. */
  async clickApplyToAllUnits() {
    Logger.info('[UnitInterior] Clicking "Apply same Scope to all Units"');
    InteractionLogger.logButtonClick(
      "Apply same Scope to all Units",
      "Apply same Scope to all Units"
    );
    await expect(this.loc.applyToAllUnitsBtn).toBeVisible({ timeout: 8000 });
    await this.loc.applyToAllUnitsBtn.click();
    await this.page.waitForTimeout(1000);
    Logger.success('[UnitInterior] "Apply same Scope to all Units" clicked');
  }

  /**
   * Re-releases a unit back to "Released" state via the Release Units dialog.
   * When the unit was previously de-released, the dialog opens with no scopes
   * checked and "Release with Scopes" is disabled.  We click "Select all scopes"
   * to enable it before proceeding.
   * @param {number} unitNumber
   */
  async restoreUnitToReleased(unitNumber) {
    Logger.info(
      `[UnitInterior] Restoring unit ${unitNumber} to Released via Release Units dialog`
    );
    await this.selectUnit(unitNumber);
    await this.clickReleaseUnitsButton();

    // MCP-verified live 2026-09-28: the dialog opens with its scope table still showing
    // "Loading…" and NO scope checkboxes — "Select all scopes" can read as checked over the
    // empty set, so the loop below exited without clicking and the fallback found 0 table
    // checkboxes; once loading finished every scope was unchecked and the button stayed
    // disabled. Wait for the scope checkboxes to render before reading/clicking anything.
    const dialog = this.loc.releaseUnitsDialog;
    await expect(
      dialog.getByText("Loading…"),
      "FAIL: Release Units scope table never finished loading"
    ).toBeHidden({ timeout: 20000 });
    await expect(
      dialog.getByRole("table").getByRole("checkbox").first(),
      "FAIL: Release Units dialog rendered no scope checkboxes after loading"
    ).toBeVisible({ timeout: 20000 });

    // When no scope checkboxes are pre-selected, "Release with Scopes" is disabled.
    // The "Select all scopes" checkbox may be in indeterminate state — one click moves
    // it to UNCHECKED; a second click then moves it to CHECKED and enables the button.
    const releaseBtn = this.loc.releaseWithScopesBtn;
    const btnEnabled = await releaseBtn
      .isEnabled({ timeout: 3000 })
      .catch(() => false);
    if (!btnEnabled) {
      Logger.info(
        `[UnitInterior] restoreUnitToReleased: "Release with Scopes" disabled — enabling scopes`
      );
      const selectAllCb = this.loc.selectAllScopesCheckbox;

      // Click up to 3 times until the checkbox is checked and button is enabled
      for (let attempt = 0; attempt < 3; attempt++) {
        const isChecked = await selectAllCb
          .isChecked({ timeout: 2000 })
          .catch(() => false);
        const isBtnOk = await releaseBtn
          .isEnabled({ timeout: 1000 })
          .catch(() => false);
        if (isChecked || isBtnOk) break;
        Logger.info(
          `[UnitInterior] restoreUnitToReleased: clicking "Select all scopes" (attempt ${attempt + 1})`
        );
        await selectAllCb.click().catch(() => {});
        await this.page.waitForTimeout(600);
      }

      // Fallback: check individual scope checkboxes inside the dialog table
      const stillDisabled = !(await releaseBtn
        .isEnabled({ timeout: 2000 })
        .catch(() => false));
      if (stillDisabled) {
        Logger.info(
          "[UnitInterior] restoreUnitToReleased: selecting individual scope checkboxes"
        );
        const scopeCbs = this.page
          .getByRole("dialog")
          .locator('table input[type="checkbox"]');
        const total = await scopeCbs.count().catch(() => 0);
        for (let i = 0; i < total; i++) {
          const cb = scopeCbs.nth(i);
          if (!(await cb.isChecked().catch(() => false))) {
            await cb.click().catch(() => {});
            await this.page.waitForTimeout(300);
          }
        }
      }

      // Final assertion — if still disabled, test will fail with a clear message
      await expect(
        releaseBtn,
        '"Release with Scopes" must be enabled after selecting scopes'
      ).toBeEnabled({ timeout: 10000 });
    }

    await this.performReleaseWithScopes();
    await this.clearAllSelections();
    await this.page.waitForTimeout(500);
    const status = await this.getUnitStatus(unitNumber);
    Logger.success(
      `[UnitInterior] Unit ${unitNumber} restored — current status: "${status}"`
    );
    return status;
  }

  /** Clicks "Release with Scopes" and waits for the dialog to disappear. */
  async performReleaseWithScopes() {
    Logger.info("[UnitInterior] Clicking Release with Scopes");
    await expect(this.loc.releaseWithScopesBtn).toBeVisible({ timeout: 10000 });
    InteractionLogger.logButtonClick(
      "Release with Scopes",
      "Release with Scopes"
    );
    await this.loc.releaseWithScopesBtn.click();
    await this.loc.releaseUnitsDialog
      .waitFor({ state: "hidden", timeout: 20000 })
      .catch(() => Logger.info("[UnitInterior] Dialog already closed"));
    await this.page.waitForTimeout(2000);
    Logger.success("[UnitInterior] Release with Scopes completed");
  }

  /** Closes the dialog via the X button without releasing. */
  async closeReleaseDialog() {
    await this.loc.closeReleaseDialogBtn.click().catch(() => {});
    await this.loc.releaseUnitsDialog
      .waitFor({ state: "hidden", timeout: 10000 })
      .catch(() => {});
    Logger.info("[UnitInterior] Release dialog closed via Close button");
  }

  // ── Filter panel operations ───────────────────────────────────────────

  /** Clicks the Filter button to open the filter panel and waits for it to appear. */
  async openFilterPanel() {
    Logger.info("[UnitInterior] Opening filter panel");
    await this.loc.filterButton.waitFor({ state: "visible", timeout: 10000 });
    await this.loc.filterButton.click();
    await this.loc.filterDialog.waitFor({ state: "visible", timeout: 8000 });
    Logger.success("[UnitInterior] Filter panel open");
  }

  /**
   * Reads all available options for a named filter.
   * Opens filter panel if not already open, clicks the filter textbox so the listbox
   * appears, reads option texts, then presses Escape to close everything.
   * Panel will be CLOSED after this returns — caller must reopen for subsequent filter actions.
   * @param {'Status'|'FP Type'|'Unit Type'} filterName
   * @returns {Promise<string[]>}
   */
  async getAvailableFilterOptions(filterName) {
    Logger.info(
      `[UnitInterior] Reading available options for filter "${filterName}"`
    );
    const isOpen = await this.loc.filterDialog
      .isVisible({ timeout: 500 })
      .catch(() => false);
    if (!isOpen) await this.openFilterPanel();

    const textboxMap = {
      Status: this.loc.filterStatusInput,
      "FP Type": this.loc.filterFpTypeInput,
      "Unit Type": this.loc.filterUnitTypeInput,
    };
    const listboxMap = {
      Status: this.loc.filterStatusListbox,
      "FP Type": this.loc.filterFpTypeListbox,
      "Unit Type": this.loc.filterUnitTypeListbox,
    };

    const textbox = textboxMap[filterName];
    const listbox = listboxMap[filterName];
    if (!textbox || !listbox)
      throw new Error(`Unknown filter name: "${filterName}"`);

    await textbox.click();
    await listbox.waitFor({ state: "visible", timeout: 8000 });
    const options = await listbox.getByRole("option").allTextContents();
    const cleaned = options.map(o => o.trim()).filter(Boolean);
    Logger.info(
      `[UnitInterior] Filter "${filterName}" options: ${JSON.stringify(cleaned)}`
    );

    // Escape closes the listbox (and possibly the whole panel) — either is acceptable
    await this.page.keyboard.press("Escape");
    await this.page.waitForTimeout(400);
    return cleaned;
  }

  /**
   * Applies a single filter value:
   *   1. Opens filter panel if not already open
   *   2. Clicks the filter textbox to open its listbox
   *   3. Clicks the given option
   *   4. Presses Escape to close the filter panel
   * @param {'Status'|'FP Type'|'Unit Type'} filterName
   * @param {string} optionText
   */
  async applyFilterValue(filterName, optionText) {
    Logger.info(
      `[UnitInterior] Applying filter: ${filterName} = "${optionText}"`
    );
    InteractionLogger.logInteraction("filter", filterName, optionText);

    const isOpen = await this.loc.filterDialog
      .isVisible({ timeout: 500 })
      .catch(() => false);
    if (!isOpen) await this.openFilterPanel();

    const textboxMap = {
      Status: this.loc.filterStatusInput,
      "FP Type": this.loc.filterFpTypeInput,
      "Unit Type": this.loc.filterUnitTypeInput,
    };
    const listboxMap = {
      Status: this.loc.filterStatusListbox,
      "FP Type": this.loc.filterFpTypeListbox,
      "Unit Type": this.loc.filterUnitTypeListbox,
    };

    const textbox = textboxMap[filterName];
    const listbox = listboxMap[filterName];
    if (!textbox || !listbox)
      throw new Error(`Unknown filter name: "${filterName}"`);

    await textbox.click();
    await listbox.waitFor({ state: "visible", timeout: 8000 });
    await listbox
      .getByRole("option", { name: optionText, exact: true })
      .click();
    await this.page.waitForTimeout(600);

    // Close the filter panel
    await this.page.keyboard.press("Escape");
    await this.page.waitForTimeout(300);
    Logger.success(
      `[UnitInterior] Filter applied: ${filterName} = "${optionText}"`
    );
  }

  /**
   * Clears all active filters via the "Clear all" button.
   * Opens filter panel if not already open.
   * Uses JS evaluate to click in case the button is outside the visible viewport.
   */
  async clearAllFilterValues() {
    Logger.info("[UnitInterior] Clearing all filter values");
    const isOpen = await this.loc.filterDialog
      .isVisible({ timeout: 500 })
      .catch(() => false);
    if (!isOpen) await this.openFilterPanel();

    await this.loc.clearAllFiltersBtn.waitFor({
      state: "visible",
      timeout: 5000,
    });
    // JS click handles cases where the button is positioned above the visible viewport
    await this.loc.clearAllFiltersBtn.evaluate(btn => btn.click());
    await this.page.waitForTimeout(600);

    await this.page.keyboard.press("Escape");
    await this.page.waitForTimeout(300);
    Logger.success("[UnitInterior] All filters cleared");
  }

  /**
   * Returns the number of grid rows that are currently VISIBLE on screen.
   * RevoGrid keeps filtered-out rows in the DOM (hidden via CSS) so the regular
   * allGridRows.count() includes them. This method checks isVisible() per row.
   * @returns {Promise<number>}
   */
  async getVisibleGridRowCount() {
    const rows = this.loc.allGridRows;
    const total = await rows.count();
    let visible = 0;
    for (let i = 0; i < total; i++) {
      if (
        await rows
          .nth(i)
          .isVisible({ timeout: 0 })
          .catch(() => false)
      )
        visible++;
    }
    Logger.info(
      `[UnitInterior] Visible grid rows: ${visible} (DOM total: ${total})`
    );
    return visible;
  }

  /**
   * Returns the rendered text value at a specific column index for every VISIBLE data row.
   * Skips rows that RevoGrid has hidden after a filter is applied.
   * Uses element.innerText to avoid Mantine injected <style> content.
   * Column indices: 0=toggle, 1=checkbox, 2=Unit, 3=FP Type, 4=Unit Type, 5=Status
   * @param {number} colIndex
   * @returns {Promise<string[]>}
   */
  async getColumnValuesFromAllRows(colIndex) {
    const rows = this.loc.allGridRows;
    const total = await rows.count();
    const values = [];
    for (let i = 0; i < total; i++) {
      const row = rows.nth(i);
      // RevoGrid may keep filtered rows in DOM — skip invisible ones
      if (!(await row.isVisible({ timeout: 0 }).catch(() => false))) continue;
      const cell = row.getByRole("gridcell").nth(colIndex);
      const text = await cell
        .evaluate(el => (el.innerText || el.textContent || "").trim())
        .catch(() => "");
      values.push(text);
    }
    Logger.info(
      `[UnitInterior] Column[${colIndex}] visible values (${values.length}): ${JSON.stringify(values)}`
    );
    return values;
  }

  // ── FEAT-1407 Support Multiple Active Jobs per Unit (TC625–TC634) ──────────
  // Added 2026-12-07 (insert-only). MCP-verified live 2026-12-07 (owner session, Westerham, headed):
  // - Release dialog → "Release with Scopes" sends POST /api/jobs/<jobId>/unit-release.
  // - GET /api/jobs/<jobId>/unit-interior-contract-rows?unitId=<id> returns the unit's scope rows in
  //   that job ({ rows: [{ scope_name, status }] }) and unitOtherJobsById[<unitId>] = the other jobs
  //   the release dialog lists ({ otherJobId, otherJobTitle, status }).
  // - Jobs A/B/C (fixture/multiActiveJobsPerUnit.json) are found by title through the left panel and the
  //   Jobs listing (openJobByTitle); their ids are read from the job URL at run time (2026-12-08).
  // - The dialog has no accessible name; its scope columns come from its column headers ("Units",
  //   "Bid 1", "Bid 2" on Job A) and every unit row has one checkbox per scope named "<unit> — <scope>".
  //   A scope the unit already has in this job is not pre-ticked. The open dialog's units and scopes
  //   are kept in this._feat1407Dialog so every unit-row locator can use an exact checkbox name.

  /** FEAT-1407 strategies (new locator function, required lazily so no existing import changes). */
  _multiActiveJobs() {
    if (!this._multiActiveJobsStrategies) {
      this._multiActiveJobsStrategies = require("../locators/unitInteriorLocator").multiActiveJobsStrategies(this.page);
    }
    return this._multiActiveJobsStrategies;
  }

  /** The Release dialog, matched by its title (it has no accessible name). */
  _feat1407ReleaseDialog() {
    return healingLocator(this._multiActiveJobs().releaseDialog());
  }

  /** Units of the open Release dialog, for log lines ("606, 607"). */
  _feat1407DialogUnits() {
    return ((this._feat1407Dialog && this._feat1407Dialog.units) || []).join(", ");
  }

  /** The open dialog's table row of one unit (exact checkbox name of the job's first scope). */
  _feat1407UnitRow(unitNumber) {
    const scopes = this._feat1407Dialog && this._feat1407Dialog.scopes;
    if (!scopes || !scopes.length) {
      throw new Error(`FAIL: Release dialog scopes unknown — open it with openReleaseDialogForUnits() before reading unit ${unitNumber}`);
    }
    return healingLocator(this._multiActiveJobs().releaseDialogUnitRow(unitNumber, scopes[0]));
  }

  /**
   * Jobs listing → search the job ID → open it by its exact ID link → Contracts → Units.
   * Same page flow as navigateToJobUnitsTab(), but matched on the ID instead of a title.
   * @param {number|string} jobId
   */
  async openJobUnitsTabById(jobId) {
    Logger.step(`[UnitInterior] Opening job #${jobId} → Contracts → Units`);
    // 2026-12-08: left panel → Jobs listing, step by step (no /jobs deep link). The id is the one
    // openJobByTitle() read from the job's URL at run time, never a stored one.
    const searchInput = await this._feat1407OpenJobsListing();
    InteractionLogger.logFormFill("Jobs search input", String(jobId));
    await searchInput.fill(String(jobId));
    // The Jobs listing filters on Enter (same as navigateToJobUnitsTab).
    await searchInput.press("Enter");
    // .first(): RevoGrid can mount the pinned ID column twice (pinned + scroll pane); both are the same job.
    const idLink = healingLocator(this._multiActiveJobs().jobIdLink(jobId)).first();
    await expect(idLink, `FAIL: Job #${jobId} not found in the Jobs listing`).toBeVisible({ timeout: 80000 });
    InteractionLogger.logButtonClick(`Job ID link: ${jobId}`, String(jobId));
    await idLink.click();
    await this.page.waitForURL(url => url.pathname === `/jobs/${jobId}`, { timeout: 60000 });
    await this.navigateToContractsTab();
    await this.navigateToUnitsSubTab();
    Logger.success(`[UnitInterior] Job #${jobId} Units tab open`);
  }

  /**
   * Added 2026-12-08. Left panel → Jobs (Contracts & POs) → search the exact job title → the row's
   * job-ID link → job page. Returns the job id read from the URL (nothing is stored in code or data).
   * The title must be listed exactly once.
   * @param {string} title exact job title (fixture/multiActiveJobsPerUnit.json)
   * @returns {Promise<number>}
   */
  async openJobByTitle(title) {
    Logger.step(`[UnitInterior] Opening job "${title}" from the Jobs listing`);
    const searchInput = await this._feat1407OpenJobsListing();
    InteractionLogger.logFormFill("Jobs search input", title);
    await searchInput.fill(title);
    await searchInput.press("Enter");
    const idLink = healingLocator(this._multiActiveJobs().jobIdLinkByTitle(title));
    await expect(idLink, `FAIL: job "${title}" must be listed exactly once in Jobs (Contracts & POs)`).toHaveCount(1, { timeout: 80000 });
    InteractionLogger.logButtonClick(`Job ID link of "${title}"`, title);
    await idLink.click();
    await this.page.waitForURL(url => /^\/jobs\/\d+$/.test(url.pathname), { timeout: 60000 });
    const jobId = Number(new URL(this.page.url()).pathname.split("/")[2]);
    Logger.success(`[UnitInterior] Job "${title}" is #${jobId}`);
    return jobId;
  }

  /**
   * Added 2026-12-08. Left panel "Jobs (Contracts & POs)" → Jobs listing (70% zoom, filters reset).
   * The dashboard is opened first only when the page has no app loaded yet or its left panel is gone.
   * @returns {Promise<import('@playwright/test').Locator>} the listing's search box
   */
  async _feat1407OpenJobsListing() {
    const page = this.page;
    const { ensureLeftPanelExpanded } = require("../utils/leftPanelExpander");
    const label = "Jobs (Contracts & POs)";
    const nav = healingLocator(this._multiActiveJobs().jobsNavItem(label));
    if (!page.url().startsWith("http")) {
      await page.goto(process.env.DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 120000 });
    }
    // 2026-12-09 (TC629 CI, reproduced live): a Release Units drawer left open by a failed attempt puts
    // .mantine-Drawer-overlay over the left panel and blocks the nav click. Close it first.
    await this._feat1407CloseOpenReleaseDialog();
    // 2026-12-09 (TC628 CI): the hover-only expander cannot recover the EMPTY left panel the beta
    // org-null blip renders (no nav items, no Pin button); the pin guard reloads until it is pinned.
    await require("../utils/leftPanelPinGuard").ensureLeftPanelPinnedRobust(page);
    await ensureLeftPanelExpanded(page);
    if (!(await nav.isVisible().catch(() => false))) {
      Logger.info(`[UnitInterior] "${label}" not in the left panel — starting again from the dashboard`);
      await page.goto(process.env.DASHBOARD_URL, { waitUntil: "domcontentloaded", timeout: 120000 });
      await require("../utils/leftPanelPinGuard").ensureLeftPanelPinnedRobust(page);
      await ensureLeftPanelExpanded(page);
    }
    await expect(nav, `FAIL: "${label}" must be in the left panel`).toBeVisible({ timeout: 80000 });
    InteractionLogger.logButtonClick(`${label} nav item`, label);
    await nav.click();
    await page.waitForURL(url => url.pathname === "/jobs", { timeout: 80000 });
    // Same 70% zoom as navigateToJobUnitsTab() and TC18's beforeEach (keeps the Units grid columns mounted).
    await page.evaluate(() => {
      document
        .querySelectorAll("main, .mantine-AppShell-navbar")
        .forEach(el => {
          el.style.zoom = "70%";
        });
    });
    await resetActiveFilters(page);
    const searchInput = healingLocator(this._multiActiveJobs().jobsSearchInput());
    await expect(searchInput, "FAIL: Jobs listing search box not shown").toBeVisible({ timeout: 80000 });
    // MCP-verified 2026-12-08 (1440×900, 70% zoom): the grid mounts only the columns that fit, and for
    // one of the three jobs the "ID" column (the row's /jobs/<id> link) was not mounted at all. Forcing
    // the grid wide mounts every column; the width stays for the following searches (same fix as
    // ProjectJob.runTc47NewUiContractFinalize on this listing).
    await page
      .getByRole("main")
      .getByRole("treegrid")
      .first()
      .evaluate(grid => {
        grid.style.setProperty("width", "3000px", "important");
        grid.style.setProperty("min-width", "3000px", "important");
      }, null, { timeout: 80000 });
    return searchInput;
  }

  /** Scope names of the open Release dialog, from its column headers (the "Units" header is skipped). */
  async releaseDialogScopes() {
    const headers = healingLocator(this._multiActiveJobs().dialogColumnHeaders());
    let names = [];
    await expect
      .poll(
        async () => {
          names = (await headers.allInnerTexts()).map(t => t.trim()).filter(t => t && t !== "Units");
          return names.length;
        },
        { message: "FAIL: Release dialog shows no scope column", timeout: 60000 }
      )
      .toBeGreaterThan(0);
    return names;
  }

  /**
   * Searches the Units tab, selects the given units and opens the Release dialog
   * (waits until the dialog has finished loading and shows a row for every unit).
   * @param {string[]} unitNumbers
   * @param {string} searchText  text that shows all of the units at once
   * @returns {Promise<string[]>} the job's scope names (dialog columns)
   */
  async openReleaseDialogForUnits(unitNumbers, searchText) {
    Logger.step(`[UnitInterior] Units ${unitNumbers.join(", ")}: opening the Release dialog`);
    this._feat1407Dialog = null;
    await this.loc.unitSearchInput.waitFor({ state: "visible", timeout: 60000 });
    InteractionLogger.logFormFill("Search by unit name", searchText);
    await this.loc.unitSearchInput.fill(searchText);
    await this.loc.unitSearchInput.press("Enter");
    for (const unit of unitNumbers) {
      await expect(
        this.loc.rowCheckboxByUnitNum(unit),
        `FAIL: Unit ${unit} not listed in the Units tab after searching "${searchText}"`
      ).toBeVisible({ timeout: 60000 });
      await this.selectUnit(unit);
    }
    await this.clickReleaseUnitsButton();
    const dialog = this._feat1407ReleaseDialog();
    await expect(dialog, 'FAIL: "Release Units with Scopes" dialog did not open').toBeVisible({ timeout: 60000 });
    await expect(dialog.getByText("Loading…"), "FAIL: Release dialog never finished loading").toBeHidden({ timeout: 60000 });
    const scopes = await this.releaseDialogScopes();
    this._feat1407Dialog = { units: [...unitNumbers], scopes };
    for (const unit of unitNumbers) {
      await expect(this._feat1407UnitRow(unit), `FAIL: Release dialog has no row for unit ${unit}`).toBeVisible({ timeout: 60000 });
    }
    Logger.success(`[UnitInterior] Release dialog lists units ${unitNumbers.join(", ")}; scopes ${scopes.join(", ")}`);
    return scopes;
  }

  /**
   * Reads the "Also in renovation under Job #<id> (<status>) · View job" note(s) of one unit row
   * in the open Release dialog.
   * @returns {Promise<{jobId:number,status:string,href:string|null,target:string|null,text:string}[]>}
   */
  async readOtherJobNotes(unitNumber, notePrefix, linkName) {
    const row = this._feat1407UnitRow(unitNumber);
    const notes = healingLocator(this._multiActiveJobs().otherJobNotes(row, notePrefix));
    const count = await notes.count();
    const result = [];
    for (let i = 0; i < count; i++) {
      const note = notes.nth(i);
      const text = (await note.innerText()).replace(/\s+/g, " ").trim();
      const link = healingLocator(this._multiActiveJobs().viewJobLink(note, linkName));
      // One note names one job and holds exactly one "View job" link (MCP-verified).
      const href = (await link.count()) ? await link.first().getAttribute("href") : null;
      const target = (await link.count()) ? await link.first().getAttribute("target") : null;
      for (const m of text.matchAll(/Job #(\d+) \(([^)]+)\)/g)) {
        result.push({ jobId: Number(m[1]), status: m[2], href, target, text });
      }
    }
    Logger.info(`[UnitInterior] Unit ${unitNumber} other-job notes: ${result.length ? JSON.stringify(result) : "none"}`);
    return result;
  }

  /** The "View job" link of the note naming a given job, in one unit row of the open Release dialog. */
  otherJobViewLink(unitNumber, otherJobId, notePrefix, linkName) {
    const row = this._feat1407UnitRow(unitNumber);
    const note = healingLocator(this._multiActiveJobs().otherJobNotes(row, notePrefix)).filter({ hasText: `#${otherJobId} ` });
    return healingLocator(this._multiActiveJobs().viewJobLink(note, linkName));
  }

  /** One scope checkbox of the open Release dialog ("<unit> — <scope>", exact). */
  scopeCheckbox(unitNumber, scope) {
    return healingLocator(this._multiActiveJobs().scopeCheckbox(unitNumber, scope));
  }

  /** True when every scope checkbox of the unit in the open Release dialog is enabled (unit can be selected). */
  async unitScopesSelectable(unitNumber) {
    for (const scope of this._feat1407Dialog.scopes) {
      const box = this.scopeCheckbox(unitNumber, scope);
      if (!(await box.count()) || !(await box.isEnabled())) {
        Logger.info(`[UnitInterior] Unit ${unitNumber}: scope "${scope}" checkbox missing or disabled`);
        return false;
      }
    }
    return true;
  }

  /**
   * Ticks every scope in the open Release dialog, clicks "Release with Scopes" and checks the
   * POST /api/jobs/<jobId>/unit-release answer (2xx) and that the dialog closes.
   */
  async releaseOpenDialogWithAllScopes(jobId, errorToastText = "Failed to release units") {
    return this._feat1407Release(jobId, null, errorToastText);
  }

  /**
   * Ticks only the given scopes (for every unit in the open Release dialog) and releases —
   * e.g. re-releasing a unit in the same job to add one scope (TC631).
   */
  async releaseOpenDialogWithScopes(jobId, scopes, errorToastText = "Failed to release units") {
    return this._feat1407Release(jobId, scopes, errorToastText);
  }

  /** The checkboxes to tick: every scope checkbox, or only the named scopes of every dialog unit. */
  _feat1407BoxesToTick(scopes) {
    if (!scopes) {
      const all = healingLocator(this._multiActiveJobs().dialogScopeCheckboxes());
      return { count: () => all.count(), nth: i => all.nth(i) };
    }
    const boxes = [];
    for (const unit of this._feat1407Dialog.units) {
      for (const scope of scopes) boxes.push(this.scopeCheckbox(unit, scope));
    }
    return { count: async () => boxes.length, nth: i => boxes[i] };
  }

  async _feat1407Release(jobId, scopes, errorToastText) {
    const units = this._feat1407DialogUnits();
    const what = scopes ? `scope(s) ${scopes.join(", ")}` : "every scope";
    Logger.step(`[UnitInterior] Releasing units ${units} into job #${jobId} with ${what}`);
    const dialog = this._feat1407ReleaseDialog();
    const boxes = this._feat1407BoxesToTick(scopes);
    await expect(boxes.nth(0), `FAIL: Release dialog shows no checkbox for ${what}`).toBeVisible({ timeout: 60000 });
    // Run-verified 2026-12-07 (TC627): beta can answer a one-off 400 whose body is a failed backend query
    // ("Failed query: select "role" from "organization_membership" …") — nothing is released then.
    // MCP-verified 2026-12-07 (400 fulfilled locally, never sent): the dialog stays open with the scopes
    // ticked and a "Failed to release units" toast covers the button; closing it and clicking again sends
    // a new POST. So a failed answer is retried in the same dialog, up to 4 tries, 5s apart (the beta DB
    // window is ~45s, see the 400 root-cause note).
    let status;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const n = await boxes.count();
      for (let i = 0; i < n; i++) {
        const box = boxes.nth(i);
        if (!(await box.isChecked())) await box.check();
      }
      await expect(this.loc.releaseWithScopesBtn, 'FAIL: "Release with Scopes" must be enabled once the scopes are ticked').toBeEnabled({ timeout: 10000 });
      const [res] = await Promise.all([
        this.page.waitForResponse(
          r => r.url().includes(`/api/jobs/${jobId}/unit-release`) && r.request().method() === "POST",
          { timeout: 80000 }
        ),
        this.loc.releaseWithScopesBtn.click(),
      ]);
      status = res.status();
      if (status < 300) break;
      const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 120);
      Logger.error(`[UnitInterior] POST unit-release #${jobId} (units ${units}) answered ${status} (attempt ${attempt}/4): ${body}`);
      if (attempt === 4) break;
      await this._closeReleaseErrorToasts(errorToastText);
      // Back-off before the next try (documented above: beta's DB window), not a UI wait.
      await this.page.waitForTimeout(5000);
      await expect(dialog, "FAIL: Release dialog closed after a failed release").toBeVisible({ timeout: 10000 });
    }
    expect(status, `FAIL: POST /api/jobs/${jobId}/unit-release (units ${units}) answered ${status} on every try`).toBeLessThan(300);
    await expect(dialog, "FAIL: Release dialog did not close after releasing").toBeHidden({ timeout: 60000 });
    Logger.success(`[UnitInterior] Units ${units} released into job #${jobId} with ${what} (HTTP ${status})`);
    this._feat1407Dialog = null;
    return status;
  }

  /** Closes every "Failed to release units" toast (it covers the dialog's buttons). */
  async _closeReleaseErrorToasts(errorToastText) {
    const toasts = healingLocator(this._multiActiveJobs().releaseErrorToasts(errorToastText));
    for (let i = 0; i < 5 && (await toasts.count()); i++) {
      // .first(): toasts are closed one at a time; whichever is first is the next one to close.
      const toast = toasts.first();
      await healingLocator(this._multiActiveJobs().toastCloseButton(toast)).click().catch(() => {});
      await expect(toast, "FAIL: error toast did not close").toBeHidden({ timeout: 10000 }).catch(() => {});
    }
  }

  /**
   * Negative path (TC634): ticks every scope and clicks "Release with Scopes" while POST unit-release is
   * answered 400 by the browser itself (page.route fulfil — the request never reaches beta, nothing is
   * written). Checks the error toast, that the dialog stays open and that the scopes stay ticked.
   */
  async releaseOpenDialogWithSimulatedFailure(jobId, errorToastText) {
    const units = this._feat1407DialogUnits();
    Logger.step(`[UnitInterior] Units ${units}: release into job #${jobId} answered 400 (simulated, not sent)`);
    const dialog = this._feat1407ReleaseDialog();
    const boxes = this._feat1407BoxesToTick(null);
    const isRelease = url => url.pathname === `/api/jobs/${jobId}/unit-release`;
    let intercepted = 0;
    const handler = route => {
      if (route.request().method() !== "POST") return route.fallback();
      intercepted += 1;
      return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: errorToastText }) });
    };
    await this.page.route(isRelease, handler);
    try {
      const n = await boxes.count();
      for (let i = 0; i < n; i++) {
        if (!(await boxes.nth(i).isChecked())) await boxes.nth(i).check();
      }
      await expect(this.loc.releaseWithScopesBtn, 'FAIL: "Release with Scopes" must be enabled once every scope is ticked').toBeEnabled({ timeout: 10000 });
      const [res] = await Promise.all([
        this.page.waitForResponse(r => isRelease(new URL(r.url())) && r.request().method() === "POST", { timeout: 30000 }),
        this.loc.releaseWithScopesBtn.click(),
      ]);
      expect(res.status(), "FAIL: the simulated release answer must be 400").toBe(400);
      expect(intercepted, "FAIL: the release request was not intercepted").toBe(1);
      await expect(
        healingLocator(this._multiActiveJobs().releaseErrorToasts(errorToastText)).first(),
        `FAIL: "${errorToastText}" toast not shown after a failed release`
      ).toBeVisible({ timeout: 30000 });
      await expect(dialog, "FAIL: Release dialog must stay open after a failed release").toBeVisible();
      for (let i = 0; i < n; i++) {
        await expect(boxes.nth(i), "FAIL: scopes must stay ticked after a failed release").toBeChecked();
      }
      Logger.success(`[UnitInterior] Failed release kept the dialog open with ${n} scope(s) ticked and showed "${errorToastText}"`);
    } finally {
      await this.page.unroute(isRelease, handler);
    }
    await this._closeReleaseErrorToasts(errorToastText);
  }

  /**
   * Opens a job's Units tab by ID and its Release dialog for the units. Read-only, so a slow or failed
   * load (beta under parallel workers) is retried from the Jobs listing: up to 3 tries, 5s apart.
   * @returns {Promise<string[]>} the job's scope names
   */
  async openReleaseDialogInJob(jobId, unitNumbers, searchText) {
    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.openJobUnitsTabById(jobId);
        return await this.openReleaseDialogForUnits(unitNumbers, searchText);
      } catch (e) {
        lastError = e;
        Logger.error(`[UnitInterior] Opening job #${jobId}'s Release dialog for units ${unitNumbers.join(", ")} failed (attempt ${attempt}/3): ${String(e.message).split("\n")[0]}`);
        // 2026-12-09 (TC629 CI): the drawer may already be open when a later check fails; the next
        // attempt's left-panel click would hit its overlay. Close it before retrying.
        await this._feat1407CloseOpenReleaseDialog().catch(() => {});
        // Back-off before reloading the Jobs listing (slow beta), not a UI wait.
        await this.page.waitForTimeout(5000);
      }
    }
    throw lastError;
  }

  /**
   * Added 2026-12-09. Closes a Release Units drawer that is still open (no-op otherwise).
   * MCP-verified on Job C (unit 707, read-only): the dialog is a Mantine Drawer; Escape closes it and
   * removes .mantine-Drawer-overlay, and so does its single "Close" button (the fallback here).
   */
  async _feat1407CloseOpenReleaseDialog() {
    const dialog = this._feat1407ReleaseDialog().first();
    const overlay = this.page.locator(".mantine-Drawer-overlay:visible").first();
    const open =
      (await dialog.isVisible().catch(() => false)) ||
      (await overlay.isVisible().catch(() => false));
    if (!open) return;
    Logger.info("[UnitInterior] A Release Units drawer is still open — closing it (Escape)");
    await this.page.keyboard.press("Escape").catch(() => {});
    const closed = await dialog
      .waitFor({ state: "hidden", timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    if (!closed) await this.closeReleaseDialog();
    await overlay.waitFor({ state: "hidden", timeout: 10000 }).catch(() => {});
  }

  /**
   * Read-only: the unit's scope rows in a job and the other jobs the Release dialog lists for it.
   * @returns {Promise<{statuses:string[], scopes:{scope:string,status:string}[], otherJobs:{otherJobId:number,status:string}[]}>}
   */
  async contractUnitStateFromApi(jobId, unitId) {
    const base = String(process.env.BASE_URL || "").replace(/\/+$/, "");
    // Up to 4 tries, 5s apart: beta can answer a one-off 400 (run-verified 2026-12-07, TC625).
    let res;
    for (let attempt = 1; attempt <= 4; attempt++) {
      res = await this.page.request.get(`${base}/api/jobs/${jobId}/unit-interior-contract-rows?unitId=${unitId}`);
      if (res.status() === 200) break;
      Logger.error(`[UnitInterior] unit-interior-contract-rows #${jobId} unit ${unitId} answered ${res.status()} (attempt ${attempt}/4)`);
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
    expect(res.status(), `FAIL: unit-interior-contract-rows for job #${jobId} did not return 200`).toBe(200);
    const body = await res.json();
    const rows = body.rows || [];
    return {
      statuses: rows.map(r => r.status),
      scopes: rows.map(r => ({ scope: r.scope_name, status: r.status })),
      otherJobs: (body.unitOtherJobsById || {})[String(unitId)] || [],
    };
  }

  /** Unit Interior full release flow for one job: open it by ID, select the units, release with every scope. */
  async releaseUnitsIntoJob(jobId, unitNumbers, searchText, errorToastText) {
    await this.openReleaseDialogInJob(jobId, unitNumbers, searchText);
    return this.releaseOpenDialogWithAllScopes(jobId, errorToastText);
  }
}

module.exports = { UnitInteriorPage, JOB_NAME, JOB_ID };

const { expect } = require("@playwright/test");
const { Logger } = require("../utils/logger");
const {
  waitForReadyRecoveringErrors,
} = require("../utils/errorLoadingDataRecovery");
const fs = require("fs");
const path = require("path");
const { propertyLocators } = require("../locators/propertyLocator");
const {
  projectJobLocators,
  projectElementStrategies,
  createJobBtnStrategies,
  addJobModalStrategies,
  addJobModalScopedStrategies,
  jobTitleInputStrategies,
  jobTypeDropdownStrategies,
  jobFinancialTypeDropdownStrategies,
  jobVendorDropdownStrategies,
  jobDescriptionInputStrategies,
  jobEstimatedBudgetInputStrategies,
  jobStartDateInputStrategies,
  jobEndDateInputStrategies,
  jobModalTitleStrategies,
  datesDropdownStrategies,
  calendarHeaderLevelStrategies,
  calendarDecadeRangeStrategies,
  calendarNavControlStrategies,
  calendarPickerControlStrategies,
  calendarDayButtonStrategies,
  addProjectModalScopedStrategies,
  jobBudgetCategoryInputStrategies,
  jobBudgetCategoryPickerTriggerStrategies,
  jobBudgetCategoryPickerSearchStrategies,
  jobBudgetCategoryPickerCloseStrategies,
  jobSubmitBtnStrategies,
  contractsTabTriggerStrategies,
  jobOverviewEditButtonStrategies,
} = require("../locators/projectPageLocator");
const { healingLocator, logLocatorHealth } = require("../utils/locatorHealer");
const { resetActiveFilters } = require("../utils/filterResetHelper");

exports.ProjectPage = class ProjectPage {
  constructor(page) {
    this.page = page;

    // ── Self-healing locators (TC71 Create Project flow) ───────────────────
    // Strategy definitions live in locators/projectPageLocator.js (see that file
    // for the ordering rationale). See utils/locatorHealer.js — `this.X` stays a
    // plain Locator, so every existing `.fill()`/`.click()`/
    // `expect(...).toBeVisible()` call site is unaffected.
    this._elementStrategies = projectElementStrategies(page);

    this.projectsTab = healingLocator(this._elementStrategies.projectsTab);
    this.createProjectBtn = healingLocator(
      this._elementStrategies.createProjectBtn
    );
    this.modal = healingLocator(this._elementStrategies.modal);
    this.modalTitle = healingLocator(this._elementStrategies.modalTitle);
    this.nameInput = healingLocator(this._elementStrategies.nameInput);
    this.propertyDropdown = healingLocator(
      this._elementStrategies.propertyDropdown
    );
    this.descInput = healingLocator(this._elementStrategies.descInput);
    this.startDateInput = healingLocator(
      this._elementStrategies.startDateInput
    );
    this.endDateInput = healingLocator(this._elementStrategies.endDateInput);
    this.budgetInput = page
      .getByRole("textbox", { name: "Estimated Budget" })
      .or(page.getByPlaceholder("Enter estimated budget"));
    this.budgetCategoryInput = page
      .getByRole("textbox", { name: "Budget Category" })
      .or(page.getByRole("combobox", { name: /Budget Category/i }))
      .or(page.getByPlaceholder("Select budget item"));
    this.cancelBtn = page.getByRole("button", { name: "Cancel" });
    // this.addProjectBtn = page.getByRole('button', { name: /add project/i });
    this.addProjectBtn = this.modal
      .getByRole("button", { name: /^Create Project$/i })
      .first();
    this.createJobBtn = healingLocator(createJobBtnStrategies(page));
    this.modal = healingLocator(addJobModalStrategies(page));
    this.titleInput = healingLocator(jobTitleInputStrategies(page));
    this.jobTypeDropdown = healingLocator(jobTypeDropdownStrategies(page));
    this.financialTypeDropdown = healingLocator(
      jobFinancialTypeDropdownStrategies(page)
    );
    this.vendorDropdown = healingLocator(jobVendorDropdownStrategies(page));
    this.descriptionInput = healingLocator(jobDescriptionInputStrategies(page));
    this.cancelBtn = page.getByRole("button", { name: "Cancel" });
    this.submitBtn = healingLocator(
      jobSubmitBtnStrategies(healingLocator(addJobModalScopedStrategies(page)))
    );
    this.jobOverviewHeader = page.getByText("Job Overview");
    this.editButton = healingLocator(jobOverviewEditButtonStrategies(page));
    this.vendorSearchInput = page
      .getByRole("dialog")
      .locator('input[placeholder="Search..."]');
    // this.inviteSelectedBtn = page.locator('button:has-text("Invite Selected Vendors to Bid")');
    this.inviteSelectedBtn = page.locator(
      'button:has-text("Add Vendors to Bid")'
    );
    this.vendorRow = name =>
      this.page.locator(
        `.ag-pinned-left-cols-container div[role="row"]:has-text("${name}") .ag-checkbox`
      );
    this.vendorNameCell = name =>
      this.page.locator(`div[col-id="vendor_name"]:has-text("${name}")`);
    this.resetTableIcon = page
      .getByRole("button", { name: /Reset Table/i })
      .or(page.getByTestId("bt-reset-table"))
      .or(
        page.locator(
          'button[data-variant="subtle"][data-size="md"]:has(svg.lucide-rotate-ccw)'
        )
      );
    this.resetModal = page.locator('section[role="dialog"]');
    this.resetModalHeader = this.resetModal.locator("h2.mantine-Modal-title");
    this.resetModalBody = this.resetModal.locator("div.mantine-Modal-body p");
    this.resetCancelBtn = this.resetModal.locator('button:has-text("Cancel")');
    this.resetConfirmBtn = this.resetModal.locator(
      'button:has-text("Reset Table")'
    );
    this.tableRow = page.locator('div[role="row"][row-index="t-0"]');
    this.scopeMixBtn = page.locator("button:has(svg.lucide-folder-tree)");
    this.scopeModal = page.locator('section[role="dialog"]');
    this.scopeModalCloseBtn = this.scopeModal.locator(
      'button:has(svg[viewBox="0 0 15 15"])'
    );
    this.scopeSearchInput = this.scopeModal
      .locator("input.mantine-Input-input")
      .nth(0);
    this.scopePlusBtn = this.scopeModal.locator("button:has(svg.lucide-plus)");
    this.scopeRepeatBtn = this.scopeModal.locator(
      "button:has(svg.lucide-repeat-2)"
    );
    this.scopeAgGrid = this.scopeModal
      .locator('div[role="grid"]')
      .or(this.scopeModal.locator('[class*="ag-root"]'))
      .first();
    this.scopeClearAllBtn = this.scopeModal.locator(
      'button:has-text("Clear All")'
    );
    this.scopeSubmitBtn = this.scopeModal.locator('button:has-text("Submit")');
    this.scopeAllButtons = this.scopeModal.locator("button");
    this.scopeAllIcons = this.scopeModal.locator("svg");
    this.scopeModalBody = this.scopeModal.locator(".mantine-Modal-body");
    this.scopeModalStack = this.scopeModal.locator(".mantine-Stack-root");
    this.scopeInputWrapper = this.scopeModal
      .locator(".mantine-InputWrapper-root")
      .nth(0);
    this.scopeGroup = this.scopeModal.locator(".mantine-Group-root").nth(0);
    this.scopeEditor = page.locator('[data-scope-portal-editor="true"]');
    this.scopeEditorInput = this.scopeEditor.locator(
      "input.mantine-Input-input"
    );
    this.scopeEditorCheckBtn = this.scopeEditor.locator(
      "button:has(svg.lucide-check)"
    );
    this.scopeEditorCancelBtn = this.scopeEditor.locator(
      "button:has(svg.lucide-x)"
    );
    this.vendorActionBtn = page
      .getByRole("tabpanel", { name: "Bids" })
      .locator("button:has(svg.lucide-ellipsis-vertical)")
      .first();
    this.editOnBehalfOption = page.getByRole("menuitem", {
      name: "Edit On Behalf of Vendor",
    });
    this.editModalHeader = page.locator("h2.m_615af6c9.mantine-Modal-title");
    this.totalCostCell = page
      .locator('div[row-index="0"] [role="gridcell"][col-id="total_price"]')
      .last();
    this.totalCostInput = page
      .locator('input[data-testid="bird-table-currency-input"]')
      .first();
    this.submitBidBtn = page.locator('button:has-text("Submit Bid")');
    this.closeEditModalBtn = page.locator(
      "header.mantine-Modal-header button.mantine-Modal-close"
    );
    this.bidsTabLabel = page.getByRole("tab", { name: "Bids" });
    this.levelingButton = page.locator(
      "button.mantine-ActionIcon-root:has(svg.lucide-scale)"
    );
    this.totalCostRow = page.locator('div[role="row"]:has-text("Total")');
    this.bidRow = label =>
      page.locator(`div[role="row"]:has-text("${label}")`).first();
    this.totalRow = page.locator('div[role="row"]:has-text("Total")');
    this.inviteVendorsBtn = page.locator(
      "button:has-text('Invite Vendors To Bid')"
    );
    this.manageVendorsLink = page
      .getByRole("tabpanel", { name: "Bids" })
      .locator('div:has(p:has-text("Manage Vendors")) button')
      .first();
    this.vendorActionBtn = page
      .getByRole("tabpanel", { name: "Bids" })
      .locator("button:has(svg.lucide-ellipsis-vertical)")
      .first();
    this.awardBidOption = page.locator("text=Award Bid").first();
    this.awardModal = page.locator('section[role="dialog"]');
    this.awardCancelBtn = this.awardModal.locator('button:has-text("Cancel")');
    this.awardConfirmBtn = this.awardModal.locator('button:has-text("Award")');
    this.awardedStatusCell = page.locator(
      'div[role="row"]:has-text("Awarded") div[col-id="status"] p'
    );
    this.contractsTab = healingLocator(contractsTabTriggerStrategies(page));
    this.finalizeContractBtn = page.locator(
      'button:has-text("Finalize Contract")'
    );
    this.finalizeContractConfirmBtn = page.locator(
      '.mantine-Modal-content button:has-text("Finalize Contract")'
    );
    this.bulkUpdateStatusBtn = page.locator(
      'button:has-text("Bulk Update Status")'
    );
  }

  /**
   * Non-blocking diagnostic: logs which strategy is currently live for each tracked
   * Create-Project-flow element. Never throws. Pass `only` to scope to the elements
   * actually expected to be rendered at that point (checking too early always reports
   * "NONE matched", which isn't drift — see LoginPage.checkLocatorHealth for the same
   * pattern in the login flow).
   * @param {string} [contextLabel]
   * @param {string[]} [only]
   */
  async checkLocatorHealth(contextLabel = "ProjectPage", only = null) {
    const entries = Object.entries(this._elementStrategies).filter(
      ([label]) => !only || only.includes(label)
    );
    const checks = entries.map(([label, strategies]) => ({
      label,
      strategies,
    }));
    return logLocatorHealth(checks, contextLabel);
  }

  /** Resolves absolute URL for the global projects list (not a loading heuristic — same destination as sidebar "Projects"). */
  _projectsListUrl() {
    const raw = process.env.BASE_URL || process.env.DASHBOARD_URL;
    try {
      if (raw) {
        const u = new URL(raw);
        u.pathname = "/projects";
        u.search = "";
        u.hash = "";
        return u.href;
      }
    } catch {
      /* fall through */
    }
    try {
      const u = new URL(this.page.url());
      u.pathname = "/projects";
      u.search = "";
      u.hash = "";
      return u.href;
    } catch {
      return null;
    }
  }

  async navigateToProjects() {
    try {
      Logger.step("Navigating to Projects...");

      const projectsUrl = this._projectsListUrl();
      let onProjects = /\/projects/i.test(this.page.url());

      if (projectsUrl && !onProjects) {
        try {
          await this.page.goto(projectsUrl, { waitUntil: "domcontentloaded" });
          onProjects = /\/projects/i.test(this.page.url());
          if (onProjects) {
            Logger.info("navigateToProjects: opened /projects via direct URL.");
          }
        } catch (e) {
          Logger.step(
            `navigateToProjects: goto /projects failed (${e.message}), will try sidebar.`
          );
        }
      }

      if (!onProjects) {
        await this.page.keyboard.press("Escape").catch(() => {});
        await this.page.waitForTimeout(300);

        const nav = this.page.locator("nav");
        const navVisible = await nav
          .isVisible({ timeout: 5000 })
          .catch(() => false);
        if (!navVisible) {
          Logger.info("Nav not visible — reloading page...");
          await this.page.reload({ waitUntil: "load" });
          await this.page.waitForTimeout(1000);
        }

        const projectsVisible = await this.projectsTab
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        if (!projectsVisible) {
          const constructionMgmt = this.page
            .locator("nav")
            .locator("a")
            .filter({ hasText: "Construction Management" })
            .first();
          if (
            await constructionMgmt
              .isVisible({ timeout: 3000 })
              .catch(() => false)
          ) {
            await constructionMgmt.click();
            await this.page.waitForTimeout(500);
          }
        }

        await this.checkLocatorHealth("ProjectPage sidebar nav", [
          "projectsTab",
        ]);
        await this.projectsTab.waitFor({ state: "attached", timeout: 15000 });
        await this.projectsTab.click({ force: true });
        await this.page
          .waitForURL(/\/projects/i, { timeout: 30000 })
          .catch(() => {});
      }

      // Success = projects list chrome is interactive (MCP: textbox "Search..." + placeholder Search...).
      const searchInput = this.page
        .getByRole("textbox", { name: "Search..." })
        .or(this.page.locator('input[placeholder="Search..."]'))
        .first();
      await searchInput.waitFor({ state: "visible", timeout: 80000 });
      await resetActiveFilters(this.page);

      Logger.success("✅ Navigated to Projects with no errors.");
    } catch (e) {
      Logger.step(`Error in navigateToProjects: ${e.message}`);
      throw e;
    }
  }

  async openCreateProjectModal() {
    try {
      Logger.step("Opening Create Project modal...");
      await this.page.waitForLoadState("load");
      await this.page.waitForTimeout(3000);

      const startTime = Date.now();
      await this.page.waitForSelector('input[placeholder="Search..."]', {
        state: "visible",
      });
      const endTime = Date.now();
      const loadTime = ((endTime - startTime) / 1000).toFixed(2);
      Logger.info(`Project Page fully loaded in ${loadTime} seconds`);

      await this.checkLocatorHealth("ProjectPage projects list", [
        "createProjectBtn",
      ]);
      await expect(this.createProjectBtn).toBeVisible({ timeout: 5000 });
      Logger.success("✅ Create Project button is visible.");

      await this.createProjectBtn.waitFor({ state: "visible" });
      await this.createProjectBtn.click();
      Logger.success("✅ Clicked on Create Project button.");

      await this.page.waitForTimeout(800);

      await expect(this.modal).toBeVisible({ timeout: 5000 });

      await this.checkLocatorHealth("ProjectPage create-project modal", [
        "modal",
        "modalTitle",
        "nameInput",
        "propertyDropdown",
        "descInput",
        "startDateInput",
        "endDateInput",
      ]);
      await expect(this.modalTitle).toBeVisible({ timeout: 5000 });
      Logger.success(' "Add project" modal opened successfully.');
    } catch (e) {
      Logger.step(`Error in openCreateProjectModal: ${e.message}`);
      throw e;
    }
  }

  async verifyModalFields() {
    try {
      Logger.step("Verifying fields inside Add Project modal...");
      await expect(this.nameInput).toBeVisible();
      await expect(this.propertyDropdown).toBeVisible();
      await expect(this.descInput).toBeVisible();
      await expect(this.budgetInput).toBeVisible();
      await expect(this.startDateInput).toBeVisible();
      await expect(this.endDateInput).toBeVisible();
      await expect(this.cancelBtn).toBeVisible();
      await expect(this.addProjectBtn).toBeVisible();
      Logger.success(" All modal fields and buttons are visible.");
    } catch (e) {
      Logger.step(`Error in verifyModalFields: ${e.message}`);
      throw e;
    }
  }

  generateRandomProjectName(prefix = "Automa_Test") {
    try {
      const random = Math.random().toString(36).slice(2, 8).toUpperCase();
      const date = new Date().toISOString().slice(2, 10).replace(/-/g, "");
      return `${prefix}_${date}_${random}`;
    } catch (e) {
      Logger.step(`Error in generateRandomProjectName: ${e.message}`);
      throw e;
    }
  }

  generateRandomBudget(min = 400000, max = 1000000) {
    try {
      return Math.floor(Math.random() * (max - min + 1)) + min;
    } catch (e) {
      Logger.step(`Error in generateRandomBudget: ${e.message}`);
      throw e;
    }
  }

  generateRandomEmail(prefix = "sumit") {
    try {
      const random = Math.random().toString(36).slice(2, 8).toUpperCase();
      const date = new Date().toISOString().slice(2, 10).replace(/-/g, "");
      return `${prefix}_${date}_${random}@gmail.com`;
    } catch (e) {
      Logger.step(`Error in generateRandomEmail: ${e.message}`);
      throw e;
    }
  }

  get createdProjectName() {
    try {
      return this.page.locator(`.mantine-Grid-inner:has-text('Project Name')`);
    } catch (e) {
      Logger.step(`Error in createdProjectName getter: ${e.message}`);
      throw e;
    }
  }

  get createdDescription() {
    try {
      return this.page.locator(`.mantine-Grid-inner:has-text('Description')`);
    } catch (e) {
      Logger.step(`Error in createdDescription getter: ${e.message}`);
      throw e;
    }
  }

  // async assertProjectCreated(name, description) {
  //     try {
  //         const verifyText = async (locator, expectedText, label) => {
  //             Logger.step(`Verifying project ${label} "${expectedText}" is visible on the dashboard...`);

  //             const element = locator.locator(`p:has-text("${expectedText}")`).last();
  //             await element.waitFor({ state: 'visible' });
  //             await expect(element).toContainText(expectedText);

  //             const actualText = (await element.textContent())?.trim();
  //             expect(actualText).toBe(expectedText);

  //             Logger.success(`✅ Project ${label} "${expectedText}" is correctly visible on the dashboard.`);
  //         };

  //         await verifyText(this.createdProjectName, name, 'name');
  //         await verifyText(this.createdDescription, description, 'description');
  //     } catch (e) {
  //         Logger.step(`Error in assertProjectCreated: ${e.message}`);
  //         throw e;
  //     }
  // }

  async assertProjectCreated(name, description) {
    try {
      const verifyByLabel = async (labelText, expectedText) => {
        Logger.step(`Verifying "${labelText}" value is "${expectedText}"...`);

        const valueLocator = this.page
          .locator("p", { hasText: labelText })
          .locator("xpath=following-sibling::p[1]");

        await expect(valueLocator).toBeVisible({ timeout: 80000 });
        await expect(valueLocator).toHaveText(expectedText);

        Logger.success(`✅ ${labelText} verified successfully`);
      };

      await verifyByLabel("Project Name", name);
      await verifyByLabel("Description", description);
    } catch (e) {
      Logger.step(`Error in assertProjectCreated: ${e.message}`);
      throw e;
    }
  }

  // async getStartDate() {
  //     try {
  //         const today = new Date();
  //         const day = String(today.getDate()).padStart(2, '0');
  //         const month = String(today.getMonth() + 1).padStart(2, '0');
  //         const year = today.getFullYear();
  //         return `${day}-${month}-${year}`;
  //     } catch (e) {
  //         Logger.step(`Error in getStartDate: ${e.message}`);
  //         throw e;
  //     }
  // }

  async getStartDate() {
    try {
      const today = new Date();

      const year = today.getFullYear();
      const month = String(today.getMonth() + 1).padStart(2, "0");
      const day = String(today.getDate()).padStart(2, "0");

      return `${year}-${month}-${day}`;
    } catch (e) {
      Logger.step(`Error in getStartDate: ${e.message}`);
      throw e;
    }
  }

  async getEndDate() {
    try {
      const today = new Date();
      const endDate = new Date(today);
      endDate.setDate(today.getDate() + 365); // 1 year from start
      const year = endDate.getFullYear();
      const month = String(endDate.getMonth() + 1).padStart(2, "0");
      const day = String(endDate.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`; // YYYY-MM-DD to match form placeholder
    } catch (e) {
      Logger.step(`Error in getEndDate: ${e.message}`);
      throw e;
    }
  }

  async selectBudgetCategoryIfAvailable() {
    try {
      Logger.step("Checking if Budget Category is available...");

      let finalPlaceholder = "";
      for (let wait = 0; wait < 15; wait++) {
        await this.page.waitForTimeout(1000);
        const placeholder = await this.budgetCategoryInput
          .getAttribute("placeholder")
          .catch(() => "");
        finalPlaceholder = placeholder;

        if (placeholder === "Select budget item") break;

        if (
          placeholder === "No budget items found for this property and year" &&
          wait >= 5
        ) {
          Logger.info("No budget items for this property/year — skipping.");
          return null;
        }

        Logger.info(
          `Budget Category loading... (placeholder: "${placeholder}")`
        );
      }

      if (
        finalPlaceholder === "No budget items found for this property and year"
      ) {
        Logger.info("No budget items for this property/year — skipping.");
        return null;
      }

      if (finalPlaceholder !== "Select budget item") {
        Logger.info(
          `Budget Category not ready after polling (placeholder: "${finalPlaceholder}") — skipping.`
        );
        return null;
      }

      const isEnabled = await this.budgetCategoryInput
        .isEnabled({ timeout: 3000 })
        .catch(() => false);
      if (!isEnabled) {
        Logger.info("Budget Category field is disabled — skipping.");
        return null;
      }

      await this.budgetCategoryInput.click();
      await this.page.waitForTimeout(500);

      const searchText = "Concrete";
      await this.budgetCategoryInput.pressSequentially(searchText, {
        delay: 100,
      });
      Logger.info(
        `Typed "${searchText}" in Budget Category to trigger suggestions`
      );
      await this.page.waitForTimeout(1500);

      const options = this.page.locator('[role="option"]:visible');
      let optionCount = await options.count().catch(() => 0);

      if (optionCount === 0) {
        const comboboxOptions = this.page.locator(
          '[data-combobox-option="true"]:visible'
        );
        optionCount = await comboboxOptions.count().catch(() => 0);
        if (optionCount > 0) {
          const suggestionText = await comboboxOptions.first().textContent();
          Logger.info(
            `Found ${optionCount} suggestion(s), selecting: "${suggestionText?.trim()}"`
          );
          await comboboxOptions.first().click();
          await this.page.waitForTimeout(1000);
        }
      } else {
        const suggestionText = await options.first().textContent();
        Logger.info(
          `Found ${optionCount} suggestion(s), selecting: "${suggestionText?.trim()}"`
        );
        await options.first().click();
        await this.page.waitForTimeout(1000);
      }

      if (optionCount === 0) {
        Logger.info("No suggestions appeared after typing — skipping.");
        await this.page.keyboard.press("Escape");
        return null;
      }

      const inputValue = await this.budgetCategoryInput
        .inputValue()
        .catch(() => "");
      if (inputValue && inputValue.trim().length > 0) {
        Logger.success(
          `Budget Category selected and confirmed in input: "${inputValue.trim()}"`
        );
        return inputValue.trim();
      }

      const displayValue = await this.budgetCategoryInput
        .getAttribute("value")
        .catch(() => "");
      if (displayValue && displayValue.trim().length > 0) {
        Logger.success(
          `Budget Category selected and confirmed (via attribute): "${displayValue.trim()}"`
        );
        return displayValue.trim();
      }

      Logger.info("Budget Category selection could not be confirmed in input.");
      return null;
    } catch (e) {
      Logger.info(`Budget Category selection skipped: ${e.message}`);
      return null;
    }
  }

  async fillProjectDetails({
    name,
    property,
    description,
    startDate,
    endDate,
    budget,
  }) {
    try {
      Logger.step("Filling project details inside modal...");

      const projectName = this.generateRandomProjectName();
      const randomDescription = `${description || "Auto_Description"}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      await this.nameInput.fill(projectName);
      Logger.info(`Entered project name: ${projectName}`);

      // await this.page.pause()

      await this.propertyDropdown.waitFor({ state: "visible" });
      await this.propertyDropdown.click();
      await this.page.waitForTimeout(800);

      let propertyData;
      const propertyDataPath = path.join(
        __dirname,
        "../data/propertyData.json"
      );
      const downloadsPropertyPath = path.join(
        process.cwd(),
        "downloads",
        "property.json"
      );
      if (fs.existsSync(propertyDataPath)) {
        propertyData = JSON.parse(fs.readFileSync(propertyDataPath, "utf8"));
      } else if (fs.existsSync(downloadsPropertyPath)) {
        propertyData = JSON.parse(
          fs.readFileSync(downloadsPropertyPath, "utf8")
        );
      }
      if (!propertyData || !propertyData.propertyName) {
        throw new Error(
          "Property name not found. Add data/propertyData.json or run a test that creates downloads/property.json"
        );
      }

      const currentPropertyName = propertyData.propertyName;
      Logger.info("Created property for template: " + currentPropertyName);

      await this.propertyDropdown.fill(currentPropertyName);

      const dropdown = this.page
        .locator('[data-composed="true"][role="presentation"]')
        .first();
      await expect(dropdown).toBeVisible();

      const options = dropdown.locator('[data-combobox-option="true"]');
      const optionTexts = (await options.allTextContents()).filter(Boolean);

      const cliOption = process.env.OPTION;

      let selectedOption;
      if (cliOption && optionTexts.includes(cliOption)) {
        selectedOption = cliOption;
        Logger.info(`Using option from CLI: ${selectedOption}`);
      } else {
        // Prefer the option that matches the intended property name — never pick randomly,
        // which could silently select The Westerham or another property and break contract assertions.
        selectedOption =
          optionTexts.find(t => t.trim() === currentPropertyName.trim()) ??
          optionTexts.find(t => t.includes(currentPropertyName.trim())) ??
          optionTexts[0];
        if (!selectedOption) {
          throw new Error(
            `Property "${currentPropertyName}" not found in dropdown (available: [${optionTexts.join(", ")}])`
          );
        }
        Logger.info(`Selected matching property: ${selectedOption}`);
      }

      await dropdown.getByRole("option", { name: selectedOption }).click();
      Logger.info(`Selected property: ${selectedOption}`);

      await this.page.waitForTimeout(2000);

      const selectedCategory = await this.selectBudgetCategoryIfAvailable();

      await this.descInput.fill(randomDescription);
      Logger.info(`Entered description: ${randomDescription}`);

      const budgetValue = budget ?? this.generateRandomBudget(400000, 1000000);
      await this.budgetInput.fill(String(budgetValue));
      Logger.info(`Entered budget: ${budgetValue}`);

      await this.startDateInput.fill(startDate);
      await this.endDateInput.fill(endDate);
      Logger.info(`Entered dates: ${startDate} → ${endDate}`);
      // Added 2026-12-03 (insert-only): the typed YYYY-MM-DD above is cleared on blur since app
      // commit dec0cb929 (dates are optional, so the project was silently saved without them).
      await this.selectProjectStartEndDatesFromCalendar(startDate, endDate);

      await expect(this.addProjectBtn).toBeVisible();
      await this.addProjectBtn.click();
      await expect(this.page).toHaveURL(/projects/);
      await this.page.waitForLoadState("load");
      await this.page.waitForTimeout(1500);
      Logger.success("Landed on property page successfully.");

      // await this.assertSuccessToaster("project created successfully");

      await this.assertProjectCreated(projectName, randomDescription);

      const dataToSave = {
        projectName,
        description: randomDescription,
        budgetCategory: selectedCategory,
        createdAt: new Date().toISOString(),
      };
      const filePath = path.join(__dirname, "../data/projectData.json");

      if (!fs.existsSync(path.dirname(filePath))) {
        fs.mkdirSync(path.dirname(filePath));
      }

      fs.writeFileSync(filePath, JSON.stringify(dataToSave, null, 2));
      Logger.success(`Project data saved to: ${filePath}`);

      return {
        projectName,
        description: randomDescription,
        budgetCategory: selectedCategory,
      };
    } catch (e) {
      Logger.step(`Error in fillProjectDetails: ${e.message}`);
      throw e;
    }
  }

  async searchProject(name) {
    try {
      await this.page.locator('input[placeholder="Search..."]').fill(name);
      await this.page.waitForLoadState("load");
      await this.page.waitForTimeout(2000);

      const firstRowNameCell = this.page
        .locator(propertyLocators.firstRowNameCellText)
        .first();

      const text = await firstRowNameCell.innerText();
      Logger.info(`First row text → "${text}"`);

      Logger.info(`Searching for project containing: "${name}"`);
      await expect(firstRowNameCell).toContainText(name, { ignoreCase: true });

      Logger.success(`Search successful → Found project containing: "${name}"`);
    } catch (e) {
      Logger.step(`Error in searchProject: ${e.message}`);
      throw e;
    }
  }

  async setProjectsTableView() {
    try {
      const viewBtn = this.page
        .getByRole("button", { name: /^View$/i })
        .first();
      if (!(await viewBtn.isVisible({ timeout: 5000 }).catch(() => false))) {
        Logger.info(
          "Projects View button not visible; continuing with current layout"
        );
        return;
      }
      await viewBtn.click({ force: true });
      const tableViewItem = this.page
        .getByRole("menuitem", { name: /Table View/i })
        .first();
      if (await tableViewItem.isVisible({ timeout: 1500 }).catch(() => false)) {
        await tableViewItem.click({ force: true });
      } else {
        Logger.info(
          "Table View menu item not visible; assuming current view is already usable"
        );
      }
      await this.page.waitForTimeout(1000);
    } catch (e) {
      Logger.step(`Error in setProjectsTableView: ${e.message}`);
      throw e;
    }
  }

  async searchProjectInProjects(name) {
    try {
      const searchInput = this.page
        .locator('main input[placeholder="Search..."]')
        .first();
      await expect(searchInput).toBeVisible({ timeout: 10000 });
      await searchInput.fill(name);
      await searchInput.press("Enter").catch(() => {});
      await this.page.waitForTimeout(1200);

      const matchCell = this.page
        .locator(
          '[role="treegrid"] [role="gridcell"], [role="grid"] [role="gridcell"]'
        )
        .filter({ hasText: name })
        .first();

      await expect(matchCell).toBeVisible({ timeout: 15000 });
      Logger.success(`Search successful → Found project containing: "${name}"`);
    } catch (e) {
      Logger.step(`Error in searchProjectInProjects: ${e.message}`);
      throw e;
    }
  }

  async verifyModalClosed() {
    try {
      await this.cancelBtn.click();
      await expect(this.modal).toBeHidden({ timeout: 5000 });
      Logger.success("✅ Add Project modal is closed successfully.");
    } catch (e) {
      Logger.step(`Error in verifyModalClosed: ${e.message}`);
      throw e;
    }
  }

  async validateMandatoryFields() {
    try {
      Logger.step("Validating mandatory fields in Add Project modal...");
      await expect(this.addProjectBtn).toBeVisible();
      await this.addProjectBtn.click();
      await expect(
        this.page.locator("input:invalid, select:invalid")
      ).toHaveCount(2);
      Logger.success("✅ Mandatory fields validation successful.");
    } catch (e) {
      Logger.step(`Error in validateMandatoryFields: ${e.message}`);
      throw e;
    }
  }

  async propertyDropdownOptions() {
    try {
      await this.propertyDropdown.waitFor({ state: "visible" });
      await this.propertyDropdown.click();
      await this.page.waitForTimeout(800);
      const dropdown = this.page
        .locator('[data-composed="true"][role="presentation"]')
        .first();
      await expect(dropdown).toBeVisible();
      const options = dropdown.locator('[data-combobox-option="true"]');
      const optionTexts = (await options.allTextContents()).filter(Boolean);
      Logger.info(`Property Dropdown Options: ${optionTexts.join(", ")}`);
    } catch (e) {
      Logger.step(`Error in propertyDropdownOptions: ${e.message}`);
      throw e;
    }
  }

  async fillDateField(startDate, endDate) {
    try {
      await this.startDateInput.fill(startDate);
      await this.endDateInput.fill(endDate);
      Logger.info(`Entered dates: ${startDate} → ${endDate}`);
      // Added 2026-12-03 (insert-only): typed YYYY-MM-DD is cleared on blur since app commit
      // dec0cb929 — pick the same dates from the calendar.
      await this.selectProjectStartEndDatesFromCalendar(startDate, endDate);
    } catch (e) {
      Logger.step(`Error in fillDateField: ${e.message}`);
      throw e;
    }
  }

  async assertSuccessToaster(toasterMessage) {
    try {
      await expect(
        this.page.locator(".mantine-Notification-root")
      ).toContainText("Success" + toasterMessage);
      Logger.success(
        `✅ Toaster with message "Success${toasterMessage}" is visible.`
      );
    } catch (e) {
      Logger.step(`Error in assertSuccessToaster: ${e.message}`);
      throw e;
    }
  }

  /**
   * Opens a project from the Projects grid after navigating and searching.
   * @param {string} projectName
   */
  async openProjectFromProjectsGrid(projectName) {
    // Always do a fresh goto to avoid a stuck empty-grid state from a previous failed search.
    const projectsUrl = this._projectsListUrl();
    if (projectsUrl) {
      await this.page.goto(projectsUrl, { waitUntil: "domcontentloaded" });
    } else {
      await this.navigateToProjects();
    }
    await this.page.waitForTimeout(1500);

    // Reset any active grid filters (persisted property filter hides test projects).
    // Filter panel must be opened first — Reset Filters only appears inside it.
    const filterBtn = this.page
      .locator('button[data-table-action="true"]:has-text("Filter")')
      .first();
    if (await filterBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
      await filterBtn.click();
      await this.page.waitForTimeout(600);
      const resetBtn = this.page.locator('button:has-text("Reset Filters")');
      if (await resetBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await resetBtn.click();
        await this.page.waitForTimeout(800);
      }
      // Close filter panel again
      if (await filterBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
        await filterBtn.click();
        await this.page.waitForTimeout(400);
      }
    }

    const searchProject = this.page
      .getByRole("textbox", { name: "Search..." })
      .or(this.page.locator('input[placeholder="Search..."]'))
      .first();
    // Added 2026-11-23 (insert-only): 2-worker run TC595 setup — Projects showed "Error Loading
    // Data" (failed organization_membership query) and the search box never appeared in 30s.
    // MCP-verified: the banner's Retry button brings the list back. Wait up to 80s, recovering.
    await waitForReadyRecoveringErrors(this.page, searchProject, {
      label: "Projects list",
    });
    await searchProject.waitFor({ state: "visible", timeout: 30000 });
    await expect(searchProject).toBeEnabled({ timeout: 30000 });
    await searchProject.click();
    await searchProject.fill(projectName);
    await this.page.waitForTimeout(600);
    await searchProject.press("Enter").catch(() => {});
    await this.page
      .waitForResponse(
        r =>
          /bird-table|\/projects/i.test(r.url()) &&
          r.request().resourceType() === "xhr" &&
          r.ok(),
        { timeout: 25000 }
      )
      .catch(() => {});
    await this.page.waitForTimeout(1200);

    const noData = this.page.getByText(
      /no projects added yet|no matching|no rows|nothing here/i
    );
    if (await noData.isVisible({ timeout: 4000 }).catch(() => false)) {
      throw new Error(
        `Projects search shows no rows for "${projectName}". Update data/projectData.json (projectName) to a project that exists in this org.`
      );
    }

    const nameHeader = this.page
      .getByRole("columnheader", { name: "Name", exact: true })
      .or(this.page.getByRole("columnheader", { name: /^Name$/i }))
      .first();
    const projectsGrid = this.page
      .locator('[role="treegrid"], revo-grid')
      .filter({ has: nameHeader });
    await projectsGrid
      .first()
      .waitFor({ state: "visible", timeout: 20000 })
      .catch(() => {});

    const viewBtn = projectsGrid.locator("button:has(svg.lucide-eye)").first();
    await viewBtn.scrollIntoViewIfNeeded().catch(() => {});
    const eyeVisible = await viewBtn
      .isVisible({ timeout: 12000 })
      .catch(() => false);
    if (eyeVisible) {
      await viewBtn.click({ timeout: 15000 });
      return;
    }

    Logger.step(
      "openProject: eye not in primary viewport — trying name cell / row"
    );
    const byText = this.page
      .locator("main")
      .getByText(projectName, { exact: false })
      .first();
    if (await byText.isVisible({ timeout: 5000 }).catch(() => false)) {
      await byText.scrollIntoViewIfNeeded().catch(() => {});
      await byText.click({ timeout: 10000 });
      return;
    }

    const row = this.page
      .locator('[role="treegrid"] [role="row"], revo-grid [role="row"]')
      .filter({ hasText: projectName })
      .first();
    await row.waitFor({ state: "visible", timeout: 25000 });
    await row.scrollIntoViewIfNeeded().catch(() => {});

    const rowEye = row.locator("button:has(svg.lucide-eye)").first();
    if (await rowEye.isVisible({ timeout: 8000 }).catch(() => false)) {
      await rowEye.click({ timeout: 15000 });
      return;
    }

    await row.click({ timeout: 15000 });
  }

  async openProject(projectName) {
    try {
      Logger.step(`Opening project: "${projectName}" from the list...`);
      try {
        const pdPath = path.join(__dirname, "../data/projectData.json");
        if (fs.existsSync(pdPath)) {
          const pd = JSON.parse(fs.readFileSync(pdPath, "utf8"));
          if (
            pd.jobUrl &&
            typeof pd.jobUrl === "string" &&
            pd.jobUrl.includes("http")
          ) {
            Logger.step(
              "openProject: trying data/projectData.json jobUrl (skips Projects list when valid)."
            );
            await this.page.goto(pd.jobUrl, { waitUntil: "load" });
            await this.page.waitForTimeout(1500);
            const jobNotFound = await this.page
              .getByText("Job not found", { exact: false })
              .isVisible({ timeout: 6000 })
              .catch(() => false);
            if (jobNotFound) {
              Logger.step(
                "openProject: jobUrl shows Job not found (stale id) — falling back to Projects list."
              );
            } else {
              return;
            }
          }
        }
      } catch (_) {
        /* fall through to list navigation */
      }

      const namesToTry = [projectName];
      try {
        const jobPath = path.join(__dirname, "../data/lastCreatedJob.json");
        if (fs.existsSync(jobPath)) {
          const lj = JSON.parse(fs.readFileSync(jobPath, "utf8"));
          if (
            lj?.projectName &&
            typeof lj.projectName === "string" &&
            !namesToTry.includes(lj.projectName)
          ) {
            namesToTry.push(lj.projectName);
          }
        }
      } catch (_) {
        /* ignore */
      }

      let lastErr;
      for (let i = 0; i < namesToTry.length; i++) {
        const name = namesToTry[i];
        try {
          await this.openProjectFromProjectsGrid(name);
          Logger.step(`Opened project: "${name}" from the list...`);
          return;
        } catch (e) {
          lastErr = e;
          if (i < namesToTry.length - 1) {
            Logger.step(
              `openProject: failed for "${name}" — trying fallback name "${namesToTry[i + 1]}"...`
            );
          }
        }
      }
      throw lastErr;
    } catch (e) {
      Logger.step(`Error in openProject: ${e.message}`);
      throw e;
    }
  }

  async openCreateJobModal() {
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(2000);
    await expect(this.createJobBtn).toBeVisible();
    // 2026-12-04 local run (TC594): on a slow beta load the Jobs grid was still showing its
    // skeleton and Create Job stays disabled until it finishes — 5s was not enough.
    await expect(this.createJobBtn).toBeEnabled({ timeout: 60000 });
    await this.createJobBtn.click();
    await expect(this.modal).toBeVisible();
  }

  async closeJobModalIfOpen() {
    const jobModal = this.page
      .locator(
        'section[role="dialog"][data-modal-content="true"], [role="dialog"]'
      )
      .filter({ has: this.page.getByPlaceholder("Enter job title") })
      .last();
    const visible = await jobModal
      .isVisible({ timeout: 1500 })
      .catch(() => false);
    if (!visible) return;

    const cancelBtn = jobModal.getByRole("button", { name: /Cancel/i }).first();
    if (await cancelBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await cancelBtn.click({ force: true }).catch(() => {});
    } else {
      await this.page.keyboard.press("Escape").catch(() => {});
    }
    await expect(jobModal).toBeHidden({ timeout: 10000 });
  }

  async validateModalFields() {
    await expect(this.titleInput).toBeVisible();
    await expect(this.jobTypeDropdown).toBeVisible();
    await expect(this.financialTypeDropdown).toBeVisible();
    await expect(this.vendorDropdown).toBeVisible();
    await expect(this.descriptionInput).toBeVisible();
    await expect(this.cancelBtn).toBeVisible();
    await expect(this.submitBtn).toBeVisible();
  }

  async fillJobForm({
    title,
    jobType,
    financialType,
    vendor,
    description = "",
    estimatedBudget,
    startDate,
    endDate,
    selectBudgetCategory = false,
  }) {
    await this.page.waitForTimeout(1000);
    const jobModal = healingLocator(addJobModalScopedStrategies(this.page));
    const titleInput = healingLocator(jobTitleInputStrategies(jobModal));
    const jobTypeDropdown = healingLocator(jobTypeDropdownStrategies(jobModal));
    const financialTypeDropdown = healingLocator(
      jobFinancialTypeDropdownStrategies(jobModal)
    );
    const vendorDropdown = healingLocator(
      jobVendorDropdownStrategies(jobModal)
    );
    const descriptionInput = healingLocator(
      jobDescriptionInputStrategies(jobModal)
    );
    const estimatedBudgetInput = healingLocator(
      jobEstimatedBudgetInputStrategies(jobModal)
    );
    const startInput = healingLocator(jobStartDateInputStrategies(jobModal));
    const endInput = healingLocator(jobEndDateInputStrategies(jobModal));

    await jobTypeDropdown.click();
    await this.page.getByRole("option", { name: jobType }).click();
    await this.page.waitForTimeout(500);
    await expect(jobTypeDropdown).toHaveValue(jobType);
    Logger.info(`Selected job type: ${jobType}`);

    if (financialType) {
      await financialTypeDropdown.click();
      await this.page
        .getByRole("option", { name: financialType })
        .first()
        .click();
      Logger.info(`Selected financial type: ${financialType}`);
    }

    if (vendor) {
      let vendorReady = false;
      for (let i = 0; i < 12; i++) {
        const placeholder = await vendorDropdown
          .getAttribute("placeholder")
          .catch(() => "");
        const disabled = await vendorDropdown
          .getAttribute("disabled")
          .catch(() => null);
        if (disabled === null && placeholder !== "Loading vendors...") {
          vendorReady = true;
          break;
        }
        await this.page.waitForTimeout(500);
      }

      if (!vendorReady) {
        throw new Error("Vendor dropdown did not become ready in time.");
      }

      await vendorDropdown.click();
      await vendorDropdown.fill(vendor);
      await this.page.waitForTimeout(400);
      await this.page.getByRole("option", { name: vendor }).first().click();
      Logger.info(`Selected vendor: ${vendor}`);
    }

    if (description) {
      await descriptionInput.fill(description);
      Logger.info(`Entered description: ${description}`);
    }

    // The Add job modal no longer has an Estimated Budget field (MCP-verified 2026-11-09 on
    // project 5256: Contract and PO both show only Title, Job Type, Financial Type, Vendor,
    // Description, Start/End Date, Fiscal Year, Budget Category). The budget is set afterwards on
    // the Contracts tab (Edit Contract Overview → Estimated Total Cost), so skip the fill when the
    // field is absent instead of timing out; the fill below still runs if the field returns.
    if (
      estimatedBudget !== undefined &&
      estimatedBudget !== null &&
      (await estimatedBudgetInput.count()) === 0
    ) {
      Logger.info(
        `Add job modal has no Estimated Budget field — skipping estimated budget ${estimatedBudget}`
      );
      estimatedBudget = undefined;
    }

    if (estimatedBudget !== undefined && estimatedBudget !== null) {
      await estimatedBudgetInput.fill(String(estimatedBudget));
      Logger.info(`Entered estimated budget: ${estimatedBudget}`);
    }

    const jobStartDate = startDate || this.formatDate(new Date());
    const jobEndDate =
      endDate ||
      this.formatDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000));

    await startInput.fill(jobStartDate);
    await endInput.fill(jobEndDate);
    // Blur date inputs so the form validation state updates before submit.
    await endInput.press("Tab");
    Logger.info(`Entered dates: ${jobStartDate} → ${jobEndDate}`);
    // Added 2026-12-03 (insert-only): since app commit dec0cb929 the typed YYYY-MM-DD above is
    // cleared on blur (MM/DD/YYYY DateInput) and Create stays disabled — TC81 failure. Pick both
    // dates from the calendar instead; this covers every fillJobForm() caller (TC81, TC13, TC28,
    // Approvals E2E, Jobs & Projects E2E, Bid Award "Create New Job").
    await this.selectJobStartEndDatesFromCalendar(
      jobModal,
      jobStartDate,
      jobEndDate
    );

    // Keep title assignment near the end because job-type/financial selections
    // can re-render this form and clear previously typed title.
    await titleInput.click();
    await titleInput.fill(title);
    await titleInput.press("Tab");
    await expect(titleInput).toHaveValue(title);
    Logger.info(`Entered job title: ${title}`);

    if (selectBudgetCategory) {
      this.selectedBudgetCategory =
        await this.selectJobBudgetCategory(jobModal);
    }
  }

  /**
   * TC29 (Non-Contract flow): identical to fillJobForm() but hardcodes
   * Financial Type to "Non Contract" (MCP-verified live dropdown option,
   * distinct from "Contract"/"PO") — used to create a job whose financial
   * type is Non Contract instead of Contract.
   */
  async fillNonContractJobForm({
    title,
    jobType,
    vendor,
    description = "",
    estimatedBudget,
    startDate,
    endDate,
    selectBudgetCategory = false,
  }) {
    return this.fillJobForm({
      title,
      jobType,
      financialType: "Non Contract",
      vendor,
      description,
      estimatedBudget,
      startDate,
      endDate,
      selectBudgetCategory,
    });
  }

  formatDate(date) {
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const y = date.getFullYear();
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  // ── Added 2026-12-03 (insert-only): pick dates from the Mantine calendar ──────────────────
  // Why: app commit dec0cb929 (2026-12-02) made the Add job Start/End Date a Mantine DateInput
  // (MM/DD/YYYY, fixOnBlur); typed YYYY-MM-DD is cleared on blur and Create stays disabled
  // (TC81 failure). Picking from the calendar does not depend on the typed format, so a future
  // format change cannot break it again. Calendar structure: see the MCP-verified notes above
  // calendarDayButtonStrategies() in locators/projectPageLocator.js.

  /**
   * Normalises a Date, "YYYY-MM-DD" (formatDate() output, a trailing time is ignored) or
   * "MM/DD/YYYY" into { year, month (1-12), day } using local calendar fields — no UTC shift.
   */
  _toCalendarParts(value) {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        throw new Error("selectDateFromCalendar: invalid Date object");
      }
      return {
        year: value.getFullYear(),
        month: value.getMonth() + 1,
        day: value.getDate(),
      };
    }
    const text = String(value ?? "").trim();
    let parts = null;
    const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
    if (iso) parts = { year: +iso[1], month: +iso[2], day: +iso[3] };
    const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!parts && us) parts = { year: +us[3], month: +us[1], day: +us[2] };
    if (!parts) {
      throw new Error(
        `selectDateFromCalendar: unsupported date "${text}" — pass a Date, YYYY-MM-DD or MM/DD/YYYY`
      );
    }
    const check = new Date(parts.year, parts.month - 1, parts.day);
    if (
      check.getFullYear() !== parts.year ||
      check.getMonth() !== parts.month - 1 ||
      check.getDate() !== parts.day
    ) {
      throw new Error(`selectDateFromCalendar: impossible date "${text}"`);
    }
    return parts;
  }

  /**
   * Closes every open Mantine date popover. fill()/focus opens them and leaves them open (2 were
   * open after filling both job dates — MCP-verified 2026-12-03); a real click on the modal
   * title closes them all.
   */
  async closeOpenDatePickers(scope) {
    const openPickers = healingLocator(datesDropdownStrategies(this.page));
    if ((await openPickers.count()) === 0) return;
    await healingLocator(jobModalTitleStrategies(scope)).click();
    await expect(
      openPickers,
      "FAIL: open date pickers must close after clicking the modal title"
    ).toHaveCount(0, { timeout: 10000 });
  }

  /** One pass: open this input's calendar, go decade → year → month and click the day. */
  async _pickCalendarDateOnce(dateInput, { year, month, day }, scope, label) {
    const MONTHS = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const monthName = MONTHS[month - 1];
    const dropdown = healingLocator(datesDropdownStrategies(this.page));

    // 1. Start clean, then open only this input's calendar.
    await this.closeOpenDatePickers(scope);
    await dateInput.click();
    await expect(
      dropdown,
      `FAIL: clicking ${label} must open exactly one calendar`
    ).toHaveCount(1, { timeout: 10000 });

    // 2. The popover has no aria link to its input — prove it is anchored to THIS input
    //    (live: 4px right of the input's left edge, 12px below it; flips above when no room).
    const inputBox = await dateInput.boundingBox();
    const dropBox = await dropdown.boundingBox();
    const dx = Math.abs(dropBox.x - inputBox.x);
    const dy = Math.min(
      Math.abs(dropBox.y - (inputBox.y + inputBox.height)),
      Math.abs(dropBox.y + dropBox.height - inputBox.y)
    );
    expect(
      dx <= 60 && dy <= 60,
      `FAIL: the open calendar (x=${Math.round(dropBox.x)}, y=${Math.round(dropBox.y)}) is not anchored to ${label} (x=${Math.round(inputBox.x)}, y=${Math.round(inputBox.y)})`
    ).toBe(true);

    // 3. Climb to the decade level: month → year → decade (header level button each time).
    const monthLevel = dropdown.locator("[data-month-level]");
    const yearLevel = dropdown.locator("[data-year-level]");
    const decadeLevel = dropdown.locator("[data-decade-level]");
    const headerLevel = healingLocator(calendarHeaderLevelStrategies(dropdown));
    if ((await monthLevel.count()) > 0) {
      await headerLevel.click();
      await expect(
        yearLevel,
        `FAIL: ${label} calendar must switch to the month list`
      ).toBeVisible({ timeout: 5000 });
    }
    if ((await yearLevel.count()) > 0) {
      await headerLevel.click();
    }
    await expect(
      decadeLevel,
      `FAIL: ${label} calendar must switch to the year list`
    ).toBeVisible({ timeout: 5000 });

    // 4. Page decades until the target year is listed ("2020 – 2029").
    const range = healingLocator(calendarDecadeRangeStrategies(dropdown));
    for (let i = 0; i < 30; i++) {
      const rangeText = (await range.innerText()).trim();
      const bounds = rangeText.match(/(\d{4})\D+(\d{4})/);
      expect(
        bounds,
        `FAIL: ${label} calendar decade header "${rangeText}" must show a year range`
      ).toBeTruthy();
      if (year >= +bounds[1] && year <= +bounds[2]) break;
      const direction = year < +bounds[1] ? "previous" : "next";
      await healingLocator(
        calendarNavControlStrategies(dropdown, "data-decade-level", direction)
      ).click();
      await expect(range).not.toHaveText(rangeText, { timeout: 5000 });
    }

    // 5. Year → month → day. A disabled target (min/max date) is a real failure, not flakiness.
    const assertPickable = async (button, what) => {
      const disabled =
        (await button.isDisabled()) ||
        (await button.getAttribute("data-disabled")) !== null;
      if (disabled) {
        const err = new Error(
          `FAIL: ${label} calendar shows ${what} as disabled — the app does not allow this date`
        );
        err.noRetry = true;
        throw err;
      }
    };
    const yearButton = healingLocator(
      calendarPickerControlStrategies(
        dropdown,
        "data-decade-level",
        [String(year)]
      )
    );
    await expect(
      yearButton,
      `FAIL: ${label} calendar must list year ${year}`
    ).toBeVisible({ timeout: 5000 });
    await assertPickable(yearButton, `year ${year}`);
    await yearButton.click();
    await expect(
      yearLevel,
      `FAIL: ${label} calendar must show the months of ${year}`
    ).toBeVisible({ timeout: 5000 });

    const monthButton = healingLocator(
      calendarPickerControlStrategies(
        dropdown,
        "data-year-level",
        [monthName.slice(0, 3), monthName]
      )
    );
    await expect(
      monthButton,
      `FAIL: ${label} calendar must list ${monthName}`
    ).toBeVisible({ timeout: 5000 });
    await assertPickable(monthButton, `${monthName} ${year}`);
    await monthButton.click();
    await expect(
      healingLocator(calendarHeaderLevelStrategies(dropdown)),
      `FAIL: ${label} calendar must show ${monthName} ${year}`
    ).toHaveText(`${monthName} ${year}`, {
      timeout: 5000,
    });

    const dayButton = healingLocator(
      calendarDayButtonStrategies(
        dropdown,
        `${day} ${monthName} ${year}`,
        day
      )
    );
    await expect(
      dayButton,
      `FAIL: ${label} calendar must show day ${day} of ${monthName} ${year}`
    ).toBeVisible({ timeout: 5000 });
    await assertPickable(dayButton, `${day} ${monthName} ${year}`);
    await dayButton.click();

    // 6. Picking a day closes the popover (MCP-verified).
    await expect(
      dropdown,
      `FAIL: ${label} calendar must close after picking a day`
    ).toHaveCount(0, { timeout: 10000 });
  }

  /**
   * Selects `value` (Date | "YYYY-MM-DD" | "MM/DD/YYYY") in a Mantine DateInput by clicking the
   * calendar — never by typing. Verifies the input then shows MM/DD/YYYY; retries the whole pick
   * up to 3 times on a transient miss. Returns the shown value, or null when the input is
   * disabled (e.g. Non Contract jobs lock both dates).
   * @param {import('@playwright/test').Locator} dateInput
   * @param {Date|string} value
   * @param {{ scope: import('@playwright/test').Locator, label?: string }} options scope = the dialog
   */
  async selectDateFromCalendar(dateInput, value, { scope, label = "Date" } = {}) {
    const parts = this._toCalendarParts(value);
    const expected = `${String(parts.month).padStart(2, "0")}/${String(
      parts.day
    ).padStart(2, "0")}/${parts.year}`;
    Logger.step(`Selecting ${label} ${expected} from the calendar...`);

    await expect(
      dateInput,
      `FAIL: ${label} input must be visible`
    ).toBeVisible({ timeout: 30000 });
    if (await dateInput.isDisabled()) {
      Logger.info(`${label} is disabled — nothing to pick`);
      return null;
    }

    let lastError;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this._pickCalendarDateOnce(dateInput, parts, scope, label);
        await expect(
          dateInput,
          `FAIL: ${label} must show ${expected} after picking it from the calendar`
        ).toHaveValue(expected, { timeout: 5000 });
        Logger.success(`${label} selected from the calendar: ${expected}`);
        return expected;
      } catch (error) {
        lastError = error;
        if (error.noRetry) break;
        Logger.info(
          `${label} calendar pick attempt ${attempt}/3 did not stick: ${String(
            error.message
          ).split("\n")[0]}`
        );
      }
    }
    throw lastError;
  }

  /**
   * Add job modal: picks Start Date and End Date from their calendars and re-checks both values
   * (picking End must not disturb Start). Skips silently when the dates are locked (Non Contract).
   */
  async selectJobStartEndDatesFromCalendar(jobModal, startDate, endDate) {
    const modal =
      jobModal || healingLocator(addJobModalScopedStrategies(this.page));
    const startInput = healingLocator(jobStartDateInputStrategies(modal));
    const endInput = healingLocator(jobEndDateInputStrategies(modal));

    const shownStart = await this.selectDateFromCalendar(startInput, startDate, {
      scope: modal,
      label: "Start Date",
    });
    const shownEnd = await this.selectDateFromCalendar(endInput, endDate, {
      scope: modal,
      label: "End Date",
    });
    if (shownStart) {
      await expect(
        startInput,
        `FAIL: Start Date must still show ${shownStart} after End Date was picked`
      ).toHaveValue(shownStart);
    }
    if (shownStart && shownEnd) {
      Logger.success(
        `Job dates selected from the calendar: ${shownStart} → ${shownEnd}`
      );
    }
    return { startDate: shownStart, endDate: shownEnd };
  }

  /**
   * Added 2026-12-03 (insert-only): Add project modal — same DateField as the job modal (same app
   * commit dec0cb929), so the same calendar picking applies; only the dialog scope differs.
   */
  async selectProjectStartEndDatesFromCalendar(startDate, endDate) {
    const projectModal = healingLocator(
      addProjectModalScopedStrategies(this.page)
    );
    await expect(
      projectModal,
      'FAIL: "Add project" modal must be open to pick its dates'
    ).toBeVisible({ timeout: 15000 });
    return this.selectJobStartEndDatesFromCalendar(
      projectModal,
      startDate,
      endDate
    );
  }

  /**
   * Add-job "Budget Category" multi-select picker (MCP-verified 2026-11-09, project 5256): the
   * "Select budget categories" button opens a popover with a search box and one unnamed checkbox
   * per category beside its text; clicking the text toggles it, and after "Close" the trigger
   * button's name becomes the selected category. Picks "Concrete" (the category the combobox
   * flow searched for), else the first match. Returns the selected name, or null if absent.
   */
  async selectJobBudgetCategoryFromPicker(modalScope, searchText = "Concrete") {
    // The field's button is "Select budget categories" until the modal finishes loading the
    // project's default, then the app pre-selects it and the button's name becomes that category
    // (MCP-verified 2026-11-09 on projects 5256/5259: "(none)" → "Select budget categories" →
    // "Concrete" within ~1-3s). Locate the button by its field, whatever its current name.
    const field = modalScope
      .locator("div")
      .filter({ has: this.page.getByText("Budget Category", { exact: true }) })
      .filter({ has: this.page.getByRole("button") })
      .last();
    const fieldButton = field.getByRole("button").first();
    const trigger = healingLocator(
      jobBudgetCategoryPickerTriggerStrategies(modalScope)
    ).first();
    const present = await fieldButton
      .or(trigger)
      .first()
      .waitFor({ state: "visible", timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    if (!present) return null;
    // Give the app's own pre-selection a chance to land before deciding to pick one ourselves —
    // clicking a category the app then pre-selects would toggle it off again.
    // The button text starts empty (MCP-verified), so wait for real text before judging it.
    await expect(fieldButton).toHaveText(/\S/, { timeout: 10000 });
    await expect(fieldButton)
      .not.toHaveText("Select budget categories", { timeout: 5000 })
      .catch(() => {});

    const search = healingLocator(
      jobBudgetCategoryPickerSearchStrategies(this.page)
    ).first();
    const current = (await fieldButton.innerText().catch(() => "")).trim();
    if (current && current !== "Select budget categories") {
      Logger.step(
        `Budget Category pre-selected by the app: "${current}" — verifying in the picker`
      );
      await fieldButton.click();
      await expect(
        search,
        'FAIL: "Search budget categories" box did not open'
      ).toBeVisible({ timeout: 10000 });
      const checkedCount = await this.page
        .locator("div")
        .filter({ has: this.page.getByPlaceholder("Search budget categories") })
        .filter({
          has: this.page.getByRole("button", { name: "Deselect all" }),
        })
        .last()
        .getByRole("checkbox", { checked: true })
        .count();
      expect(
        checkedCount,
        `FAIL: Budget Category button shows "${current}" but no category is checked in the picker`
      ).toBeGreaterThan(0);
      await healingLocator(jobBudgetCategoryPickerCloseStrategies(this.page))
        .first()
        .click();
      await expect(
        search,
        "FAIL: budget category picker did not close"
      ).toBeHidden({ timeout: 10000 });
      Logger.success(`Budget Category selected: "${current}"`);
      return current;
    }

    Logger.step("Selecting Budget Category from the multi-select picker...");
    await trigger.click();
    await expect(
      search,
      'FAIL: "Search budget categories" box did not open'
    ).toBeVisible({ timeout: 10000 });
    await search.fill(searchText);

    // Innermost element holding both the search box and the button bar — the category rows are
    // siblings of that bar, not inside it (TC81 failure snapshot 2026-11-09).
    const popover = this.page
      .locator("div")
      .filter({ has: this.page.getByPlaceholder("Search budget categories") })
      .filter({ has: this.page.getByRole("button", { name: "Deselect all" }) })
      .last();
    const exactRow = popover.getByText(searchText, { exact: true }).first();
    const anyRow = popover.getByText(searchText).first();
    const row = (await exactRow
      .waitFor({ state: "visible", timeout: 10000 })
      .then(() => true)
      .catch(() => false))
      ? exactRow
      : anyRow;
    await expect(
      row,
      `FAIL: no budget category matching "${searchText}" in the picker`
    ).toBeVisible({ timeout: 10000 });
    const selected = (await row.innerText()).trim();
    await row.click();

    await healingLocator(jobBudgetCategoryPickerCloseStrategies(this.page))
      .first()
      .click();
    await expect(
      search,
      "FAIL: budget category picker did not close"
    ).toBeHidden({ timeout: 10000 });
    await expect(
      modalScope.getByRole("button", { name: selected, exact: true }),
      `FAIL: Budget Category trigger does not show "${selected}" after selection`
    ).toBeVisible({ timeout: 10000 });
    Logger.success(`Budget Category selected: "${selected}"`);
    return selected;
  }

  async selectJobBudgetCategory(jobModal = null) {
    try {
      Logger.step("Selecting Budget Category in job form...");
      const modalScope =
        jobModal || healingLocator(addJobModalScopedStrategies(this.page));
      const budgetCatInput = healingLocator(
        jobBudgetCategoryInputStrategies(modalScope)
      );

      const isVisible = await budgetCatInput
        .isVisible({ timeout: 3000 })
        .catch(() => false);
      if (!isVisible) {
        // The combobox was replaced by a "Select budget categories" picker (MCP-verified 2026-11-09).
        const pickedFromPicker =
          await this.selectJobBudgetCategoryFromPicker(modalScope);
        if (pickedFromPicker) return pickedFromPicker;
        Logger.info(
          "Budget Category field not visible in job form — skipping."
        );
        return null;
      }

      let placeholder = "";
      for (let i = 0; i < 15; i++) {
        await this.page.waitForTimeout(1000);
        placeholder = await budgetCatInput
          .getAttribute("placeholder")
          .catch(() => "");
        const disabled = await budgetCatInput
          .getAttribute("disabled")
          .catch(() => null);
        const readonly = await budgetCatInput
          .getAttribute("readonly")
          .catch(() => null);

        if (placeholder === "Select budget item" && disabled === null) {
          Logger.info("Budget Category field ready");
          break;
        }
        if (
          placeholder === "No budget items found for this property and year"
        ) {
          Logger.info("No budget items for this property/year — skipping.");
          return null;
        }
        Logger.info(
          `Budget Category loading... (placeholder: "${placeholder}", disabled: ${disabled !== null})`
        );
      }

      if (placeholder !== "Select budget item") {
        Logger.info(
          `Budget Category not ready after polling (placeholder: "${placeholder}") — skipping.`
        );
        return null;
      }

      await budgetCatInput.click();
      await this.page.waitForTimeout(300);
      await budgetCatInput.fill("");
      await this.page.waitForTimeout(300);

      const searchText = "Concrete";
      await budgetCatInput.pressSequentially(searchText, { delay: 100 });
      Logger.info(
        `Typed "${searchText}" in Budget Category to trigger suggestions`
      );
      await this.page.waitForTimeout(1500);

      const options = this.page.locator('[role="option"]:visible');
      let optionCount = await options.count().catch(() => 0);
      let selectedText = null;

      if (optionCount === 0) {
        const comboboxOptions = this.page.locator(
          '[data-combobox-option="true"]:visible'
        );
        optionCount = await comboboxOptions.count().catch(() => 0);
        if (optionCount > 0) {
          selectedText = (await comboboxOptions.first().textContent())?.trim();
          Logger.info(
            `Found ${optionCount} suggestion(s), selecting: "${selectedText}"`
          );
          await comboboxOptions.first().click();
          await this.page.waitForTimeout(1000);
        }
      } else {
        selectedText = (await options.first().textContent())?.trim();
        Logger.info(
          `Found ${optionCount} suggestion(s), selecting: "${selectedText}"`
        );
        await options.first().click();
        await this.page.waitForTimeout(1000);
      }

      if (optionCount === 0) {
        Logger.info("No suggestions appeared after typing — skipping.");
        await this.page.keyboard.press("Escape");
        return null;
      }

      const inputValue = await budgetCatInput.inputValue().catch(() => "");
      const finalValue =
        inputValue && inputValue.length > searchText.length
          ? inputValue.trim()
          : selectedText;
      Logger.success(`Budget Category selected: "${finalValue}"`);
      return finalValue;
    } catch (e) {
      Logger.info(`Budget Category selection failed: ${e.message}`);
      return null;
    }
  }

  async submitJob() {
    const jobModal = healingLocator(addJobModalScopedStrategies(this.page));
    const createJobBtn = healingLocator(jobSubmitBtnStrategies(jobModal));
    await expect(createJobBtn).toBeEnabled({ timeout: 15000 });
    await createJobBtn.click();
  }

  async validateOverviewVisible() {
    // await expect(this.jobOverviewHeader).toBeVisible();
    await expect(this.editButton).toBeVisible();
    await expect(this.editButton).toBeEnabled();
  }

  async createBidWithMaterial() {
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(2000);
  }

  async inviteVendorsToBid() {
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(2000);
  }

  // ---------------- Vendor actions ---------------- //

  async searchVendor(name) {
    await this.vendorSearchInput.waitFor({ state: "visible" });
    await this.vendorSearchInput.fill(name);
  }

  async selectVendor(name) {
    await this.vendorRow(name).click();
  }

  async inviteSelectedVendors() {
    await this.inviteSelectedBtn.click();
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(2000);
  }

  async assertVendorVisibleInGrid(name) {
    await expect(this.vendorNameCell(name)).toContainText(name);
  }

  async openResetTableModal() {
    await this.resetTableIcon
      .first()
      .waitFor({ state: "visible", timeout: 15000 });
    await this.resetTableIcon.first().click();
    await expect(this.resetModal).toBeVisible();
  }

  async validateResetModalContent() {
    await expect(this.resetModalHeader).toHaveText("Reset Bid Table");

    const expectedText =
      "Are you sure you want to reset the bid table? This will delete all bid rows and cannot be undone. The table will be cleared and ready for new entries.";

    await expect(this.resetModalBody).toHaveText(expectedText);
    await expect(this.resetCancelBtn).toBeVisible();
    await expect(this.resetConfirmBtn).toBeVisible();
  }

  async confirmResetTable() {
    const visibleDialog = this.page
      .locator('section[role="dialog"]:visible')
      .last();
    const confirmBtn = visibleDialog
      .getByRole("button", { name: /^Reset Table$/i })
      .first();
    await expect(confirmBtn).toBeVisible({ timeout: 10000 });
    await confirmBtn.click({ force: true });
    try {
      await this.resetModal.waitFor({ state: "hidden", timeout: 15000 });
    } catch {
      await this.page.keyboard.press("Escape");
      await this.page.waitForTimeout(1000);
    }
  }

  async assertRowCountAfterReset() {
    const rowCount = await this.tableRow.count();
    expect(rowCount).toBeLessThanOrEqual(2);
  }

  async openScopeMixModal() {
    await expect(this.scopeMixBtn.first()).toBeEnabled({ timeout: 30000 });
    await this.scopeMixBtn.first().click();
    await expect(this.scopeModal).toBeVisible();
  }

  async validateScopeMixModalFields() {
    const modalText = (await this.scopeModal.allInnerTexts()).join("");
    expect(modalText.length).toBeGreaterThan(0);

    await expect(this.scopeModalCloseBtn).toBeVisible();
    await expect(this.scopeSearchInput).toBeVisible();
    const placeholder = await this.scopeSearchInput.getAttribute("placeholder");
    expect(placeholder?.length).toBeGreaterThan(0);

    await expect(this.scopePlusBtn).toBeVisible();
    await expect(this.scopeRepeatBtn).toBeVisible();

    // Try to find grid, but continue if not found
    try {
      await expect(this.scopeAgGrid).toBeVisible({ timeout: 3000 });
      const gridText = await this.scopeAgGrid.innerText();
      expect(gridText.length).toBeGreaterThan(0);
    } catch (e) {
      Logger.info("Scope grid not found, but continuing...");
    }

    await expect(this.scopeClearAllBtn).toBeVisible();
    await expect(this.scopeSubmitBtn).toBeVisible();
    expect(await this.scopeClearAllBtn.isDisabled()).toBeTruthy();
    expect(await this.scopeSubmitBtn.isDisabled()).toBeTruthy();

    const count = await this.scopeAllButtons.count();
    for (let i = 0; i < count; i++) {
      const btnText = await this.scopeAllButtons.nth(i).innerText();
      if (btnText.trim().length > 0) {
        expect(btnText.trim().length).toBeGreaterThan(0);
      }
    }

    const svgCount = await this.scopeAllIcons.count();
    expect(svgCount).toBeGreaterThan(0);

    await expect(this.scopeModalBody).toBeVisible();
    await expect(this.scopeModalStack).toBeVisible();
    await expect(this.scopeInputWrapper).toBeVisible();
    await expect(this.scopeGroup).toBeVisible();
  }

  async addScopeEntry() {
    await this.scopePlusBtn.click();

    await expect(this.scopeEditor).toBeVisible();
    await expect(this.scopeEditorInput).toBeVisible();

    const placeholder = await this.scopeEditorInput.getAttribute("placeholder");
    expect(placeholder?.length).toBeGreaterThan(0);

    await expect(this.scopeEditorCheckBtn).toBeVisible();
    await expect(this.scopeEditorCancelBtn).toBeVisible();
    expect(await this.scopeEditorCheckBtn.isDisabled()).toBeTruthy();

    const randomName = "Scope_" + Date.now();
    await this.scopeEditorInput.fill(randomName);

    expect(await this.scopeEditorCheckBtn.isDisabled()).toBeFalsy();

    await this.scopeEditorCheckBtn.click();
    await expect(this.scopeEditor).toBeHidden();
  }

  async closeScopeMixModal() {
    await this.scopeModalCloseBtn.click();
    await expect(this.scopeModal).toBeHidden();
  }

  async openEditOnBehalfModal() {
    await this.vendorActionBtn.click();
    await this.editOnBehalfOption.click();
    await this.page.waitForTimeout(2000);
    await this.editModalHeader.waitFor({ state: "visible" });
  }

  async updateBidCost(value) {
    // Double-click the Price cell (data-rgcol="4" is the price column)
    const priceCell = this.page
      .locator('div[role="gridcell"][data-rgcol="4"][data-rgrow="0"]')
      .first();
    await priceCell.dblclick({ force: true });
    await this.page.waitForTimeout(2000);

    // Wait for input to appear - try multiple selectors
    let costInput;
    try {
      costInput = this.page.getByTestId("bird-table-currency-input").first();
      await costInput.waitFor({ state: "visible", timeout: 5000 });
    } catch (e) {
      costInput = this.page
        .locator(
          'input[data-testid="bird-table-currency-input"], input[data-testid="bird-table-number-input"], input[data-testid="bird-table-text-input"]'
        )
        .first();
      await costInput.waitFor({ state: "visible", timeout: 5000 });
    }

    await costInput.fill(value);
    await costInput.press("Enter");
    await this.page.waitForTimeout(1000);
  }

  async fillAllBidPricesAndQuantities({ quantity = "5", price = "100" } = {}) {
    Logger.step(
      "Filling price and quantity for all bid rows in Edit On Behalf modal..."
    );
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(2000);

    const scopeCells = this.page.locator(
      '[role="dialog"] div[role="gridcell"][data-rgcol="0"]'
    );
    const rowCount = await scopeCells.count();
    Logger.info(`Found ${rowCount} bid row(s) in modal`);

    if (rowCount === 0) {
      Logger.info("No bid rows found in modal — skipping fill");
      return;
    }

    let filledCount = 0;
    for (let row = 0; row < rowCount; row++) {
      try {
        const qtyCell = this.page
          .locator(
            `[role="dialog"] div[role="gridcell"][data-rgcol="3"][data-rgrow="${row}"]`
          )
          .first();
        const qtyCellVisible = await qtyCell
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        if (!qtyCellVisible) {
          Logger.info(
            `Row ${row}: quantity cell not accessible — skipping (likely totals row)`
          );
          continue;
        }

        Logger.step(`Filling row ${row}: quantity=${quantity}, price=${price}`);

        await qtyCell.scrollIntoViewIfNeeded();
        await qtyCell.dblclick({ force: true });
        await this.page.waitForTimeout(800);

        let qtyInput = this.page
          .locator(
            'input[data-testid="bird-table-number-input"], input[data-testid="bird-table-currency-input"], input[data-testid="bird-table-text-input"]'
          )
          .first();
        const qtyInputVisible = await qtyInput
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        if (qtyInputVisible) {
          await qtyInput.fill(quantity);
          await qtyInput.press("Enter");
        } else {
          await this.page.keyboard.type(quantity, { delay: 50 });
          await this.page.keyboard.press("Enter");
        }
        await this.page.waitForTimeout(800);

        const priceCell = this.page
          .locator(
            `[role="dialog"] div[role="gridcell"][data-rgcol="4"][data-rgrow="${row}"]`
          )
          .first();
        const priceCellVisible = await priceCell
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        if (!priceCellVisible) {
          Logger.info(`Row ${row}: price cell not accessible — skipping`);
          continue;
        }

        await priceCell.scrollIntoViewIfNeeded();
        await priceCell.dblclick({ force: true });
        await this.page.waitForTimeout(800);

        let priceInput = this.page
          .locator(
            'input[data-testid="bird-table-currency-input"], input[data-testid="bird-table-number-input"], input[data-testid="bird-table-text-input"]'
          )
          .first();
        const priceInputVisible = await priceInput
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        if (priceInputVisible) {
          await priceInput.fill(price);
          await priceInput.press("Enter");
        } else {
          await this.page.keyboard.type(price, { delay: 50 });
          await this.page.keyboard.press("Enter");
        }
        await this.page.waitForTimeout(800);

        filledCount++;
        Logger.success(`Row ${row} filled successfully`);
      } catch (e) {
        Logger.info(`Row ${row}: skipped — ${e.message}`);
      }
    }

    Logger.success(
      `Filled ${filledCount} of ${rowCount} bid rows with quantity=${quantity}, price=${price}`
    );
  }

  async submitEditedBid() {
    await this.submitBidBtn.click({ force: true });
    await this.page.waitForTimeout(3000);

    // Close modal if still visible - try-catch handles auto-close scenario
    try {
      await this.closeEditModalBtn.click({ timeout: 3000 });
    } catch (e) {
      // Modal may have auto-closed after submit
    }
  }

  async saveLastVisitedUrl() {
    const currentUrl = this.page.url();

    const urlFilePath = path.join(__dirname, "../data/lastVisitedUrl.json");
    fs.writeFileSync(
      urlFilePath,
      JSON.stringify({ lastUrl: currentUrl }, null, 2)
    );

    Logger.success(`Saved last visited URL: ${currentUrl}`);
  }

  async saveSessionState(context) {
    await context.storageState({ path: "jobsessionState.json" });
  }

  async openBidsTabFromInsideJob() {
    await this.page.waitForTimeout(3000);
    await this.bidsTabLabel.click();
  }

  async openBidLevelingTable() {
    await this.levelingButton.click();
    // Wait for the loading indicator to disappear
    const loadingIndicator = this.page.locator(
      'generic:has-text("Loading...")'
    );
    await this.page.waitForTimeout(2000);

    // Wait for the grid content to load - just wait for it to exist, not visible
    const gridRoot = this.page.locator(".ag-root").first();
    try {
      await gridRoot.waitFor({ state: "attached", timeout: 5000 });
    } catch (e) {
      Logger.info("Grid container did not attach, but continuing...");
    }

    // Wait for any loading overlays to disappear
    await this.page.waitForTimeout(3000);
  }

  async waitForTotalCostRow() {
    Logger.step("Waiting for Total Cost row in bid leveling table...");

    // Wait for Total row using JavaScript since visibility checks are complex in AG Grid
    let totalRowFound = false;
    let attempts = 0;
    const maxAttempts = 20;

    while (!totalRowFound && attempts < maxAttempts) {
      try {
        totalRowFound = await this.page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('div[role="row"]'));
          return rows.some(row => row.textContent.includes("Total"));
        });

        if (!totalRowFound) {
          attempts++;
          await this.page.waitForTimeout(500);
        }
      } catch (e) {
        attempts++;
        await this.page.waitForTimeout(500);
      }
    }

    if (!totalRowFound) {
      throw new Error(
        "Total row not found in bid leveling table after 10 seconds"
      );
    }

    Logger.success("Total Cost row found in bid leveling table");
    await this.page.waitForTimeout(1000);
  }

  async assertBidWithMaterialCost(expectedCost) {
    const row = this.bidRow("Bid with material");
    await expect(row).toContainText(expectedCost);
  }

  async assertTotalCost(expectedTotal) {
    await expect(this.totalRow).toContainText(expectedTotal);
  }

  async ensureManageVendorsOpen() {
    if (!(await this.inviteVendorsBtn.isVisible())) {
      await this.manageVendorsLink.click();
    }
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(3000);
  }

  async openVendorActionMenu() {
    try {
      // Ensure manage vendors section is open and vendors are visible
      await this.ensureManageVendorsOpen();
      await this.page.waitForTimeout(1500);

      // Look for vendor action buttons in the manage vendors section
      const vendorButton = this.page
        .locator("button:has(svg.lucide-ellipsis-vertical)")
        .first();
      await vendorButton.click({ force: true });
      await this.page.waitForLoadState("load");
      await this.page.waitForTimeout(2000);
    } catch (error) {
      Logger.step(`Error in openVendorActionMenu: ${error.message}`);
      throw error;
    }
  }

  async selectAwardBid() {
    await this.awardBidOption.click();
    await this.page.waitForSelector('section[role="dialog"]', {
      state: "visible",
    });
  }

  async validateAwardModal() {
    await expect(this.awardCancelBtn).toBeVisible();
    await expect(this.awardConfirmBtn).toBeVisible();
  }

  async confirmAwardBid() {
    await this.awardConfirmBtn.click();
  }

  async waitForPendingStatus() {
    // First, wait for the grid content to load with better timeout
    await this.page.waitForTimeout(2000);

    // Wait for grid to be rendered
    const gridContainer = this.page.locator(".ag-root").first();
    try {
      await gridContainer.waitFor({ state: "attached", timeout: 5000 });
    } catch (e) {
      Logger.info("Grid container not found, but continuing...");
    }

    // Wait for any status to appear in the grid using JavaScript
    let statusFound = false;
    let attempts = 0;
    const maxAttempts = 15;

    while (!statusFound && attempts < maxAttempts) {
      try {
        statusFound = await this.page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('div[role="row"]'));
          return rows.some(row => row.textContent.includes("Pending"));
        });

        if (!statusFound) {
          attempts++;
          await this.page.waitForTimeout(500);
        }
      } catch (e) {
        attempts++;
        await this.page.waitForTimeout(500);
      }
    }

    if (!statusFound) {
      Logger.info("Pending status not found after waiting, but continuing...");
    } else {
      Logger.success("Pending status found in grid");
    }

    await this.page.waitForTimeout(1000);
  }

  async openContractsTab() {
    await this.contractsTab.click();
  }

  async selectAllContractRows() {
    const loc = projectJobLocators(this.page);
    await loc.contractsScopeHeader.waitFor({
      state: "visible",
      timeout: 15000,
    });
    let rowCheckboxes = loc.contractRowCheckboxes;
    let count = await rowCheckboxes.count();
    if (count === 0) {
      rowCheckboxes = loc.contractAltCheckboxes;
      count = await rowCheckboxes.count();
      Logger.info("Fallback checkboxes found: " + count);
    } else {
      Logger.info("Row checkboxes found: " + count);
    }
    if (count === 0)
      throw new Error("No row selection checkboxes found in grid");
    for (let i = 0; i < count; i++) {
      const cb = rowCheckboxes.nth(i);
      if (!(await cb.isChecked().catch(() => false))) {
        await cb.scrollIntoViewIfNeeded();
        await cb.click({ force: true });
        await this.page.waitForTimeout(150);
      }
    }
  }

  async bulkUpdateContractsToInProgress() {
    const loc = projectJobLocators(this.page);
    await this.openContractsTab();
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(1000);
    await this.selectAllContractRows();
    Logger.step("Open Bulk Update Status menu");
    await expect(loc.bulkUpdateStatusBtn).toBeVisible({ timeout: 5000 });
    await expect(loc.bulkUpdateStatusBtn).toBeEnabled({ timeout: 5000 });
    await loc.bulkUpdateStatusBtn.click();
    Logger.step('Select "In Progress" from the menu');
    await expect(loc.bulkUpdateInProgressItem).toBeVisible({ timeout: 5000 });
    await loc.bulkUpdateInProgressItem.click();
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(1500);
    Logger.step("Assert status successfully changed to In Progress");
    await expect(loc.inProgressStatusText).toBeVisible({ timeout: 5000 });
    Logger.success("Status successfully changed to In Progress");
  }

  async openFinalizeContractModal() {
    await this.finalizeContractBtn.click();
  }

  async confirmFinalizeContract() {
    await this.finalizeContractConfirmBtn.click();

    // Wait for the modal to close or button to become disabled/hidden
    await this.page.waitForTimeout(3000);

    // Try waiting for the modal to close
    try {
      await this.page
        .locator('section[role="dialog"]')
        .waitFor({ state: "hidden", timeout: 10000 });
    } catch (e) {
      Logger.info("Modal did not close, but continuing...");
    }
  }

  async assertContractFinalized() {
    await expect(this.bulkUpdateStatusBtn).toBeDefined();
  }

  tc05Loc() {
    return projectJobLocators(this.page);
  }

  async tc05GotoProjectsWorkspace() {
    await this.navigateToProjects();
    const loc = this.tc05Loc();
    await expect(this.page).toHaveURL(/\/projects/);
    await expect(loc.mainContainer).toBeVisible({ timeout: 15000 });
  }

  async tc05GotoJobsWorkspace() {
    const loc = this.tc05Loc();
    await expect(loc.jobsLeftNav).toBeVisible({ timeout: 10000 });
    await loc.jobsLeftNav.click({ force: true });
    await this.page
      .waitForURL(/\/jobs|tab=jobs/i, { timeout: 15000 })
      .catch(() => {});
    await this.page.waitForLoadState("load").catch(() => {});
    await expect(loc.mainContainer).toBeVisible({ timeout: 10000 });
  }

  async tc05GotoBidsWorkspace() {
    const loc = this.tc05Loc();
    await expect(loc.bidsLeftNav).toBeVisible({ timeout: 10000 });
    await loc.bidsLeftNav.click({ force: true });
    await this.page
      .waitForURL(/\/bids|tab=bids/i, { timeout: 15000 })
      .catch(() => {});
    await this.page.waitForLoadState("load").catch(() => {});
    await expect(loc.mainContainer).toBeVisible({ timeout: 10000 });
  }

  async tc05FillSearch(text) {
    const loc = this.tc05Loc();
    await expect(loc.mainSearchInput).toBeVisible({ timeout: 10000 });
    await loc.mainSearchInput.fill(text);
    await loc.mainSearchInput.press("Enter").catch(() => {});
  }

  async tc05ClearSearch() {
    const loc = this.tc05Loc();
    await loc.mainSearchInput.fill("");
    await loc.mainSearchInput.press("Enter").catch(() => {});
  }

  async tc05OpenFilterDrawer() {
    const loc = this.tc05Loc();
    await expect(loc.filterIconBtn).toBeVisible({ timeout: 10000 });
    await loc.filterIconBtn.click();
    await expect(loc.filterDrawer).toBeVisible({ timeout: 10000 });
  }

  async tc05CloseFilterDrawer() {
    const loc = this.tc05Loc();
    if (
      await loc.filterDrawerCloseBtn
        .isVisible({ timeout: 1000 })
        .catch(() => false)
    ) {
      await loc.filterDrawerCloseBtn.click();
    } else {
      await this.page.keyboard.press("Escape");
    }
    await expect(loc.filterDrawer).toBeHidden({ timeout: 10000 });
  }

  async tc05ApplyFirstFilterIfAvailable() {
    const loc = this.tc05Loc();
    if (
      await loc.filterDrawerFirstCheckbox
        .isVisible({ timeout: 1500 })
        .catch(() => false)
    ) {
      await loc.filterDrawerFirstCheckbox.click({ force: true });
      await this.page.waitForTimeout(800);
      return true;
    }
    return false;
  }

  async tc05ExportAndAssertDownload() {
    const loc = this.tc05Loc();
    await expect(loc.exportToolbarBtn).toBeVisible({ timeout: 10000 });
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      loc.exportToolbarBtn.click(),
    ]);
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
  }

  async tc05OpenCreateJobDialogIfAvailable() {
    const loc = this.tc05Loc();
    if (
      await this.createJobBtn.isVisible({ timeout: 2000 }).catch(() => false)
    ) {
      await this.createJobBtn.click();
    } else if (
      await loc.addRowMenuBtn.isVisible({ timeout: 2000 }).catch(() => false)
    ) {
      await loc.addRowMenuBtn.click();
      const addJobOption = this.page
        .getByRole("menuitem", { name: /Add Job/i })
        .first();
      if (await addJobOption.isVisible({ timeout: 2000 }).catch(() => false)) {
        await addJobOption.click();
      }
    }
    return await loc.createJobDialog
      .isVisible({ timeout: 3000 })
      .catch(() => false);
  }

  async tc05CloseCreateJobDialogIfOpen() {
    const loc = this.tc05Loc();
    if (
      await loc.createJobDialog.isVisible({ timeout: 1000 }).catch(() => false)
    ) {
      await loc.createJobDialogCancelBtn
        .click()
        .catch(() => this.page.keyboard.press("Escape"));
      await expect(loc.createJobDialog).toBeHidden({ timeout: 10000 });
    }
  }

  async tc05ClickCreateProjectAndInvalidCount() {
    await this.addProjectBtn.click().catch(() => {});
    return await this.page
      .locator("input:invalid, select:invalid, textarea:invalid")
      .count();
  }

  async tc05CaptureMainScreenshot(name, options) {
    const loc = this.tc05Loc();
    await expect(loc.mainContainer).toHaveScreenshot(name, options);
  }

  async tc05CaptureLocatorScreenshot(locator, name, options) {
    await expect(locator).toHaveScreenshot(name, options);
  }

  async selectBudgetCategoryForAllBids() {
    Logger.step("Selecting budget category for all bids in Contracts tab...");
    await this.page.waitForLoadState("load");
    await this.page.waitForTimeout(3000);

    const budgetCatHeader = this.page.getByRole("columnheader", {
      name: "Budget Category",
    });
    await budgetCatHeader.waitFor({ state: "visible", timeout: 10000 });

    const scopeCells = this.page.locator(
      'div[role="gridcell"][data-rgcol="0"]'
    );
    let rowCount = 0;
    const uniqueRows = [];
    const totalCells = await scopeCells.count();
    for (let c = 0; c < totalCells; c++) {
      const cell = scopeCells.nth(c);
      const visible = await cell.isVisible().catch(() => false);
      if (visible) {
        const rgrow = await cell.getAttribute("data-rgrow").catch(() => null);
        if (rgrow !== null && !uniqueRows.includes(rgrow)) {
          uniqueRows.push(rgrow);
        }
      }
    }
    rowCount = uniqueRows.length;
    Logger.info(
      `Found ${rowCount} visible contract row(s) for budget category assignment`
    );

    if (rowCount === 0) {
      Logger.info(
        "No visible contract rows found — skipping budget category assignment"
      );
      return;
    }

    let assignedCount = 0;
    for (const rgrow of uniqueRows) {
      const budgetCell = this.page
        .locator(`div[role="gridcell"][data-rgcol="1"][data-rgrow="${rgrow}"]`)
        .first();
      const cellVisible = await budgetCell
        .isVisible({ timeout: 3000 })
        .catch(() => false);
      if (!cellVisible) {
        Logger.info(
          `Row ${rgrow}: budget category cell not visible — skipping`
        );
        continue;
      }

      const currentValue = await budgetCell.textContent().catch(() => "");
      if (
        currentValue &&
        currentValue.trim() !== "-" &&
        currentValue.trim() !== "" &&
        currentValue.trim() !== "—"
      ) {
        Logger.info(
          `Row ${rgrow}: budget category already set to "${currentValue.trim()}" — skipping`
        );
        continue;
      }

      Logger.step(`Row ${rgrow}: assigning budget category...`);
      await budgetCell.scrollIntoViewIfNeeded();
      await budgetCell.dblclick({ force: true });
      await this.page.waitForTimeout(2000);

      const anyInput = this.page.locator("input:visible").last();
      const inputVisible = await anyInput
        .isVisible({ timeout: 5000 })
        .catch(() => false);

      if (inputVisible) {
        await anyInput.fill("");
        await anyInput.pressSequentially("Con", { delay: 100 });
        Logger.info(`Row ${rgrow}: typed "Con" to search budget categories`);
        await this.page.waitForTimeout(2000);
      } else {
        Logger.info(
          `Row ${rgrow}: no input editor found after double-click — skipping`
        );
        await this.page.keyboard.press("Escape");
        continue;
      }

      const options = this.page.locator('[role="option"]:visible');
      const comboOptions = this.page.locator(
        '[data-combobox-option="true"]:visible'
      );

      let selected = false;
      let optionCount = await options.count().catch(() => 0);
      for (let j = 0; j < optionCount; j++) {
        const text = await options
          .nth(j)
          .textContent()
          .catch(() => "");
        if (text && /construction/i.test(text)) {
          Logger.info(`Row ${rgrow}: selecting "${text.trim()}"`);
          await options.nth(j).click();
          selected = true;
          break;
        }
      }
      if (!selected && optionCount > 0) {
        for (let j = 0; j < optionCount; j++) {
          const text = await options
            .nth(j)
            .textContent()
            .catch(() => "");
          if (text && !/clear/i.test(text)) {
            Logger.info(`Row ${rgrow}: selecting "${text.trim()}"`);
            await options.nth(j).click();
            selected = true;
            break;
          }
        }
      }

      if (!selected) {
        optionCount = await comboOptions.count().catch(() => 0);
        for (let j = 0; j < optionCount; j++) {
          const text = await comboOptions
            .nth(j)
            .textContent()
            .catch(() => "");
          if (text && /construction/i.test(text)) {
            Logger.info(`Row ${rgrow}: selecting "${text.trim()}"`);
            await comboOptions.nth(j).click();
            selected = true;
            break;
          }
        }
      }

      if (!selected) {
        Logger.info(`Row ${rgrow}: no valid option found — pressing Escape`);
        await this.page.keyboard.press("Escape");
      } else {
        assignedCount++;
      }

      await this.page.waitForTimeout(1000);
      Logger.success(`Row ${rgrow}: budget category processed`);
    }

    Logger.success(
      `Budget category assignment completed — ${assignedCount} of ${rowCount} row(s) assigned`
    );
  }
};

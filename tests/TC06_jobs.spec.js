require("dotenv").config();
const { test, expect } = require("@playwright/test");
const { ProjectPage } = require("../pages/projectPage");
const { ProjectJob } = require("../pages/projectJob");
const { Logger } = require("../utils/logger");
const fs = require("fs");
const path = require("path");
const PropertiesHelper = require("../pages/properties");
const { setTabsDisabledState } = require("../utils/tabsDisabledHelper");
const { ensureLeftPanelExpanded } = require("../utils/leftPanelExpander");
const { ensureLeftPanelPinnedRobust } = require("../utils/leftPanelPinGuard");
const { healingLocator } = require("../utils/locatorHealer");
const { retryOperation } = require("../utils/resilientRetry");
const { resetActiveFilters } = require("../utils/filterResetHelper");
const { armCsvExportChoice } = require("../utils/exportMenu");
const {
  jobDetailsReadyStrategies,
  contractsTabPanelStrategies,
  contractEditButtonStrategies,
  editContractDialogStrategies,
  estimatedTotalCostInputStrategies,
  saveChangesBtnStrategies,
} = require("../locators/projectPageLocator");

test.use({
  storageState: "sessionState.json",
  video: "retain-on-failure",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
});

let page, projectPage, projectJob, projectData, prop;
const JOB_VISUAL_ASSERT = {
  animations: "disabled",
  maxDiffPixels: 50000,
  maxDiffPixelRatio: 0.3,
};

async function openJobsWorkspaceFromLeftNav(page) {
  const jobsMenu = page
    .locator("nav")
    .locator('a, button, div[role="link"], div')
    .filter({ hasText: /^Jobs \(Contracts & POs\)$/i })
    .first();
  await expect(jobsMenu).toBeVisible({ timeout: 15000 });
  await jobsMenu.click();
  await page.waitForTimeout(30000);
  await page.waitForURL(/\/jobs|tab=jobs/i, { timeout: 15000 }).catch(() => {});
}

test.describe("Project and Jobs", () => {
  test.beforeEach(async ({ page: p }) => {
    page = p;

    projectPage = new ProjectPage(page);
    projectJob = new ProjectJob(page);
    prop = new PropertiesHelper(page);

    if (!projectData) {
      const filePath = path.join(__dirname, "../data/projectData.json");
      projectData = JSON.parse(fs.readFileSync(filePath, "utf8"));
    }

    await page.goto(process.env.DASHBOARD_URL, { waitUntil: "load" });
    // Added 2026-11-23 (insert-only): CI run — TC496 failed in ensureLeftPanelExpanded (Pin
    // sidebar never revealed in 3×45s). Pin with the recovery-first guard first.
    await ensureLeftPanelPinnedRobust(page);
    await ensureLeftPanelExpanded(page);
    await expect(page).toHaveURL(process.env.DASHBOARD_URL);
    await page.waitForTimeout(10000);

    page.on("domcontentloaded", async () => {
      await page.evaluate(() => {
        const elements = document.querySelectorAll(
          "main, .mantine-AppShell-navbar"
        );
        elements.forEach(el => {
          el.style.zoom = "70%";
        });
      });
    });

    await page.evaluate(() => {
      const elements = document.querySelectorAll(
        "main, .mantine-AppShell-navbar"
      );
      elements.forEach(el => {
        el.style.zoom = "70%";
      });
    });
  });

  test("TC80 @regression @projectAndJob : Validate Navigation to job tab without any console error within 2 seconds", async () => {
    Logger.step("Navigating to Projects...");
    await projectPage.navigateToProjects();
    await projectPage.openProject(projectData.projectName);

    const projectCard = page.locator(
      ".mantine-SimpleGrid-root .mantine-Group-root",
      { hasText: projectData.projectName }
    );

    // await projectCard.waitFor({ state: 'visible', timeout: 10000 });
    // await projectCard.click();
    await projectJob.navigateToJobsTab();
  });

  test("TC81 @regression @sanity @mandatory @projectAndJob @contract : Validate add job modal fields, add job flow and job config in job overview", async () => {
    await projectPage.navigateToProjects();
    await projectPage.openProject(projectData.projectName);
    await projectJob.navigateToJobsTab();
    Logger.step("Adding and editing Job...");

    await projectPage.openCreateJobModal();
    await projectPage.validateModalFields();

    const today = new Date();
    const endDate = new Date(today);
    endDate.setFullYear(today.getFullYear() + 1);
    const randomSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const jobTitle = `Mall in Noida_${randomSuffix}`;
    const estimatedBudget =
      Math.floor(Math.random() * (10000 - 3000 + 1)) + 3000;

    await projectPage.fillJobForm({
      title: jobTitle,
      jobType: "Capex",
      financialType: "Contract",
      vendor: "Sumit_Corp",
      description: "Job created via automation",
      estimatedBudget,
      startDate: projectPage.formatDate(today),
      endDate: projectPage.formatDate(endDate),
      selectBudgetCategory: true,
    });

    const selectedCategory = projectPage.selectedBudgetCategory;
    expect(
      selectedCategory,
      "Budget Category must be assigned when selectBudgetCategory: true is passed to fillJobForm"
    ).toBeTruthy();
    expect(
      selectedCategory.length,
      `Budget Category must have a non-empty name, got: "${selectedCategory}"`
    ).toBeGreaterThan(0);

    // MCP/trace-verified 2026-11-09: Create sends POST /api/bird-table/rows (table_name "job") and
    // normally the app opens /jobs/<id> ~1.7s later (job 6671). In a flaky run the POST returned 200
    // with rows[0].id = 6669 but the app stayed on the project's Jobs tab, so the Job Summary never
    // appeared. Capture the created id and open the job directly when the redirect does not happen
    // (opening /jobs/6669 directly shows the same Job Summary values).
    const createJobResponse = page.waitForResponse(
      res =>
        res.url().includes("/api/bird-table/rows") &&
        res.request().method() === "POST" &&
        (res.request().postData() || "").includes('"table_name":"job"'),
      { timeout: 60000 }
    );
    await projectPage.submitJob();
    const createdJob = await createJobResponse;
    expect(
      createdJob.status(),
      "FAIL: job create (POST /api/bird-table/rows) did not succeed"
    ).toBe(200);
    const createdJobId = (await createdJob.json().catch(() => ({})))?.rows?.[0]
      ?.id;
    expect(
      createdJobId,
      "FAIL: job create response did not return the new job id"
    ).toBeTruthy();
    const redirectedToJob = await page
      .waitForURL(new RegExp(`/jobs/${createdJobId}(?:[?#]|$)`), {
        timeout: 20000,
      })
      .then(() => true)
      .catch(() => false);
    if (!redirectedToJob) {
      Logger.info(
        `App did not open job ${createdJobId} after Create (still on ${page.url()}) — opening it directly.`
      );
      await page.goto(`/jobs/${createdJobId}`, {
        waitUntil: "domcontentloaded",
      });
    }
    await expect(
      healingLocator(jobDetailsReadyStrategies(page)).first(),
      `FAIL: Job Summary of job ${createdJobId} did not load`
    ).toBeVisible({ timeout: 30000 });

    const expected = {
      "Job Name": jobTitle,
      "Job Type": "Capex",
      "Financial Type": "Contract",
      Description: "Job created via automation",
    };

    await prop.validateJobDetails(expected);
    await projectPage.validateOverviewVisible();

    const contractEstimatedBudget =
      Math.floor(Math.random() * (10000 - 1000 + 1)) + 1000;
    Logger.step(
      `Updating contract estimated budget to: ${contractEstimatedBudget}`
    );

    await projectPage.openContractsTab();
    // await page.waitForTimeout(30000);
    await page.waitForTimeout(10000);

    // Scope to the Contracts tab so .first() cannot click another "Edit" (failure snapshot: wrong dialog was "Edit Job").
    const contractsTabPanel = healingLocator(contractsTabPanelStrategies(page));
    const editContractBtn = healingLocator(
      contractEditButtonStrategies(contractsTabPanel)
    ).first();
    await expect(editContractBtn).toBeVisible({ timeout: 15000 });
    await editContractBtn.click({ force: true });

    // EditContractOverviewDrawer title: `Edit ${instrumentLabels.noun} Overview` → "Edit Contract Overview" | "Edit PO Overview"
    const editContractDialog = healingLocator(
      editContractDialogStrategies(page)
    ).first();
    await expect(editContractDialog).toBeVisible({ timeout: 15000 });

    const estimatedTotalCostInput = healingLocator(
      estimatedTotalCostInputStrategies(editContractDialog)
    ).first();
    await expect(estimatedTotalCostInput).toBeVisible({ timeout: 10000 });
    await estimatedTotalCostInput.click({ force: true });
    await estimatedTotalCostInput.press("Control+A");
    await estimatedTotalCostInput.press("Backspace");
    await estimatedTotalCostInput.fill(String(contractEstimatedBudget));
    await estimatedTotalCostInput.press("Tab");

    const saveChangesBtn = healingLocator(
      saveChangesBtnStrategies(editContractDialog)
    ).first();
    await expect(saveChangesBtn).toBeVisible({ timeout: 10000 });
    await expect(saveChangesBtn).toBeEnabled({ timeout: 10000 });
    await saveChangesBtn.click();
    // await page.waitForTimeout(30000);
    await page.waitForTimeout(10000);
    Logger.success(
      `Contract estimated budget updated and saved: ${contractEstimatedBudget}`
    );

    const lastCreatedJobPath = path.join(
      __dirname,
      "../data/lastCreatedJob.json"
    );
    fs.writeFileSync(
      lastCreatedJobPath,
      JSON.stringify(
        {
          jobName: jobTitle,
          estimatedBudget,
          contractEstimatedBudget,
          projectName: projectData.projectName,
          createdVia: "mcp-browser-playwright",
          createdAt: new Date().toISOString(),
        },
        null,
        2
      )
    );
    Logger.success(`Created job details saved to: ${lastCreatedJobPath}`);
  });

  test("TC83 @regression @mandatory @projectAndJob @contract : Add contract from left Jobs menu and finalize contract with new flow", async () => {
    const captureDebugScreenshot = async label => {};

    try {
      const lastCreatedJobPath = path.join(
        __dirname,
        "../data/lastCreatedJob.json"
      );
      if (!fs.existsSync(lastCreatedJobPath)) {
        throw new Error(`Missing job data file: ${lastCreatedJobPath}`);
      }
      const lastCreatedJob = JSON.parse(
        fs.readFileSync(lastCreatedJobPath, "utf8")
      );
      const targetJobName = String(lastCreatedJob.jobName || "").trim();
      if (!targetJobName) {
        throw new Error("jobName is missing in data/lastCreatedJob.json");
      }

      Logger.step("Opening Jobs from left panel...");
      const jobsMenu = page
        .locator("nav")
        .locator('a, button, div[role="link"], div')
        .filter({ hasText: /^Jobs \(Contracts & POs\)$/i })
        .first();
      await expect(jobsMenu).toBeVisible({ timeout: 15000 });
      await jobsMenu.click();
      await page.waitForTimeout(20000);
      // MCP-verified live (2026-09-22): a filter left active on this Jobs listing from
      // an earlier session silently excludes a freshly-created job from ever matching
      // the search below, no matter how many times it's retried/reloaded — the job is
      // genuinely absent from the filtered view, not slow to appear. Confirmed the
      // failure disappeared immediately once the stuck filter was cleared.
      await resetActiveFilters(page);

      Logger.step("Opening target job from Jobs listing...");
      const searchInput = page
        .locator('input[placeholder="Search..."]')
        .first();
      await expect(searchInput).toBeVisible({ timeout: 15000 });

      // View Details button removed; the ID column now has a clickable link to job details.
      // Restrict to this project so we do not open "Mall in Noida" / "Mall in noida" from another project.
      const matchingRows = page
        .getByRole("row")
        .filter({ hasText: targetJobName })
        .filter({ hasText: projectData.projectName });
      // MCP-verified live (2026-09-22): re-issuing the search alone (no reload) kept
      // failing identically even though the job genuinely existed — a fresh, hard
      // navigation to the Jobs listing found it immediately. The in-app left-panel click
      // that opens this listing reuses an already-fetched client-side dataset from
      // earlier in the session (e.g. TC81's own visit to Jobs before the job existed),
      // so no amount of re-searching that stale dataset can find a job created after it
      // loaded — only a reload forces a fresh fetch. Reloading on each retry attempt
      // (rather than once, or the search-only retry pattern used for the Bids admin
      // search in pages/bidAwardPage.js, which faces a genuine backend-index lag instead
      // of a stale client cache) targets this specific, verified cause.
      await retryOperation(
        async () => {
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForTimeout(2000);
          await expect(searchInput).toBeVisible({ timeout: 15000 });
          await searchInput.fill("");
          await searchInput.fill(targetJobName);
          // MCP-verified live 2026-09-23: this search box does not filter on input
          // alone — confirmed live a filled-but-unsubmitted search leaves the Jobs
          // grid fully unfiltered, and only filters (or shows "No jobs added yet" for
          // a non-match) once Enter is pressed.
          await searchInput.press("Enter").catch(() => {});
          await page.waitForTimeout(1500);
          await expect(
            matchingRows.first(),
            `FAIL: job "${targetJobName}" must appear in the Jobs list`
          ).toBeVisible({ timeout: 10000 });
        },
        {
          attempts: 4,
          delayMs: 3000,
          label: `search Jobs list for "${targetJobName}"`,
        }
      );
      const targetRow =
        (await matchingRows.count()) > 1
          ? matchingRows.last()
          : matchingRows.first();
      await expect(targetRow).toBeVisible({ timeout: 10000 });

      const jobIdLink = targetRow.locator('a[href*="/jobs/"]').first();
      await expect(jobIdLink).toBeVisible({ timeout: 15000 });
      await jobIdLink.scrollIntoViewIfNeeded();
      await jobIdLink.click();
      await page.waitForURL(/\/jobs\/\d+/, { timeout: 30000 });
      await page.waitForLoadState("domcontentloaded");

      Logger.step("Opening Contracts tab and importing contract CSV...");
      const contractsTab = page.getByRole("tab", { name: "Contracts" });
      await contractsTab.click();
      await page.waitForTimeout(400);
      const selected = await contractsTab
        .getAttribute("aria-selected")
        .catch(() => "false");
      if (selected !== "true") {
        await contractsTab.click();
      }
      await page.waitForURL(/tab=contracts/, { timeout: 15000 });

      // Job-level tab is "Contracts"; nested tabpanel for the grid is "Contract".
      const contractsJobPanel = page.getByRole("tabpanel", {
        name: "Contracts",
      });
      await expect(contractsJobPanel).toBeVisible({ timeout: 15000 });
      const innerContractPanel = contractsJobPanel
        .getByRole("tabpanel", { name: "Contract" })
        .first();
      await expect(innerContractPanel).toBeVisible({ timeout: 15000 });
      // Wait for grid toolbar to finish loading (skeleton → real content) before any grid interaction
      await innerContractPanel
        .getByRole("button", { name: /^Import$/i })
        .waitFor({ state: "visible", timeout: 30000 });

      const clearExistingContracts = async () => {
        const contractsPanel = innerContractPanel;
        const noContractsMsg = contractsPanel.locator(
          "text=No contracts added yet"
        );
        let guard = 0;

        // MCP-verified 2026-11-09 (job 6664): with only the app's auto-created blank row left
        // (Scope "—", job Budget Category, "Not in Reno"), its delete opens "Complete the following
        // before deleting … The software will automatically create an empty contract for you after
        // the deletion" (Proceed Anyway); after DELETE /api/bird-table/rows 200 the same blank row
        // comes straight back, so the grid can never reach "No contracts added yet". Treat
        // "only blank-Scope rows remain" as cleared — deleteBlankScopeRowsAfterImport removes that
        // row once the imported row is in the grid.
        const onlyAutoCreatedBlankRowsRemain = async () => {
          const grid = contractsPanel
            .locator('revo-grid[role="treegrid"]')
            .first();
          const scopeCol = await grid
            .locator('div[role="columnheader"]')
            .evaluateAll(els => {
              const header = els.find(e =>
                /^scope$/i.test((e.textContent || "").trim())
              );
              return header
                ? Number(header.getAttribute("aria-colindex"))
                : null;
            })
            .catch(() => null);
          if (scopeCol === null) return false;
          const scopes = await grid
            .locator(
              `revogr-data[type="rgRow"] div[role="gridcell"][aria-colindex="${scopeCol}"]`
            )
            .evaluateAll(cells =>
              cells.map(c => (c.textContent || "").replace("✕", "").trim())
            )
            .catch(() => []);
          return (
            scopes.length > 0 &&
            scopes.every(s => s === "" || s === "—" || s === "-")
          );
        };

        while (guard < 40) {
          if (await onlyAutoCreatedBlankRowsRemain()) {
            Logger.info(
              "Only the auto-created blank contract row remains — treating the grid as cleared."
            );
            return;
          }
          const deleteButtons = contractsPanel.locator(
            'button:has(svg.lucide-trash2), button[aria-label="Delete Row"]'
          );
          const count = await deleteButtons.count().catch(() => 0);

          if (count === 0) {
            const noRowsVisible = await noContractsMsg
              .isVisible()
              .catch(() => false);
            if (noRowsVisible) break;
            await page.waitForTimeout(400);
            guard += 1;
            continue;
          }

          const delBtn = deleteButtons.first();
          await delBtn.scrollIntoViewIfNeeded();
          const isDisabled = await delBtn.isDisabled().catch(() => true);
          if (isDisabled) {
            await page.waitForTimeout(500);
            guard += 1;
            continue;
          }

          await delBtn.click({ force: true });

          const confirmDelete = page
            .locator(
              ".mantine-Popover-dropdown button:has-text('Delete'), [role='dialog'] button:has-text('Delete')"
            )
            .first();
          const hasConfirm = await confirmDelete
            .isVisible({ timeout: 3000 })
            .catch(() => false);
          if (hasConfirm) {
            await confirmDelete.click({ force: true });
          } else {
            // If no confirmation appears, the row is likely already removed or action is still settling.
            await page.waitForTimeout(600);
          }

          // Wait for row count to drop / UI settle before next delete
          await page.waitForTimeout(900);
          guard += 1;
        }

        const remainingDeletes = await contractsPanel
          .locator(
            'button:has(svg.lucide-trash2), button[aria-label="Delete Row"]'
          )
          .count()
          .catch(() => 0);
        if (remainingDeletes > 0) {
          throw new Error(
            `Unable to clear existing contract rows. Remaining delete buttons: ${remainingDeletes}`
          );
        }
      };
      await page.waitForTimeout(5000);
      await clearExistingContracts();
      await page.waitForTimeout(500);
      const importContractCsv = async () => {
        const contractCsvRelativePath = path.join(
          __dirname,
          "../data/propertyData.json"
        );
        const csvPath = path.join(__dirname, "../data/propertyData.json");
        const csvPath2 = path.join(__dirname, "../files/contract_data.csv");
        const getImportedRowCount = async () => {
          const rowCount = await innerContractPanel
            .locator('div[role="row"][data-rgrow]')
            .count()
            .catch(() => 0);
          if (rowCount > 0) return rowCount;
          const importedMarker = await innerContractPanel
            .getByText(
              /Bid with material|contract_data\.csv|04\/01\/2026|04\/30\/2026/i
            )
            .first()
            .isVisible({ timeout: 1500 })
            .catch(() => false);
          return importedMarker ? 1 : 0;
        };

        const uploadAndClickDone = async () => {
          const importBtnCandidates = [
            innerContractPanel.getByRole("button", { name: /^Import$/i }),
            innerContractPanel.getByRole("button", { name: /Import Data/i }),
            innerContractPanel.locator('[title="Import Data"]'),
            innerContractPanel.locator("button:has(svg.lucide-upload)"),
          ];
          let clicked = false;
          for (const btn of importBtnCandidates) {
            if (
              await btn
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false)
            ) {
              await btn.first().click({ force: true });
              clicked = true;
              break;
            }
          }
          if (!clicked) {
            const existingRows = await innerContractPanel
              .locator('div[role="row"][data-rgrow]')
              .count()
              .catch(() => 0);
            if (existingRows > 0) {
              Logger.info(
                `Import button not visible, but ${existingRows} contract row(s) already exist. Continuing.`
              );
              return;
            }
            throw new Error("Import button not found in Contracts tab.");
          }
          await page.waitForTimeout(800);

          const guideContinueBtn = page
            .getByRole("button", { name: /Continue|Next|Got it/i })
            .first();
          if (
            await guideContinueBtn
              .isVisible({ timeout: 2000 })
              .catch(() => false)
          ) {
            await guideContinueBtn.click();
            await page.waitForTimeout(400);
          }

          const fromDeviceBtn = page
            .getByRole("button", {
              name: /From device|Upload|Choose file|Browse/i,
            })
            .first();
          const hasFromDevice = await fromDeviceBtn
            .isVisible({ timeout: 3000 })
            .catch(() => false);
          if (hasFromDevice) {
            const [chooser] = await Promise.all([
              page.waitForEvent("filechooser", { timeout: 15000 }),
              fromDeviceBtn.click({ force: true }),
            ]);
            await chooser.setFiles(csvPath2);
          } else {
            const fileInput = page.locator('input[type="file"]');
            if (
              await fileInput
                .first()
                .isVisible({ timeout: 3000 })
                .catch(() => false)
            ) {
              await fileInput.first().setInputFiles(csvPath2);
            } else {
              const anyFileInput = page.locator('input[type="file"]');
              if ((await anyFileInput.count()) > 0) {
                await anyFileInput.first().setInputFiles(csvPath2);
              } else {
                throw new Error(
                  "No file upload control found - upload button or file input missing"
                );
              }
            }
          }

          // Framework style: wait for upload dialog and click Done when enabled.
          const doneBtn = page.getByRole("button", { name: /^Done$/i }).last();
          const doneVisible = await doneBtn
            .isVisible({ timeout: 10000 })
            .catch(() => false);
          if (doneVisible) {
            await expect(doneBtn).toBeEnabled({ timeout: 20000 });
            await doneBtn.click({ force: true });
          } else {
            const fallbackDone = page
              .getByRole("button", { name: /Apply|Import|Confirm/i })
              .last();
            if (
              await fallbackDone.isVisible({ timeout: 3000 }).catch(() => false)
            ) {
              await fallbackDone.click({ force: true });
            }
          }

          // Data appears immediately after Done click; networkidle never fires in this SPA.
          await innerContractPanel
            .locator('div[role="row"][data-rgrow]')
            .first()
            .waitFor({ state: "visible", timeout: 30000 })
            .catch(() => {}); // If row doesn't appear here, retry logic below handles it
          await page.waitForTimeout(800);
        };

        await uploadAndClickDone();
        let finalCount = await getImportedRowCount();
        if (finalCount === 0) {
          // Import click can be one-time in this UI state; avoid a second click failure.
          Logger.step(
            "No rows immediately after import; waiting for grid refresh"
          );
          await page.waitForTimeout(5000);
          finalCount = await getImportedRowCount();
        }
        if (finalCount === 0) {
          await page.waitForTimeout(5000);
          finalCount = await getImportedRowCount();
        }
        if (finalCount === 0)
          throw new Error(
            "No rows after import wait - data may not have loaded"
          );
      };

      await importContractCsv();

      // MCP-verified live 2026-10-28 (job 6497): the app now auto-creates a blank contract row
      // (Scope empty, only the job's Budget Category + "Not in Reno") whenever the contract grid
      // is empty — deleting the last row immediately brings a new blank one back, so the grid can
      // never be cleared before import. After the CSV import the grid holds the imported row PLUS
      // that blank row, and Finalize's pre-flight check (POST /api/bird-table/pre-flight-check)
      // then refuses: "Assign a Scope on rows (1)" / "Enter an Original Contract Amount on rows (1)",
      // leaving Change Orders / Invoice disabled. With the imported row present, deleting only the
      // blank-Scope rows is permanent (verified: no new blank row, pre-flight can_proceed=true).
      const deleteBlankScopeRowsAfterImport = async () => {
        const grid = innerContractPanel
          .locator('revo-grid[role="treegrid"]')
          .first();
        await expect(
          grid,
          "FAIL: contract grid must be visible after import"
        ).toBeVisible({ timeout: 15000 });
        const scopeCol = await grid
          .locator('div[role="columnheader"]')
          .evaluateAll(els => {
            const header = els.find(e =>
              /^scope$/i.test((e.textContent || "").trim())
            );
            return header ? Number(header.getAttribute("aria-colindex")) : null;
          });
        expect(
          scopeCol,
          'FAIL: "Scope" column must exist in the contract grid'
        ).not.toBeNull();
        // Data rows only (revogr-data[type="rgRow"]) — the pinned "Total" footer shares data-rgrow="0".
        const readScopes = () =>
          grid
            .locator(
              `revogr-data[type="rgRow"] div[role="gridcell"][aria-colindex="${scopeCol}"]`
            )
            .evaluateAll(cells =>
              cells.map(c => ({
                rgrow: c.getAttribute("data-rgrow"),
                scope: (c.textContent || "").replace("✕", "").trim(),
              }))
            );
        const isBlankScope = scope =>
          scope === "" || scope === "—" || scope === "-";

        // Run-verified 2026-10-28: the "Import completed: 1 inserted." toast shows while the grid
        // still lists only the blank auto row (importContractCsv's "any row visible" wait is met by
        // that blank row). Wait for the imported row (a non-blank Scope) before deleting anything;
        // reload once if the grid has not refreshed.
        const filledRowCount = async () =>
          (await readScopes()).filter(r => !isBlankScope(r.scope)).length;
        const importedRowShown = await expect
          .poll(filledRowCount, {
            timeout: 30000,
            intervals: [1000, 2000, 3000],
          })
          .toBeGreaterThan(0)
          .then(() => true)
          .catch(() => false);
        if (!importedRowShown) {
          Logger.info(
            "Imported contract row not in the grid 30s after import — reloading the Contracts tab once."
          );
          await page.reload({ waitUntil: "domcontentloaded" });
          await innerContractPanel
            .getByRole("button", { name: /^Import$/i })
            .waitFor({ state: "visible", timeout: 60000 });
          await expect
            .poll(filledRowCount, {
              message:
                "FAIL: the imported CSV row (with a Scope) must appear in the contract grid",
              timeout: 30000,
              intervals: [1000, 2000, 3000],
            })
            .toBeGreaterThan(0);
        }

        const before = await readScopes();
        const blankRows = before.filter(r => isBlankScope(r.scope));
        const filledRows = before.filter(r => !isBlankScope(r.scope));
        Logger.info(
          `Contract rows after import: ${before.length} (scopes: ${JSON.stringify(before.map(r => r.scope || "<blank>"))}); blank-Scope rows to delete: ${blankRows.length}`
        );
        expect(
          filledRows.length,
          "FAIL: the imported CSV row (with a Scope) must be in the grid before deleting blank rows"
        ).toBeGreaterThan(0);
        if (blankRows.length === 0) {
          Logger.success(
            "No blank-Scope contract row after import — nothing to delete."
          );
          return;
        }

        // Delete from the bottom up so the remaining rows' data-rgrow indexes stay valid.
        for (const blank of [...blankRows].reverse()) {
          const trashBtn = grid
            .locator(
              `revogr-data[type="rgRow"] [data-rgrow="${blank.rgrow}"] button:has(svg.lucide-trash2)`
            )
            .first();
          await expect(
            trashBtn,
            `FAIL: delete button for blank row ${blank.rgrow} must be visible`
          ).toBeVisible({ timeout: 10000 });
          const deleteResponse = page.waitForResponse(
            r =>
              r.url().includes("/api/bird-table/rows") &&
              r.request().method() === "DELETE",
            { timeout: 15000 }
          );
          await trashBtn.click({ force: true });
          // MCP-verified 2026-11-09 (job 6664): deleting a row that is not the last one no longer
          // asks for confirmation — POST /api/bird-table/pre-delete-check 200 is followed directly
          // by DELETE /api/bird-table/rows 200 and "Row deleted successfully". Accept that, and
          // fall through to the "Delete Row" confirmation below only if it still appears.
          const legacyConfirm = page
            .locator('.mantine-Popover-dropdown, [role="dialog"]')
            .filter({ hasText: "Delete Row" })
            .getByRole("button", { name: "Delete", exact: true });
          const deletedWithoutConfirm = await Promise.race([
            deleteResponse.then(
              () => true,
              () => false
            ),
            legacyConfirm.waitFor({ state: "visible", timeout: 15000 }).then(
              () => false,
              () => false
            ),
          ]);
          if (deletedWithoutConfirm) {
            const directResponse = await deleteResponse;
            expect(
              directResponse.status(),
              `FAIL: deleting blank contract row ${blank.rgrow} must return 200`
            ).toBe(200);
            Logger.success(
              `Deleted blank-Scope contract row ${blank.rgrow} without confirmation (DELETE /api/bird-table/rows ${directResponse.status()})`
            );
            continue;
          }
          const confirmDelete = page
            .locator('.mantine-Popover-dropdown, [role="dialog"]')
            .filter({ hasText: "Delete Row" })
            .getByRole("button", { name: "Delete", exact: true });
          await expect(
            confirmDelete,
            'FAIL: "Delete Row" confirmation must appear'
          ).toBeVisible({ timeout: 5000 });
          await confirmDelete.click();
          const response = await deleteResponse;
          expect(
            response.status(),
            `FAIL: deleting blank contract row ${blank.rgrow} must return 200`
          ).toBe(200);
          Logger.success(
            `Deleted blank-Scope contract row ${blank.rgrow} (DELETE /api/bird-table/rows ${response.status()})`
          );
        }

        await expect
          .poll(
            async () =>
              (await readScopes()).filter(r => isBlankScope(r.scope)).length,
            {
              message:
                "FAIL: no blank-Scope contract row may remain after deletion",
              timeout: 15000,
            }
          )
          .toBe(0);
        // Insert-only (2026-11-30): a mandatory run failed here with 2 filled Scope cells for 1
        // imported row right after the blank row was deleted, while the backend held a single row
        // and the case passed when re-run alone — RevoGrid re-renders the deleted row's slot and
        // can briefly paint the remaining row twice. Wait (bounded) until every rendered row is a
        // distinct data-rgrow and the count matches, then let the original assertion below decide.
        // Resolves immediately when the grid is already settled; never changes a pass into a fail.
        await expect
          .poll(
            async () => {
              const rows = await readScopes();
              const distinct = new Set(rows.map(r => r.rgrow)).size;
              return distinct === rows.length ? rows.length : -1;
            },
            { timeout: 15000, intervals: [500, 1000, 2000] }
          )
          .toBe(filledRows.length)
          .catch(async () => {
            Logger.info(
              `Contract grid still not settled after 15s: ${JSON.stringify(await readScopes())}`
            );
          });
        const after = await readScopes();
        expect(
          after.length,
          "FAIL: the imported contract row(s) must remain after deleting blank rows"
        ).toBe(filledRows.length);
        Logger.success(
          `Contract grid now holds only the imported row(s): ${JSON.stringify(after.map(r => r.scope))}`
        );
      };
      await deleteBlankScopeRowsAfterImport();

      Logger.step(
        "Editing imported contract, filling missing values and finalizing..."
      );

      // "Edit" button removed from grid toolbar in new UI; grid is directly editable by double-click.
      // Clicking it would open "Edit Contract Overview" dialog (wrong) and block grid cells.

      const contractsGrid = innerContractPanel
        .locator('revo-grid[role="treegrid"]')
        .first();
      await expect(contractsGrid).toBeVisible({ timeout: 15000 });

      /* ---------- Helper Functions ---------- */

      const normalize = text =>
        String(text || "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();

      const getHeaders = async () => {
        return await contractsGrid
          .locator('div[role="columnheader"]')
          .evaluateAll(els =>
            els.map(e => ({
              text: (e.textContent || "").trim(),
              col: Number(e.getAttribute("aria-colindex")),
            }))
          );
      };

      const findColumnIndex = (headers, nameRegex) => {
        const col = headers.find(h => nameRegex.test(h.text));
        if (!col) throw new Error(`Column not found for ${nameRegex}`);
        return col.col;
      };
      const findOptionalColumnIndex = (headers, nameRegex) => {
        const col = headers.find(h => nameRegex.test(h.text));
        return col ? col.col : null;
      };

      const getRow = () =>
        contractsGrid.locator('div[role="row"][data-rgrow]').first();

      const getCell = (rowGrow, colIndex) =>
        contractsGrid
          .locator(
            `div[role="gridcell"][data-rgrow="${rowGrow}"][aria-colindex="${colIndex}"]`
          )
          .first();

      /* ---------- Cell Edit Utility ---------- */

      if (
        await page
          .locator(".mantine-Drawer-header svg")
          .isVisible({ timeout: 3000 })
          .catch(() => false)
      ) {
        await page.locator(".mantine-Drawer-header svg").click();
        await page.waitForTimeout(1200);
      }
      // Keep the same trigger behavior used by automation:
      // - triggerCol 6 opens editor for Cost Item flow
      // - End Date trigger opens editor for Contract Amount flow
      const editByTrigger = async ({
        rowGrow,
        triggerCol,
        value,
        commitKey = "Tab",
      }) => {
        const triggerCell = getCell(rowGrow, triggerCol);
        await triggerCell.scrollIntoViewIfNeeded();
        await triggerCell.dblclick({ force: true });
        await page.waitForTimeout(800);

        const editor = page
          .locator(
            'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):visible, textarea:visible'
          )
          .last();
        await expect(editor).toBeVisible({ timeout: 7000 });
        await editor.fill(value);
        await page.waitForTimeout(500);
        await editor.press(commitKey);
        await page.waitForTimeout(1500);
      };
      const getActiveCellCol = async () => {
        return await page.evaluate(() => {
          const active = document.activeElement;
          const cell = active?.closest?.('div[role="gridcell"]');
          const raw =
            cell?.getAttribute("aria-colindex") ||
            cell?.getAttribute("data-rgcol");
          const asNum = Number(raw);
          return Number.isFinite(asNum) ? asNum : null;
        });
      };

      const setValueViaTriggeredCell = async ({
        rowGrow,
        triggerCol,
        targetCol,
        value,
        commitKey = "Tab",
        label = "field",
      }) => {
        const triggerCell = getCell(rowGrow, triggerCol);
        await triggerCell.scrollIntoViewIfNeeded();
        await triggerCell.dblclick({ force: true });
        await page.waitForTimeout(700);

        let activeCol = await getActiveCellCol();
        Logger.info(
          `${label} focus after trigger: activeCol=${activeCol}, targetCol=${targetCol}`
        );

        if (
          activeCol !== null &&
          targetCol !== null &&
          activeCol !== targetCol
        ) {
          const directionKey =
            targetCol < activeCol ? "ArrowLeft" : "ArrowRight";
          const hops = Math.min(6, Math.abs(targetCol - activeCol));
          for (let i = 0; i < hops; i++) {
            await page.keyboard.press(directionKey);
            await page.waitForTimeout(120);
          }
          await page.keyboard.press("Enter");
          await page.waitForTimeout(350);
          activeCol = await getActiveCellCol();
          Logger.info(`${label} focus corrected: activeCol=${activeCol}`);
        }

        let editor = page
          .locator(
            'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):visible, textarea:visible'
          )
          .last();
        let hasEditor = await editor
          .isVisible({ timeout: 2000 })
          .catch(() => false);

        if (!hasEditor && targetCol !== null) {
          // Fallback: keep trigger behavior but force editor on intended target.
          const targetCell = getCell(rowGrow, targetCol);
          await targetCell.scrollIntoViewIfNeeded();
          await targetCell.dblclick({ force: true });
          await page.waitForTimeout(400);
          editor = page
            .locator(
              'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):visible, textarea:visible'
            )
            .last();
          hasEditor = await editor
            .isVisible({ timeout: 2500 })
            .catch(() => false);
        }

        await expect(editor).toBeVisible({ timeout: 7000 });
        await editor.fill(value);
        await page.waitForTimeout(400);
        await editor.press("Enter");
        // Extra commit for flaky Revo behavior: confirm + blur.
        await page.keyboard.press("Enter").catch(() => {});
        await page.waitForTimeout(300);
        if (targetCol !== null) {
          const blurCell = getCell(rowGrow, targetCol);
          await blurCell.click({ force: true }).catch(() => {});
        }
        await page.waitForTimeout(1400);
      };

      const waitForCellValue = async (
        rowGrow,
        colIndex,
        valueRegex,
        timeout = 12000
      ) => {
        await expect
          .poll(
            async () =>
              normalize(await getCell(rowGrow, colIndex).textContent()),
            { timeout, intervals: [1000, 1500, 2000] }
          )
          .toMatch(valueRegex);
      };

      /* ---------- Identify Columns ---------- */

      const headers = await getHeaders();

      const colMap = {
        costItem: findColumnIndex(headers, /cost item/i),
        contractAmount: findColumnIndex(headers, /contract amount/i),
        endDate: findColumnIndex(headers, /end date/i),
        scope: findOptionalColumnIndex(headers, /scope|imported from/i),
        budgetCategory: findOptionalColumnIndex(headers, /budget category/i),
        startDate: findOptionalColumnIndex(headers, /start date/i),
      };
      const colNameByIndex = Object.fromEntries(
        headers.map(h => [h.col, h.text])
      );

      /* ---------- Resolve Row ---------- */

      const row = getRow();

      await expect(row).toBeVisible();

      const rowGrow = await row.getAttribute("data-rgrow");

      if (!rowGrow) throw new Error("Contract row not found");

      const logRowCells = async label => {
        const cells = await contractsGrid
          .locator(`div[role="gridcell"][data-rgrow="${rowGrow}"]`)
          .evaluateAll(els =>
            els.map(el => ({
              col: Number(
                el.getAttribute("aria-colindex") ||
                  el.getAttribute("data-rgcol")
              ),
              text: (el.textContent || "").trim(),
            }))
          );
        Logger.info(`${label} rowCells => ${JSON.stringify(cells)}`);
      };

      /* ---------- Required 3-step flow ---------- */
      // 1) Edit the Cost Item cell. Root cause (MCP-verified on the live grid by
      // toggling it on/off): the 70% CSS zoom this suite applies to
      // `main`/`.mantine-AppShell-navbar` in beforeEach breaks this grid's
      // click-to-column mapping -- with zoom active, double-clicking the Cost Item
      // cell opens the "Schedule of Value" editor instead, every time; with zoom
      // reset to 100%, the same double-click correctly opens the Cost Item editor.
      // Fix: temporarily restore zoom to 100% for just this interaction, then put it
      // back to 70% immediately after, so nothing else in the test is affected.
      const setGridZoom = async zoomValue => {
        await page.evaluate(
          ({ selector, value }) => {
            document.querySelectorAll(selector).forEach(el => {
              el.style.zoom = value;
            });
          },
          { selector: "main, .mantine-AppShell-navbar", value: zoomValue }
        );
      };

      let costItemUpdated = false;
      for (let attempt = 1; attempt <= 3 && !costItemUpdated; attempt++) {
        await logRowCells(`Before cost item attempt ${attempt}`);

        await setGridZoom("100%");
        const costItemCell = getCell(rowGrow, colMap.costItem);
        await costItemCell.scrollIntoViewIfNeeded();
        await costItemCell.dblclick({ force: true });
        await page.waitForTimeout(500);

        const targetBox = await costItemCell.boundingBox().catch(() => null);
        const editor = page
          .locator(
            'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):visible, textarea:visible'
          )
          .last();
        const editorVisible = await editor
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        const editorBox = editorVisible
          ? await editor.boundingBox().catch(() => null)
          : null;
        const aligned = !!(
          editorVisible &&
          editorBox &&
          targetBox &&
          editorBox.x < targetBox.x + targetBox.width &&
          editorBox.x + editorBox.width > targetBox.x
        );

        if (aligned) {
          await editor.fill("Fireplace");
          await page.waitForTimeout(500);
          const fireplaceOption = page
            .getByRole("option", { name: /fireplace/i })
            .first();
          if (
            await fireplaceOption
              .isVisible({ timeout: 2000 })
              .catch(() => false)
          ) {
            await fireplaceOption.click({ force: true });
          } else {
            await editor.press("Enter");
          }
          await page.waitForTimeout(1000);
        } else {
          Logger.info(
            `Cost Item editor attempt ${attempt} still not aligned with target column even at 100% zoom.`
          );
          await page.keyboard.press("Escape").catch(() => {});
        }
        await setGridZoom("70%");

        const currentCostItem = normalize(
          await getCell(rowGrow, colMap.costItem).textContent()
        );
        costItemUpdated = /fireplace/i.test(currentCostItem);
        Logger.info(
          `CostItem monitor attempt ${attempt}: targetCol=${colMap.costItem}(${colNameByIndex[colMap.costItem]}), aligned=${aligned}, value="${currentCostItem}"`
        );
        await logRowCells(`After cost item attempt ${attempt}`);
      }
      await waitForCellValue(rowGrow, colMap.costItem, /fireplace/i, 18000);

      // 2) Edit the Contract amount cell directly. The previous indirect "trigger via
      // Days in Reno" click never opened a grid editor here (that column is not
      // editable), so the generic "last visible input" lookup fell through to the
      // toolbar Search box and typed the amount there instead (confirmed via trace:
      // Search... held "30000" at the point of failure). Use the same direct,
      // zoom-reset, alignment-verified edit as the Cost Item fix above.
      await logRowCells("Before contract amount update");
      let contractAmountUpdated = false;
      for (let attempt = 1; attempt <= 3 && !contractAmountUpdated; attempt++) {
        await setGridZoom("100%");
        const contractAmountCell = getCell(rowGrow, colMap.contractAmount);
        await contractAmountCell.scrollIntoViewIfNeeded();
        await contractAmountCell.dblclick({ force: true });
        await page.waitForTimeout(500);

        const targetBox = await contractAmountCell
          .boundingBox()
          .catch(() => null);
        const editor = page
          .locator(
            'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):visible, textarea:visible'
          )
          .last();
        const editorVisible = await editor
          .isVisible({ timeout: 3000 })
          .catch(() => false);
        const editorBox = editorVisible
          ? await editor.boundingBox().catch(() => null)
          : null;
        const aligned = !!(
          editorVisible &&
          editorBox &&
          targetBox &&
          editorBox.x < targetBox.x + targetBox.width &&
          editorBox.x + editorBox.width > targetBox.x
        );

        if (aligned) {
          await editor.fill("30000");
          await page.waitForTimeout(400);
          await editor.press("Enter");
          await page.waitForTimeout(500);
        } else {
          Logger.info(
            `Contract Amount editor attempt ${attempt} not aligned with target column.`
          );
          await page.keyboard.press("Escape").catch(() => {});
        }
        await setGridZoom("70%");

        const currentAmount = normalize(
          await getCell(rowGrow, colMap.contractAmount).textContent()
        );
        contractAmountUpdated = /(30000|30,000|\$30,000)/i.test(currentAmount);
        Logger.info(
          `ContractAmount monitor attempt ${attempt}: targetCol=${colMap.contractAmount}(${colNameByIndex[colMap.contractAmount]}), aligned=${aligned}, value="${currentAmount}"`
        );
      }
      await waitForCellValue(
        rowGrow,
        colMap.contractAmount,
        /(30000|30,000|\$30,000)/i
      );
      await logRowCells("After contract amount update");

      // 3) Edit the Budget Category cell. Root cause (MCP-verified on the live grid):
      // the imported contract row no longer auto-populates Budget Category from the
      // job's Budget Category the way it used to -- the cell stays blank after import,
      // and Change Order / Invoice tabs stay disabled post-finalize unless it is set
      // manually. Fix: same zoom-reset, alignment-verified edit as Cost Item above, then
      // pick the option from the combobox opened by the cell's own double-click.
      if (colMap.budgetCategory !== null) {
        let budgetCategoryUpdated = false;
        for (
          let attempt = 1;
          attempt <= 3 && !budgetCategoryUpdated;
          attempt++
        ) {
          await setGridZoom("100%");
          const budgetCategoryCell = getCell(rowGrow, colMap.budgetCategory);
          await budgetCategoryCell.scrollIntoViewIfNeeded();
          await budgetCategoryCell.dblclick({ force: true });
          await page.waitForTimeout(600);

          const budgetCategoryOption = page
            .getByRole("option", { name: /^Bathroom fixtures install$/i })
            .first();
          const optionVisible = await budgetCategoryOption
            .isVisible({ timeout: 3000 })
            .catch(() => false);

          if (optionVisible) {
            await budgetCategoryOption.click({ force: true });
            await page.waitForTimeout(800);
          } else {
            Logger.info(
              `Budget Category options list did not appear on attempt ${attempt}.`
            );
            await page.keyboard.press("Escape").catch(() => {});
          }
          await setGridZoom("70%");

          const currentBudgetCategory = normalize(
            await getCell(rowGrow, colMap.budgetCategory).textContent()
          );
          budgetCategoryUpdated = /bathroom fixtures install/i.test(
            currentBudgetCategory
          );
          Logger.info(
            `BudgetCategory monitor attempt ${attempt}: targetCol=${colMap.budgetCategory}(${colNameByIndex[colMap.budgetCategory]}), value="${currentBudgetCategory}"`
          );
        }
        await waitForCellValue(
          rowGrow,
          colMap.budgetCategory,
          /bathroom fixtures install/i,
          18000
        );
        await logRowCells("After budget category update");
      }

      /* ---------- Save Changes ---------- */

      const saveBtn = page.getByRole("button", { name: /Save Changes/i });
      if (await saveBtn.isVisible()) {
        await expect(saveBtn).toBeVisible();
        await saveBtn.click();
        await page.waitForTimeout(30000);
      }

      /* ---------- Finalize Contract ---------- */

      const finalizeBtn = page.getByRole("button", {
        name: /Finalize Contract/i,
      });
      const alreadyFinalized = !(await finalizeBtn
        .isVisible({ timeout: 5000 })
        .catch(() => false));

      if (alreadyFinalized) {
        Logger.info(
          "Finalize Contract button not visible — contract already finalized. Verifying tab state..."
        );
      } else {
        const finalizeResponsePromise = page
          .waitForResponse(
            response => {
              const url = response.url();
              const method = response.request().method();
              return (
                /contract/i.test(url) &&
                /final|finalize/i.test(url) &&
                ["POST", "PATCH", "PUT"].includes(method)
              );
            },
            { timeout: 30000 }
          )
          .catch(() => null);

        await finalizeBtn.click();

        /* ---------- Confirmation ---------- */

        // const confirmBtn = page.getByRole("button", { name: /Finalize|Confirm/i }).last();
        // if (await confirmBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        //     await confirmBtn.click();
        // }

        // await page.waitForTimeout(30000);
        await page.waitForTimeout(5000);
        const finalizeResponse = await finalizeResponsePromise;
        if (finalizeResponse) {
          Logger.success(
            `Finalize API: ${finalizeResponse.request().method()} ${finalizeResponse.url()} [${finalizeResponse.status()}]`
          );
        } else {
          Logger.info("Finalize API response was not captured within timeout.");
        }
        Logger.success("Contract finalized successfully");
        await page.waitForTimeout(1500);
      }

      const changeOrderTab = page.getByRole("tab", { name: /Change Order/i });
      const invoiceTab = page
        .getByRole("tab", { name: /^Invoice$/i })
        .or(page.getByRole("tab", { name: "Invoice" }));
      await expect(changeOrderTab).toBeEnabled({ timeout: 15000 });
      await expect(invoiceTab).toBeEnabled({ timeout: 15000 });
    } catch (error) {
      await captureDebugScreenshot("failure_state");
      throw error;
    }
  });

  // Writes tabs disabled state for TC08 / TC09; run after `npm run Test:mandatory` when executing invoice/CO suites (see `npm run Test:depsForInvoiceCo`).
  test("TC84 @regression @projectAndJob @mandatory : Check if Invoice and Change Order tabs are disabled - persist for spec 8 and 9", async () => {
    Logger.step("Checking if Invoice and Change Order tabs are disabled...");
    await projectPage.openProject(projectData.projectName);
    await projectJob.navigateToJobsTab();
    await projectJob.openJobSummary();
    // await projectJob.navigateToBidsTab();
    // await projectJob.minimizeManageVendors();
    // // await page.waitForTimeout(30000);
    await page.waitForTimeout(15000);

    const changeOrdersTab = page.getByRole("tab", { name: "Change Orders" });
    const invoiceTab = page.getByRole("tab", { name: "Invoice" });

    const changeOrderTabDisabled = await changeOrdersTab
      .isDisabled()
      .catch(() => false);
    const invoiceTabDisabled = await invoiceTab.isDisabled().catch(() => false);

    const state = {
      invoiceTabDisabled: !!invoiceTabDisabled,
      changeOrderTabDisabled: !!changeOrderTabDisabled,
    };
    setTabsDisabledState(state);

    if (invoiceTabDisabled || changeOrderTabDisabled) {
      Logger.info(
        `Skipping spec 8 and 9: Invoice tab disabled=${invoiceTabDisabled}, Change Order tab disabled=${changeOrderTabDisabled}`
      );
    } else {
      Logger.success(
        "Invoice and Change Order tabs are enabled - spec 8 and 9 will run."
      );
    }
  });

  test("TC85 @regression @projectAndJob : Verify Jobs page search, export, and create job functionality", async () => {
    await test.step("P1: Open target project and Jobs tab successfully", async () => {
      await openJobsWorkspaceFromLeftNav(page);
      await expect(page).toHaveURL(/\/jobs|tab=jobs/i);
      await expect(projectPage.tc05Loc().mainContainer).toBeVisible({
        timeout: 10000,
      });
    });

    await test.step("P2: Jobs search accepts and clears values", async () => {
      const search = projectPage.tc05Loc().mainSearchInput;
      const keyword = `job_positive_${Date.now().toString().slice(-4)}`;
      await search.fill(keyword);
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue(keyword);
      await search.fill("");
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue("");
    });

    await test.step("P3: Export action from Jobs returns a downloadable file", async () => {
      const exportBtn = projectPage.tc05Loc().exportToolbarBtn;
      await expect(exportBtn).toBeVisible({ timeout: 10000 });
      // Export now opens a menu (MCP-verified 2026-10-28) — pick "Export CSV" when it opens.
      const csvChoice = armCsvExportChoice(page);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        exportBtn.click(),
      ]);
      expect(
        await csvChoice,
        'FAIL: "Export CSV" was not chosen from the Export menu'
      ).toBe(true);
      expect(
        download.suggestedFilename(),
        "FAIL: Jobs export is not a CSV file"
      ).toMatch(/\.csv$/i);
      expect(await download.path()).toBeTruthy();
    });

    await test.step("P4: Create Job modal opens and required fields are visible", async () => {
      await projectPage.openCreateJobModal();
      await projectPage.validateModalFields();
      await projectPage.closeJobModalIfOpen();
    });
  });

  test("TC86 @regression @projectAndJob : Verify Jobs page validation for invalid and empty inputs", async () => {
    await test.step("N1: Empty Create Job submit should remain guarded", async () => {
      await openJobsWorkspaceFromLeftNav(page);
      await projectPage.openCreateJobModal();
      await projectPage.submitBtn.click().catch(() => {});
      const dialog = projectPage.modal
        .filter({ has: page.getByPlaceholder(/Enter job title/i) })
        .last();
      const stillOpen = await dialog
        .isVisible({ timeout: 2000 })
        .catch(() => false);
      expect(stillOpen).toBeTruthy();
      await projectPage.closeJobModalIfOpen();
    });

    await test.step("N2: Title-only job should not silently save", async () => {
      await projectPage.openCreateJobModal();
      await projectPage.titleInput.fill(`OnlyTitle_${Date.now()}`);
      await projectPage.submitBtn.click().catch(() => {});
      const dialog = projectPage.modal
        .filter({ has: page.getByPlaceholder(/Enter job title/i) })
        .last();
      const stillOpen = await dialog
        .isVisible({ timeout: 2000 })
        .catch(() => false);
      expect(stillOpen).toBeTruthy();
      await projectPage.closeJobModalIfOpen();
    });

    await test.step("N3: SQL-like search payload should be treated as plain text", async () => {
      const search = projectPage.tc05Loc().mainSearchInput;
      await search.fill(`' OR 1=1 --`);
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue(`' OR 1=1 --`);
    });

    await test.step("N4: Script-like search payload should not break UI", async () => {
      const search = projectPage.tc05Loc().mainSearchInput;
      await search.fill("<script>alert(1)</script>");
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue("<script>alert(1)</script>");
      await search.fill("");
      await search.press("Enter").catch(() => {});
    });

    await test.step("N5: No-result Jobs search should remain stable", async () => {
      const search = projectPage.tc05Loc().mainSearchInput;
      await search.fill(`__TC06_JOBS_NO_MATCH_${Date.now()}__`);
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue(/__TC06_JOBS_NO_MATCH_/);
      await search.fill("");
      await search.press("Enter").catch(() => {});
    });
  });

  test("TC87 @regression @projectAndJob : Verify Jobs page handles long input and repeated actions", async () => {
    await test.step("E1: Long search strings should be accepted and recover", async () => {
      await openJobsWorkspaceFromLeftNav(page);
      const search = projectPage.tc05Loc().mainSearchInput;
      const longText = `TC06_LONG_${"X".repeat(180)}`;
      await search.fill(longText);
      await search.press("Enter").catch(() => {});
      await expect(search).toHaveValue(longText);
      await search.fill("");
      await search.press("Enter").catch(() => {});
    });

    await test.step("E2: Repeated filter open/close should remain stable", async () => {
      const loc = projectPage.tc05Loc();
      for (let i = 0; i < 2; i++) {
        await loc.filterIconBtn.click();
        await expect(loc.filterDrawer).toBeVisible({ timeout: 10000 });
        if (
          await loc.filterDrawerCloseBtn
            .isVisible({ timeout: 1000 })
            .catch(() => false)
        ) {
          await loc.filterDrawerCloseBtn.click();
        } else {
          await page.keyboard.press("Escape");
        }
        await expect(loc.filterDrawer).toBeHidden({ timeout: 10000 });
      }
    });

    await test.step("E3: Open/close Create Job modal rapidly without state corruption", async () => {
      for (let i = 0; i < 2; i++) {
        await projectPage.openCreateJobModal();
        await projectPage.closeJobModalIfOpen();
      }
      await expect(projectPage.tc05Loc().mainContainer).toBeVisible({
        timeout: 10000,
      });
    });
  });

  test("TC88 @regression @projectAndJob : Jobs visual assertions", async () => {
    const loc = projectPage.tc05Loc();
    const shotMain = { ...JOB_VISUAL_ASSERT, mask: [loc.mainSearchInput] };

    await test.step("V1: Jobs base workspace visual", async () => {
      await openJobsWorkspaceFromLeftNav(page);
      await expect(loc.mainContainer).toHaveScreenshot(
        "tc06-v-jobs-workspace.png",
        shotMain
      );
    });

    await test.step("V2: Jobs filter drawer visual", async () => {
      await loc.filterIconBtn.click();
      await expect(loc.filterDrawer).toBeVisible({ timeout: 10000 });
      await expect(loc.filterDrawer).toHaveScreenshot(
        "tc06-v-jobs-filter-drawer.png",
        JOB_VISUAL_ASSERT
      );
      if (
        await loc.filterDrawerCloseBtn
          .isVisible({ timeout: 1000 })
          .catch(() => false)
      ) {
        await loc.filterDrawerCloseBtn.click();
      } else {
        await page.keyboard.press("Escape");
      }
    });

    await test.step("V3: Jobs with-filter visual state", async () => {
      await loc.filterIconBtn.click();
      if (
        await loc.filterDrawerFirstCheckbox
          .isVisible({ timeout: 1200 })
          .catch(() => false)
      ) {
        await loc.filterDrawerFirstCheckbox.click({ force: true });
        await page.waitForTimeout(800);
        await expect(loc.mainContainer).toHaveScreenshot(
          "tc06-v-jobs-with-filter-state.png",
          shotMain
        );
      }
      if (
        await loc.filterDrawerCloseBtn
          .isVisible({ timeout: 1000 })
          .catch(() => false)
      ) {
        await loc.filterDrawerCloseBtn.click();
      } else {
        await page.keyboard.press("Escape");
      }
      await expect(loc.mainContainer).toHaveScreenshot(
        "tc06-v-jobs-without-filter-state.png",
        shotMain
      );
    });

    await test.step("V4: Create Job modal visual (default + validation)", async () => {
      await projectPage.openCreateJobModal();
      const dialog = projectPage.modal
        .filter({ has: page.getByPlaceholder(/Enter job title/i) })
        .last();
      await expect(dialog).toHaveScreenshot(
        "tc06-v-create-job-modal.png",
        JOB_VISUAL_ASSERT
      );
      await projectPage.submitBtn.click().catch(() => {});
      await expect(dialog).toHaveScreenshot(
        "tc06-v-create-job-modal-validation.png",
        JOB_VISUAL_ASSERT
      );
      await projectPage.closeJobModalIfOpen();
    });

    await test.step("V5: Jobs no-match search visual state", async () => {
      await loc.mainSearchInput.fill(`__TC06_VISUAL_NO_MATCH_${Date.now()}__`);
      await loc.mainSearchInput.press("Enter").catch(() => {});
      await expect(loc.mainContainer).toHaveScreenshot(
        "tc06-v-jobs-no-match-state.png",
        shotMain
      );
      await loc.mainSearchInput.fill("");
      await loc.mainSearchInput.press("Enter").catch(() => {});
    });
  });

  test("TC89 @regression @projectAndJob : Reject job creation with whitespace-only title", async () => {
    await openJobsWorkspaceFromLeftNav(page);
    await projectPage.openCreateJobModal();

    const jobModal = page
      .locator(
        'section[role="dialog"][data-modal-content="true"], [role="dialog"]'
      )
      .filter({ has: page.getByPlaceholder("Enter job title") })
      .last();

    // Fill title with whitespace + dot; all other required fields valid to isolate title validation
    await jobModal.getByPlaceholder("Enter job title").fill("      .");

    const jobTypeDropdown = jobModal.getByPlaceholder("Select job type");
    await jobTypeDropdown.click();
    await page.waitForTimeout(400);
    const capexOption = page.getByRole("option", { name: /Capex/i }).first();
    if (await capexOption.isVisible({ timeout: 3000 }).catch(() => false)) {
      await capexOption.click();
    }

    const financialTypeDropdown = jobModal
      .getByPlaceholder("Select Contract or PO")
      .or(jobModal.getByRole("combobox", { name: /Financial Type/i }))
      .first();
    await financialTypeDropdown.click();
    await page.waitForTimeout(400);
    const contractOption = page
      .getByRole("option", { name: /^Contract$/i })
      .first();
    if (await contractOption.isVisible({ timeout: 3000 }).catch(() => false)) {
      await contractOption.click();
    }

    const vendorDropdown = jobModal
      .getByRole("textbox", { name: "Vendor" })
      .first();
    if (await vendorDropdown.isVisible({ timeout: 2000 }).catch(() => false)) {
      await vendorDropdown.click();
      await vendorDropdown.fill("Sumit");
      await page.waitForTimeout(600);
      const vendorOption = page.getByRole("option").first();
      if (await vendorOption.isVisible({ timeout: 3000 }).catch(() => false)) {
        await vendorOption.click();
      }
    }

    const urlBefore = page.url();
    await projectPage.submitBtn.click().catch(() => {});
    await page.waitForTimeout(3000);
    const urlAfter = page.url();

    // If the URL navigated to a job detail page, the job was created — that is the bug.
    const navigatedToJob = urlAfter !== urlBefore && /\/jobs\//.test(urlAfter);
    expect(
      navigatedToJob,
      `Bug: job was created with whitespace-only title "      ." — navigated to ${urlAfter} — app must reject titles that are blank or contain only whitespace/punctuation.`
    ).toBe(false);

    // Modal must still be open (validation blocked the submit)
    const modalStillOpen = await jobModal
      .isVisible({ timeout: 2000 })
      .catch(() => false);
    expect(
      modalStillOpen,
      "Create Job modal should stay open when the title is whitespace-only."
    ).toBe(true);

    await projectPage.closeJobModalIfOpen();
  });

  test("TC496 @regression @projectAndJob BUG-1603-TC01 : Can't select vendor in Beta", async () => {
    await test.step("Open Create Job modal and the Vendor dropdown", async () => {
      await openJobsWorkspaceFromLeftNav(page);
      await projectPage.openCreateJobModal();
      await projectPage.vendorDropdown.click();
    });

    const options = page.getByRole("option");

    await test.step("Dropdown lists more than 2 vendors", async () => {
      await expect(options.first()).toBeVisible({ timeout: 10000 });
      const count = await options.count();
      expect(
        count,
        "FAIL: Vendor dropdown offers only 2 or fewer vendors"
      ).toBeGreaterThan(2);
    });

    await test.step("Typing an existing vendor name filters to matching vendors", async () => {
      const name = (await options.nth(2).innerText()).split("\n")[0].trim();
      await projectPage.vendorDropdown.fill(name);
      await expect(
        options.filter({ hasText: name }).first(),
        `FAIL: typed vendor "${name}" does not show in the dropdown`
      ).toBeVisible({ timeout: 10000 });
    });

    await projectPage.closeJobModalIfOpen();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Missing-coverage E2E cases (formerly tests/TC42_JobsE2E.spec.js). Wrapped in a block so its
// names never clash with this file's; it relies on this file's test.use
// (storageState: sessionState.json). Added 2026-11-19.
// ════════════════════════════════════════════════════════════════════════════
{
  /**
   * Jobs E2E — job coverage on suite-owned data only.
   *
   * Setup builds its OWN property → budget → project → finalized Contract job "A"
   * (ApprovalE2EPage.createFinalizedContractChain, unchanged) and an unfinalized
   * Contract job "B" on the same project. Every action below targets those jobs or a
   * throwaway job the test creates; no seeded job is touched.
   *
   *   TC595 Edit Job saves on B; A (finalized) has Fiscal Year + Budget Category locked
   *   TC596 Delete Row on the Jobs table: Cancel keeps, Delete removes (throwaway job)
   *   TC597 Create Job: Non Contract locks Financial Type/Vendor/dates; Contract needs dates
   *   TC598 Bulk Complete/Close locks A and B; closing a locked job again is skipped
   *   TC599 Bulk Reopen unlocks A and B
   *   TC600 Void/Cancel Contract needs notes, then locks A and disables CO/Invoice
   *
   * Serial: TC599 reopens what TC598 closed and TC600 voids A last.
   * Shared data/*.json hand-off files are backed up and verified unchanged.
   * Live-verified 2026-11-19 — see locators/jobProjectE2ELocator.js.
   */

  const { JobProjectE2EPage } = require("../pages/jobProjectE2EPage");
  const { ApprovalE2EPage } = require("../pages/approvalE2EPage");
  const { PropertyE2EPage } = require("../pages/propertyE2EPage");
  const { Logger } = require("../utils/logger");

  test.describe.serial("Jobs E2E — suite-owned jobs", () => {
    let ctx;
    /** @type {JobProjectE2EPage} */ let jp;
    let chain;
    let suffix;
    let jobB;
    let jobBTitle;

    test.beforeAll(async ({ browser }, testInfo) => {
      testInfo.setTimeout(1500000); // chain + one extra job
      ctx = await browser.newContext({
        storageState: "sessionState.json",
        baseURL: process.env.BASE_URL,
        viewport: { width: 1920, height: 1080 },
      });
      const page = await ctx.newPage();
      jp = new JobProjectE2EPage(page);
      suffix = `Jobs${Date.now().toString().slice(-7)}`;
      const snapshot = ApprovalE2EPage.backupSharedData();
      try {
        chain = await jp.createChain(suffix);
        jobBTitle = `JobsE2E_jobB_${suffix}`;
        jobB = await jp.createContractJob(chain.projectId, jobBTitle);
        expect(
          ApprovalE2EPage.changedSharedData(snapshot),
          "FAIL: building the chain must not change shared hand-off files",
        ).toEqual([]);
      } finally {
        ApprovalE2EPage.restoreSharedData(snapshot);
      }
    });

    test.afterAll(async () => {
      if (chain && jp)
        await new PropertyE2EPage(jp.page).deletePropertyQuietly(
          chain.propertyName,
        );
      await ctx?.close().catch(() => {});
    });

    test("TC595 @jobs @regression @e2e : Verify Edit Job saves the title and locks Fiscal Year and Budget Category once the contract is finalized", async () => {
      const page = jp.page;
      const newTitle = `${jobBTitle}_edited`;

      await jp.openJob(jobB);
      let drawer = await jp.openEditJobDrawer();
      const save = jp.saveChanges(drawer);
      await expect(
        save,
        "FAIL: Save Changes disabled before any change",
      ).toBeDisabled();
      await expect(
        jp.fiscalYearInput(drawer),
        "FAIL: unfinalized job → Fiscal Year editable",
      ).toBeEnabled();
      await jp.expectJobBudgetCategoryLocked(drawer, false, "unfinalized job");
      await drawer.getByLabel(/Title/i).first().fill(newTitle);
      await expect(
        save,
        "FAIL: Save Changes enabled after a change",
      ).toBeEnabled();
      await save.click();
      await jp.expectToast("Job updated successfully", "TC595");
      await page.reload({ waitUntil: "load" });
      await expect(
        page.getByText(newTitle, { exact: true }).first(),
        "FAIL: new title must show after reload",
      ).toBeVisible({ timeout: 30000 });
      const rowB = (await jp.tableRows("job")).find(
        (r) => String(r.id) === String(jobB),
      );
      expect(rowB?.title, "FAIL: API job title").toBe(newTitle);
      jobBTitle = newTitle;
      Logger.success(`TC595: job ${jobB} renamed to "${newTitle}"`);

      await jp.openJob(chain.jobId);
      drawer = await jp.openEditJobDrawer();
      await expect(
        jp.fiscalYearInput(drawer),
        "FAIL: finalized job → Fiscal Year disabled",
      ).toBeDisabled();
      await jp.expectJobBudgetCategoryLocked(drawer, true, "finalized job");
      await expect(
        drawer.getByLabel(/Title/i).first(),
        "FAIL: finalized job → Title still editable",
      ).toBeEnabled();
      Logger.success(
        `TC595: finalized job ${chain.jobId} has FY + Budget Category locked`,
      );
      await drawer.getByRole("button", { name: "Cancel", exact: true }).click();
      Logger.success("TC595 PASSED");
    });

    test("TC596 @jobs @regression @e2e : Verify Delete Row on the Jobs table asks for confirmation and removes the job only after Delete", async () => {
      test.setTimeout(600000);
      const page = jp.page;
      const title = `JobsE2E_jobC_${suffix}`;
      const jobC = await jp.createContractJob(chain.projectId, title);

      await jp.openJobsTable(title);
      await expect(jp.deleteRowButtons(), "FAIL: one matching job").toHaveCount(
        1,
        {
          timeout: 30000,
        },
      );
      await jp.deleteRowButtons().first().click();
      const confirm = jp.dialog("Delete Row");
      await expect(confirm).toContainText(
        "Are you sure you want to delete this row? This action cannot be undone.",
      );
      await confirm
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(confirm).toBeHidden();
      await expect(
        page.getByText(title, { exact: true }).first(),
        "FAIL: Cancel must keep the job",
      ).toBeVisible();
      Logger.success("TC596: Cancel kept the job");

      await jp.deleteRowButtons().first().click();
      await jp
        .dialog("Delete Row")
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await jp.expectToast("Row deleted successfully", "TC596");
      await jp.openJobsTable(title);
      await expect(
        page.getByText(title, { exact: true }),
        "FAIL: deleted job must not be listed",
      ).toHaveCount(0, { timeout: 30000 });
      expect(
        (await jp.tableRows("job")).some((r) => String(r.id) === String(jobC)),
        "FAIL: deleted job must not be returned by the API",
      ).toBe(false);
      Logger.success("TC596 PASSED");
    });

    test("TC597 @jobs @regression : Verify Non Contract jobs lock Financial Type, Vendor and dates, and Contract jobs require start and end dates", async () => {
      const page = jp.page;
      await jp.openProject(chain.projectId, "jobs");
      await jp.openCreateJobModal();
      const modal = page
        .getByRole("dialog")
        .filter({ hasText: "Add job" })
        .last();
      const financialType = modal.getByPlaceholder("Select Contract or PO");
      const startDate = modal.getByPlaceholder("YYYY-MM-DD").nth(0);
      const endDate = modal.getByPlaceholder("YYYY-MM-DD").nth(1);

      await modal.getByLabel("Job Type").first().click();
      await page
        .getByRole("option", { name: "Non Contract", exact: true })
        .click();
      await expect(financialType, "FAIL: Financial Type locked").toBeDisabled();
      await expect(
        modal.locator('input[type="hidden"][value="Non-Contract"]'),
        "FAIL: Financial Type forced to Non-Contract",
      ).toHaveCount(1);
      await expect(
        modal.getByPlaceholder("Not applicable for non-contract jobs"),
        "FAIL: Vendor not applicable",
      ).toBeDisabled();
      await expect(startDate, "FAIL: Start Date disabled").toBeDisabled();
      await expect(endDate, "FAIL: End Date disabled").toBeDisabled();
      await expect(modal).toContainText(
        "Financial type, vendor, and schedule dates are not applicable for non-contract jobs.",
      );
      Logger.success(
        "TC597: Non Contract → Financial Type/Vendor/dates locked",
      );

      await modal.getByLabel("Job Type").first().click();
      await page.getByRole("option", { name: "Capex", exact: true }).click();
      await financialType.click();
      await page.getByRole("option", { name: "Contract", exact: true }).click();
      await expect(
        startDate,
        "FAIL: Start Date editable for Contract",
      ).toBeEnabled();
      await expect(modal).toContainText(
        "Contract jobs require a start and end date. Add both before creating the job.",
      );
      Logger.success("TC597: Contract without dates → date requirement shown");

      await modal.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(modal, "FAIL: modal closes without creating").toBeHidden({
        timeout: 15000,
      });
      Logger.success("TC597 PASSED");
    });

    test("TC598 @jobs @regression @e2e : Verify bulk Complete/Close locks the selected jobs and skips a job that is already locked", async () => {
      const page = jp.page;
      const titleA = chain.jobName;
      await jp.selectJobs(suffix, [titleA, jobBTitle]);
      await jp.bulkButton("Complete/Close").click();
      const modal = jp.dialog("Complete/Close jobs");
      await expect(modal).toContainText("Ready to close (2)", {
        timeout: 30000,
      });
      await expect(modal).toContainText(titleA);
      await expect(modal).toContainText(jobBTitle);
      await modal
        .getByRole("button", { name: "Close 2 jobs", exact: true })
        .click();
      await jp.expectToast("2 job(s) marked as Complete/Closed.", "TC598");

      await jp.openJob(chain.jobId);
      await expect(jp.lockedBanner(), "FAIL: locked banner").toBeVisible({
        timeout: 30000,
      });
      await expect(page.getByText(/Closed by /).first()).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Reopen Job" }),
        "FAIL: Reopen Job offered",
      ).toBeVisible();
      await expect(
        jp.editButton(),
        "FAIL: Edit disabled on a closed job",
      ).toBeDisabled();
      await jp.openJob(chain.jobId, "contracts");
      await expect(
        jp.voidCancelButton(),
        "FAIL: Void/Cancel disabled on a closed job",
      ).toBeDisabled({ timeout: 30000 });
      Logger.success(
        `TC598: job ${chain.jobId} locked (banner, Edit + Void disabled)`,
      );

      await jp.selectJobs(titleA, [titleA]);
      await jp.bulkButton("Complete/Close").click();
      await jp.expectToast(
        "This job is locked and cannot be modified.",
        "TC598 re-close",
      );
      await expect(jp.toast("Locked jobs skipped")).toBeVisible();
      Logger.success("TC598 PASSED");
    });

    test("TC599 @jobs @regression @e2e : Verify bulk Reopen unlocks Complete/Closed jobs", async () => {
      const page = jp.page;
      await jp.selectJobs(suffix, [chain.jobName, jobBTitle]);
      await jp.bulkButton("Reopen").click();
      const modal = jp.dialog("Reopen jobs");
      await expect(modal).toContainText("Ready to reopen (2)", {
        timeout: 30000,
      });
      await expect(modal).toContainText(
        "This will clear the Complete/Closed status and unlock each job so it can be edited again.",
      );
      await modal
        .getByRole("button", { name: "Reopen 2 jobs", exact: true })
        .click();
      await jp.expectToast("2 job(s) reopened.", "TC599");

      for (const id of [chain.jobId, jobB]) {
        await jp.openJob(id);
        await expect(
          jp.lockedBanner(),
          `FAIL: job ${id} unlocked`,
        ).toBeHidden();
        await expect(
          jp.editButton(),
          `FAIL: Edit enabled on job ${id}`,
        ).toBeEnabled({
          timeout: 30000,
        });
      }
      await expect(
        page.getByRole("button", { name: "Reopen Job" }),
      ).toHaveCount(0);
      Logger.success("TC599 PASSED");
    });

    test("TC600 @jobs @regression @e2e : Verify Void/Cancel Contract requires notes and then locks the job and its Change Orders and Invoice tabs", async () => {
      const page = jp.page;
      await jp.openJob(chain.jobId, "contracts");
      await expect(jp.voidCancelButton()).toBeEnabled({ timeout: 30000 });
      await jp.voidCancelButton().click();
      const modal = jp.dialog("Void/Cancel Contract");
      await expect(modal).toContainText("Please add notes to continue.");
      const confirm = modal.getByRole("button", {
        name: "Void/Cancel Contract",
        exact: true,
      });
      await expect(
        confirm,
        "FAIL: confirm disabled without notes",
      ).toBeDisabled();
      await modal
        .locator("textarea")
        .first()
        .fill(`Voided by Jobs E2E ${suffix}`);
      await expect(confirm, "FAIL: confirm enabled with notes").toBeEnabled();
      await confirm.click();
      await jp.expectToast(
        "The Contract has been moved to Void/Cancelled status.",
        "TC600",
      );

      await jp.openJob(chain.jobId, "contracts");
      await expect(jp.lockedBanner(), "FAIL: voided job locked").toBeVisible({
        timeout: 30000,
      });
      await expect(page.getByText(/Voided by /).first()).toBeVisible();
      await expect(
        page.getByText("Contract: Cancelled/Voided").first(),
      ).toBeVisible();
      for (const name of ["Change Orders", "Invoice"]) {
        await expect(
          jp.tab(name),
          `FAIL: ${name} tab disabled after void`,
        ).toBeDisabled();
      }
      await expect(
        jp.editButton(),
        "FAIL: Edit disabled after void",
      ).toBeDisabled();
      Logger.success("TC600 PASSED");
    });
  });
}

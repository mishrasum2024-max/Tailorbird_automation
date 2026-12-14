require("dotenv").config();

const { test, expect } = require("@playwright/test");
const { UnitTrackerPage } = require("../pages/unitTrackerPage");
const { resetActiveFilters } = require("../utils/filterResetHelper");
const { Logger } = require("../utils/logger");
const unitTrackerData = require("../fixture/unitTracker.json");
const { ManageTeamRolesHelper } = require("../pages/manageTeamRolesHelper");

test.use({
  storageState: "sessionState.json",
  video: "retain-on-failure",
  trace: "retain-on-failure",
  screenshot: "only-on-failure",
});

/**
 * Unit Tracker suite — exactly the 6 cases of "unit tracker testcases.xlsx" (Sheet1, rows 3–8),
 * in the same order; each title carries the Excel test case name.
 *
 * MCP-verified 2026-10-26 on beta.tailorbird.com (owner session) — see pages/unitTrackerPage.js.
 * - Property: the Excel's "Test property 2_The westarham" is the app's "Test Property 2_The Westerham".
 * - Left panel: "Unit Tracker" is under "More" when the nav is collapsed into it, otherwise directly
 *   under "Trackers" (depends on window height) — the existing leftPanel helper handles both.
 * - Status case: agreed with the requester — target unit 106 and never apply "Not in Reno" to any
 *   record (it removes the job's scope from the unit and the row can no longer be selected).
 *   Sub records 2 and 3 are asserted "Released"; only record 2 ("june11 FP type practice") is
 *   cycled and ends back on "Released". Record 3 (job 3828, TC18's seed) is never changed: a
 *   job-level update rewrites every scope of the unit on that job, which would end 106's
 *   "In Progress" state.
 * - Filters, views and statuses are saved server-side, so afterEach puts back anything a test
 *   changed (cleanup only, not part of any assertion).
 */
test.describe("Unit Tracker", () => {
  let unitTracker;
  let createdViewName = null;
  let changedRowId = null;

  test.beforeEach(async ({ page }) => {
    unitTracker = new UnitTrackerPage(page);
    createdViewName = null;
    changedRowId = null;
  });

  test.afterEach(async ({ page }) => {
    if (changedRowId)
      await unitTracker
        .restoreRowStatus(changedRowId, unitTrackerData.subRecordExpectedStatus)
        .catch(e => Logger.info(`Cleanup failed: ${e.message}`));
    if (createdViewName)
      await unitTracker
        .deleteViewIfPresent(createdViewName)
        .catch(e => Logger.info(`Cleanup failed: ${e.message}`));
    await resetActiveFilters(page);
  });

  test("TC496 @regression @unitTracker : User should be able to navigate Unit tracker page", async () => {
    await test.step("Go to dashboard and in left panel click on more option and click on Unit tracker", async () => {
      await unitTracker.navigateToUnitTracker();
    });
    await test.step("Assert the URL", async () => {
      await unitTracker.verifyUnitTrackerUrl();
    });
    await test.step(`Select "${unitTrackerData.propertyName}" from Select a property dropdown`, async () => {
      await unitTracker.selectProperty();
    });
    await test.step("Assert breadcrumbs, page not blank, Search/Filter/View/Table/Export enabled, grid has data (logged)", async () => {
      await unitTracker.verifyPageLoaded();
    });
  });

  test("TC497 @regression @unitTracker : Validate Search page is working as expected", async () => {
    await test.step(`Open Unit tracker and select "${unitTrackerData.propertyName}"`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
    });
    await test.step(`Search ${unitTrackerData.unitLabel}: grid has only ${unitTrackerData.unitLabel}`, async () => {
      await unitTracker.searchUnit();
      await unitTracker.verifySearchResult();
    });
    await test.step("Expand button works and shows data", async () => {
      await unitTracker.expandUnit();
    });
    await test.step("Checkbox of the expanded data works", async () => {
      await unitTracker.verifySubRecordCheckbox();
    });
  });

  test("TC498 @regression @unitTracker : Validate filter option", async () => {
    let allRows;
    await test.step(`Open Unit tracker, select "${unitTrackerData.propertyName}" and click Filter`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
      allRows = await unitTracker.fetchAllRowsFromApi();
      await unitTracker.openFilterPanel();
    });
    await test.step("Assert everything appears in the filter", async () => {
      await unitTracker.verifyFilterPanelContents();
    });
    for (const f of unitTrackerData.filter.checkboxFilters) {
      await test.step(`${f.group} = ${f.option}: only matching data is shown`, async () => {
        await unitTracker.applyCheckboxFilter(f.group, f.option);
        await unitTracker.verifyFilterResult(
          `${f.group} = ${f.option}`,
          r => String(r[f.field] ?? "") === f.option,
          allRows
        );
        await unitTracker.resetFilters();
      });
    }
    const d = unitTrackerData.filter.dateFilter;
    await test.step(`${unitTrackerData.filter.dateGroup} ${d.fromText} – ${d.toText}: only matching data is shown`, async () => {
      await unitTracker.applyDateFilter(d.fromText, d.toText);
      await unitTracker.verifyFilterResult(
        `${unitTrackerData.filter.dateGroup} ${d.fromIso}..${d.toIso}`,
        r => !!r[d.field] && r[d.field] >= d.fromIso && r[d.field] <= d.toIso,
        allRows
      );
      await unitTracker.resetFilters();
    });
  });

  test("TC499 @regression @unitTracker : Validate create a view option is working fine", async () => {
    const viewName = `${unitTrackerData.view.namePrefix}${Date.now()}`;
    await test.step(`Open Unit tracker and select "${unitTrackerData.propertyName}"`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
    });
    await test.step("Create a new view", async () => {
      createdViewName = viewName;
      await unitTracker.createView(viewName);
    });
    await test.step("Reset to default view", async () => {
      await unitTracker.resetToDefaultView(viewName);
    });
    await test.step("Switch back to the newly created view", async () => {
      await unitTracker.switchToView(viewName);
    });
  });

  test("TC500 @regression @unitTracker : Validate Export option", async () => {
    let csv;
    await test.step(`Open Unit tracker and select "${unitTrackerData.propertyName}"`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
    });
    await test.step("Click Export: a csv file is exported", async () => {
      csv = await unitTracker.exportCsv();
    });
    await test.step("The csv has the same data as the grid", async () => {
      await unitTracker.verifyCsvMatchesGrid(csv);
    });
  });

  test("TC501 @regression @unitTracker : Validate user can change status of any unit records", async () => {
    // Verified 2026-11-11 (API, property 5759): all 62 unit rows of job #3906 ("june11 FP type
    // practice", also the FEAT-1278 vendor pay-app seed job) were "In Progress" — a job-wide change
    // TC501 never makes (it only cycles record 2 under unit 106 and ends it on "Released"). That
    // left this test's own record failing the "Released" precondition. Put ONLY that row back to
    // its documented starting status first (same single-row API restoreRowStatus uses in afterEach).
    await test.step(`Precondition: "${unitTrackerData.subRecordToUpdate}" under ${unitTrackerData.unitLabel} starts as "${unitTrackerData.subRecordExpectedStatus}"`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
      const apiRows = await unitTracker.fetchAllRowsFromApi();
      const unitRow = apiRows.find(
        r =>
          String(r.hierarchy_label) === unitTrackerData.unitLabel &&
          r.__treeRowKind === "unit"
      );
      expect(
        unitRow,
        `FAIL: Unit ${unitTrackerData.unitLabel} not returned by the API`
      ).toBeTruthy();
      const ownedRow = apiRows.find(
        r =>
          r.parentId === unitRow.id &&
          r.hierarchy_label === unitTrackerData.subRecordToUpdate
      );
      expect(
        ownedRow,
        `FAIL: "${unitTrackerData.subRecordToUpdate}" not under ${unitTrackerData.unitLabel}`
      ).toBeTruthy();
      if (ownedRow.status !== unitTrackerData.subRecordExpectedStatus) {
        Logger.info(
          `"${unitTrackerData.subRecordToUpdate}" was "${ownedRow.status}" — restoring it to "${unitTrackerData.subRecordExpectedStatus}"`
        );
        await unitTracker.restoreRowStatus(
          ownedRow.id,
          unitTrackerData.subRecordExpectedStatus
        );
        expect(
          await unitTracker.apiRowStatus(ownedRow.id),
          `FAIL: could not restore "${unitTrackerData.subRecordToUpdate}" to "${unitTrackerData.subRecordExpectedStatus}"`
        ).toBe(unitTrackerData.subRecordExpectedStatus);
      }
      // 2026-12-09 (user-directed, MCP-verified on property 5759): unit 106's status is the FEAT-1407
      // roll-up of its job rows (it went "In Progress" → "Released" once both jobs were Released), and
      // "Automation Job, please don't delete it" is TC18 TC284's record, which TC284 moves between
      // "In Progress" and "Completed". So the unit and its sub records may be in ANY Unit Tracker
      // status — the status checks below accept every one of statusOptions (only this test's own
      // record above is put back to its starting status, because this test cycles it).
      unitTracker.acceptedStatuses = [...unitTrackerData.statusOptions];
      Logger.info(
        `${unitTrackerData.unitLabel} and its sub records: any of ${unitTracker.acceptedStatuses.join(" / ")} is accepted`
      );
    });
    let children;
    await test.step(`Open Unit tracker, select "${unitTrackerData.propertyName}" and click on ${unitTrackerData.unitLabel}`, async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
      await unitTracker.searchUnit();
      await unitTracker.clickUnitRecord();
    });
    await test.step(`Assert and log the status of ${unitTrackerData.unitLabel} is "${unitTrackerData.unitExpectedStatus}"`, async () => {
      await unitTracker.verifyUnitStatus(
        unitTrackerData.unitLabel,
        unitTrackerData.unitExpectedStatus
      );
    });
    await test.step(`Expand ${unitTrackerData.unitLabel}: sub records 2 and 3 are "${unitTrackerData.subRecordExpectedStatus}"`, async () => {
      ({ children } = await unitTracker.expandUnit());
      const asserted = unitTrackerData.subRecordsToAssert.map(label => {
        const child = children.find(c => c.label === label);
        expect(
          child,
          `FAIL: Sub record "${label}" not under ${unitTrackerData.unitLabel}`
        ).toBeTruthy();
        return child;
      });
      await unitTracker.verifySubRecordsStatus(
        asserted,
        unitTrackerData.subRecordExpectedStatus
      );
    });
    const subRow = () =>
      children.find(c => c.label === unitTrackerData.subRecordToUpdate);
    for (const status of unitTrackerData.statusesToApply) {
      await test.step(`Change "${unitTrackerData.subRecordToUpdate}" to "${status}" (5 options available)`, async () => {
        expect(
          subRow(),
          `FAIL: Sub record "${unitTrackerData.subRecordToUpdate}" not under ${unitTrackerData.unitLabel}`
        ).toBeTruthy();
        changedRowId = subRow().id;
        await unitTracker.updateSubRecordStatus(subRow(), status);
      });
    }
  });
});

/**
 * Move-In / Move-Out dates — TC564–TC567 (MCP-verified 2026-11-16, headed MCP browser, owner session).
 *
 * - Unit Tracker: "Move-In Date" / "Move-Out Date" are editable on unit rows only (date picker,
 *   PUT /api/bird-table/cells), shown MM/DD/YYYY, "—" when empty; Move-In must be on or after
 *   Move-Out (400 + toast); a filled cell has a clear (✕) button. See pages/unitTrackerPage.js.
 * - Contract page → Units tab has NO Move-In / Move-Out field (not in its grid, Columns settings or
 *   its ui-contract-units API). Every case therefore also asserts, for each job of the unit, that the
 *   Contract Units tab shows the unit with the same FP Type / Unit Type / Status / Start-End dates as
 *   the Unit Tracker, and that its contract data is identical before and after the date changes.
 * - Target: unit 101 of Test Property 2_The Westerham (no dates; not TC501's unit 106 nor the units
 *   105/107 that already carry dates). Days are picked in the month the date picker opens on (the
 *   current month), so the cases do not depend on a calendar date.
 * - Dates are saved server-side: a precondition empties them and afterEach empties them again.
 */
test.describe("Unit Tracker — Move-In / Move-Out dates", () => {
  const md = unitTrackerData.moveDates;
  // Added 2026-11-19 (insert-only): TC564–TC567 all edit and empty the SAME unit (101). Under the
  // CI regression run (--workers=4 --fully-parallel) they ran concurrently, so one test's
  // precondition/afterEach emptied 101's dates while another was mid-test; the grid re-reads the
  // row after every save (GET /api/bird-table/rows?row_id=…), so the cell flipped to "—"
  // (MCP-verified headed). "default" mode keeps these tests in one worker, in order, without
  // skipping the rest when one fails.
  test.describe.configure({ mode: "default" });
  let unitTracker;
  let unitId = null;

  test.beforeEach(async ({ page }) => {
    unitTracker = new UnitTrackerPage(page);
    unitId = null;
  });

  test.afterEach(async ({ page }) => {
    if (unitId)
      await unitTracker
        .restoreMoveDates(unitId)
        .catch(e => Logger.info(`Cleanup failed: ${e.message}`));
    await resetActiveFilters(page).catch(e =>
      Logger.info(`Cleanup failed: ${e.message}`)
    );
  });

  /** Opens the tracker, empties leftover dates of the unit and records the baseline of both pages. */
  async function precondition() {
    await unitTracker.navigateToUnitTracker();
    await unitTracker.selectProperty();
    let { unit, jobs } = await unitTracker.moveDateRows(md.unitLabel);
    unitId = unit.id;
    expect(
      jobs.length,
      `FAIL: Unit ${md.unitLabel} has no job to check on the Contract page`
    ).toBeGreaterThan(0);
    if (unit[md.moveInField] || unit[md.moveOutField]) {
      Logger.info(
        `Unit ${md.unitLabel} had leftover dates — emptying them first`
      );
      await unitTracker.restoreMoveDates(unitId);
      ({ unit, jobs } = await unitTracker.moveDateRows(md.unitLabel));
    }
    expect(
      [unit[md.moveInField], unit[md.moveOutField]],
      `FAIL: Unit ${md.unitLabel} must start without Move-In / Move-Out dates`
    ).toEqual([null, null]);
    const contractBefore = await unitTracker.contractUnitSnapshot(
      jobs,
      md.unitLabel
    );
    return { unit, jobs, contractBefore };
  }

  /** Contract → Units tab of every job: same unit data as the tracker, contract data unchanged. */
  async function verifyContractPage(baseline) {
    const { unit, jobs } = await unitTracker.moveDateRows(md.unitLabel);
    expect(unit.status, "FAIL: Date changes altered the unit status").toBe(
      baseline.unit.status
    );
    expect(
      unit.days_in_reno,
      "FAIL: Date changes altered Days in renovation"
    ).toBe(baseline.unit.days_in_reno);
    for (const job of jobs)
      await unitTracker.verifyContractUnitMatchesTracker(
        unit,
        job,
        md.unitLabel
      );
    expect(
      await unitTracker.contractUnitSnapshot(jobs, md.unitLabel),
      "FAIL: Contract Units data changed after editing Move-In / Move-Out"
    ).toEqual(baseline.contractBefore);
    Logger.success(
      "Contract Units data is unchanged and consistent with the Unit Tracker"
    );
  }

  test("TC564 @regression @unitTracker : Validate Move-Out and Move-In dates can be set on a unit and are reflected in Unit Tracker and Contract Units tab", async () => {
    let baseline, moveOut, moveIn;
    await test.step(`Precondition: unit ${md.unitLabel} has no dates; contract baseline recorded`, async () => {
      baseline = await precondition();
    });
    await test.step(`Contract page → Units tab: unit ${md.unitLabel} matches the Unit Tracker (before)`, async () => {
      for (const job of baseline.jobs)
        await unitTracker.verifyContractUnitMatchesTracker(
          baseline.unit,
          job,
          md.unitLabel
        );
    });
    await test.step(`Unit Tracker: search ${md.unitLabel}; both date columns show "${md.emptyCell}"`, async () => {
      await unitTracker.openUnitInTracker(md.unitLabel);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: null,
      });
    });
    await test.step(`Job rows of ${md.unitLabel} show Move-In / Move-Out read-only`, async () => {
      await unitTracker.verifyJobRowsMoveDatesReadOnly(md.unitLabel);
    });
    await test.step(`Set "${md.moveOutColumn}" (day ${md.moveOutDay}): API 200; cell, grid data and API show it`, async () => {
      moveOut = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveOutColumn,
        md.moveOutDay
      );
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: moveOut.iso,
      });
    });
    await test.step(`Set "${md.moveInColumn}" (day ${md.moveInDay}, after Move-Out): API 200; both dates shown`, async () => {
      moveIn = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveInColumn,
        md.moveInDay
      );
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step("Reload the Unit Tracker: both dates persisted", async () => {
      await unitTracker.openUnitInTracker(md.unitLabel);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step("Contract page → Units tab: unit data consistent and unchanged (after)", async () => {
      await verifyContractPage(baseline);
    });
  });

  test("TC565 @regression @unitTracker : Validate Move-In date earlier than Move-Out date is rejected and the same day is accepted", async () => {
    let baseline, moveOut, moveIn;
    await test.step(`Precondition: unit ${md.unitLabel} has no dates; contract baseline recorded`, async () => {
      baseline = await precondition();
      await unitTracker.searchUnitContaining(md.unitLabel);
    });
    await test.step(`Set "${md.moveOutColumn}" (day ${md.moveInDay})`, async () => {
      moveOut = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveOutColumn,
        md.moveInDay
      );
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: moveOut.iso,
      });
    });
    await test.step(`Set "${md.moveInColumn}" before Move-Out (day ${md.invalidMoveInDay}): 400 "${md.invalidOrderMessage}" + toast`, async () => {
      const rejected = await unitTracker.pickMoveDate(
        md.unitLabel,
        md.moveInColumn,
        md.invalidMoveInDay
      );
      await unitTracker.verifyMoveDateRejected(rejected, unitId);
      await unitTracker.closeCellEditor();
    });
    await test.step(`"${md.moveInColumn}" was not saved: cell, grid data and API still empty; Move-Out unchanged`, async () => {
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: moveOut.iso,
      });
    });
    await test.step(`Set "${md.moveInColumn}" on the same day as Move-Out: accepted (on or after)`, async () => {
      moveIn = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveInColumn,
        md.moveInDay
      );
      expect(
        moveIn.iso,
        "FAIL: Move-In must equal Move-Out for the boundary check"
      ).toBe(moveOut.iso);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step("Reload the Unit Tracker: only the valid dates persisted", async () => {
      await unitTracker.openUnitInTracker(md.unitLabel);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step("Contract page → Units tab: unit data consistent and unchanged", async () => {
      await verifyContractPage(baseline);
    });
  });

  test("TC566 @regression @unitTracker : Validate Move-Out and Move-In dates can be cleared with the clear button", async () => {
    let baseline, moveOut, moveIn;
    await test.step(`Precondition: unit ${md.unitLabel} has no dates; contract baseline recorded`, async () => {
      baseline = await precondition();
      await unitTracker.searchUnitContaining(md.unitLabel);
    });
    await test.step(`Set "${md.moveOutColumn}" (day ${md.moveOutDay}) and "${md.moveInColumn}" (day ${md.moveInDay})`, async () => {
      moveOut = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveOutColumn,
        md.moveOutDay
      );
      moveIn = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveInColumn,
        md.moveInDay
      );
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step(`Clear "${md.moveOutColumn}" while Move-In is set: API 200 with empty value; Move-In kept`, async () => {
      await unitTracker.clearMoveDate(md.unitLabel, unitId, md.moveOutColumn);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: null,
      });
    });
    await test.step(`Clear "${md.moveInColumn}": API 200 with empty value; both cells "${md.emptyCell}"`, async () => {
      await unitTracker.clearMoveDate(md.unitLabel, unitId, md.moveInColumn);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: null,
      });
    });
    await test.step("Reload the Unit Tracker: both dates stay empty", async () => {
      await unitTracker.openUnitInTracker(md.unitLabel);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: null,
        moveOut: null,
      });
    });
    await test.step("Contract page → Units tab: unit data consistent and unchanged", async () => {
      await verifyContractPage(baseline);
    });
  });

  test("TC567 @regression @unitTracker : Validate Move-In and Move-Out dates in search result and exported CSV", async () => {
    let baseline, moveOut, moveIn, csv;
    await test.step(`Precondition: unit ${md.unitLabel} has no dates; contract baseline recorded`, async () => {
      baseline = await precondition();
      await unitTracker.searchUnitContaining(md.unitLabel);
    });
    await test.step(`Set "${md.moveOutColumn}" (day ${md.moveOutDay}) and "${md.moveInColumn}" (day ${md.moveInDay})`, async () => {
      moveOut = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveOutColumn,
        md.moveOutDay
      );
      moveIn = await unitTracker.setMoveDate(
        md.unitLabel,
        unitId,
        md.moveInColumn,
        md.moveInDay
      );
    });
    await test.step(`Reload and search ${md.unitLabel}: the search result shows both dates`, async () => {
      await unitTracker.openUnitInTracker(md.unitLabel);
      await unitTracker.verifyMoveDates(md.unitLabel, unitId, {
        moveIn: moveIn.iso,
        moveOut: moveOut.iso,
      });
    });
    await test.step("Reload without search and Export: a csv file is exported", async () => {
      await unitTracker.navigateToUnitTracker();
      await unitTracker.selectProperty();
      await unitTracker.waitForAllRowsLoaded();
      csv = await unitTracker.exportCsv();
    });
    await test.step(`CSV has "${md.moveInColumn}" / "${md.moveOutColumn}" and unit ${md.unitLabel} carries the new dates`, async () => {
      const [header, ...rows] = UnitTrackerPage.parseCsv(csv);
      const inCol = header.indexOf(md.moveInColumn);
      const outCol = header.indexOf(md.moveOutColumn);
      expect(
        inCol,
        `FAIL: CSV has no "${md.moveInColumn}" column`
      ).toBeGreaterThanOrEqual(0);
      expect(
        outCol,
        `FAIL: CSV has no "${md.moveOutColumn}" column`
      ).toBeGreaterThanOrEqual(0);
      const unitRows = rows.filter(r => r[0] === md.unitLabel);
      expect(
        unitRows.length,
        `FAIL: CSV must have exactly one row for unit ${md.unitLabel}`
      ).toBe(1);
      expect(
        unitRows[0][inCol],
        `FAIL: CSV "${md.moveInColumn}" of ${md.unitLabel} is wrong`
      ).toBe(moveIn.display);
      expect(
        unitRows[0][outCol],
        `FAIL: CSV "${md.moveOutColumn}" of ${md.unitLabel} is wrong`
      ).toBe(moveOut.display);
      Logger.success(
        `CSV unit ${md.unitLabel}: Move-In ${moveIn.display}, Move-Out ${moveOut.display}`
      );
    });
    await test.step("CSV Move-In / Move-Out of every unit match the API (MM/DD/YYYY, empty when not set)", async () => {
      const [header, ...rows] = UnitTrackerPage.parseCsv(csv);
      const inCol = header.indexOf(md.moveInColumn);
      const outCol = header.indexOf(md.moveOutColumn);
      const asCsv = v =>
        v ? UnitTrackerPage.displayDate(UnitTrackerPage.isoDay(v)) : "";
      const apiUnits = (await unitTracker.fetchAllRowsFromApi()).filter(
        r => r.__treeRowKind === "unit"
      );
      const csvByLabel = new Map(rows.map(r => [r[0], r]));
      const mismatches = [];
      for (const u of apiUnits) {
        const r = csvByLabel.get(String(u.hierarchy_label));
        if (!r) mismatches.push(`unit ${u.hierarchy_label} missing in CSV`);
        else if (
          r[inCol] !== asCsv(u[md.moveInField]) ||
          r[outCol] !== asCsv(u[md.moveOutField])
        )
          mismatches.push(
            `unit ${u.hierarchy_label}: csv ${r[inCol]}/${r[outCol]} api ${asCsv(u[md.moveInField])}/${asCsv(u[md.moveOutField])}`
          );
      }
      expect(
        mismatches.slice(0, 20),
        "FAIL: CSV move dates differ from the API"
      ).toEqual([]);
      Logger.success(
        `CSV move dates match the API for ${apiUnits.length} units`
      );
    });
    await test.step("Contract page → Units tab: unit data consistent and unchanged", async () => {
      await verifyContractPage(baseline);
    });
  });
});

/**
 * Manage Organization → Roles → Add role: permission catalogue — TC568 (MCP-verified 2026-11-16).
 * The live "Create role" drawer is captured as JSON (component → permissions with description and
 * control type) and compared with fixture/rolePermissionsBaseline.json, so any added / removed /
 * renamed / re-described / re-typed / re-ordered permission fails the run with a readable diff
 * (attached as role-permissions-diff.txt; the live JSON is attached as role-permissions-live.json).
 * Accept an intended change with UPDATE_ROLE_PERMISSIONS_BASELINE=1. Nothing is created: the drawer
 * is cancelled and the test asserts no write API call was made.
 */
test.describe("Manage Organization — Create role permissions", () => {
  test("TC568 @regression @manageTeam @roles : Validate Create role permission components and types match the baseline JSON", async ({
    page,
  }, testInfo) => {
    const roles = new ManageTeamRolesHelper(page);
    const writeCalls = [];
    const trackWrites = request => {
      if (request.url().includes("/api/") && request.method() !== "GET")
        writeCalls.push(`${request.method()} ${request.url()}`);
    };
    let live;
    await test.step("Dashboard → user menu → Manage Organization → Roles tab", async () => {
      await roles.landOrganizationWorkspaceViaMenu(process.env.DASHBOARD_URL);
      await roles.openRolesTab();
    });
    await test.step('Click "Add role": the "Create role" drawer opens with Name, Description and Permissions', async () => {
      page.on("request", trackWrites);
      await roles.openCreateRoleDrawer();
      await roles.verifyCreateRoleFormFields();
    });
    await test.step("Expand every component: log and assert each permission and its type (unchecked, enabled, toggles)", async () => {
      live = await roles.captureRolePermissions();
    });
    await test.step("Compare the live permissions JSON with fixture/rolePermissionsBaseline.json", async () => {
      await roles.compareRolePermissionsWithBaseline(live, testInfo);
    });
    await test.step("Cancel: drawer closes and no role is created", async () => {
      await roles.cancelCreateRole(writeCalls);
      page.off("request", trackWrites);
    });
  });
});

/**
 * FEAT-1407 Support Multiple Active Jobs per Unit — each job on its own + unit row roll-up (TC628, TC629, TC633, TC634).
 * Added 2026-12-07 (insert-only). MCP-verified live 2026-12-07 (owner session, Test Property 2_The Westerham):
 * - Jobs A/B/C are the permanent jobs "MultiActiveJob A/B/C - automation, dont delete" (re-created
 *   2026-12-08 after the daily cleanup deleted the earlier ones). No job id is stored: beforeAll opens
 *   each job by its title through the left panel → Jobs (Contracts & POs) and reads the id from its URL.
 *   No other suite changes them, and each test uses its own clean units (fixture/multiActiveJobsPerUnit.json),
 *   put back to "Not in Reno" on both jobs before and after the test. TC501's unit 106 is never touched.
 * - Units are released through the job's Units tab (UnitInteriorPage.releaseUnitsIntoJob); statuses are
 *   changed with Unit Tracker → Update Status on the job row (a job-level update sets every scope of
 *   the unit on that job), the same PUT /api/bird-table/cells/batch TC501 checks.
 * - Unit row status rule: In Progress > Released > Completed > Not in Reno across the unit's jobs.
 * - Job rows are matched by their id "job-<jobId>-u<unitId>", never by title.
 * - TC633/TC634 are read-only: one all-rows read of the property, checked against the ticket's roll-up
 *   rules. API-checked 2026-12-07: 62 of 112 Westerham units are in two or more active jobs; every
 *   job-row invoice amount is $0 (so the invoice sum is checked, but on $0 data); only units 105–107
 *   have job rows with Reno Start/End dates, and their unit rows show none (TC634 is red until the
 *   date roll-up ships — same convention as TC19's agreed-red case, no test.fail). The unit row has no
 *   Available Date in the API or the grid source, so the "Available date follows the latest end" rule
 *   cannot be read and is not checked.
 */
const { UnitInteriorPage: Feat1407UnitInteriorPage } = require("../pages/unitInteriorPage");
const feat1407 = require("../fixture/multiActiveJobsPerUnit.json");

test.describe("Unit Tracker — FEAT-1407 multiple active jobs per unit", () => {
  // Job ids, read at run time in beforeAll (never stored) — same as TC39_FEAT1407.
  let A;
  let B;
  let C;

  test.beforeAll(async ({ browser }) => {
    // 3 jobs opened through the UI on slow beta (60–80s waits each).
    test.setTimeout(600000);
    const ctx = await browser.newContext({ storageState: "sessionState.json", viewport: { width: 1920, height: 1080 } });
    try {
      const ui = new Feat1407UnitInteriorPage(await ctx.newPage());
      A = await ui.openJobByTitle(feat1407.jobA.title);
      B = await ui.openJobByTitle(feat1407.jobB.title);
      C = await ui.openJobByTitle(feat1407.jobC.title);
    } finally {
      await ctx.close();
    }
    expect(new Set([A, B, C]).size, "FAIL: Jobs A, B and C must be three different jobs").toBe(3);
    // Unit Tracker search also matches job IDs, so no test unit or search text may be part of one.
    const inIds = Object.values(feat1407.units).flat().filter(u => [A, B, C].some(id => String(id).includes(u)));
    expect(inIds, `FAIL: unit numbers/searches ${inIds.join(", ")} are part of a job ID (#${A}, #${B}, #${C}) — pick other units`).toEqual([]);
    Logger.info(`[FEAT-1407] Job A #${A}, Job B #${B}, Job C #${C}`);
  });

  /** The status the unit row must show for the given statuses (ticket rule). */
  const expectedUnitStatus = statuses =>
    feat1407.statusPriority.find(s => statuses.includes(s)) || feat1407.notInReno;

  /** Puts the unit back to "Not in Reno" on Jobs A and B (precondition + cleanup). */
  async function resetUnit(tracker, label) {
    await tracker.usePropertyOfJob(A);
    return tracker.resetUnitOnJobsToNotInReno(label, [A, B], feat1407.notInReno);
  }

  /** Cleanup that never hides a failure: logged as an error and added to the HTML report. */
  async function cleanup(tracker, label, tag) {
    await resetUnit(tracker, label).catch(e => {
      const note = `[${tag}] Cleanup of unit ${label} failed — it may still be released: ${String(e.message).split("\n")[0]}`;
      Logger.error(note);
      test.info().annotations.push({ type: "warning", description: note });
    });
  }

  /** The expanded job row of `jobId` under one unit (by id, never by title). */
  const jobRowOf = (children, jobId, unitId) => children.find(c => c.id === `job-${jobId}-u${unitId}`);

  /** Releases the unit into Jobs A and B, then opens it in the Unit Tracker and expands it. */
  async function releaseIntoBothAndOpen(ui, tracker, label, unitId, tag) {
    for (const job of [A, B]) {
      await ui.releaseUnitsIntoJob(job, [label], label, feat1407.releaseErrorToast);
      const s = await ui.contractUnitStateFromApi(job, unitId);
      expect(
        s.statuses.length > 0 && s.statuses.every(x => x === feat1407.released),
        `FAIL: ${label} must be Released in Job #${job}, got ${s.statuses}`
      ).toBe(true);
    }
    Logger.success(`[${tag}] ${label} Released in Jobs #${A} and #${B}`);
    return tracker.openUnitInTrackerAndExpand(feat1407.propertyName, label);
  }

  test("TC628 @regression @unitTracker : FEAT-1407 Changing Job B's status never changes Job A for the same unit, and the unit row follows In Progress > Released > Completed", async ({
    page,
  }) => {
    test.setTimeout(600000);
    const ui = new Feat1407UnitInteriorPage(page);
    const tracker = new UnitTrackerPage(page);
    const u = feat1407.units.tc628;
    try {
      let unitId;
      let rowA;
      let rowB;
      let aBefore;
      await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
        unitId = await resetUnit(tracker, u);
      });
      await test.step(`Release ${u} into Job A and Job B → one unit row with two Released job rows`, async () => {
        const { unit, children } = await releaseIntoBothAndOpen(ui, tracker, u, unitId, "TC628");
        rowA = jobRowOf(children, A, unitId);
        rowB = jobRowOf(children, B, unitId);
        expect(rowA, `FAIL: Job #${A} row missing under ${u}`).toBeTruthy();
        expect(rowB, `FAIL: Job #${B} row missing under ${u}`).toBeTruthy();
        expect(unit.status, "FAIL: unit row must be Released").toBe(feat1407.released);
        const snap = await tracker.multiJobUnitSnapshot(u);
        expect(snap.unitRows.length, `FAIL: ${u} must have exactly one unit row`).toBe(1);
        aBefore = snap.jobRow(A);
        Logger.info(`[TC628] Job #${A} row before: ${aBefore.status}, start ${aBefore.contract_reno_start}, end ${aBefore.contract_reno_end}`);
      });
      for (const [status, step] of [
        [feat1407.completed, "Completed → unit row stays Released (Released > Completed)"],
        [feat1407.inProgress, "In Progress → unit row becomes In Progress (In Progress > Released)"],
      ]) {
        await test.step(`Set Job B to ${step}; Job A's status and dates do not change`, async () => {
          rowB = await tracker.updateJobRowStatusWithRecovery(feat1407.propertyName, u, rowB, status);
          const snap = await tracker.multiJobUnitSnapshot(u);
          const a = snap.jobRow(A);
          expect(a.status, "FAIL: Job B's change altered Job A's status").toBe(aBefore.status);
          expect(a.contract_reno_start, "FAIL: Job B's change altered Job A's start date").toBe(aBefore.contract_reno_start);
          expect(a.contract_reno_end, "FAIL: Job B's change altered Job A's end date").toBe(aBefore.contract_reno_end);
          const aContract = await ui.contractUnitStateFromApi(A, unitId);
          expect(aContract.statuses.every(s => s === feat1407.released), `FAIL: Job A's scopes changed (${aContract.statuses})`).toBe(true);
          expect(snap.jobRow(B).status, `FAIL: Job B row must be ${status}`).toBe(status);
          const expected = expectedUnitStatus([a.status, snap.jobRow(B).status]);
          expect(snap.unit.status, `FAIL: unit row must be "${expected}" for job rows ${a.status} / ${status}`).toBe(expected);
          await tracker.expectVisibleStatus(u, expected, feat1407.statusColumn);
          Logger.success(`[TC628] Job B ${status}: Job A unchanged (${a.status}), unit row ${snap.unit.status}`);
        });
      }
      await test.step(`Tie: set Job A to In Progress too → unit row In Progress, and "Units in Progress" counts ${u} once`, async () => {
        rowA = await tracker.updateJobRowStatusWithRecovery(feat1407.propertyName, u, rowA, feat1407.inProgress);
        const snap = await tracker.multiJobUnitSnapshot(u);
        expect(snap.jobRow(A).status, "FAIL: Job A row must be In Progress").toBe(feat1407.inProgress);
        expect(snap.jobRow(B).status, "FAIL: Job B row must stay In Progress").toBe(feat1407.inProgress);
        expect(snap.unit.status, "FAIL: unit row must be In Progress when both jobs are In Progress").toBe(feat1407.inProgress);
        expect(snap.unitRows.length, `FAIL: ${u} must still have exactly one unit row`).toBe(1);
        await tracker.expectVisibleStatus(u, feat1407.inProgress, feat1407.statusColumn);
        const { metric, distinct } = await tracker.stableDistinctUnitCount([feat1407.inProgress], "unitsInProgress");
        expect(metric, 'FAIL: "Units in Progress" must count a unit In Progress in two jobs once').toBe(distinct);
        const shown = await tracker.waitForMetricCardToMatchApi(feat1407.metricLabelInProgress, "unitsInProgress");
        Logger.success(`[TC628] Both jobs In Progress: unit row In Progress; Units in Progress = ${metric} (distinct), card ${shown}`);
      });
    } finally {
      await cleanup(tracker, u, "TC628");
    }
  });

  test("TC629 @regression @unitTracker : FEAT-1407 Undo release (Not in Reno) on Job B keeps Job A's record, status and dates for the same unit, and Job C no longer lists Job B", async ({
    page,
  }) => {
    test.setTimeout(600000);
    const ui = new Feat1407UnitInteriorPage(page);
    const tracker = new UnitTrackerPage(page);
    const u = feat1407.units.tc629;
    try {
      let unitId;
      let rowB;
      let aBefore;
      await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
        unitId = await resetUnit(tracker, u);
      });
      await test.step(`Release ${u} into Job A and Job B`, async () => {
        const { children } = await releaseIntoBothAndOpen(ui, tracker, u, unitId, "TC629");
        rowB = jobRowOf(children, B, unitId);
        expect(rowB, `FAIL: Job #${B} row missing under ${u}`).toBeTruthy();
        aBefore = (await tracker.multiJobUnitSnapshot(u)).jobRow(A);
      });
      await test.step(`Undo the release on Job B (Update Status → Not in Reno)`, async () => {
        rowB = await tracker.updateJobRowStatusWithRecovery(feat1407.propertyName, u, rowB, feat1407.notInReno);
        const b = await ui.contractUnitStateFromApi(B, unitId);
        expect(b.statuses.filter(s => s && s !== feat1407.notInReno), `FAIL: ${u} must no longer be released in Job #${B}`).toEqual([]);
        Logger.success(`[TC629] Release of ${u} undone on Job #${B}`);
      });
      await test.step(`Job A keeps ${u} Released with the same dates; the unit row shows Released`, async () => {
        const snap = await tracker.multiJobUnitSnapshot(u);
        const a = snap.jobRow(A);
        expect(a.status, "FAIL: undo on Job B changed Job A's status").toBe(aBefore.status);
        expect(a.contract_reno_start, "FAIL: undo on Job B changed Job A's start date").toBe(aBefore.contract_reno_start);
        expect(a.contract_reno_end, "FAIL: undo on Job B changed Job A's end date").toBe(aBefore.contract_reno_end);
        const aContract = await ui.contractUnitStateFromApi(A, unitId);
        expect(aContract.statuses.length > 0 && aContract.statuses.every(s => s === feat1407.released), `FAIL: Job A's scopes changed (${aContract.statuses})`).toBe(true);
        expect(snap.unit.status, "FAIL: unit row must fall back to Job A's Released").toBe(feat1407.released);
        await tracker.expectVisibleStatus(u, feat1407.released, feat1407.statusColumn);
        Logger.success(`[TC629] Undo on Job B: Job A still ${a.status}, unit row ${snap.unit.status}`);
      });
      await test.step(`Job C (#${C}, read-only): the Release dialog lists only Job #${A} for ${u} — no leftover note for Job #${B}`, async () => {
        await ui.openReleaseDialogInJob(C, [u], u);
        const notes = await ui.readOtherJobNotes(u, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
        expect(notes.map(n => `${n.jobId} (${n.status})`), `FAIL: after the undo on Job B, ${u} must list only Job #${A}`).toEqual([`${A} (${feat1407.released})`]);
        await ui.closeReleaseDialog();
        await expect(ui.loc.releaseUnitsDialog, "FAIL: Release dialog must close").toBeHidden({ timeout: 30000 });
        const c = await ui.contractUnitStateFromApi(C, unitId);
        expect(c.statuses.filter(s => s && s !== feat1407.notInReno), `FAIL: ${u} must not be released into Job #${C}`).toEqual([]);
        Logger.success(`[TC629] Job #${C} dialog lists only Job #${A} for ${u}`);
      });
    } finally {
      if (await ui.loc.releaseUnitsDialog.isVisible().catch(() => false)) await ui.closeReleaseDialog();
      await cleanup(tracker, u, "TC629");
    }
  });

  test("TC633 @regression @unitTracker : FEAT-1407 Unit row roll-up holds for every unit of the property — one unit row, one row per job, priority status, invoice sum, and cards count each unit once (read-only)", async ({
    page,
  }) => {
    test.setTimeout(600000);
    const tracker = new UnitTrackerPage(page);
    const nir = feat1407.notInReno;
    let tree;
    await test.step("Read every unit of the property with its job and scope rows (one API read)", async () => {
      await tracker.usePropertyOfJob(A);
      tree = (await tracker.unitTreeFromApi()).units;
      const multi = tree.filter(t => t.jobs.filter(j => j.job.status && j.job.status !== nir).length >= 2);
      expect(tree.length, "FAIL: the property has no unit rows").toBeGreaterThan(0);
      Logger.info(`[TC633] ${tree.length} units, ${multi.length} in two or more active jobs`);
    });
    await test.step("Each unit has exactly one unit row and at most one row per job", async () => {
      const labels = tree.map(t => t.unit.hierarchy_label);
      const duplicateUnits = labels.filter((l, i) => labels.indexOf(l) !== i);
      expect(duplicateUnits, `FAIL: units with more than one unit row: ${duplicateUnits.join(", ")}`).toEqual([]);
      const duplicateJobs = [];
      for (const t of tree) {
        const jobIds = t.jobs.map(j => String(j.job.job_id));
        const dup = jobIds.filter((id, i) => jobIds.indexOf(id) !== i);
        if (dup.length) duplicateJobs.push(`${t.unit.hierarchy_label}: jobs ${dup.join(", ")}`);
      }
      expect(duplicateJobs, `FAIL: units with two rows for one job: ${duplicateJobs.join(" | ")}`).toEqual([]);
      Logger.success(`[TC633] ${tree.length} distinct unit rows; one row per job under each`);
    });
    await test.step("Unit row status = highest priority across its jobs (In Progress > Released > Completed > Not in Reno)", async () => {
      // The job rows and their scope rows are both taken: API-checked 2026-12-07, unit 106's TC18-job row
      // says Released while one of its scopes is In Progress, and the unit row says In Progress.
      const wrong = [];
      for (const t of tree) {
        const statuses = t.jobs.flatMap(j => [j.job.status, ...j.scopes.map(s => s.status)]).filter(Boolean);
        const expected = expectedUnitStatus(statuses);
        if (t.unit.status !== expected) {
          wrong.push(`${t.unit.hierarchy_label}: unit ${t.unit.status}, expected ${expected} (jobs ${t.jobs.map(j => `#${j.job.job_id} ${j.job.status}`).join(", ")})`);
        }
      }
      expect(wrong, `FAIL: unit rows not following the status priority: ${wrong.join(" | ")}`).toEqual([]);
      Logger.success(`[TC633] All ${tree.length} unit rows follow the status priority`);
    });
    await test.step("Unit row Invoice Amount = sum of its job rows; a unit in one job shows that job's status and amount", async () => {
      const money = v => Math.round(Number(v || 0) * 100);
      const wrongSum = [];
      const wrongSingle = [];
      for (const t of tree) {
        const sum = t.jobs.reduce((total, j) => total + money(j.job.total_invoice_amount), 0);
        if (money(t.unit.total_invoice_amount) !== sum) {
          wrongSum.push(`${t.unit.hierarchy_label}: unit ${t.unit.total_invoice_amount}, jobs sum ${sum / 100}`);
        }
        const active = t.jobs.filter(j => j.job.status && j.job.status !== nir);
        if (active.length === 1) {
          const only = active[0];
          const expected = expectedUnitStatus([only.job.status, ...only.scopes.map(s => s.status)]);
          if (t.unit.status !== expected || money(t.unit.total_invoice_amount) !== money(only.job.total_invoice_amount)) {
            wrongSingle.push(`${t.unit.hierarchy_label}: unit ${t.unit.status}/${t.unit.total_invoice_amount}, job #${only.job.job_id} ${only.job.status}/${only.job.total_invoice_amount}`);
          }
        }
      }
      expect(wrongSum, `FAIL: unit Invoice Amount is not the sum of its jobs: ${wrongSum.join(" | ")}`).toEqual([]);
      expect(wrongSingle, `FAIL: single-job units differ from their job: ${wrongSingle.join(" | ")}`).toEqual([]);
      const nonZero = tree.filter(t => money(t.unit.total_invoice_amount) !== 0).length;
      Logger.success(`[TC633] Invoice Amount = sum of job rows for every unit (${nonZero} units with a non-zero amount)`);
    });
    await test.step("Cards count each unit once (API) and show the API values", async () => {
      const metrics = await tracker.metricsFromApi();
      expect(metrics.propertyUnitCount, 'FAIL: "Property Unit Count" must equal the number of unit rows').toBe(tree.length);
      for (const [statuses, key] of [
        [feat1407.inProgramStatuses, "unitsCurrentlyInProgram"],
        [[feat1407.inProgress], "unitsInProgress"],
      ]) {
        const { metric, distinct } = await tracker.stableDistinctUnitCount(statuses, key);
        expect(metric, `FAIL: ${key} must count each unit once (distinct unit rows ${distinct})`).toBe(distinct);
      }
      await tracker.navigateToUnitTracker();
      await tracker.selectProperty(feat1407.propertyName);
      for (const [label, key] of [
        [feat1407.metricLabelUnitCount, "propertyUnitCount"],
        [feat1407.metricLabelInProgram, "unitsCurrentlyInProgram"],
        [feat1407.metricLabelInProgress, "unitsInProgress"],
      ]) {
        await tracker.waitForMetricCardToMatchApi(label, key);
      }
      Logger.success("[TC633] Cards match the API and count each unit once");
    });
    await test.step("UI: a unit in two or more active jobs shows one row per job and the priority status", async () => {
      const pick = tree
        .filter(t => !feat1407.rollupUiAvoidUnits.includes(t.unit.hierarchy_label))
        .find(t => t.jobs.filter(j => j.job.status && j.job.status !== nir).length >= 2);
      // 2026-12-09 (user request): no skip — fail when there is no unit to check the UI on.
      expect(pick, "FAIL: [TC633] no unit outside the avoided units is in two or more active jobs — the UI roll-up check has nothing to run on").toBeTruthy();
      const label = pick.unit.hierarchy_label;
      const { unit, children } = await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, label);
      const jobChildren = children.filter(c => c.kind === "job");
      expect(jobChildren.length, `FAIL: ${label} must show one row per job (${pick.jobs.length})`).toBe(pick.jobs.length);
      await tracker.expectVisibleStatus(label, unit.status, feat1407.statusColumn);
      Logger.success(`[TC633] ${label}: ${jobChildren.length} job rows, status ${unit.status}`);
    });
  });

  test("TC634 @regression @unitTracker : FEAT-1407 Unit row Reno Start and End roll up to the earliest start and latest end across the unit's jobs (read-only)", async ({
    page,
  }) => {
    test.setTimeout(300000);
    const tracker = new UnitTrackerPage(page);
    const day = v => (v ? String(v).slice(0, 10) : null);
    let dated;
    await test.step("Read every unit of the property with its job rows (one API read)", async () => {
      await tracker.usePropertyOfJob(A);
      const tree = (await tracker.unitTreeFromApi()).units;
      dated = tree.filter(t => t.jobs.some(j => j.job.contract_reno_start || j.job.contract_reno_end));
      Logger.info(`[TC634] ${dated.length} units have job rows with Reno Start/End dates: ${dated.map(t => t.unit.hierarchy_label).join(", ")}`);
      // 2026-12-09 (user request): no skip — fail instead of passing with nothing checked.
      expect(dated.length, "FAIL: [TC634] no job row on the property has Reno Start/End dates — the roll-up has nothing to check").toBeGreaterThan(0);
    });
    await test.step("Unit row Reno Start = earliest job start; Reno End = latest job end", async () => {
      const wrong = [];
      for (const t of dated) {
        const starts = t.jobs.map(j => day(j.job.contract_reno_start)).filter(Boolean).sort();
        const ends = t.jobs.map(j => day(j.job.contract_reno_end)).filter(Boolean).sort();
        const label = t.unit.hierarchy_label;
        if (starts.length && day(t.unit.contract_reno_start) !== starts[0]) {
          wrong.push(`${label}: Reno Start ${day(t.unit.contract_reno_start) || "—"}, earliest job start ${starts[0]}`);
        }
        if (ends.length && day(t.unit.contract_reno_end) !== ends[ends.length - 1]) {
          wrong.push(`${label}: Reno End ${day(t.unit.contract_reno_end) || "—"}, latest job end ${ends[ends.length - 1]}`);
        }
      }
      expect(wrong, `FAIL: unit rows do not roll up the job dates: ${wrong.join(" | ")}`).toEqual([]);
      Logger.success(`[TC634] Reno Start/End roll up for ${dated.length} units`);
    });
  });
});

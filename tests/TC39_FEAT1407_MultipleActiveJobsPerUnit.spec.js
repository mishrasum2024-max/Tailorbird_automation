require('dotenv').config();
const { test, expect } = require('@playwright/test');
const { Logger } = require('../utils/logger');
const { UnitInteriorPage } = require('../pages/unitInteriorPage');

// ── Session ───────────────────────────────────────────────────────────────────
// Same session and viewport as tests/TC18_UnitInterior.spec.js, where these tests were first added.
test.use({
    storageState: 'sessionState.json',
    viewport: { width: 1440, height: 900 },
});

// ── FEAT-1407 Support Multiple Active Jobs per Unit — Release dialog (TC625–TC627, TC630–TC632) ──
// Added 2026-12-07. A unit can be released into more than one active job; the Release
// dialog keeps such a unit selectable and shows "Also in renovation under Job #N (status) · View job".
// MCP-verified live 2026-12-07 (owner session, Test Property 2_The Westerham); jobs re-created 2026-12-08:
// - Jobs A/B/C are the permanent Unit Interior jobs "MultiActiveJob A/B/C - automation, dont delete"
//   (fixture/multiActiveJobsPerUnit.json). The daily cleanup of 2026-12-08 deleted the earlier Westerham
//   jobs, so no job id is stored any more: beforeAll opens each job by its title through the left panel
//   → Jobs (Contracts & POs) → search → job-ID link, and reads the id from the job URL.
// - Job A has the scopes Bid 1 and Bid 2; Job C is only opened read-only (dialog closed, never submitted).
// - Each test uses its own clean units (fixture/multiActiveJobsPerUnit.json) and puts them back to
//   "Not in Reno" on Jobs A and B before and after the test (UnitTrackerPage.resetUnitOnJobsToNotInReno).
// - Release = POST /api/jobs/<id>/unit-release; dialog data = GET /api/jobs/<id>/unit-interior-contract-rows.
// - Job rows are matched by their id "job-<jobId>-u<unitId>", never by title.
// - Own spec file on purpose: TC18_UnitInterior.spec.js has a file-level beforeEach that opens its own job
//   before every test, and on slow beta it timed out before these tests began (2026-12-07). These tests
//   need none of it: each one starts on a blank page, reads the APIs, and opens its jobs from the left panel.
const { UnitTrackerPage: Feat1407UnitTrackerPage } = require('../pages/unitTrackerPage');
const feat1407 = require('../fixture/multiActiveJobsPerUnit.json');

test.describe('Unit Interior — FEAT-1407 multiple active jobs per unit', () => {
    // Job ids, read at run time in beforeAll (never stored).
    let A;
    let B;
    let C;

    test.beforeAll(async ({ browser }) => {
        // 3 jobs opened through the UI on slow beta (60–80s waits each).
        test.setTimeout(600000);
        const ctx = await browser.newContext({ storageState: 'sessionState.json', viewport: { width: 1440, height: 900 } });
        try {
            const ui = new UnitInteriorPage(await ctx.newPage());
            A = await ui.openJobByTitle(feat1407.jobA.title);
            B = await ui.openJobByTitle(feat1407.jobB.title);
            C = await ui.openJobByTitle(feat1407.jobC.title);
        } finally {
            await ctx.close();
        }
        expect(new Set([A, B, C]).size, 'FAIL: Jobs A, B and C must be three different jobs').toBe(3);
        // Unit Tracker search also matches job IDs, so no test unit or search text may be part of one.
        const inIds = Object.values(feat1407.units).flat().filter(u => [A, B, C].some(id => String(id).includes(u)));
        expect(inIds, `FAIL: unit numbers/searches ${inIds.join(', ')} are part of a job ID (#${A}, #${B}, #${C}) — pick other units`).toEqual([]);
        Logger.info(`[FEAT-1407] Job A #${A}, Job B #${B}, Job C #${C}`);
    });

    /** Puts the test's units back to "Not in Reno" on Jobs A and B (precondition + cleanup). */
    async function resetUnits(tracker, labels) {
        await tracker.usePropertyOfJob(A);
        const ids = {};
        for (const label of labels) {
            ids[label] = await tracker.resetUnitOnJobsToNotInReno(label, [A, B], feat1407.notInReno);
        }
        return ids;
    }

    /** Cleanup that never hides a failure: logged as an error and added to the HTML report. */
    async function cleanup(tracker, labels, tag) {
        await resetUnits(tracker, labels).catch(e => {
            const note = `[${tag}] Cleanup of units ${labels.join(', ')} failed — they may still be released: ${String(e.message).split('\n')[0]}`;
            Logger.error(note);
            test.info().annotations.push({ type: 'warning', description: note });
        });
    }

    /** The expanded job row of `jobId` under one unit (by id, never by title). */
    const jobRowOf = (children, jobId, unitId) => children.find(c => c.id === `job-${jobId}-u${unitId}`);

    /** True when the unit has at least one scope in the job and every scope has `status`. */
    const allScopes = (state, status) => state.statuses.length > 0 && state.statuses.every(s => s === status);

    /** Scopes of the unit in the job that are not "Not in Reno". */
    const activeScopes = state => state.scopes.filter(s => s.status && s.status !== feat1407.notInReno);

    test('TC625 @regression @unitTracker : FEAT-1407 Unit released in Job A stays selectable in Job B with "Also in renovation" note and View job link; bulk release into B keeps A and Unit Tracker counts the unit once',
        async ({ page: p }) => {
            test.setTimeout(600000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const [u1, u2] = feat1407.units.tc625;
            let ids;
            try {
                await test.step(`Precondition: units ${u1} and ${u2} are "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u1, u2]);
                });

                await test.step(`Release ${u1} into Job A (#${A}) with every scope`, async () => {
                    await ui.releaseUnitsIntoJob(A, [u1], u1, feat1407.releaseErrorToast);
                    const a = await ui.contractUnitStateFromApi(A, ids[u1]);
                    expect(allScopes(a, feat1407.released), `FAIL: ${u1} in Job #${A} must be Released, got ${a.statuses}`).toBe(true);
                    Logger.success(`[TC625] ${u1} Released in Job #${A}`);
                });

                await test.step(`Job B (#${B}): select ${u1} and ${u2} → Release dialog shows ${u1} selectable with the note and link to Job #${A}; ${u2} has no note`, async () => {
                    await ui.openReleaseDialogInJob(B, [u1, u2], feat1407.units.tc625Search);
                    const notes1 = await ui.readOtherJobNotes(u1, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes1.map(n => n.jobId), `FAIL: ${u1} must show "${feat1407.otherJobNotePrefix}${A}"`).toEqual([A]);
                    expect(notes1[0].status, `FAIL: note must name Job #${A}'s status`).toBe(feat1407.released);
                    expect(notes1[0].href, 'FAIL: "View job" must link to Job A').toBe(`/jobs/${A}`);
                    expect(notes1[0].target, 'FAIL: "View job" must open in a new tab').toBe('_blank');
                    expect(await ui.unitScopesSelectable(u1), `FAIL: ${u1} must stay selectable although it is in renovation under Job #${A}`).toBe(true);
                    const notes2 = await ui.readOtherJobNotes(u2, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes2, `FAIL: ${u2} is in no other job and must show no note`).toEqual([]);
                    const api = await ui.contractUnitStateFromApi(B, ids[u1]);
                    expect(api.otherJobs.map(o => o.otherJobId), 'FAIL: dialog API must list Job A as the other job').toEqual([A]);
                    Logger.success(`[TC625] ${u1}: "${notes1[0].text}"; ${u2}: no note`);
                });

                await test.step(`"View job" opens Job #${A} in a new tab`, async () => {
                    const [jobTab] = await Promise.all([
                        p.context().waitForEvent('page'),
                        ui.otherJobViewLink(u1, A, feat1407.otherJobNotePrefix, feat1407.viewJobLink).click(),
                    ]);
                    await jobTab.waitForURL(url => url.pathname === `/jobs/${A}`, { timeout: 60000 });
                    Logger.success(`[TC625] View job opened ${jobTab.url()}`);
                    await jobTab.close();
                });

                await test.step(`Bulk release ${u1} and ${u2} into Job B → both Released in B, ${u1} still Released in A`, async () => {
                    await ui.releaseOpenDialogWithAllScopes(B, feat1407.releaseErrorToast);
                    for (const u of [u1, u2]) {
                        const b = await ui.contractUnitStateFromApi(B, ids[u]);
                        expect(allScopes(b, feat1407.released), `FAIL: ${u} must be Released in Job #${B}, got ${b.statuses}`).toBe(true);
                    }
                    const a = await ui.contractUnitStateFromApi(A, ids[u1]);
                    expect(allScopes(a, feat1407.released), `FAIL: releasing into Job B changed ${u1} in Job A (${a.statuses})`).toBe(true);
                    Logger.success(`[TC625] ${u1}, ${u2} Released in Job #${B}; Job #${A} unchanged`);
                });

                await test.step(`Unit Tracker: one ${u1} unit row with Job A and Job B rows under it`, async () => {
                    const { unit, children } = await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u1);
                    expect(unit.status, `FAIL: unit ${u1} row must be Released`).toBe(feat1407.released);
                    for (const jobId of [A, B]) {
                        const row = jobRowOf(children, jobId, ids[u1]);
                        expect(row, `FAIL: Job #${jobId} row missing under ${u1}`).toBeTruthy();
                        expect(row.status, `FAIL: Job #${jobId} row must be Released`).toBe(feat1407.released);
                    }
                    await tracker.expectVisibleStatus(u1, feat1407.released, feat1407.statusColumn);
                    const snap = await tracker.multiJobUnitSnapshot(u1);
                    expect(snap.unitRows.length, `FAIL: unit ${u1} must have exactly one unit row`).toBe(1);
                    Logger.success(`[TC625] ${u1}: 1 unit row, job rows ${children.map(c => `${c.label} (${c.status})`).join(', ')}`);
                });

                await test.step('Cards count the unit once: "Units Currently in Program" = distinct in-program unit rows', async () => {
                    // Read when no other (parallel) test is changing units of this property meanwhile.
                    const { metric, distinct } = await tracker.stableDistinctUnitCount(feat1407.inProgramStatuses, 'unitsCurrentlyInProgram');
                    expect(metric, 'FAIL: "Units Currently in Program" must count each unit once').toBe(distinct);
                    const shown = await tracker.waitForMetricCardToMatchApi(feat1407.metricLabelInProgram, 'unitsCurrentlyInProgram');
                    Logger.success(`[TC625] Units Currently in Program = ${metric} (distinct units); card shows ${shown}`);
                });
            } finally {
                await cleanup(tracker, [u1, u2], 'TC625');
            }
        },
    );

    test('TC626 @regression @unitTracker : FEAT-1407 Unit in Jobs A and B — Job C Release dialog lists both other jobs (read-only, nothing released)',
        async ({ page: p }) => {
            test.setTimeout(600000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const u = feat1407.units.tc626;
            let ids;
            try {
                await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u]);
                });
                await test.step(`Release ${u} into Job A (#${A}) and Job B (#${B})`, async () => {
                    await ui.releaseUnitsIntoJob(A, [u], u, feat1407.releaseErrorToast);
                    await ui.releaseUnitsIntoJob(B, [u], u, feat1407.releaseErrorToast);
                    for (const job of [A, B]) {
                        const s = await ui.contractUnitStateFromApi(job, ids[u]);
                        expect(allScopes(s, feat1407.released), `FAIL: ${u} must be Released in Job #${job}, got ${s.statuses}`).toBe(true);
                    }
                    Logger.success(`[TC626] ${u} Released in Jobs #${A} and #${B}`);
                });
                await test.step(`Job C (#${C}): Release dialog for ${u} lists both Job #${A} and Job #${B}`, async () => {
                    await ui.openReleaseDialogInJob(C, [u], u);
                    const notes = await ui.readOtherJobNotes(u, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes.map(n => n.jobId).sort(), `FAIL: ${u} must list every other active job (#${A} and #${B}), got ${JSON.stringify(notes)}`).toEqual([A, B].sort());
                    for (const n of notes) {
                        expect(n.status, `FAIL: Job #${n.jobId} must be shown as Released`).toBe(feat1407.released);
                        expect(n.href, `FAIL: View job of #${n.jobId} must link to it`).toBe(`/jobs/${n.jobId}`);
                    }
                    Logger.success(`[TC626] ${u}: ${notes.map(n => n.text).join(' | ')}`);
                });
                await test.step(`Close the dialog — nothing is released into Job C`, async () => {
                    await ui.closeReleaseDialog();
                    await expect(ui.loc.releaseUnitsDialog, 'FAIL: Release dialog must close').toBeHidden({ timeout: 30000 });
                    const c = await ui.contractUnitStateFromApi(C, ids[u]);
                    expect(activeScopes(c), `FAIL: ${u} must not be released into Job #${C}`).toEqual([]);
                    Logger.success(`[TC626] Nothing released into Job #${C}`);
                });
            } finally {
                if (await ui.loc.releaseUnitsDialog.isVisible().catch(() => false)) await ui.closeReleaseDialog();
                await cleanup(tracker, [u], 'TC626');
            }
        },
    );

    test('TC627 @regression @unitTracker : FEAT-1407 Job A Completed — unit is released into Job B without Close tracking and Job A stays Completed',
        async ({ page: p }) => {
            // 15 min: four API-checked steps across Jobs A and B plus the Unit Tracker; took 6–10 min on slow beta.
            test.setTimeout(900000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const u = feat1407.units.tc627;
            let ids;
            try {
                await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u]);
                });
                await test.step(`Release ${u} into Job A (#${A})`, async () => {
                    await ui.releaseUnitsIntoJob(A, [u], u, feat1407.releaseErrorToast);
                });
                await test.step(`Unit Tracker: set ${u}'s Job A row to Completed`, async () => {
                    const { children } = await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u);
                    const rowA = jobRowOf(children, A, ids[u]);
                    expect(rowA, `FAIL: Job #${A} row missing under ${u}`).toBeTruthy();
                    await tracker.updateJobRowStatusWithRecovery(feat1407.propertyName, u, rowA, feat1407.completed);
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    expect(allScopes(a, feat1407.completed), `FAIL: ${u} must be Completed in Job #${A}, got ${a.statuses}`).toBe(true);
                    Logger.success(`[TC627] ${u} Completed in Job #${A}`);
                });
                await test.step(`Job B (#${B}): ${u} is selectable, names Job #${A} as Completed, and is released (no Close tracking needed)`, async () => {
                    await ui.openReleaseDialogInJob(B, [u], u);
                    expect(await ui.unitScopesSelectable(u), `FAIL: ${u} must be selectable in Job #${B} while Completed in Job #${A}`).toBe(true);
                    const notes = await ui.readOtherJobNotes(u, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(
                        notes.map(n => `${n.jobId} (${n.status})`),
                        `FAIL: ${u} must show "${feat1407.otherJobNotePrefix}${A} (${feat1407.completed})" — a Completed job still holds the unit`
                    ).toEqual([`${A} (${feat1407.completed})`]);
                    await ui.releaseOpenDialogWithAllScopes(B, feat1407.releaseErrorToast);
                    const b = await ui.contractUnitStateFromApi(B, ids[u]);
                    expect(allScopes(b, feat1407.released), `FAIL: ${u} must be Released in Job #${B}, got ${b.statuses}`).toBe(true);
                    Logger.success(`[TC627] ${u} released into Job #${B} while Completed in Job #${A}`);
                });
                await test.step(`Job A keeps ${u} Completed; the unit row shows Released (Released > Completed)`, async () => {
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    expect(allScopes(a, feat1407.completed), `FAIL: releasing into Job B changed Job A (${a.statuses})`).toBe(true);
                    const snap = await tracker.multiJobUnitSnapshot(u);
                    expect(snap.jobRow(A).status, 'FAIL: Job A row must stay Completed').toBe(feat1407.completed);
                    expect(snap.jobRow(B).status, 'FAIL: Job B row must be Released').toBe(feat1407.released);
                    expect(snap.unit.status, 'FAIL: unit row must follow the priority (Released > Completed)').toBe(feat1407.released);
                    await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u);
                    await tracker.expectVisibleStatus(u, feat1407.released, feat1407.statusColumn);
                    await tracker.expectVisibleStatus(feat1407.jobA.title, feat1407.completed, feat1407.statusColumn);
                    Logger.success(`[TC627] ${u}: A Completed, B Released, unit row ${snap.unit.status}`);
                });
            } finally {
                await cleanup(tracker, [u], 'TC627');
            }
        },
    );

    test('TC630 @regression @unitTracker : FEAT-1407 Unit In Progress in Job A — bulk release with a second unit into Job B releases both, Job A stays In Progress and the unit is counted once in "Units in Progress"',
        async ({ page: p }) => {
            test.setTimeout(600000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const [u1, u2] = feat1407.units.tc630;
            let ids;
            try {
                await test.step(`Precondition: units ${u1} and ${u2} are "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u1, u2]);
                });
                await test.step(`Release ${u1} into Job A (#${A}) and set its Job A row to In Progress`, async () => {
                    await ui.releaseUnitsIntoJob(A, [u1], u1, feat1407.releaseErrorToast);
                    const { children } = await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u1);
                    const rowA = jobRowOf(children, A, ids[u1]);
                    expect(rowA, `FAIL: Job #${A} row missing under ${u1}`).toBeTruthy();
                    await tracker.updateJobRowStatusWithRecovery(feat1407.propertyName, u1, rowA, feat1407.inProgress);
                    const a = await ui.contractUnitStateFromApi(A, ids[u1]);
                    expect(allScopes(a, feat1407.inProgress), `FAIL: ${u1} must be In Progress in Job #${A}, got ${a.statuses}`).toBe(true);
                    Logger.success(`[TC630] ${u1} In Progress in Job #${A}`);
                });
                await test.step(`Job B (#${B}): ${u1} is selectable and names Job #${A} as In Progress; ${u2} has no note`, async () => {
                    await ui.openReleaseDialogInJob(B, [u1, u2], feat1407.units.tc630Search);
                    expect(await ui.unitScopesSelectable(u1), `FAIL: ${u1} must stay selectable while In Progress in Job #${A}`).toBe(true);
                    const notes1 = await ui.readOtherJobNotes(u1, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes1.map(n => `${n.jobId} (${n.status})`), `FAIL: ${u1} must show "${feat1407.otherJobNotePrefix}${A} (${feat1407.inProgress})"`).toEqual([`${A} (${feat1407.inProgress})`]);
                    expect(notes1[0].href, 'FAIL: "View job" must link to Job A').toBe(`/jobs/${A}`);
                    const notes2 = await ui.readOtherJobNotes(u2, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes2, `FAIL: ${u2} is in no other job and must show no note`).toEqual([]);
                    Logger.success(`[TC630] ${u1}: "${notes1[0].text}"; ${u2}: no note`);
                });
                await test.step(`Bulk release ${u1} and ${u2} into Job B → both Released in B; ${u1} still In Progress in A`, async () => {
                    await ui.releaseOpenDialogWithAllScopes(B, feat1407.releaseErrorToast);
                    for (const u of [u1, u2]) {
                        const b = await ui.contractUnitStateFromApi(B, ids[u]);
                        expect(allScopes(b, feat1407.released), `FAIL: ${u} must be Released in Job #${B}, got ${b.statuses}`).toBe(true);
                    }
                    const a = await ui.contractUnitStateFromApi(A, ids[u1]);
                    expect(allScopes(a, feat1407.inProgress), `FAIL: releasing into Job B changed ${u1} in Job A (${a.statuses})`).toBe(true);
                    Logger.success(`[TC630] ${u1}, ${u2} Released in Job #${B}; ${u1} still In Progress in Job #${A}`);
                });
                await test.step(`Unit Tracker: ${u1}'s unit row is In Progress (In Progress > Released) with Job A In Progress and Job B Released; ${u2} is Released`, async () => {
                    const { unit, children } = await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u1);
                    expect(unit.status, `FAIL: unit ${u1} row must be In Progress`).toBe(feat1407.inProgress);
                    expect(jobRowOf(children, A, ids[u1])?.status, `FAIL: Job #${A} row of ${u1} must be In Progress`).toBe(feat1407.inProgress);
                    expect(jobRowOf(children, B, ids[u1])?.status, `FAIL: Job #${B} row of ${u1} must be Released`).toBe(feat1407.released);
                    await tracker.expectVisibleStatus(u1, feat1407.inProgress, feat1407.statusColumn);
                    await tracker.expectVisibleStatus(feat1407.jobB.title, feat1407.released, feat1407.statusColumn);
                    const snap1 = await tracker.multiJobUnitSnapshot(u1);
                    expect(snap1.unitRows.length, `FAIL: unit ${u1} must have exactly one unit row`).toBe(1);
                    const snap2 = await tracker.multiJobUnitSnapshot(u2);
                    expect(snap2.unit.status, `FAIL: unit ${u2} row must be Released`).toBe(feat1407.released);
                    Logger.success(`[TC630] ${u1} unit row ${unit.status}; ${u2} unit row ${snap2.unit.status}`);
                });
                await test.step('Cards count the unit once: "Units in Progress" = distinct In Progress unit rows', async () => {
                    const { metric, distinct } = await tracker.stableDistinctUnitCount([feat1407.inProgress], 'unitsInProgress');
                    expect(metric, 'FAIL: "Units in Progress" must count each unit once').toBe(distinct);
                    const shown = await tracker.waitForMetricCardToMatchApi(feat1407.metricLabelInProgress, 'unitsInProgress');
                    Logger.success(`[TC630] Units in Progress = ${metric} (distinct units); card shows ${shown}`);
                });
            } finally {
                await cleanup(tracker, [u1, u2], 'TC630');
            }
        },
    );

    test('TC631 @regression @unitTracker : FEAT-1407 Re-releasing a unit in the same job to add a scope keeps the first scope, adds no second job row and does not re-pull the job\'s lease and date data',
        async ({ page: p }) => {
            test.setTimeout(600000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const u = feat1407.units.tc631;
            const leaseAndDateFields = ['contract_reno_start', 'contract_reno_end', 'unit_lease_cycle_id', 'lease_cycle_state', 'move_out_date', 'move_in_date', 'prior_rent', 'current_rent'];
            let ids;
            let scopes;
            let before;
            try {
                await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u]);
                });
                await test.step(`Release ${u} into Job A (#${A}) with its first scope only`, async () => {
                    scopes = await ui.openReleaseDialogInJob(A, [u], u);
                    expect(scopes.length, `FAIL: Job #${A} needs at least two scopes for this case, has ${scopes}`).toBeGreaterThanOrEqual(2);
                    await ui.releaseOpenDialogWithScopes(A, [scopes[0]], feat1407.releaseErrorToast);
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    expect(activeScopes(a), `FAIL: only "${scopes[0]}" must be released for ${u} in Job #${A}`).toEqual([{ scope: scopes[0], status: feat1407.released }]);
                    const snap = await tracker.multiJobUnitSnapshot(u);
                    before = snap.jobRow(A);
                    expect(before, `FAIL: Job #${A} row missing under ${u}`).toBeTruthy();
                    Logger.success(`[TC631] ${u} released into Job #${A} with "${scopes[0]}"; job row ${JSON.stringify(Object.fromEntries(leaseAndDateFields.map(k => [k, before[k]])))}`);
                });
                await test.step(`Job A again: the dialog does not name Job A itself; re-release ${u} with its second scope`, async () => {
                    await ui.openReleaseDialogInJob(A, [u], u);
                    const notes = await ui.readOtherJobNotes(u, feat1407.otherJobNotePrefix, feat1407.viewJobLink);
                    expect(notes, `FAIL: the Release dialog of Job #${A} must not list Job #${A} itself for ${u}`).toEqual([]);
                    expect(await ui.unitScopesSelectable(u), `FAIL: ${u} must be selectable for re-release in Job #${A}`).toBe(true);
                    await ui.releaseOpenDialogWithScopes(A, [scopes[1]], feat1407.releaseErrorToast);
                    Logger.success(`[TC631] ${u} re-released into Job #${A} with "${scopes[1]}"`);
                });
                await test.step(`Both scopes are Released; still one Job A row; its lease and date data did not change`, async () => {
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    const byScope = Object.fromEntries(a.scopes.map(s => [s.scope, s.status]));
                    expect(byScope[scopes[0]], `FAIL: re-release must keep "${scopes[0]}" Released for ${u}`).toBe(feat1407.released);
                    expect(byScope[scopes[1]], `FAIL: re-release must release "${scopes[1]}" for ${u}`).toBe(feat1407.released);
                    const snap = await tracker.multiJobUnitSnapshot(u);
                    expect(snap.unitRows.length, `FAIL: ${u} must have exactly one unit row`).toBe(1);
                    expect(snap.jobRows.filter(j => String(j.job_id) === String(A)).length, `FAIL: re-release must not add a second Job #${A} row under ${u}`).toBe(1);
                    const after = snap.jobRow(A);
                    for (const k of leaseAndDateFields) {
                        expect(after[k], `FAIL: re-release changed Job #${A}'s "${k}" for ${u} (prior data must not be re-pulled)`).toEqual(before[k]);
                    }
                    expect(after.status, `FAIL: Job #${A} row of ${u} must be Released`).toBe(feat1407.released);
                    await tracker.openUnitInTrackerAndExpand(feat1407.propertyName, u);
                    await tracker.expectVisibleStatus(u, feat1407.released, feat1407.statusColumn);
                    Logger.success(`[TC631] ${u}: ${a.scopes.map(s => `${s.scope} ${s.status}`).join(', ')}; one Job #${A} row, lease/date fields unchanged`);
                });
            } finally {
                if (await ui.loc.releaseUnitsDialog.isVisible().catch(() => false)) await ui.closeReleaseDialog();
                await cleanup(tracker, [u], 'TC631');
            }
        },
    );

    test('TC632 @regression @unitTracker : FEAT-1407 A failed release into Job B keeps the dialog open with the scopes ticked and changes nothing in Job A or Job B',
        async ({ page: p }) => {
            test.setTimeout(600000);
            const ui = new UnitInteriorPage(p);
            const tracker = new Feat1407UnitTrackerPage(p);
            const u = feat1407.units.tc632;
            let ids;
            try {
                await test.step(`Precondition: unit ${u} is "Not in Reno" on Jobs #${A} and #${B}`, async () => {
                    ids = await resetUnits(tracker, [u]);
                });
                await test.step(`Release ${u} into Job A (#${A})`, async () => {
                    await ui.releaseUnitsIntoJob(A, [u], u, feat1407.releaseErrorToast);
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    expect(allScopes(a, feat1407.released), `FAIL: ${u} must be Released in Job #${A}, got ${a.statuses}`).toBe(true);
                });
                await test.step(`Job B (#${B}): the release answer is 400 (simulated in the browser, never sent) → error toast, dialog open, scopes still ticked`, async () => {
                    await ui.openReleaseDialogInJob(B, [u], u);
                    await ui.releaseOpenDialogWithSimulatedFailure(B, feat1407.releaseErrorToast);
                    await ui.closeReleaseDialog();
                    await expect(ui.loc.releaseUnitsDialog, 'FAIL: Release dialog must close').toBeHidden({ timeout: 30000 });
                });
                await test.step(`Nothing changed: ${u} is not released into Job B and is still Released in Job A`, async () => {
                    const b = await ui.contractUnitStateFromApi(B, ids[u]);
                    expect(activeScopes(b), `FAIL: a failed release must not release ${u} into Job #${B}`).toEqual([]);
                    const a = await ui.contractUnitStateFromApi(A, ids[u]);
                    expect(allScopes(a, feat1407.released), `FAIL: a failed release into Job B changed ${u} in Job A (${a.statuses})`).toBe(true);
                    const snap = await tracker.multiJobUnitSnapshot(u);
                    expect((snap.jobRow(B) || {}).status || feat1407.notInReno, `FAIL: Job #${B} row of ${u} must stay "${feat1407.notInReno}"`).toBe(feat1407.notInReno);
                    expect(snap.unit.status, `FAIL: unit ${u} row must stay Released`).toBe(feat1407.released);
                    Logger.success(`[TC632] Failed release left ${u}: Job #${A} Released, Job #${B} untouched`);
                });
            } finally {
                if (await ui.loc.releaseUnitsDialog.isVisible().catch(() => false)) await ui.closeReleaseDialog();
                await cleanup(tracker, [u], 'TC632');
            }
        },
    );
});

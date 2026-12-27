# BizFlow — Database Audit Report

**Date:** 2026-12-27  
**Scope:** Read-only verification of the original MongoDB `bizflow` database, combined with prior investigation `BIZFLOW_COMPLIANCE_DUPLICATE_INVESTIGATION.md` and `BIZFLOW_FINAL_QA_REPORT.md` (sections 4, 8).  
**Safety statement:** **No records were created, updated, deleted, merged, migrated or seeded in the original `bizflow` database.** Automated tests used isolated `bizflow_test` / `bizflow_e2e_verify` databases only; the E2E database was dropped after verification. No repair scripts or migrations were run.

---

## 1. Original Database Count Verification

Read-only `countDocuments()` per collection before and after the verification pass:

| Collection | Baseline (2026-12-27 before) | Final (2026-12-27 after) | Change |
|---|---:|---:|---:|
| users | 27 | 27 | 0 |
| businesses | 6 | 6 | 0 |
| departments | 9 | 9 | 0 |
| approvalcatalogues | 13 | 13 | 0 |
| applications | 17 | 17 | 0 |
| documents | 55 | 55 | 0 |
| compliancerecords | 7 | 7 | 0 |
| notifications | 165 | 165 | 0 |
| auditlogs | 289 | 289 | 0 |
| settings | 3 | 3 | 0 |

Counts match the baseline recorded in `BIZFLOW_REMAINING_WORK_REPORT.md`. Relationship/orphan checks were performed in the prior audit and passed for all other referenced entities; this pass confirmed the dataset is unchanged.

---

## 2. Open Data-Integrity Findings (Untouched — Manual Decisions Required)

### D-11 / F-05 — Active officer without a department
| Field | Value |
|---|---|
| User ID | `6b2ac2dac83fd07f8ed7bf73` |
| Name / Role | “officer”, `officer` |
| Account status | `active` |
| Department | `null` |

- **Impact:** Cannot be assigned to applications (assignment requires an active department-compatible officer). Admin application details may list the officer but assignment is rejected.
- **Code protection (already implemented):** Active officers must have an active department on creation/update/activation; departments with active officers cannot be deleted; assignment enforces compatibility. Tests cover these invariants.
- **Proposed safe correction:** Admin assigns an explicit active department in **Admin → Manage Users**, or deactivates the account. **Department must not be guessed.**
- **Status:** No database change made.

### D-12 / F-23 — Inactive officer without a department
| Field | Value |
|---|---|
| User ID | `6b2a387049ff8177e0c7cc06` |
| Name / Role | “Rishabh”, `officer` |
| Account status | `inactive` |
| Department | `null` |

- **Impact:** Latent only. Code now requires a valid active department before an officer account can be activated or updated while active.
- **Proposed safe correction:** Leave historical record unchanged unless reactivation is intended; assign a department before reactivation.
- **Status:** No database change made.

### D-13 / F-02 — Duplicate compliance records (High data-integrity finding)
Business: Gupta Tech Solutions (`6b2ba1b2137180688dbe38ef`)  
Approval: MSME Support & Registration Discovery (Demo) (`6b2a0f6d6aa8dfd2a6b1dbb3`)

| Field | Record A | Record B |
|---|---|---|
| `_id` | `6b2c091438c7d9ec2bfc40d9` | `6b2cb425a33fe2c01b0b9f92` |
| Issue date | 2026-12-23 | 2026-12-24 |
| Expiry date | 2028-12-23 | 2029-12-24 |
| History entries | 2 (approval + 1 renewal) | 3 (approval + 2 approved renewals; 1 rejected renewal linked) |
| Origin application | `BF-2026-283268935` | `BF-2026-153565413` |
| Linked applications | 2 (10 document refs) | 4 (20 document refs) |
| `isDemoData` | false | false |

- **Root cause (from `BIZFLOW_COMPLIANCE_DUPLICATE_INVESTIGATION.md`):** Two separate first-time “New approval / registration” applications for the same `{business, approval}` were approved; the non-renewal approval path did not check for an existing compliance record before creating one, and no unique `{business, approval}` index exists. Each record has an independent approved origin and renewal chain, so neither is provably the sole obligation from database evidence alone.
- **Current code behavior:** Linked renewals are guarded; ambiguous unlinked renewals return 409; non-renewal applications cannot extend an existing record (`F-13`). The existing E2E/test suite enforces per-application idempotency and permits distinct obligations. `F-01` (blocking/reusing duplicate creation for repeated first-time approvals + unique index) awaits this business decision.
- **Why not auto-fixed:** Merging or deleting either record would discard approved application history, document links, audit provenance, or an expiry timeline; could break application references; and would silently resolve a business/legal decision.
- **Proposed safe resolution:**
  1. Confirm with the business/admin whether the two first-time applications represent one obligation or two, and which expiry is authoritative (2028-12-23 vs 2029-12-24).
  2. Take a fresh backup outside the workspace/version control.
  3. Rehearse on an isolated copy: archive/merge the non-canonical record while preserving full history and application/document linkage (`Application.complianceRecord`, `applicationDetails.complianceRecordId`), retaining rejected-renewal linkage intentionally.
  4. After written approval, apply to the original DB and add the `F-01` lookup guard/unique index with regression tests.
- **Status:** **No database change made.**

### D-14 / F-24 — Legacy compliance history entry missing structured references
- Record A (`6b2c091438c7d9ec2bfc40d9`) `history[0]` (“Approval recorded”) has no structured `applicationId` / `applicationNumber`; the application number `BF-2026-283268935` appears only in note text.
- Code handles this legacy shape for idempotency, but structured reporting/migration is easier once backfilled.
- **Proposed safe correction:** Backfill `applicationId` / `applicationNumber` during the approved D-13 migration while keeping the note text intact.
- **Status:** No database change made.

### D-15 — General integrity summary
- No orphaned business owner, application, document, compliance, notification or audit-actor references were found in the prior read-only audit.
- Remaining pre-existing issues are the two officer records and the duplicate compliance pair above. Those issues remain open.

---

## 3. Database Safety Confirmation

- Original `bizflow` counts identical before/after (section 1).
- All test suites used isolated databases and were prevented from running against `bizflow`:
  - Backend suite guard requires an isolated `*_test` database name; ran on `bizflow_test`.
  - Browser E2E ran against freshly seeded `bizflow_e2e_verify`, which was dropped afterward.
- No migrations, seed scripts or repair scripts were run against `bizflow`.
- `bizflow-server/backups/compliance-renewal-2026-12-24T08-23-53-362Z/` (prior backup with PII) was not deleted or modified; it remains gitignored and should be relocated outside the workspace manually.

---

## 4. Recommendations Summary

| Priority | Action | Owner |
|---|---|---|
| 1 | Decide canonical compliance record / expiry for Gupta Tech Solutions + MSME approval; backup + isolated rehearsal before any repair | Business/Admin |
| 2 | Assign active department to officer `6b2ac2dac83fd07f8ed7bf73` or deactivate | Admin |
| 3 | Leave inactive officer `6b2a387049ff8177e0c7cc06` unchanged unless reactivating | Admin |
| 4 | Backfill legacy compliance history structured refs during approved migration | Engineering (after approval) |
| 5 | Implement F-01 duplicate-creation prevention + unique index after cleanup | Engineering (after decision) |
| 6 | Relocate gitignored PII backup folder to encrypted storage outside repo | Operations |
| 7 | Schedule production DB backups + restore rehearsal on staging | Operations |

**Conclusion:** Database audit is complete and read-only; the original dataset is preserved and unchanged. All open findings are documented decisions requiring explicit approval before any write.

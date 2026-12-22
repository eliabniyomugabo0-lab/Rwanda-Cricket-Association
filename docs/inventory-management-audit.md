# Inventory Management Audit and Workbook Review

Date: 2026-12-22

## Existing Implementation

The web application is Next.js with Supabase Auth, PostgreSQL, Storage, and RLS. Inventory is currently implemented in `/inventory`, item detail routes, and server actions under `apps/web/app/(authed)/inventory`.

Existing database entities are `inventory_categories`, `inventory_items`, and `inventory_transactions`. Items contain a single on-hand `quantity`, `minimum_stock`, unit, condition, location and notes. Transactions record addition, issuance, return, adjustment, or disposal; pending movements do not change quantity. An approved movement updates quantity through a trigger that locks the item row, prevents negative stock, and protects approved transaction quantities from alteration. RLS gates viewing, item management, transactions and transaction approvals with the existing `inventory.*` permissions.

The web UI already supports item search, category/condition/low-stock filters, pagination, item create/edit, transaction recording, and pending transaction approval. It does not have a dashboard, request entities, stock request approval/issue/receipt workflow, item classifications/variants, serialised assets, assignment/return history, suppliers, audits, or a stock-import preview.

## Key Security Gap

The current transaction form can submit an issuance directly as approved. Its database trigger immediately decreases stock. That bypasses the required stock-request approval and recipient-confirmation sequence. The new workflow must block direct issuance at the database boundary and make stock decrease only when a recipient confirms an issue attached to an approved request.

## Workbook Review

Workbook inspected: `Current Stock ( 21st Jan 2026).xlsx27.xlsx` from the supplied Downloads path. It contains one worksheet (`Sheet1`), with populated inventory content from rows 7-56 and columns A-J. It has not been changed or imported.

Column observations:

| Column | Observed content | Mapping confidence |
| --- | --- | --- |
| A | Item IDs 1-24 on general stock lines | Medium; two ball rows have no IDs and named uniforms use no IDs |
| B | Item names/descriptions and player names | High for literal text, low for normalization |
| C | “B.stock(14-Nov 2025” quantities | Medium; likely opening balance, header is malformed |
| D-E | Colour, gender/design or labels such as `BLUE`, `M/W`, `NEW` | Low; mixed meanings |
| F | Notes such as `YOUTH` and `SLEEVES/SHORT` | Low; inconsistent field semantics |
| G-H | Both headers read `out`; row 56 labels these columns `N.MENS` and `EMMA & Landry` | Low; likely issue destinations, needs RCA confirmation |
| I-J | Both headers read `Current stock` | Low for I, medium for J; J date matches workbook title |

Content includes men's and women's cricket balls, 24 numbered general item rows, and named men's/women's playing-shirt sections. Examples of literal data-quality issues are `HELMENT`, `PRACTICE PANTs`, `VESTER`, `PLAYING PENT`, and repeated `PRACTICE T-SHIRT` rows with different variant notes. The named shirt roster includes quantities but no player IDs or size fields. Row 48 contains quantities with no visible item name; row 55 (`SIFA`) has base/issue values that do not reconcile clearly with its displayed current balance. Blank/zero rows and `N.MENS` / `EMMA & Landry` labels require interpretation.

The workbook has a date conflict: the title and J7 indicate 2026-01-21, while I7 converts to 2026-11-14; a separate header references 14-Nov-2025. The repeated `Current stock` labels and ambiguous `out` columns make I, G and H unsafe to auto-map. J is the best candidate for the snapshot quantity because its date matches the filename, but every row still needs validation and duplicate/variant review before import. No missing code, size, supplier, category, gender, or date will be invented.

For the 24 numbered general-stock rows (11-34), the arithmetic reconciles as:

| Source cells | Sum |
| --- | ---: |
| C (baseline quantity) | 893 |
| G (`out`) | 113 |
| H (`out`) | 125 |
| J (second `Current stock`) | 655 |
| C - G - H | 655 |

This supports J as the arithmetic closing quantity, but does not resolve its timestamp conflict. I sums to 893 and appears to repeat the baseline rather than the closing balance. Named-uniform rows are separate from the 24 numbered lines; several named women's shirt rows show 2 in C, 1 in D, but 2 in I and J, and `SIFA` has J=0. Row 48 also has I/J quantities but no corresponding name. These must remain separate exceptions in any import preview.

## Recommended Data Mapping

- General equipment, consumables, clothing and awards need an explicit item kind; existing items should remain unclassified until reviewed rather than guessed from imperfect names.
- Keep item identifiers and literal source descriptions in an import staging record. Generate internal codes only after an administrator confirms the mapping.
- Treat the workbook’s J column as a proposed snapshot quantity only; preserve C, G, H and I as source fields and present their meanings in the preview.
- Represent clothing size/colour/design and named uniform allocation as variants/allocations, not duplicate category names or fabricated people records.
- Require preview, validation errors, duplicate detection, administrator confirmation, and an import audit record. Never update existing stock implicitly.

## Proposed Phased Design

1. Add an inventory dashboard using live item, category and movement records; retain the current item directory.
2. Add stock request header/items and append-only approval events. Deny self-approval. Only approved quantities can be prepared for issue; quantities change only after recipient receipt confirmation.
3. Add explicit item kind, clothing variants, equipment assets, assignments/returns, supplier, purchase-request and stock-audit records.
4. Add an XLSX preview/import flow that preserves raw source rows and requires confirmation before creating opening-stock transactions.
5. Expand navigation, reports, notifications, RLS tests and responsive QA as each schema-backed workflow is delivered.

## Current Implementation Slice

- Added a live inventory overview above the existing directory: item types, on-hand units, low stock, pending stock requests, six-month approved issues, damaged-condition items, categories, transaction history, reorder alerts, and permission-filtered actions. Item and transaction reads are paginated; dashboard values are not hardcoded.
- Added a stock-request UI and server actions for request creation, partial approval/rejection, issue preparation, receipt confirmation and requester cancellation. New request pages are protected by `inventory.view`; mutations check their specific permission and call database functions.
- Added a filtered sidebar entry for Stock Requests and removed direct issuance from the generic stock movement form. New issuance requires an approved request and remains pending until the named recipient confirms receipt.
- Added shared input validation and tests for duplicate request lines, positive quantities, partial approvals, rejection notes and cancellation reasons.
- Added migration `00010_inventory_management_workflows.sql` for item type/reorder fields, suppliers, variants, serialized assets, stock request/approval/event history, assignments/returns, purchase requests, stock audits, permissions, RLS, notifications, audit triggers and request/receipt functions.

## Not Yet Complete

- Migration 00010 is local only and awaits explicit review/approval; no production migration was pushed and no workbook data was imported.
- No browser-level inventory workflow run was possible in the current shared session because it is unauthenticated. Local SQL linting also could not run because no local Postgres service is listening on port 54322.
- Dedicated management screens/actions remain to be built for categories, equipment/assets, variants/sizes, assignments/returns, damage/loss, suppliers, purchase requests, stock counts/audits, and workbook import preview/commit.
- The request form currently requests stock for the signed-in user and their own department. Delegated requests for another recipient are intentionally not enabled pending an RCA policy decision.
- XLSX parsing/import, category mapping, and opening-balance recording remain unimplemented. Workbook errors and possible mappings are retained above; no source values are normalized automatically.

## Migration Safety

Any schema extension should be additive and incremental, preserve existing tables, item rows, quantities and transaction history, and must not run against production without explicit approval. The existing quantity trigger and approved movement immutability should remain the stock-integrity foundation. No database migration or import has been applied by this audit.

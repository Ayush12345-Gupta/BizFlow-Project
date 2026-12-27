import test from 'node:test';
import assert from 'node:assert/strict';
import { getApprovalFormFields } from '../src/data/applicationsDemoData.js';
import { canModifyDocument } from '../src/utils/documentPermissions.js';
import { matchesSearchTerms } from '../src/utils/helpers.js';

test('F-10: getApprovalFormFields selects fields matching the selected business category', () => {
  const multiCategoryApproval = {
    categories: ['Restaurant/Food', 'Retail/Shops', 'Other'],
  };

  const retailFields = getApprovalFormFields(multiCategoryApproval, 'Retail/Shops').map((field) => field.id);
  assert.ok(retailFields.includes('outletType'));
  assert.equal(retailFields.includes('foodActivityType'), false);

  const foodFields = getApprovalFormFields(multiCategoryApproval, 'restaurant/food').map((field) => field.id);
  assert.ok(foodFields.includes('foodActivityType'));
  assert.ok(foodFields.includes('premisesType'));

  // Falls back to the approval's first category when the business category isn't in the list.
  const fallbackFields = getApprovalFormFields(multiCategoryApproval, 'Manufacturing').map((field) => field.id);
  assert.ok(fallbackFields.includes('foodActivityType'));
});

test('F-12: canModifyDocument allows edits only for Draft, Correction Required, or unlinked documents', () => {
  assert.equal(canModifyDocument(null), false);
  assert.equal(canModifyDocument({ applicationStatus: '' }), true);
  assert.equal(canModifyDocument({ applicationStatus: 'Draft' }), true);
  assert.equal(canModifyDocument({ applicationStatus: 'Correction Required' }), true);
  assert.equal(canModifyDocument({ applicationStatus: 'Submitted' }), false);
  assert.equal(canModifyDocument({ applicationStatus: 'Under Review' }), false);
  assert.equal(canModifyDocument({ applicationStatus: 'Approved' }), false);
  assert.equal(canModifyDocument({ applicationStatus: 'Rejected' }), false);
});

test('matchesSearchTerms requires every search term to match the record fields', () => {
  const record = ['E2E Supplies', 'demo@example.com', 'business', 'Retail/Shops'];
  assert.equal(matchesSearchTerms(record, '', ''), true);
  assert.equal(matchesSearchTerms(record, 'e2e', 'retail'), true);
  assert.equal(matchesSearchTerms(record, 'supplies', 'example.com', 'shops'), true);
  assert.equal(matchesSearchTerms(record, 'e2e', 'manufacturing'), false);
  assert.equal(matchesSearchTerms(record, '  E2E   RETAIL  '), true);
});

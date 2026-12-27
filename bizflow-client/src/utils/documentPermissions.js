export const DOCUMENT_EDITABLE_APPLICATION_STATUSES = ['Draft', 'Correction Required'];

export function canModifyDocument(doc) {
  if (!doc) return false;
  if (!doc.applicationStatus) return true;
  return DOCUMENT_EDITABLE_APPLICATION_STATUSES.includes(doc.applicationStatus);
}

export default canModifyDocument;

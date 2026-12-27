export function formatDate(value) {
  if (!value) return '';

  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value;

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(dateValue));
}

export function matchesSearchTerms(values, ...terms) {
  const tokens = terms
    .flatMap((term) => String(term ?? '').split(/\s+/))
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = (Array.isArray(values) ? values : [values])
    .filter((value) => value !== undefined && value !== null)
    .map((value) => String(value))
    .join(' ')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

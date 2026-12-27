const EXPECTED_4XX_CONSOLE = /Failed to load resource: the server responded with a status of 4\d\d/i;

export function trackConsoleIssues(page, issues, isExpected = () => false) {
  page.on('console', (message) => {
    const type = message.type();
    if (type !== 'error' && type !== 'warning') return;
    const text = message.text();
    if (EXPECTED_4XX_CONSOLE.test(text)) return;
    const location = typeof message.location === 'function' ? message.location() : null;
    const entry = `${type}: ${text}${location?.url ? ` (${location.url})` : ''}`;
    if (isExpected(entry)) return;
    issues.push(entry);
  });
}

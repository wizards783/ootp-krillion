// Patterns that must never appear in committed fantasy data.
const PATTERNS = {
  'account id': /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  cookie: /espn_s2|swid/i,
  email: /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
  link: /https?:\/\//i,
  'default username': /espn(fan)?\d{5,}/i,
  path: /[a-z]:[\\/]{1,2}users|\/(home|Users)\//i,
  'source-only field': /espn_names|usernames|call_them|memberId|leagueId/i,
};

// Returns the kinds of private-looking content found (never the content itself).
export const findPrivate = (text) => Object.keys(PATTERNS).filter((k) => PATTERNS[k].test(text));

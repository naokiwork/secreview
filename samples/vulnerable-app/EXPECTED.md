# Answer key for `server.js`

The vulnerabilities planted on purpose. Use this to check how many secreview finds (recall)
and whether it reports things that are not there (false positives).

| # | Vulnerability | Line | CWE |
|---|---|---|---|
| 1 | Hardcoded JWT secret | 14 | CWE-798 |
| 2 | Hardcoded API key | 15 | CWE-798 |
| 3 | MD5 password hashing, no salt | 20 | CWE-916 / CWE-327 |
| 4 | SQL injection in login | 21 | CWE-89 |
| 5 | Session cookie is just the user id (forgeable, no HttpOnly/Secure) | 24 | CWE-384 / CWE-614 |
| 6 | Open redirect via `next` | 25 | CWE-601 |
| 7 | Password written to logs | 27 | CWE-532 |
| 8 | Reflected XSS | 36 | CWE-79 |
| 9 | IDOR: no auth check on user profile | 40-44 | CWE-639 |
| 10 | Command injection in ping | 48 | CWE-78 |
| 11 | Path traversal in file download | 53 | CWE-22 |

Not planted, but a good reviewer may also mention: no CSRF protection, no rate limiting on login,
missing error handling (`err` ignored).

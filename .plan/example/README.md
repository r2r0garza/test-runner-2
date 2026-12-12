# Try to fool the specs

This self-contained example represents the output of authoring. Both tickets, the application and the defects are fictional. The specs were written for this demonstration. No tracker, AI CLI, account or live site is involved.

Open a terminal in this directory with Node 22 or 24 and npm. Run these commands individually on macOS, Windows or Linux with Playwright's browser prerequisites installed.

```text
npm ci
npx playwright install chromium
npm test
npm run prove
```

To run only the bug reproducer, use `npm test -- gh-library-17`. The normal suite starts a loopback site on port 43827. Leave DEMO_URL unset for this mode. The proof harness supplies its own loopback URLs on ephemeral ports.

| Synthetic source | Extracted promise | Independent test | Deliberate fault |
|---|---|---|---|
| ADO acme/Books #42, story rev 3, AC1 | After a filtered search, Clear restores the full ordered catalog and the filter stays empty after reload. | [ado-books-42](tests/ado-books-42.spec.ts) | Clear retains Atlas |
| GitHub acme/library #17, bug, body + comment C4 | Searching for C++ & Me must preserve the literal title in the results heading and shared query string. Reopening the URL must return only that title. | [gh-library-17](tests/gh-library-17.spec.ts) | Raw query concatenation loses punctuation, or a repeated visit returns the wrong book |

The [shared action](support/library.ts) knows how to search. Each test owns its expected outcome. The [site](support/site.mjs) knows how to introduce a fault. The specs have no access to that switch. The three titles and their order are controlled fixture data.

[prove.mjs](prove.mjs) runs both specs against each variant, inspects the Playwright JSON report and checks the process exit code. Each broken variant must fail exactly one test with the named assertion and pass the other. The fixed variant must pass both. A missing browser, skipped test, wrong failure or green run on broken code fails the experiment. Expect two assertion timeouts during the proof. Playwright may replace the previous run's test-results directory.

Try weakening the bug test to check only that a heading exists and removing the URL and result assertions. The fixed site still passes, but the proof should reject the suite. Restore the test afterward.

This demonstrates sensitivity to three specific regressions. It doesn't establish production reliability, implement ticket ingestion or certify portability across OSes.

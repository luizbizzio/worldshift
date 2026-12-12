# Security policy

## Reporting a vulnerability

Please report security problems privately, not in public issues or pull requests.

Use GitHub's private reporting: open the **Security** tab of this repository and choose **Report a vulnerability**, or go straight to <https://github.com/luizbizzio/worldshift/security/advisories/new>. If you cannot use GitHub, write to contact@worldshift.org with the same details.

Include what you found, the page or file involved, steps to reproduce it and the impact you expect. A short proof of concept helps. We aim to answer within 7 days and to fix confirmed problems as soon as we can; please give us a reasonable time to do that before disclosing it. We will credit you in the fix if you wish.

We will not take action against anyone who reports in good faith, stays within the scope below and does not access, change or delete data that is not their own.

## Scope

WorldShift is a static website with no backend and no user accounts. Relevant reports include, for example:

- script injection through URLs, query strings or data files, including the embeddable views under `/embed/`
- a weakness in the Content Security Policy or the other response headers
- a way to make the site frame, load or send data to a third party it should not
- an unexpected request to a third party, or a leak of the visitor's data
- a problem in the build, data-update or GitHub workflows, or in the integrity checks (`SHA256SUMS`)

The embeddable views (`/embed/…`) are the only pages meant to be shown inside another site's frame; framing of any other page is a bug.

## Out of scope

- Wrong or outdated data, or a translation mistake: open a normal issue instead.
- Denial of service and automated scanner output without a demonstrated impact.
- Missing headers on files that are not pages, and best-practice advice with no concrete attack.
- Problems in the services the site links to, such as the sources of the live maps.

## Supported versions

Only the current version published at worldshift.org and the main branch receive fixes.

# Shared guestbook: setup for Justin

About 15 minutes, once. Nothing here costs money on Vercel Hobby or GitHub Free. Sources for every step: `DOCS-INGEST.md` (same folder). Design: DESIGN 6.14 Storage and Shared marks.

What you end up with: a visitor locks in a mark, it shows for them at once, GitHub emails you an issue titled `mark: <name>`, the visitor gets a link to their mark (`/<scene>?mark=<issue number>#guestbook`), and once the redeploy finishes the mark is on the site for everyone. How long that takes is UNVERIFIED until the smoke test below records it. To take one down, close the issue.

## 1. GitHub token (for the function and the build)

1. GitHub, Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token.
2. Name `guestbook`. Expiration: 1 year (put a reminder in your calendar a week before).
3. Resource owner: `bon3head`. Repository access: Only select repositories, `PersonalSite`.
4. Repository permissions: Issues, Read and write. Leave everything else at No access (Metadata read comes along by itself).
5. Generate, copy the token. You only see it once.

## 2. Label

On the repo: Issues, Labels, New label, name `guestbook`. Any color.

## 3. Vercel environment variables

Vercel, project `justin-poli-astryx`, Settings, Environment Variables. Add each for **Production only** (so previews never file public marks), and tick **Sensitive** on the first two:

| Name | Value |
|---|---|
| `GUESTBOOK_TOKEN` | the token from step 1 |
| `GUESTBOOK_SALT` | any long random string, for example the output of `openssl rand -hex 32` |
| `GUESTBOOK_REPO` | `bon3head/PersonalSite` (optional, this is the default) |
| `GUESTBOOK_ORIGINS` | your extra domains if the site answers on more than one, comma separated, like `https://example.com,https://www.example.com` (optional; the function always accepts its own host) |

## 4. Deploy Hook and the Action

1. Vercel, project Settings, Git, Deploy Hooks. Name `guestbook`, branch: the branch Vercel deploys to production. Create, copy the URL (it is a secret: anyone with it can start a deploy).
2. GitHub repo, Settings, Secrets and variables, Actions, New repository secret: `VERCEL_GUESTBOOK_HOOK` = that URL.
3. The workflow file is `.github/workflows/guestbook-deploy.yml`. GitHub runs issue workflows only from the **default branch** (`main`), so it must be on `main` to fire, even if production deploys from another branch.
4. If the secret is missing, the run now fails with a red X and the error `VERCEL_GUESTBOOK_HOOK is not set` (it used to pass silently), so a mark that never deploys shows up in Actions.

## 5. Rate limit rule (Vercel Firewall)

Vercel, project, Firewall, Configure, New Rule:

- Name `guestbook sign`.
- If: Request Path, equals, `/api/sign`.
- Then: Rate Limit, Fixed Window, 600 seconds, 5 requests, key IP, action Too Many Requests (429).
- Save, Review Changes, Publish.

Hobby allows one rate limit rule per project, and this is it. The function also caps each visitor at 3 marks a day and the whole site at 30 a day.

## 6. Smoke test (after the PR merges and deploys)

Use two browsers: your phone (the writer) and a private window on another device (the reader). Write down each result; the receipts doc asks for them.

1. Phone: open the production site on LeafLink, Contact, Leave a mark. Before you type, the line above Lock in should read "heads up: your name and line can show up publicly here and in the site's github issues." Sign as `test` with a line.
2. The note first reads "sending it over", then "your mark's saved as a github issue. everyone else sees it after the site rebuilds." with a "see your mark" link. Record the link's number.
3. GitHub: a new issue `mark: test` with the `guestbook` label, filed by you, with the same number.
4. Phone, at once: open the link. It should read "not on the shared list right now. if you just signed, the site may still be rebuilding." (the build has not run yet). Record the time.
5. Actions: a `guestbook deploy` run, waiting 60 seconds, then calling the hook; the log shows `deploy hook 200` (or 201) and `"state":"PENDING"`. Then Vercel: a new production deployment. Record when it is Ready.
6. Private window: open the same link. Tap "check again" until it reads `test` and your line with "it's on the shared list :D". Tap "show it on the field": the sheet closes, the `test` pin lands on the field with its line open. Record the time from step 2 to this.
7. Close the issue. After the next deploy, "check again" in the private window reads "not on the shared list right now. if you just signed, the site may still be rebuilding.". On the phone, your own pin is still there; tap it: it says "from this browser" and still links to the mark.
8. Try a link as the line (`see example.com`): the note should read "can you edit that? plain words only, no links or contact info." and no issue appears. "edit mark" brings both fields back.

If step 2 says "Sharing could not be confirmed. If your mark does not appear later, sign again.", the function did not answer with a filed issue: check the Vercel function logs for `/api/sign` (they show only a status and a reason word, never the token or IP).

## 7. Day to day

- Each new mark is a GitHub email. Ignore the good ones. Close the bad ones; the site updates in about two minutes.
- To block a word for good: add it to `api/_words.js` (BLOCK list) in a PR.
- Token expires in a year: make a new one the same way and replace `GUESTBOOK_TOKEN`, then redeploy. While it is expired, new marks stay in each visitor's browser, and a build cannot read the issues, so it ships the committed empty list (marked as not read from GitHub, so mark links say "The shared list could not be read.") and shared pins disappear until the new token is in.
- To turn sharing off: delete `GUESTBOOK_TOKEN` in Vercel and redeploy. The function answers 503, visitors see "Sharing could not be confirmed. If your mark does not appear later, sign again.", shared pins leave the site, and every mark link reads "The shared list could not be read." Your issues stay as a record.
- A mark link cannot say why a mark is gone: a closed issue, a mark older than the newest 500, and a build that has not run yet all read "not on the shared list right now. if you just signed, the site may still be rebuilding.".

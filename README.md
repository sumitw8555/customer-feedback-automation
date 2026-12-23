# Customer Feedback Landing Page with Automated Email Response

A responsive feedback page built with HTML, CSS and JavaScript. Google Apps Script stores submissions in Google Sheets and sends personalized thank-you messages through Gmail.

## Current status

The code is implemented locally. No Google account has been connected, no deployment has been created and no real email has been sent. The endpoint is blank and email sending defaults to disabled. Setup requires a Google account with access to Sheets, Apps Script and Gmail. No paid service is required, subject to Google account eligibility and quotas.

## Files

| File | Purpose |
| --- | --- |
| frontend/index.html | Landing page, accessible form labels and status region |
| frontend/css/styles.css | Responsive layout, visual styling and focus states |
| frontend/js/config.js | Public web app URL, initially blank |
| frontend/js/app.js | Client validation, submission IDs, retries and UI states |
| apps-script/Code.gs | Validation, Sheets storage, duplicate protection and Gmail workflow |
| apps-script/appsscript.json | Apps Script runtime and project settings |
| docs/architecture.md | Request flow, status meanings and limitations |
| tests/backend.test.cjs | Local tests with mocked Google services |
| .gitignore | Excludes common private configuration and generated files |
| README.md | Setup, deployment and verification guide |

## Preview locally

From the project directory, run the following if Python is installed.

~~~sh
python -m http.server 8000 --directory frontend
~~~

Open http://localhost:8000. The form validates locally. A valid submission shows a configuration message until an endpoint is set. You can also use any static file server. Use HTTPS for a hosted site.

## Configure Google Sheets and Apps Script

These steps are for the project owner to perform when ready. They create a live endpoint only when you explicitly deploy it.

1. Create a private spreadsheet at https://sheets.google.com. Copy the ID between /d/ and /edit in its URL. Keep the sheet private and grant access only to authorized reviewers.
2. Open https://script.google.com and create a new project. Replace the contents of Code.gs with apps-script/Code.gs.
3. In Project Settings, enable the option to show the appsscript.json manifest in the editor. Replace its contents with apps-script/appsscript.json.
4. In Project Settings, under Script Properties, add the following keys and values. Save the properties.

   | Property | Value |
   | --- | --- |
   | SPREADSHEET_ID | The spreadsheet ID from step 1 |
   | SHEET_NAME | Feedback |
   | EMAIL_ENABLED | false |
   | MAX_DAILY_EMAILS | 50 |

   Only SPREADSHEET_ID is required. The other values shown are defaults. Properties are strings. Keep them in Apps Script and out of the frontend.
5. In the editor, select setupSheet and click Run. Review the Google authorization screen and authorize the project under the account that owns or can edit the spreadsheet. GmailApp requires Gmail permission. The function creates the Feedback tab and its headers if absent. Existing tabs must have the expected headers.
6. Open the spreadsheet and verify the headers. Do not rename, reorder or edit the header row. Restrict access because submissions contain personal information.

## Deploy when ready

1. In Apps Script, select Deploy > New deployment > Web app.
2. Set Execute as to the deploying account. Choose the intended access level. A public website generally needs Anyone, if available under your account or organization policy. If anonymous access is unavailable, consult your administrator before proceeding.
3. Click Deploy and complete any authorization prompts. Copy the web app URL ending in /exec. The /dev test URL is for editors and is not the production endpoint.
4. Set endpoint in frontend/js/config.js to the /exec URL. This URL is public and is not a credential. Never add OAuth tokens, passwords or spreadsheet IDs to frontend files.
5. Serve the frontend locally and submit a test entry while EMAIL_ENABLED remains false. Verify a single new row and DISABLED status. Check that the browser receives the JSON response. Apps Script redirects content responses to a Google-hosted URL. If the request fails, check deployment access, authorization and browser network errors. Do not use no-cors, which prevents reading the result.
6. When you separately authorize real email testing, set EMAIL_ENABLED to true in Script Properties. Submit using a mailbox you control. GmailApp sends from the deploying account. Confirm the SENT status and inbox receipt. Set the property back to false to pause sending.
7. For a live site, upload the contents of frontend/ to a static HTTPS host such as GitHub Pages using its free offering if available. Keep the css/ and js/ paths intact. Verify the hosted page and access settings. No hosting or deployment is performed by this project.

For code changes, use Deploy > Manage deployments > Edit > New version > Deploy. Script Property changes do not require a new version. Keep the existing /exec URL unless creating a new deployment.

## Verify behavior

- Invalid fields should show inline messages and should not be sent.
- A valid submission with email disabled should produce one row and a saved message.
- A failed network request can be retried without editing the form. The page reuses the same ID while it remains open. A repeated ID returns the stored status without sending again.
- A new submission after success receives a new ID, even for the same email address.
- Run the local mocked backend tests with Node.js if installed.

~~~sh
node tests/backend.test.cjs
~~~

These tests do not connect to Google or send email. Real integration and browser cross-origin behavior must be verified after deployment.

## Email status and operations

SENT means Gmail accepted the send call. It does not guarantee inbox delivery. DISABLED means sending was off. LIMIT_REACHED means the daily application cap was reached. SENDING means a send was reserved but its outcome may be uncertain. UNKNOWN means the Gmail call threw an error and its outcome needs review. The script never automatically resends a stored ID.

Review uncertain entries against Gmail Sent mail before any manual action. There is no automatic retry queue. Google Sheets and Gmail do not share a transaction, so exactly-once delivery cannot be guaranteed across failures. Browser refreshes or edits after an unconfirmed request can create a new ID and potentially another email. Check the sheet before submitting again in that situation.

A public endpoint can be abused. The daily cap limits send attempts, and Google quotas also apply. Before a broad public launch, assess spam protection, retention, privacy notices and access controls. This implementation has no user authentication or CAPTCHA. The sheet and Apps Script execution logs should be reviewed by the owner.

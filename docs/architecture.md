# Architecture

## Components

The static frontend collects the name, email, phone and feedback. It validates fields, shows progress and displays the backend result. The public endpoint URL is configured in js/config.js.

Apps Script validates the request independently, reads Script Properties and uses a script lock to serialize processing. Google Sheets stores the submission ID, payload fingerprint, customer fields and email status. GmailApp sends a plain-text personalized thank-you when sending is enabled.

## Request flow

1. The browser generates a random 128-bit submission ID for a valid form. An unchanged retry uses the same ID while the page remains open.
2. The browser posts JSON as text/plain to the web app. This avoids a preflight request. Apps Script returns a JSON content response.
3. Under the script lock, the backend checks the ID and fingerprint. A matching stored ID returns its status. A different payload with the same ID is rejected.
4. For a new ID, the backend writes the row and flushes it before sending. When enabled and below the daily cap, it records SENDING before calling Gmail.
5. The backend records SENT or UNKNOWN. If execution stops after reservation, SENDING remains for manual review. The browser shows the result.

## Duplicate protection and limits

The same email address may submit repeatedly. Each new submission gets its own ID. A stored ID is never sent again by the application. The script lock prevents concurrent requests in the same script from creating duplicate rows. The fingerprint detects accidental reuse of an ID with different content.

Gmail and Sheets cannot be updated atomically. A send can succeed even if a later update fails. Review SENDING and UNKNOWN manually. A SENT status means the Gmail call returned successfully and does not prove delivery. IDs are held in page memory, so a refresh or changed form after an uncertain request can lead to a new submission. The daily cap counts SENDING, SENT and UNKNOWN attempts by UTC date. Disabled and capped submissions remain stored without sending.

## Configuration and privacy

Script Properties hold the spreadsheet ID, sheet name, email switch and daily cap. Only the public web app URL belongs in frontend configuration. The spreadsheet is private. The backend escapes formula-like leading characters before storing user text in cells. Public access can be abused, so review abuse controls and data retention before a broad launch.

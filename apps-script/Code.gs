/**
 * Customer feedback web app.
 * Configure Script Properties before deployment. Email is disabled by default.
 */
const HEADERS = [
  'Submission ID', 'Fingerprint', 'Submitted UTC', 'Full name', 'Email',
  'Phone', 'Feedback', 'Email status', 'Email updated UTC', 'Email detail'
];

function doPost(e) {
  let lock;
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string' ||
        e.postData.contents.length > 16000) {
      return json_({ ok: false, message: 'Invalid request.' });
    }
    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (error) {
      return json_({ ok: false, message: 'Invalid request format.' });
    }
    const validation = validate_(body);
    if (!validation.ok) return json_(validation);
    const data = validation.data;
    const fingerprint = fingerprint_(data);
    const config = config_();

    lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) {
      return json_({ ok: false, message: 'The service is busy. Retry with the same form.' });
    }
    const sheet = sheet_(config);
    const row = findSubmission_(sheet, body.submissionId);
    if (row) {
      if (sheet.getRange(row, 2).getValue() !== fingerprint) {
        return json_({ ok: false, message: 'This submission ID belongs to different feedback.' });
      }
      // Never resend for a stored ID, including uncertain or interrupted sends.
      return json_({ ok: true, emailStatus: sheet.getRange(row, 8).getValue(), duplicate: true });
    }

    const now = new Date().toISOString();
    const nextRow = sheet.getLastRow() + 1;
    const status = config.emailEnabled ? 'SENDING' : 'DISABLED';
    const allowed = !config.emailEnabled || withinDailyLimit_(sheet, config.dailyLimit, now);
    const initialStatus = allowed ? status : 'LIMIT_REACHED';
    const record = sheet.getRange(nextRow, 1, 1, HEADERS.length);
    // Preserve IDs, phone numbers and ISO timestamps as text.
    record.setNumberFormat('@');
    record.setValues([[
      body.submissionId, fingerprint, now, safeCell_(data.fullName), safeCell_(data.email),
      safeCell_(data.phone), safeCell_(data.feedbackText), initialStatus, now,
      initialStatus === 'LIMIT_REACHED' ? 'Daily sending cap reached.' : ''
    ]]);
    // Commit the reservation before calling Gmail. An interrupted send stays SENDING.
    SpreadsheetApp.flush();
    if (initialStatus !== 'SENDING') {
      return json_({ ok: true, emailStatus: initialStatus });
    }

    let emailStatus = 'SENT';
    let detail = '';
    try {
      GmailApp.sendEmail(data.email, 'Thank you for your feedback',
        'Hello ' + data.fullName + ',\n\n' +
        'Thank you for sharing your experience with us. We appreciate your feedback:\n\n' +
        data.feedbackText + '\n\nYour input helps us improve.\n\nThe Customer Experience Team');
    } catch (error) {
      // A thrown error does not prove that Gmail never accepted the message.
      emailStatus = 'UNKNOWN';
      detail = 'Gmail call failed or delivery could not be confirmed. Review manually.';
    }
    sheet.getRange(nextRow, 8, 1, 3).setValues([[
      emailStatus, new Date().toISOString(), detail
    ]]);
    SpreadsheetApp.flush();
    return json_({ ok: true, emailStatus: emailStatus });
  } catch (error) {
    // Avoid returning private configuration or submitted data to the browser.
    console.error('Feedback processing failed: ' + error.name);
    return json_({ ok: false, message: 'The service could not confirm your submission. Retry with the same form.' });
  } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}

function config_() {
  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = props.getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) throw new Error('SPREADSHEET_ID is required');
  const limit = Number(props.getProperty('MAX_DAILY_EMAILS') || '50');
  if (!Number.isInteger(limit) || limit < 1 || limit > 10000) {
    throw new Error('Invalid MAX_DAILY_EMAILS');
  }
  return {
    spreadsheetId: spreadsheetId,
    sheetName: props.getProperty('SHEET_NAME') || 'Feedback',
    emailEnabled: props.getProperty('EMAIL_ENABLED') === 'true',
    dailyLimit: limit
  };
}

// Run manually once from the Apps Script editor to authorize and prepare the sheet.
function setupSheet() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    sheet_(config_());
  } finally {
    lock.releaseLock();
  }
}

function sheet_(config) {
  const book = SpreadsheetApp.openById(config.spreadsheetId);
  const sheet = book.getSheetByName(config.sheetName) || book.insertSheet(config.sheetName);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  } else {
    const existing = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
    if (existing.join('|') !== HEADERS.join('|')) throw new Error('Unexpected sheet headers');
  }
  return sheet;
}

function findSubmission_(sheet, id) {
  if (sheet.getLastRow() < 2) return 0;
  const cell = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(id).matchEntireCell(true).matchCase(true).findNext();
  return cell ? cell.getRow() : 0;
}

function withinDailyLimit_(sheet, limit, now) {
  if (sheet.getLastRow() < 2) return true;
  const rows = sheet.getRange(2, 8, sheet.getLastRow() - 1, 2).getValues();
  const today = now.slice(0, 10);
  const attempts = rows.filter(function (row) {
    return ['SENDING', 'SENT', 'UNKNOWN'].indexOf(row[0]) !== -1 &&
      String(row[1]).slice(0, 10) === today;
  }).length;
  return attempts < limit;
}

function validate_(body) {
  if (!body || typeof body !== 'object' ||
      typeof body.submissionId !== 'string' || !/^[a-f0-9]{32}$/.test(body.submissionId)) {
    return { ok: false, message: 'Invalid submission ID.' };
  }
  const keys = ['fullName', 'email', 'phone', 'feedbackText'];
  if (keys.some(function (key) { return typeof body[key] !== 'string'; })) {
    return { ok: false, message: 'All fields are required.' };
  }
  const data = {};
  keys.forEach(function (key) { data[key] = body[key].trim(); });
  const digits = data.phone.replace(/\D/g, '');
  if (data.fullName.length < 2 || data.fullName.length > 100 ||
      /[\x00-\x1f\x7f]/.test(data.fullName) ||
      data.email.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(data.email) ||
      /[\x00-\x1f\x7f]/.test(data.email) ||
      data.phone.length > 30 || !/^\+?[\d\s().-]+$/.test(data.phone) ||
      digits.length < 7 || digits.length > 15 ||
      data.feedbackText.length < 10 || data.feedbackText.length > 2000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data.feedbackText)) {
    return { ok: false, message: 'Please check the name, email, phone and feedback fields.' };
  }
  return { ok: true, data: data };
}

function fingerprint_(data) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify(data), Utilities.Charset.UTF_8);
  return digest.map(function (byte) { return ('0' + (byte & 255).toString(16)).slice(-2); }).join('');
}

function safeCell_(value) {
  // Prevent user input from becoming a spreadsheet formula.
  return /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

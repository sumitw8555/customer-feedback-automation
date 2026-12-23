'use strict';
// Run with: node tests/backend.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8').replace(/^\uFEFF/, '');
let rows, sends, properties, failSend, locked;
function reset() {
  rows = [];
  sends = [];
  properties = { SPREADSHEET_ID: 'test', EMAIL_ENABLED: 'true', MAX_DAILY_EMAILS: '50' };
  failSend = false;
  locked = false;
}
const sheet = {
  getLastRow() { return rows.length; },
  setFrozenRows() {},
  getRange(r, c, height = 1, width = 1) {
    return {
      setNumberFormat() { return this; },
      setValues(values) {
        values.forEach((line, i) => {
          if (!rows[r - 1 + i]) rows[r - 1 + i] = [];
          line.forEach((value, j) => { rows[r - 1 + i][c - 1 + j] = value; });
        });
      },
      getValues() {
        return Array.from({ length: height }, (_, i) =>
          Array.from({ length: width }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? ''));
      },
      getValue() { return (rows[r - 1] || [])[c - 1]; },
      createTextFinder(id) {
        return {
          matchEntireCell() { return this; },
          matchCase() { return this; },
          findNext() {
            const index = rows.findIndex((line, i) => i >= r - 1 && i < r - 1 + height && line[c - 1] === id);
            return index < 0 ? null : { getRow: () => index + 1 };
          }
        };
      }
    };
  }
};
const context = vm.createContext({
  console: { error() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] || null }) },
  LockService: { getScriptLock: () => ({
    tryLock() { if (locked) return false; locked = true; return true; },
    hasLock() { return locked; },
    releaseLock() { locked = false; }
  }) },
  SpreadsheetApp: {
    openById: () => ({ getSheetByName: () => sheet }),
    flush() {}
  },
  GmailApp: { sendEmail(...args) { sends.push(args); if (failSend) throw new Error('test'); } },
  Utilities: {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (algorithm, value) => Array.from(crypto.createHash(algorithm).update(value).digest())
  },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: text => ({ setMimeType() { return { text }; } })
  }
});
vm.runInContext(source, context);
const sample = {
  submissionId: 'a'.repeat(32), fullName: 'Alex Morgan', email: 'alex@example.com',
  phone: '+1 555 123 4567', feedbackText: 'The support team was helpful.'
};
function post(data) {
  return JSON.parse(context.doPost({ postData: { contents: JSON.stringify(data) } }).text);
}
reset();
assert.equal(post(sample).emailStatus, 'SENT');
assert.equal(sends.length, 1);
assert.ok(sends[0][2].includes(sample.fullName) && sends[0][2].includes(sample.feedbackText));
assert.equal(post(sample).duplicate, true);
assert.equal(sends.length, 1);
assert.equal(post({ ...sample, feedbackText: 'Different feedback here.' }).ok, false);
assert.equal(post({ ...sample, submissionId: 'b'.repeat(32) }).emailStatus, 'SENT');
assert.equal(sends.length, 2);
assert.equal(rows.length, 3);
assert.equal(locked, false);

reset();
properties.EMAIL_ENABLED = 'false';
assert.equal(post(sample).emailStatus, 'DISABLED');
assert.equal(sends.length, 0);

reset();
failSend = true;
assert.equal(post(sample).emailStatus, 'UNKNOWN');
assert.equal(post(sample).emailStatus, 'UNKNOWN');
assert.equal(sends.length, 1);

reset();
properties.MAX_DAILY_EMAILS = '1';
assert.equal(post(sample).emailStatus, 'SENT');
assert.equal(post({ ...sample, submissionId: 'b'.repeat(32) }).emailStatus, 'LIMIT_REACHED');
assert.equal(sends.length, 1);

reset();
assert.equal(post({ ...sample, email: 'a,b@example.com' }).ok, false);
assert.equal(post({ ...sample, submissionId: 'bad' }).ok, false);
assert.equal(post({ ...sample, feedbackText: 'short' }).ok, false);
assert.equal(rows.length, 0);
assert.equal(context.safeCell_('=SUM(A1)').charAt(0), "'");
locked = true;
assert.equal(post(sample).ok, false);
assert.equal(rows.length, 0);
console.log('Backend tests passed (mock services only).');

'use strict';

const form = document.querySelector('#feedback');
const submit = document.querySelector('#submit');
const label = document.querySelector('#button-label');
const spinner = document.querySelector('.spinner');
const notice = document.querySelector('#notice');
const fields = ['fullName', 'email', 'phone', 'feedbackText'];
let pending = null;
let busy = false;

function showNotice(message, type) {
  notice.textContent = message;
  notice.className = 'notice ' + type;
  notice.hidden = false;
}

function readValues() {
  const values = {};
  fields.forEach(function (name) {
    values[name] = document.getElementById(name).value.trim();
  });
  return values;
}

function validate(values) {
  const errors = {};
  if (values.fullName.length < 2 || values.fullName.length > 100) {
    errors.fullName = 'Enter a name between 2 and 100 characters.';
  }
  if (values.email.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(values.email)) {
    errors.email = 'Enter a valid email address.';
  }
  const digits = values.phone.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]+$/.test(values.phone) || digits.length < 7 || digits.length > 15 || values.phone.length > 30) {
    errors.phone = 'Enter a valid phone number with 7 to 15 digits.';
  }
  if (values.feedbackText.length < 10 || values.feedbackText.length > 2000) {
    errors.feedbackText = 'Enter feedback between 10 and 2,000 characters.';
  }
  fields.forEach(function (name) {
    const input = document.getElementById(name);
    document.getElementById(name + '-error').textContent = errors[name] || '';
    input.setAttribute('aria-invalid', errors[name] ? 'true' : 'false');
  });
  return fields.find(function (name) { return errors[name]; });
}

function newId() {
  // getRandomValues works on HTTPS and localhost without an external library.
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
}

function setBusy(value) {
  busy = value;
  submit.disabled = value;
  fields.forEach(function (name) { document.getElementById(name).readOnly = value; });
  spinner.hidden = !value;
  label.textContent = value ? 'Submitting…' : 'Submit feedback';
  form.setAttribute('aria-busy', String(value));
}

fields.forEach(function (name) {
  document.getElementById(name).addEventListener('input', function () {
    this.removeAttribute('aria-invalid');
    document.getElementById(name + '-error').textContent = '';
  });
});

form.addEventListener('submit', async function (event) {
  event.preventDefault();
  if (busy) return;
  notice.hidden = true;
  const values = readValues();
  const invalid = validate(values);
  if (invalid) {
    document.getElementById(invalid).focus();
    showNotice('Please correct the highlighted fields.', 'error');
    return;
  }
  const endpoint = window.FEEDBACK_CONFIG && window.FEEDBACK_CONFIG.endpoint;
  if (!endpoint || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint)) {
    showNotice('The feedback service is not configured yet. Please try again after setup.', 'info');
    return;
  }
  const snapshot = JSON.stringify(values);
  if (!pending || pending.snapshot !== snapshot) {
    pending = { id: newId(), snapshot: snapshot };
  }
  setBusy(true);
  const controller = new AbortController();
  const timeout = setTimeout(function () { controller.abort(); }, 45000);
  try {
    // A plain-text request avoids a CORS preflight with Apps Script.
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ submissionId: pending.id }, values)),
      signal: controller.signal
    });
    if (!response.ok) throw new Error('HTTP error');
    const result = await response.json();
    if (!result.ok) {
      showNotice(result.message || 'Your feedback could not be processed.', 'error');
      return;
    }
    form.reset();
    pending = null;
    fields.forEach(function (name) { document.getElementById(name).removeAttribute('aria-invalid'); });
    if (result.emailStatus === 'SENT') {
      showNotice('Thank you! Your feedback was saved and a thank-you email was sent.', 'success');
    } else {
      const messages = {
        DISABLED: 'Email sending is currently disabled.',
        LIMIT_REACHED: 'The daily email sending limit has been reached.',
        SENDING: 'Email delivery could not be confirmed. Please contact the site owner if needed.',
        UNKNOWN: 'Email delivery could not be confirmed. Please contact the site owner if needed.'
      };
      showNotice('Your feedback was saved. ' + (messages[result.emailStatus] || 'Email status is unavailable.'), 'info');
    }
  } catch (error) {
    // Keep the same ID for an unchanged retry, even if the response was lost.
    showNotice('We could not confirm the submission. Retry without changing the form to avoid duplicate processing.', 'error');
  } finally {
    clearTimeout(timeout);
    setBusy(false);
  }
});

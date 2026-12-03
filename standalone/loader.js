import { gunzipSync } from 'fflate';

const payload = document.getElementById('distill-app-payload');
try {
  const bytes = Uint8Array.from(atob(payload.textContent), character => character.charCodeAt(0));
  const source = new TextDecoder().decode(gunzipSync(bytes));
  const script = document.createElement('script');
  script.textContent = source;
  payload.replaceWith(script);
} catch {
  document.getElementById('app').textContent =
    'Distill Pets could not open this file. Download a fresh copy and open it in a current browser.';
}

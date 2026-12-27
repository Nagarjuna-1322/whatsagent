const fs = require('node:fs');
const assert = require('node:assert/strict');

const frontend = process.env.WA_FRONTEND_ORIGIN;
if (frontend) assert(/^https:\/\/[a-z0-9.-]+$/.test(frontend) && new URL(frontend).origin === frontend,
  'WA_FRONTEND_ORIGIN must be the stable HTTPS site origin');
const origin = process.env.WA_BACKEND_ORIGIN;
assert(origin && /^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin) && new URL(origin).origin === origin,
  'Set WA_BACKEND_ORIGIN to the HTTPS origin of your WhatsAgent server, without a trailing slash');

fs.mkdirSync('dist', {recursive:true});
const files = ['app.js', 'classifier.js', 'hills.svg', 'index.html', 'style.css'];
for (const item of fs.readdirSync('dist', {withFileTypes:true})) {
  assert(item.isFile() && files.includes(item.name), 'Unexpected item in dist: ' + item.name);
}
for (const file of ['app.js', 'style.css', 'hills.svg']) fs.copyFileSync('public/' + file, 'dist/' + file);
fs.copyFileSync('src/classifier.js', 'dist/classifier.js');
const html = fs.readFileSync('public/index.html','utf8');
assert(html.includes('<head>'));
const google = process.env.WA_GOOGLE_CLIENT_ID;
if (google) assert(/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(google));
const gis = 'https://accounts.google.com';
const policy = "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src "
  + origin + ' ' + origin.replace('https:', 'wss:') +
  (google ? ' ' + gis + '; script-src \'self\' ' + gis + '/gsi/client; frame-src ' + gis + '; style-src \'self\' \'unsafe-inline\' ' + gis : '');
fs.writeFileSync('dist/index.html', html.replace('<head>', '<head>' +
  (google ? '<meta name="google-client" content="' + google + '">' : '') +
  (frontend ? '<meta name="frontend" content="' + frontend + '">' : '') + '<meta name="backend" content="' + origin +
  '"><meta http-equiv="Content-Security-Policy" content="' + policy + '">'));

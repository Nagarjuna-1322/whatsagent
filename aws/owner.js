const { randomBytes } = require('node:crypto');
const { registerUser } = require('../src/auth');

if (!process.env.WA_DATA_DIR || !process.stdout.isTTY) throw Error('Run interactively on the server');
process.umask(0o077);
const password = randomBytes(24).toString('base64url');
const user = registerUser({ name: 'Owner', email: process.argv[2], password });
console.log('Store this password in a password manager:', user.email, password);

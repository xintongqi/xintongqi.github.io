#!/usr/bin/env node
'use strict';
// Node's built-in crypto keeps the publishing workflow dependency-free.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const source = process.argv[2];
if (!source) { console.error('Usage: node scripts/build-private.js /absolute/path/to/private-notes'); process.exit(1); }
const dir = fs.realpathSync(source);
if (dir === root || dir.startsWith(root + path.sep)) throw new Error('Keep the source directory outside this repository.');
const files = [];
function collect(folder, relative = '') {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const name = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Symlinks are not supported: ' + name);
    if (entry.isDirectory()) collect(path.join(folder, entry.name), name);
    else if (entry.isFile()) files.push({ name: name.split(path.sep).join('/'), data: fs.readFileSync(path.join(folder, entry.name)).toString('base64') });
  }
}
collect(dir);
if (!files.length) throw new Error('The source directory is empty.');
files.sort((a, b) => a.name.localeCompare(b.name));
async function main() {
  if (!process.stdin.isTTY) throw new Error('Enter the password interactively in a terminal.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  function ask(label) { return new Promise(resolve => { process.stdout.write(label); spawnSync('stty', ['-echo'], { stdio: 'inherit' }); rl.question('', value => { spawnSync('stty', ['echo'], { stdio: 'inherit' }); process.stdout.write('\n'); resolve(value); }); }); }
  let password;
  try { password = await ask('Password: '); const confirm = await ask('Confirm password: '); if (!password || password !== confirm) throw new Error('Passwords must be nonempty and match.'); }
  finally { spawnSync('stty', ['echo'], { stdio: 'inherit' }); rl.close(); }
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), iterations = 600000;
  const key = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ files }), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const output = { version: 1, iterations, salt: salt.toString('base64'), iv: iv.toString('base64'), ciphertext: ciphertext.toString('base64') };
  fs.writeFileSync(path.join(root, 'private', 'content.json'), JSON.stringify(output) + '\n', { mode: 0o644 });
  console.log(`Encrypted ${files.length} file(s) to private/content.json.`);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });

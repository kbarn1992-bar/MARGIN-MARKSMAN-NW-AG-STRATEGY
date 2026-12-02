#!/usr/bin/env node
// Prints an ADMIN_PASSWORD_HASH for a password typed on stdin (not echoed to shell history).
import readline from 'node:readline';
import { hashPassword } from '../lib/security.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Operator password: ', (pw) => {
  rl.close();
  try {
    console.log(`\nADMIN_PASSWORD_HASH=${hashPassword(pw.trim())}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
});

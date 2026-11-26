// Local admin helper: set a new password for a Supabase Auth user.
// Usage: npm run reset-password -- user@example.com
// The password is typed hidden in the terminal and never printed or saved.
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';

const envFile = new URL('../.env', import.meta.url);
const env = { ...process.env, ...parseEnv(await readFile(envFile, 'utf8')) };
const email = (process.argv[2] || env.BUNYAN_ADMIN_EMAIL || '').trim().toLowerCase();
if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !email) {
  console.error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or email.');
  process.exit(1);
}

function askHidden(prompt) {
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (char) => {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode?.(false);
        stdin.pause();
        stdin.off('data', onData);
        process.stdout.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        process.exit(130);
      } else if (char === '\u0008' || char === '\u007f') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    stdin.on('data', onData);
  });
}

const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
if (error) {
  console.error('Could not list users:', error.message);
  process.exit(1);
}
const user = data.users.find((item) => item.email?.toLowerCase() === email);
if (!user) {
  console.error(`No Supabase Auth user found for ${email}.`);
  process.exit(1);
}

console.log(`Setting a new password for: ${email}`);
const password = await askHidden('New password (min 8 chars, typing hidden): ');
const confirm = await askHidden('Repeat new password: ');
if (password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}
if (password !== confirm) {
  console.error('Passwords do not match. Nothing was changed.');
  process.exit(1);
}

const result = await supabase.auth.admin.updateUserById(user.id, { password, email_confirm: true });
if (result.error) {
  console.error('Update failed:', result.error.message);
  process.exit(1);
}
console.log('Password updated successfully. You can now sign in to Bunyan.');

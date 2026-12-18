import { spawnSync } from 'node:child_process';

const rules = [
  ['Private Key', /-----BEGIN ([A-Z ]+ )?PRIVATE KEY-----/],
  ['Supabase Secret Key', /sb_secret_[A-Za-z0-9_-]{12,}/],
  ['AWS Access Key', /AKIA[0-9A-Z]{16}/],
  ['GitHub Token', /(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}/],
  ['Google API Key', /AIza[0-9A-Za-z_-]{35}/],
  ['Stripe Live Key', /sk_live_[0-9a-zA-Z]{16,}/],
  ['Service Role JWT', /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/],
];

const res = spawnSync(
  'git',
  ['log', '--all', '-p', '--', '.', ':!package-lock.json', ':!*.png', ':!*.jpg', ':!*.pdf'],
  { maxBuffer: 150 * 1024 * 1024 }
);

if (res.status !== 0) {
  console.error('Git secret scan failed to execute git log:', res.stderr?.toString('utf8'));
  process.exit(1);
}

const txt = res.stdout.toString('utf8');
let commit = '';
let file = '';
const hits = [];

for (const line of txt.split(/\r?\n/)) {
  if (line.startsWith('commit ')) {
    commit = line.slice(7, 14);
  } else if (line.startsWith('+++ b/')) {
    file = line.slice(6);
  } else if (line.startsWith('+') && !line.startsWith('+++')) {
    for (const [ruleName, rx] of rules) {
      if (rx.test(line)) {
        if (ruleName === 'Service Role JWT') {
          const m = line.match(/eyJ[A-Za-z0-9_-]{20,}\.([A-Za-z0-9_-]{10,})\./);
          if (m) {
            try {
              const payload = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
              if (payload.role === 'anon') continue;
            } catch {
              // Treat undecodable JWT-like token conservatively
            }
          }
        }
        hits.push({ commit, file, rule: ruleName });
      }
    }
  }
}

console.log(`Scanned ${txt.length} bytes of git history diff.`);
if (hits.length > 0) {
  console.error('Potential secret exposures detected (values redacted):', JSON.stringify(hits, null, 2));
  process.exit(1);
}
console.log('PASS: 0 secrets detected across git history.');

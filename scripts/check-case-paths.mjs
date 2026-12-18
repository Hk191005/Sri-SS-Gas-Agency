import fs from 'node:fs';
import path from 'node:path';

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', 'scratch'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const repoRoot = fs.realpathSync('.');
const files = walk('.');
const importRx = /(?:import|from)\s+['"](\.[^'"]+)['"]/g;
const mismatches = [];

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  let match;
  while ((match = importRx.exec(content)) !== null) {
    const rel = match[1];
    const dir = path.dirname(file);
    const candidates = [
      rel,
      `${rel}.ts`,
      `${rel}.tsx`,
      `${rel}.js`,
      `${rel}.mjs`,
      path.join(rel, 'index.ts'),
      path.join(rel, 'index.tsx'),
    ];
    for (const cand of candidates) {
      const abs = path.resolve(dir, cand);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const relToRoot = path.relative(repoRoot, abs);
        if (relToRoot.startsWith('..')) break;
        const parts = relToRoot.split(path.sep).filter(Boolean);
        let cur = repoRoot;
        for (const seg of parts) {
          const entries = fs.readdirSync(cur);
          if (!entries.includes(seg)) {
            mismatches.push({
              file,
              importPath: rel,
              expectedSegment: seg,
              actualSegment: entries.find((x) => x.toLowerCase() === seg.toLowerCase()),
            });
            break;
          }
          cur = path.join(cur, seg);
        }
        break;
      }
    }
  }
}

console.log(`Checked ${files.length} source/test files for case-exact import paths.`);
if (mismatches.length > 0) {
  console.error('Case sensitivity mismatches found:', JSON.stringify(mismatches, null, 2));
  process.exit(1);
}
console.log('PASS: 0 case-sensitivity mismatches found.');

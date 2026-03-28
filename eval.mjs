// eval.mjs
//
// Usage:
//   export OPENAI_API_KEY="your_api_key_here"
//   node eval.mjs              # all cases
//   node eval.mjs 30-40        # range
//   node eval.mjs 200,210      # explicit list
//
// Runs all cases in policy_rego_eval_dataset.json through generate-rego.mjs,
// compares output semantically, and prints pass/fail stats.

import { readFileSync } from 'fs';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Strip code fences and trim all lines.
function normalize(rego) {
  return rego
    .replace(/```rego\n?/g, '')
    .replace(/```/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0)
    .join('\n')
    .trim();
}

// Parse Rego into a rule-map for semantic comparison.
// Multiple rule bodies (OR) are represented as separate sorted entries.
// Conditions within a body (AND) are sorted.
function parseRego(rego) {
  const clean = normalize(rego);
  const rules = {};
  const rulePattern = /(\w+)\s*\{([^}]+)\}/g;
  let match;
  while ((match = rulePattern.exec(clean)) !== null) {
    const name = match[1];
    const conditions = match[2]
      .split('\n')
      .map(l => l.trim())
      .filter(l => l.length > 0)
      .sort();
    if (!rules[name]) rules[name] = [];
    rules[name].push(conditions.join('\n'));
  }
  for (const name of Object.keys(rules)) {
    rules[name].sort();
  }
  return rules;
}

// Semantic equality: compare rule-maps as JSON.
function regoEqual(expected, got) {
  return JSON.stringify(parseRego(expected.toLowerCase())) === JSON.stringify(parseRego(got.toLowerCase()));
}

function runCase(narrative) {
  return new Promise((resolve) => {
    const scriptPath = join(__dirname, 'generate-rego.mjs');
    const child = spawn('node', [scriptPath, narrative], { cwd: __dirname });

    let output = '';
    let error = '';

    child.stdout.on('data', (data) => { output += data.toString(); });
    child.stderr.on('data', (data) => { error += data.toString(); });

    child.on('close', (code) => {
      if (code !== 0) {
        resolve({ output: null, error: error || `Process exited with code ${code}` });
      } else {
        resolve({ output: output.trim(), error: null });
      }
    });

    child.on('error', (err) => {
      resolve({ output: null, error: err.message });
    });
  });
}

async function main() {
  const datasetPath = join(__dirname, 'policy_rego_eval_dataset.json');
  const dataset = JSON.parse(readFileSync(datasetPath, 'utf8'));

  // Optional range argument: node eval.mjs 30-40  (range)
  //                          node eval.mjs 200,210 (explicit list)
  const rangeArg = process.argv[2];
  let rangeStart = null;
  let rangeEnd = null;
  let explicitIds = null;
  if (rangeArg) {
    const rangeMatch = rangeArg.match(/^(\d+)-(\d+)$/);
    const listMatch = rangeArg.match(/^(\d+(?:,\d+)+)$/);
    if (rangeMatch) {
      rangeStart = parseInt(rangeMatch[1], 10);
      rangeEnd = parseInt(rangeMatch[2], 10);
      if (rangeStart > rangeEnd) {
        console.error(`Invalid range: start (${rangeStart}) must be <= end (${rangeEnd})`);
        process.exit(1);
      }
    } else if (listMatch) {
      explicitIds = new Set(rangeArg.split(',').map(n => parseInt(n, 10)));
    } else {
      console.error(`Invalid range format: "${rangeArg}". Expected e.g. 30-40 or 200,210`);
      process.exit(1);
    }
  }

  const allCases = dataset.cases;
  const cases = explicitIds !== null
    ? allCases.filter(tc => explicitIds.has(parseInt(tc.id.replace(/\D/g, ''), 10)))
    : rangeStart !== null
      ? allCases.filter(tc => {
          const n = parseInt(tc.id.replace(/\D/g, ''), 10);
          return n >= rangeStart && n <= rangeEnd;
        })
      : allCases;

  if (cases.length === 0) {
    console.error(`No test cases found for range ${rangeArg}`);
    process.exit(1);
  }

  const passed = [];
  const failed = [];
  const patternStats = {};

  for (const tc of cases) {
    const { id, pattern, policy_narrative, expected_rego } = tc;

    if (!patternStats[pattern]) {
      patternStats[pattern] = { pass: 0, total: 0 };
    }
    patternStats[pattern].total++;

    const { output, error } = await runCase(policy_narrative);

    if (error || output === null) {
      failed.push({ id, pattern, error });
      const errSnippet = (error || 'unknown error').split('\n')[0];
      console.log(`[${id}] FAIL  ${pattern}`);
      console.log(`  Narrative:\n    ${policy_narrative}\n`);
      console.log(`  Error: ${errSnippet}`);
      continue;
    }

    if (regoEqual(expected_rego, output)) {
      passed.push({ id, pattern });
      patternStats[pattern].pass++;
      console.log(`[${id}] PASS  ${pattern}`);
    } else {
      const normalizedExpected = normalize(expected_rego);
      const normalizedGot = normalize(output);
      failed.push({ id, pattern, expected: normalizedExpected, got: normalizedGot });
      const indent = lines => lines.split('\n').map(l => '    ' + l).join('\n');
      console.log(`[${id}] FAIL  ${pattern}`);
      console.log(`  Narrative:\n    ${policy_narrative}\n`);
      console.log(`  Expected Rego:\n${indent(normalizedExpected)}\n`);
      console.log(`  Got:\n${indent(normalizedGot)}\n`);
    }
  }

  const total = cases.length;
  const passCount = passed.length;
  const failCount = failed.length;
  const passRate = ((passCount / total) * 100).toFixed(1);
  const failRate = ((failCount / total) * 100).toFixed(1);

  console.log('\n========================================');
  if (explicitIds !== null) {
    const ids = [...explicitIds].sort((a, b) => a - b).map(n => `TC${String(n).padStart(3, '0')}`).join(', ');
    console.log(`Cases:   ${ids}`);
  } else if (rangeStart !== null) {
    console.log(`Range:   TC${String(rangeStart).padStart(3, '0')}–TC${String(rangeEnd).padStart(3, '0')}`);
  }
  console.log(`Total:   ${total} executed`);
  console.log(`Passed:  ${passCount}/${total} (${passRate}%)`);
  console.log(`Failed:  ${failCount}/${total} (${failRate}%)`);
  console.log('\nBy pattern:');

  const maxLen = Math.max(...Object.keys(patternStats).map(k => k.length));
  for (const [pattern, stats] of Object.entries(patternStats)) {
    const pct = ((stats.pass / stats.total) * 100).toFixed(1);
    const padded = pattern.padEnd(maxLen);
    console.log(`  ${padded} : ${String(stats.pass).padStart(2)}/${stats.total} (${pct}%)`);
  }

  console.log('========================================');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});

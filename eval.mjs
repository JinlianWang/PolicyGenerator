// eval.mjs
//
// Usage:
//   export OPENAI_API_KEY="your_api_key_here"
//   node eval.mjs                                        # all cases
//   node eval.mjs --range 30-40                          # range
//   node eval.mjs --range 210                            # single case
//   node eval.mjs --range 138-139,200-210,208            # mixed ranges and singles (spaces allowed)
//   node eval.mjs --dataset my.json                      # custom dataset, all cases
//   node eval.mjs --dataset my.json --range 200-210      # custom dataset + filter
//   node eval.mjs --verbose                              # print narrative + Rego for passing cases too
//   node eval.mjs --narrative-field alt_narrative        # use a different field as the input narrative
//
// Runs all cases in policy_rego_eval_dataset.json (or --dataset file) through generate-rego.mjs,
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
  // Parse --dataset <path> flag from argv, leaving remaining args for the filter.
  const args = process.argv.slice(2);
  let datasetPath = join(__dirname, 'policy_rego_eval_dataset.json');
  const verbose = args.includes('--verbose');
  if (verbose) args.splice(args.indexOf('--verbose'), 1);

  let narrativeField = 'policy_narrative';
  const narrativeFieldIdx = args.indexOf('--narrative-field');
  if (narrativeFieldIdx !== -1) {
    const fieldName = args[narrativeFieldIdx + 1];
    if (!fieldName || fieldName.startsWith('-')) {
      console.error('--narrative-field requires a field name argument');
      process.exit(1);
    }
    narrativeField = fieldName;
    args.splice(narrativeFieldIdx, 2);
  }

  const datasetFlagIdx = args.indexOf('--dataset');
  if (datasetFlagIdx !== -1) {
    const customPath = args[datasetFlagIdx + 1];
    if (!customPath || customPath.startsWith('-')) {
      console.error('--dataset requires a file path argument');
      process.exit(1);
    }
    datasetPath = customPath.startsWith('/') ? customPath : join(process.cwd(), customPath);
    args.splice(datasetFlagIdx, 2);
  }

  const dataset = JSON.parse(readFileSync(datasetPath, 'utf8'));

  // Optional --range flag — comma-separated tokens, each a single number or N-M range.
  // Numbers are matched against the numeric part of each test case's id (e.g. TC200 → 200).
  // Spaces around commas and dashes are ignored.
  // Examples: --range 200-210   --range 210   --range 138-139,200-210,208
  let rangeArg = null;
  const rangeFlagIdx = args.indexOf('--range');
  if (rangeFlagIdx !== -1) {
    rangeArg = args[rangeFlagIdx + 1];
    if (!rangeArg || rangeArg.startsWith('-')) {
      console.error('--range requires a value, e.g. --range 200-210');
      process.exit(1);
    }
    args.splice(rangeFlagIdx, 2);
  }

  let selectedIds = null;
  if (rangeArg) {
    selectedIds = new Set();
    const tokens = rangeArg.split(',').map(t => t.trim()).filter(t => t.length > 0);
    for (const token of tokens) {
      const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
      const singleMatch = token.match(/^(\d+)$/);
      if (rangeMatch) {
        const start = parseInt(rangeMatch[1], 10);
        const end = parseInt(rangeMatch[2], 10);
        if (start > end) {
          console.error(`Invalid range: start (${start}) must be <= end (${end})`);
          process.exit(1);
        }
        for (let i = start; i <= end; i++) selectedIds.add(i);
      } else if (singleMatch) {
        selectedIds.add(parseInt(singleMatch[1], 10));
      } else {
        console.error(`Invalid token "${token}" in --range. Expected a number or N-M range.`);
        process.exit(1);
      }
    }
  }

  // Translate each selected number into the canonical TC id string used in the dataset.
  const selectedTcIds = selectedIds !== null
    ? new Set([...selectedIds].map(n => `TC${String(n).padStart(3, '0')}`))
    : null;

  const allCases = dataset.cases;
  const cases = selectedTcIds !== null
    ? allCases.filter(tc => selectedTcIds.has(tc.id))
    : allCases;

  if (cases.length === 0) {
    console.error(`No test cases found for filter "${rangeArg}"`);
    process.exit(1);
  }

  const passed = [];
  const failed = [];
  const patternStats = {};

  for (const tc of cases) {
    const { id, pattern, expected_rego } = tc;
    const policy_narrative = tc[narrativeField];

    if (policy_narrative === undefined) {
      console.error(`[${id}] field "${narrativeField}" not found in test case`);
      process.exit(1);
    }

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
      if (verbose) {
        const indent = lines => lines.split('\n').map(l => '    ' + l).join('\n');
        console.log(`  Narrative:\n    ${policy_narrative}\n`);
        console.log(`  Rego:\n${indent(normalize(output))}\n`);
      }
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
  if (selectedTcIds !== null) {
    const ids = [...selectedTcIds].sort().join(', ');
    console.log(`Filter:  ${ids}`);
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

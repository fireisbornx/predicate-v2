import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Minimal .env loader (avoids adding a dependency).
try {
  const env = readFileSync(new URL('./.env', import.meta.url), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {
  // No .env — fall back to shell env.
}

const API_KEY = process.env.PREDICATE_API_KEY;
const VERIFICATION_HASH = process.env.PREDICATE_VERIFICATION_HASH;
const N = 10;
const CHAIN = 'sepolia';
const ENDPOINT = 'https://api.predicate.io/v2/attestation';

if (!API_KEY || !VERIFICATION_HASH) {
  console.error('Missing PREDICATE_API_KEY or PREDICATE_VERIFICATION_HASH. Copy .env.example to .env and fill in.');
  process.exit(1);
}

const randomAddress = () => '0x' + randomBytes(20).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DELAY_MS = 1500;
const RETRY_BACKOFF_MS = 3000;

const callAttestation = async (from, { retryOn429 = true } = {}) => {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
    },
    body: JSON.stringify({
      verification_hash: VERIFICATION_HASH,
      from,
      chain: CHAIN,
    }),
  });
  const body = await res.json();
  if (res.status === 429 && retryOn429) {
    await sleep(RETRY_BACKOFF_MS);
    return callAttestation(from, { retryOn429: false });
  }
  return { status: res.status, body };
};

console.log(`Calling Predicate attestation API ${N} times (chain=${CHAIN})...\n`);

let compliant = 0;
let firstSample = null;

for (let i = 0; i < N; i++) {
  const from = randomAddress();
  if (i > 0) await sleep(DELAY_MS);
  try {
    const { status, body } = await callAttestation(from);
    if (status !== 200) {
      console.log(`[${i + 1}/${N}] from=${from} HTTP ${status}`, body);
      continue;
    }
    if (body.is_compliant) compliant++;
    if (!firstSample) firstSample = body;
    console.log(
      `[${i + 1}/${N}] from=${from} is_compliant=${body.is_compliant} policy=${body.policy_name}${
        body.reason ? ` reason=${body.reason.code}` : ''
      }`,
    );
  } catch (err) {
    console.log(`[${i + 1}/${N}] from=${from} error:`, err.message);
  }
}

const pct = ((compliant / N) * 100).toFixed(0);
console.log(`\nCompliant: ${compliant}/${N} (${pct}%)`);

if (firstSample) {
  console.log('\nSample response:');
  console.log(JSON.stringify(firstSample, null, 2));
}

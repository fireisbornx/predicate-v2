import { readFileSync } from 'node:fs';

try {
  const env = readFileSync(new URL('./.env', import.meta.url), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {}

const { PREDICATE_API_KEY, PREDICATE_VERIFICATION_HASH } = process.env;
if (!PREDICATE_API_KEY || !PREDICATE_VERIFICATION_HASH) {
  console.error('Missing PREDICATE_API_KEY or PREDICATE_VERIFICATION_HASH in .env');
  process.exit(1);
}

const ENDPOINT = 'https://api.predicate.io/v2/attestation';
const DELAY_MS = 1500;
const RETRY_BACKOFF_MS = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// All publicly OFAC-SDN-listed addresses (Aug 2022 Tornado Cash designations
// and Lazarus Group / Ronin Bridge hack attributions). Safe to use as a
// 'from' field in an API call — no transaction is attempted.
const FLAGGED = [
  { label: 'Tornado Cash Router (OFAC SDN 2022-08-08)', address: '0x722122dF12D4e14e13Ac3b6895a86e84145b6967' },
  { label: 'Tornado Cash 0.1 ETH pool (OFAC SDN 2022-08-08)', address: '0x8589427373D6D84E98730D7795D8f6f8731FDA16' },
  { label: 'Lazarus Group / Ronin hack (OFAC SDN 2022-04-14)', address: '0x098B716B8Aaf21512996dC57EB0615e2383E2f96' },
];

const fetchAttestation = async (from, { retryOn429 = true } = {}) => {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': PREDICATE_API_KEY },
    body: JSON.stringify({
      verification_hash: PREDICATE_VERIFICATION_HASH,
      from,
      chain: 'sepolia',
    }),
  });
  const body = await res.json();
  if (res.status === 429 && retryOn429) {
    await sleep(RETRY_BACKOFF_MS);
    return fetchAttestation(from, { retryOn429: false });
  }
  return { status: res.status, body };
};

console.log(`Calling attestation API against ${FLAGGED.length} OFAC-listed addresses...\n`);

let blocked = 0;
for (let i = 0; i < FLAGGED.length; i++) {
  const { label, address } = FLAGGED[i];
  if (i > 0) await sleep(DELAY_MS);
  const { status, body } = await fetchAttestation(address);
  console.log(`[${i + 1}/${FLAGGED.length}] ${label}`);
  console.log(`   from: ${address}`);
  if (status !== 200) {
    console.log(`   HTTP ${status}:`, body);
    continue;
  }
  console.log(`   policy: ${body.policy_name}`);
  console.log(`   is_compliant: ${body.is_compliant}`);
  if (body.reason) {
    console.log(`   reason.code: ${body.reason.code}`);
    console.log(`   reason.message: ${body.reason.message}`);
  }
  if (!body.is_compliant) blocked++;
  console.log();
}

console.log(`Blocked by AML policy: ${blocked}/${FLAGGED.length}`);
if (blocked === 0) {
  console.log('\n⚠️  None of the OFAC-listed addresses were flagged. Either the');
  console.log('   Default AML Policy is not sourcing from standard sanctions lists,');
  console.log('   or the policy is configured with a narrower scope than OFAC SDN.');
}

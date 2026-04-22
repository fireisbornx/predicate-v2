import { readFileSync } from 'node:fs';
import {
  concat,
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  parseEther,
  toFunctionSelector,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

try {
  const env = readFileSync(new URL('./.env', import.meta.url), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
} catch {}

const { PREDICATE_API_KEY, VAULT_ADDRESS, SEPOLIA_RPC_URL, DEPLOYER_PK } = process.env;
const DEPOSIT_AMOUNT = parseEther('0.0001');
const ENDPOINT = 'https://api.predicate.io/v2/attestation';
const MAX_FETCH_ATTEMPTS = 5;

const RECIPIENT =
  '0x000000000000000000000000000000000000000000000000000000000000000a';
const DEPOSIT_DATA = concat([
  toFunctionSelector('deposit(bytes32)'),
  encodeAbiParameters([{ type: 'bytes32' }], [RECIPIENT]),
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const vaultAbi = [
  {
    name: 'deposit',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      { name: '_recipient', type: 'bytes32' },
      {
        name: '_attestation',
        type: 'tuple',
        components: [
          { name: 'uuid', type: 'string' },
          { name: 'expiration', type: 'uint256' },
          { name: 'attester', type: 'address' },
          { name: 'signature', type: 'bytes' },
        ],
      },
    ],
    outputs: [],
  },
];

const account = privateKeyToAccount(DEPLOYER_PK);
const publicClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC_URL) });
const walletClient = createWalletClient({ account, chain: sepolia, transport: http(SEPOLIA_RPC_URL) });

const fetchAttestation = async () => {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': PREDICATE_API_KEY },
    body: JSON.stringify({
      to: VAULT_ADDRESS,
      from: account.address,
      data: DEPOSIT_DATA,
      msg_value: DEPOSIT_AMOUNT.toString(),
      chain: 'sepolia',
    }),
  });
  return { status: res.status, body: await res.json() };
};

console.log('1) Fetching a compliant attestation...');
let attestation;
for (let i = 0; i < MAX_FETCH_ATTEMPTS; i++) {
  if (i > 0) await sleep(1500);
  const { status, body } = await fetchAttestation();
  console.log(`   attempt ${i + 1}: status=${status} is_compliant=${body.is_compliant}`);
  if (status === 200 && body.is_compliant) {
    attestation = {
      uuid: body.attestation.uuid,
      expiration: BigInt(body.attestation.expiration),
      attester: body.attestation.attester,
      signature: body.attestation.signature,
    };
    break;
  }
}
if (!attestation) {
  console.error('Could not obtain a compliant attestation.');
  process.exit(1);
}
console.log(`   got attestation uuid=${attestation.uuid}\n`);

console.log('2) First deposit (should succeed)...');
const txHash = await walletClient.writeContract({
  address: VAULT_ADDRESS,
  abi: vaultAbi,
  functionName: 'deposit',
  args: [RECIPIENT, attestation],
  value: DEPOSIT_AMOUNT,
});
const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
console.log(`   tx ${txHash} -> ${receipt.status} in block ${receipt.blockNumber}\n`);

console.log('3) Simulating replay with the SAME attestation (should revert)...');
try {
  await publicClient.simulateContract({
    account,
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: 'deposit',
    args: [RECIPIENT, attestation],
    value: DEPOSIT_AMOUNT,
  });
  console.log('   ❌ UNEXPECTED: simulation did not revert');
  process.exit(2);
} catch (err) {
  console.log('   ✅ reverted as expected');
  console.log('   revert details:');
  const msg = err.shortMessage || err.message;
  for (const line of msg.split('\n')) console.log('     ', line);
  if (err.metaMessages) {
    for (const line of err.metaMessages) console.log('     ', line);
  }
}

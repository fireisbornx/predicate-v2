import { readFileSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  parseEther,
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

const API_KEY = process.env.PREDICATE_API_KEY;
const VAULT_ADDRESS = process.env.VAULT_ADDRESS;
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL;
const DEPLOYER_PK = process.env.DEPLOYER_PK;

const missing = Object.entries({
  PREDICATE_API_KEY: API_KEY,
  VAULT_ADDRESS,
  SEPOLIA_RPC_URL,
  DEPLOYER_PK,
}).filter(([, v]) => !v);
if (missing.length) {
  console.error('Missing env vars:', missing.map(([k]) => k).join(', '));
  process.exit(1);
}

const N = 5;
const DEPOSIT_AMOUNT = parseEther('0.0001');
const DELAY_MS = 1500;
const RETRY_BACKOFF_MS = 3000;
const ENDPOINT = 'https://api.predicate.io/v2/attestation';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const vaultAbi = [
  {
    name: 'deposit',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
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
  {
    name: 'balances',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
];

const account = privateKeyToAccount(DEPLOYER_PK);
const publicClient = createPublicClient({ chain: sepolia, transport: http(SEPOLIA_RPC_URL) });
const walletClient = createWalletClient({ account, chain: sepolia, transport: http(SEPOLIA_RPC_URL) });

const fetchAttestation = async (from, { retryOn429 = true } = {}) => {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
    },
    body: JSON.stringify({
      to: VAULT_ADDRESS,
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

const readBalance = () =>
  publicClient.readContract({
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: 'balances',
    args: [account.address],
  });

console.log(`User: ${account.address}`);
console.log(`Vault: ${VAULT_ADDRESS}`);
console.log(`Attempts: ${N}, deposit per tx: ${formatEther(DEPOSIT_AMOUNT)} ETH\n`);

const startBalance = await readBalance();
console.log(`Vault balance before: ${formatEther(startBalance)} ETH\n`);

let compliant = 0;
let successfulDeposits = 0;

for (let i = 0; i < N; i++) {
  if (i > 0) await sleep(DELAY_MS);
  const tag = `[${i + 1}/${N}]`;
  try {
    const { status, body } = await fetchAttestation(account.address);
    if (status !== 200) {
      console.log(`${tag} HTTP ${status}`, body);
      continue;
    }
    console.log(
      `${tag} is_compliant=${body.is_compliant} policy=${body.policy_name}${
        body.reason ? ` reason=${body.reason.code}` : ''
      }`,
    );
    if (!body.is_compliant) continue;
    compliant++;

    const attestation = {
      uuid: body.attestation.uuid,
      expiration: BigInt(body.attestation.expiration),
      attester: body.attestation.attester,
      signature: body.attestation.signature,
    };

    const txHash = await walletClient.writeContract({
      address: VAULT_ADDRESS,
      abi: vaultAbi,
      functionName: 'deposit',
      args: [attestation],
      value: DEPOSIT_AMOUNT,
    });
    console.log(`${tag}   tx submitted: ${txHash}`);

    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
    if (receipt.status === 'success') {
      successfulDeposits++;
      console.log(`${tag}   confirmed in block ${receipt.blockNumber} (gasUsed=${receipt.gasUsed})`);
    } else {
      console.log(`${tag}   REVERTED`);
    }
  } catch (err) {
    console.log(`${tag} error:`, err.shortMessage || err.message);
  }
}

const endBalance = await readBalance();
console.log(`\nVault balance after: ${formatEther(endBalance)} ETH`);
console.log(
  `Compliant: ${compliant}/${N} — successful deposits: ${successfulDeposits}`,
);

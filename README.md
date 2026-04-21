# Predicate v2 — Test Policy (Random 80%) check

Minimal workspace to verify the Predicate v2 default **Random Compliance Sampling** policy against the hosted API, and (later) against a `BasicPredicateClient` contract on Sepolia.

## Setup

```sh
cp .env.example .env
# Fill in PREDICATE_API_KEY and PREDICATE_VERIFICATION_HASH from app.predicate.io
```

## Phase 1 — Offchain policy check

Hits `https://api.predicate.io/v2/attestation` 10 times with random `from` addresses and prints the compliance rate.

```sh
node test-policy.mjs
```

Expected: roughly 8/10 compliant. N=10 has high variance (±30% is normal) — the goal is to confirm the API call works and results vary, not to tightly measure the rate. N is kept small because the API may be metered.

## Phase 2 — Sepolia

### Install + build

```sh
cd contracts
forge install
forge build
```

### Deploy

Env vars needed in `.env` (parent dir):
- `SEPOLIA_RPC_URL`
- `DEPLOYER_PK` (0x-prefixed; must be a funded Sepolia wallet, ~0.003 ETH is enough)
- `PREDICATE_VERIFICATION_HASH` (reused from Phase 1 — used as the Vault's `policyID`)

```sh
set -a && source ../.env && set +a
forge script script/Deploy.s.sol --rpc-url "$SEPOLIA_RPC_URL"         # dry-run
forge script script/Deploy.s.sol --rpc-url "$SEPOLIA_RPC_URL" --broadcast
```

### Current deployment

| | |
|---|---|
| Network | Sepolia (chainId 11155111) |
| Vault | [`0xddaD46c683A2087389b1B387901D336EF8C947f2`](https://sepolia.etherscan.io/address/0xddaD46c683A2087389b1B387901D336EF8C947f2) |
| Owner / deployer | `0xf9c78dAE01Af727E2F6Db9155B942D8ab631df4B` |
| Registry | `0xe15a8Ca5BD8464283818088c1760d8f23B6a216E` |
| Policy ID | `x-managed-policy-b60c73c165508badf0833bd6c2449871` |
| Deploy tx | [`0x901424ac45d32e83a99614766341d618402754d9e64d34df4350c99597876fd8`](https://sepolia.etherscan.io/tx/0x901424ac45d32e83a99614766341d618402754d9e64d34df4350c99597876fd8) |
| Gas used | 1,023,493 |

Add `VAULT_ADDRESS=0xddaD46c683A2087389b1B387901D336EF8C947f2` to `.env` for the end-to-end script below.

### Next: dashboard registration

Go to `app.predicate.io`, add the Vault address above to the project, selecting network = **Sepolia**. This links the contract to the Test Policy so the API will resolve it when we call with `to: <vault>`.

### End-to-end deposit script (upcoming)

Script that fetches an attestation for the Vault and calls `deposit()` onchain — to be added once the dashboard registration is confirmed.

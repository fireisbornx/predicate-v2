# Predicate v2 — policy verification on Sepolia

Minimal workspace to verify Predicate v2 policies against the hosted API and against a `PredicateClient` Vault contract on Sepolia.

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

**Observed result:** 8/10 compliant (80%) on one run. The API was seen to return HTTP 429 on bursts of ~8+ unthrottled calls, so the script throttles 1.5s between calls and retries once after 3s on 429.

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

### Current deployment (PredicateClient — full variant)

The Vault inherits `PredicateClient`, mirroring the V1 production permitter at `intmax2-contract/contracts/permitter/PredicatePermitter.sol`. The attester signs over `(msgSender, target, msgValue, encodedSigAndArgs, policy, expiration, uuid)`, which lets the policy gate on call value/args (not just identity).

| | |
|---|---|
| Network | Sepolia (chainId 11155111) |
| Vault | [`0x8d3365CbE6ABdBFADb2b0e519962A0f640428fF2`](https://sepolia.etherscan.io/address/0x8d3365CbE6ABdBFADb2b0e519962A0f640428fF2) |
| Owner / deployer | `0xf9c78dAE01Af727E2F6Db9155B942D8ab631df4B` |
| Registry | `0xe15a8Ca5BD8464283818088c1760d8f23B6a216E` |
| Policy ID | `x-managed-policy-b60c73c165508badf0833bd6c2449871` |
| Deploy tx | [`0x85a08966331a2073cabebea21cd1c80648af1117776f84c7ac23ae0e1f3977a3`](https://sepolia.etherscan.io/tx/0x85a08966331a2073cabebea21cd1c80648af1117776f84c7ac23ae0e1f3977a3) |
| Block | 10707983 |
| Gas used | 1,040,580 |

Add `VAULT_ADDRESS=0x8d3365CbE6ABdBFADb2b0e519962A0f640428fF2` to `.env` for the end-to-end scripts below.

#### Superseded deployment

The first iteration used `BasicPredicateClient` (identity-only) at [`0xddaD46c683A2087389b1B387901D336EF8C947f2`](https://sepolia.etherscan.io/address/0xddaD46c683A2087389b1B387901D336EF8C947f2) (deploy tx `0x901424ac…`, block 10701841). It still exists on-chain but is not used. We migrated to `PredicateClient` to match production architecture; see commit `28e8c32` for the contract diff.

### Dashboard registration (manual)

Go to `app.predicate.io`, add the Vault address above to the project, selecting network = **Sepolia**. This links the contract to the active policy so the API resolves it when called with `to: <vault>`.

### End-to-end deposit script

`deposit.mjs` runs N=5 iterations. Each iteration:

1. Fetches an attestation. Because the Vault is `PredicateClient`, the API request includes `data` and `msg_value` so the attester signs over the full Statement:
   ```js
   { to: VAULT_ADDRESS, from: deployer, data: <selector('deposit(bytes32)') + recipient>, msg_value: <wei>, chain: "sepolia" }
   ```
2. If `is_compliant`, submits `Vault.deposit(recipient, attestation)` with 0.0001 ETH via viem.

```sh
node deposit.mjs
```

A confirmed (non-reverted) tx proves the full stack: ECDSA recovery to a registered attester, UUID single-use, expiration valid, and the on-chain Statement (msgSender, target, msgValue, encodedSigAndArgs, policy, uuid, expiration) matches what was signed. If `data` or `msg_value` ever drift between the script and the contract's encoding, the Registry reverts before any business logic runs — that's the canary that the encoding is aligned.

### Replay / negative test

`test-replay.mjs` fetches one compliant attestation, deposits once (success), then simulates a second deposit with the **same** attestation. The replay reverts with:

```
Predicate.validateAttestation: statement UUID already used
```

This confirms the Registry's UUID-based replay protection is active.

```sh
node test-replay.mjs
```

### Why `data` + `msg_value` in the API request?

The `BasicPredicateClient` variant (the older Vault) zeros out `msgValue` and `encodedSigAndArgs` when building the Statement, so the attester signs an "identity-only" approval. The current `PredicateClient` Vault populates the real values, so the attester needs to know them at sign time — hence the API request must include `data` (must equal `abi.encodeWithSignature("deposit(bytes32)", recipient)` — same bytes the contract reconstructs internally) and `msg_value`. The encoding lives in one place in `deposit.mjs` / `test-replay.mjs` (`DEPOSIT_DATA` constant) and must match the contract's `abi.encodeWithSignature` exactly.

## Results

### Test Policy (Random 80%) — initial run on the Basic-variant Vault

- **Phase 1:** 8/10 compliant (80%) — matches policy name.
- **Phase 2 deploy (Basic):** Vault `0xddaD…47f2` deployed on Sepolia (block 10701841). Constructor correctly registered the policy with the Registry (`getPolicyID()` returns the expected managed-policy hash).
- **Phase 2 deposits (Basic):** compliant responses → confirmed on-chain deposits, ~82k gas/tx; non-compliant → skipped.
- **Replay protection:** same-UUID replay reverts with `"Predicate.validateAttestation: statement UUID already used"`.

### Default AML Policy

- **Phase 1 against random clean addresses:** 10/10 compliant (clean wallets pass AML by default).
- **Negative test (`test-aml-block.mjs`):** 3/3 OFAC-SDN-listed addresses (Tornado Cash router, Tornado Cash 0.1 ETH pool, Lazarus / Ronin hack) blocked with `is_compliant=false`. Confirms the policy is sourcing from standard sanctions lists.

### PredicateClient (current) Vault

- **Deploy:** new Vault `0x8d3365…8fF2` on Sepolia (block 10707983, gasUsed 1,040,580). View calls verified (owner / registry / policyID).
- **Deposits (PredicateClient):** compliant → confirmed on-chain, ~92-109k gas/tx (≈10-30k more than the Basic variant due to the larger Statement encoding the Registry has to hash).
- **Replay protection:** still triggers under the new Statement shape; revert message includes the new `deposit(bytes32 _recipient, (...attestation...))` signature in the trace.
- **End-to-end alignment confirmed:** `data` (selector + recipient) and `msg_value` from the API request match the contract's internal `abi.encodeWithSignature` — otherwise signature recovery would fail before reaching the `require` line.

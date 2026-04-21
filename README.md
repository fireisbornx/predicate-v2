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

## Phase 2 — Sepolia (upcoming)

Deploy a `BasicPredicateClient` Vault to Sepolia, register it in the dashboard, and submit an attestation onchain. Details to follow once Phase 1 is confirmed.

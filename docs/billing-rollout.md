# MetaMask BEP-20 USDT Billing Rollout

Payments use **USDT (BEP-20)** on **BNB Smart Chain** (BSC). Users connect MetaMask, send USDT to your payment address, and the API credits their prepaid balance after verifying the on-chain transfer.

## Migration

1. Ensure API env has `DATABASE_URL` and billing envs set:
  - `PAYMENT_CHAIN_ID` (default `56` for BSC mainnet; use `97` for BSC testnet)
  - `PAYMENT_RPC_URL` (e.g. `https://bsc-dataseed.binance.org/` or your BSC RPC)
  - `PAYMENT_TOKEN_ADDRESS` (BEP-20 USDT: `0x55d398326f99059fF775485246999027B3197955` on BSC mainnet)
  - `PAYMENT_CONTRACT_ADDRESS` (your wallet or contract that receives USDT)
  - `PAYMENT_MIN_CONFIRMATIONS` (default `1`)
  - Legacy names still work: `BASE_CHAIN_ID`, `BASE_RPC_URL`, `USDC_TOKEN_ADDRESS`
2. Apply Prisma migration:
  - `npm run db:migrate:with-env --workspace=database`
3. Regenerate/build DB client:
  - `npm run db:generate -w database`
  - `npm run build --workspace=database`

## Initial Billing Config

Use admin UI (`/admin/billing`) or API `PATCH /api/admin/billing/config`:

- `active`: `true`
- `pricingMode`: `FIXED`
- `fixedJdParseUsd`: `0.007`
- `fixedResumeTailorUsd`: `0.0028`
- `chainId`: BSC mainnet `56` (or testnet `97`)
- `usdcTokenAddress`: BEP-20 USDT token contract (the transaction is sent **to** this address).
- `paymentContractAddress`: recipient of the USDT transfer (your wallet or contract). Can be an EOA; the app sends a BEP-20 `transfer(recipient, amount)` to the token contract.

## Validation Checklist

### 1) Payment Verification

- Connect MetaMask on BNB Smart Chain (add network if needed: chain ID 56).
- Go to Top up wallet page; trigger package top-up or custom top-up.
- Confirm USDT (BEP-20) transfer from wallet to configured payment address.
- Verify API `POST /api/billing/submit-tx` returns `ok: true`.
- Verify `GET /api/billing/balance` shows increased `balanceUsd` and `CREDIT` ledger row.

### 2) Debit Enforcement

- Set low balance (or use a user with low balance).
- Attempt JD parse/tailor as non-admin:
  - Should return `402` with `INSUFFICIENT_CREDITS` when balance is insufficient.
- Top up and retry:
  - Request should proceed.
  - Verify `DEBIT` entries in `credit_ledgers`.

### 3) Idempotency

- Submit the same `txHash` multiple times to `POST /api/billing/submit-tx`.
- Expected:
  - Only one `payment_txs` row for that hash.
  - Only one `CREDIT` ledger record for that hash reference.
  - User balance increases once.

### 4) Admin Audit

- Open `/admin/billing`.
- Verify billing config reflects latest values.
- Verify transaction list shows tx status, amount, user, and confirmations.

### 5) Subscription Plans

- Plans are now:
  - Free: `$0/month`, resumes limit `1`
  - Basic: `$5/month`, resumes limit `3`
  - Pro: `$5/month`, resumes limit `unlimited`
- In Generate page, choose a plan card to call `POST /api/billing/subscribe`.
- For paid plans, backend debits prepaid USDT credits first; insufficient balance returns `402`.
- Resume create/duplicate endpoints enforce plan resume caps for non-unlimited plans.

## Operational Notes

- Billing debit is bypassed when billing `active` is false.
- Admin users are exempt from credit debit.
- Daily usage caps remain active and are enforced alongside billing checks.


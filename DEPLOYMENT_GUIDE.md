# Deployment Guide

This guide covers compiling, testing, and deploying the **Freelance Smart Agreement** application.

## Prerequisites

1. **Node.js & npm**: Installed locally for compiling, testing, and building the Vite frontend.
2. **MetaMask Extension**: Installed in your browser.
3. **Testnet ETH**: Sepolia ETH for deploying and interacting with contracts (e.g., from the [Google Cloud Web3 Faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia)).
4. **Vercel Account** *(optional)*: For hosting the frontend.

---

## Part 1: Compiling & Testing Locally

Whenever you modify `Agreement.sol`, regenerate `abis.js` and run the test suite before deploying:

```bash
npm install
npm run compile   # Compiles Agreement.sol via solc and rewrites abis.js
npm test          # Runs Hardhat tests in test/Agreement.test.js
npm run build     # Runs compile.js and builds the Vite bundle into dist/
```

---

## Part 2: Smart Contract Deployment

Each agreement is an individual escrow contract instance deployed with 4 constructor arguments plus the locked ETH value:
- `_freelancer`: Freelancer wallet address (`!= client`, `!= arbiter`)
- `_agreementText`: Description of the deliverable
- `_arbiter`: Trusted third-party arbiter address (`!= client`, `!= freelancer`)
- `_deadlineDays`: Whole number of days (`>= 1`) before deadline-triggered refunds/disputes apply

### Option A: Deploy via the Web App (Recommended)
The frontend uses `AGREEMENT_ABI` and `AGREEMENT_BYTECODE` generated in `abis.js` by `compile.js`.
1. Open the web app locally (`npm run dev`) or on your deployed Vercel URL.
2. Click **Connect Wallet** (ensure MetaMask is on **Sepolia** or your target EVM network).
3. Fill in **Freelancer Address**, **Arbiter Address**, **Agreement Text**, **Payment Amount (ETH)**, and **Deadline (Days)**.
4. Click **Create & Lock Contract** and confirm in MetaMask.
5. Share the resulting **Contract Address** with the Freelancer and Arbiter so they can load it under **Manage Agreement**.

### Option B: Deploy via Remix IDE (Optional)
1. Open [Remix IDE](https://remix.ethereum.org/) and paste `Agreement.sol`.
2. Compile with Solidity `0.8.x` (project uses `0.8.33`).
3. In **Deploy & Run Transactions**, choose **Injected Provider - MetaMask**.
4. Enter `_freelancer`, `_agreementText`, `_arbiter`, `_deadlineDays`, and set **Value** (ETH/Wei) to lock.
5. Deploy, copy the deployed contract address, and paste it into **Manage Agreement → Load** in the web app.

---

## Part 3: Frontend Deployment (Vercel)

[vercel.json](vercel.json) is preconfigured for Vite:
- `installCommand`: `npm install`
- `buildCommand`: `npm run build` (automatically runs `node compile.js && vite build`)
- `outputDirectory`: `dist`
- `framework`: `vite`

### Steps
1. Push your changes to GitHub (`main`).
2. In the [Vercel Dashboard](https://vercel.com/dashboard), click **Add New... → Project** and import the repository.
3. Vercel will automatically pick up `vercel.json` settings (`Vite` framework, `dist` output).
4. Click **Deploy**.

---

## Troubleshooting

### 1. Mixed Content / Localhost RPC on HTTPS
If the frontend is hosted on Vercel (`https://`), browsers block connections to insecure `http://localhost:8545` RPC nodes. Use a public testnet such as **Sepolia** in MetaMask when testing the hosted deployment.

### 2. Missing or Stale Bytecode
If deploying from the UI fails after editing `Agreement.sol`, run `npm run compile` (or `npm run build`) to regenerate `abis.js`, then commit and push the updated `abis.js`.

### 3. Wallet Account or Network Changes
The app automatically listens for MetaMask `accountsChanged` and `chainChanged` events. If a loaded contract disappears after switching networks, verify that the contract address exists on the newly selected network.

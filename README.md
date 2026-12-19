# Freelance Smart Payment Agreement

## Abstract
This project implements a decentralized freelance payment escrow system using Ethereum smart contracts. It removes the need for high-fee intermediaries by locking payment funds on-chain until work is submitted and confirmed, while protecting both parties through deadline-based refunds, a post-confirmation release grace period, and third-party dispute arbitration.

## Problem Statement
In traditional freelance work, trust is a major issue:
1. **Freelancers** fear not getting paid after delivering work.
2. **Clients** fear paying upfront without receiving quality work.
Existing platforms (Upwork, Fiverr) often charge high fees (20%+) to mediate this trust.

## Features & Objectives
1. **Trustless Escrow**: ETH is locked in [Agreement.sol](Agreement.sol) on deployment.
2. **Three-Party Roles**: Distinct **Client**, **Freelancer**, and **Arbiter** addresses enforced at deployment.
3. **Structured Lifecycle**:
   - `CREATED` → Freelancer calls `submitWork()` → `WORK_SUBMITTED`
   - `WORK_SUBMITTED` → Client calls `confirmWork()` → `WORK_CONFIRMED`
   - `WORK_CONFIRMED` → Client calls `releasePayment()` (or Freelancer claims after the 3-day `RELEASE_GRACE_PERIOD`) → `COMPLETED`
4. **Deadline & Refund Protection**:
   - If the deadline passes while status is still `CREATED`, the Client can call `refund()` (`REFUNDED`).
   - If the deadline passes in `CREATED` or `WORK_SUBMITTED`, the Freelancer can call `raiseDispute()` (`DISPUTED`).
5. **Bilateral Dispute Resolution**:
   - The Client can call `raiseDispute()` anytime while status is `WORK_SUBMITTED` (e.g., unsatisfactory delivery).
   - The Arbiter calls `resolveDispute(bool inFavorOfFreelancer)` to award the Freelancer (`COMPLETED`) or refund the Client (`REFUNDED`).
6. **Live ETH → USD Estimates & Debug Console**: Displays CoinGecko ETH/USD estimates and an optional on-screen debug log.

## System Architecture
- **Smart Contract**: Solidity `^0.8.0` ([Agreement.sol](Agreement.sol)), compiled via `solc` (`^0.8.33`).
- **Compiler Script**: [compile.js](compile.js) automatically compiles `Agreement.sol` and generates [abis.js](abis.js) (`AGREEMENT_ABI` and `AGREEMENT_BYTECODE`).
- **Frontend**: Vanilla HTML/CSS/ES Modules ([index.html](index.html), [style.css](style.css), [app.js](app.js)) bundled with **Vite** (`^6.0.0`).
- **Blockchain Client**: **Ethers.js v6** (`6.11.1`) + **MetaMask** (`window.ethereum`) with automatic `accountsChanged` / `chainChanged` handling.
- **Test Suite**: **Hardhat** + **Chai** (`test/Agreement.test.js`).

---

## Local Development & Testing

### Prerequisites
- **Node.js** (v18+ recommended) and **npm**
- **MetaMask** browser extension with Sepolia Testnet ETH (e.g., from the [Google Cloud Web3 Faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia))

### 1. Install Dependencies
```bash
npm install
```

### 2. Compile the Smart Contract
Compiles `Agreement.sol` with `solc` and updates `abis.js`:
```bash
npm run compile
```

### 3. Run the Automated Test Suite
Runs the Hardhat unit tests covering deployment validation, happy path, access control, deadlines/refunds, deadlock protections, and arbiter dispute resolution:
```bash
npm test
```

### 4. Start the Local Dev Server
```bash
npm run dev
```
Open the local Vite URL in your browser and connect MetaMask (e.g., on **Sepolia**).

---

## Step-by-Step User Flow

1. **Connect Wallet**: Click **Connect Wallet** and approve MetaMask. Switching accounts or networks in MetaMask automatically updates the UI.
2. **Create Agreement (Client)**:
   - Enter distinct **Freelancer Address** and **Arbiter Address**.
   - Enter the **Agreement Text** (scope of work), **Payment Amount (ETH)**, and **Deadline (Days)** (whole number ≥ 1).
   - Click **Create & Lock Contract** and confirm the transaction in MetaMask.
3. **Deliver & Confirm**:
   - **Freelancer** loads the contract address and clicks **Submit Work** (`WORK_SUBMITTED`).
   - **Client** reviews the work and either clicks **Confirm Work** (`WORK_CONFIRMED`) or **Raise Dispute** (`DISPUTED`).
4. **Release / Claim Payment**:
   - **Client** clicks **Release Payment** (`COMPLETED`).
   - If the Client does not release within the 3-day `RELEASE_GRACE_PERIOD` after confirming, the **Freelancer** can click **Claim Payment** (or **Raise Dispute**).
5. **Deadline Refund / Dispute**:
   - If the deadline expires while still `CREATED`, the **Client** can click **Claim Refund** (`REFUNDED`), or the **Freelancer** can click **Raise Dispute** (`DISPUTED`).
   - When `DISPUTED`, the **Arbiter** sees **Award Freelancer** (`COMPLETED`) and **Award Client** (`REFUNDED`).

## Future Scope
- **Milestone-Based Payments**: Split larger engagements into incremental escrow releases.
- **ERC-20 Stablecoin Support**: Allow USDC/USDT escrow to avoid ETH volatility.
- **Arbiter Incentives**: Optional arbitration fee for resolving disputes.

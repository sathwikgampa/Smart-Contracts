import { AGREEMENT_ABI, AGREEMENT_BYTECODE } from './abis.js';

// ─────────────────────────── Constants ──────────────────────────────────────
const STATUS_MAP = ["CREATED", "WORK_SUBMITTED", "WORK_CONFIRMED", "COMPLETED", "DISPUTED", "REFUNDED"];
const STATUS_COLOR = {
    CREATED: "#3b82f6",
    WORK_SUBMITTED: "#f59e0b",
    WORK_CONFIRMED: "#10b981",
    COMPLETED: "#6d28d9",
    DISPUTED: "#ef4444",
    REFUNDED: "#6b7280",
};

let provider, signer, agreementContract;
let ethUsdPrice = null;

// ─────────────────────────── DOM helpers ─────────────────────────────────────
const $ = (id) => document.getElementById(id);

// ─────────────────────────── Debug logger (dev-only) ─────────────────────────
function logToScreen(msg, type = 'info') {
    console.log(msg);
    const debugArea = $('debugArea');
    if (!debugArea) return;
    const line = document.createElement('div');
    line.innerText = `[${new Date().toLocaleTimeString()}] ${msg}`;
    line.style.color = type === 'error' ? '#ef4444' : type === 'success' ? '#10b981' : '#94a3b8';
    debugArea.prepend(line);
}

$('debugToggleBtn').addEventListener('click', () => {
    $('debugPanel').classList.toggle('hidden');
});
$('clearDebugBtn').addEventListener('click', () => {
    $('debugArea').innerHTML = '';
});

// ─────────────────────────── ETH → USD Price ─────────────────────────────────
async function fetchEthPrice() {
    try {
        const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd');
        const data = await res.json();
        ethUsdPrice = data.ethereum.usd;
        $('ethPriceDisplay').innerText = `1 ETH ≈ $${ethUsdPrice.toLocaleString()}`;
        logToScreen(`ETH price fetched: $${ethUsdPrice}`, 'success');
    } catch {
        $('ethPriceDisplay').innerText = '1 ETH = price unavailable';
    }
}

function formatUsd(ethAmount) {
    if (!ethUsdPrice || !ethAmount) return '';
    const usd = (parseFloat(ethAmount) * ethUsdPrice).toFixed(2);
    return `≈ $${parseFloat(usd).toLocaleString()}`;
}

fetchEthPrice();

// Live ETH→USD estimate while typing payment amount
$('paymentAmount').addEventListener('input', (e) => {
    $('ethUsdEstimate').innerText = formatUsd(e.target.value);
});

// ─────────────────────────── Wallet Connection ───────────────────────────────
$('connectBtn').addEventListener('click', async () => {
    logToScreen("Connect button clicked...");
    if (typeof window.ethereum === 'undefined') {
        alert("MetaMask is not installed!");
        window.open('https://metamask.io/download/', '_blank');
        return;
    }

    try {
        $('connectBtn').innerText = "Connecting...";
        $('connectBtn').disabled = true;

        provider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await provider.send("eth_requestAccounts", []);
        if (accounts.length === 0) throw new Error("No accounts found");

        signer = await provider.getSigner();
        const address = await signer.getAddress();

        logToScreen(`Connected: ${address}`, 'success');
        $('walletAddress').innerText = `Connected: ${address.substring(0, 6)}...${address.substring(38)}`;
        $('connectBtn').innerText = "Wallet Connected ✓";
        $('connectBtn').disabled = true;
        $('connectBtn').style.background = "linear-gradient(135deg, #10b981, #059669)";

        const network = await provider.getNetwork();
        logToScreen(`Network: ${network.name} (Chain ID: ${network.chainId})`);

        if ($('contractAddress').value) {
            $('loadContractBtn').click();
        }
    } catch (error) {
        logToScreen(`Connection Error: ${error.message || error}`, 'error');
        alert("Connection Failed. See debug log.");
        $('connectBtn').innerText = "Connect Wallet";
        $('connectBtn').disabled = false;
    }
});

// ─────────────────────────── Create Contract ─────────────────────────────────
$('createContractBtn').addEventListener('click', async () => {
    if (!signer) return alert("Please connect wallet first");
    if (!AGREEMENT_BYTECODE || AGREEMENT_BYTECODE.includes("YOUR_BYTECODE")) {
        return alert("Bytecode missing! Run `npm run compile` first.");
    }

    const freelancerAddr = $('freelancerAddress').value.trim();
    const arbiterAddr = $('arbiterAddress').value.trim();
    const agreementText = $('agreementText').value.trim();
    const paymentEth = $('paymentAmount').value;
    const deadlineDays = $('deadlineDays').value;

    if (!freelancerAddr || !arbiterAddr || !agreementText || !paymentEth || !deadlineDays) {
        return alert("Please fill all fields.");
    }
    if (!ethers.isAddress(freelancerAddr)) return alert("Invalid Freelancer Address");
    if (!ethers.isAddress(arbiterAddr)) return alert("Invalid Arbiter Address");
    if (parseInt(deadlineDays) < 1) return alert("Deadline must be at least 1 day");

    $('deployStatus').innerText = "Deploying... Please confirm in MetaMask.";
    logToScreen("Initiating deployment...");

    try {
        const factory = new ethers.ContractFactory(AGREEMENT_ABI, AGREEMENT_BYTECODE, signer);
        const amountWei = ethers.parseEther(paymentEth);

        const contract = await factory.deploy(
            freelancerAddr,
            agreementText,
            arbiterAddr,
            BigInt(deadlineDays),
            { value: amountWei }
        );

        $('deployStatus').innerText = "Waiting for confirmation...";
        logToScreen("Transaction sent. Waiting for confirmation...");
        await contract.waitForDeployment();
        const address = await contract.getAddress();

        $('deployStatus').innerText = `✅ Contract Deployed at: ${address}`;
        $('contractAddress').value = address;
        logToScreen(`Contract Deployed! Address: ${address}`, 'success');
        loadContract(address);
    } catch (error) {
        console.error(error);
        logToScreen(`Deployment Error: ${error.message}`, 'error');
        $('deployStatus').innerText = `❌ Error: ${error.message}`;
    }
});

// ─────────────────────────── Load Contract ───────────────────────────────────
$('loadContractBtn').addEventListener('click', () => {
    const address = $('contractAddress').value.trim();
    if (ethers.isAddress(address)) {
        loadContract(address);
    } else {
        alert("Invalid contract address.");
    }
});

async function loadContract(address) {
    if (!signer) return alert("Connect wallet first");

    try {
        logToScreen(`Loading contract at ${address}...`);
        agreementContract = new ethers.Contract(address, AGREEMENT_ABI, signer);
        await refreshContractDetails();
        $('contractDetails').classList.remove('hidden');
        logToScreen("Contract loaded successfully.", 'success');
    } catch (error) {
        console.error(error);
        logToScreen(`Load Error: ${error.message}`, 'error');
        alert("Failed to load contract. Check the address and your network.");
    }
}

// ─────────────────────────── Refresh UI ──────────────────────────────────────
async function refreshContractDetails() {
    if (!agreementContract) return;

    try {
        // getDetails returns: client, freelancer, arbiter, agreementText, paymentAmount, deadline, status
        const d = await agreementContract.getDetails();
        const clientAddr   = d[0];
        const freelancerAddr = d[1];
        const arbiterAddr  = d[2];
        const taskText     = d[3];
        const amount       = ethers.formatEther(d[4]);
        const deadlineTs   = Number(d[5]);
        const statusIdx    = Number(d[6]);
        const statusLabel  = STATUS_MAP[statusIdx];

        // Populate info grid
        $('displayAgreementText').innerText = taskText;
        $('displayClient').innerText = clientAddr;
        $('displayFreelancer').innerText = freelancerAddr;
        $('displayArbiter').innerText = arbiterAddr;
        $('displayAmount').innerText = amount;
        $('displayAmountUsd').innerText = formatUsd(amount);

        // Deadline
        const deadlineDate = new Date(deadlineTs * 1000);
        const now = Date.now();
        const isPast = now > deadlineTs * 1000;
        $('displayDeadline').innerText = `${deadlineDate.toLocaleDateString()} ${deadlineDate.toLocaleTimeString()} ${isPast ? '(Expired)' : ''}`;
        $('displayDeadline').style.color = isPast ? '#ef4444' : '#10b981';

        // Status badge
        const badge = $('contractStatus');
        badge.innerText = statusLabel;
        badge.style.background = STATUS_COLOR[statusLabel] || '#6b7280';

        // Role detection
        if (!signer) return;
        const userAddress = (await signer.getAddress()).toLowerCase();
        const isClient     = userAddress === clientAddr.toLowerCase();
        const isFreelancer = userAddress === freelancerAddr.toLowerCase();
        const isArbiter    = userAddress === arbiterAddr.toLowerCase();

        const roleDisplay = $('roleInfo');
        if (isClient) {
            roleDisplay.innerText = "🧑‍💼 You are the Client";
            roleDisplay.style.color = "#3b82f6";
        } else if (isFreelancer) {
            roleDisplay.innerText = "👷 You are the Freelancer";
            roleDisplay.style.color = "#10b981";
        } else if (isArbiter) {
            roleDisplay.innerText = "⚖️ You are the Arbiter";
            roleDisplay.style.color = "#f59e0b";
        } else {
            roleDisplay.innerText = "👁 You are an Observer";
            roleDisplay.style.color = "#6b7280";
        }

        // Button visibility — hide all first
        document.querySelectorAll('.action-buttons button').forEach(btn => btn.classList.add('hidden'));

        if (isClient) {
            // Client: Confirm Work (needs WORK_SUBMITTED), Release Payment (needs WORK_CONFIRMED), Refund (needs CREATED + past deadline)
            if (statusIdx === 1) showBtn('confirmWorkBtn');       // WORK_SUBMITTED
            if (statusIdx === 2) showBtn('releasePaymentBtn');    // WORK_CONFIRMED
            if (statusIdx === 0 && isPast) showBtn('refundBtn');  // CREATED + deadline passed
        }

        if (isFreelancer) {
            if (statusIdx === 0) showBtn('submitWorkBtn');         // CREATED
            if ((statusIdx === 0 || statusIdx === 1) && isPast) showBtn('raiseDisputeBtn'); // past deadline
        }

        if (isArbiter) {
            if (statusIdx === 4) {                                 // DISPUTED
                showBtn('resolveFreelancerBtn');
                showBtn('resolveClientBtn');
            }
        }

    } catch (error) {
        logToScreen(`Refresh Error: ${error.message}`, 'error');
    }
}

function showBtn(id) {
    const btn = $(id);
    if (btn) btn.classList.remove('hidden');
}

// ─────────────────────────── Actions ─────────────────────────────────────────
async function sendTx(fn, successMsg) {
    $('actionStatus').innerText = "⏳ Waiting for MetaMask confirmation...";
    try {
        const tx = await fn();
        $('actionStatus').innerText = "⏳ Transaction submitted. Waiting for block...";
        await tx.wait();
        $('actionStatus').innerText = `✅ ${successMsg}`;
        logToScreen(successMsg, 'success');
        await refreshContractDetails();
    } catch (error) {
        const reason = error.reason || error.message || "Unknown error";
        $('actionStatus').innerText = `❌ Error: ${reason}`;
        logToScreen(`Error: ${reason}`, 'error');
    }
}

$('submitWorkBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.submitWork(), "Work submitted! Awaiting client confirmation."));

$('confirmWorkBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.confirmWork(), "Work confirmed!"));

$('releasePaymentBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.releasePayment(), "Payment released to freelancer! 🎉"));

$('refundBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.refund(), "Refund claimed by client."));

$('raiseDisputeBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.raiseDispute(), "Dispute raised! Arbiter will resolve."));

$('resolveFreelancerBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.resolveDispute(true), "Dispute resolved — paid to freelancer."));

$('resolveClientBtn').addEventListener('click', () =>
    sendTx(() => agreementContract.resolveDispute(false), "Dispute resolved — refunded to client."));

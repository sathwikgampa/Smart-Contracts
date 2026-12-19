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
let walletListenersAttached = false;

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
function setConnectedUi(address) {
    $('walletAddress').innerText = `Connected: ${address.substring(0, 6)}...${address.substring(38)}`;
    $('connectBtn').innerText = "Wallet Connected ✓";
    $('connectBtn').disabled = true;
    $('connectBtn').style.background = "linear-gradient(135deg, #10b981, #059669)";
}

function setDisconnectedUi() {
    signer = null;
    agreementContract = null;
    $('walletAddress').innerText = "Not Connected";
    $('connectBtn').innerText = "Connect Wallet";
    $('connectBtn').disabled = false;
    $('connectBtn').style.background = "";
    $('contractDetails').classList.add('hidden');
}

function attachWalletListeners() {
    if (walletListenersAttached || !window.ethereum?.on) return;
    walletListenersAttached = true;

    window.ethereum.on('accountsChanged', async (accounts) => {
        if (!accounts || accounts.length === 0) {
            logToScreen("Wallet disconnected.", 'info');
            setDisconnectedUi();
            return;
        }
        try {
            provider = new ethers.BrowserProvider(window.ethereum);
            signer = await provider.getSigner();
            const address = await signer.getAddress();
            setConnectedUi(address);
            logToScreen(`Account switched: ${address}`, 'success');

            if (agreementContract) {
                agreementContract = agreementContract.connect(signer);
                await refreshContractDetails();
            }
        } catch (error) {
            logToScreen(`Account switch error: ${error.message || error}`, 'error');
        }
    });

    window.ethereum.on('chainChanged', async () => {
        try {
            provider = new ethers.BrowserProvider(window.ethereum);
            const network = await provider.getNetwork();
            logToScreen(`Network switched: ${network.name} (Chain ID: ${network.chainId})`, 'info');

            const accounts = await provider.send("eth_accounts", []);
            if (accounts.length === 0) {
                setDisconnectedUi();
                return;
            }
            signer = await provider.getSigner();
            const address = await signer.getAddress();
            setConnectedUi(address);

            const loadedAddr = $('contractAddress').value.trim();
            if (agreementContract && ethers.isAddress(loadedAddr)) {
                await loadContract(loadedAddr, { silent: true });
            }
        } catch (error) {
            logToScreen(`Network switch error: ${error.message || error}`, 'error');
        }
    });
}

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

        attachWalletListeners();
        logToScreen(`Connected: ${address}`, 'success');
        setConnectedUi(address);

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
    const paymentEth = $('paymentAmount').value.trim();
    const deadlineDays = $('deadlineDays').value.trim();

    if (!freelancerAddr || !arbiterAddr || !agreementText || !paymentEth || !deadlineDays) {
        return alert("Please fill all fields.");
    }
    if (!ethers.isAddress(freelancerAddr)) return alert("Invalid Freelancer Address");
    if (!ethers.isAddress(arbiterAddr)) return alert("Invalid Arbiter Address");

    const clientAddr = (await signer.getAddress()).toLowerCase();
    if (freelancerAddr.toLowerCase() === clientAddr) {
        return alert("Client and Freelancer addresses must be different.");
    }
    if (arbiterAddr.toLowerCase() === clientAddr) {
        return alert("Client and Arbiter addresses must be different.");
    }
    if (freelancerAddr.toLowerCase() === arbiterAddr.toLowerCase()) {
        return alert("Freelancer and Arbiter addresses must be different.");
    }

    let amountWei;
    try {
        amountWei = ethers.parseEther(paymentEth);
    } catch {
        return alert("Invalid payment amount. Enter a positive ETH number.");
    }
    if (amountWei <= 0n) {
        return alert("Payment amount must be greater than 0 ETH.");
    }

    if (!/^\d+$/.test(deadlineDays) || BigInt(deadlineDays) < 1n) {
        return alert("Deadline must be a whole number of at least 1 day.");
    }

    $('deployStatus').innerText = "Deploying... Please confirm in MetaMask.";
    logToScreen("Initiating deployment...");

    try {
        const factory = new ethers.ContractFactory(AGREEMENT_ABI, AGREEMENT_BYTECODE, signer);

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
        const reason = error.shortMessage || error.reason || error.message;
        logToScreen(`Deployment Error: ${reason}`, 'error');
        $('deployStatus').innerText = `❌ Error: ${reason}`;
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

async function loadContract(address, { silent = false } = {}) {
    if (!signer) return alert("Connect wallet first");

    try {
        logToScreen(`Loading contract at ${address}...`);
        agreementContract = new ethers.Contract(address, AGREEMENT_ABI, signer);
        const loaded = await refreshContractDetails();
        if (!loaded) {
            throw new Error("Could not read Agreement details from this address on the active network.");
        }
        $('contractDetails').classList.remove('hidden');
        logToScreen("Contract loaded successfully.", 'success');
    } catch (error) {
        console.error(error);
        agreementContract = null;
        $('contractDetails').classList.add('hidden');
        logToScreen(`Load Error: ${error.message}`, 'error');
        if (!silent) {
            alert("Failed to load contract. Check the address and your network.");
        }
    }
}

// ─────────────────────────── Refresh UI ──────────────────────────────────────
async function refreshContractDetails() {
    if (!agreementContract) return false;

    try {
        // getDetails returns: client, freelancer, arbiter, agreementText, paymentAmount, deadline, status
        const [d, confirmedAtRaw, gracePeriodRaw] = await Promise.all([
            agreementContract.getDetails(),
            agreementContract.confirmedAt(),
            agreementContract.RELEASE_GRACE_PERIOD(),
        ]);
        const clientAddr   = d[0];
        const freelancerAddr = d[1];
        const arbiterAddr  = d[2];
        const taskText     = d[3];
        const amount       = ethers.formatEther(d[4]);
        const deadlineTs   = Number(d[5]);
        const statusIdx    = Number(d[6]);
        const statusLabel  = STATUS_MAP[statusIdx];
        const confirmedAtTs = Number(confirmedAtRaw);
        const gracePeriodSec = Number(gracePeriodRaw);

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
        const isPastGrace = confirmedAtTs > 0 && now > (confirmedAtTs + gracePeriodSec) * 1000;
        $('displayDeadline').innerText = `${deadlineDate.toLocaleDateString()} ${deadlineDate.toLocaleTimeString()} ${isPast ? '(Expired)' : ''}`;
        $('displayDeadline').style.color = isPast ? '#ef4444' : '#10b981';

        // Status badge
        const badge = $('contractStatus');
        badge.innerText = statusLabel;
        badge.style.background = STATUS_COLOR[statusLabel] || '#6b7280';

        // Role detection
        if (!signer) return true;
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
            // Client: Confirm or Dispute (needs WORK_SUBMITTED), Release Payment (needs WORK_CONFIRMED), Refund (needs CREATED + past deadline)
            if (statusIdx === 1) {
                showBtn('confirmWorkBtn');
                showBtn('raiseDisputeBtn');
            }
            if (statusIdx === 2) {
                $('releasePaymentBtn').innerText = "💸 Release Payment";
                showBtn('releasePaymentBtn');
            }
            if (statusIdx === 0 && isPast) showBtn('refundBtn');
        }

        if (isFreelancer) {
            if (statusIdx === 0) showBtn('submitWorkBtn');
            if ((statusIdx === 0 || statusIdx === 1) && isPast) showBtn('raiseDisputeBtn');
            if (statusIdx === 2 && isPastGrace) {
                $('releasePaymentBtn').innerText = "💸 Claim Payment";
                showBtn('releasePaymentBtn');
                showBtn('raiseDisputeBtn');
            }
        }

        if (isArbiter) {
            if (statusIdx === 4) {                                 // DISPUTED
                showBtn('resolveFreelancerBtn');
                showBtn('resolveClientBtn');
            }
        }

        return true;
    } catch (error) {
        logToScreen(`Refresh Error: ${error.message}`, 'error');
        return false;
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
        const reason = error.shortMessage || error.reason || error.message || "Unknown error";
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

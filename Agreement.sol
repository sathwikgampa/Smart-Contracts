// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

/**
 * @title Freelance Agreement Smart Contract
 * @dev Implements an escrow system with dispute resolution and deadline/refund support.
 */
contract Agreement {
    // State variables
    address public client;
    address payable public freelancer;
    address public arbiter;
    string public agreementText;
    uint256 public paymentAmount;
    uint256 public deadline; // Unix timestamp
    uint256 public confirmedAt; // Unix timestamp when client confirmed work
    uint256 public constant RELEASE_GRACE_PERIOD = 3 days;

    // Enum to track contract status
    enum Status { CREATED, WORK_SUBMITTED, WORK_CONFIRMED, COMPLETED, DISPUTED, REFUNDED }
    Status public currentStatus;

    // Events
    event ContractCreated(address client, address freelancer, address arbiter, uint256 amount, uint256 deadline);
    event WorkSubmitted();
    event WorkConfirmed();
    event PaymentReleased(address freelancer, uint256 amount);
    event DisputeRaised(address raisedBy);
    event DisputeResolved(bool inFavorOfFreelancer, uint256 amount);
    event ClientRefunded(address client, uint256 amount);

    /**
     * @dev Constructor to initialize the agreement and lock funds.
     * @param _freelancer The address of the freelancer wallet.
     * @param _agreementText A short description of the work.
     * @param _arbiter A trusted third-party who can resolve disputes.
     * @param _deadlineDays Number of days before the client can claim a refund.
     */
    constructor(
        address payable _freelancer,
        string memory _agreementText,
        address _arbiter,
        uint256 _deadlineDays
    ) payable {
        require(msg.value > 0, "Payment amount must be greater than 0");
        require(_freelancer != address(0), "Invalid freelancer address");
        require(_arbiter != address(0), "Invalid arbiter address");
        require(_freelancer != msg.sender, "Client and freelancer cannot be the same");
        require(_arbiter != msg.sender, "Client and arbiter cannot be the same");
        require(_arbiter != _freelancer, "Freelancer and arbiter cannot be the same");
        require(_deadlineDays > 0, "Deadline must be at least 1 day");

        client = msg.sender;
        freelancer = _freelancer;
        arbiter = _arbiter;
        agreementText = _agreementText;
        paymentAmount = msg.value;
        deadline = block.timestamp + (_deadlineDays * 1 days);
        currentStatus = Status.CREATED;

        emit ContractCreated(client, freelancer, arbiter, paymentAmount, deadline);
    }

    // ── Freelancer Actions ──────────────────────────────────────────────────

    /**
     * @dev Freelancer marks their work as submitted for client review.
     */
    function submitWork() public {
        require(msg.sender == freelancer, "Only freelancer can submit work");
        require(currentStatus == Status.CREATED, "Work already submitted or contract is in a later state");

        currentStatus = Status.WORK_SUBMITTED;
        emit WorkSubmitted();
    }

    /**
     * @dev Freelancer can raise a dispute if the deadline has passed without
     *      client confirmation/refund, or if confirmed payment wasn't released
     *      within the grace period. Client can raise a dispute anytime after
     *      work is submitted.
     */
    function raiseDispute() public {
        require(msg.sender == freelancer || msg.sender == client, "Only client or freelancer can raise a dispute");

        if (msg.sender == client) {
            require(currentStatus == Status.WORK_SUBMITTED, "Client can only dispute after work is submitted");
        } else {
            if (currentStatus == Status.WORK_CONFIRMED) {
                require(
                    confirmedAt > 0 && block.timestamp > confirmedAt + RELEASE_GRACE_PERIOD,
                    "Release grace period has not passed yet"
                );
            } else {
                require(
                    currentStatus == Status.WORK_SUBMITTED || currentStatus == Status.CREATED,
                    "Contract not in a disputable state"
                );
                require(block.timestamp > deadline, "Deadline has not passed yet");
            }
        }

        currentStatus = Status.DISPUTED;
        emit DisputeRaised(msg.sender);
    }

    // ── Client Actions ──────────────────────────────────────────────────────

    /**
     * @dev Client confirms work is satisfactory after freelancer submits it.
     */
    function confirmWork() public {
        require(msg.sender == client, "Only client can confirm work");
        require(currentStatus == Status.WORK_SUBMITTED, "Freelancer must submit work first");

        confirmedAt = block.timestamp;
        currentStatus = Status.WORK_CONFIRMED;
        emit WorkConfirmed();
    }

    /**
     * @dev Client releases locked funds to the freelancer after confirming work,
     *      or freelancer claims funds after the post-confirmation grace period.
     */
    function releasePayment() public {
        require(msg.sender == client || msg.sender == freelancer, "Only client or freelancer can release payment");
        require(currentStatus == Status.WORK_CONFIRMED, "Work must be confirmed first");
        if (msg.sender == freelancer) {
            require(
                confirmedAt > 0 && block.timestamp > confirmedAt + RELEASE_GRACE_PERIOD,
                "Release grace period has not passed yet"
            );
        }
        require(address(this).balance >= paymentAmount, "Insufficient funds in contract");

        currentStatus = Status.COMPLETED;
        (bool success, ) = freelancer.call{value: paymentAmount}("");
        require(success, "Transfer failed");

        emit PaymentReleased(freelancer, paymentAmount);
    }

    /**
     * @dev Client can reclaim funds if the freelancer never submitted work
     *      and the deadline has passed.
     */
    function refund() public {
        require(msg.sender == client, "Only client can request refund");
        require(currentStatus == Status.CREATED, "Can only refund if work was never submitted");
        require(block.timestamp > deadline, "Deadline has not passed yet");
        require(address(this).balance >= paymentAmount, "Insufficient funds");

        currentStatus = Status.REFUNDED;
        (bool success, ) = payable(client).call{value: paymentAmount}("");
        require(success, "Refund transfer failed");

        emit ClientRefunded(client, paymentAmount);
    }

    // ── Arbiter Actions ─────────────────────────────────────────────────────

    /**
     * @dev Arbiter resolves a raised dispute.
     * @param inFavorOfFreelancer If true, pays the freelancer. Otherwise, refunds the client.
     */
    function resolveDispute(bool inFavorOfFreelancer) public {
        require(msg.sender == arbiter, "Only arbiter can resolve disputes");
        require(currentStatus == Status.DISPUTED, "No active dispute to resolve");
        require(address(this).balance >= paymentAmount, "Insufficient funds");

        currentStatus = inFavorOfFreelancer ? Status.COMPLETED : Status.REFUNDED;
        address payable recipient = inFavorOfFreelancer ? freelancer : payable(client);
        (bool success, ) = recipient.call{value: paymentAmount}("");
        require(success, "Transfer failed");

        emit DisputeResolved(inFavorOfFreelancer, paymentAmount);
    }

    // ── View ─────────────────────────────────────────────────────────────────

    /**
     * @dev Returns all contract details.
     */
    function getDetails() public view returns (
        address, address, address, string memory, uint256, uint256, Status
    ) {
        return (client, freelancer, arbiter, agreementText, paymentAmount, deadline, currentStatus);
    }
}

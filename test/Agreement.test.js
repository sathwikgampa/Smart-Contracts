const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("Agreement", function () {
  const AGREEMENT_TEXT = "Build decentralized escrow DApp";
  const DEADLINE_DAYS = 7n;
  const ONE_DAY = 24 * 60 * 60;
  const GRACE_PERIOD = 3 * ONE_DAY;
  const PAYMENT = ethers.parseEther("1.0");

  const Status = {
    CREATED: 0n,
    WORK_SUBMITTED: 1n,
    WORK_CONFIRMED: 2n,
    COMPLETED: 3n,
    DISPUTED: 4n,
    REFUNDED: 5n,
  };

  async function deployAgreementFixture() {
    const [client, freelancer, arbiter, outsider] = await ethers.getSigners();
    const Agreement = await ethers.getContractFactory("Agreement");
    const agreement = await Agreement.connect(client).deploy(
      freelancer.address,
      AGREEMENT_TEXT,
      arbiter.address,
      DEADLINE_DAYS,
      { value: PAYMENT }
    );
    await agreement.waitForDeployment();
    return { agreement, client, freelancer, arbiter, outsider };
  }

  describe("Deployment & Constructor Validation", function () {
    it("initializes state variables and emits ContractCreated", async function () {
      const [client, freelancer, arbiter] = await ethers.getSigners();
      const Agreement = await ethers.getContractFactory("Agreement");
      const txPromise = Agreement.connect(client).deploy(
        freelancer.address,
        AGREEMENT_TEXT,
        arbiter.address,
        DEADLINE_DAYS,
        { value: PAYMENT }
      );
      const agreement = await txPromise;
      const receipt = await agreement.deploymentTransaction().wait();
      const block = await ethers.provider.getBlock(receipt.blockNumber);
      const expectedDeadline = BigInt(block.timestamp) + DEADLINE_DAYS * BigInt(ONE_DAY);

      await expect(agreement.deploymentTransaction())
        .to.emit(agreement, "ContractCreated")
        .withArgs(client.address, freelancer.address, arbiter.address, PAYMENT, expectedDeadline);

      const details = await agreement.getDetails();
      expect(details[0]).to.equal(client.address);
      expect(details[1]).to.equal(freelancer.address);
      expect(details[2]).to.equal(arbiter.address);
      expect(details[3]).to.equal(AGREEMENT_TEXT);
      expect(details[4]).to.equal(PAYMENT);
      expect(details[5]).to.equal(expectedDeadline);
      expect(details[6]).to.equal(Status.CREATED);
      expect(await agreement.confirmedAt()).to.equal(0n);
      expect(await agreement.RELEASE_GRACE_PERIOD()).to.equal(BigInt(GRACE_PERIOD));
      expect(await ethers.provider.getBalance(await agreement.getAddress())).to.equal(PAYMENT);
    });

    it("reverts if payment amount is 0", async function () {
      const [client, freelancer, arbiter] = await ethers.getSigners();
      const Agreement = await ethers.getContractFactory("Agreement");
      await expect(
        Agreement.connect(client).deploy(freelancer.address, AGREEMENT_TEXT, arbiter.address, DEADLINE_DAYS, {
          value: 0,
        })
      ).to.be.revertedWith("Payment amount must be greater than 0");
    });

    it("reverts on zero freelancer or arbiter addresses", async function () {
      const [client, freelancer, arbiter] = await ethers.getSigners();
      const Agreement = await ethers.getContractFactory("Agreement");
      await expect(
        Agreement.connect(client).deploy(ethers.ZeroAddress, AGREEMENT_TEXT, arbiter.address, DEADLINE_DAYS, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Invalid freelancer address");

      await expect(
        Agreement.connect(client).deploy(freelancer.address, AGREEMENT_TEXT, ethers.ZeroAddress, DEADLINE_DAYS, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Invalid arbiter address");
    });

    it("reverts if deadlineDays is 0", async function () {
      const [client, freelancer, arbiter] = await ethers.getSigners();
      const Agreement = await ethers.getContractFactory("Agreement");
      await expect(
        Agreement.connect(client).deploy(freelancer.address, AGREEMENT_TEXT, arbiter.address, 0, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Deadline must be at least 1 day");
    });

    it("enforces distinct client, freelancer, and arbiter addresses", async function () {
      const [client, freelancer, arbiter] = await ethers.getSigners();
      const Agreement = await ethers.getContractFactory("Agreement");

      await expect(
        Agreement.connect(client).deploy(client.address, AGREEMENT_TEXT, arbiter.address, DEADLINE_DAYS, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Client and freelancer cannot be the same");

      await expect(
        Agreement.connect(client).deploy(freelancer.address, AGREEMENT_TEXT, client.address, DEADLINE_DAYS, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Client and arbiter cannot be the same");

      await expect(
        Agreement.connect(client).deploy(freelancer.address, AGREEMENT_TEXT, freelancer.address, DEADLINE_DAYS, {
          value: PAYMENT,
        })
      ).to.be.revertedWith("Freelancer and arbiter cannot be the same");
    });
  });

  describe("Happy Path", function () {
    it("completes full submit -> confirm -> release flow and pays freelancer", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();

      await expect(agreement.connect(freelancer).submitWork()).to.emit(agreement, "WorkSubmitted");
      expect(await agreement.currentStatus()).to.equal(Status.WORK_SUBMITTED);

      await expect(agreement.connect(client).confirmWork()).to.emit(agreement, "WorkConfirmed");
      expect(await agreement.currentStatus()).to.equal(Status.WORK_CONFIRMED);
      expect(await agreement.confirmedAt()).to.be.gt(0n);

      await expect(agreement.connect(client).releasePayment())
        .to.emit(agreement, "PaymentReleased")
        .withArgs(freelancer.address, PAYMENT);

      expect(await agreement.currentStatus()).to.equal(Status.COMPLETED);
      expect(await ethers.provider.getBalance(await agreement.getAddress())).to.equal(0n);
    });
  });

  describe("Access Control & Invalid State Transitions", function () {
    it("restricts submitWork to freelancer and CREATED status", async function () {
      const { agreement, client, freelancer, outsider } = await deployAgreementFixture();

      await expect(agreement.connect(client).submitWork()).to.be.revertedWith("Only freelancer can submit work");
      await expect(agreement.connect(outsider).submitWork()).to.be.revertedWith("Only freelancer can submit work");

      await agreement.connect(freelancer).submitWork();
      await expect(agreement.connect(freelancer).submitWork()).to.be.revertedWith(
        "Work already submitted or contract is in a later state"
      );
    });

    it("restricts confirmWork to client and WORK_SUBMITTED status", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();

      await expect(agreement.connect(client).confirmWork()).to.be.revertedWith(
        "Freelancer must submit work first"
      );

      await agreement.connect(freelancer).submitWork();
      await expect(agreement.connect(freelancer).confirmWork()).to.be.revertedWith(
        "Only client can confirm work"
      );
    });

    it("restricts releasePayment to authorized callers and WORK_CONFIRMED status", async function () {
      const { agreement, client, freelancer, arbiter, outsider } = await deployAgreementFixture();

      await expect(agreement.connect(arbiter).releasePayment()).to.be.revertedWith(
        "Only client or freelancer can release payment"
      );
      await expect(agreement.connect(outsider).releasePayment()).to.be.revertedWith(
        "Only client or freelancer can release payment"
      );
      await expect(agreement.connect(client).releasePayment()).to.be.revertedWith(
        "Work must be confirmed first"
      );
    });

    it("restricts raiseDispute and resolveDispute to authorized roles", async function () {
      const { agreement, arbiter, outsider } = await deployAgreementFixture();

      await expect(agreement.connect(arbiter).raiseDispute()).to.be.revertedWith(
        "Only client or freelancer can raise a dispute"
      );
      await expect(agreement.connect(outsider).raiseDispute()).to.be.revertedWith(
        "Only client or freelancer can raise a dispute"
      );
      await expect(agreement.connect(outsider).resolveDispute(true)).to.be.revertedWith(
        "Only arbiter can resolve disputes"
      );
      await expect(agreement.connect(arbiter).resolveDispute(true)).to.be.revertedWith(
        "No active dispute to resolve"
      );
    });
  });

  describe("Deadlines & Refunds", function () {
    it("prevents refund before deadline and allows client refund after deadline in CREATED", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();

      await expect(agreement.connect(freelancer).refund()).to.be.revertedWith("Only client can request refund");
      await expect(agreement.connect(client).refund()).to.be.revertedWith("Deadline has not passed yet");

      await time.increase(Number(DEADLINE_DAYS) * ONE_DAY + 1);

      await expect(agreement.connect(client).refund())
        .to.emit(agreement, "ClientRefunded")
        .withArgs(client.address, PAYMENT);
      expect(await agreement.currentStatus()).to.equal(Status.REFUNDED);
      expect(await ethers.provider.getBalance(await agreement.getAddress())).to.equal(0n);
    });

    it("prevents client refund once work is submitted", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();
      await agreement.connect(freelancer).submitWork();

      await time.increase(Number(DEADLINE_DAYS) * ONE_DAY + 1);
      await expect(agreement.connect(client).refund()).to.be.revertedWith(
        "Can only refund if work was never submitted"
      );
    });

    it("allows freelancer to raise dispute after deadline in CREATED or WORK_SUBMITTED", async function () {
      const { agreement, freelancer } = await deployAgreementFixture();

      await expect(agreement.connect(freelancer).raiseDispute()).to.be.revertedWith(
        "Deadline has not passed yet"
      );

      await agreement.connect(freelancer).submitWork();
      await expect(agreement.connect(freelancer).raiseDispute()).to.be.revertedWith(
        "Deadline has not passed yet"
      );

      await time.increase(Number(DEADLINE_DAYS) * ONE_DAY + 1);

      await expect(agreement.connect(freelancer).raiseDispute())
        .to.emit(agreement, "DisputeRaised")
        .withArgs(freelancer.address);
      expect(await agreement.currentStatus()).to.equal(Status.DISPUTED);
    });
  });

  describe("Deadlock Fixes: Client Disputes & Post-Confirmation Grace Period", function () {
    it("prevents client from disputing in CREATED, but allows client to dispute immediately in WORK_SUBMITTED", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();

      await expect(agreement.connect(client).raiseDispute()).to.be.revertedWith(
        "Client can only dispute after work is submitted"
      );

      await agreement.connect(freelancer).submitWork();

      await expect(agreement.connect(client).raiseDispute())
        .to.emit(agreement, "DisputeRaised")
        .withArgs(client.address);
      expect(await agreement.currentStatus()).to.equal(Status.DISPUTED);
    });

    it("allows freelancer to claim payment directly after post-confirmation grace period", async function () {
      const { agreement, client, freelancer } = await deployAgreementFixture();

      await agreement.connect(freelancer).submitWork();
      await agreement.connect(client).confirmWork();

      await expect(agreement.connect(freelancer).releasePayment()).to.be.revertedWith(
        "Release grace period has not passed yet"
      );

      await time.increase(GRACE_PERIOD + 1);

      await expect(() => agreement.connect(freelancer).releasePayment()).to.changeEtherBalance(
        freelancer,
        PAYMENT
      );
      expect(await agreement.currentStatus()).to.equal(Status.COMPLETED);
    });

    it("allows freelancer to raise dispute after post-confirmation grace period if preferred", async function () {
      const { agreement, client, freelancer, arbiter } = await deployAgreementFixture();

      await agreement.connect(freelancer).submitWork();
      await agreement.connect(client).confirmWork();

      await expect(agreement.connect(freelancer).raiseDispute()).to.be.revertedWith(
        "Release grace period has not passed yet"
      );

      await time.increase(GRACE_PERIOD + 1);

      await expect(agreement.connect(freelancer).raiseDispute())
        .to.emit(agreement, "DisputeRaised")
        .withArgs(freelancer.address);
      expect(await agreement.currentStatus()).to.equal(Status.DISPUTED);

      await expect(() => agreement.connect(arbiter).resolveDispute(true)).to.changeEtherBalance(
        freelancer,
        PAYMENT
      );
      expect(await agreement.currentStatus()).to.equal(Status.COMPLETED);
    });
  });

  describe("Arbiter Dispute Resolution", function () {
    it("awards freelancer and sets status to COMPLETED when resolved in favor of freelancer", async function () {
      const { agreement, client, freelancer, arbiter } = await deployAgreementFixture();
      await agreement.connect(freelancer).submitWork();
      await agreement.connect(client).raiseDispute();

      await expect(agreement.connect(arbiter).resolveDispute(true))
        .to.emit(agreement, "DisputeResolved")
        .withArgs(true, PAYMENT);

      expect(await agreement.currentStatus()).to.equal(Status.COMPLETED);
      expect(await ethers.provider.getBalance(await agreement.getAddress())).to.equal(0n);

      await expect(agreement.connect(arbiter).resolveDispute(false)).to.be.revertedWith(
        "No active dispute to resolve"
      );
    });

    it("refunds client and sets status to REFUNDED when resolved in favor of client", async function () {
      const { agreement, client, freelancer, arbiter } = await deployAgreementFixture();
      await agreement.connect(freelancer).submitWork();
      await agreement.connect(client).raiseDispute();

      await expect(() => agreement.connect(arbiter).resolveDispute(false)).to.changeEtherBalance(
        client,
        PAYMENT
      );

      expect(await agreement.currentStatus()).to.equal(Status.REFUNDED);
      expect(await ethers.provider.getBalance(await agreement.getAddress())).to.equal(0n);
    });
  });
});

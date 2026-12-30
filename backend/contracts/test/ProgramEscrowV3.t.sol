// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {EncryptedInput} from "@fhevm/forge/LibEncryptedInput.sol";
import {TypedValue} from "@fhevm/forge/TypedValue.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {ICleartextErrors} from "@fhevm/forge/ICleartextErrors.sol";
import {euint8, euint64, euint128, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ProgramEscrowV3} from "../src/ProgramEscrowV3.sol";
import {TestToken} from "./helpers/TestToken.sol";

/// All wallets and amounts are synthetic. ACL, input proofs and KMS signatures come from the FHEVM stack.
contract ProgramEscrowV3Test is TestFhevm {
    uint64 internal constant UNIT = 1_000_000;
    uint48 internal constant WINDOW = 2 days;
    bytes32 internal constant A = keccak256("synthetic award A");
    bytes32 internal constant B = keccak256("synthetic award B");
    bytes32 internal constant C = keccak256("synthetic award C");
    uint8 internal constant LOW = 0;
    uint8 internal constant MEDIUM = 1;
    uint8 internal constant HIGH = 2;
    uint8 internal constant CRITICAL = 3;
    uint8 internal constant FAILED = 0;
    uint8 internal constant SUCCESS = 1;
    uint8 internal constant PARTIAL = 2;

    TestToken internal token;
    ProgramEscrowV3 internal escrow;
    address internal owner;
    address internal triager;
    address internal researcher;
    address internal outsider;
    uint256 internal signingKey;
    uint256 internal nonces;

    function setUp() public override {
        owner = makeAddr("owner");
        triager = makeAddr("triager");
        (researcher, signingKey) = makeAddrAndKey("researcher");
        outsider = makeAddr("outsider");
        token = new TestToken(owner, 200 * UNIT);
        escrow = _program(_minimums());
    }

    function _minimums() internal pure returns (uint64[4] memory) {
        return [UNIT, 5 * UNIT, 10 * UNIT, 20 * UNIT];
    }

    function _table() internal pure returns (uint64[4] memory) {
        return [2 * UNIT, 8 * UNIT, 15 * UNIT, 40 * UNIT];
    }

    function _program(uint64[4] memory minimums) internal returns (ProgramEscrowV3 instance) {
        vm.startPrank(owner);
        instance = new ProgramEscrowV3(address(token), triager, 100 * UNIT, WINDOW, keccak256("policy v3"), minimums);
        token.setOperator(address(instance), uint48(block.timestamp + 1 hours));
        vm.stopPrank();
    }

    function _encryptOpening(uint64[4] memory table, uint64 deposit, address target, address sender)
        internal
        returns (externalEuint64[4] memory rewards, externalEuint64 amount, bytes memory proof)
    {
        TypedValue[] memory values = new TypedValue[](5);
        for (uint256 i; i < 4; ++i) {
            values[i] = tvUint64(table[i]);
        }
        values[4] = tvUint64(deposit);
        EncryptedInput memory input = encryptValues(values, target, sender);
        for (uint256 i; i < 4; ++i) {
            rewards[i] = input.externalEuint64At(i);
        }
        return (rewards, input.externalEuint64At(4), input.inputProof());
    }

    function _requestOpen(uint64[4] memory table, uint64 deposit) internal {
        (externalEuint64[4] memory rewards, externalEuint64 amount, bytes memory proof) =
            _encryptOpening(table, deposit, address(escrow), owner);
        vm.prank(owner);
        escrow.open(rewards, amount, proof);
    }

    function _open(uint64 deposit) internal {
        _requestOpen(_table(), deposit);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Draft);
        _settleProgram(SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Open);
    }

    function _requestFund(uint64 amount) internal {
        (externalEuint64 encrypted, bytes memory proof) = encryptUint64(amount, address(escrow), owner);
        vm.prank(owner);
        escrow.fund(encrypted, proof);
    }

    function _consent(bytes32 award, uint256 nonce, uint256 deadline) internal view returns (bytes memory) {
        bytes32 digest = escrow.consentDigest(award, researcher, nonce, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signingKey, digest);
        return abi.encodePacked(r, s, v);
    }

    function _authorize(bytes32 award, uint8 severity) internal {
        uint256 nonce = ++nonces;
        uint256 deadline = block.timestamp + 1 days;
        bytes memory signature = _consent(award, nonce, deadline);
        (externalEuint8 encrypted, bytes memory proof) = encryptUint8(severity, address(escrow), triager);
        vm.prank(triager);
        escrow.authorizeAward(award, researcher, nonce, deadline, signature, encrypted, proof);
        _assertStatus(award, ProgramEscrowV3.Status.ReservePending);
    }

    function _settle(uint256 id, uint8 expected) internal {
        assertNotEq(id, 0);
        (,, euint8 handle) = escrow.operations(id);
        (uint8 result, bytes memory proof) = decryptPublicWithSignatures(handle);
        assertEq(result, expected);
        vm.prank(outsider);
        escrow.finalize(id, result, proof);
        (ProgramEscrowV3.Operation operation,,) = escrow.operations(id);
        assertTrue(operation == ProgramEscrowV3.Operation.None);
    }

    function _settleProgram(uint8 expected) internal {
        _settle(escrow.pendingId(), expected);
        assertEq(escrow.pendingId(), 0);
    }

    function _settleAward(bytes32 award, uint8 expected) internal {
        (uint256 id,,) = escrow.operationOf(award);
        _settle(id, expected);
        (id,,) = escrow.operationOf(award);
        assertEq(id, 0);
    }

    function _reward(bytes32 award, uint8 severity) internal {
        _authorize(award, severity);
        _settleAward(award, SUCCESS);
        _assertStatus(award, ProgramEscrowV3.Status.Reserved);
    }

    function _claim(bytes32 award) internal {
        vm.prank(outsider);
        escrow.claim(award);
        _settleAward(award, SUCCESS);
        _assertStatus(award, ProgramEscrowV3.Status.Paid);
    }

    function _close() internal {
        vm.prank(owner);
        escrow.closeIntake();
        vm.warp(escrow.refundAfter());
    }

    function _assertStatus(bytes32 award, ProgramEscrowV3.Status expected) internal view {
        assertEq(uint8(escrow.statusOf(award)), uint8(expected));
    }

    function _assertAvailable(uint64 amount) internal {
        assertEq(decrypt(escrow.available(), address(escrow), "owner"), amount);
    }

    function _assertAmount(bytes32 award, uint64 amount) internal {
        assertEq(decrypt(escrow.awardAmount(award), address(escrow), "owner"), amount);
    }

    function _assertWallets(uint64 ownerAmount, uint64 researcherAmount) internal {
        assertEq(decrypt(token.confidentialBalanceOf(owner), address(token), "owner"), ownerAmount);
        euint64 paid = token.confidentialBalanceOf(researcher);
        if (euint64.unwrap(paid) == 0) assertEq(researcherAmount, 0);
        else assertEq(decrypt(paid, address(token), "researcher"), researcherAmount);
    }

    function test_FullRewardFlowNeedsNoCustomerTransaction() public {
        _open(100 * UNIT);
        assertTrue(escrow.fundsProven());
        _assertWallets(100 * UNIT, 0);
        _authorize(A, CRITICAL);
        _settleAward(A, SUCCESS);
        _assertAmount(A, 40 * UNIT);
        _assertAvailable(60 * UNIT);
        _claim(A);
        _assertWallets(100 * UNIT, 40 * UNIT);
        _close();
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Settled);
        _assertAvailable(0);
        _assertWallets(160 * UNIT, 40 * UNIT);
    }

    function _assertOpeningRejected(uint64[4] memory table, uint64 deposit) internal {
        _requestOpen(table, deposit);
        _settleProgram(FAILED);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Draft);
        assertFalse(escrow.fundsProven());
        _assertAvailable(0);
        _assertWallets(200 * UNIT, 0);
    }

    function test_OpeningRejectsEachRewardBelowItsMinimum() public {
        for (uint256 i; i < 4; ++i) {
            uint64[4] memory table = _minimums();
            table[i] -= 1;
            _assertOpeningRejected(table, 100 * UNIT);
        }
        _requestOpen(_minimums(), 20 * UNIT);
        _settleProgram(SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Open);
    }

    function test_OpeningRejectsDescendingRewards() public {
        for (uint256 i; i < 3; ++i) {
            uint64[4] memory table = [30 * UNIT, 30 * UNIT, 30 * UNIT, 30 * UNIT];
            table[i] += 1;
            _assertOpeningRejected(table, 100 * UNIT);
        }
        _requestOpen([30 * UNIT, 30 * UNIT, 30 * UNIT, 30 * UNIT], 30 * UNIT);
        _settleProgram(SUCCESS);
    }

    function test_OpeningEnforcesPublicCeilingAndFullCoverage() public {
        uint64[4] memory table = _table();
        table[3] = 100 * UNIT + 1;
        _assertOpeningRejected(table, 150 * UNIT);
        table[3] = 100 * UNIT;
        _assertOpeningRejected(table, 100 * UNIT - 1);
        _assertOpeningRejected(table, 0);
        _requestOpen(table, 100 * UNIT);
        _settleProgram(SUCCESS);
        _assertAvailable(100 * UNIT);
    }

    function test_OpeningRejectsDepositAboveWalletBalance() public {
        _assertOpeningRejected(_table(), 200 * UNIT + 1);
        _assertOpeningRejected(_table(), type(uint64).max);
        _open(200 * UNIT);
        _assertAvailable(200 * UNIT);
    }

    function test_RewardTableIsFixedAfterOpening() public {
        _open(100 * UNIT);
        (externalEuint64[4] memory rewards, externalEuint64 amount, bytes memory proof) =
            _encryptOpening(_table(), UNIT, address(escrow), owner);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.open(rewards, amount, proof);
    }

    function test_EachSeveritySelectsItsReward() public {
        _open(200 * UNIT);
        uint64[4] memory table = _table();
        uint64 remaining = 200 * UNIT;
        for (uint8 i; i < 4; ++i) {
            bytes32 award = keccak256(abi.encode("severity", i));
            _reward(award, i);
            _assertAmount(award, table[i]);
            remaining -= table[i];
            _assertAvailable(remaining);
        }
    }

    function test_OutOfRangeSeverityUsesItsLowTwoBits() public {
        _open(200 * UNIT);
        uint8[3] memory severities = [uint8(4), 7, 254];
        uint64[3] memory expected = [2 * UNIT, 40 * UNIT, 15 * UNIT];
        for (uint256 i; i < 3; ++i) {
            bytes32 award = keccak256(abi.encode("range", i));
            _reward(award, severities[i]);
            _assertAmount(award, expected[i]);
        }
    }

    function test_UnderfundedRewardWaitsForTopUpAtTheSameAmount() public {
        _open(40 * UNIT);
        _reward(A, MEDIUM);
        _authorize(B, CRITICAL);
        _settleAward(B, FAILED);
        _assertStatus(B, ProgramEscrowV3.Status.NeedsFunds);
        _assertAmount(B, 40 * UNIT);
        _assertAvailable(32 * UNIT);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(researcher);
        escrow.claim(B);

        _requestFund(8 * UNIT - 1);
        _settleProgram(SUCCESS);
        vm.prank(triager);
        escrow.reserve(B);
        _settleAward(B, FAILED);
        _requestFund(1);
        _settleProgram(SUCCESS);
        vm.prank(researcher);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        _assertStatus(B, ProgramEscrowV3.Status.Reserved);
        _assertAvailable(0);
        _claim(B);
        _assertWallets(160 * UNIT - 8 * UNIT, 40 * UNIT);
    }

    function test_UnderfundedRewardCanBeToppedUpDuringSettlement() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, LOW);
        _settleAward(B, FAILED);
        vm.prank(owner);
        escrow.closeIntake();
        vm.warp(escrow.refundAfter() - 1);
        vm.prank(owner);
        token.setOperator(address(escrow), uint48(block.timestamp + 1 hours));
        _requestFund(2 * UNIT);
        vm.prank(owner);
        escrow.reserve(B);
        _settleProgram(SUCCESS);
        _settleAward(B, SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.IntakeClosed);
    }

    function test_OnlyReservablePartiesCanRetry() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, LOW);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(owner);
        escrow.reserve(B);
        _settleAward(B, FAILED);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        vm.prank(outsider);
        escrow.reserve(B);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(owner);
        escrow.reserve(A);
        _close();
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.reserve(B);
    }

    function test_LateTopUpStillPaysAnAcceptedRewardUntilTheRefund() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, LOW);
        _settleAward(B, FAILED);
        _close();
        vm.prank(owner);
        token.setOperator(address(escrow), uint48(block.timestamp + 1 hours));
        _requestFund(2 * UNIT);
        _settleProgram(SUCCESS);
        vm.prank(researcher);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        _claim(B);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(C, 9, deadline);
        (externalEuint8 severity, bytes memory proof) = encryptUint8(LOW, address(escrow), triager);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(triager);
        escrow.authorizeAward(C, researcher, 9, deadline, signature, severity, proof);
    }

    function test_AwardsSettleInAnyOrderWithoutBlockingEachOther() public {
        _open(50 * UNIT);
        _authorize(A, CRITICAL);
        _authorize(B, HIGH);
        _authorize(C, MEDIUM);
        _assertAvailable(2 * UNIT);
        _settleAward(C, SUCCESS);
        _settleAward(B, FAILED);
        vm.prank(outsider);
        escrow.claim(C);
        _settleAward(A, SUCCESS);
        _settleAward(C, SUCCESS);
        _assertStatus(A, ProgramEscrowV3.Status.Reserved);
        _assertStatus(B, ProgramEscrowV3.Status.NeedsFunds);
        _assertStatus(C, ProgramEscrowV3.Status.Paid);
        _assertAvailable(2 * UNIT);
        _assertWallets(150 * UNIT, 8 * UNIT);
    }

    function test_LocksInOneBlockCannotExceedTheBalance() public {
        _open(40 * UNIT);
        uint256 requested = block.number;
        _authorize(A, CRITICAL);
        _authorize(B, CRITICAL);
        assertEq(block.number, requested);
        _assertAvailable(0);
        _settleAward(B, FAILED);
        _settleAward(A, SUCCESS);
        _assertAvailable(0);
    }

    function test_AnUnsettledAwardOperationCannotBeReplaced() public {
        _open(40 * UNIT);
        _authorize(A, CRITICAL);
        (uint256 lock,,) = escrow.operationOf(A);
        address[3] memory parties = [owner, triager, researcher];
        for (uint256 i; i < parties.length; ++i) {
            vm.prank(parties[i]);
            vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
            escrow.reserve(A);
        }
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        escrow.claim(A);
        _settleAward(A, SUCCESS);

        escrow.claim(A);
        (uint256 payout,,) = escrow.operationOf(A);
        vm.expectRevert(ProgramEscrowV3.InvalidOperation.selector);
        escrow.finalize(lock, SUCCESS, "");
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        escrow.claim(A);
        (uint256 current,,) = escrow.operationOf(A);
        assertEq(current, payout);
        _settleAward(A, SUCCESS);
        _assertStatus(A, ProgramEscrowV3.Status.Paid);
    }

    function test_ProgramOperationsAndAwardsRunTogether() public {
        _open(100 * UNIT);
        _requestFund(20 * UNIT);
        uint256 deposit = escrow.pendingId();
        _authorize(A, CRITICAL);
        vm.prank(owner);
        escrow.closeIntake();
        assertEq(escrow.pendingId(), deposit);
        vm.expectRevert(ProgramEscrowV3.Busy.selector);
        vm.prank(owner);
        escrow.proveFunds();
        _settleAward(A, SUCCESS);
        _settleProgram(SUCCESS);
        _assertAvailable(80 * UNIT);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.IntakeClosed);
    }

    function test_LegacyViewsDescribeTheProgramOperation() public {
        _requestOpen(_table(), 100 * UNIT);
        uint256 id = escrow.pendingId();
        (ProgramEscrowV3.Operation operation, bytes32 award, euint8 result) = escrow.operations(id);
        assertTrue(operation == ProgramEscrowV3.Operation.Open);
        assertTrue(escrow.pendingOperation() == operation);
        assertEq(award, bytes32(0));
        assertEq(escrow.pendingAward(), bytes32(0));
        assertEq(euint8.unwrap(escrow.resultHandle()), euint8.unwrap(result));
        _settleProgram(SUCCESS);
        assertTrue(escrow.pendingOperation() == ProgramEscrowV3.Operation.None);
        assertEq(euint8.unwrap(escrow.resultHandle()), bytes32(0));
        _authorize(A, LOW);
        assertEq(escrow.pendingId(), 0);
        (id, operation, result) = escrow.operationOf(A);
        assertTrue(operation == ProgramEscrowV3.Operation.Reserve);
        (, award,) = escrow.operations(id);
        assertEq(award, A);
    }

    function test_ProofRequestedBeforeAnAwardIsStale() public {
        _open(100 * UNIT);
        vm.prank(owner);
        escrow.proveFunds();
        _authorize(A, CRITICAL);
        assertFalse(escrow.fundsProven());
        _settleProgram(SUCCESS);
        assertFalse(escrow.fundsProven());
        vm.prank(owner);
        escrow.proveFunds();
        assertFalse(escrow.fundsProven());
        _settleProgram(SUCCESS);
        assertFalse(escrow.fundsProven());
        _settleAward(A, SUCCESS);
        assertTrue(escrow.fundsProven());
    }

    /// An accepted reward counts as unpaid until its lock is confirmed, whoever finalizes first.
    function test_FundsAreNotProvenWhileALockIsUnresolved() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, LOW);
        _topUpAndProve();
        assertFalse(escrow.fundsProven());
        _settleAward(B, FAILED);
        assertFalse(escrow.fundsProven());

        vm.prank(researcher);
        escrow.reserve(B);
        assertEq(escrow.unfundedAwards(), 1);
        _settleAward(B, SUCCESS);
        assertEq(escrow.unfundedAwards(), 0);
        assertFalse(escrow.fundsProven());
        _topUpAndProve();
        assertTrue(escrow.fundsProven());
    }

    function _topUpAndProve() internal {
        _requestFund(40 * UNIT);
        _settleProgram(SUCCESS);
        vm.prank(owner);
        escrow.proveFunds();
        _settleProgram(SUCCESS);
    }

    /// Rewards accepted by a replaced triager cannot take a later deposit unless a current party agrees.
    function test_ReplacingTheTriagerProtectsLaterDeposits() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, CRITICAL);
        _settleAward(B, FAILED);
        address next = makeAddr("replacement");
        vm.prank(owner);
        escrow.nominateTriager(next);
        vm.prank(next);
        escrow.acceptTriage();
        _requestFund(80 * UNIT);
        _settleProgram(SUCCESS);

        for (uint256 i; i < 2; ++i) {
            vm.prank(i == 0 ? researcher : triager);
            vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
            escrow.reserve(B);
        }
        vm.prank(next);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        // A reward that was locked before the change stays payable by anyone.
        _claim(A);
        _claim(B);
    }

    function test_FundsProofFailsUntilTheTopRewardIsCovered() public {
        _open(79 * UNIT);
        _reward(A, CRITICAL);
        assertFalse(escrow.fundsProven());
        vm.prank(owner);
        escrow.proveFunds();
        _settleProgram(FAILED);
        assertFalse(escrow.fundsProven());
        _requestFund(UNIT);
        _settleProgram(SUCCESS);
        assertFalse(escrow.fundsProven());
        vm.prank(owner);
        escrow.proveFunds();
        _settleProgram(SUCCESS);
        assertTrue(escrow.fundsProven());
        _requestFund(UNIT);
        assertTrue(escrow.fundsProven());
    }

    function test_FundsAreNotProvenWhileARewardWaitsForThem() public {
        _open(40 * UNIT);
        _reward(A, CRITICAL);
        _authorize(B, LOW);
        _settleAward(B, FAILED);
        _requestFund(42 * UNIT);
        _settleProgram(SUCCESS);
        vm.prank(owner);
        escrow.proveFunds();
        _settleProgram(SUCCESS);
        assertFalse(escrow.fundsProven());
        vm.prank(researcher);
        escrow.reserve(B);
        assertFalse(escrow.fundsProven());
        vm.prank(owner);
        escrow.proveFunds();
        _settleProgram(SUCCESS);
        _settleAward(B, SUCCESS);
        assertTrue(escrow.fundsProven());
        _authorize(C, CRITICAL);
        _authorize(keccak256("synthetic award D"), LOW);
        _settleAward(C, SUCCESS);
        _settleAward(keccak256("synthetic award D"), FAILED);
        assertFalse(escrow.fundsProven());
    }

    function test_RetriesKeepTheUnfundedCountExact() public {
        _open(40 * UNIT);
        _authorize(A, CRITICAL);
        _authorize(B, LOW);
        assertEq(escrow.unfundedAwards(), 2);
        _settleAward(A, SUCCESS);
        _settleAward(B, FAILED);
        for (uint256 i; i < 3; ++i) {
            vm.prank(owner);
            escrow.reserve(B);
            _settleAward(B, FAILED);
            assertEq(escrow.unfundedAwards(), 1);
        }
        _requestFund(2 * UNIT);
        _settleProgram(SUCCESS);
        vm.prank(owner);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        assertEq(escrow.unfundedAwards(), 0);
    }

    function test_FundsProofEndsWithTheReviewPeriod() public {
        _open(100 * UNIT);
        vm.prank(owner);
        escrow.closeIntake();
        vm.warp(escrow.refundAfter() - 1);
        assertTrue(escrow.fundsProven());
        vm.warp(escrow.refundAfter());
        assertFalse(escrow.fundsProven());
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.proveFunds();
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        assertFalse(escrow.fundsProven());
    }

    function test_UnansweredFundsProofDoesNotBlockTheCustomer() public {
        _open(100 * UNIT);
        vm.prank(owner);
        escrow.proveFunds();
        uint256 abandoned = escrow.pendingId();
        (uint8 result, bytes memory proof) = decryptPublicWithSignatures(escrow.resultHandle());
        vm.prank(owner);
        escrow.proveFunds();
        assertNotEq(escrow.pendingId(), abandoned);
        _requestFund(UNIT);
        vm.expectRevert(ProgramEscrowV3.InvalidOperation.selector);
        escrow.finalize(abandoned, result, proof);
        assertTrue(escrow.pendingOperation() == ProgramEscrowV3.Operation.Fund);
        _settleProgram(SUCCESS);
        _assertAvailable(101 * UNIT);
    }

    function test_AnyoneCanSendAClaimButOnlyTheRecipientIsPaid() public {
        _open(100 * UNIT);
        _reward(A, HIGH);
        _claim(A);
        _assertWallets(100 * UNIT, 15 * UNIT);
        assertEq(euint64.unwrap(token.confidentialBalanceOf(outsider)), bytes32(0));
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(researcher);
        escrow.claim(A);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(outsider);
        escrow.claim(B);
    }

    function test_ZeroAndPartialPayoutsKeepTheRemainderClaimable() public {
        _open(100 * UNIT);
        _reward(A, CRITICAL);
        token.limitNextTransfer(0);
        vm.prank(outsider);
        escrow.claim(A);
        _settleAward(A, FAILED);
        _assertStatus(A, ProgramEscrowV3.Status.Reserved);
        token.limitNextTransfer(10 * UNIT);
        vm.prank(outsider);
        escrow.claim(A);
        _settleAward(A, PARTIAL);
        _assertStatus(A, ProgramEscrowV3.Status.Reconcile);
        token.limitNextTransfer(0);
        vm.prank(outsider);
        escrow.claim(A);
        _settleAward(A, PARTIAL);
        _assertWallets(100 * UNIT, 10 * UNIT);
        _claim(A);
        _assertWallets(100 * UNIT, 40 * UNIT);
        assertEq(decrypt(escrow.awardTransferred(A), address(escrow), "researcher"), 40 * UNIT);
        _assertAvailable(60 * UNIT);
    }

    function test_ShortOpeningTransferCanBeCompletedOrReturned() public {
        token.limitNextTransfer(39 * UNIT);
        _requestOpen(_table(), 40 * UNIT);
        _settleProgram(FAILED);
        _assertAvailable(39 * UNIT);
        uint256 checkpoint = vm.snapshotState();
        _open(UNIT);
        _assertAvailable(40 * UNIT);
        assertTrue(vm.revertToState(checkpoint));

        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Draft);
        _assertAvailable(0);
        _assertWallets(200 * UNIT, 0);
        _open(40 * UNIT);
    }

    function test_DraftRefundNeedsAnEarlierDeposit() public {
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.refundAvailable();
    }

    function test_RefundLeavesReservedRewardsPayable() public {
        _open(100 * UNIT);
        _reward(A, CRITICAL);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.refundAvailable();
        vm.prank(owner);
        escrow.closeIntake();
        vm.warp(escrow.refundAfter() - 1);
        vm.expectRevert(ProgramEscrowV3.TooEarly.selector);
        vm.prank(owner);
        escrow.refundAvailable();
        _authorize(B, LOW);
        vm.warp(escrow.refundAfter());
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        _settleAward(B, SUCCESS);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.Settled);
        _claim(A);
        _claim(B);
        _assertWallets(158 * UNIT, 42 * UNIT);
        (externalEuint64 amount, bytes memory proof) = encryptUint64(UNIT, address(escrow), owner);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(owner);
        escrow.fund(amount, proof);
    }

    function test_PartialRefundRetriesOnlyTheRemainder() public {
        _open(100 * UNIT);
        _close();
        token.limitNextTransfer(30 * UNIT);
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(PARTIAL);
        assertTrue(escrow.phase() == ProgramEscrowV3.Phase.IntakeClosed);
        _assertAvailable(70 * UNIT);
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        _assertWallets(200 * UNIT, 0);
    }

    function test_ProofsCannotBeReusedOrSwappedBetweenOperations() public {
        _open(50 * UNIT);
        _authorize(A, CRITICAL);
        _authorize(B, CRITICAL);
        (uint256 first,, euint8 firstHandle) = escrow.operationOf(A);
        (uint256 second,,) = escrow.operationOf(B);
        (uint8 result, bytes memory proof) = decryptPublicWithSignatures(firstHandle);
        assertEq(result, SUCCESS);
        vm.expectRevert();
        escrow.finalize(second, result, proof);
        vm.expectRevert();
        escrow.finalize(first, FAILED, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidOperation.selector);
        escrow.finalize(first, 3, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidOperation.selector);
        escrow.finalize(0, result, proof);
        escrow.finalize(first, result, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidOperation.selector);
        escrow.finalize(first, result, proof);
        _settleAward(B, FAILED);
        _assertStatus(A, ProgramEscrowV3.Status.Reserved);
    }

    function test_ConsentIsBoundToAwardRecipientNonceAndDeadline() public {
        _open(100 * UNIT);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(A, 7, deadline);
        (externalEuint8 severity, bytes memory proof) = encryptUint8(LOW, address(escrow), triager);
        vm.startPrank(triager);
        vm.expectRevert(ProgramEscrowV3.InvalidConsent.selector);
        escrow.authorizeAward(A, outsider, 7, deadline, signature, severity, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidConsent.selector);
        escrow.authorizeAward(B, researcher, 7, deadline, signature, severity, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        escrow.authorizeAward(0, researcher, 7, deadline, signature, severity, proof);
        address[4] memory excluded = [address(0), address(escrow), owner, triager];
        for (uint256 i; i < 4; ++i) {
            vm.expectRevert(ProgramEscrowV3.InvalidConsent.selector);
            escrow.authorizeAward(A, excluded[i], 7, deadline, signature, severity, proof);
        }
        escrow.authorizeAward(A, researcher, 7, deadline, signature, severity, proof);
        vm.stopPrank();
        assertTrue(escrow.nonceUsed(researcher, 7));

        bytes memory reused = _consent(B, 7, deadline);
        (severity, proof) = encryptUint8(LOW, address(escrow), triager);
        vm.startPrank(triager);
        vm.expectRevert(ProgramEscrowV3.InvalidConsent.selector);
        escrow.authorizeAward(B, researcher, 7, deadline, reused, severity, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        escrow.authorizeAward(A, researcher, 8, deadline, signature, severity, proof);
        vm.stopPrank();
        bytes memory late = _consent(B, 8, deadline);
        vm.warp(deadline + 1);
        vm.expectRevert(ProgramEscrowV3.InvalidConsent.selector);
        vm.prank(triager);
        escrow.authorizeAward(B, researcher, 8, deadline, late, severity, proof);
    }

    function test_EncryptedInputsAreSingleUseAndBoundToTheirSender() public {
        (externalEuint64[4] memory rewards, externalEuint64 deposit, bytes memory proof) =
            _encryptOpening(_table(), 100 * UNIT, address(escrow), outsider);
        vm.expectPartialRevert(bytes4(keccak256("InvalidSigner(address)")));
        vm.prank(owner);
        escrow.open(rewards, deposit, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidInput.selector);
        vm.prank(owner);
        escrow.open(rewards, deposit, "");
        (rewards, deposit, proof) = _encryptOpening(_table(), 1, address(escrow), owner);
        vm.prank(owner);
        escrow.open(rewards, deposit, proof);
        _settleProgram(FAILED);
        vm.expectRevert(ProgramEscrowV3.InvalidInput.selector);
        vm.prank(owner);
        escrow.open(rewards, deposit, proof);

        _open(100 * UNIT);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(A, 1, deadline);
        (externalEuint8 severity, bytes memory severityProof) = encryptUint8(LOW, address(escrow), triager);
        vm.prank(triager);
        escrow.authorizeAward(A, researcher, 1, deadline, signature, severity, severityProof);
        signature = _consent(B, 2, deadline);
        vm.expectRevert(ProgramEscrowV3.InvalidInput.selector);
        vm.prank(triager);
        escrow.authorizeAward(B, researcher, 2, deadline, signature, severity, severityProof);
    }

    function test_RolesCannotSubstituteForOneAnother() public {
        (externalEuint64[4] memory rewards, externalEuint64 deposit, bytes memory proof) =
            _encryptOpening(_table(), 100 * UNIT, address(escrow), triager);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        vm.prank(triager);
        escrow.open(rewards, deposit, proof);
        _open(100 * UNIT);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(A, 1, deadline);
        (externalEuint8 severity, bytes memory severityProof) = encryptUint8(LOW, address(escrow), owner);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        vm.prank(owner);
        escrow.authorizeAward(A, researcher, 1, deadline, signature, severity, severityProof);
        vm.startPrank(triager);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        escrow.fund(deposit, proof);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        escrow.proveFunds();
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        escrow.closeIntake();
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        escrow.refundAvailable();
        vm.stopPrank();
    }

    function test_NothingRunsBeforeTheProgramOpens() public {
        (externalEuint64 amount, bytes memory proof) = encryptUint64(UNIT, address(escrow), owner);
        vm.startPrank(owner);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        escrow.fund(amount, proof);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        escrow.proveFunds();
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        escrow.closeIntake();
        vm.stopPrank();
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(A, 1, deadline);
        (externalEuint8 severity, bytes memory severityProof) = encryptUint8(LOW, address(escrow), triager);
        vm.expectRevert(ProgramEscrowV3.InvalidPhase.selector);
        vm.prank(triager);
        escrow.authorizeAward(A, researcher, 1, deadline, signature, severity, severityProof);
    }

    function test_TriagerCanChangeWhileAnAwardIsPending() public {
        _open(100 * UNIT);
        _authorize(A, HIGH);
        vm.prank(owner);
        escrow.nominateTriager(outsider);
        vm.prank(outsider);
        escrow.acceptTriage();
        assertEq(escrow.triager(), outsider);
        assertEq(escrow.triagerEpoch(), 2);
        assertEq(escrow.initialTriager(), triager);
        _settleAward(A, SUCCESS);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory signature = _consent(B, 9, deadline);
        (externalEuint8 severity, bytes memory proof) = encryptUint8(LOW, address(escrow), triager);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        vm.prank(triager);
        escrow.authorizeAward(B, researcher, 9, deadline, signature, severity, proof);
        (severity, proof) = encryptUint8(LOW, address(escrow), outsider);
        vm.prank(outsider);
        escrow.authorizeAward(B, researcher, 9, deadline, signature, severity, proof);
    }

    function test_OnlyTheRightPartiesCanReadTheTableAndRewards() public {
        _open(100 * UNIT);
        euint64[4] memory rewards = escrow.rewards();
        uint64[4] memory table = _table();
        for (uint256 i; i < 4; ++i) {
            assertEq(decrypt(rewards[i], address(escrow), "owner"), table[i]);
            _deny(rewards[i], researcher, "researcher");
            _deny(rewards[i], triager, "triager");
            _deny(rewards[i], outsider, "outsider");
            _denyPublic(rewards[i]);
        }
        _authorize(A, HIGH);
        euint64 amount = escrow.awardAmount(A);
        assertEq(decrypt(amount, address(escrow), "owner"), 15 * UNIT);
        _deny(amount, researcher, "researcher");
        _settleAward(A, SUCCESS);
        assertEq(decrypt(amount, address(escrow), "researcher"), 15 * UNIT);
        _deny(amount, triager, "triager");
        _deny(amount, outsider, "outsider");
        _denyPublic(amount);
        euint64 budget = escrow.available();
        _deny(budget, researcher, "researcher");
        _deny(budget, triager, "triager");
        _denyPublic(budget);
    }

    function test_UnderfundedRewardDoesNotRevealTheTable() public {
        _open(40 * UNIT);
        _reward(A, HIGH);
        _authorize(B, CRITICAL);
        _settleAward(B, FAILED);
        _deny(escrow.awardAmount(B), researcher, "researcher");
        _requestFund(15 * UNIT);
        _settleProgram(SUCCESS);
        vm.prank(researcher);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        assertEq(decrypt(escrow.awardAmount(B), address(escrow), "researcher"), 40 * UNIT);
    }

    /// The wallet-free walkthrough replays these synthetic values. No public network is involved.
    function test_GuidedDemoV3() public {
        _open(50 * UNIT);
        assertTrue(escrow.fundsProven());
        _logAvailable("deposit");
        _authorize(A, HIGH);
        _logStatus("pendingStatus", A);
        _logAvailable("whilePending");
        _settleAward(A, SUCCESS);
        _assertStatus(A, ProgramEscrowV3.Status.Reserved);
        _logReward("first", A);
        _logAvailable("afterFirst");
        _claim(A);

        _authorize(B, CRITICAL);
        _settleAward(B, FAILED);
        assertFalse(escrow.fundsProven());
        _logReward("second", B);
        _logStatus("waitingStatus", B);
        _logAvailable("whileWaiting");
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(outsider);
        escrow.claim(B);

        _requestFund(10 * UNIT);
        _settleProgram(SUCCESS);
        _logAvailable("afterTopUp");
        vm.prank(researcher);
        escrow.reserve(B);
        _settleAward(B, SUCCESS);
        _logReward("locked", B);
        _logStatus("reservedStatus", B);
        _logAvailable("remaining");
        _claim(B);
        _logStatus("paidStatus", B);
        emit log_named_uint("paid", decrypt(escrow.awardTransferred(B), address(escrow), "researcher") / UNIT);
        _assertWallets(140 * UNIT, 55 * UNIT);
    }

    /// Every severity against three balances. The playground shows these results and computes none itself.
    function test_PlaygroundCasesV3() public {
        _open(50 * UNIT);
        _playground(50);
        uint256 opened = vm.snapshotState();
        _reward(A, HIGH);
        _playground(35);
        assertTrue(vm.revertToState(opened));
        _reward(A, CRITICAL);
        _playground(10);
    }

    function _playground(uint64 balance) private {
        for (uint8 severity = LOW; severity <= CRITICAL; ++severity) {
            uint256 checkpoint = vm.snapshotState();
            uint64 reward = _table()[severity];
            bool covered = reward <= balance * UNIT;
            _assertAvailable(balance * UNIT);
            _authorize(B, severity);
            _settleAward(B, covered ? SUCCESS : FAILED);
            _assertStatus(B, covered ? ProgramEscrowV3.Status.Reserved : ProgramEscrowV3.Status.NeedsFunds);
            _assertAmount(B, reward);
            emit log_named_uint("balance", balance);
            emit log_named_uint("severity", severity);
            _logReward("reward", B);
            _logStatus("status", B);
            _logAvailable("available");
            assertTrue(vm.revertToState(checkpoint));
        }
    }

    function test_PlaygroundPermissionsV3() public {
        _open(50 * UNIT);
        euint64[4] memory rewards = escrow.rewards();
        for (uint256 i; i < 4; ++i) {
            _probe(rewards[i], _table()[i], false);
        }
        emit log_named_string("rewards", "owner");

        bytes memory signature = _consent(A, 1, block.timestamp + 1 days);
        (externalEuint8 encrypted, bytes memory proof) = encryptUint8(HIGH, address(escrow), triager);
        vm.prank(triager);
        escrow.authorizeAward(A, researcher, 1, block.timestamp + 1 days, signature, encrypted, proof);
        _settleAward(A, SUCCESS);
        euint8 severity = euint8.wrap(externalEuint8.unwrap(encrypted));
        _denySeverity(severity, owner, "owner");
        _denySeverity(severity, triager, "triager");
        _denySeverity(severity, researcher, "researcher");
        _denySeverity(severity, outsider, "outsider");
        emit log_named_string("severity", "none");
        _probe(escrow.awardAmount(A), 15 * UNIT, true);
        emit log_named_string("reward", "owner researcher");
        _probe(escrow.available(), 35 * UNIT, false);
        emit log_named_string("budget", "owner");

        nonces = 1;
        _authorize(B, CRITICAL);
        _settleAward(B, FAILED);
        _probe(escrow.awardAmount(B), 40 * UNIT, false);
        emit log_named_string("waiting", "owner");

        _claim(A);
        _probe(escrow.awardTransferred(A), 15 * UNIT, true);
        emit log_named_string("paid", "owner researcher");
        vm.prank(researcher);
        escrow.recordReputation(A);
        euint128 earnings = escrow.reputation(researcher);
        assertEq(decrypt(earnings, address(escrow), "researcher"), 15 * UNIT);
        _denyEarnings(earnings, owner, "owner");
        _denyEarnings(earnings, triager, "triager");
        _denyEarnings(earnings, outsider, "outsider");
        emit log_named_string("earnings", "researcher");
    }

    function _logAvailable(string memory field) private {
        emit log_named_uint(field, decrypt(escrow.available(), address(escrow), "owner") / UNIT);
    }

    function _logReward(string memory field, bytes32 award) private {
        emit log_named_uint(field, decrypt(escrow.awardAmount(award), address(escrow), "owner") / UNIT);
    }

    function _logStatus(string memory field, bytes32 award) private {
        emit log_named_uint(field, uint8(escrow.statusOf(award)));
    }

    /// The customer can read every probed amount. `shared` amounts also belong to the researcher.
    function _probe(euint64 handle, uint64 value, bool shared) private {
        assertEq(decrypt(handle, address(escrow), "owner"), value);
        if (shared) assertEq(decrypt(handle, address(escrow), "researcher"), value);
        else _deny(handle, researcher, "researcher");
        _deny(handle, triager, "triager");
        _deny(handle, outsider, "outsider");
        _denyPublic(handle);
    }

    function _denySeverity(euint8 handle, address reader, string memory label) private {
        _expectDenial(euint8.unwrap(handle), reader);
        this.readSeverity(handle, label);
    }

    function _denyEarnings(euint128 handle, address reader, string memory label) private {
        _expectDenial(euint128.unwrap(handle), reader);
        this.readEarnings(handle, label);
    }

    function _expectDenial(bytes32 handle, address reader) private {
        vm.expectRevert(
            abi.encodeWithSelector(ICleartextErrors.CleartextErrorUserNotAuthorizedForDecrypt.selector, handle, reader)
        );
    }

    function readSeverity(euint8 handle, string calldata label) external returns (uint8) {
        return decrypt(handle, address(escrow), label);
    }

    function readEarnings(euint128 handle, string calldata label) external returns (uint128) {
        return decrypt(handle, address(escrow), label);
    }

    function _deny(euint64 handle, address reader, string memory label) private {
        vm.expectRevert(
            abi.encodeWithSelector(
                ICleartextErrors.CleartextErrorUserNotAuthorizedForDecrypt.selector, euint64.unwrap(handle), reader
            )
        );
        this.readAmount(handle, label);
    }

    function _denyPublic(euint64 handle) private {
        vm.expectRevert(
            abi.encodeWithSelector(
                ICleartextErrors.CleartextErrorHandleNotAllowedForPublicDecryption.selector, euint64.unwrap(handle)
            )
        );
        this.readPublicAmount(handle);
    }

    function readAmount(euint64 handle, string calldata label) external returns (uint64) {
        return decrypt(handle, address(escrow), label);
    }

    function readPublicAmount(euint64 handle) external returns (uint64) {
        return decryptPublic(handle);
    }

    function test_ReputationCountsEachPaidRewardOnce() public {
        _open(100 * UNIT);
        _reward(A, CRITICAL);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(researcher);
        escrow.recordReputation(A);
        _claim(A);
        vm.expectRevert(ProgramEscrowV3.Unauthorized.selector);
        vm.prank(owner);
        escrow.recordReputation(A);
        vm.prank(researcher);
        escrow.recordReputation(A);
        vm.expectRevert(ProgramEscrowV3.InvalidAward.selector);
        vm.prank(researcher);
        escrow.recordReputation(A);
        _reward(B, LOW);
        _claim(B);
        vm.prank(researcher);
        escrow.recordReputation(B);
        euint128 total = escrow.reputation(researcher);
        assertEq(decrypt(total, address(escrow), "researcher"), 42 * UNIT);
    }

    function test_ConstructorRejectsUnusableMinimums() public {
        uint64[4][5] memory invalid = [
            [uint64(0), UNIT, UNIT, UNIT],
            [2 * UNIT, UNIT, 3 * UNIT, 4 * UNIT],
            [UNIT, 3 * UNIT, 2 * UNIT, 4 * UNIT],
            [UNIT, 2 * UNIT, 4 * UNIT, 3 * UNIT],
            [UNIT, 2 * UNIT, 3 * UNIT, 100 * UNIT + 1]
        ];
        for (uint256 i; i < invalid.length; ++i) {
            vm.expectRevert(ProgramEscrowV3.InvalidConfig.selector);
            vm.prank(owner);
            new ProgramEscrowV3(address(token), triager, 100 * UNIT, WINDOW, keccak256("policy v3"), invalid[i]);
        }
        uint64[4] memory equal = [UNIT, UNIT, UNIT, 100 * UNIT];
        vm.prank(owner);
        ProgramEscrowV3 program =
            new ProgramEscrowV3(address(token), triager, 100 * UNIT, WINDOW, keccak256("policy v3"), equal);
        assertEq(program.minimums()[3], 100 * UNIT);
    }

    function test_ConstructorAcceptsOnlySupportedChains() public {
        uint64[4] memory minimums = _minimums();
        vm.chainId(1);
        vm.expectRevert();
        vm.prank(owner);
        new ProgramEscrowV3(address(token), triager, 100 * UNIT, WINDOW, keccak256("policy v3"), minimums);
    }

    function testFuzz_RewardsAndRefundAddUpToDeposits(uint8 first, uint8 second, uint64 deposit) public {
        uint64[4] memory table = _table();
        deposit = uint64(bound(deposit, table[3], 200 * UNIT));
        uint64 left = deposit;
        uint64 paid;
        _open(deposit);
        _authorize(A, first);
        _authorize(B, second);
        uint64 reward = table[first & 3];
        left -= reward;
        paid += reward;
        reward = table[second & 3];
        bool covered = reward <= left;
        if (covered) {
            left -= reward;
            paid += reward;
        }
        _settleAward(B, covered ? SUCCESS : FAILED);
        _settleAward(A, SUCCESS);
        _assertAvailable(left);
        _close();
        vm.prank(owner);
        escrow.refundAvailable();
        _settleProgram(SUCCESS);
        _claim(A);
        if (covered) _claim(B);
        _assertWallets(200 * UNIT - paid, paid);
    }

    function test_HomomorphicCostStaysWithinProtocolLimits() public {
        (externalEuint64[4] memory rewards, externalEuint64 amount, bytes memory proof) =
            _encryptOpening(_table(), 100 * UNIT, address(escrow), owner);
        resetHCU();
        vm.prank(owner);
        escrow.open(rewards, amount, proof);
        _logCost("open");
        _settleProgram(SUCCESS);

        uint256 deadline = block.timestamp + 1 days;
        bytes memory signature = _consent(A, 1, deadline);
        (externalEuint8 severity, bytes memory severityProof) = encryptUint8(CRITICAL, address(escrow), triager);
        resetHCU();
        vm.prank(triager);
        escrow.authorizeAward(A, researcher, 1, deadline, signature, severity, severityProof);
        _logCost("authorizeAward");
        _settleAward(A, SUCCESS);

        resetHCU();
        vm.prank(owner);
        escrow.proveFunds();
        _logCost("proveFunds");
        _settleProgram(SUCCESS);

        resetHCU();
        vm.prank(outsider);
        escrow.claim(A);
        _logCost("claim");
    }

    function _logCost(string memory label) private {
        FhevmHCUMeter memory cost = lastHCU();
        assertGt(cost.transaction, 0);
        assertLt(cost.transaction, 20_000_000);
        assertLt(cost.maxHandle, 5_000_000);
        emit log_named_uint(string.concat(label, " total"), cost.transaction);
        emit log_named_uint(string.concat(label, " depth"), cost.maxHandle);
    }
}

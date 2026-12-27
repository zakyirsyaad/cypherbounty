// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {FHE, ebool, euint8, euint64, euint128, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice A single bug bounty program. The customer commits an encrypted reward table and a deposit
/// that covers its top reward. The triager submits an encrypted severity, and the contract locks the
/// matching reward without learning either value.
/// @dev Unaudited. Only outcome bits are publicly decrypted. Award ids must be independent random
/// values, never report data. Accounts, authorization, state changes and timing are public.
/// @dev Getter names, enum positions, events and the consent format match V2, so V2 readers keep working.
contract ProgramEscrowV3 is ZamaBscConfig, EIP712, ReentrancyGuard {
    enum Phase {
        Draft,
        Open,
        IntakeClosed,
        Settled
    }
    // Eligible is never set here. It keeps the V2 positions.
    enum Status {
        None,
        Eligible,
        ReservePending,
        NeedsFunds,
        Reserved,
        PayoutPending,
        Paid,
        Reconcile
    }
    enum Operation {
        None,
        Fund,
        Reserve,
        Claim,
        Refund,
        Open,
        Coverage
    }
    enum Outcome {
        Failed,
        Success,
        Partial
    }

    struct Award {
        address recipient;
        Status status;
        uint64 operationId;
        uint64 epoch;
        euint64 amount;
        euint64 transferred;
    }

    struct Pending {
        Operation operation;
        uint64 ledgerVersion;
        bytes32 awardId;
        euint8 result;
    }

    error Unauthorized();
    error InvalidConfig();
    error InvalidPhase();
    error InvalidAward();
    error InvalidConsent();
    error Busy();
    error InvalidOperation();
    error InvalidInput();
    error TooEarly();

    event AwardAuthorized(bytes32 indexed awardId, address indexed recipient);
    event TriagerNominated(address indexed nominee);
    event TriagerChanged(address indexed previous, address indexed current, uint64 epoch);
    event ReputationRecorded(bytes32 indexed awardId, address indexed recipient);
    event IntakeClosed(uint256 refundAfter);
    event Requested(uint256 indexed id, Operation indexed operation, bytes32 indexed awardId, bytes32 result);
    event Finalized(uint256 indexed id, Operation indexed operation, bytes32 indexed awardId, Outcome outcome);

    bytes32 private constant CONSENT_TYPEHASH =
        keccak256("AwardConsent(bytes32 awardId,address recipient,uint256 nonce,uint256 deadline)");
    address public immutable owner;
    address public immutable initialTriager;
    address public triager;
    address public nominatedTriager;
    uint64 public triagerEpoch = 1;
    IERC7984 public immutable token;
    uint64 public immutable maxReward;
    uint48 public immutable settlementWindow;
    bytes32 public immutable policyHash;

    Phase public phase;
    uint256 public refundAfter;
    euint64 public available;
    // Low, Medium, High, Critical.
    uint64[4] private minimumRewards;
    euint64[4] private rewardTable;
    mapping(bytes32 awardId => Award) private awards;
    mapping(address recipient => mapping(uint256 nonce => bool)) public nonceUsed;
    mapping(bytes32 inputHandle => bool) private inputUsed;
    mapping(bytes32 awardId => bool) public reputationRecorded;
    mapping(address recipient => euint128) public reputation;

    // Every request moves or locks its funds at once, so results can arrive in any order.
    // Customer operations share one slot. Each award has its own.
    uint64 private sequence;
    uint256 public pendingId;
    mapping(uint256 operationId => Pending) private pending;

    // A funds proof holds until the next attempt to spend from the balance,
    // and never while an accepted reward is still waiting for funds.
    uint64 private ledgerVersion = 1;
    uint64 private provenVersion;
    uint64 public unfundedAwards;

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    /// @dev A funds proof moves nothing, so an unanswered one can be replaced.
    modifier idle() {
        if (pendingId != 0 && pending[pendingId].operation != Operation.Coverage) revert Busy();
        _;
    }

    constructor(
        address token_,
        address triager_,
        uint64 maxReward_,
        uint48 settlementWindow_,
        bytes32 policyHash_,
        uint64[4] memory minimums_
    ) EIP712("CipherBounty", "1") {
        if (
            (block.chainid != 97 && block.chainid != 56 && block.chainid != 31337) || token_.code.length == 0
                || triager_ == address(0) || triager_ == msg.sender || triager_ == address(this) || triager_ == token_
                || settlementWindow_ == 0 || policyHash_ == bytes32(0)
                || !IERC7984(token_).supportsInterface(type(IERC7984).interfaceId) || IERC7984(token_).decimals() != 6
        ) revert InvalidConfig();
        if (
            minimums_[0] == 0 || minimums_[0] > minimums_[1] || minimums_[1] > minimums_[2]
                || minimums_[2] > minimums_[3] || minimums_[3] > maxReward_
        ) revert InvalidConfig();
        owner = msg.sender;
        initialTriager = triager_;
        triager = triager_;
        token = IERC7984(token_);
        maxReward = maxReward_;
        settlementWindow = settlementWindow_;
        policyHash = policyHash_;
        minimumRewards = minimums_;
    }

    /// @notice Passing zero cancels a nomination. The incumbent keeps their role until acceptance.
    function nominateTriager(address next) external onlyOwner {
        if (next == triager || next == owner || next == address(this) || next == address(token)) {
            revert InvalidConfig();
        }
        nominatedTriager = next;
        emit TriagerNominated(next);
    }

    function acceptTriage() external {
        if (msg.sender != nominatedTriager) revert Unauthorized();
        address previous = triager;
        triager = msg.sender;
        delete nominatedTriager;
        emit TriagerChanged(previous, msg.sender, ++triagerEpoch);
    }

    /// @notice Opt in once per verified payout. The participation event is public.
    /// The encrypted total uses token base units and only the recipient has user decryption rights.
    function recordReputation(bytes32 awardId) external nonReentrant {
        Award storage award = awards[awardId];
        if (msg.sender != award.recipient) revert Unauthorized();
        if (award.status != Status.Paid || reputationRecorded[awardId]) revert InvalidAward();
        reputationRecorded[awardId] = true;
        euint128 previous = reputation[msg.sender];
        euint128 earned = FHE.asEuint128(award.transferred);
        euint128 total = FHE.isInitialized(previous) ? FHE.add(previous, earned) : earned;
        reputation[msg.sender] = total;
        FHE.allowThis(total);
        FHE.allow(total, msg.sender);
        emit ReputationRecorded(awardId, msg.sender);
    }

    function statusOf(bytes32 awardId) external view returns (Status) {
        return awards[awardId].status;
    }

    function recipientOf(bytes32 awardId) external view returns (address) {
        return awards[awardId].recipient;
    }

    function awardAmount(bytes32 awardId) external view returns (euint64) {
        return awards[awardId].amount;
    }

    function awardTransferred(bytes32 awardId) external view returns (euint64) {
        return awards[awardId].transferred;
    }

    function minimums() external view returns (uint64[4] memory) {
        return minimumRewards;
    }

    function rewards() external view returns (euint64[4] memory) {
        return rewardTable;
    }

    /// @notice True while the last proof still covers one more top reward.
    function fundsProven() external view returns (bool) {
        return _inReview() && unfundedAwards == 0 && provenVersion == ledgerVersion;
    }

    function operations(uint256 id) external view returns (Operation operation, bytes32 awardId, euint8 result) {
        Pending storage item = pending[id];
        return (item.operation, item.awardId, item.result);
    }

    function operationOf(bytes32 awardId) external view returns (uint256 id, Operation operation, euint8 result) {
        id = awards[awardId].operationId;
        Pending storage item = pending[id];
        return (id, item.operation, item.result);
    }

    function pendingOperation() external view returns (Operation) {
        return pending[pendingId].operation;
    }

    function pendingAward() external view returns (bytes32) {
        return pending[pendingId].awardId;
    }

    function resultHandle() external view returns (euint8) {
        return pending[pendingId].result;
    }

    /// @notice Commit the reward table and open the program in one step.
    /// @dev The single public bit does not say which rule failed. A rejected opening moves zero.
    /// The owner first grants the vault operator access on the configured token.
    function open(externalEuint64[4] calldata table, externalEuint64 deposit, bytes calldata proof)
        external
        onlyOwner
        nonReentrant
        idle
    {
        if (phase != Phase.Draft) revert InvalidPhase();
        ebool valid = _setRewards(table, proof);
        euint64 requested = _input(deposit, proof);
        euint64 balance = _balance();
        euint64 total = FHE.add(balance, requested);
        // Encrypted addition wraps, so a smaller total means the deposit overflowed.
        valid = FHE.and(valid, FHE.ge(total, requested));
        valid = FHE.and(valid, FHE.le(rewardTable[3], total));
        total = FHE.add(balance, _pull(FHE.select(valid, requested, FHE.asEuint64(0))));
        _setAvailable(total);
        _requestProgram(Operation.Open, FHE.asEuint8(FHE.and(valid, FHE.le(rewardTable[3], total))));
    }

    /// @notice Top ups stay possible until the refund, so a late customer can still pay an accepted reward.
    /// @dev Only the amount returned by the token enters this program's ledger.
    function fund(externalEuint64 input, bytes calldata proof) external onlyOwner nonReentrant idle {
        _requireActive();
        euint64 requested = _input(input, proof);
        euint64 balance = _balance();
        ebool fits = FHE.ge(FHE.add(balance, requested), requested);
        euint64 moved = _pull(FHE.select(fits, requested, FHE.asEuint64(0)));
        _setAvailable(FHE.add(balance, moved));
        _requestProgram(Operation.Fund, _outcome(requested, moved, false));
    }

    /// @notice Publish whether the unallocated balance covers one top reward.
    function proveFunds() external onlyOwner nonReentrant idle {
        _requireReviewPeriod();
        _requestProgram(Operation.Coverage, FHE.asEuint8(FHE.le(rewardTable[3], available)));
    }

    function consentDigest(bytes32 awardId, address recipient, uint256 nonce, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(CONSENT_TYPEHASH, awardId, recipient, nonce, deadline)));
    }

    /// @notice Accept a report and lock its reward. The recipient's signature binds the wallet to this award and vault.
    /// @dev Only the two low bits of the severity count, so every input maps to a level and none is publicly invalid.
    function authorizeAward(
        bytes32 awardId,
        address recipient,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature,
        externalEuint8 severity,
        bytes calldata proof
    ) external nonReentrant {
        if (msg.sender != triager) revert Unauthorized();
        _requireReviewPeriod();
        if (awardId == 0 || awards[awardId].status != Status.None) revert InvalidAward();
        _useConsent(awardId, recipient, nonce, deadline, signature);

        _useInput(externalEuint8.unwrap(severity), proof);
        euint64 amount = _rewardFor(FHE.and(FHE.fromExternal(severity, proof), 3));
        awards[awardId].recipient = recipient;
        awards[awardId].epoch = triagerEpoch;
        awards[awardId].amount = amount;
        ++unfundedAwards;
        FHE.allowThis(amount);
        FHE.allow(amount, owner);
        emit AwardAuthorized(awardId, recipient);
        _lock(awardId);
    }

    /// @notice Retry an underfunded reward at the amount already fixed by its severity.
    /// @dev Each attempt publishes one comparison with the balance, so only the parties may try.
    /// After a triager change the recipient needs a current party, or a dishonest triager's
    /// accepted rewards could take every later deposit.
    function reserve(bytes32 awardId) external nonReentrant {
        Award storage award = awards[awardId];
        bool recipient = msg.sender == award.recipient && award.epoch == triagerEpoch;
        if (msg.sender != owner && msg.sender != triager && !recipient) revert Unauthorized();
        _requireActive();
        if (award.status != Status.NeedsFunds) revert InvalidAward();
        _lock(awardId);
    }

    /// @notice Anyone may send this transaction. Tokens only go to the award's recipient.
    /// Reservations remain payable after the customer withdraws unallocated funds.
    function claim(bytes32 awardId) external nonReentrant {
        Award storage award = awards[awardId];
        bool retry = award.status == Status.Reconcile;
        if (!retry && award.status != Status.Reserved) revert InvalidAward();

        award.status = Status.PayoutPending;
        euint64 due = retry ? FHE.sub(award.amount, award.transferred) : award.amount;
        FHE.allowTransient(due, address(token));
        euint64 moved = token.confidentialTransfer(award.recipient, due);
        euint64 paid = retry ? FHE.add(award.transferred, moved) : moved;
        award.transferred = paid;
        FHE.allowThis(paid);
        FHE.allow(paid, owner);
        FHE.allow(paid, award.recipient);
        _requestAward(Operation.Claim, awardId, _outcome(award.amount, paid, false));
    }

    function closeIntake() external onlyOwner nonReentrant {
        if (phase != Phase.Open) revert InvalidPhase();
        phase = Phase.IntakeClosed;
        refundAfter = block.timestamp + settlementWindow;
        emit IntakeClosed(refundAfter);
    }

    /// @dev In Draft no researcher relies on the balance, so a short opening transfer can be returned.
    function refundAvailable() external onlyOwner nonReentrant idle {
        if (phase == Phase.IntakeClosed) {
            if (block.timestamp < refundAfter) revert TooEarly();
        } else if (phase != Phase.Draft || !FHE.isInitialized(available)) {
            revert InvalidPhase();
        }
        euint64 unallocated = available;
        FHE.allowTransient(unallocated, address(token));
        euint64 moved = token.confidentialTransfer(owner, unallocated);
        _setAvailable(FHE.sub(unallocated, moved));
        ++ledgerVersion;
        // An already empty unallocated balance closes without a fictitious payout.
        _requestProgram(Operation.Refund, _outcome(unallocated, moved, true));
    }

    /// @notice Permissionless recovery after page reload or relayer delay.
    /// @dev The KMS signs the exact stored handle's ABI-encoded outcome, not a user-provided handle.
    function finalize(uint256 operationId, uint8 result, bytes calldata decryptionProof) external nonReentrant {
        Pending memory item = pending[operationId];
        if (item.operation == Operation.None || result > uint8(Outcome.Partial)) revert InvalidOperation();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(item.result);
        FHE.checkSignatures(handles, abi.encode(result), decryptionProof);

        Outcome outcome = Outcome(result);
        bool success = outcome == Outcome.Success;
        delete pending[operationId];
        if (operationId == pendingId) delete pendingId;
        else delete awards[item.awardId].operationId;

        if (item.operation == Operation.Reserve) {
            Award storage award = awards[item.awardId];
            award.status = success ? Status.Reserved : Status.NeedsFunds;
            if (success) {
                --unfundedAwards;
                // Reading the amount before it is locked would let a triager probe the table for free.
                FHE.allow(award.amount, award.recipient);
            }
        } else if (item.operation == Operation.Claim) {
            // The outcome compares cumulative payments, including after a zero-value retry.
            awards[item.awardId].status =
                success ? Status.Paid : outcome == Outcome.Failed ? Status.Reserved : Status.Reconcile;
        } else if (success) {
            if (item.operation == Operation.Refund) {
                if (phase == Phase.IntakeClosed) phase = Phase.Settled;
            } else if (item.operation != Operation.Fund) {
                if (item.operation == Operation.Open) phase = Phase.Open;
                provenVersion = item.ledgerVersion;
            }
        }
        emit Finalized(operationId, item.operation, item.awardId, outcome);
    }

    function _inReview() private view returns (bool) {
        return phase == Phase.Open || (phase == Phase.IntakeClosed && block.timestamp < refundAfter);
    }

    function _requireReviewPeriod() private view {
        if (!_inReview()) revert InvalidPhase();
    }

    function _requireActive() private view {
        if (phase != Phase.Open && phase != Phase.IntakeClosed) revert InvalidPhase();
    }

    function _useConsent(bytes32 awardId, address recipient, uint256 nonce, uint256 deadline, bytes calldata signature)
        private
    {
        if (
            recipient == address(0) || recipient == address(this) || recipient == owner || recipient == triager
                || block.timestamp > deadline || nonceUsed[recipient][nonce]
                || !SignatureChecker.isValidSignatureNow(
                    recipient, consentDigest(awardId, recipient, nonce, deadline), signature
                )
        ) revert InvalidConsent();
        nonceUsed[recipient][nonce] = true;
    }

    function _useInput(bytes32 handle, bytes calldata proof) private {
        if (proof.length == 0 || inputUsed[handle]) revert InvalidInput();
        inputUsed[handle] = true;
    }

    function _input(externalEuint64 input, bytes calldata proof) private returns (euint64) {
        _useInput(externalEuint64.unwrap(input), proof);
        return FHE.fromExternal(input, proof);
    }

    /// @dev Each reward must meet its public minimum, never fall as severity rises, and stay under the ceiling.
    function _setRewards(externalEuint64[4] calldata table, bytes calldata proof) private returns (ebool valid) {
        euint64 previous;
        for (uint256 i; i < 4; ++i) {
            euint64 reward = _input(table[i], proof);
            ebool allowed = FHE.ge(reward, minimumRewards[i]);
            valid = i == 0 ? allowed : FHE.and(valid, FHE.and(allowed, FHE.le(previous, reward)));
            rewardTable[i] = reward;
            FHE.allowThis(reward);
            FHE.allow(reward, owner);
            previous = reward;
        }
        return FHE.and(valid, FHE.le(previous, maxReward));
    }

    function _rewardFor(euint8 severity) private returns (euint64 reward) {
        reward = rewardTable[0];
        for (uint8 i = 1; i < 4; ++i) {
            reward = FHE.select(FHE.eq(severity, i), rewardTable[i], reward);
        }
    }

    /// @dev Lock the whole reward or nothing.
    function _lock(bytes32 awardId) private {
        Award storage award = awards[awardId];
        ebool covered = FHE.le(award.amount, available);
        _setAvailable(FHE.sub(available, FHE.select(covered, award.amount, FHE.asEuint64(0))));
        ++ledgerVersion;
        award.status = Status.ReservePending;
        _requestAward(Operation.Reserve, awardId, FHE.asEuint8(covered));
    }

    function _pull(euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransferFrom(owner, address(this), amount);
    }

    function _balance() private returns (euint64) {
        return FHE.isInitialized(available) ? available : FHE.asEuint64(0);
    }

    function _setAvailable(euint64 value) private {
        available = value;
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }

    /// @dev An ERC-7984 transfer can move zero even on a successful transaction.
    /// Only a refund may consider a zero requested amount a successful close.
    function _outcome(euint64 requested, euint64 moved, bool allowEmpty) private returns (euint8) {
        ebool complete = FHE.eq(moved, requested);
        if (!allowEmpty) complete = FHE.and(complete, FHE.gt(requested, 0));
        euint8 incomplete = FHE.select(FHE.eq(moved, 0), FHE.asEuint8(0), FHE.asEuint8(2));
        return FHE.select(complete, FHE.asEuint8(1), incomplete);
    }

    function _requestProgram(Operation operation, euint8 result) private {
        delete pending[pendingId];
        pendingId = _request(operation, 0, result);
    }

    function _requestAward(Operation operation, bytes32 awardId, euint8 result) private {
        awards[awardId].operationId = _request(operation, awardId, result);
    }

    function _request(Operation operation, bytes32 awardId, euint8 result) private returns (uint64 id) {
        id = ++sequence;
        pending[id] = Pending(operation, ledgerVersion, awardId, result);
        FHE.allowThis(result);
        FHE.makePubliclyDecryptable(result);
        emit Requested(id, operation, awardId, FHE.toBytes32(result));
    }
}

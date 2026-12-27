// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {EncryptedInput} from "@fhevm/forge/LibEncryptedInput.sol";
import {TypedValue} from "@fhevm/forge/TypedValue.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, euint8, euint64, externalEuint8, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {Vm} from "forge-std/Vm.sol";
import {ProgramEscrowV3 as Escrow} from "../src/ProgramEscrowV3.sol";

/// Mints after deployment, because encrypted balances carry the chain they were created on.
contract BrowserToken is ERC7984, ZamaBscConfig {
    constructor() ERC7984("Test USD", "cTEST", "") {}

    function mint(address holder, uint64 amount) external {
        _mint(holder, FHE.asEuint64(amount));
    }
}

/// One in-memory program for the browser test: opening, a reward the balance does not cover,
/// a top-up, the retry, and a claim that runs while a funds proof is still unanswered.
contract BrowserAwardV3Test is TestFhevm {
    uint64 private constant UNIT = 1_000_000;
    uint8 private constant HIGH = 2;
    uint8 private constant CRITICAL = 3;
    Escrow private escrow;
    address private sponsor;
    address private reviewer;
    address private author;
    bytes32 private award;
    string private sponsorLabel;
    string private authorLabel;

    function test_BrowserAwardV3() public {
        string memory seed = vm.envOr("CB_TEST_V3_FIXTURE", string(""));
        sponsorLabel = string.concat(seed, "sponsor");
        authorLabel = string.concat(seed, "researcher");
        sponsor = makeAddr(sponsorLabel);
        reviewer = makeAddr(string.concat(seed, "triager"));
        author = makeAddr(authorLabel);
        award = vm.envOr("CB_TEST_V3_AWARD", keccak256("browser award"));
        BrowserToken token = new BrowserToken();
        vm.startPrank(sponsor);
        escrow = new Escrow(
            address(token),
            reviewer,
            40 * UNIT,
            1 days,
            vm.envOr("CB_TEST_V3_POLICY", keccak256("test policy")),
            [UNIT, 5 * UNIT, 10 * UNIT, 20 * UNIT]
        );
        token.setOperator(address(escrow), uint48(block.timestamp + 1 hours));
        vm.stopPrank();
        // The local FHE addresses are fixed at deployment. From here on everything runs on the
        // chain the browser signs for, because encrypted inputs carry their chain too.
        vm.chainId(97);
        token.mint(sponsor, 200 * UNIT);

        _advance(sponsor, _opening());
        _finish(sponsor, 1);
        assertTrue(escrow.fundsProven());
        euint64[4] memory table = escrow.rewards();
        for (uint256 i; i < 4; ++i) {
            _reading(table[i], sponsorLabel);
        }

        // Another researcher takes the whole deposit first, outside the browser.
        _authorize(keccak256("earlier award"), CRITICAL, string.concat(seed, "other"), "");
        (uint256 id,, euint8 handle) = escrow.operationOf(keccak256("earlier award"));
        (uint8 result, bytes memory signed) = decryptPublicWithSignatures(handle);
        assertEq(result, 1);
        escrow.finalize(id, result, signed);

        _authorize(award, HIGH, authorLabel, vm.envOr("CB_TEST_V3_AUTHORIZE", bytes("")));
        _finishAward(reviewer, 0);
        assertTrue(escrow.statusOf(award) == Escrow.Status.NeedsFunds);
        assertEq(escrow.unfundedAwards(), 1);

        (externalEuint64 topUp, bytes memory proof) = encryptUint64(60 * UNIT, address(escrow), sponsor);
        _advance(sponsor, abi.encodeCall(escrow.fund, (topUp, proof)));
        _finish(sponsor, 1);
        _advance(sponsor, abi.encodeCall(escrow.reserve, (award)));
        _finishAward(sponsor, 1);
        assertTrue(escrow.statusOf(award) == Escrow.Status.Reserved);
        _reading(escrow.awardAmount(award), authorLabel);

        _advance(sponsor, abi.encodeCall(escrow.proveFunds, ()));
        _advance(author, abi.encodeCall(escrow.claim, (award)));
        _finishAward(author, 1);
        assertTrue(escrow.statusOf(award) == Escrow.Status.Paid);
        _reading(escrow.awardTransferred(award), authorLabel);
        _finish(sponsor, 1);
        assertTrue(escrow.fundsProven());
        assertEq(decrypt(token.confidentialBalanceOf(author), address(token), authorLabel), 15 * UNIT);
        assertEq(decrypt(escrow.available(), address(escrow), sponsorLabel), 45 * UNIT);
    }

    function _opening() private returns (bytes memory) {
        TypedValue[] memory values = new TypedValue[](5);
        uint64[5] memory amounts = [2 * UNIT, 8 * UNIT, 15 * UNIT, 40 * UNIT, 40 * UNIT];
        for (uint256 i; i < 5; ++i) {
            values[i] = tvUint64(amounts[i]);
        }
        EncryptedInput memory input = encryptValues(values, address(escrow), sponsor);
        externalEuint64[4] memory table;
        for (uint256 i; i < 4; ++i) {
            table[i] = input.externalEuint64At(i);
        }
        return abi.encodeCall(escrow.open, (table, input.externalEuint64At(4), input.inputProof()));
    }

    function _authorize(bytes32 id, uint8 severity, string memory label, bytes memory fromBrowser) private {
        bytes memory own = _authorization(id, severity, label);
        if (id == award) {
            _advance(reviewer, fromBrowser.length > 0 ? fromBrowser : own);
            assertEq(escrow.recipientOf(award), author);
        } else {
            vm.prank(reviewer);
            (bool ok,) = address(escrow).call(own);
            assertTrue(ok);
        }
    }

    function _authorization(bytes32 id, uint8 severity, string memory label) private returns (bytes memory) {
        (externalEuint8 encrypted, bytes memory proof) = encryptUint8(severity, address(escrow), reviewer);
        if (id == award) emit log_named_bytes("severity", abi.encode(encrypted, proof));
        uint256 deadline = block.timestamp + 1 days;
        address recipient = makeAddr(label);
        return abi.encodeCall(
            escrow.authorizeAward, (id, recipient, 1, deadline, _sign(id, label, recipient, deadline), encrypted, proof)
        );
    }

    function _sign(bytes32 id, string memory label, address recipient, uint256 deadline)
        private
        view
        returns (bytes memory)
    {
        bytes32 digest = escrow.consentDigest(id, recipient, 1, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(uint256(keccak256(bytes(label))), digest);
        return abi.encodePacked(r, s, v);
    }

    function _reading(euint64 handle, string memory label) private {
        emit log_named_bytes("reading", abi.encode(handle, decrypt(handle, address(escrow), label)));
    }

    function _finish(address sender, uint8 expected) private {
        _finalize(sender, escrow.pendingId(), escrow.resultHandle(), expected);
    }

    function _finishAward(address sender, uint8 expected) private {
        (uint256 id,, euint8 handle) = escrow.operationOf(award);
        _finalize(sender, id, handle, expected);
    }

    function _finalize(address sender, uint256 id, euint8 handle, uint8 expected) private {
        (uint8 result, bytes memory signed) = decryptPublicWithSignatures(handle);
        assertEq(result, expected);
        _advance(sender, abi.encodeCall(escrow.finalize, (id, result, signed)));
    }

    function _advance(address actor, bytes memory data) private {
        vm.recordLogs();
        vm.prank(actor);
        (bool ok,) = address(escrow).call(data);
        assertTrue(ok);
        Vm.Log[] memory entries = vm.getRecordedLogs();
        uint256 count;
        for (uint256 i; i < entries.length; ++i) {
            if (entries[i].emitter == address(escrow)) entries[count++] = entries[i];
        }
        assembly {
            mstore(entries, count)
        }
        assertGt(count, 0);
        emit log_named_bytes("frame", abi.encode(actor, data, entries, _programState(), _awardState()));
    }

    function _programState() private view returns (bytes memory) {
        return abi.encode(
            escrow.phase(),
            escrow.pendingId(),
            escrow.pendingOperation(),
            escrow.resultHandle(),
            escrow.fundsProven(),
            escrow.available(),
            escrow.rewards()
        );
    }

    function _awardState() private view returns (bytes memory) {
        (uint256 id, Escrow.Operation operation, euint8 result) = escrow.operationOf(award);
        return abi.encode(
            escrow.statusOf(award),
            escrow.recipientOf(award),
            id,
            operation,
            result,
            escrow.awardAmount(award),
            escrow.awardTransferred(award)
        );
    }
}

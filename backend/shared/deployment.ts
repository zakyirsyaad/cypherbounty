import { encodeDeployData, type Address } from "viem";
import { programEscrowAbi } from "@chain/src/abi";
import { programEscrowAbi as v3Abi } from "@chain/src/abiV3";
import { creationBytecode } from "@chain/src/bytecode";
import { creationBytecode as v2 } from "@chain/src/bytecodeV2";
import { creationBytecode as v3 } from "@chain/src/bytecodeV3";
import { parseAmount } from "@chain/src/input";
import { policyHash } from "./policy";
import { automatic, token, type Policy } from "./program";

export function deploymentData(owner: Address, policy: Policy) {
  const terms = [token, policy.triager, parseAmount(policy.cap), policy.settlement, policyHash(owner, policy)] as const;
  if (automatic(policy)) {
    const [low, medium, high, critical] = policy.minimums!.map(parseAmount);
    return encodeDeployData({ abi: v3Abi, bytecode: v3, args: [...terms, [low, medium, high, critical]] });
  }
  return encodeDeployData({ abi: programEscrowAbi, bytecode: policy.version === 2 ? v2 : creationBytecode, args: terms });
}

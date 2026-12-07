import { keccak256, solidityPacked } from "ethers";

/**
 * Relayer reference for a source bridge event.
 * One bridge event in the tx → the tx hash.
 * Several → keccak256(abi.encodePacked(txHash, logIndex)) with logIndex as uint256.
 */
export function computeRef(
  txHash: string,
  bridgeLogIndexes: readonly number[],
  logIndex: number,
): string {
  const hash = txHash.toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(hash)) {
    throw new Error("Transaction hash must be 32 bytes");
  }
  if (bridgeLogIndexes.length <= 1) return hash;
  return keccak256(solidityPacked(["bytes32", "uint256"], [hash, BigInt(logIndex)]));
}

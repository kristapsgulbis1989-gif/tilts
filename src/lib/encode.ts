import { MaxUint256, getAddress } from "ethers";
import { ADDRESSES } from "../config/addresses.ts";
import type { DirectionId } from "../config/directions.ts";
import { bridgeVaultIface, erc20Iface, ethVaultIface, privateEthIface, wrappedSkIface } from "./abi.ts";

export interface TxCall {
  to: string;
  data: string;
  value: bigint;
}

const TRANSFER_SELECTOR = "0xa9059cbb";
const APPROVE_SELECTOR = "0x095ea7b3";
const LOCK_SK_SELECTOR = "0xd9cb1160";
const LOCK_ETH_SELECTOR = "0xf8882042";
const BURN_WSK_SELECTOR = "0x78b3740a";
const BURN_PETH_SELECTOR = "0x14453eac";

export function encodeApprove(token: string, spender: string, amount: bigint): TxCall {
  return {
    to: getAddress(token),
    data: erc20Iface.encodeFunctionData("approve", [getAddress(spender), amount]),
    value: 0n,
  };
}

export function encodeApproveSk(amount: bigint, unlimited = false): TxCall {
  return encodeApprove(
    ADDRESSES.pulsechain.sk,
    ADDRESSES.pulsechain.bridgeVault,
    unlimited ? MaxUint256 : amount,
  );
}

/** SK on PulseChain → wSK on Base. Calldata only; value stays zero. */
export function encodeLockSk(recipient: string, amount: bigint): TxCall {
  return {
    to: ADDRESSES.pulsechain.bridgeVault,
    data: bridgeVaultIface.encodeFunctionData("lockTo", [getAddress(recipient), amount]),
    value: 0n,
  };
}

/** wSK on Base → SK on PulseChain. Argument order is (amount, recipient). */
export function encodeBurnWsk(amount: bigint, recipient: string): TxCall {
  return {
    to: ADDRESSES.base.wrappedSk,
    data: wrappedSkIface.encodeFunctionData("burnToPulse", [amount, getAddress(recipient)]),
    value: 0n,
  };
}

/** ETH on Base → PETH on PulseChain. Amount is msg.value, not a calldata argument. */
export function encodeLockEth(recipient: string, amount: bigint): TxCall {
  return {
    to: ADDRESSES.base.ethVault,
    data: ethVaultIface.encodeFunctionData("lockTo", [getAddress(recipient)]),
    value: amount,
  };
}

/** PETH on PulseChain → ETH on Base. Argument order is (amount, recipient). */
export function encodeBurnPeth(amount: bigint, recipient: string): TxCall {
  return {
    to: ADDRESSES.pulsechain.privateEth,
    data: privateEthIface.encodeFunctionData("burnToBase", [amount, getAddress(recipient)]),
    value: 0n,
  };
}

export function encodeDirection(direction: DirectionId, recipient: string, amount: bigint): TxCall {
  switch (direction) {
    case "sk-to-wsk":
      return encodeLockSk(recipient, amount);
    case "wsk-to-sk":
      return encodeBurnWsk(amount, recipient);
    case "eth-to-peth":
      return encodeLockEth(recipient, amount);
    case "peth-to-eth":
      return encodeBurnPeth(amount, recipient);
  }
}

export function assertApproveCall(call: TxCall): void {
  if (call.value !== 0n) throw new Error("Approve must not send native coins");
  if (!call.data.toLowerCase().startsWith(APPROVE_SELECTOR)) {
    throw new Error("Approve must call approve(address,uint256)");
  }
  if (call.to.toLowerCase() !== ADDRESSES.pulsechain.sk.toLowerCase()) {
    throw new Error("SK approval must target the SK token");
  }
}

/** Last-line guard so the wallet never receives a plain token or ETH transfer. */
export function assertBridgeCall(direction: DirectionId, call: TxCall, amount: bigint): void {
  const data = call.data.toLowerCase();
  if (data === "0x" || data.startsWith(TRANSFER_SELECTOR)) {
    throw new Error("Refusing a plain transfer");
  }
  if (direction === "sk-to-wsk") {
    if (!data.startsWith(LOCK_SK_SELECTOR) || call.value !== 0n) {
      throw new Error("SK bridge must call lockTo(address,uint256) with no value");
    }
    if (call.to.toLowerCase() !== ADDRESSES.pulsechain.bridgeVault.toLowerCase()) {
      throw new Error("SK bridge must target BridgeVault2");
    }
  } else if (direction === "wsk-to-sk") {
    if (!data.startsWith(BURN_WSK_SELECTOR) || call.value !== 0n) {
      throw new Error("wSK bridge must call burnToPulse(uint256,address)");
    }
    if (call.to.toLowerCase() !== ADDRESSES.base.wrappedSk.toLowerCase()) {
      throw new Error("wSK bridge must target WrappedSK2");
    }
  } else if (direction === "eth-to-peth") {
    if (!data.startsWith(LOCK_ETH_SELECTOR)) {
      throw new Error("ETH bridge must call lockTo(address)");
    }
    if (call.value !== amount || call.value <= 0n) {
      throw new Error("ETH amount must be the transaction value");
    }
    if (call.to.toLowerCase() !== ADDRESSES.base.ethVault.toLowerCase()) {
      throw new Error("ETH bridge must target ETHVault2");
    }
  } else {
    if (!data.startsWith(BURN_PETH_SELECTOR) || call.value !== 0n) {
      throw new Error("PETH bridge must call burnToBase(uint256,address)");
    }
    if (call.to.toLowerCase() !== ADDRESSES.pulsechain.privateEth.toLowerCase()) {
      throw new Error("PETH bridge must target PrivateETH2");
    }
  }
}

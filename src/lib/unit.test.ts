import { AbiCoder, MaxUint256, getAddress, keccak256, solidityPacked, toUtf8Bytes } from "ethers";
import { describe, expect, it } from "vitest";
import { ADDRESSES, blockedRecipients } from "../config/addresses.ts";
import { bridgeVaultIface, ethVaultIface, wrappedSkIface } from "./abi.ts";
import { ETH_GAS_RESERVE, maxBridgeAmount, maxSpendable, parseAmount } from "./amount.ts";
import { amountToInput } from "./format.ts";
import { formatWhen } from "./format.ts";
import { capacityState, capacityWarning } from "./capacity.ts";
import {
  assertApproveCall,
  assertBridgeCall,
  encodeApproveSk,
  encodeBurnPeth,
  encodeBurnWsk,
  encodeDirection,
  encodeLockEth,
  encodeLockSk,
} from "./encode.ts";
import { mintCalldataHasRef, parseBridgeLogs } from "./logs.ts";
import { validateRecipient } from "./recipient.ts";
import { computeRef } from "./ref.ts";
import { advanceTransfer, createPending, type TrackerIo } from "./tracker.ts";

const RECIPIENT = getAddress("0x2222222222222222222222222222222222222222");
const SENDER = getAddress("0x1111111111111111111111111111111111111111");
const AMOUNT = 1_500_000_000_000_000_000n;
const HASH = `0x${"ab".repeat(32)}`;

function selector(signature: string): string {
  return keccak256(toUtf8Bytes(signature)).slice(0, 10);
}

function calldata(signature: string, types: string[], values: unknown[]): string {
  const head = selector(signature);
  const body = AbiCoder.defaultAbiCoder().encode(types, values).slice(2);
  return head + body;
}

describe("calldata encoding", () => {
  it("locks SK with lockTo(address,uint256) and no value", () => {
    const call = encodeLockSk(RECIPIENT, AMOUNT);
    expect(call.to).toBe(ADDRESSES.pulsechain.bridgeVault);
    expect(call.value).toBe(0n);
    expect(call.data).toBe(calldata("lockTo(address,uint256)", ["address", "uint256"], [RECIPIENT, AMOUNT]));
    expect(call.data.startsWith(selector("lockTo(address)"))).toBe(false);
    expect(call.data.startsWith(selector("transfer(address,uint256)"))).toBe(false);
    expect(() => assertBridgeCall("sk-to-wsk", call, AMOUNT)).not.toThrow();
  });

  it("burns wSK with amount before recipient", () => {
    const call = encodeBurnWsk(AMOUNT, RECIPIENT);
    expect(call.to).toBe(ADDRESSES.base.wrappedSk);
    expect(call.value).toBe(0n);
    expect(call.data).toBe(calldata("burnToPulse(uint256,address)", ["uint256", "address"], [AMOUNT, RECIPIENT]));
    expect(call.data.startsWith(selector("burnToPulse(address,uint256)"))).toBe(false);
    expect(() => assertBridgeCall("wsk-to-sk", call, AMOUNT)).not.toThrow();
  });

  it("locks ETH as value on lockTo(address), never as a plain transfer", () => {
    const call = encodeLockEth(RECIPIENT, AMOUNT);
    expect(call.to).toBe(ADDRESSES.base.ethVault);
    expect(call.value).toBe(AMOUNT);
    expect(call.data).toBe(calldata("lockTo(address)", ["address"], [RECIPIENT]));
    expect(call.data).not.toBe("0x");
    expect(call.data.startsWith(selector("lockTo(address,uint256)"))).toBe(false);
    expect(() => assertBridgeCall("eth-to-peth", call, AMOUNT)).not.toThrow();
    expect(() =>
      assertBridgeCall("eth-to-peth", { to: call.to, data: "0x", value: AMOUNT }, AMOUNT),
    ).toThrow(/plain transfer/);
  });

  it("burns PETH with amount before recipient", () => {
    const call = encodeBurnPeth(AMOUNT, RECIPIENT);
    expect(call.to).toBe(ADDRESSES.pulsechain.privateEth);
    expect(call.data).toBe(calldata("burnToBase(uint256,address)", ["uint256", "address"], [AMOUNT, RECIPIENT]));
    expect(call.data.startsWith(selector("burnToBase(address,uint256)"))).toBe(false);
    expect(() => assertBridgeCall("peth-to-eth", call, AMOUNT)).not.toThrow();
  });

  it("approves the exact amount by default and MaxUint256 only when asked", () => {
    const exact = encodeApproveSk(AMOUNT, false);
    const unlimited = encodeApproveSk(AMOUNT, true);
    expect(exact.data).toBe(
      calldata("approve(address,uint256)", ["address", "uint256"], [ADDRESSES.pulsechain.bridgeVault, AMOUNT]),
    );
    expect(unlimited.data).toBe(
      calldata("approve(address,uint256)", ["address", "uint256"], [ADDRESSES.pulsechain.bridgeVault, MaxUint256]),
    );
    expect(exact.data).not.toBe(unlimited.data);
    expect(exact.value).toBe(0n);
    expect(() => assertApproveCall(exact)).not.toThrow();
    expect(() => assertApproveCall({ ...exact, data: `${selector("transfer(address,uint256)")}${"00".repeat(64)}` })).toThrow();
  });

  it("routes every direction to the source contract", () => {
    expect(encodeDirection("sk-to-wsk", RECIPIENT, AMOUNT).to).toBe(ADDRESSES.pulsechain.bridgeVault);
    expect(encodeDirection("wsk-to-sk", RECIPIENT, AMOUNT).to).toBe(ADDRESSES.base.wrappedSk);
    expect(encodeDirection("eth-to-peth", RECIPIENT, AMOUNT).to).toBe(ADDRESSES.base.ethVault);
    expect(encodeDirection("peth-to-eth", RECIPIENT, AMOUNT).to).toBe(ADDRESSES.pulsechain.privateEth);
  });
});

describe("recipient validation", () => {
  const blocked = blockedRecipients();

  it("accepts a lowercase address and returns the checksum", () => {
    const result = validateRecipient(RECIPIENT.toLowerCase(), blocked);
    expect(result).toEqual({ ok: true, address: RECIPIENT });
  });

  it("rejects a broken checksum, zero, and every bridge address", () => {
    const canonical = ADDRESSES.pulsechain.sk;
    const chars = canonical.split("");
    const index = chars.findIndex((char, position) => position > 1 && /[a-f]/i.test(char));
    chars[index] = chars[index] === chars[index].toLowerCase() ? chars[index].toUpperCase() : chars[index].toLowerCase();
    expect(validateRecipient(chars.join(""), blocked)).toEqual({ ok: false, reason: "checksum" });
    expect(validateRecipient("0x0000000000000000000000000000000000000000", blocked)).toEqual({
      ok: false,
      reason: "zero",
    });
    expect(validateRecipient("", blocked)).toEqual({ ok: false, reason: "empty" });
    expect(validateRecipient("0x1234", blocked)).toEqual({ ok: false, reason: "invalid" });
    for (const address of blocked) {
      expect(validateRecipient(address, blocked).ok).toBe(false);
      expect(validateRecipient(address.toLowerCase(), blocked)).toEqual({ ok: false, reason: "blocked" });
    }
    expect(validateRecipient(ADDRESSES.relayer, blocked)).toEqual({ ok: false, reason: "blocked" });
    expect(validateRecipient(ADDRESSES.base.ethVault, blocked)).toEqual({ ok: false, reason: "blocked" });
    expect(validateRecipient(ADDRESSES.base.wrappedSk, blocked)).toEqual({ ok: false, reason: "blocked" });
  });
});

describe("capacity, amounts, and refs", () => {
  const day = 86_400n;

  it("treats an unset or expired window the way the contracts do", () => {
    expect(capacityState({ dailyLimit: 0n, windowStart: 0n, usedInWindow: 0n, now: 10n }).limitUnset).toBe(true);
    const fresh = capacityState({ dailyLimit: 100n, windowStart: 0n, usedInWindow: 80n, now: 10n });
    expect(fresh.remaining).toBe(100n);
    expect(fresh.windowOpen).toBe(false);
    const open = capacityState({ dailyLimit: 100n, windowStart: 1_000n, usedInWindow: 40n, now: 1_000n + day - 1n });
    expect(open.remaining).toBe(60n);
    expect(open.resetsAt).toBe(1_000n + day);
    const expired = capacityState({ dailyLimit: 100n, windowStart: 1_000n, usedInWindow: 40n, now: 1_000n + day });
    expect(expired.remaining).toBe(100n);
    expect(capacityWarning(61n, open)).toEqual({ kind: "exceeds-remaining", resetsAt: open.resetsAt });
    expect(capacityWarning(101n, open).kind).toBe("exceeds-daily");
    expect(capacityWarning(1n, capacityState({ dailyLimit: 0n, windowStart: 0n, usedInWindow: 0n, now: 1n })).kind).toBe(
      "unset",
    );
  });

  it("formats a window reset without dateStyle and timeZoneName together", () => {
    const text = formatWhen(1_796_656_844n, "lv");
    expect(text.length).toBeGreaterThan(8);
    expect(text).not.toBe("—");
    expect(formatWhen(1_796_656_844n, "en").length).toBeGreaterThan(8);
  });

  it("parses comma and dot amounts and rejects exponents", () => {
    expect(parseAmount("1,5")).toEqual({ ok: true, value: parseAmount("1.5").ok ? 1_500_000_000_000_000_000n : 0n });
    expect(parseAmount("1.5").ok && parseAmount("1.5")).toMatchObject({ ok: true, value: 1_500_000_000_000_000_000n });
    expect(parseAmount("1e18")).toEqual({ ok: false, reason: "invalid" });
    expect(parseAmount("0")).toEqual({ ok: false, reason: "zero" });
    const tooFine = parseAmount("1.1234567890123456789");
    expect(tooFine.ok).toBe(false);
    if (!tooFine.ok) expect(tooFine.reason).toBe("decimals");
  });

  it("parses grouped amounts in both locales and rejects ambiguous groups", () => {
    const lvBalance = 231250298554339427424791n;
    const enBalance = 36049123904168891468757n;
    expect(parseAmount("231\u00a0250,298554339427424791")).toEqual({ ok: true, value: lvBalance });
    expect(parseAmount("231\u2009250,298554339427424791")).toEqual({ ok: true, value: lvBalance });
    expect(parseAmount("231 250,298554339427424791")).toEqual({ ok: true, value: lvBalance });
    expect(parseAmount("231,250,298554339427424791")).toEqual({ ok: true, value: lvBalance });
    expect(parseAmount("36,049.123904168891468757")).toEqual({ ok: true, value: enBalance });
    expect(parseAmount("1.234,56")).toEqual({ ok: true, value: 1_234_560_000_000_000_000_000n });
    expect(parseAmount("1,234,567")).toEqual({ ok: true, value: 1_234_567_000_000_000_000_000_000n });
    expect(parseAmount("0.001")).toEqual({ ok: true, value: 1_000_000_000_000_000n });
    expect(parseAmount("1,234")).toEqual({ ok: true, value: 1_234_000_000_000_000_000n });
    expect(parseAmount("1,23,4")).toEqual({ ok: false, reason: "invalid" });
    expect(parseAmount("1.2.3")).toEqual({ ok: false, reason: "invalid" });
    expect(parseAmount("1,234.56.7")).toEqual({ ok: false, reason: "invalid" });
  });

  it("fills Max with a plain amount that parses back in both locales", () => {
    const full = 231250298554339427424791n;
    const lv = amountToInput(full, "lv", true);
    const en = amountToInput(full, "en", true);
    expect(lv).toBe("231250,298554339427424791");
    expect(en).toBe("231250.298554339427424791");
    expect(lv).not.toMatch(/[\s\u00a0\u2009]/);
    expect(en).not.toContain(",");
    expect(parseAmount(lv)).toEqual({ ok: true, value: full });
    expect(parseAmount(en)).toEqual({ ok: true, value: full });

    const capped = 36049123904168891468757n;
    expect(amountToInput(capped, "en", false)).toBe("36049.123904");
    expect(amountToInput(capped, "lv", false)).toBe("36049,123904");
    expect(parseAmount(amountToInput(capped, "en", false))).toEqual({
      ok: true,
      value: 36_049_123_904_000_000_000_000n,
    });
    expect(parseAmount(amountToInput(capped, "lv", false))).toEqual({
      ok: true,
      value: 36_049_123_904_000_000_000_000n,
    });
    expect(parseAmount(amountToInput(1n, "lv", false))).toEqual({ ok: true, value: 1n });
    expect(amountToInput(1n, "en", false)).toBe("0.000000000000000001");
  });

  it("caps Max at the remaining relayer capacity and keeps the ETH gas reserve", () => {
    expect(maxBridgeAmount("erc20", 100n, { remaining: 40n, limitUnset: false })).toBe(40n);
    expect(maxBridgeAmount("erc20", 100n, { remaining: 400n, limitUnset: false })).toBe(100n);
    expect(maxBridgeAmount("erc20", 100n, { remaining: 0n, limitUnset: true })).toBe(100n);
    expect(maxBridgeAmount("erc20", 100n, null)).toBe(100n);
    expect(maxBridgeAmount("erc20", 100n, { remaining: 0n, limitUnset: false })).toBe(0n);
    const eth = ETH_GAS_RESERVE + 50n;
    expect(maxSpendable("native", eth)).toBe(50n);
    expect(maxBridgeAmount("native", eth, null)).toBe(50n);
    expect(maxBridgeAmount("native", eth, { remaining: 10n, limitUnset: false })).toBe(10n);
    expect(maxBridgeAmount("native", ETH_GAS_RESERVE, { remaining: 10n ** 18n, limitUnset: false })).toBe(0n);
  });

  it("uses the tx hash for one bridge log and a packed hash for several", () => {
    expect(computeRef(HASH, [3], 3)).toBe(HASH);
    const packed = computeRef(HASH, [1, 4], 4);
    expect(packed).toBe(keccak256(solidityPacked(["bytes32", "uint256"], [HASH, 4n])));
    expect(packed).not.toBe(HASH);
    expect(computeRef(HASH, [1, 4], 1)).not.toBe(packed);
  });
});

describe("bridge log parsing and tracker progress", () => {
  function locked(index: number, amount: bigint) {
    const encoded = bridgeVaultIface.encodeEventLog(bridgeVaultIface.getEvent("Locked")!, [SENDER, RECIPIENT, amount]);
    return { address: ADDRESSES.pulsechain.bridgeVault, topics: encoded.topics, data: encoded.data, index };
  }

  it("reads Locked logs and ignores unrelated ones", () => {
    const logs = parseBridgeLogs("sk-to-wsk", [
      locked(2, AMOUNT),
      { address: ADDRESSES.pulsechain.sk, topics: ["0x" + "11".repeat(32)], data: "0x", index: 3 },
    ]);
    expect(logs).toHaveLength(1);
    expect(logs[0]?.amount).toBe(AMOUNT);
    expect(getAddress(logs[0]!.recipient)).toBe(RECIPIENT);
  });

  it("moves a transfer from confirmations to the relayer and then to completed", async () => {
    const item = createPending({
      direction: "sk-to-wsk",
      sourceTxHash: HASH,
      amount: AMOUNT,
      recipient: RECIPIENT,
      sender: SENDER,
    });
    const logs = [locked(2, AMOUNT)];
    let head = 106;
    let used = false;
    const dest = `0x${"cd".repeat(32)}`;
    const io: TrackerIo = {
      async getReceipt() {
        return { status: 1, blockNumber: 100, logs };
      },
      async getBlockNumber() {
        return head;
      },
      async usedRef() {
        return used;
      },
      async findDestTx() {
        return dest;
      },
    };
    const confirming = await advanceTransfer(item, io);
    expect(confirming[0]?.status).toBe("confirming");
    expect(confirming[0]?.confirmations).toBe(7);
    expect(confirming[0]?.ref).toBe(HASH);
    head = 120;
    const waiting = await advanceTransfer(confirming[0]!, io);
    expect(waiting[0]?.status).toBe("relayer");
    used = true;
    const done = await advanceTransfer(waiting[0]!, io);
    expect(done[0]?.status).toBe("completed");
    expect(done[0]?.destTxHash).toBe(dest);
  });

  it("splits several bridge logs into distinct refs", async () => {
    const item = createPending({
      direction: "sk-to-wsk",
      sourceTxHash: HASH,
      amount: AMOUNT,
      recipient: RECIPIENT,
      sender: SENDER,
    });
    const io: TrackerIo = {
      async getReceipt() {
        return { status: 1, blockNumber: 10, logs: [locked(1, 1n), locked(4, 2n)] };
      },
      async getBlockNumber() {
        return 10;
      },
      async usedRef() {
        return false;
      },
      async findDestTx() {
        return null;
      },
    };
    const rows = await advanceTransfer(item, io);
    expect(rows.map((row) => row.ref)).toEqual([
      keccak256(solidityPacked(["bytes32", "uint256"], [HASH, 1n])),
      keccak256(solidityPacked(["bytes32", "uint256"], [HASH, 4n])),
    ]);
    expect(rows.map((row) => row.amount)).toEqual(["1", "2"]);
  });

  it("recognises mint calldata that carries the ref", () => {
    const ref = `0x${"12".repeat(32)}`;
    const data = wrappedSkIface.encodeFunctionData("mint(address,uint256,bytes32)", [RECIPIENT, AMOUNT, ref]);
    expect(mintCalldataHasRef(data, ref)).toBe(true);
    const other = ethVaultIface.encodeFunctionData("lockTo", [RECIPIENT]);
    expect(mintCalldataHasRef(other, ref)).toBe(false);
  });
});

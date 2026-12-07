import { Interface } from "ethers";

/** Minimal ABIs taken from the verified BridgeVault2 / WrappedSK2 / ETHVault2 / PrivateETH2 sources. */
export const erc20Iface = new Interface([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function totalSupply() view returns (uint256)",
]);

export const bridgeVaultIface = new Interface([
  "function SK() view returns (address)",
  "function lockTo(address recipient, uint256 amount)",
  "function dailyLimit() view returns (uint256)",
  "function windowStart() view returns (uint256)",
  "function usedInWindow() view returns (uint256)",
  "function usedRef(bytes32) view returns (bool)",
  "function unlocker() view returns (address)",
  "event Locked(address indexed sender, address indexed recipient, uint256 amount)",
  "event Unlocked(address indexed to, uint256 amount, bytes32 indexed ref)",
]);

export const ethVaultIface = new Interface([
  "function lockTo(address recipient) payable",
  "function dailyLimit() view returns (uint256)",
  "function windowStart() view returns (uint256)",
  "function usedInWindow() view returns (uint256)",
  "function usedRef(bytes32) view returns (bool)",
  "function unlocker() view returns (address)",
  "event Locked(address indexed sender, address indexed recipient, uint256 amount)",
  "event Unlocked(address indexed to, uint256 amount, bytes32 indexed ref)",
]);

export const wrappedSkIface = new Interface([
  "function burnToPulse(uint256 amount, address plsRecipient)",
  "function mint(address to, uint256 amount)",
  "function mint(address to, uint256 amount, bytes32 ref)",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function dailyLimit() view returns (uint256)",
  "function windowStart() view returns (uint256)",
  "function usedInWindow() view returns (uint256)",
  "function usedRef(bytes32) view returns (bool)",
  "function minter() view returns (address)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event BridgeBurn(address indexed from, address indexed plsRecipient, uint256 amount)",
]);

export const privateEthIface = new Interface([
  "function burnToBase(uint256 amount, address baseRecipient)",
  "function mint(address to, uint256 amount)",
  "function mint(address to, uint256 amount, bytes32 ref)",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function dailyLimit() view returns (uint256)",
  "function windowStart() view returns (uint256)",
  "function usedInWindow() view returns (uint256)",
  "function usedRef(bytes32) view returns (bool)",
  "function minter() view returns (address)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
  "event BridgeBurn(address indexed from, address indexed baseRecipient, uint256 amount)",
]);

export const limitIface = new Interface([
  "function dailyLimit() view returns (uint256)",
  "function windowStart() view returns (uint256)",
  "function usedInWindow() view returns (uint256)",
  "function usedRef(bytes32) view returns (bool)",
]);

export const LOCKED_TOPIC = bridgeVaultIface.getEvent("Locked")!.topicHash;
export const UNLOCKED_TOPIC = bridgeVaultIface.getEvent("Unlocked")!.topicHash;
export const BRIDGE_BURN_TOPIC = wrappedSkIface.getEvent("BridgeBurn")!.topicHash;
export const TRANSFER_TOPIC = wrappedSkIface.getEvent("Transfer")!.topicHash;

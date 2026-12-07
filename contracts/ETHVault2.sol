// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ETHVault2 (Base) - native ETH vault backing PrivateETH2 (PETH) on PulseChain 1:1.
/// lock()/lockTo(): anyone deposits ETH; relayer mints the same amount of PETH to `recipient` on PulseChain.
/// unlock(..., ref): unlocker or owner pays ETH out after PETH was burned on PulseChain; `ref` is unique.
/// unlock(to, amount): owner only, for manual payouts (no dedup).
/// dailyLimit: applies only to the non-owner unlocker. 0 (default) = relayer blocked until owner calls setDailyLimit.
/// No constructor arguments: owner = deployer, unlocker = deployer.
contract ETHVault2 {
    address public owner;
    address public pendingOwner;
    address public unlocker;       // may call unlock(..., ref); defaults to owner

    uint256 public dailyLimit;     // 0 = relayer blocked until owner sets a limit (wei)
    uint256 public windowStart;    // start of the current 24h window
    uint256 public usedInWindow;   // unlocked by the relayer in the current window

    mapping(bytes32 => bool) public usedRef; // processed burn-tx hashes (optional dedup)

    uint256 private _status = 1;   // reentrancy guard

    event Locked(address indexed sender, address indexed recipient, uint256 amount);
    event Unlocked(address indexed to, uint256 amount, bytes32 indexed ref);
    event Funded(address indexed from, uint256 amount);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event UnlockerChanged(address indexed previousUnlocker, address indexed newUnlocker);
    event DailyLimitChanged(uint256 previousLimit, uint256 newLimit);

    modifier onlyOwner() { require(msg.sender == owner, "Not owner"); _; }
    modifier nonReentrant() {
        require(_status == 1, "Reentrant");
        _status = 2;
        _;
        _status = 1;
    }

    constructor() {
        owner = msg.sender;
        unlocker = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
        emit UnlockerChanged(address(0), msg.sender);
    }

    // --- admin ---
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Zero address");
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "Not pending owner");
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }

    function setUnlocker(address newUnlocker) external onlyOwner {
        require(newUnlocker != address(0), "Zero address");
        emit UnlockerChanged(unlocker, newUnlocker);
        unlocker = newUnlocker;
    }

    /// Set the 24h cap for the non-owner unlocker, in wei. 0 blocks the relayer.
    function setDailyLimit(uint256 newLimit) external onlyOwner {
        emit DailyLimitChanged(dailyLimit, newLimit);
        dailyLimit = newLimit;
    }

    // --- bridge: Base -> PulseChain ---
    /// Lock ETH; PETH is minted to the same address on PulseChain.
    function lock() external payable {
        _lock(msg.sender);
    }

    /// Lock ETH; PETH is minted to `recipient` on PulseChain.
    function lockTo(address recipient) external payable {
        _lock(recipient);
    }

    function _lock(address recipient) internal {
        require(msg.value > 0, "Amount = 0");
        require(recipient != address(0), "Zero address");
        emit Locked(msg.sender, recipient, msg.value);
    }

    // --- bridge: PulseChain -> Base ---
    /// Owner-only payout, no dedup. Use for manual / migration; for a real burn use unlock(to, amount, ref).
    function unlock(address to, uint256 amount) external onlyOwner nonReentrant {
        _unlock(to, amount, bytes32(0));
    }

    /// Pay out ETH for a PulseChain burn. `ref` (e.g. burn tx hash) can be used only once, including by the owner.
    /// The unlocker (relayer) must use this function. Relayer volume is capped by dailyLimit; the owner is exempt.
    function unlock(address to, uint256 amount, bytes32 ref) external nonReentrant {
        require(msg.sender == unlocker || msg.sender == owner, "Not unlocker");
        require(ref != bytes32(0), "Ref = 0");
        require(!usedRef[ref], "Ref used");
        _consumeLimit(amount);
        usedRef[ref] = true;
        _unlock(to, amount, ref);
    }

    function _unlock(address to, uint256 amount, bytes32 ref) internal {
        require(to != address(0), "Zero address");
        require(amount > 0, "Amount = 0");
        require(address(this).balance >= amount, "Insufficient balance");
        emit Unlocked(to, amount, ref);
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "Transfer failed");
    }

    /// Consume `amount` against the relayer's 24h cap. Owner is exempt. Reverts if dailyLimit is 0.
    function _consumeLimit(uint256 amount) internal {
        if (msg.sender == owner) return;
        require(dailyLimit != 0, "Relayer limit not set");
        if (windowStart == 0 || block.timestamp >= windowStart + 1 days) {
            windowStart = block.timestamp;
            usedInWindow = 0;
        }
        require(usedInWindow + amount <= dailyLimit, "Daily limit exceeded");
        usedInWindow += amount;
    }

    /// Plain ETH top-ups are accepted (they do NOT mint anything on PulseChain).
    receive() external payable {
        emit Funded(msg.sender, msg.value);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Min {
    function balanceOf(address) external view returns (uint256);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

/// @title BridgeVault2 (PulseChain) - holds SK and backs WrappedSK2 (wSK) on Base 1:1.
/// lock()/lockTo(): anyone deposits SK (needs prior approve); relayer mints wSK to `recipient` on Base.
/// unlock(..., ref): unlocker or owner releases SK after wSK was burned on Base; `ref` is unique.
/// unlock(to, amount): owner only, for manual payouts (no dedup).
/// dailyLimit: applies only to the non-owner unlocker. 0 (default) = relayer blocked until owner calls setDailyLimit.
/// No constructor arguments: owner = deployer, unlocker = deployer; SK token is hardcoded.
contract BridgeVault2 {
    IERC20Min public constant SK = IERC20Min(0x7100F675C3F28766Ac05AB4c8C58EB9F676f5C44);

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

    /// Set the 24h cap for the non-owner unlocker, in wei (18 decimals, same as SK). 0 blocks the relayer.
    function setDailyLimit(uint256 newLimit) external onlyOwner {
        emit DailyLimitChanged(dailyLimit, newLimit);
        dailyLimit = newLimit;
    }

    // --- bridge: PulseChain -> Base ---
    /// Lock SK; wSK is minted to the same address on Base. Requires SK.approve(vault, amount) first.
    function lock(uint256 amount) external nonReentrant {
        _lock(msg.sender, amount);
    }

    /// Lock SK; wSK is minted to `recipient` on Base.
    function lockTo(address recipient, uint256 amount) external nonReentrant {
        _lock(recipient, amount);
    }

    function _lock(address recipient, uint256 amount) internal {
        require(amount > 0, "Amount = 0");
        require(recipient != address(0), "Zero address");
        uint256 before = SK.balanceOf(address(this));
        require(SK.transferFrom(msg.sender, address(this), amount), "Transfer failed");
        require(SK.balanceOf(address(this)) - before == amount, "Fee-on-transfer not supported");
        emit Locked(msg.sender, recipient, amount);
    }

    // --- bridge: Base -> PulseChain ---
    /// Owner-only release, no dedup. Use for manual / migration; for a real burn use unlock(to, amount, ref).
    function unlock(address to, uint256 amount) external onlyOwner nonReentrant {
        _unlock(to, amount, bytes32(0));
    }

    /// Release SK for a Base burn. `ref` (e.g. burn tx hash) can be used only once, including by the owner.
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
        emit Unlocked(to, amount, ref);
        require(SK.transfer(to, amount), "Transfer failed");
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
}

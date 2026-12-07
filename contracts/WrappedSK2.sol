// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title WrappedSK2 (Base) - wSK token backed 1:1 by SK in BridgeVault2 on PulseChain.
/// mint(to, amount, ref): minter (relayer) or owner; `ref` (PulseChain lock tx hash) can be used only once.
/// mint(to, amount): owner only, for manual / migration mints (no dedup).
/// dailyLimit: applies only to the non-owner minter. 0 (default) = relayer blocked until owner calls setDailyLimit.
contract WrappedSK2 {
    string public constant name = "Wrapped SK";
    string public constant symbol = "wSK";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(bytes32 => bool) public usedRef; // processed PulseChain lock-tx hashes (mint dedup)

    address public owner;
    address public pendingOwner;
    address public minter;         // relayer that mints after SK is locked on PulseChain

    uint256 public dailyLimit;     // 0 = relayer blocked until owner sets a limit (wei)
    uint256 public windowStart;    // start of the current 24h window
    uint256 public usedInWindow;   // minted by the relayer in the current window

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event MinterChanged(address indexed previousMinter, address indexed newMinter);
    event DailyLimitChanged(uint256 previousLimit, uint256 newLimit);
    event BridgeBurn(address indexed from, address indexed plsRecipient, uint256 amount);

    modifier onlyOwner() { require(msg.sender == owner, "Not owner"); _; }

    constructor(address _minter) {
        owner = msg.sender;
        minter = _minter;
        emit OwnershipTransferred(address(0), msg.sender);
        emit MinterChanged(address(0), _minter);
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

    function setMinter(address newMinter) external onlyOwner {
        emit MinterChanged(minter, newMinter);
        minter = newMinter;
    }

    /// Set the 24h cap for the non-owner minter, in wei. 0 blocks the relayer.
    function setDailyLimit(uint256 newLimit) external onlyOwner {
        emit DailyLimitChanged(dailyLimit, newLimit);
        dailyLimit = newLimit;
    }

    // --- bridge ---
    /// Owner-only mint, no dedup. Use for migration; for a real PulseChain lock use mint(to, amount, ref).
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// Mint after a PulseChain lock. `ref` (e.g. lock tx hash) can be used only once, including by the owner.
    /// The minter (relayer) must use this function. Relayer volume is capped by dailyLimit; the owner is exempt.
    function mint(address to, uint256 amount, bytes32 ref) external {
        require(msg.sender == minter || msg.sender == owner, "Not minter");
        require(ref != bytes32(0), "Ref = 0");
        require(!usedRef[ref], "Ref used");
        _consumeLimit(amount);
        usedRef[ref] = true;
        _mint(to, amount);
    }

    function _mint(address to, uint256 amount) internal {
        require(to != address(0), "Zero address");
        require(amount > 0, "Amount = 0");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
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

    function burn(uint256 amount) external { _burn(msg.sender, amount, msg.sender); }
    function burnToPulse(uint256 amount, address plsRecipient) external { _burn(msg.sender, amount, plsRecipient); }
    function _burn(address from, uint256 amount, address recipient) internal {
        require(balanceOf[from] >= amount, "Insufficient balance");
        balanceOf[from] -= amount;
        totalSupply -= amount;
        emit Transfer(from, address(0), amount);
        emit BridgeBurn(from, recipient, amount);
    }

    // --- ERC20 ---
    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount); return true;
    }
    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        require(a >= amount, "Allowance exceeded");
        if (a != type(uint256).max) allowance[from][msg.sender] = a - amount;
        _transfer(from, to, amount);
        return true;
    }
    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "Zero address");
        require(balanceOf[from] >= amount, "Insufficient balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

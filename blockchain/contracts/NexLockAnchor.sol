// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title NexLockAnchor
/// @notice Append-only log of Merkle roots that commit to every NexLock user's
///         vault commitment and audit-log head at a point in time ("epoch").
/// @dev Clients read this contract directly from their own RPC endpoint, never
///      through the NexLock server, so the server cannot lie about what was anchored.
///      Roots can only be appended: an epoch can never be overwritten, and there is
///      no owner, upgrade or admin function that could rewrite history.
contract NexLockAnchor {
    /// @notice The only address allowed to append roots (the NexLock server's anchor key).
    address public immutable anchorer;

    /// @notice Number of the most recently anchored epoch (0 = none yet).
    uint256 public latestEpoch;

    /// @notice Merkle root anchored for each epoch.
    mapping(uint256 => bytes32) public roots;

    /// @notice Block timestamp at which each epoch was anchored.
    mapping(uint256 => uint256) public anchoredAt;

    event Anchored(uint256 indexed epoch, bytes32 root, uint256 timestamp);

    error NotAnchorer();
    error NonSequentialEpoch(uint256 expected, uint256 given);
    error EmptyRoot();

    constructor(address anchorer_) {
        anchorer = anchorer_;
    }

    /// @notice Append the root for the next epoch.
    /// @param epoch Must equal latestEpoch + 1.
    /// @param root  Global Merkle root for this epoch (non-zero).
    function anchor(uint256 epoch, bytes32 root) external {
        if (msg.sender != anchorer) revert NotAnchorer();
        if (epoch != latestEpoch + 1) revert NonSequentialEpoch(latestEpoch + 1, epoch);
        if (root == bytes32(0)) revert EmptyRoot();

        roots[epoch] = root;
        anchoredAt[epoch] = block.timestamp;
        latestEpoch = epoch;

        emit Anchored(epoch, root, block.timestamp);
    }
}

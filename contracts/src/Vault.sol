// SPDX-License-Identifier: BUSL-1.1
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {PredicateClient} from "@predicate/contracts/src/mixins/PredicateClient.sol";
import {Attestation} from "@predicate/contracts/src/interfaces/IPredicateRegistry.sol";

contract Vault is PredicateClient, Ownable {
    mapping(address => uint256) public balances;

    constructor(
        address _owner,
        address _registry,
        string memory _policyID
    ) Ownable(_owner) {
        _initPredicateClient(_registry, _policyID);
    }

    function deposit(
        bytes32 _recipient,
        Attestation calldata _attestation
    ) external payable {
        bytes memory encoded = abi.encodeWithSignature(
            "deposit(bytes32)",
            _recipient
        );
        require(
            _authorizeTransaction(_attestation, encoded, msg.sender, msg.value),
            "Unauthorized"
        );
        balances[msg.sender] += msg.value;
    }

    function setPolicyID(string memory _policyID) external onlyOwner {
        _setPolicyID(_policyID);
    }

    function setRegistry(address _registry) external onlyOwner {
        _setRegistry(_registry);
    }
}

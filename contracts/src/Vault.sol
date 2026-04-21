// SPDX-License-Identifier: BUSL-1.1
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {BasicPredicateClient} from "@predicate/contracts/src/mixins/BasicPredicateClient.sol";
import {Attestation} from "@predicate/contracts/src/interfaces/IPredicateRegistry.sol";

contract Vault is BasicPredicateClient, Ownable {
    mapping(address => uint256) public balances;

    constructor(
        address _owner,
        address _registry,
        string memory _policyID
    ) Ownable(_owner) {
        _initPredicateClient(_registry, _policyID);
    }

    function deposit(Attestation calldata _attestation) external payable {
        require(_authorizeTransaction(_attestation, msg.sender), "Unauthorized");
        balances[msg.sender] += msg.value;
    }

    function setPolicyID(string memory _policyID) external onlyOwner {
        _setPolicyID(_policyID);
    }

    function setRegistry(address _registry) external onlyOwner {
        _setRegistry(_registry);
    }
}

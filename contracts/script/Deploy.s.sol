// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {Vault} from "../src/Vault.sol";

contract Deploy is Script {
    address constant REGISTRY = 0xe15a8Ca5BD8464283818088c1760d8f23B6a216E;

    function run() external returns (Vault vault) {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        string memory policyId = vm.envString("PREDICATE_VERIFICATION_HASH");

        console.log("Deployer:", deployer);
        console.log("Registry:", REGISTRY);
        console.log("Policy ID:", policyId);

        vm.startBroadcast(pk);
        vault = new Vault(deployer, REGISTRY, policyId);
        vm.stopBroadcast();

        console.log("Vault deployed at:", address(vault));
    }
}

// Deploys NexLockAnchor and records the address for the backend and frontend.
// The anchorer (the only key allowed to append roots) defaults to the deployer;
// set ANCHORER_ADDRESS to use a separate server key.
const fs = require('fs');
const path = require('path');
const hre = require('hardhat');

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const anchorer = process.env.ANCHORER_ADDRESS || deployer.address;

  const Anchor = await hre.ethers.getContractFactory('NexLockAnchor');
  const contract = await Anchor.deploy(anchorer);
  await contract.waitForDeployment();

  const address = await contract.getAddress();
  const { chainId } = await hre.ethers.provider.getNetwork();

  const record = {
    network: hre.network.name,
    chainId: Number(chainId),
    address,
    anchorer,
    deployedAt: new Date().toISOString(),
  };
  const outFile = path.join(__dirname, '..', 'deployments', `${hre.network.name}.json`);
  fs.writeFileSync(outFile, JSON.stringify(record, null, 2) + '\n');

  console.log(`NexLockAnchor deployed to ${address} on ${hre.network.name} (chain ${chainId})`);
  console.log(`Anchorer: ${anchorer}`);
  console.log('\nSet in backend/.env:');
  console.log(`  ANCHOR_CONTRACT_ADDRESS=${address}`);
  console.log('Set in frontend/.env:');
  console.log(`  VITE_ANCHOR_CONTRACT_ADDRESS=${address}`);
  console.log(`  VITE_ANCHOR_CHAIN_ID=${chainId}`);
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});

const { expect } = require('chai');
const { ethers } = require('hardhat');

const root = (n) => ethers.zeroPadValue(ethers.toBeHex(n), 32);

describe('NexLockAnchor', () => {
  let contract, anchorer, attacker;

  beforeEach(async () => {
    [anchorer, attacker] = await ethers.getSigners();
    contract = await (await ethers.getContractFactory('NexLockAnchor')).deploy(anchorer.address);
  });

  it('appends sequential epochs and records roots', async () => {
    await expect(contract.anchor(1, root(0xaa))).to.emit(contract, 'Anchored');
    await contract.anchor(2, root(0xbb));
    expect(await contract.latestEpoch()).to.equal(2n);
    expect(await contract.roots(1)).to.equal(root(0xaa));
    expect(await contract.roots(2)).to.equal(root(0xbb));
    expect(await contract.anchoredAt(2)).to.be.greaterThan(0n);
  });

  it('rejects anyone but the anchorer', async () => {
    await expect(contract.connect(attacker).anchor(1, root(1))).to.be.revertedWithCustomError(contract, 'NotAnchorer');
  });

  it('never lets an epoch be overwritten or skipped', async () => {
    await contract.anchor(1, root(1));
    await expect(contract.anchor(1, root(2)))
      .to.be.revertedWithCustomError(contract, 'NonSequentialEpoch')
      .withArgs(2, 1);
    await expect(contract.anchor(3, root(3)))
      .to.be.revertedWithCustomError(contract, 'NonSequentialEpoch')
      .withArgs(2, 3);
    expect(await contract.roots(1)).to.equal(root(1));
  });

  it('rejects an empty root', async () => {
    await expect(contract.anchor(1, ethers.ZeroHash)).to.be.revertedWithCustomError(contract, 'EmptyRoot');
  });
});

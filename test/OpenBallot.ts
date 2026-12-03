import assert from "node:assert/strict";
import { ethers, network } from "hardhat";

describe("OpenBallot", () => {
  it("emits options and records only one vote per wallet", async () => {
    const [creator, voter] = await ethers.getSigners();
    const ballot = await ethers.deployContract("OpenBallot");
    const receipt = await (await ballot.createPoll("Which project?", ["A", "B"], 600)).wait();
    const event = ballot.interface.parseLog(receipt!.logs[0]);
    assert.equal(event?.name, "PollCreated");
    assert.equal(event?.args.pollId, 1n);
    assert.equal(event?.args.creator, creator.address);
    assert.deepEqual(Array.from(event!.args.options), ["A", "B"]);

    const voterBallot = await ethers.getContractAt("OpenBallot", await ballot.getAddress(), voter);
    const voteReceipt = await (await voterBallot.vote(1, 1)).wait();
    const vote = ballot.interface.parseLog(voteReceipt!.logs[0]);
    assert.equal(vote?.name, "VoteCast");
    assert.equal(vote?.args.voter, voter.address);
    assert.equal(await ballot.voteCount(1, 1), 1n);
    assert.equal(await ballot.hasVoted(1, voter.address), true);
    await assert.rejects(voterBallot.vote(1, 0), /AlreadyVoted/);
    await (await ballot.vote(1, 0)).wait();
    assert.equal(await ballot.voteCount(1, 0), 1n);
  });

  it("rejects invalid input and votes after the deadline", async () => {
    const ballot = await ethers.deployContract("OpenBallot");
    await assert.rejects(ballot.createPoll("", ["A", "B"], 300), /InvalidQuestion/);
    await assert.rejects(ballot.createPoll("Pick one", ["A", "A"], 300), /InvalidOptions/);
    await assert.rejects(ballot.createPoll("Pick one", ["A", "B"], 299), /InvalidDuration/);
    await assert.rejects(ballot.vote(1, 0), /UnknownPoll/);
    await (await ballot.createPoll("Pick one", ["A", "B"], 300)).wait();
    await assert.rejects(ballot.vote(1, 2), /InvalidChoice/);
    await network.provider.send("evm_increaseTime", [300]);
    await network.provider.send("evm_mine");
    await assert.rejects(ballot.vote(1, 0), /PollClosed/);
  });
});

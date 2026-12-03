import { readFile } from "node:fs/promises";
import { ethers, network } from "hardhat";
import type { ContractTransactionResponse } from "ethers";
import { ballotAbi, type Deployment } from "../shared/ballot";

async function main() {
  if (network.name !== "localhost") throw new Error("The starter polls are for the local chain.");
  const deployment: Deployment = JSON.parse(await readFile("deployments/localhost.json", "utf8"));
  const [owner, voter] = await ethers.getSigners();
  const ballot = new ethers.Contract(deployment.address, ballotAbi, owner);
  const transaction: ContractTransactionResponse = await ballot.createPoll("What should we build at the next campus hack night?", [
    "Campus event finder", "Study group matcher", "Reusable cup tracker",
  ], 7 * 86400);
  const poll = await transaction.wait();
  const created = poll?.logs.map((log) => ballot.interface.parseLog(log))
    .find((event) => event?.name === "PollCreated");
  if (!created) throw new Error("Missing seed poll event.");
  const voterBallot = new ethers.Contract(deployment.address, ballotAbi, voter);
  await (await voterBallot.vote(created.args.pollId, 1)).wait();
  await (await ballot.createPoll("Which time works best for the blockchain demo?", [
    "Thursday afternoon", "Friday morning",
  ], 3 * 86400)).wait();
  console.log("Created two local polls and cast one sample vote.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

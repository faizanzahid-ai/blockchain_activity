import { mkdir, writeFile } from "node:fs/promises";
import { ethers, network } from "hardhat";
import type { Deployment } from "../shared/ballot";

async function main() {
  if (network.name === "sepolia" && (!process.env.SEPOLIA_RPC_URL || !process.env.DEPLOYER_PRIVATE_KEY)) {
    throw new Error("Set SEPOLIA_RPC_URL and DEPLOYER_PRIVATE_KEY in .env.");
  }
  const contract = await ethers.deployContract("OpenBallot");
  const receipt = await contract.deploymentTransaction()?.wait();
  if (!receipt) throw new Error("Missing deployment receipt.");
  const deployment: Deployment = {
    address: await contract.getAddress(),
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    block: receipt.blockNumber,
    transaction: receipt.hash,
  };
  await mkdir("deployments", { recursive: true });
  await writeFile("deployments/" + network.name + ".json", JSON.stringify(deployment, null, 2) + "\n");
  console.log(deployment);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

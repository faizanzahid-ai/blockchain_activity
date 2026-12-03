import { Interface, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { ballotAbi, type Deployment } from "../shared/ballot";

export const deploymentKey = (deployment: Deployment) =>
  [deployment.chainId, deployment.address.toLowerCase(), deployment.transaction].join(":");

export async function syncBatch(pool: Pool, provider: JsonRpcProvider, deployment: Deployment) {
  const key = deploymentKey(deployment);
  const contract = new Interface(ballotAbi);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO ballot_cursor (deployment, next_block) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [key, deployment.block],
    );
    const { rows: [cursor] } = await client.query<{ next_block: string; last_hash: string | null }>(
      "SELECT next_block, last_hash FROM ballot_cursor WHERE deployment = $1 FOR UPDATE", [key],
    );
    const start = Number(cursor.next_block);
    if (cursor.last_hash) {
      const previous = await provider.getBlock(start - 1);
      if (previous?.hash !== cursor.last_hash) {
        await client.query("DELETE FROM ballot_polls WHERE deployment = $1", [key]);
        await client.query(
          "UPDATE ballot_cursor SET next_block = $2, last_hash = NULL WHERE deployment = $1",
          [key, deployment.block],
        );
        await client.query("COMMIT");
        return true;
      }
    }
    const head = await provider.getBlockNumber();
    const safeHead = head - (deployment.chainId === 11155111 ? 1 : 0);
    if (start > safeHead) {
      await client.query("COMMIT");
      return false;
    }
    const end = Math.min(start + 499, safeHead);
    const anchor = await provider.getBlock(end);
    if (!anchor?.hash) throw new Error("Index range has no block hash.");
    const logs = await provider.getLogs({
      address: deployment.address, fromBlock: start, toBlock: end,
      topics: [[contract.getEvent("PollCreated")!.topicHash, contract.getEvent("VoteCast")!.topicHash]],
    });
    logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
    for (const log of logs) {
      const event = contract.parseLog(log);
      if (event?.name === "PollCreated") {
        const [id, creator, question, options, closesAt] = event.args;
        await client.query(
          "INSERT INTO ballot_polls (deployment,poll_id,creator,question,options,closes_at,tx_hash) " +
          "VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
          [key, String(id), creator, question, Array.from(options), String(closesAt), log.transactionHash],
        );
      } else if (event?.name === "VoteCast") {
        const [id, voter, option] = event.args;
        await client.query(
          "INSERT INTO ballot_votes (deployment,poll_id,voter,option_index,tx_hash,log_index,block_number) " +
          "VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
          [key, String(id), voter, Number(option), log.transactionHash, log.index, log.blockNumber],
        );
      }
    }
    if ((await provider.getBlock(end))?.hash !== anchor.hash) throw new Error("Chain changed during indexing.");
    await client.query(
      "UPDATE ballot_cursor SET next_block = $2, last_hash = $3 WHERE deployment = $1",
      [key, end + 1, anchor.hash],
    );
    await client.query("COMMIT");
    return end < safeHead;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

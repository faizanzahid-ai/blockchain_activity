import "dotenv/config";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import { JsonRpcProvider } from "ethers";
import { Pool } from "pg";
import type { Deployment, Poll, Vote } from "../shared/ballot";
import { deploymentKey, syncBatch } from "./indexer";

async function main() {
  const chain = process.env.CHAIN || "localhost";
  if (chain !== "localhost" && chain !== "sepolia") throw new Error("CHAIN must be localhost or sepolia.");
  const rpc = chain === "localhost" ? "http://127.0.0.1:8545" : process.env.SEPOLIA_RPC_URL;
  if (!rpc || !process.env.DATABASE_URL) throw new Error("Configure the RPC and DATABASE_URL in .env.");
  const deployment: Deployment = JSON.parse(await readFile("deployments/" + chain + ".json", "utf8"));
  const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
  const expectedChainId = chain === "localhost" ? 31337 : 11155111;
  const receipt = await provider.getTransactionReceipt(deployment.transaction);
  if (deployment.chainId !== expectedChainId || Number((await provider.getNetwork()).chainId) !== expectedChainId ||
      !receipt || receipt.status !== 1 || receipt.blockNumber !== deployment.block ||
      receipt.contractAddress?.toLowerCase() !== deployment.address.toLowerCase() ||
      await provider.getCode(deployment.address) === "0x") {
    throw new Error("Deployment does not match the configured chain. Run deploy and check .env.");
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000, allowExitOnIdle: true,
  });
  pool.on("error", (error) => console.error("PostgreSQL connection error:", error.message));
  await pool.query(await readFile("server/schema.sql", "utf8"));
  const key = deploymentKey(deployment);
  let syncError = false;
  let running = true;
  async function index() {
    while (running) {
      try {
        const catchingUp = await syncBatch(pool, provider, deployment);
        syncError = false;
        if (catchingUp) continue;
      } catch (error) {
        syncError = true;
        console.error("Event indexing failed:", error instanceof Error ? error.message : "Unknown error");
      }
      if (running) await delay(3000);
    }
  }

  const app = express();
  app.disable("x-powered-by");
  app.get("/api/board", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    const snapshot = await pool.query<{ polls: Omit<Poll, "tally">[]; votes: Vote[]; totals: Array<{
      pollId: string; option: number; count: number;
    }>; indexedBlock: number | null }>(`
      SELECT
        COALESCE((SELECT json_agg(p ORDER BY p.id::numeric DESC) FROM (
          SELECT poll_id::text AS id, question, options, closes_at AS "closesAt", creator
          FROM ballot_polls WHERE deployment = $1
        ) p), '[]') AS polls,
        COALESCE((SELECT json_agg(to_jsonb(v) - 'block_number' ORDER BY v.block_number DESC, v."logIndex" DESC) FROM (
          SELECT v.poll_id::text AS "pollId", p.question, v.option_index AS option, v.voter,
            v.tx_hash AS "transaction", v.log_index AS "logIndex", v.block_number
          FROM ballot_votes v JOIN ballot_polls p USING (deployment, poll_id)
          WHERE v.deployment = $1 ORDER BY v.block_number DESC, v.log_index DESC LIMIT 20
        ) v), '[]') AS votes,
        COALESCE((SELECT json_agg(t) FROM (
          SELECT poll_id::text AS "pollId", option_index AS option, count(*) AS count
          FROM ballot_votes WHERE deployment = $1 GROUP BY poll_id, option_index
        ) t), '[]') AS totals,
        (SELECT next_block - 1 FROM ballot_cursor WHERE deployment = $1 AND last_hash IS NOT NULL) AS "indexedBlock"
    `, [key]);
    const data = snapshot.rows[0];
    const polls = new Map(data.polls.map((poll) => [poll.id, { ...poll, tally: poll.options.map(() => 0) }]));
    for (const total of data.totals) {
      const poll = polls.get(total.pollId);
      if (poll) poll.tally[total.option] = total.count;
    }
    res.json({ deployment, polls: [...polls.values()], votes: data.votes,
      indexedBlock: data.indexedBlock === null ? null : Number(data.indexedBlock), syncError });
  });
  app.get("/api/transactions/:hash", async (req, res) => {
    const hash = req.params.hash.toLowerCase();
    if (!/^0x[\da-f]{64}$/.test(hash)) {
      res.status(400).json({ error: "Invalid transaction hash." });
      return;
    }
    res.set("Cache-Control", "no-store");
    const { rows: [{ indexed }] } = await pool.query<{ indexed: boolean }>(`
      SELECT EXISTS (SELECT 1 FROM ballot_polls WHERE deployment = $1 AND tx_hash = $2
        UNION ALL SELECT 1 FROM ballot_votes WHERE deployment = $1 AND tx_hash = $2) AS indexed
    `, [key, hash]);
    res.json({ indexed });
  });
  app.use("/api", (_req, res) => { res.status(404).json({ error: "Endpoint not found." }); });
  const dist = resolve("web/dist");
  if (existsSync(dist)) app.use(express.static(dist));
  const port = Number(process.env.PORT || "3001");
  const server = app.listen(port, "127.0.0.1", () => console.log("OpenBallot API on http://127.0.0.1:" + port));
  const task = index();
  function stop() {
    running = false;
    server.close();
    provider.destroy();
    void task.finally(() => pool.end());
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

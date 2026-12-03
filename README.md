# OpenBallot

OpenBallot is a voting DApp for quick community decisions. A wallet can publish a question with two to six options, set a closing time, and vote once per poll. Anyone can view the indexed results. Votes and wallet addresses are public, and the one-vote limit applies to each wallet address.

The Solidity contract enforces deadlines and counts votes. MetaMask signs transactions from the React app. The TypeScript indexer scans contract events, stores them in PostgreSQL and publishes results through Express. The database is a read model that can be rebuilt from the deployment block.

## Run locally on Windows

Install Node.js 22.12+ (22.x) or 24.x, Docker Desktop and MetaMask. Start Docker Desktop before running Docker Compose. If you already have PostgreSQL, create an empty database and set its connection string in `.env` instead of using Compose.

From the project root in PowerShell:

```powershell
npm install
Copy-Item .env.example .env
docker compose up -d db
npm test
```

Keep the local chain running in a separate terminal:

```powershell
npm run chain
```

Deploy the contract, optionally populate the board, then start the API in a second terminal:

```powershell
npm run deploy:local
npm run seed:local
npm run api
```

Start the UI in a third terminal:

```powershell
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Use **Connect wallet**, then **Switch network** if necessary. The app can add Hardhat Local (chain ID 31337) to MetaMask. For transactions, import a funded account from the local Hardhat terminal into a separate development wallet. Those keys are public test fixtures. Keep them off public networks.

The local chain is in memory. After restarting it, rerun the local deployment and restart the API so it reads the current deployment file. Run the seed command once per fresh deployment if you want sample polls.

## Deploy and demo on Sepolia

1. Use a dedicated practice wallet funded with Sepolia test ETH. Set `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` in your local `.env`. Keep that file private and untracked.
2. Run `npm run deploy:sepolia`. It writes the address, transaction hash and starting block to `deployments/sepolia.json`.
3. Set `CHAIN=sepolia` in `.env`. Start PostgreSQL and run `npm run api` and `npm run dev` in separate terminals.
4. Enable test networks in MetaMask and select Sepolia (chain ID 11155111). Connect your funded practice wallet. Publish a poll, cast a vote and wait for the indexed result. Each transaction status includes a Sepolia block explorer link.

The indexer waits one extra block on Sepolia. It records each batch and its checkpoint in one database transaction, resumes from that checkpoint after a restart, and replays from the deployment block if the saved block hash changes. Recent activity keeps the 20 latest votes on screen.

To run the production build locally, run `npm run build`, then `npm run api` and open [http://localhost:3001](http://localhost:3001). Express serves the compiled React bundle and API from the same origin.

## Team members

- Faizan Zahid — i220533
- Abdur Rehman — i232082

## What to verify for the assignment

- `npm test` exercises poll creation, events, tallying, duplicate votes, invalid input and deadlines.
- In the browser, create a poll and cast a vote. Check that the transaction changes from **Confirmed on-chain** to **Transaction confirmed and indexed** and appears in Recent activity.
- Stop the API, submit a valid transaction directly through the contract or another running browser/API setup, then restart the API. Check that the missed event appears once.
- Record a 3–5 minute demo showing the contract deployment on Sepolia, MetaMask confirmation, the explorer transaction and the updated results. Explain how events move into PostgreSQL.
- Before turning in, add your public GitHub repository link, demo video link, Sepolia contract address and the names and roll numbers of all team members. The course announcement lists additional README requirements in the [course brief](https://github.com/TahaNaqv/blockchain-dapp-lab/blob/main/ASSIGNMENT.md).

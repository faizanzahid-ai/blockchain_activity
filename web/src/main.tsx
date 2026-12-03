import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { isError, type Contract, type ContractTransactionResponse } from "ethers";
import type { Deployment, Poll, Vote } from "../../shared/ballot";
import { errorMessage, getBallot, switchChain, walletProvider } from "./wallet";
import "./styles.css";

interface Board {
  deployment: Deployment;
  polls: Poll[];
  votes: Vote[];
  indexedBlock: number | null;
  syncError: boolean;
}

const short = (value: string) => value.slice(0, 6) + "…" + value.slice(-4);
const explorer = "https://sepolia.etherscan.io/tx/";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const durationOptions = [[300, "5 minutes"], [3600, "1 hour"], [86400, "1 day"], [604800, "7 days"]] as const;

async function request<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("The board API is unavailable.");
  return response.json() as Promise<T>;
}

function App() {
  const [board, setBoard] = useState<Board>();
  const [apiError, setApiError] = useState(false);
  const [wallet, setWallet] = useState<{ address: string; chainId: number }>();
  const [walletBusy, setWalletBusy] = useState(false);
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [txHash, setTxHash] = useState("");
  const [waitingIndex, setWaitingIndex] = useState<string>();
  const [voted, setVoted] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");
  const [now, setNow] = useState(Date.now() / 1000);
  const dialog = useRef<HTMLDialogElement>(null);
  const refreshing = useRef(false);
  const ready = !!wallet && wallet.chainId === board?.deployment.chainId;
  const isSepolia = board?.deployment.chainId === 11155111;
  const networkName = board ? (isSepolia ? "Sepolia" : "Hardhat Local") : "Network offline";

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const snapshot = await request<Board>("/api/board");
      setBoard(snapshot);
      setApiError(false);
    } catch {
      setApiError(true);
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => {
      void refresh();
      setNow(Date.now() / 1000);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const updateWallet = useCallback(async () => {
    try {
      const provider = walletProvider();
      const accounts: string[] = await provider.send("eth_accounts", []);
      const chainId = Number(await provider.send("eth_chainId", []));
      setWallet(accounts.length ? { address: accounts[0], chainId } : undefined);
    } catch {
      setWallet(undefined);
    }
  }, []);

  useEffect(() => {
    const injection = window.ethereum;
    void updateWallet();
    injection?.on("accountsChanged", updateWallet);
    injection?.on("chainChanged", updateWallet);
    injection?.on("disconnect", updateWallet);
    return () => {
      injection?.removeListener("accountsChanged", updateWallet);
      injection?.removeListener("chainChanged", updateWallet);
      injection?.removeListener("disconnect", updateWallet);
    };
  }, [updateWallet]);

  useEffect(() => {
    if (!waitingIndex) return;
    let active = true;
    async function check() {
      try {
        const result = await request<{ indexed: boolean }>("/api/transactions/" + waitingIndex);
        if (active && result.indexed) {
          setWaitingIndex(undefined);
          setStatus("Transaction confirmed and indexed.");
          void refresh();
        }
      } catch {
        // Keep the confirmation visible while the indexer is temporarily unavailable.
      }
    }
    void check();
    const interval = window.setInterval(() => void check(), 4000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [refresh, waitingIndex]);

  async function connect() {
    setWalletBusy(true);
    setError("");
    try {
      if (wallet && board && !ready) {
        await switchChain(board.deployment);
      } else {
        await walletProvider().send("eth_requestAccounts", []);
      }
      await updateWallet();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setWalletBusy(false);
    }
  }

  async function send(action: (ballot: Contract) => Promise<ContractTransactionResponse>) {
    if (!board || !ready || working) return false;
    setWorking(true);
    setError("");
    setWaitingIndex(undefined);
    setTxHash("");
    setStatus("Review the transaction in MetaMask.");
    try {
      const tx = await action(await getBallot(board.deployment));
      setTxHash(tx.hash);
      setStatus("Transaction submitted. Waiting for confirmation.");
      let hash = tx.hash;
      try {
        const receipt = await tx.wait();
        if (receipt?.status !== 1) throw new Error("Transaction did not succeed.");
      } catch (failure) {
        if (!isError(failure, "TRANSACTION_REPLACED") || failure.cancelled || failure.receipt.status !== 1) throw failure;
        hash = failure.replacement.hash;
        setTxHash(hash);
      }
      setStatus("Confirmed on-chain. Waiting for the board to update.");
      setWaitingIndex(hash);
      return true;
    } catch (failure) {
      setStatus("");
      setError(errorMessage(failure));
      return false;
    } finally {
      setWorking(false);
    }
  }

  const polls = board?.polls ?? [];
  const openCount = polls.filter((poll) => poll.closesAt > now).length;
  const shown = polls.filter((poll) => filter === "all" || (filter === "open") === (poll.closesAt > now));

  return (
    <>
      <header className="bar">
        <div className="frame masthead">
          <a className="brand" href="/" aria-label="OpenBallot home"><span className="mark" aria-hidden="true">✓</span>OpenBallot</a>
          <div className="wallet">
            <span className="network"><span className={board && !apiError ? "dot active" : "dot"} />{networkName}</span>
            <button className="outline" onClick={() => void connect()} disabled={walletBusy || (ready && !!wallet)}>
              {walletBusy ? "Opening wallet…" : ready && wallet ? short(wallet.address) : wallet && board ? "Switch network" : "Connect wallet"}
            </button>
          </div>
        </div>
      </header>
      <main className="frame">
        <section className="hero">
          <div>
            <h1>Community polls</h1>
            <p>Create a poll, cast a vote and follow the results on Ethereum.</p>
          </div>
          <button className="primary" disabled={!ready || working} onClick={() => dialog.current?.showModal()}>＋ Create poll</button>
        </section>
        {(error || status) && (
          <div className="notice" role={error ? "alert" : "status"}>
            <span>{error || status}</span>
            {txHash && (isSepolia
              ? <a href={explorer + txHash} target="_blank" rel="noreferrer">View transaction ↗</a>
              : <code title={txHash}>{short(txHash)}</code>)}
          </div>
        )}
        {apiError && <p className="notice" role="status">Board API unavailable. Retrying automatically.</p>}
        <div className="layout">
          <section aria-labelledby="poll-title">
            <div className="section-title">
              <h2 id="poll-title">Polls <span>{polls.length}</span></h2>
              <div className="filters" aria-label="Filter polls">
                {(["all", "open", "closed"] as const).map((item) =>
                  <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
              </div>
            </div>
            <div className="poll-list">
              {shown.map((poll) => (
                <PollCard key={poll.id} poll={poll} open={poll.closesAt > now} ready={ready} working={working}
                  voted={!!wallet && (voted.has(wallet.address.toLowerCase() + ":" + poll.id) ||
                    !!board?.votes.some((vote) => vote.pollId === poll.id && vote.voter.toLowerCase() === wallet.address.toLowerCase()))}
                  onVote={async (option) => {
                    if (!wallet) return;
                    const success = await send(async (ballot) => {
                      await ballot.vote.staticCall(BigInt(poll.id), option);
                      return ballot.vote(BigInt(poll.id), option);
                    });
                    if (success) setVoted((previous) => new Set(previous).add(wallet.address.toLowerCase() + ":" + poll.id));
                  }} />
              ))}
              {!shown.length && <div className="empty">
                {apiError && !board ? "Start the API and deploy a contract to open the board."
                  : !board ? "Loading the board…" : polls.length ? "No polls match this filter."
                    : "No polls yet. Connect a wallet to create the first one."}
              </div>}
            </div>
          </section>
          <aside aria-labelledby="activity-title">
            <div className="section-title"><h2 id="activity-title">Recent activity</h2></div>
            <div className="activity">
              {board?.votes.length ? <ol>{board.votes.map((vote) => (
                <li key={vote.transaction + ":" + vote.logIndex}>
                  <span className="activity-icon" aria-hidden="true">↗</span>
                  <div><strong>{short(vote.voter)} voted</strong><p>{vote.question}</p>
                    {isSepolia && <a href={explorer + vote.transaction} target="_blank" rel="noreferrer">View transaction ↗</a>}</div>
                </li>
              ))}</ol> : <p className="activity-empty">Indexed votes will appear here.</p>}
              <footer><span className={board?.indexedBlock != null && !board.syncError && !apiError ? "dot active" : "dot"} />
                {board?.syncError || apiError ? "Indexing unavailable" : board?.indexedBlock != null
                  ? "Indexed through block " + board.indexedBlock.toLocaleString() : "Waiting for indexed blocks"}
              </footer>
            </div>
          </aside>
        </div>
      </main>
      <footer className="frame page-footer"><span>OpenBallot</span><span>{openCount} open · {polls.length - openCount} closed</span></footer>
      <CreatePoll dialog={dialog} working={working} onCreate={(question, options, duration) => send(async (ballot) => {
        await ballot.createPoll.staticCall(question, options, duration);
        return ballot.createPoll(question, options, duration);
      })} />
    </>
  );
}

function PollCard({ poll, open, ready, working, voted, onVote }: {
  poll: Poll; open: boolean; ready: boolean; working: boolean; voted: boolean; onVote: (option: number) => Promise<void>;
}) {
  const [selected, setSelected] = useState<number>();
  const votes = poll.tally.reduce((sum, count) => sum + count, 0);
  const selectable = open && !voted;
  return (
    <article className="poll-card">
      <div className="poll-meta"><span className={open ? "poll-state open" : "poll-state"}>{open ? "Open" : "Closed"}</span>
        <span>{open ? "Closes" : "Closed"} {dateFormat.format(poll.closesAt * 1000)}</span></div>
      <h3>{poll.question}</h3>
      <fieldset disabled={!selectable || working} className="options">
        <legend className="sr-only">Options for {poll.question}</legend>
        {poll.options.map((label, option) => {
          const count = poll.tally[option];
          const percent = votes ? Math.round(count / votes * 100) : 0;
          return (
            <label key={option} className={selectable && selected === option ? "choice selected" : "choice"}>
              <span className="fill" style={{ width: percent + "%" }} aria-hidden="true" />
              {selectable && <input type="radio" name={"poll-" + poll.id} checked={selected === option} onChange={() => setSelected(option)} />}
              <span className="label">{label}</span>
              <span className="tally" title={count + (count === 1 ? " vote" : " votes")}>{percent}%</span>
            </label>
          );
        })}
      </fieldset>
      <div className="poll-footer">
        <span>{votes} {votes === 1 ? "vote" : "votes"} · by {short(poll.creator)}</span>
        {selectable ? <button className="outline" disabled={!ready || selected === undefined || working}
          onClick={() => { if (selected !== undefined) void onVote(selected); }}>Cast vote</button>
          : voted && <span className="voted">✓ Voted</span>}
      </div>
    </article>
  );
}

function CreatePoll({ dialog, working, onCreate }: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  working: boolean;
  onCreate: (question: string, options: string[], duration: number) => Promise<boolean>;
}) {
  const [options, setOptions] = useState(["", ""]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const question = String(data.get("question")).trim();
    const labels = options.map((option) => option.trim());
    const length = (value: string) => new TextEncoder().encode(value).length;
    if (!question || length(question) > 160 || labels.some((label) => !label || length(label) > 64) ||
      new Set(labels.map((label) => label.toLowerCase())).size !== labels.length) {
      setError("Enter a question and unique options within the 160-byte and 64-byte limits.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      if (await onCreate(question, labels, Number(data.get("duration")))) {
        form.reset();
        setOptions(["", ""]);
        dialog.current?.close();
      } else {
        setError("Poll creation did not complete. Close this form to see the transaction status.");
      }
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="create-title" onCancel={(event) => { if (submitting) event.preventDefault(); }}>
      <form onSubmit={(event) => void submit(event)}>
        <div className="dialog-heading"><h2 id="create-title">Create poll</h2>
          <button type="button" className="outline" disabled={submitting} onClick={() => dialog.current?.close()}>Close</button></div>
        <fieldset disabled={submitting || working}>
          <label className="field">Question<input name="question" required maxLength={160} /></label>
          {options.map((option, index) => <div className="option-field" key={index}>
            <label className="field">Option {index + 1}<input required maxLength={64} value={option}
              onChange={(event) => setOptions(options.map((value, i) => i === index ? event.target.value : value))} /></label>
            {options.length > 2 && <button className="outline" type="button" aria-label={"Remove option " + (index + 1)}
              onClick={() => setOptions(options.filter((_, i) => i !== index))}>Remove</button>}
          </div>)}
          {options.length < 6 && <button type="button" className="outline" onClick={() => setOptions([...options, ""])}>Add option</button>}
          <label className="field">Voting period<select name="duration" defaultValue={86400}>
            {durationOptions.map(([seconds, label]) => <option key={seconds} value={seconds}>{label}</option>)}
          </select></label>
          <button type="submit" className="primary">Publish poll</button>
        </fieldset>
        {submitting && <p role="status">Waiting for your wallet and transaction confirmation.</p>}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}

createRoot(document.getElementById("root")!).render(<App />);

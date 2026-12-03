import { BrowserProvider, Contract, Interface, isError, type Eip1193Provider } from "ethers";
import { ballotAbi, type Deployment } from "../../shared/ballot";

type Wallet = Eip1193Provider & {
  on(event: string, listener: () => void): void;
  removeListener(event: string, listener: () => void): void;
};

declare global {
  interface Window { ethereum?: Wallet }
}

export function walletProvider() {
  if (!window.ethereum) throw new Error("Install MetaMask to connect a wallet.");
  return new BrowserProvider(window.ethereum);
}

export async function switchChain(deployment: Deployment) {
  const provider = walletProvider();
  const chainId = "0x" + deployment.chainId.toString(16);
  try {
    await provider.send("wallet_switchEthereumChain", [{ chainId }]);
  } catch (error) {
    const code = (error as { info?: { error?: { code?: number } }; code?: number }).info?.error?.code
      ?? (error as { code?: number }).code;
    if (code !== 4902 || deployment.chainId !== 31337) throw error;
    await provider.send("wallet_addEthereumChain", [{
      chainId, chainName: "Hardhat Local", rpcUrls: ["http://127.0.0.1:8545"],
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    }]);
    await provider.send("wallet_switchEthereumChain", [{ chainId }]);
  }
}

export async function getBallot(deployment: Deployment) {
  const provider = walletProvider();
  if (Number((await provider.getNetwork()).chainId) !== deployment.chainId) {
    throw new Error("Switch your wallet to the board’s network.");
  }
  return new Contract(deployment.address, ballotAbi, await provider.getSigner());
}

export function errorMessage(error: unknown) {
  if (isError(error, "ACTION_REJECTED")) return "Request declined in MetaMask.";
  if (isError(error, "INSUFFICIENT_FUNDS")) return "This wallet needs test ETH to cover gas.";
  if (isError(error, "CALL_EXCEPTION")) {
    // A static call may provide raw revert data before MetaMask opens.
    const reason = error.data && error.data.length >= 10
      ? new Interface(ballotAbi).parseError(error.data)?.name : undefined;
    if (reason === "AlreadyVoted") return "This wallet already voted in that poll.";
    if (reason === "PollClosed") return "Voting has closed for this poll.";
    return "The contract rejected this action. Check the poll status and your choices.";
  }
  return error instanceof Error ? error.message : "Something went wrong.";
}

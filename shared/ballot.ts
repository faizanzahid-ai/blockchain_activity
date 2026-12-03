export const ballotAbi = [
  "event PollCreated(uint256 indexed pollId, address indexed creator, string question, string[] options, uint64 closesAt)",
  "event VoteCast(uint256 indexed pollId, address indexed voter, uint8 option)",
  "function createPoll(string question, string[] options, uint64 duration) returns (uint256)",
  "function vote(uint256 pollId, uint8 option)",
  "function hasVoted(uint256 pollId, address voter) view returns (bool)",
  "error AlreadyVoted()", "error PollClosed()", "error InvalidQuestion()", "error InvalidOptions()",
  "error InvalidDuration()", "error UnknownPoll()", "error InvalidChoice()",
] as const;

export interface Deployment {
  chainId: number;
  address: string;
  block: number;
  transaction: string;
}

export interface Poll {
  id: string;
  question: string;
  options: string[];
  closesAt: number;
  creator: string;
  tally: number[];
}

export interface Vote {
  pollId: string;
  question: string;
  option: number;
  voter: string;
  transaction: string;
  logIndex: number;
}

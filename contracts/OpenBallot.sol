// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract OpenBallot {
    error InvalidQuestion();
    error InvalidOptions();
    error InvalidDuration();
    error UnknownPoll();
    error PollClosed();
    error InvalidChoice();
    error AlreadyVoted();

    struct Poll {
        uint64 closesAt;
        uint8 optionCount;
        mapping(address => bool) voted;
        mapping(uint8 => uint256) tally;
    }

    uint256 public pollCount;
    mapping(uint256 => Poll) private polls;

    event PollCreated(
        uint256 indexed pollId, address indexed creator, string question, string[] options, uint64 closesAt
    );
    event VoteCast(uint256 indexed pollId, address indexed voter, uint8 option);

    function createPoll(string calldata question, string[] calldata options, uint64 duration)
        external returns (uint256 pollId)
    {
        if (bytes(question).length == 0 || bytes(question).length > 160) revert InvalidQuestion();
        if (options.length < 2 || options.length > 6) revert InvalidOptions();
        for (uint256 i = 0; i < options.length; i++) {
            bytes memory label = bytes(options[i]);
            if (label.length == 0 || label.length > 64) revert InvalidOptions();
            for (uint256 j = 0; j < i; j++) {
                if (keccak256(label) == keccak256(bytes(options[j]))) revert InvalidOptions();
            }
        }
        if (duration < 5 minutes || duration > 30 days) revert InvalidDuration();
        pollId = ++pollCount;
        Poll storage poll = polls[pollId];
        poll.closesAt = uint64(block.timestamp) + duration;
        poll.optionCount = uint8(options.length);
        emit PollCreated(pollId, msg.sender, question, options, poll.closesAt);
    }

    function vote(uint256 pollId, uint8 option) external {
        Poll storage poll = getPoll(pollId);
        if (block.timestamp >= poll.closesAt) revert PollClosed();
        if (option >= poll.optionCount) revert InvalidChoice();
        if (poll.voted[msg.sender]) revert AlreadyVoted();
        poll.voted[msg.sender] = true;
        poll.tally[option]++;
        emit VoteCast(pollId, msg.sender, option);
    }

    function hasVoted(uint256 pollId, address voter) external view returns (bool) {
        return getPoll(pollId).voted[voter];
    }

    function voteCount(uint256 pollId, uint8 option) external view returns (uint256) {
        Poll storage poll = getPoll(pollId);
        if (option >= poll.optionCount) revert InvalidChoice();
        return poll.tally[option];
    }

    function getPoll(uint256 pollId) private view returns (Poll storage poll) {
        poll = polls[pollId];
        if (poll.closesAt == 0) revert UnknownPoll();
    }
}

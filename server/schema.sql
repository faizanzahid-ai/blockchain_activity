CREATE TABLE IF NOT EXISTS ballot_cursor (
    deployment text PRIMARY KEY,
    next_block bigint NOT NULL,
    last_hash text
);

CREATE TABLE IF NOT EXISTS ballot_polls (
    deployment text NOT NULL REFERENCES ballot_cursor(deployment) ON DELETE CASCADE,
    poll_id numeric(78,0) NOT NULL,
    creator text NOT NULL,
    question text NOT NULL,
    options text[] NOT NULL,
    closes_at bigint NOT NULL,
    tx_hash text NOT NULL,
    PRIMARY KEY (deployment, poll_id)
);

CREATE TABLE IF NOT EXISTS ballot_votes (
    deployment text NOT NULL,
    poll_id numeric(78,0) NOT NULL,
    option_index smallint NOT NULL,
    voter text NOT NULL,
    tx_hash text NOT NULL,
    log_index integer NOT NULL,
    block_number bigint NOT NULL,
    PRIMARY KEY (deployment, tx_hash, log_index),
    FOREIGN KEY (deployment, poll_id) REFERENCES ballot_polls(deployment, poll_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ballot_votes_poll ON ballot_votes(deployment, poll_id);
CREATE INDEX IF NOT EXISTS ballot_polls_tx ON ballot_polls(deployment, tx_hash);

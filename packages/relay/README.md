# @onderling/relay

The relay is a message broker. Agents register an address by proving they hold its key, and the relay forwards
envelopes to the socket that holds the address. For an address that is offline it holds them for a while, and it can
wake a sleeping phone. It knows which addresses exist and who controls them, and never which circles exist or who
belongs to them. See the header of `src/server.js` for the full protocol and what the relay learns.

Boot it with `bin/relay.js` (the CLI) or `deploy/relay/entrypoint.mjs` (the hosted image). Both read their options
from the environment and document them at the top of the file.

## The seat: the relay asking a node for a link's file

A household's companion keeps each person's agenda file, sealed to a key that only that person's link carries. The
companion runs where the household is and has no public port. A calendar app can only fetch a URL, so the link points
at the relay: `https://<relay>/feed/<node>/<id>.<k>.ics`. The relay asks that node for the file over the node's own
connection and passes the answer on (`src/feedForward.js`, `startRelay({ feeds })`, turned on in both boot doors).

To ask anything, the relay needs an agent of its own. That agent is the **seat**.

- **Its key is new at every start.** It is generated in memory and never stored. Both boot doors print it in their
  banner (`Feeds: … seat <address>`). In its hello it calls itself `relay-feed`.
- **It asks one thing.** It sends `feed.serve({id, k})`, after a hello, to the node a link names, and nothing else.
  The ask is bounded at 15 s and never retried.
- **It uses live sockets only.** What it sends goes to the node's connected socket or nowhere. It is never held for an
  offline address and never wakes anyone. Nothing it sends or receives is logged.
- **It is never a client.** It is not in the routing table, registers no address, and takes envelopes only from a node
  it is asking at that moment.
- **It is bounded per node.** At most two asks are in flight to one node; a third waits for a place. Concurrent asks
  share one hello. A node that refuses (it has no `feed.serve`, its gate denies, it answers with something that is no
  answer) is not asked again for a minute: no hello, just the miss. A companion's own miss (a wrong key, no file) and a
  timeout do not count as refusals.

Anyone who can send a GET can name any node in a link, so the seat can be pointed at any connected address. For a node
that is no companion, that costs at most one hello and one refused ask a minute. A node operator who wants none at all
can refuse hellos from the key in the relay's banner, or from any agent that labels itself `relay-feed` (a label is
the agent's own claim, so the key is the reliable mark).

Every miss is the same 404 with the same body, and every miss after a path parses takes at least a second. So the
route says nothing about whether an address is connected.

| Parameter | Default | Meaning |
|---|---|---|
| `relay.feedServeTimeoutMs` | 15 000 | the bound on one ask (hello and ask together) |
| `relay.feedMaxInFlight` | 32 | asks in flight at once, all nodes together |
| `relay.feedMaxPerNode` | 2 | asks in flight to one node; a further one waits |
| `relay.feedRefusedTtlMs` | 60 000 | how long a node that refused is not asked |
| `relay.feedMissFloorMs` | 1 000 | no miss after a parsed path answers sooner |

## How many phones one relay carries, and what bounds its memory

Measured with `node scripts/load.mjs --phones 100,1000,5000 --hold 20`
(2026-12-22, Node 20, a 16-core machine: the relay had a core to itself; the simulated phones ran beside it). Each
phone holds a real key and registers by the relay's challenge, as a device does.

| What | Relay RSS | Relay CPU (one core) |
|---|---|---|
| started, nobody connected | 86 MB | 0 % |
| 100 phones idle / chatting (1.7 msg/s) | 96 MB | 0 % / 0.1 % |
| 1000 phones idle / chatting (17 msg/s) | 102 MB | 0 % / 0.7 % |
| 5000 phones idle / chatting (83 msg/s, one message per phone per minute) | 133 MB | 0.1 % / 1.8 % |

An open connection costs a few KB; thousands fit a small VPS. What can grow is the **offline queue**: what the relay
holds for a phone that is away. Four rules bound it, each told to the sender in an `undelivered` notice with its reason:

- **An address not seen here waits only within a small allowance** (`address-unknown`). Holding for any address was
  the cheap way to fill the relay with messages for made-up addresses; refusing them outright refused a new member,
  whose circle address is sent to before their device first connects. So each sender may have 2 MB waiting for
  addresses that have not registered here, inside its share below (`relay.queueBytesUnknownPerSender`). An address
  stays known 30 days after it was last seen. The relay keeps that list in memory only: after a restart it knows the
  addresses it still holds messages for (`QUEUE_DB`), and a person who was away with nothing waiting is
  `address-unknown` until they next register. Their senders' phones still hold such a message for a day and send it
  again when they meet.
- **Per address** by count (50 per topic, 200 per address) and by bytes: `QUEUE_BYTES_PER_ADDRESS` (default 5 MB,
  `address-bytes-full`).
- **Per sender**: what one device has waiting over all its recipients, `QUEUE_BYTES_PER_SENDER` (default 32 MB,
  `sender-bytes-full`). A phone's fullest outbox (12,800 frames) fits. The sender is the connection, named by the
  first address it registered: the other addresses it registers (up to 64, its circles) share that one budget.
  Someone who opens many connections gets a share for each; what bounds that is a per-IP connection limit at the
  reverse proxy (below).
- **The whole relay**: `QUEUE_BYTES_TOTAL` (default 256 MB, `relay-bytes-full`). When it is full, the sender holding
  most gives way: its newest waiting envelopes are dropped for the new one and it is told; if it is the one sending, it
  is refused. One sender filling the relay no longer refuses everyone else.

Measured with `node scripts/load.mjs --phones 300 --hold 5 --flush 600 --queue-total 64MB --queue-per-sender 24MB`:
20 envelopes of 256 KB to made-up addresses: 8 waited (the 2 MB allowance), 12 refused. Three senders of 256 KB
envelopes to 40 phones that went away: the first two stopped at their 24 MB share; the third filled the relay's last
14 MB and went on, the first two giving way 14 and 13 envelopes, until it held the most and was refused itself; a
fourth sender's 256 KB envelope still got in. The relay's RSS stood at 170 to 190 MB over two runs: set
`QUEUE_BYTES_TOTAL` to about half the memory you can give the relay.

**Per IP, the reverse proxy.** The relay counts per connection and per sending device; a flooder with many fresh
identities opens many connections, and only the proxy in front of the relay sees where they come from. Bound the
connections per IP there (nginx: `limit_conn` on a `limit_conn_zone $binary_remote_addr`; Caddy and Traefik have the
same), at a few dozen: a household behind one IP has a handful of devices.

**A tester code: who may register at all.** An operator who hands out one shared code sets `RELAY_TESTER_CODE` (at
least 12 characters). A device then registers only with it: without it the frame is refused `NEEDS_CODE`, with a wrong
one `BAD_CODE`, and once the code has admitted `RELAY_TESTER_ADDRESSES` addresses (default 500) `CODE_FULL`; the socket
stays, as with every register refusal. It binds at the proof, per proven address, and a reconnect does not take a new
place. Each admitted address may send `RELAY_TESTER_MSGS_PER_DAY` messages a day (default 2000). `RELAY_WITHOUT_CODE`
is `refuse` (the default) or `small`: an address without the code then gets in on `RELAY_SMALL_MSGS_PER_DAY` (default
50) and `RELAY_SMALL_QUEUE_BYTES` held for it (default 256k), for at most `RELAY_SMALL_ADDRESSES` addresses
(default 1000; one that later brings the code moves to a tester place and frees its small one). The code is the same for every tester, so it links
nobody; what the relay learns is one bit per address (with the code or not). It is never logged. The count is in
memory: a restart starts it again. Unset, the relay is open, as before.

**The per-connection rate** (default 30/s, burst 60; the operator sets it with `MSG_RATE_PER_SEC` / `MSG_RATE_BURST`)
against what a phone really sends:

| What a phone sends | Frames | Refused at once | All accepted after |
|---|---|---|---|
| a post to a 30-member circle (one `send` per member) | 30 | 0 | 7 ms |
| its outbox after a day offline, a busy day | 600 | 539 | 19 s (resent once a second) |
| its outbox at its fullest (50 per peer, 256 peers) | 12,800 | 12,728 | 426 s (7 min) |

A circle post fits the burst (`test/rateHoldsACirclePost.test.js` pins it). A returning phone's outbox does not: what
is refused is resent, paced, and drains at the rate. A lower rate keeps one connection's flood smaller and makes that
drain slower in proportion; a bot's or a box's relay may want a higher one. No member cap is declared for a circle
today; the burst must stay at least the size of the largest circle a relay serves, or a post's tail waits for the rate.

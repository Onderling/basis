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

Measured with `node scripts/load.mjs --phones 100,1000,5000 --hold 20 --flush 600,3200 --queue-total 64MB`
(2026-12-22, Node 20, a 16-core machine: the relay had a core to itself; the simulated phones ran beside it). Each
phone holds a real key and registers by the relay's challenge, as a device does.

| What | Relay RSS | Relay CPU (one core) |
|---|---|---|
| started, nobody connected | 86 MB | 0 % |
| 100 phones idle / chatting (1.7 msg/s) | 96 MB | 0 % / 0.1 % |
| 1000 phones idle / chatting (17 msg/s) | 102 MB | 0 % / 0.7 % |
| 5000 phones idle / chatting (83 msg/s, one message per phone per minute) | 133 MB | 0.1 % / 1.8 % |

An open connection costs a few KB; thousands fit a small VPS. What can grow is the **offline queue**: what the relay
holds for a phone that is away. It is bounded by count (50 per topic, 200 per address) and, since 2026-12-22, by
bytes: `QUEUE_BYTES_PER_ADDRESS` (default 5 MB) and `QUEUE_BYTES_TOTAL` (default 256 MB). Past either the relay
refuses the new message and tells its sender (`address-bytes-full` / `relay-bytes-full`); it never evicts what it
holds for others to make room. With the total set to 64 MB, 256 envelopes of 256 KB were held and the next refused,
and the relay's RSS stood at 225 MB: set `QUEUE_BYTES_TOTAL` to about half the memory you can give the relay.

**The per-connection rate** (`relay.msgRatePerSec` 30/s, burst 60) against what a phone really sends:

| What a phone sends | Frames | Refused at once | All accepted after |
|---|---|---|---|
| a post to a 30-member circle (one `send` per member) | 30 | 0 | 7 ms |
| its outbox after a day offline, a busy day | 600 | 540 | 19 s (resent once a second) |
| its outbox at its fullest (50 per peer, 64 peers) | 3200 | 3136 | 106 s |

A circle post fits the burst. A returning phone's outbox does not: what is refused is resent, paced, and drains at
the rate. A lower rate keeps one connection's flood smaller and makes that drain slower in proportion (at 10/s a busy
day's 600 take about a minute); the burst must stay at least 30, or a post to a 30-member circle is cut.

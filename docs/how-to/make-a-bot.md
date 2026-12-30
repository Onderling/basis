# Make a bot for Basis

There are two kinds. Choose by what it has to do.

| | **A toolbox** | **An agent of its own** |
|---|---|---|
| What it is | a small web program that answers questions | a program with its own key and address |
| Works with Basis today | yes, through a household bot on a box | yes, as a contact: a person pastes its card and chats with it |
| Language | any | JavaScript, from this repository |
| What it learns | the question, not who asked or in which circle | what is sent to it, and the sender's address |

## A toolbox in 39 lines

A circle's household bot asks your program something and shows the answer. Someone types `book momo`; your program gets
`{ query: 'momo' }` and gives back a list. It needs Node 20 and nothing else.

```js
// library-bot.mjs: a toolbox for Basis. Run: TOOLBOX_KEY=choose-a-long-key node library-bot.mjs
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 3000);
const URL_ = process.env.PUBLIC_URL ?? `http://127.0.0.1:${PORT}`;   // the address the box reaches you at
const KEY = process.env.TOOLBOX_KEY;
if (!KEY) throw new Error('set TOOLBOX_KEY');

const BOOKS = [{ id: 'b1', name: 'The Dispossessed', by: 'Ursula K. Le Guin' }, { id: 'b2', name: 'Momo', by: 'Michael Ende' }];

// Your tool: a question in, a list of things out.
const tools = {
  'books.search': ({ query = '' }) => ({
    '@type': 'ItemList',
    itemListElement: BOOKS.filter((b) => `${b.name} ${b.by}`.toLowerCase().includes(query.toLowerCase()))
      .map((b) => ({ '@type': 'ListItem', item: { '@type': 'Book', identifier: b.id, name: b.name, description: b.by } })),
  }),
};

const card = {
  name: 'Library', version: '0.1.0',
  supportedInterfaces: [{ url: `${URL_}/a2a`, protocolBinding: 'JSONRPC', protocolVersion: '1.0' }],
  skills: [{ id: 'books.search', name: 'Search books', description: 'Books on our shelf.' }],
};

createServer(async (req, res) => {
  const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (req.url === '/.well-known/agent-card.json') return send(200, card);
  if (req.method !== 'POST' || req.url !== '/a2a') return send(404, {});
  if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized' } });
  try {
    let text = ''; for await (const chunk of req) text += chunk;
    const { id, params } = JSON.parse(text);
    const { operation, input } = params.message.parts[0].data;
    const tool = Object.hasOwn(tools, operation) ? tools[operation] : null;
    const data = tool ? { operation, output: tool(input ?? {}) } : { operation, error: { code: 'unknown_tool', params: {} } };
    send(200, { jsonrpc: '2.0', id, result: { message: { role: 'ROLE_AGENT', parts: [{ data, mediaType: 'application/json' }] } } });
  } catch { send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Bad request' } }); }
}).listen(PORT, () => console.log(`toolbox at ${URL_}`));
```

**Connect it.** Whoever runs the household's box puts two files in the box's data folder, `assistant/toolboxes/`:

- `library.json`
  ```json
  { "name": "library", "url": "http://library:3000",
    "words": [{ "word": "book", "tool": "books.search", "field": "query",
                "says": { "en": "finds a book on our shelf" } }] }
  ```
- `library.key`: the same key as `TOOLBOX_KEY`, on one line.

Set `PUBLIC_URL` to the same address as `url`: Basis refuses a toolbox whose card points somewhere else. Then the
household's admin types `/toolbox library aan` in their private chat with the bot, reads what it is and says yes. From then
on everybody in the household can type `book momo`.

**Good to know**
- Answer with an `ItemList`, as above, and each result can be put on a list. `offers` adds a price and `image` a picture,
  if the picture is on your own address.
- Basis reads at most 24 results and waits at most 30 seconds.
- If you change the word or the address, the toolbox is off until the admin says yes again.
- It is the [A2A 1.0](https://a2a-protocol.org) protocol: a card at `/.well-known/agent-card.json` and one call,
  `SendMessage`. More in [Tools](../catalogue/tools.md).

## An agent of its own

Use this when people should chat with your program directly, without a box. It has its own key, and a relay carries its
messages. Save this in a checkout of this repository as `apps/basis/hello-bot.mjs`:

```js
// hello-bot.mjs: a bot people add as a contact. Run: BOT_KEY_PASSWORD=something-long node hello-bot.mjs
import { Agent, AgentIdentity } from '@onderling/core';
import { VaultNodeFs } from '@onderling/vault';
import { RelayTransport } from '@onderling/transports';
import { encodeContactCard } from '../pinboard/src/lib/contactCard.js';

const relayUrl = process.env.RELAY_URL ?? 'ws://localhost:8787';
const vault = new VaultNodeFs(process.env.BOT_KEY_FILE ?? './hello-bot.key', process.env.BOT_KEY_PASSWORD);
const identity = await vault.has('agent-privkey') ? await AgentIdentity.restore(vault) : await AgentIdentity.generate(vault);
const bot = new Agent({ identity, transport: new RelayTransport({ identity, relayUrl }), label: 'hello-bot' });

// Remember who wrote before: after a restart the bot can only open messages from people it knows.
const people = new Set(JSON.parse(await vault.get('people') ?? '[]'));
for (const address of people) bot.addPeer(address, address);
bot.on('peer', ({ address }) => { people.add(address); vault.set('people', JSON.stringify([...people])); });

bot.on('message', async ({ from, payload }) => {
  if (payload?.subtype !== 'contact-msg') return;
  await bot.transport.sendOneWay(from, {
    subtype: 'contact-reply', threadId: payload.threadId, messageId: `re-${payload.messageId}`,
    text: `You said: ${payload.text}`,          // your own answer goes here
  });
});

console.log('Paste this card in Basis, under Contacts:');
console.log(`onderling-contact://${encodeContactCard({ webid: bot.address, pubKey: bot.address, peerAddr: bot.address, displayName: 'Hello bot', bot: true, relays: [relayUrl] })}`);
await bot.start();
```

Start it with the relay the people you want to reach use, for example `RELAY_URL=wss://relay.example.org`. It prints a
**card**. Someone pastes that card in Basis, under Contacts, with the add button, and can then write to it. Without
`RELAY_URL` it uses a relay on your own computer (`npm run relay:start`).

**Good to know**
- Give people the card, not the bare address. Basis only writes to someone who is in the contact book, and a card puts the
  bot there.
- Keep `hello-bot.key` and its password. Without them the bot gets a new address, and everybody has to add it again.
- Anybody who has the card can write to your bot. Check what comes in before you act on it.
- The message reaches the relay sealed; your program reads it. Say so to the people who use it.
- To build further without the app: [your first agent](../tutorials/01-first-agent.md), then
  [two agents over a relay](connect-two-agents-over-a-relay.md).

## Lessons from the first bots

What held while the household bot, the help bot and the feedback contact were built, for whoever builds the next one.

- **Bring your own nouns and words.** A bot declares its functions as nouns and verbs in its own manifest, with the
  words it uses for them. Basis's own screens name no bot's nouns; they show what a noun declares
  ([decisions, 2026-11-10](../decisions.md)). A "chore" is the household bot's word, not Basis's.
- **A new verb goes on the noun, not into the bot.** When the bot needs a new action or a new read, add it to the noun
  it acts on. Then the web, the phone and every chat get it too, instead of one bot holding it alone.
- **Look for what exists before you build.** The [carrying index](../conventions/carrying-index.md) lists every way a
  message is sent, held or fanned, and the noun registry lists the types. Three near-copies were built in one fortnight
  of the first bot because nobody looked. Say in your pull request what you found first and why it does not fit.
- **Design from what people actually typed.** Read the conversations people agreed to share before adding phrases or
  rules; the guessed ones were the ones that went unused.
- **Settle anything about keys before writing code.** Who signs, what a gate refuses, what a person could do with an
  older version of the app ([enforceability](../conventions/enforceability.md)). Holes found on paper cost an hour;
  found in code they cost days.
- **A bot on a box gets its first trust from a pairing,** a contact card and a grant the owner gives, never from a line
  in the box's environment file that anyone with access could edit.

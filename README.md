# Basis

Basis is an app for people who do things together, and for people who would like to find each other. The first are a
household, a street or a club. The second are in the same place for the same reason but have not met yet: at a festival, a
campsite, a conference, a repair café, a climbing hall or a community garden. In a **circle** you talk, keep tasks, lists
and appointments, and ask and offer help. Your data is kept on the devices of the people in the circle. There
is no central server that holds it.

> **Status: alpha.** Basis runs on Android and in the browser. It is being tested, things still change, and a test account
> may have to be made anew. It is better not to rely on it yet for things you would not want
> to lose.

## Why Basis

Most apps that connect people also decide for them: where their data is kept, who can read it and whom they get to see.
Basis starts from the other side. You decide with whom you share something, and over which infrastructure: your own
devices, a relay run by you or by someone you trust, or a public network that nobody owns.

Those are also different places to meet. *Nearby*, on the phone, shows who is around you right now, over wifi or Bluetooth. A *circle*
is for people who stay in touch, wherever they are. In both, people can find each other by what they offer, need or enjoy.
You choose what may be used for that, and the comparing happens on your own device.

AI can help, on your terms. You choose the model: one you run yourself, one from a provider, or none. It can use the tools
of your bots and extensions, and your own assistant asks before it carries something out. We also want AI to help people
find each other. That is not there yet: today the matching follows fixed rules.

In short, Basis comes from a wish: to be in control again as a user, and to use AI to bring people together, close to home
where possible.

## How it works, in five parts

**Your agent.** On each of your devices runs an agent that acts as you. It holds your keys, signs what you say and decides
what others may ask of it. Everything is derived from one secret, shown to you once as 24 recovery words. Nobody can reset
it for you.

**Circles.** A circle has no owner on a server. Each member's device keeps the circle's record: signed statements that say
who is a member, what was decided and what was written. Devices bring each other up to date. In every circle you have a
different address and a different key, so two circles cannot see from those that you are the same person.

**The relay.** Phones are often asleep or behind a router, so a small server passes messages on: the relay. It forwards
sealed envelopes and holds them for a few minutes for someone who is away. It knows which addresses
exist and which address sends to which, but not what is in a message or which circles exist. Anyone can run one. Without
a relay, devices can also reach each other nearby, or over the public NKN network if you turn that on.

**The box.** A computer that is always on, at home or rented. It can do two different jobs:
- *your own always-on device*: a full member of your circles that receives messages while your phone is off. It can also
  run the household bot, in Basis and on Telegram. It holds your keys and only dials out.
- *a server for others*: a relay, and if you want a Solid pod and backups.

Do not put both on one machine: the first holds your keys, the second is open to the internet.

**Bots and tools.** A household bot is a member of the circle that answers in plain words. It can use outside programs,
called toolboxes, for example to search a shop. You can make one yourself, see below.

A [Solid](https://solidproject.org) pod is optional: one more place to keep your own sealed copy. Nothing depends on it.

## Try it, run it, build on it

| You want to | Go to |
|---|---|
| know how it all fits together | [Architecture](docs/architecture.md), and the reasons in [principles](docs/principles.md) and [decisions](docs/decisions.md) |
| see what the app can do, per subject | [Catalogue](docs/catalogue/README.md) |
| know what your account cannot do for you | [The limits of your account](docs/limits-for-a-person.md) |
| run your own relay or box | [The box](deploy/box/README.md), [all services](deploy/README.md) |
| make a bot or a tool | [Make a bot](docs/how-to/make-a-bot.md) |
| add a feature inside Basis | [Extending Basis](docs/extending.md) (partly built, marked per section) |
| help with the code | [Contributing](CONTRIBUTING.md) |
| report a security problem | [Security](SECURITY.md) |

## One idea behind the code

Every way to ask for something, a tap, a typed command or a sentence to the assistant, becomes the same small thing:
`{ opId, args }`. An app declares its operations once, in a `manifest.js`, and the buttons, commands and the assistant's
tools are made from that. So a new operation works everywhere at once, and the assistant can do nothing that has no
declared operation.

```
a tap        ─┐
a /command   ─┤→  { opId, args }  →  may this happen here?  →  it runs: here, on another
a sentence   ─┤                                                device, or in a toolbox
another agent─┘
```

## From source

```bash
git clone https://github.com/Onderling/basis.git && cd basis
pnpm install --frozen-lockfile
node scripts/relink-workspace.mjs

pnpm --filter @onderling-app/basis dev     # the web app, http://localhost:5173
npm run relay:start                        # a relay, port 8787
```

The Android app: [`apps/basis-mobile`](apps/basis-mobile/README.md). `apps/` holds the app and its parts, `packages/` the
platform below it, `deploy/` the relay and the box ([layout](docs/repository-layout.md)).

## What is not there yet

- **iPhone.** Apple limits what an app may do in the background, so it needs a reliable way to be woken first.
- **Notifications** when the app is closed, in this alpha.
- **AI that helps people find each other.** The matching there is now follows fixed rules.
- **Third-party extensions** that run inside Basis: designed, not built.

Made by [Onderling](https://github.com/Onderling). License: MPL-2.0 (see [LICENSE](LICENSE)); contributions under the DCO (see [CONTRIBUTING.md](CONTRIBUTING.md)). Formerly called *canopy*.

# Cover Charge

**What does your repo charge a stranger at the door?**

Paste a GitHub repo and get a receipt for everything someone new has to type, install and sign up for before it runs, plus the README steps that can't work.

**Live demo: https://safphire.github.io/covercharge/** (no account or API key needed)

```text
safphire/IrysQuest
----------------------------------------------------------
Commands to type.........................................6
Tools to install (Git, Python)...........................2
Sign-ups (Meta)..........................................1
----------------------------------------------------------
COVER CHARGE.............................................9
----------------------------------------------------------
```

## Try it

In the browser, open the link above. On your computer, you need Git and Node.js 20 or newer:

```bash
npx github:safphire/covercharge owner/name
```

Leave out `owner/name` to check the folder you're in. Only files that Git tracks count, because those are the only ones a stranger gets.

There are no dependencies, no AI calls and no telemetry. It reads the README and the list of files, and **it never runs a command from a README**.

## Why this exists

I checked 4,372 public repos from Meta's 2026 AI hackathon for an earlier project. Nearly 4 in 5 had stopped getting code by the day the winners were named. I suspected that a first user might have kept some of them going, which raised a simpler question: could a first user get in?

So I ran Cover Charge on a random sample of 800 of the hackathon's repos. 660 were public, and 548 of those had a start command it could find. Among the 548:

| | |
|---|---|
| Median cover charge | 6 |
| Ask for at least one sign-up | 386 (70%) |
| Ask for a sign-up and show no live demo or key-free way in | 107 (20%) |

I expected broken instructions, and I was wrong. Only 15 of the 660 READMEs had a step that couldn't work. These READMEs are mostly accurate. They're just expensive.

Two cautions about those numbers:

- **The 20% is an estimate.** The tool looks for wording and links. In a hand check of 71 READMEs it had flagged, reading only their lines about keys, demos and links, about 63 held up and 8 had a way in that it missed. Some of those 8 are fixed now. It can also err the other way and credit a way in that isn't there.
- **A low charge doesn't predict survival.** Projects with a charge of 8 or less were no more likely to still be getting code a week after the deadline than costlier ones. The gap ran slightly the other way, probably because bigger projects have longer READMEs. Cover Charge measures how hard it is to get in, not whether a project will last.

The totals are in [`census/summary.json`](census/summary.json). No project is named there.

## What the receipt counts

**Cover charge = commands + tools + sign-ups.** Each counts as one. There are no weights to argue about.

- **Commands:** every shell command up to the first one that starts the project. Options under an `# or` line are one choice, so only the first is charged.
- **Tools:** what those commands need, such as Node.js or Docker.
- **Sign-ups:** outside services whose keys are left blank in the example env file. Optional keys, working defaults and secrets you make up yourself don't count.

It also looks for two ways around the charge: a live demo link, and a mode that works without keys.

### Dead ends

The walker keeps track of which folder the reader is in and what earlier steps created. It checks each command against the repo:

| The README says | The repo says |
|---|---|
| `cp .env.example .env` | `.gitignore` hides that file, so it's only on the author's computer |
| `pip install -r requirements.txt` | It's in `server/` |
| `npm run dev` | `package.json` has no `dev` script |
| `npm ci` | There's no lockfile |
| `cd api`, then `cd web` | You need `cd ..` first |
| `cd Backend` | The folder is `backend`, so this fails on Linux |
| `uvicorn app.main:app` | There's no `app/main.py` here |

It reads npm, yarn, pnpm, bun, pip, Python, uv, uvicorn, Streamlit, Docker, Compose, Make, Go, Cargo, Flutter and a few more.

**The main design rule is to stay quiet when unsure.** If a path could come from a build, a download, a submodule or a tool it doesn't know, the step is marked "not checked", never "can't work".

See every kind of mistake at once, from a clone of this repo:

```bash
node bin/covercharge.js examples/broken-cafe
```

## For hackathon organisers

Put one repo on each line of a file, and get a CSV of every entry:

```bash
npx github:safphire/covercharge batch repos.txt > entries.csv
```

It fetches file lists without downloading anyone's code, so it doesn't use up GitHub's API limit. 800 repos took about a minute and a half.

## In a pull request

```yaml
on: pull_request
jobs:
  cover-charge:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: safphire/covercharge@main
        with:
          max: 12 # optional: fail when the charge goes above this
```

The job fails when a step before the first run can't work.

## What it can't tell you

- **Whether the project works.** Broken code, wrong versions and servers that are down don't show up in a file list.
- **Sign-ups described only in prose.** If there's no example env file, it only sees keys that the README sets by name.
- **Options in separate blocks.** "Or use Docker" in the text between two code blocks still counts as extra steps.
- **How long a step takes.** A 10 GB model download counts as one command.
- **Anything outside the README**, such as a separate setup guide.

Tools such as [SetupProof](https://github.com/setupproof/setupproof) run your README's commands for real, which proves more but needs setting up in each repo. [RealityLint](https://pypi.org/project/realitylint/) also checks docs against files, from the command line. Cover Charge works on any public repo from a link, follows the reader between folders, and adds up what getting in costs.

## How it's built

```text
src/markdown.js       finds the commands in a README
src/shell.js          splits them into words: quotes, &&, subshells, heredocs
src/choices.js        spots "# or" options, so a choice counts once
src/walk.js           follows the reader and checks each step against the file list
src/receipt.js        adds up the charge, finds ways in, writes the advice
src/source-github.js  gets a repo's file list in the browser
src/source-node.js    gets it from Git on your computer
```

The browser and the command line share the same code. To work on it:

```bash
git clone https://github.com/safphire/covercharge
cd covercharge
npm test
npx serve
```

To repeat the survey with your own list, run `node census/collect.js repos.txt snapshots`, then `node census/summarise.js snapshots`.

## Licence and credits

MIT. Built on 1 January 2027 for IRYS Prove & Build, Challenge 02, with Claude writing most of the code.

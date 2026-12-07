# Tilts

A static page for a small private bridge between PulseChain (chain id 369) and Base (chain id 8453). It talks to the deployed contracts from the browser. There is no backend, no API key, and no analytics.

Latvian is the default language. English is the other toggle.

## Run locally

```bash
npm install
npm run dev
```

The dev server listens on [http://127.0.0.1:4731/tilts/](http://127.0.0.1:4731/tilts/). The app is served under `/tilts/` so the same asset paths work on GitHub Pages.

## Tests

```bash
npm test
npm run read-chain
```

`npm test` checks calldata encoding, recipient rules, the relayer capacity math, and the transfer tracker. It also makes read-only calls to public RPCs: vault balances, wrapped supply, and `dailyLimit` / `windowStart` / `usedInWindow`.

`npm run read-chain` is that read-only check on its own. It prints the live backing and limits. It does not send a transaction.

## Build and static hosting

```bash
npm run build
npm run preview
```

`npm run build` writes a static site to `dist/`. Every asset URL is prefixed with `/tilts/`, which matches [https://kristapsgulbis1989-gif.github.io/tilts/](https://kristapsgulbis1989-gif.github.io/tilts/).

Pushing to `main` runs `.github/workflows/deploy.yml`. It installs dependencies, runs the tests, builds, and deploys `dist/` with the official GitHub Pages actions. In the repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** once. After that, each push to `main` publishes the site. No environment variables or API keys are required. The site is one page, so the host does not need a single-page-app fallback.

## Addresses

Every contract, token, and relayer address is in [`src/config/addresses.ts`](src/config/addresses.ts). Public RPC URLs, explorers, and confirmation counts are in [`src/config/chains.ts`](src/config/chains.ts).

| Role | Chain | Address |
| --- | --- | --- |
| SK | PulseChain | `0x7100F675C3F28766Ac05AB4c8C58EB9F676f5C44` |
| BridgeVault2 | PulseChain | `0xfEE974906D265987B3B5d02f13E704f4ea540927` |
| PrivateETH2 (PETH) | PulseChain | `0xC5dC69C96B3D0CC8a827C3F2025CacED894c3b8E` |
| WrappedSK2 (wSK) | Base | `0xC5dC69C96B3D0CC8a827C3F2025CacED894c3b8E` |
| ETHVault2 | Base | `0xfEE974906D265987B3B5d02f13E704f4ea540927` |
| Relayer | off-chain | `0x7b9eaA842B8401DFCF5b0f5A9e5dd2FdEa29e94A` |

The same hex on PulseChain and Base is a different contract. `contracts/` holds the verified sources these calls were checked against.

## What the four buttons send

The page never sends a plain token `transfer` or a bare ETH transfer.

1. **SK → wSK.** If the SK allowance to BridgeVault2 is short, `approve` the exact amount (or unlimited, only if that box is checked). Then `BridgeVault2.lockTo(recipient, amount)`.
2. **wSK → SK.** `WrappedSK2.burnToPulse(amount, recipient)`.
3. **ETH → PETH.** `ETHVault2.lockTo(recipient)` with the amount as `msg.value`. Sending ETH to the vault any other way does not mint PETH.
4. **PETH → ETH.** `PrivateETH2.burnToBase(amount, recipient)`.

The recipient starts as the connected wallet. Another address has to be turned on explicitly. It must be a valid checksum (lowercase is accepted), not the zero address, and not a bridge contract, token, or the relayer.

## After the source transaction

The relayer waits about 12 PulseChain confirmations or 10 Base confirmations, then calls `mint(to, amount, ref)` or `unlock(to, amount, ref)`. That is usually one to three minutes. `ref` is the source transaction hash when that transaction has one bridge event. When it has several, each event uses `keccak256(abi.encodePacked(txHash, logIndex))` with `logIndex` as a `uint256`.

The page stores in-progress transfers in `localStorage` and, after a reload, keeps polling `usedRef(ref)` plus the destination `Transfer` (mint) or `Unlocked` log. A hash can also be pasted into “Sekot darījumam pēc hash”.

Each destination contract has its own 24 hour `dailyLimit`, shared by everyone. The page reads `dailyLimit`, `windowStart`, and `usedInWindow`. The check uses the payout (the amount after the relayer fee), because the fee stays in the vault and is not minted or unlocked. If that payout does not fit the remaining capacity, the source transaction can still be sent, but only after an extra confirmation. The note says when the window resets, or that the full daily limit cannot cover the payout, or that a limit of 0 means the relayer will not finish it.

## Caveats

- The contracts are unaudited and run by one owner and one relayer. The relayer keeps a fee in the vault to cover its gas. The schedule is [`public/fees.json`](public/fees.json). Amounts below a route's minimum are not relayed automatically. Only bridge what you can afford to lose. This page never asks for a seed phrase.
- Limits are read live. At the time of the included read-only test they were 50,000 SK and 0.005 ETH. If the operator changes them, `npm run read-chain` shows the new numbers and that test expectation needs updating.
- Public RPCs can be slow or rate-limited. Log searches use 2,000-block windows because some Base RPCs reject a wider `eth_getLogs` range. The destination link looks back about 80,000 Base blocks or 20,000 PulseChain blocks. `usedRef` still marks the transfer complete when that link is not found yet; “Meklēt vēlreiz” searches again.
- WalletConnect is not included. The page uses an injected EIP-1193 wallet and will ask it to switch or add PulseChain or Base.
- There is no analytics and no tracker script.

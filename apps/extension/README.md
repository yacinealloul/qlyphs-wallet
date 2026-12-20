# Qlyphs Wallet

Non-custodial browser extension (Chrome MV3, Firefox) for Quantus: it holds ML-DSA-87 keys, sends QTC and
signs Qlyphs operations (Quarks, fair-mint tokens, bilateral token sales) for the Qlyphs app. Version
**0.10.2**. A Qlyphs product, not an official Quantus wallet. QLYP-v1 assets are an indexed token overlay,
not runtime-native `pallet_assets` balances; the bilateral market is not an AMM or open-taker order book.

Mainnet builds require reviewed network pins. Purchases, token creation, inscriptions, lot mints and
mint sessions on mainnet also require the reviewed mainnet witness policy compiled in; progressive
tokens and their lot mints start at block 218,350 ([MAINNET.md](../../docs/MAINNET.md)). The store
package of 0.10.0 is a mainnet build (no network switch): curve tokens start on mainnet at block
312,600 and listed lot tokens freeze at block 312,900 to move to the curve ([curve tokens](#curve-tokens)).
The development build is for local chains only; do not import an account holding real funds into it.

**Fees.** QLYP-v1 charges a Qlyphs fee, paid to the Qlyphs fee account in the same signed extrinsic:
creating a token (any allowed symbol) and inscribing a Quark each cost a 25 USD target converted at
the on-chain rate of the [fee schedule](../../docs/extension/PROTOCOL-FEES.md) (0.25 QTC at 100 USD per
QTC); 0.01 QTC per mint, fixed; per lot of a progressive token 0.1 to 0.5 QTC
(progressive-1000-v1, 300 QTC for all 1,000 lots) or 0.01 to 0.44 QTC (progressive-1000-v2, 210 QTC
in all) by lot number; and 1% (rounded up, paid by the
buyer) of the QTC price of any token sale. The wallet reads the rate from both witnesses' tip view
of the fee state, signs at that attested block so a rate change cannot cost the fee, and refuses a fee
above its compiled ceiling (1 QTC per creation or inscription) and the six blocked tickers
`BTC ETH QLYPHS QTC USDC USDT`. Before a fee schedule is active, the protocol keeps the legacy fees
(1 QTC per creation, 0.1 QTC per inscription). Mainnet keeps them below block 218,350, where the
schedule starts; a mainnet build signs either only from both witnesses' tip view, so a build
without the witness policy refuses both. A progressive lot also burns the runtime's multisig fee
(0.03 QTC on the pinned development runtime) for its one-shot mint right. Token transfers and plain QTC sends carry no Qlyphs fee. The
wallet recomputes the expected fee itself and refuses to sign when the service asks for a different one.
Network fees come on top.

## Install

- **Mainnet:** from the [Chrome Web Store](https://chromewebstore.google.com/detail/qlyphs-wallet/eoolpkpilfjhehiomelomiahllmgpgjd).
  Firefox Add-ons does not list it yet; load a mainnet build (see Build).
- **Development:** load the default build unpacked against a local node (see Development network).

Chrome: open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select
`apps/extension/dist/chrome`. After replacing files in that directory, click **Reload** on the extension
card, then click the toolbar icon to open the side panel. The locked header or Settings → About shows the
version; refreshing a web page does not reload an installed extension. Do not remove the extension to
update it (removal deletes local wallet storage).

Firefox: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select
`apps/extension/dist/firefox/manifest.json`. A temporary installation is not store signing or
permanent distribution.

On first use the network review shows the actual genesis, runtime and QLYP activation. Check them
before pinning. Create a wallet and save its recovery material privately, or import a compatible phrase
or restore an encrypted backup. New transactions require an unlocked wallet and recovery acknowledgement.

## Build

Node 24, pnpm **10.23.0**, Python 3 for ZIP packaging, and the locked workspace
(`pnpm install --frozen-lockfile`), from the repository root.

**Mainnet.** Requires reviewed genesis, runtime and activation pins. The repository contains
[`deploy/mainnet/pins.json`](../../deploy/mainnet/pins.json); see [mainnet notes](../../docs/MAINNET.md)
for their meaning and limits. Without an explicit pins file the mainnet build fails.

```sh
QLYPHS_EXTENSION_NETWORK=mainnet QLYPHS_EXTENSION_PINS="$PWD/deploy/mainnet/pins.json" \
NATIVE_PQ_POLICY_FILE="$PWD/deploy/mainnet/witness-policy.json" \
  pnpm --filter @qotc/wallet-extension build
```

The mainnet build accepts only https origins and defaults to indexer API `https://indexer.qlyphs.com`, RPC
`https://rpc1-mainnet.quantus.com` and explorer `https://qlyphs.com/explorer`. Its manifest is named "Qlyphs
Wallet", carries no development `key` (the store assigns the Chrome ID) and uses the Firefox ID
`wallet@qlyphs.com`. The configured service must accept the installed extension’s exact origin.
A mainnet build accepts `NATIVE_PQ_POLICY_FILE` only when the policy matches the pins and the reviewed
mainnet rules (`rulesHash`), and refuses the rules inputs `NATIVE_PROGRESSIVE_FROM`,
`NATIVE_PROGRESSIVE_V2_FROM` and `NATIVE_FEE_SCHEDULE`. Without a policy it refuses purchases, lot
mints, token creation and inscriptions. A switchable build takes `NATIVE_PQ_POLICY_FILE` only for a
public testnet (below).

**Development** (no env): the default build, unchanged. It accepts only loopback HTTP origins, defaults
to API `http://127.0.0.1:4400`, RPC `http://127.0.0.1:9955` and explorer `http://localhost:3000/explorer`,
uses the committed **public** development key for a stable Chrome ID
(`hnbehkbocninnepohoponooocfhdjjpf`; no private key is included or required) and the Firefox ID
`wallet-dev@qlyphs.com`.

```sh
pnpm --filter @qotc/wallet-extension build
```

Build-time overrides: `QLYPHS_EXTENSION_API`, `QLYPHS_EXTENSION_RPC`, `QLYPHS_EXTENSION_EXPLORER`,
`QLYPHS_EXTENSION_DAPP_ORIGINS` (JSON array of 1–16 exact origins allowed for provider injection),
`QLYPHS_EXTENSION_OUTPUT` (default `dist`), `NATIVE_PQ_POLICY_FILE` and the rules inputs
`NATIVE_PROGRESSIVE_FROM`, `NATIVE_PROGRESSIVE_V2_FROM`, `NATIVE_FEE_SCHEDULE` and `NATIVE_CURVE_V3`
(below; a mainnet build refuses `NATIVE_CURVE_V3`, and any build refuses it beside
`NATIVE_PROGRESSIVE_FROM`, `NATIVE_PROGRESSIVE_V2_FROM` or `NATIVE_FEE_SCHEDULE`: the curve runs
without progressive lots and without a fee schedule). The API, RPC and explorer are
developer-configured trust sources recorded in `BUILD.json`; a website cannot change them.
`python3 apps/extension/package.py` writes deterministic ZIPs to `dist/packages/`. Packaging and store
gates: [DISTRIBUTION.md](../../docs/extension/DISTRIBUTION.md).

## Closed build

When the service behind the wallet is switched off, a fixed mainnet build can be closed:

```sh
QLYPHS_EXTENSION_NETWORK=mainnet QLYPHS_EXTENSION_PINS="$PWD/deploy/mainnet/pins.json" \
QLYPHS_EXTENSION_CLOSED=1 \
  pnpm --filter @qotc/wallet-extension build
```

A closed build reads balances and prepares, signs and sends QTC transfers through the public Quantus node
alone (`src/closed.ts`): the network, runtime and checkpoint checks are the same, and the fee is quoted by the
node. Every other operation is refused with a named reason, and the token and collectible lists and Explore are
hidden, so the wallet is a plain QTC wallet. Closed builds exist for mainnet only.

## Switching between mainnet and development

`QLYPHS_EXTENSION_NETWORK=switchable` compiles both networks in one build, each with its default
endpoints and pins (mainnet still requires `QLYPHS_EXTENSION_PINS`; endpoint overrides are refused).
It is not a store build: it keeps the development identity, so it installs over a development
wallet and keeps its data.

```sh
QLYPHS_EXTENSION_NETWORK=switchable QLYPHS_EXTENSION_PINS=/path/to/pins.json \
  pnpm --filter @qotc/wallet-extension build
```

It opens on mainnet. A pill in the wallet's header names the active network (the test network
tinted) and switches to the other one in one click; Settings → Network, the welcome screen and a
connection error offer the same choice. No page can switch it. Both networks share one wallet: the same accounts, password, passkey
and unlocked session. Switching changes only where the wallet reads and submits. It cancels pending
requests, ends mint sessions and disconnects every site, which reconnect against the new network's
dapp list; the wallet does not lock.

The first switch to a network pins its manifest (on mainnet it must match the build's pins), so that
network must answer; otherwise the switch is refused and the wallet stays where it was. Each network
keeps its own pin, and the history and site connections shown are the active network's. Every
signature binds the active network's genesis, so nothing signed on one network is valid on the
other. The same recovery phrase controls the same addresses on both: a phrase exposed while testing
is equally exposed for mainnet funds.

### Mainnet and a public testnet

A switchable build can carry a public test network in place of the local development network. Name
all four of its endpoints; there are no defaults:

```sh
QLYPHS_EXTENSION_NETWORK=switchable QLYPHS_EXTENSION_PINS=/path/to/pins.json \
QLYPHS_EXTENSION_TESTNET_API=https://indexer.testnet.example \
QLYPHS_EXTENSION_TESTNET_RPC=https://rpc.testnet.example \
QLYPHS_EXTENSION_TESTNET_EXPLORER=https://testnet.example/explorer \
QLYPHS_EXTENSION_TESTNET_DAPP_ORIGINS='["https://app.testnet.example"]' \
  pnpm --filter @qotc/wallet-extension build
```

The testnet signs with the development profile, so it never signs for the mainnet genesis. Its
endpoints must be exact public HTTPS origins, and none may be a mainnet service or dapp. It takes the
place of development in the wallet (same wallet, same switch), shown as **Testnet**, and
no loopback service is reachable from the build. Its services must accept the development
extension origin.

Such a build may carry the test network's witness policy (`NATIVE_PQ_POLICY_FILE`, with the
witnesses' `NATIVE_PROGRESSIVE_FROM` / `NATIVE_PROGRESSIVE_V2_FROM`). It is checked against the
development rules and used on the testnet only: on mainnet, purchases and lot mints stay disabled,
unless the build is a store build (below).

### Store build

The 0.9.0 Chrome Web Store build was a switchable build with the public testnet, under the store
identity. From 0.10.0 the store package is the mainnet build ([Build](#build)) until the public testnet
has a witness policy for the same rules again. The switchable store build stays available:

```sh
QLYPHS_EXTENSION_STORE=1 QLYPHS_EXTENSION_NETWORK=switchable QLYPHS_EXTENSION_PINS=/path/to/pins.json \
QLYPHS_EXTENSION_TESTNET_API=… QLYPHS_EXTENSION_TESTNET_RPC=… \
QLYPHS_EXTENSION_TESTNET_EXPLORER=… QLYPHS_EXTENSION_TESTNET_DAPP_ORIGINS='[…]' \
NATIVE_PQ_POLICY_FILE=/path/to/testnet/witness-policy.json \
NATIVE_PQ_POLICY_FILE_MAINNET=/path/to/mainnet/witness-policy.json \
  pnpm --filter @qotc/wallet-extension build
```

`QLYPHS_EXTENSION_STORE=1` requires a switchable build with a public testnet. The manifest is named
"Qlyphs Wallet" with no development `key` (the store assigns the Chrome ID) and the Firefox ID
`wallet@qlyphs.com`, as in a mainnet build. It carries one witness policy per network:
`NATIVE_PQ_POLICY_FILE_MAINNET` is checked against the pins and the mainnet rules like a mainnet
build's policy, `NATIVE_PQ_POLICY_FILE` against the development rules. The wallet uses the policy of
the active network and changes it with the network, so a testnet policy never verifies a mainnet
attestation. `package.py` packages it like a mainnet build. Both networks' services must accept the
store extension's origin.

Loaded unpacked, a build without a `key` gets an ID from its folder path, which no service accepts:
for a local test of a store build, add the public development `key` to the unpacked copy's manifest
(never to the store package).

## Custom endpoints

Development builds only (`QLYPHS_EXTENSION_NETWORK=development`). Settings → Network shows the
endpoints in use; **Edit**, available once the wallet is unlocked, replaces the node, indexer and
explorer, and **Reset** returns to the compiled ones. Every address must be an HTTPS origin or a
loopback HTTP one (the explorer may have a path), without credentials, query or fragment.

The browser asks the user for each new host (`optional_host_permissions`) inside the Save click; the
wallet then proves the node and indexer answer for the same network before keeping them. The proof
reads the new endpoints directly; until they are kept, every other read and submission still goes to
the ones in use. A new node or indexer may be another chain with the same genesis, so its pin and
history start again. The CSP cannot list hosts chosen at run time, so a development build's
`connect-src` includes `https:` and loopback. A build with mainnet (mainnet, switchable or store) has
no custom endpoints and keeps `connect-src` to its compiled hosts; endpoints a development build stored
are ignored there.

## Development network

Development builds expect compatible local services at the compiled API and RPC origins. The
public wallet export contains the wallet and its shared client modules; it does not contain a runnable
indexer server, faucet or hosted explorer. Building the wallet does not start those services.
The exact dapp origin and port must match the build's allowlist. The configured service must also
accept the installed extension's origin; Firefox assigns a profile-specific `moz-extension://` origin.

Explorer links (menu, activity and notifications) open the configured web explorer, with the selected
network in the URL. Set `QLYPHS_EXTENSION_EXPLORER` when building if the default development explorer
is not available. Do not expose an unauthenticated development RPC publicly.

## Balances and transaction review

Send checks exclude frozen QTC and reserve estimated fees and the minimum account balance before opening a review and again before signing. A token transfer also requires QTC for fees. Creating a token, minting, inscribing and buying also reserve the Qlyphs fee (and, for a purchase, the price), and the review shows it as a separate **Qlyphs fee** row included in the estimated total. Pending or uncertain submissions continue to block another send until finality or verified expiry; the wallet displays the reason rather than silently retrying. An approved mint session is the only exception, for its own lot payments (see [Mint sessions](#mint-sessions)).

The headline QTC balance reflects the current on-chain balance, including receipts before finality.
The send form separately reports spendable funds and those still waiting for finality. Visible wallets
refresh automatically (about 16 seconds when idle, 4 seconds while settling) and when the page regains
focus; slow refreshes are allowed to finish. Successful inclusion is displayed as **Confirmed** in the
receipt and Activity. Actual finality remains in the background journal and governs send checks.
On mainnet a block counts as final once it is 20 blocks below the node's best block, or finalized
by the node itself if that comes first; development keeps the node's own finality. The indexer, the
witnesses and the wallet share this rule (`finalityDepth` in `packages/native/src/network.ts`), and the
wallet refuses an indexer whose final height differs from its own by more than 3 blocks.

Recovery confirmation keeps the acknowledgement, file-storage advice and both actions visible in
short popups and sidebars.

## Connection and use

Open an allowed dapp and click **Connect wallet**. If Qlyphs is locked, the extension first shows only the unlock screen; the site review appears after unlocking. Unlocking never approves a connection. **Cancel request** dismisses a locked request without granting access. Approve the site in the extension-owned window. Create/mint tokens, inscribe Quarks and arrange bilateral sales in the web app; inspect and approve each operation in the extension. The popup also sends QTC and transfers displayed tokens. The site receives an account and submitted transaction hash, never a phrase or password. Qlyphs Keys provides a separate web-wallet connection using the same provider contract. A dapp can also request a mint session: up to N lot payments for one token after one review, with progress and Stop in the same window.

A connected site can ask you to sign in, so that a service it works with knows requests come from your account, for at most 15 minutes. The review names the site (as the browser reports it), how long the sign-in lasts, what the site says it allows, the account and the network. Signing in moves no funds and signs no transaction: the wallet signs only a fixed challenge format, under a signing context of its own, and refuses a challenge for another site, account or network, or one that lasts longer than 15 minutes ([Site sign-in](../../docs/extension/PROVIDER.md#site-sign-in)).

A fifteen-minute absolute unlock deadline is not extended by dapp messages. While unlocked, the wallet keeps its background awake until that deadline, so an idle browser does not lock it after a few seconds; browser suspension or a background restart still locks the wallet sooner. A connected site stays connected through a lock or a restart: its next request opens the review window on the unlock screen. After a restart, reopen the wallet, unlock explicitly and inspect saved history. Unknown submission outcomes must not be treated as failures or retried with a new nonce. A mint session stops signing when this deadline passes.

## Post-quantum purchase and lot-mint verification

Purchases and progressive lot mints require QPA1 attestations in the extension's
privileged background, or in the wallet worker for Qlyphs Keys. A purchase verifies a whole
finalized bundle (the attested snapshot, at most 16 MiB); lot mints, mint sessions, fee quotes and
curve trades verify views instead: both witnesses sign only the records the operation reads, at most
64 KiB whatever the size of the state ([SECURITY.md](../../docs/extension/SECURITY.md#explicit-trust-model)).
For a purchase the wallet creates its own
challenge, verifies both configured ML-DSA-87 witnesses against compiled public pins, checks the
finalized reservation against the exact purchase bytes, and persists its authenticated high-water
checkpoint in wallet-owned IndexedDB. A lot mint uses a tip view of its node's best block
instead, with one more try on a fresh best block and never an older one: its review takes the token, lot number, amount and fee from the view of that token. The
wallet derives the call itself and requires the service's intent, prepared at that same block, to
match it exactly. It signs with an era born at that block, so the payment can only execute where
the attested right exists. A tip view never moves the high-water checkpoint. A dapp cannot supply keys, an
endpoint, a policy or a `verified` flag. The signing session is checked again after asynchronous
verification.

When a check refuses, the confirmation window says why in plain words and ends with a reason code
(`Code: witness-unavailable.`, for example) that you can quote when asking for help. The site
receives the same code as `reason`, never the wallet's internal message
([Failure reasons](../../docs/extension/PROVIDER.md#failure-reasons)).

**Without a compiled witness policy, purchases and lot mints are refused.** That is any mainnet or
development build made without one, and the mainnet side of every switchable build: a switchable
build accepts only a development policy and uses it on its development or test network only. A
mainnet build takes only the reviewed mainnet policy, and its
lot mints start at block 218,350; mint sessions run there too, within the same limits as on
development builds (see [Mint sessions](#mint-sessions)). QTC sends, legacy
mint and ordinary transfers do not require this policy. Token creation and inscriptions require it
wherever the build has a fee schedule, as every mainnet build does: the wallet verifies both
witnesses' tip view of the fee state and the claimed symbol, prices the operation from it (the attested `current`
rate, or on mainnet below block 218,350 the legacy fee), and signs with an era born exactly at that
block. A rejection whose fee was paid (for example a symbol claimed first by
another deploy) shows "Qlyphs fee kept".

### Priority tip

Every review except a creation or an inscription offers a priority tip, as other wallets let you
raise the fee: its Network fee row shows the estimate (three significant digits, rounded up) and the
level, and opens a sheet of Low (no tip), Normal (+0.01 QTC) and High (+0.1 QTC), each with the
network fee it leads to, applied at once, then a custom tip field, applied with Enter or Done, up to
10 QTC (`packages/native/src/tip.ts`). Nodes order pending transactions by tip, so a tipped
transaction is included before untipped ones; for a lot mint, before untipped mints racing for the
same lot. The tip is paid with the network fee, even when a mint fails because someone took the lot
first; the review says so. Creations and inscriptions are priced from one attested block and keep
tip 0.

Choosing a tip prepares the operation again (a lot mint is attested again) and gets a new review,
whose digest binds the tip. The service still prepares the intent with tip 0 and the wallet refuses
any other; the wallet adds the tip only to the context it signs, counts it in the balance check and
the estimated total, and checks after signing that the extrinsic carries exactly that tip. The
service relays only untipped transactions, so a tipped one is broadcast through the wallet's own
node (`author_submitExtrinsic`), which must answer the extrinsic's hash; the indexer then follows it
like any other transaction.

A mint session's review offers the same tip, chosen once for every payment of the session, retries
after a lost lot included. Choosing one reviews the session again (new id and digest). The approved
record keeps the tip; each payment is signed with it and checked to carry exactly it, its worst case
reserves it on top of the network fee's margin, its spent network estimate counts it, and it goes to
the node. The service's quote must still carry tip 0: a service that writes any tip into it ends the
session unverified before anything is signed.

### Curve tokens

A curve token (progressive-mint-v3, `packages/native/src/curve-v3.ts`) has one continuous bonding
curve: anyone buys or sells any amount, and the price moves with every trade. Its QTC sits in a pool,
a native 2-of-3 multisig of three fixed signers. The wallet signs `deployCurve`, `buyCurve`,
`sellCurve` and `claimCurve` only on a development or test network whose build compiles the
witnesses' curve activation (`NATIVE_CURVE_V3`, bound to the witness policy by `rulesHash`), and on
mainnet only under the reviewed activation pinned in the protocol source (`MAINNET_CURVE_V3`: from
block 312,600 in 0.10.0; a build of a source where it is null refuses all four).

#### A curve that starts on a ledger with history

An activation with `lines: 'curve'` starts the curve at a height A on a ledger that already runs
progressive lots and the fee schedule (`src/curve-start.ts`). Every signature is a mortal era born at
a known block, so the wallet knows the heights it can be included at, and judges the operation by the
worst side of A that window reaches:

- before A, everything is signed exactly as on a network without the curve, byte for byte;
- a legacy token creation (DEPLOY, progressive DEPLOY) that could land from A is refused: the chain
  refuses it there and keeps its fee. A progressive lot that could land from A is refused too, and a
  mint session ends before such a payment (`rules-change`, public end `unavailable`). The window is
  judged again right before the signature, from the era bytes the payload carries and the block whose
  hash it signs, and once more on the signed bytes before they are kept or sent: a lot or a legacy
  creation is signed only when its last valid block is below A;
- lot issuance closes at A (no lot is minted from A). A token whose last right was used from A
  carries `closed` in the witnesses' view, with a refund record for the payer when that use was an
  exact purchase. That payment is not returned as QTC: it gives its payer tokens of the same token
  when it moves to the curve, credited like any other holder's. A mint session that sees the closure
  ends `rules-change` ("Stopped: minting is closed for this lot token."); a payment of its own that
  the chain records this way is classified as such ("Stopped: minting is closed for this lot token.
  Your payment is recorded; you’ll receive your tokens automatically when this token moves to the curve."), counted
  as spent, and shown to the site as `failed`. A single lot mint of such a token is refused with the
  first of these sentences. The token page says "Minting closed; existing tokens remain
  transferable.";
- a curve trade is signed only when its whole window is from A;
- an inscription, a new holder's mint, a listing and a trading account that could land from A are
  checked first against both witnesses' view at the best block: the ledger at least 1 % below its
  admission lines (on such a ledger the record line is 42,000, not 45,000; curve token creations and
  buys use the same lines), and for a listing an asset that is not a curve token (such activations take no
  offers of curve tokens). Offers of Quarks, NFTs and earlier tokens, purchases and cancels are
  unchanged;
- from A, existing tokens (every token that is neither a Quark nor a curve token) share a holdings
  line of 2,250: balances plus offers still locked. A transfer, mint or listing of such a token that
  could land from A is checked against the count both witnesses state in the same view, and refused
  when it would add a holding past the line ("Stopped: existing tokens have reached their shared
  limit of 2,250 holdings…"). A partial transfer, a partial listing and a mint by an account that
  holds none of the token add one; a transfer or listing of a whole balance, or a transfer to oneself,
  adds none and is never refused by this check. A view shows only the signer's balances, so every
  recipient is counted as a new holder: near the line the wallet may refuse a transfer to someone who
  already holds the token. The count is a reading, not a reservation: it can change before
  inclusion. A view without the count (one taken before A, during the 256 blocks before it) refuses
  every operation that would add a holding rather than guess;
- under a pilot, a creation by an account the activation does not list is refused, and so is a buy
  that would take its pool past the pool's intake cap or all pools past the total cap. A view states
  each pool's intake but not the total: the wallet then refuses the buy rather than guess.

#### Lot tokens moving to the curve

The same rules may move listed lot tokens to the curve (`migration` in the rules, pinned for mainnet
as `MAINNET_MIGRATION`: closing height C = 312,900 in 0.10.0): each listed lot token freezes at a closing
height C, retires once its last offers have closed, and is replaced by a curve token that the rules'
own accounts create, fund and hand out to its holders before it opens. The wallet never signs those
operations (MIGRATE, tag 22): a site's request that names one is refused before it is read, and a call
that carries one is refused right before signing (`src/migration-checks.ts`).

- A mint, send or listing of a listed lot token is signed only when its last valid block is below C,
  judged from the rules at review, again on the era bytes right before signing and on the signed
  bytes ("Stopped: this lot token is moving to the curve and freezes before this could land…").
  Purchases and cancels of existing offers are unchanged.
- An operation that could land from C (a mint, send or listing, a curve trade or claim, a curve token
  creation) is checked against both witnesses' view, which states each requested asset's status from
  C: a frozen or retired lot token is refused; a replacement that is not open refuses a buy (the
  chain would refund it only later), a sell, a send and a listing; its creator and Qlyphs fee claims
  wait until every holder is credited; a creation of a retired lot token's symbol is refused, since
  that symbol is kept for its replacement. A view from C that does not state the move is never read
  as "nothing moved": the operation is refused. A listed asset the chain leaves as it is (missing at C, or not a
  fungible lot token) is signed for again once a view from C states so for that asset.
- The holdings line ends at C: a check read from a view at C or later states no count and is not
  applied, and covers only a signature born at C − 1 or later.
- The token page shows a listed lot token's stage (moving, frozen, retired, replacement being funded,
  holders being credited, replacement open) and what the account receives: a share in proportion to
  its balance at retirement, then at least its least allocation once the replacement is funded (the
  chain's own floor, plus the share of a recorded lot payment), then credited. A lot payment recorded
  after minting closed is shown to its payer even with no balance of the token, under the holdings. A replacement shows as
  "Not open yet" until it opens, then as an ordinary curve token.

Each review comes from both witnesses' attested view of the records the trade reads at the node's
best block (the token and its pool, the account's balance and sequence, the claim obligation the
pool names, the symbol a creation claims, the fee schedule state, the curve activation, the whole
ledger's size, the curve's count of owed obligations and the account's owed sells), like a lot mint,
and is signed with an era of 8 blocks born exactly at that block: the trade is included within seven
blocks of what the review showed, or never, and the wallet refuses to sign once the node is six blocks
past it. A view is at most 64 KiB, and 128 KiB with both witnesses' statements, whatever the size of
the whole state, while a whole snapshot is refused past 16 MiB; the review reads nothing outside the
view. What the witnesses can hold still bounds trading: on a network with curve tokens the rules
bound the whole state at 232 MB ([SECURITY.md](../../docs/extension/SECURITY.md#curve-tokens)):

- the token must be a curve token in the attested state, with a live, unhalted pool whose address
  equals the one the wallet derives itself from the compiled signers and the asset id, or, once the
  pool has rotated to the successor signers the compiled rules name, the address those signers derive
  for the same asset. A buy follows the pool to that address and sells and claims follow it too. While
  a rotation is live the chain keeps any QTC sent to the pool without refund, so the wallet signs no
  buy then: "Stopped: this token's pool is changing signers. Try again in a few minutes.";
- a buy signs the gross QTC it sends to that pool, and the review shows that exact amount, the 1 %
  trading fee that comes out of it, the principal left for the curve, the tokens the principal buys
  at the attested state and the minimum the signature accepts; a minimum above the attested outcome
  is refused. The fraction of the principal too small to buy one more token unit goes to Qlyphs with
  the fee;
- a sell shows the curve's gross payout, the 1 % fee, the 0.001 QTC settlement charge, the payout
  and the minimum accepted. The tokens leave when the sell is included; **the QTC arrives later**,
  in a separate payment from the pool, usually within a few blocks, which the review states is a
  target and not a guarantee;
- a create shows the new token's pool and, for an optional first buy, the same figures as a buy,
  refused when its tokens would exceed the 2 % creator limit (20,000,000 tokens). The curve rounds
  backing up, so paying exactly the backing of 20,000,000 tokens buys a few token units more and is
  refused; the largest first buy is the last gross whose tokens fit, 1.579946494768 QTC on the
  testnet-1 preset. A first buy is none or at least 0.201 QTC: a creation that loses its symbol to
  another one included first gives its first buy back less 0.2 QTC, and nothing at all under 0.201 QTC,
  so the wallet signs none that such a race would take whole;
- a claim is offered to the token's creator only, for their half of the trading fees, from 0.05 QTC;
- the curve's settlement line, a published rule: once the curve owes 20,000 payouts, QTC sent to it
  that the protocol would refund is kept in the pool and not refunded, a second sell waits for the
  first to be paid, and claims wait. Nothing already owed is lost to it. The wallet signs no buy or
  first buy once the curve owes 8,048 or more, which is far enough that every buy it signs is judged
  under the line (the proof is in PROGRESSIVE-MINT-V3.md 8.3), so a buy it signs is always refunded
  if it is rejected; past the line it signs no second sell before the first is paid, and no claim,
  saying why;
- every call is built at the account's sequence in the view, and a service preparing it at another
  is refused, at review and again before signing: at another sequence a create would make another
  token and fund another pool than the review shows, and a trade would be rejected on chain.

The minimum (`minOut` for a buy or a first buy, `minNet` for a sell) is required, and the wallet
signs it only within 5 % of the outcome it computes at the attested block: it never signs a minimum
of 0, and a wider limit is refused with "The slippage limit is wider than 5 %". The review shows the
limit as a percentage and the price impact (the trade's average price against the price now, both
from attested state). Above the recommended 2 % limit it says what a trader who buys or sells just
before the user can take; a first buy at creation cannot be front-run, so it only gets the price
impact caution, shown above 5 %. The wallet never rewrites the minimum a site asked for.

The cap bounds a sandwich that reorders the trade after the attested block: someone who orders a
trader's buy (a block producer, or a trader with a higher priority tip) buys just before it, sized
so the victim receives exactly the minimum, and sells just after. The victim loses at most the
limit against the attested outcome, and the attacker's profit grows about
linearly with it: on a 30 QTC buy into a curve holding 9 QTC, about 7 QTC at a 20 % limit, 1.8 QTC
at 5 % and 0.7 QTC at 2 %. A tighter limit is not free: a sell rejected on chain keeps the tokens
and costs only the network fee, but a rejected buy's QTC is already in the token's pool, so the user
is owed a refund that the pool pays later, in a separate payment, and waits for it.

A site builds the minimum by rounding up: `ceil(outcome × (10000 − bps) / 10000)`
(`slippageMinimum` in `src/curve.ts`). Rounding down can land one atom below the 5 % bound and be
refused. The review shows the limit to the nearest basis point (halves up), so a 2 % or 5 % limit
reads 2 % or 5 % whichever way the site rounded the minimum; the 5 % check itself is exact.

The cap does not bound a price move that lands before the attested block. A site decides when it
asks for the signature, so it can get a partner's buy included first: the wallet then attests the
moved state, and the outcome, the price impact and the 5 % floor are all measured from the pumped
price. The review's "You receive now" and "Price now" figures are the only defence, and the user has
to judge them against what the site showed.

Every trade carries a deadline a few blocks ahead; the wallet refuses one outside that window and
refuses to sign once the indexer's head has reached it. A buy rejected on chain (price past the
minimum, deadline passed) is refunded by the pool later, in full. Funding below 0.001 QTC (the
existential deposit) is never refunded, but no buy the wallet signs is that small: the minimum is
0.01 QTC. A token creation rejected on chain (its symbol taken by another creation included first,
or Qlyphs at capacity) leaves its first buy in a pool of its own, since no token exists there: that
refund costs 0.2 QTC, so it is the first buy less 0.2 QTC; a first buy below 0.201 QTC would not be
refunded at all, which is why the wallet signs none; the review of a creation with a first buy says so. The transaction status reads the
protocol's verdict and says which happened: a rejected buy, or a new token whose first buy was
rejected, shows that the QTC is owed back and paid later by the token pool, less 0.2 QTC when no
token exists (or, below the smallest refund, or past the settlement line, that it stays in the
pool); a rejection that kept the Qlyphs fee says that fee is not refunded. Any other failure says
that only the network fee was charged.

On a test network with curve tokens the ledger holds a bounded number of records, and once it is
full the protocol refuses anything that would add one (`rejected: ledger full`): a new token or
Quark, a first buy, a transfer to someone who holds none of the token, a new offer or trading
account, and the first Qlyphs operation of an account other than a sell, a claim or a transfer. What
still goes through: curve sells and creator claims, transfers to someone who already holds the token
(an account's first transfer included), buys by a holder who has signed before, and the purchase or
closure of offers already listed. The ledger may stay full for good. The status, the activity list
and the explorer then say that Qlyphs has reached capacity, followed by what was paid: a refund owed
for a buy or the first buy of a token creation, the Qlyphs fee kept, the creation fee of a trading
account or the proposal fee and deposit of an offer (whose native call ran anyway), or only the
network fee. The explorer words the refund of a transaction this wallet did not send as owed to its
sender. Before signing a curve token creation or a buy that would add a record, the wallet checks the
ledger's size in its attested view, which both witnesses sign: with the ledger within 1 % of either
of its lines, it refuses and says that Qlyphs has reached capacity, so that a creation does not lose
its fee and a buy does not wait for a refund. On such a network it checks a legacy token creation,
an inscription, and a mint by an account that holds none of the token or never signed, the same way
from a view, since a full ledger would keep their Qlyphs fee.

**No offers on a network with curve tokens.** A purchase of an offer is verified against a whole
finalized snapshot, which stops past 16 MiB, a size such a network can reach. So there the wallet
prepares and signs no offer: no trading account, no listing, no purchase ("Offers are not available
on this network"), and the service prepares none either. A cancel stays, so a listing made with other
software can always be taken back. Networks without curve tokens keep offers as before.

### Mint sessions

A dapp can ask for up to N lots of one progressive-1000-v2 token (N at most 25) in one review. The
review shows the lot count, the signature limit, the Qlyphs fee cap per lot, the maximum protocol
spend, when signing stops, the lots the fee cap allows, the network fee estimate and the history
space it uses. The signature limit S is N plus the R retries the dapp asked for (R at most
`min(N, 10)`): with none it reads "Up to N · stops if another buyer takes a lot first", otherwise
"Up to S · at most R retries after lost races". After approval the same window shows progress and a
Stop button. If the wallet is slow to confirm the start, the window keeps asking until the session
shows, the wallet refuses or the review expires, so a started session is never left without its
progress and Stop. Closing or reloading the window after approving stops
the session, or cancels its start if the wallet has not started it yet.

- **One payment at a time.** Each lot is an ordinary lot payment, attested by both witnesses at the
  node's best block and checked like a single lot. The next payment is signed only once the wallet's
  own node shows the previous one in the chain the next one is born on, the account nonce is past it,
  and both witnesses attest that the account holds exactly the lots counted so far.
- **Lost races.** If the lot's right is used before the payment, by another buyer's mint or by a
  transaction that only uses the right, that payment fails on chain and only its network fee is
  spent; the progress row "Lost races" counts them. While retries remain, the wallet signs one
  payment for the lot that is next then, never above the fee cap and within the signature limit.
  After R lost races the next one ends the session (with no retry, the first one does), quietly
  rather than as an error: "Stopped: the lot’s right was used by another transaction first. Its
  payment cost only its network fee." Any other failure, or anything the wallet cannot verify, stops
  the session. That includes a payment whose block the witnesses no longer attest by the time the
  wallet can check it; its Qlyphs fee and ticket then stay reserved until history settles it. An
  uncertain broadcast pauses the session until the payment is found in a block; it is never sent
  again.
- **Reorganizations.** If a block the session recorded leaves the chain, signing stops. Then, or when
  history later finalizes a payment otherwise than the session recorded, the payments this can
  affect are in doubt for good. The counts keep only verified payments (lots that stayed final count
  as final); an Unresolved row says "outcome being reconciled after a reorganization · check
  Activity", their Qlyphs fee and ticket stay under "may still be charged", and the window keeps
  following them until history settles them, for at most 30 minutes after the end. A payment in
  doubt is never shown as minted or as costing only its network fee, so a completed session that is
  later reorganized reads "Signing ended once N lots were in a block, then the chain reorganized."
  The window's status line is read out to screen readers when a reorganization is found after the
  end and each time the number of payments being reconciled changes. Nothing in history gives the
  session more lots, spend or signatures.
- **Spend.** Qlyphs fees and native tickets never exceed the maximum protocol spend, even if the
  wallet's node misreports blocks. Network fees are estimates; the wallet reserves twice the estimate
  for a payment that is not yet in a block and checks the account balance at each payment's block.
  Other buyers can move the next lot, so the session may pay for later lots than the first one shown,
  never one priced above the fee cap.
- **Stop.** Stop ends signing at once but cannot cancel a payment already sent: it stays valid until
  its era ends, 256 blocks after the block it was born at, and can still land. The session counts it
  only if the wallet classifies it while it still follows the session's payments: for a limited time
  after the end, and not across a wallet restart, update, reset or network switch (Chrome may suspend
  the extension's background once this window is closed). Otherwise Activity shows its outcome. The
  account stays blocked for other operations until the session's payments are final or expired.
  After the end, the window keeps following the session, for at most 30 minutes, while a payment can
  still be included, a lot is not final, a Qlyphs fee and ticket may still be charged, a payment is
  in doubt, or a lost race is not known final yet (a lost race before a final lot is final). After a
  lost race with no lot after it, the window therefore follows that payment for the full 30 minutes.
  Once no payment can still be included and no reorganization was found, the wallet's tracker card
  reads "Signing stopped · lots becoming final", or "Signing stopped · payments becoming final" with
  no step lit when no lot is in a block.
- **What stops signing.** Stop; the wallet locking or reaching the session deadline; closing or
  reloading this window; switching, deriving or adding an account; revoking the site or the site
  asking to stop; a wallet restart; and any page change of the dapp tab, even inside the site (a link, `history.pushState` or a
  hash change), or closing that tab. Keep the window open and stay on the site's page. A session never
  resumes after it stops.
- **Updates.** While a session runs the extension listens for updates. An available update stops the
  session and reloads the extension so the update installs at once: Firefox would otherwise keep
  the old version of an extension that listens for updates until the browser restarts. No listener
  is registered when no session runs, so updates then install as usual.

**Where sessions run.** The same limits apply on mainnet and development builds. A build offers
sessions (`capabilities().mintSessions` not `null`) only when all of these hold, and otherwise
refuses every session method with `UNSUPPORTED_METHOD` before reading or signing anything:

- it carries a witness policy (on mainnet, the reviewed
  [`deploy/mainnet/witness-policy.json`](../../deploy/mainnet/witness-policy.json));
- the runtime's native ticket charge is pinned in the wallet: 0.03 QTC on the development runtime,
  0.003 QTC on Quantus mainnet runtime 153 (the code hash in
  [`deploy/mainnet/pins.json`](../../deploy/mainnet/pins.json)). A service quoting another charge is
  refused at review;
- on mainnet, the reviewed activation of progressive mints is compiled in, as a single lot mint
  requires; before block 218,350 no token can take a session;
- the browser runs on desktop Windows, macOS or Linux, as `runtime.getPlatformInfo()` reports it.
  Firefox for Android, ChromeOS and any other system are refused, and sessions stay off until the
  system is known.

A session never signs a payment with a tip, pays only progressive-1000-v2 lots, never resumes after
a restart or a reorganization, and never counts a token's final lot itself.

For a development environment with compatible witness services, compile their reviewed public policy:

```sh
NATIVE_PQ_POLICY_FILE=/absolute/path/to/public-policy.json pnpm --filter @qotc/wallet-extension build
```

The build rejects policies for another rules fingerprint, runtime or activation. The rules
fingerprint includes the witnesses' rules inputs, so build with the same values the witnesses use:

| Variable | Meaning |
| --- | --- |
| `NATIVE_PROGRESSIVE_FROM`, `NATIVE_PROGRESSIVE_V2_FROM` | activation heights of progressive-1000-v1 (tag 11) and -v2 (tag 12); unset when the witnesses have none |
| `NATIVE_FEE_SCHEDULE` | the witnesses' fee schedule, as strict JSON of a `FeeRules` object ([fee schedule, section 4](../../docs/extension/PROTOCOL-FEES.md#4-activation-model)), or unset for none. Refused for mainnet builds, whose schedule is compiled into the reviewed release. Part of `rulesHash`, so the build compares it with the witness policy |

The wallet fetches attestations from its fixed API origin, never an endpoint supplied by a dapp. Witness private keys do
not belong in the build or the wallet. No insecure purchase fallback is supplied.

API balances/history remain provisional, unsigned views. QPA1 authenticates operator claims
and requires agreement, not a consensus proof or a guarantee against operator collusion.
Changing/revoking trusted keys needs a reviewed rebuilt extension and trusted update distribution.
Old clients do not learn new revocations automatically. Clearing the browser profile clears
its high-water history but never permits a key supplied by the API to become trusted.

## Solana vault authorizations (development build only)

The default development build also signs payments out of an ML-DSA-87 vault on Solana devnet, for a
connected site: `solanaVaultPublicKey` returns the active account's public key and vault, and
`signSolanaVaultAuthorization` signs a 296-byte authorization after a review in the wallet's own
window ("Solana devnet · Quantum vault payment": vault, asset, amount, recipient, nonce, expiry slot,
site). The wallet refuses, before any window opens, a message for another program or network, with
nonzero padding, a zero amount, a lifetime above 1,500 slots, or a vault that is not the active
account's. It signs under the context `qlyphs/solana-vault/v1`, verifies locally and wipes the key;
the site submits the signature. Mainnet, switchable and testnet builds have no such methods, and
`BUILD.json` of a build that has them lists `developmentFeatures: ["solanaVault"]`. To try it with a
local page, add its origin at build time:

```sh
QLYPHS_EXTENSION_DAPP_ORIGINS='["http://127.0.0.1:4400","http://127.0.0.1:8793"]' \
  pnpm --filter @qotc/wallet-extension build
```

A development build can also sign for a wQTC program on Solana devnet: wQTC payments and redeems
(action 2, wQTC burned for QTC sent to a Quantus address, reviewed as "Redeem N wQTC → QTC to qz…").
Name its program id and mint, base58, at build time; both or neither, development builds only:

```sh
QLYPHS_EXTENSION_WQTC_PROGRAM=<program id> QLYPHS_EXTENSION_WQTC_MINT=<mint> \
  pnpm --filter @qotc/wallet-extension build
```

Contract, checks and errors: [provider](../../docs/extension/PROVIDER.md#solana-vault-authorizations-development-builds).

## Recovery and migration

The exact legacy account is **ML-DSA-87, `m/44'/189189'/0'/0'/0'`**, using the locked official `@quantus-network/wasm@1.0.0`. Version 1.0.0 derives the same keys and addresses as 0.3.1 (checked on 440 phrase, path and passphrase combinations before the upgrade) and signs in hedged mode: each signature mixes in fresh randomness, so signing the same transaction twice never gives the same extrinsic hash. Existing web-wallet version-1 backups retain their original AES-GCM authenticated metadata and PBKDF2-SHA256/310,000-iteration decoding. Successful restoration rewrites an authenticated version-2 vault with a fresh salt/IV and PBKDF2-SHA256/600,000 iterations; identity is checked before accepting it. The original backup is not modified. Version-2 backups are for this extension; the older web wallet does not yet read them.

An encrypted backup **and its password**, or the correct mnemonic on the same network/schema/path, are needed. Browser uninstall/profile deletion can remove local storage. Keep recovery material outside the browser. Do not export a phrase into the dapp or attach it to a bug report. The extension cannot reset a forgotten password without recovery material.

For a single locked wallet, **Forgot password?** offers its encrypted backup and requires acknowledgement before resetting. The reset archives the full encrypted wallet state in local extension storage, then offers to restore a wallet from its recovery phrase or backup, or to create a new one; it does not recover the old password. A failed archive/reset write keeps the active wallet unchanged. The action is unavailable while unlocked, from confirmation windows, during transaction approval, or when several accounts are saved: the backup it offers covers one wallet only.

## Local verification

```sh
pnpm --filter @qotc/wallet-extension typecheck
pnpm --filter @qlyphs/keys typecheck
pnpm --filter @qotc/wallet-extension build
```

The public export includes the code needed to build and typecheck the wallets. Installed-browser
integration tests depend on a separate development environment and are not included. A successful
build or typecheck is not evidence of an installed-browser lifecycle test or an independent audit.

## Boundaries

Up to 20 accounts across independent wallets, with separate pinned state for each compiled network. The initial popup displays at most the first 100 indexer asset records, with an explicit overflow message; use a compatible dapp for further pages. Submitted-operation history is capped at 200 records and stops new operations at capacity rather than silently removing unresolved records. A compatible explorer supplies broader chain activity.

See the [provider contract](../../docs/extension/PROVIDER.md), [security model](../../docs/extension/SECURITY.md), and [distribution guide](../../docs/extension/DISTRIBUTION.md). There is no independent security audit yet.

## Wallet UI

The 0.9.0 layout is a wallet app, not a page. The header holds the account (avatar, name, network), copy address, refresh and, in the popup or side panel, a control that moves the wallet to the other surface (the toolbar icon then keeps opening it). The avatar opens a drawer of accounts with Add account, manage and Settings. Settings fills the panel, without the wallet header, as a list of pages, each with its own back control, and ends with Open in a tab and **Lock wallet**. Activity opens with the account's Qlyphs level: an XP hexagon whose six sides fill towards the next level, then the level and the XP against the next level's (`236 / 400 XP`; opens the points page). A bottom navigation leads to Home, Explore and Activity. Home shows the balance, Send, Receive and Mint, then Tokens and Collectibles as two tabs: QTC carries the Quantus symbol, every token its creator's logo from the Qlyphs app over the same drawn emblem the app shows, and a token's value in QTC when it has a last sale. A token opens a detail with Send, Receive, its price, what its creator wrote on Qlyphs (a short description and links to its website, X and Telegram, checked as docs/extension/SECURITY.md describes) and its page on Qlyphs: the price per whole token of its latest trade on Qlyphs (sales and lot mints, as the Qlyphs app counts them), its change over 1D, 1W, 1M or all trades (the shortest period with two trades first) and a step chart, read from the indexer; the token's value in QTC then uses that price. QTC's page shows its market price in US dollars from CoinGecko, with its change and chart over 1D, 1W, 1M or 1Y. The total balance is then in dollars, QTC and every token with a price together, with its change over 24 hours; each holding shows its value in dollars and its change (on a test network, at the mainnet price of QTC). Without the price the total reads in QTC. The eye hides balances and shows itself struck through while they are hidden. A token page lists its asset ID shortened, with Copy, instead of under the balance; a Quark or an item has Send as its one action. Settings → Advanced → **Show prices in US dollars** turns CoinGecko off. Collectibles holds everything that is not a token. A Quark stands alone (1 of 1); a collection is a set of numbered items. So Collectibles shows Collections first: one card per collection the account holds items of or created, with a mosaic of four items (or its one item, or the collection's cover), how many it holds or Created by you, as the Qlyphs app names, numbers and draws them. Quarks follow: those that belong to no collection. A card opens the collection's page (what the account holds of its supply, then each item by number and rarity rank, and the collection on Qlyphs), or its item when it holds one. An item opens the same detail as a Quark, as `#7 of 500` with its Quark number, its traits as cards, its rarity rank and its page on Qlyphs; Back returns to the collection, and Send names the item and the Quark that moves. A Quark that is a collection document but not an item (a mint the collection has not counted yet, because it is not final or its rules refused it, or a creator's deploy, list or art) is listed on its collection's page under Quarks of this collection, by its role instead of raw JSON; a creator without items yet gets Mint on Qlyphs there. Explore also lists the collections on Qlyphs, busiest first, with minted against supply (or the count of an open edition); one opens its page on Qlyphs. Only Quarks the indexer lists for the account are shown there (docs/extension/SECURITY.md). Explore lists the five busiest Qlyphs tokens still minting and the five busiest collections, ranked, with See all for the rest (a search lists every match). Each token is one line, read from the indexer: the share minted, the lot price and, near a price step, when and by how much it rises; a line opens the token's page on Qlyphs to mint. Activity is grouped by day, with the amount and status of each operation on the right (for a creation, deploy or mint, what it cost as its review showed it: the Qlyphs fee, native charges and the network fee estimate, itemised on its page; none once it failed; for one recorded before the wallet kept its charges, the Qlyphs fee comes from the fixed mint fee or the indexer's public fee schedule at its block); Settings → Advanced → **Clear activity** removes the account's finished operations from this browser, after a confirmation; an operation shows its token's mark (a mint recorded before 0.9.0 is matched to its token by symbol in the Explore catalogue) and opens a page of its own, as other wallets show it: its picture (the Quark a creation made, with a link to it), the amount and its dollar value, then cards for the details (where it stands, the date, recipient and sender, the network), the fees (Qlyphs fee, native charges, network fee estimate and total, rounded up to six decimals) and the chain (its block, located by the indexer, and the transaction ID), and the explorer. A refusal shows its reason. Send and Receive open as full screens with a back control. Every size comes from one set of tokens (4 px spacing grid, 16 px gutter, 44 px fields, 48 px actions, 11 px minimum text) shared by every screen. Reviews use a plain transaction heading and amount, a full recipient address with Copy, exact fee estimates and an estimated QTC total for native sends. Reviews show the essentials: the token's mark, what is done, nonzero fees and deposits, and the signing account by name and short address; zero-value ancillary fees fold away. A mint session review shows only its lots, its maximum cost (Qlyphs fees and native tickets, an exact cap), its network fee estimate including tips (the fee sheet's row), a countdown to when signing stops and the account. Settings → Advanced → **Show transaction details** (off by default, per browser) adds the token's full ID, the signing account's full address and genesis, every session limit and rule, the review's expiry and the raw payload. A session's progress shows the current payment, the spend and the stop time, with the counts under Details. In Activity a mint is named by its token (Mint GLYPH); its lot and amount are in its detail sheet. Reject/Approve remain outside the internally scrolling details at every supported size.

Network identity comparison is independent of JSON key order, including after Chrome reloads persisted storage. Real changes to genesis, runtime or activation remain blocked. A mismatch triggers an automatic read-only comparison of saved and connected genesis, runtime and activation. If the saved network is available again, balances must pass another pinned-network check before the alert clears. Otherwise the warning distinguishes a different chain from changed runtime/configuration, with full details available. Diagnostics validate the local services without repinning the wallet; genuine mismatches remain blocked. Verification errors retain their sanitised cause and failing stage. The UI compares its version with the background worker, flags partial updates, and offers Reload extension without deleting storage or replacing the saved network; reloading locks the wallet.

Chrome opens a native side panel by default, keeping the wallet visible when switching web tabs. While the panel shows the wallet in the window of the asking site, a site's request (connect, transaction, sign-in or mint session) opens in the panel, which returns to the wallet once it is answered; closing the panel during a mint session stops signing. Otherwise the request opens in its own small window at the top right of the browser window (see [SECURITY.md](../../docs/extension/SECURITY.md)). Settings → Open wallet in switches between the side panel and the popup, and persists across browser worker restarts. Chrome controls the resizable panel width; the layout adapts to the available width and full browser height. Firefox retains the popup.

The popup requests 360 × 600 pixels and fits the height Chrome actually provides on smaller screens. The outer shell stays fixed: the header and the bottom navigation never move, and only the content between them scrolls, with no visible scrollbar. In the side panel the wallet uses the full panel width on the same gutter. Opened in a tab (Settings → Open in a tab, or keys.qlyphs.com), the wallet is a centered, device-sized card; it fills the screen on phones. It uses Qlyphs / Quantus Void & Flare colors and bundled Geist fonts. Onboarding separates wallet choice, creation, phrase import and encrypted-backup restoration into compact screens with a fixed bottom action. Recovery starts with a privacy reminder, shows 12 numbered words per page, then asks for explicit acknowledgement. Core steps fit 360 × 498 and 360 × 600 popups without scrolling; content-only scrolling remains available for zoom and unusually short panels. Back navigation preserves drafts within a method and clears secrets when leaving it. Pointer transitions are subtle and interruptible; keyboard and reduced-motion navigation are immediate. No media, font or artwork is fetched remotely.

Activity includes an **Explorer** button and per-transaction links to the configured external web explorer. Transaction links include the selected network and full transaction hash. These pages provide public chain information and never approve wallet requests.

Transfer and receive screens use mobile-sized layouts: 44 px fields, 48 px primary actions, a centered title and a fixed bottom action. Only the form content scrolls when errors or a short viewport need extra room. Send offers one asset selector: native QTC and held assets are distinguished by their identifiers. The book in the recipient field lists the wallet's other accounts and the addresses this account sent to, with a search; choosing one fills the field, and an address of one of the wallet's accounts is named under it. Token rows and Quark tiles open Send with their asset preselected; changing assets clears the amount while preserving the recipient. The selected symbol, available balance, token decimals and exact command stay consistent through the approval screen, which shows the full asset ID for tokens and fees in QTC. An asset that disappears on refresh remains explicitly unavailable instead of silently switching to QTC. Full addresses, exact quantities and the approval step remain intact.

The wallet displays native/token balances rounded to at most three decimal places, with exact values on hover and positive dust shown as <0.001. Transfer entry and transaction reviews retain full precision. It includes session-local balance hiding, a receive QR encoding the full address, dedicated send/transfer views, activity status, site permissions, backup/recovery, and readable transaction approvals. Public metadata is always inserted as text. Private recovery words are removed when acknowledged, locked or the page closes. Passkey and notification controls are available only to the extension interface; dapps gain no new signing or key-access capability.

Optional passkeys unlock a separate local encrypted envelope using WebAuthn PRF, HKDF-SHA256 and AES-GCM. Setup and removal require the wallet password. Authentication runs in a dedicated extension tab so Chrome closing its toolbar popup does not interrupt the ceremony. A PRF-compatible authenticator is required; unsupported authenticators leave password access intact. The passkey envelope is bound to this wallet and extension origin, is local to this browser profile, and is excluded from encrypted backup exports. Keep the existing password and recovery material: syncing a passkey alone does not restore the wallet in another profile.

Chrome desktop notifications are off by default and request the optional `notifications` permission only when enabled. They report known finalization, failure or expiry of operations submitted by this wallet, with generic text that omits addresses and balances. They do not monitor incoming transfers or send email/Google account messages. Checks run about once a minute while the browser is running. Clicking a transaction notification opens that transaction in the configured external web explorer; it never approves a transaction. The delivery ledger suppresses duplicates across worker restarts and skips old completed operations on enable. Because it is persisted before delivery, a crash or OS suppression can lose an alert; saved wallet history remains the source of truth.

Platform references: [Chrome popup sizing](https://developer.chrome.com/docs/extensions/reference/api/action), [WebAuthn PRF](https://www.w3.org/TR/webauthn-3/#prf-extension), and [Chrome notifications](https://developer.chrome.com/docs/extensions/reference/api/notifications).

Display references: [MetaMask display modes](https://support.metamask.io/configure/wallet/language-settings-and-display/) and [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel).

Motion: destinations change immediately, with a short content fade; the selected destination is marked by its icon color. Keyboard navigation and reduced motion skip these animations; turning reduced motion on also stops cues already playing. The header and navigation stay fixed. Slow actions show local progress after 150 ms; fast actions avoid spinner flashes, and navigation remains available during reads. Copy confirmation appears on its control without covering balances. Native disclosures animate only where the browser supports intrinsic-size transitions.

Hover states use one palette per control, enabled only for fine pointers with hover support. Asset rows keep the same padding on hover and press; selected options retain their accent. Focus and disabled states take precedence.

`public/controls.css` owns interaction colors for both the wallet and explorer in the `controls` cascade layer; view layouts live in the preceding `views` layer. Keep new control variants in that shared file so rest, hover and press cannot fall back to conflicting view styles. Account option menus support arrow keys, Home/End, Escape and Tab. Transfer validation occupies the existing label row, keeps invalid borders visible through focus/hover, and blocks invalid amounts or addresses before requesting a review.

Onboarding uses short, keyboard-accessible screens, local BIP39 validation and backup schema/network checks before password entry. A failed backup password can be retried without choosing the file again. Recovery drafts remain only in the active view and are cleared on success, leaving the method, or closing the page.

### Wallets and derived accounts

The account name opens management while unlocked. **Add account** derives the next ML-DSA-87 account at `m/44'/189189'/account'/0'/0'` with the pinned official Quantus SDK. It reuses the wallet's encrypted root phrase and password, without generating or displaying another recovery phrase. Accounts are grouped by wallet and retain separate site grants and history. The installation limit is 20 accounts in total. One installation holds one recovery phrase: to use another, choose **Forgot password** on the unlock screen (it archives the current wallet) and create or import the other one. Installations that already hold several independent wallets from earlier versions keep them; the rules below still apply to them.

Legacy accounts keep index 0 and their exact address. Independent wallets keep their identities, backups, site grants and transaction histories. Storage becomes version 3 when derived accounts are added. A single password or passkey unlocks the installation, regardless of the selected account. Switching accounts or independent wallets verifies the target identity and cancels pending reviews without locking or extending the absolute deadline. In-flight signing/key operations block switching. Signing uses the selected account's derivation index and verifies the resulting signer before submission. Privileged UI requests carry the expected account.

A multi-account JSON export contains the encrypted root vault plus public account indices, names, identities and the selected index. Restoration re-derives every identity before persisting anything. Legacy v1/v2 single-account backups remain supported. These v3 grouped backups require this extension; they are not the official mobile wallet's backup format. With just the recovery phrase, import the wallet and use **Add account** in order to recreate its previous addresses; names and site permissions are not recovered from a phrase. Back up each independent wallet separately. The public derivation metadata can be edited by someone with file access, so it is always verified against the decrypted phrase; it grants no signing authority.

The normal unlock screen contains the welcome title and password form, with no account selector. The first saved wallet’s password becomes the installation password. Existing wallets with that password link automatically; wallets with different passwords require their old password once before common access is enabled. Failed linking writes can be retried without replacing an existing password vault. Newly added wallets are linked while the installation is unlocked. Password-protected backups retain their original passwords and remain independently portable; exporting a wallet does not export installation links. Keep each wallet’s backup password with its recovery records. Locking, expiry and worker restart close access to every wallet. Existing passkeys on the first wallet become installation passkeys; enroll an installation passkey from Settings to replace a passkey previously attached only to another wallet.
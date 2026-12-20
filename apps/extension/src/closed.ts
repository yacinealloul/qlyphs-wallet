/** Closed mode: the answers the wallet used to get from the Qlyphs service, produced from the public
 * node alone, so QTC can still be read and sent once that service is switched off. Only a QTC
 * transfer is prepared here; every other request is refused by name. */
import { fromHex, hex, requireThat } from '../../../packages/native/src/codec.ts';
import { blake2_128, blake2_256 } from '../../../packages/chain/src/codec/hash.ts';
import { ScaleReader } from '../../../packages/chain/src/codec/scale.ts';
import { quantusAddress } from '../../../packages/chain/src/codec/ss58.ts';
import { buildCall, json, parseCommand } from '../../native/src/commands.ts';
import { finalHeight, finalityDepth } from '../../native/src/network.ts';
import type { NetworkProfile, SigningContext } from '../../native/src/network.ts';
import { CLOSED_ERROR } from './closed-copy.ts';
import { PROTOCOL_LABEL } from './fees.ts';
import { PROFILE } from './profile.ts';

export { CLOSED_ERROR };

/** A read from the public node. */
export type Read = <T>(method: string, params?: unknown[]) => Promise<T>;
/** A signature over `call` that is never broadcast, only measured: a fee depends on the size of the
 * extrinsic, and every signature has the same size. */
export type SampleSign = (call: Uint8Array, context: SigningContext) => Promise<Uint8Array>;

/** `Balances.ExistentialDeposit` of the pinned runtime (0.001 QTC). A runtime this build does not
 * pin disables signing before any prepared transfer is built. */
const EXISTENTIAL_DEPOSIT = '1000000000';
/** Blocks a signed transfer stays valid: the same era the service used. */
const ERA_PERIOD = 256;
/** How long a prepared transfer waits to be signed, as the service allowed. */
const INTENT_LIFE_MS = 120_000;
const SYSTEM_ACCOUNT = '0x26aa394eea5630e07c48ae0c9558cef7b99d880ec681799c0cf30e8886371da9';
const HASH = /^0x[0-9a-f]{64}$/;
const BAD_ANSWER = 'RPC unavailable or invalid response';

interface Account {
  free: string;
  reserved: string;
  frozen: string;
}

const hash = (value: unknown): string => {
  requireThat(typeof value === 'string' && HASH.test(value), BAD_ANSWER);
  return value as string;
};
const height = (header: { number?: unknown }): number => {
  requireThat(typeof header?.number === 'string', BAD_ANSWER);
  const n = parseInt(header.number as string, 16);
  requireThat(Number.isSafeInteger(n) && n >= 0, BAD_ANSWER);
  return n;
};

/** `AccountInfo { nonce, consumers, providers, sufficients: u32, data: { free, reserved, frozen, … } }`;
 * an account the chain does not store holds nothing. */
function decodeAccount(raw: unknown): Account {
  if (raw === null) return { free: '0', reserved: '0', frozen: '0' };
  requireThat(typeof raw === 'string', BAD_ANSWER);
  try {
    const r = new ScaleReader(fromHex(raw as string));
    r.u32();
    r.bytes(12);
    const free = r.u128(),
      reserved = r.u128(),
      frozen = r.u128();
    return { free: free.toString(), reserved: reserved.toString(), frozen: frozen.toString() };
  } catch {
    throw Error(BAD_ANSWER);
  }
}

const query = (path: string): URL => new URL(path, 'https://closed.invalid');
const ownerOf = (url: URL): string => {
  const owner = url.searchParams.get('owner') ?? '';
  fromHex(owner, 32);
  return owner;
};

/** The service's `/api/*` routes the wallet still needs, answered from the node. */
export function closedService(
  read: Read,
  sample: SampleSign,
  pinned: NetworkProfile = PROFILE,
): (path: string, body?: unknown) => Promise<unknown> {
  requireThat(pinned.network === 'mainnet', 'Closed mode is a mainnet build');
  const profile = pinned;

  async function best(): Promise<{ number: number; hash: string }> {
    const at = hash(await read<string>('chain_getBlockHash'));
    return { number: height(await read<{ number?: unknown }>('chain_getHeader', [at])), hash: at };
  }
  async function finalized(top: number): Promise<{ number: number; hash: string }> {
    const node = hash(await read<string>('chain_getFinalizedHead'));
    const number = finalHeight(top, height(await read<{ number?: unknown }>('chain_getHeader', [node])), finalityDepth('mainnet'));
    return { number, hash: hash(await read<string>('chain_getBlockHash', [number])) };
  }
  async function account(owner: string, at?: string): Promise<Account> {
    const key = SYSTEM_ACCOUNT + hex(blake2_128(fromHex(owner, 32))).slice(2) + owner.slice(2);
    return decodeAccount(await read<unknown>('state_getStorage', at ? [key, at] : [key]));
  }

  async function status() {
    const head = await best();
    const final = await finalized(head.number);
    return {
      ready: true,
      network: 'mainnet',
      protocol: PROTOCOL_LABEL,
      mainnetEnabled: true,
      manifest: {
        format: 1,
        genesis: profile.genesis,
        activation: { ...profile.activation },
        runtimeHash: profile.runtime.codeHash,
        network: 'mainnet',
      },
      head: head.number,
      finalized: final.number,
      checkpoint: final.hash,
      lastSync: Date.now(),
      error: null,
    };
  }
  async function balance(owner: string) {
    const head = await best();
    const final = await finalized(head.number);
    const [now, then] = await Promise.all([account(owner), account(owner, final.hash)]);
    return { ...now, finalized: { free: then.free, frozen: then.frozen } };
  }
  async function prepare(body: unknown) {
    const input = (body ?? {}) as { owner?: unknown; command?: unknown };
    const owner = String(input.owner);
    fromHex(owner, 32);
    // The wallet hands over its parsed command (amounts are bigints); the service read it from JSON.
    const command = parseCommand(JSON.parse(json(input.command)));
    requireThat(command.kind === 'sendQtc', CLOSED_ERROR);
    const call = buildCall(profile.genesis, owner, 0n, command);
    const anchor = await best();
    const nonce = Number(await read<number>('system_accountNextIndex', [quantusAddress(fromHex(owner, 32))]));
    requireThat(Number.isSafeInteger(nonce) && nonce >= 0, BAD_ANSWER);
    const context: SigningContext = {
      genesisHash: profile.genesis,
      specVersion: profile.runtime.specVersion,
      transactionVersion: profile.runtime.transactionVersion,
      nonce,
      tip: '0',
      period: ERA_PERIOD,
      blockNumber: anchor.number,
      blockHash: anchor.hash,
    };
    const info = await read<{ partialFee?: unknown }>('payment_queryInfo', [hex(await sample(call, context)), anchor.hash]);
    requireThat(typeof info?.partialFee === 'string' && /^(0|[1-9]\d{0,38})$/.test(info.partialFee), BAD_ANSWER);
    const now = Date.now();
    return {
      id: crypto.randomUUID(),
      owner,
      callHex: hex(call),
      context,
      createdAt: now,
      expiresAt: now + INTENT_LIFE_MS,
      label: command.kind,
      sequence: '0',
      costs: {
        networkFee: info.partialFee,
        nativeFee: '0',
        deposit: '0',
        platformFee: '0',
        existentialDeposit: EXISTENTIAL_DEPOSIT,
        at: anchor.hash,
        estimate: true,
      },
    };
  }
  /** The transfer the wallet signed goes to the node as it is; the answer must name its hash. */
  async function submit(body: unknown) {
    const raw = String((body as { raw?: unknown } | undefined)?.raw);
    const sent = hex(blake2_256(fromHex(raw)));
    const returned = await read<string>('author_submitExtrinsic', [raw]);
    requireThat(typeof returned === 'string' && returned.toLowerCase() === sent, BAD_ANSWER);
    return { hash: sent, status: 'submitted' };
  }

  return async (path, body) => {
    const url = query(path);
    switch (url.pathname) {
      case '/api/status':
        return status();
      case '/api/balance':
        return balance(ownerOf(url));
      case '/api/state':
        ownerOf(url);
        // No QLYP asset is listed: the account is shown with its QTC only.
        return { status: await status(), assets: [], offers: [], pairs: [], sequence: '0', more: false };
      case '/api/prepare':
        return prepare(body);
      case '/api/submit':
        return submit(body);
      default:
        throw Error(CLOSED_ERROR);
    }
  };
}

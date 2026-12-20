/** Native OpenSSL ML-DSA signing. The browser verifier uses a different implementation. */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  randomBytes,
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fromHex, hex, requireThat } from '../../../../packages/native/src/codec.ts';
import { checkRules, LEGACY_RULES } from '../../../../packages/native/src/protocol.ts';
import type { Rules } from '../../../../packages/native/src/protocol.ts';
import {
  canonical,
  keyId,
  policy,
  PROTOCOL,
  stateRoot,
  statementBytes,
  tipStatementBytes,
  hash512,
  MAX_TTL_MS,
} from './checkpoint.ts';
import type { Policy, Snapshot, Statement, Attestation, TrustKey } from './checkpoint.ts';
import { MAX_VIEW_BYTES, viewBytes, viewRoot, viewStatementBytes } from './view.ts';
import type { StateView, ViewAttestation, ViewStatement } from './view.ts';
const SPKI = Buffer.from('30820a32300b060960864801650304031303820a2100', 'hex');
export function rawPublic(key: KeyObject): string {
  const k = key.type === 'private' ? createPublicKey(key) : key;
  requireThat(k.asymmetricKeyType === 'ml-dsa-87', 'ML-DSA-87 key required');
  const der = k.export({ format: 'der', type: 'spki' });
  requireThat(
    der.length === SPKI.length + 2592 && der.subarray(0, SPKI.length).equals(SPKI),
    'noncanonical ML-DSA-87 SPKI',
  );
  return hex(der.subarray(SPKI.length));
}
export function signingKey(keyFile: string, passphraseFile: string): KeyObject {
  for (const file of [keyFile, passphraseFile]) {
    const st = statSync(file);
    requireThat(
      st.isFile() && (st.mode & 0o077) === 0,
      'signing secrets must have private permissions',
    );
  }
  const passphrase = readFileSync(passphraseFile);
  try {
    const key = createPrivateKey({ key: readFileSync(keyFile), format: 'pem', passphrase });
    rawPublic(key);
    return key;
  } finally {
    passphrase.fill(0);
  }
}
/** How long a new witness key stays valid. Every wallet release compiles the policy that lists
 * the keys, so the lifetime sets how often a wallet release is due just to keep attested
 * operations running. */
const KEY_LIFETIME_MS = 180 * 86_400_000;
/** Development/admin provisioning only. Writes encrypted PKCS8, never logs a secret. */
export function createKeyFiles(
  directory: string,
  operator: string,
  now = Date.now(),
): { entry: TrustKey; keyFile: string; passphraseFile: string } {
  requireThat(/^[a-z0-9-]{1,32}$/.test(operator), 'operator');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const passphrase = randomBytes(32);
  const { privateKey, publicKey } = generateKeyPairSync('ml-dsa-87');
  const keyFile = resolve(directory, `${operator}.pem`),
    passphraseFile = resolve(directory, `${operator}.passphrase`);
  try {
    writeFileSync(
      keyFile,
      privateKey.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase }),
      { mode: 0o600, flag: 'wx' },
    );
    writeFileSync(passphraseFile, passphrase, { mode: 0o600, flag: 'wx' });
  } finally {
    passphrase.fill(0);
  }
  const pk = rawPublic(publicKey);
  return {
    entry: {
      operator,
      keyId: keyId(pk),
      publicKey: pk,
      notBefore: now - 60000,
      notAfter: now + KEY_LIFETIME_MS,
      revoked: false,
    },
    keyFile,
    passphraseFile,
  };
}
/** The reducer's sources, in the order rulesHash reads them: protocol.ts and every module it
 * imports, directly or not. A test holds this list to that import closure, so a new reducer module
 * cannot be left out of the policy. */
export const RULE_SOURCES: readonly string[] = Object.freeze([
  'packages/native/src/codec.ts',
  'packages/native/src/protocol.ts',
  'packages/native/src/progressive-mint.ts',
  'packages/native/src/sha512.ts',
  'packages/native/src/fee-schedule.ts',
  'packages/native/src/tickers.ts',
  'packages/native/src/blake2b.ts',
  'packages/native/src/curve-v3.ts',
  'packages/native/src/curve-v3-reducer.ts',
  'packages/native/src/draft.ts',
  'packages/native/src/holdings.ts',
  'packages/native/src/migration.ts',
]);
/** Binds the installed rule sources and the configured activations: witnesses that would read
 * the same blocks differently cannot share a policy. */
export function rulesHash(root = resolve('../..'), rules: Rules = LEGACY_RULES): string {
  return hash512('Qlyphs/QPA1/rules-source', [
    ...RULE_SOURCES.map((file) => readFileSync(resolve(root, file), 'utf8')),
    canonical(checkRules(rules)),
  ]);
}
export function loadPolicy(file: string, rules: Rules = LEGACY_RULES): Policy {
  const p = policy(JSON.parse(readFileSync(file, 'utf8')));
  requireThat(
    p.rulesHash === rulesHash(undefined, rules),
    'policy differs from installed protocol',
  );
  return p;
}
/** The policy key of `operator` that `key` is, live for a statement issued `now`. */
function signerKey(p: Policy, operator: string, key: KeyObject, now: number): TrustKey {
  const pk = rawPublic(key),
    k = p.keys.find((k) => k.operator === operator && k.publicKey === pk);
  requireThat(
    k && !k.revoked && k.notBefore <= now && k.notAfter > now + 1000,
    'signer not authorized',
  );
  return k;
}
export function attest(
  snapshot: Snapshot,
  parentHash: string,
  challenge: string,
  p: Policy,
  operator: string,
  key: KeyObject,
  now = Date.now(),
  kind: 'final' | 'tip' = 'final',
): Attestation {
  policy(p, now);
  fromHex(challenge, 32);
  fromHex(parentHash, 32);
  const k = signerKey(p, operator, key, now);
  const statement: Statement = {
    format: 1,
    protocol: PROTOCOL,
    policyVersion: p.version,
    genesis: p.genesis,
    activation: p.activation,
    runtimeHash: p.runtimeHash,
    rulesHash: p.rulesHash,
    height: snapshot.height,
    blockHash: snapshot.hash,
    parentHash,
    stateRoot: stateRoot(snapshot),
    challenge,
    issuedAt: now,
    expiresAt: Math.min(now + MAX_TTL_MS, k.notAfter, p.validUntil),
    operator,
    keyId: k.keyId,
  };
  const bytes = kind === 'final' ? statementBytes(statement) : tipStatementBytes(statement);
  return { statement, signature: hex(sign(null, bytes, key)) };
}
/** A view statement: `view` read from the state whose whole root is `stateRoot`, at a finalized
 * checkpoint or at a best block (`finality`). A view larger than MAX_VIEW_BYTES is never signed. */
export function attestView(
  view: StateView,
  stateRoot: string,
  parentHash: string,
  challenge: string,
  p: Policy,
  operator: string,
  key: KeyObject,
  finality: 'final' | 'tip',
  now = Date.now(),
): ViewAttestation {
  policy(p, now);
  fromHex(challenge, 32);
  fromHex(parentHash, 32);
  fromHex(stateRoot, 64);
  requireThat(viewBytes(view) <= MAX_VIEW_BYTES, 'view too large');
  const k = signerKey(p, operator, key, now);
  const statement: ViewStatement = {
    format: 1,
    protocol: PROTOCOL,
    policyVersion: p.version,
    genesis: p.genesis,
    activation: p.activation,
    runtimeHash: p.runtimeHash,
    rulesHash: p.rulesHash,
    finality,
    height: view.height,
    blockHash: view.hash,
    parentHash,
    stateRoot,
    viewRoot: viewRoot(view),
    challenge,
    issuedAt: now,
    expiresAt: Math.min(now + MAX_TTL_MS, k.notAfter, p.validUntil),
    operator,
    keyId: k.keyId,
  };
  return { statement, signature: hex(sign(null, viewStatementBytes(statement), key)) };
}
export function sameScope(a: Policy, b: Policy): boolean {
  const scope = (p: Policy) => ({
    genesis: p.genesis,
    activation: p.activation,
    rulesHash: p.rulesHash,
    runtimeHash: p.runtimeHash,
  });
  return canonical(scope(a)) === canonical(scope(b));
}

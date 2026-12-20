import { policy } from '../native/src/pq/checkpoint.ts';
import { rulesHash } from '../native/src/pq/node.ts';
import { DEV_RUNTIME_HASH, DEVELOPMENT, mainnetProfile, progressiveRules } from '../native/src/network.ts';
import { mainnetReviewed, mainnetRules } from '../../packages/native/src/protocol.ts';
import { licenseNotices } from '../extension/licenses.mjs';
import { createRequire } from 'node:module';
import { readFile, writeFile, copyFile, mkdir, rm, readdir } from 'node:fs/promises';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
// The unchanged extension sources are built for the web; only three modules are swapped.
const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here);
// No install of our own: esbuild, geist and the wasm SDK come from the extension's tree.
const require = createRequire(new URL('../extension/package.json', import.meta.url));
const { build } = require('esbuild');
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const profile = process.env.QLYPHS_KEYS_PROFILE ?? 'development';
if (!['development', 'production'].includes(profile))
  throw Error('QLYPHS_KEYS_PROFILE must be development or production');
const production = profile === 'production';
// Mirrors apps/extension/build.mjs QLYPHS_EXTENSION_NETWORK. A production (public HTTPS) keys build
// is mainnet or testnet; development serves on localhost and may sign for either network.
// `testnet` serves a development network in public: the development profile, so it never signs for
// the mainnet genesis, with every endpoint named explicitly and reached over HTTPS.
const networkName = process.env.QLYPHS_KEYS_NETWORK ?? (production ? 'mainnet' : 'development');
if (!['development', 'testnet', 'mainnet', 'switchable'].includes(networkName))
  throw Error('QLYPHS_KEYS_NETWORK must be development, testnet, mainnet or switchable');
if (production && networkName !== 'mainnet' && networkName !== 'testnet')
  throw Error('A production keys build is mainnet or testnet; the development network is local');
const switchable = networkName === 'switchable';
const mainnet = networkName === 'mainnet';
const testnet = networkName === 'testnet';
const withMainnet = mainnet || switchable;
// A closed release (the service behind the wallet is switched off) reads and sends QTC through the public
// node alone, as a plain QTC wallet; it is a fixed mainnet build, as in the extension.
const closed = process.env.QLYPHS_KEYS_CLOSED === '1';
if (closed && !mainnet) throw Error('QLYPHS_KEYS_CLOSED=1 needs QLYPHS_KEYS_NETWORK=mainnet');
// Hosted services are reached over public HTTPS; a local development network over loopback HTTP.
const publicEndpoints = withMainnet || testnet;
// Trusted public pins are embedded at build time, never accepted from an API/dapp. The mainnet
// lock: no pins file, no mainnet (or switchable) build.
if (withMainnet && !process.env.QLYPHS_KEYS_PINS)
  throw Error('A mainnet build requires QLYPHS_KEYS_PINS (genesis, runtime and activation pins)');
if (!withMainnet && process.env.QLYPHS_KEYS_PINS)
  throw Error('QLYPHS_KEYS_PINS is only read with QLYPHS_KEYS_NETWORK=mainnet or switchable');
const mainnetPins = withMainnet
  ? mainnetProfile(JSON.parse(await readFile(process.env.QLYPHS_KEYS_PINS, 'utf8')))
  : null;
const networkProfile = withMainnet ? mainnetPins : DEVELOPMENT;
// A mainnet wallet carries a witness policy only once the progressive and fee activation is
// reviewed, and only in a mainnet build: one policy cannot serve both networks of a switchable build.
if (withMainnet && process.env.NATIVE_PQ_POLICY_FILE && (switchable || !mainnetReviewed()))
  throw Error('PQ witnesses are not validated on mainnet yet; build without NATIVE_PQ_POLICY_FILE');
if (
  switchable &&
  ['QLYPHS_KEYS_API', 'QLYPHS_KEYS_RPC', 'QLYPHS_KEYS_EXPLORER', 'QLYPHS_KEYS_DAPP_ORIGINS'].some(
    (name) => process.env[name] !== undefined,
  )
)
  throw Error('A switchable build uses the default endpoints of each network; unset QLYPHS_KEYS_* overrides');
// The development rules the witnesses run; their fee schedule is compiled in (QLYPHS_FEE_RULES) so
// the wallet prices with the schedule its policy binds. Mainnet reads only the reviewed release.
if (mainnet && process.env.NATIVE_FEE_SCHEDULE)
  throw Error('A mainnet build takes its fee schedule from the reviewed release; unset NATIVE_FEE_SCHEDULE');
const developmentRules = mainnet
  ? null
  : progressiveRules(
      'development',
      process.env.NATIVE_PROGRESSIVE_FROM,
      process.env.NATIVE_PROGRESSIVE_V2_FROM,
      process.env.NATIVE_FEE_SCHEDULE,
      process.env.NATIVE_CURVE_V3,
    );
const feeRules = developmentRules?.feeSchedule ?? null;
// The curve activation the witnesses run, compiled in (QLYPHS_CURVE_RULES) like the fee schedule:
// the wallet derives every pool address from it. Mainnet has none.
if (mainnet && process.env.NATIVE_CURVE_V3)
  throw Error('Mainnet has no progressive-mint-v3 activation; unset NATIVE_CURVE_V3');
const curveRules = developmentRules?.curveV3 ?? null;
const pqPolicy = process.env.NATIVE_PQ_POLICY_FILE
  ? policy(JSON.parse(await readFile(process.env.NATIVE_PQ_POLICY_FILE, 'utf8')))
  : null;
if (
  pqPolicy &&
  withMainnet &&
  // The mainnet policy binds the pinned network and the reviewed progressive activation.
  (pqPolicy.genesis !== mainnetPins.genesis ||
    pqPolicy.activation.height !== mainnetPins.activation.height ||
    pqPolicy.activation.hash !== mainnetPins.activation.hash ||
    pqPolicy.runtimeHash !== mainnetPins.runtime.codeHash ||
    pqPolicy.rulesHash !== rulesHash(undefined, mainnetRules()) ||
    process.env.NATIVE_PROGRESSIVE_FROM ||
    process.env.NATIVE_PROGRESSIVE_V2_FROM ||
    process.env.NATIVE_FEE_SCHEDULE)
)
  throw Error('PQ policy does not match the mainnet pins and the reviewed protocol');
if (
  pqPolicy &&
  !withMainnet &&
  // The policy binds the witnesses' progressive activations and fee schedule too.
  (pqPolicy.rulesHash !== rulesHash(undefined, developmentRules) ||
    pqPolicy.runtimeHash !== DEV_RUNTIME_HASH ||
    pqPolicy.activation.height !== 0 ||
    pqPolicy.activation.hash !== pqPolicy.genesis)
)
  throw Error('PQ policy does not match the installed development protocol/runtime');
// A testnet build has no defaults: it names its own services and never falls back to hosted ones.
if (testnet) {
  const required = ['QLYPHS_KEYS_API', 'QLYPHS_KEYS_RPC', 'QLYPHS_KEYS_EXPLORER', 'QLYPHS_KEYS_DAPP_ORIGINS'];
  if (production) required.push('QLYPHS_KEYS_ORIGIN');
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw Error(`A testnet build names all its endpoints; missing ${missing.join(', ')}`);
}
const env = (name, fallback) => process.env[name] ?? fallback;
const MAINNET_KEYS_ORIGIN = 'https://keys.qlyphs.com';
// Same defaults as the extension: hosted services on mainnet, local ones on development.
const MAINNET_DEFAULTS = {
  api: 'https://indexer.qlyphs.com',
  // The Qlyphs mainnet node first; the public Quantus node only when it cannot be reached.
  rpc: 'https://rpc.qlyphs.com',
  rpcFallback: 'https://rpc1-mainnet.quantus.com',
  explorer: 'https://qlyphs.com/explorer',
  // The Qlyphs app and the OTC, as in the extension, then partner applications.
  dapps: ['https://app.qlyphs.com', 'https://otc.qlyphs.com', 'https://x.rhea.finance', 'https://app.rhea.finance'],
};
const demoOrigin = 'http://localhost:4411';
const DEV_DEFAULTS = {
  api: 'http://127.0.0.1:4400',
  rpc: 'http://127.0.0.1:9955',
  explorer: 'http://localhost:3000/explorer',
  dapps: ['http://127.0.0.1:4400', 'http://127.0.0.1:4401', 'http://127.0.0.1:4402', 'http://127.0.0.1:4403',
    'http://localhost:3001', 'http://127.0.0.1:3001', demoOrigin],
};
// A closed release has no node of its own to prefer: it reads the public Quantus node.
const defaults = closed
  ? { ...MAINNET_DEFAULTS, rpc: MAINNET_DEFAULTS.rpcFallback, rpcFallback: null }
  : withMainnet
    ? MAINNET_DEFAULTS
    : DEV_DEFAULTS;
const api = env('QLYPHS_KEYS_API', defaults.api);
const rpc = env('QLYPHS_KEYS_RPC', defaults.rpc);
// Empty QLYPHS_KEYS_RPC_FALLBACK turns the fallback off; a testnet build has none unless it names one.
const rpcFallback = env('QLYPHS_KEYS_RPC_FALLBACK', defaults.rpcFallback ?? '') || null;
if (rpcFallback === rpc) throw Error('QLYPHS_KEYS_RPC_FALLBACK must differ from QLYPHS_KEYS_RPC');
const explorer = env('QLYPHS_KEYS_EXPLORER', defaults.explorer);
const keysOrigin = env('QLYPHS_KEYS_ORIGIN', production ? MAINNET_KEYS_ORIGIN : 'http://localhost:4410');
const dapps = process.env.QLYPHS_KEYS_DAPP_ORIGINS
  ? JSON.parse(process.env.QLYPHS_KEYS_DAPP_ORIGINS)
  : withMainnet
    ? defaults.dapps
    : // The API origin serves the QLYP app in development.
      [...new Set([api, ...defaults.dapps])];
const loopback = ['localhost', '127.0.0.1', '[::1]'];
const exact = (value) => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
};
const isLoopbackHttp = (value) => exact(value) && value.startsWith('http:') && loopback.includes(new URL(value).hostname);
const isPublicHttps = (value) => exact(value) && value.startsWith('https:') && !loopback.includes(new URL(value).hostname);
const checkList = (list) => {
  if (
    !Array.isArray(list) ||
    list.length < 1 ||
    list.length > 16 ||
    list.some((origin) => typeof origin !== 'string') ||
    new Set(list).size !== list.length ||
    list.includes(keysOrigin)
  )
    throw Error('Dapp origins must be a unique list of 1 to 16 exact origins, excluding the keys origin');
};
// Endpoints follow the network (mainnet and testnet: public HTTPS; development: loopback HTTP),
// dapps too.
const checkNetwork = (onPublic, values) => {
  for (const value of values)
    if (!(onPublic ? isPublicHttps(value) : isLoopbackHttp(value)))
      throw Error(
        onPublic
          ? `A ${testnet ? 'testnet' : 'mainnet'} build only accepts exact public HTTPS origins: ${value}`
          : `A development build only accepts exact loopback HTTP origins: ${value}`,
      );
};
checkList(dapps);
// The Qlyphs app: token logos are read from it and its token pages opened. One of the dapp origins.
const platformOf = (list, override) => {
  const value = override ?? list.find((o) => /^https:\/\/app\./.test(o) || o === 'http://127.0.0.1:4403') ?? list[0];
  if (!list.includes(value)) throw Error(`The Qlyphs app origin must be one of the dapp origins: ${value}`);
  return value;
};
const platform = platformOf(dapps, process.env.QLYPHS_KEYS_PLATFORM);
checkNetwork(publicEndpoints, [api, rpc, ...(rpcFallback ? [rpcFallback] : []), ...dapps]);
// A testnet wallet stays apart from the mainnet one: its own origin, so its own storage and
// passkeys, and none of the hosted mainnet services or dapps.
if (testnet)
  for (const value of [keysOrigin, api, rpc, rpcFallback, ...dapps])
    if ([MAINNET_KEYS_ORIGIN, MAINNET_DEFAULTS.api, MAINNET_DEFAULTS.rpc, MAINNET_DEFAULTS.rpcFallback, ...MAINNET_DEFAULTS.dapps].includes(value))
      throw Error(`A testnet build cannot use the mainnet origin ${value}`);
if (!(production ? isPublicHttps(keysOrigin) : isLoopbackHttp(keysOrigin)))
  throw Error(`The ${profile} keys origin must be an exact ${production ? 'public HTTPS' : 'loopback HTTP'} origin`);
if (!production && new URL(keysOrigin).hostname === '127.0.0.1')
  throw Error('Use localhost for the keys origin: an IP address is not a valid passkey rpId');
const checkExplorer = (value, onPublic) => {
  const u = new URL(value);
  if (u.username || u.password || u.search || u.hash ||
      !(u.protocol === 'https:' || (!onPublic && u.protocol === 'http:' && loopback.includes(u.hostname))))
    throw Error(`Explorer must be an HTTPS URL${onPublic ? '' : ' or a local HTTP URL'} without credentials, query or fragment`);
};
checkExplorer(explorer, publicEndpoints);
// `switchable`: both networks compiled in, the user picks one in Settings (config.ts). Local only.
const networks = switchable
  ? {
      development: {
        api: DEV_DEFAULTS.api,
        rpc: DEV_DEFAULTS.rpc,
        dapps: DEV_DEFAULTS.dapps,
        platform: platformOf(DEV_DEFAULTS.dapps),
        explorer: DEV_DEFAULTS.explorer,
        profile: DEVELOPMENT,
      },
      mainnet: { api, rpc, ...(rpcFallback ? { rpcFallback } : {}), dapps, platform, explorer, profile: mainnetPins },
    }
  : null;
if (networks) {
  checkList(networks.development.dapps);
  checkNetwork(false, [networks.development.api, networks.development.rpc, ...networks.development.dapps]);
}
const everyApi = networks ? [networks.mainnet.api, networks.development.api] : [api];
const everyRpc = [...(networks ? [networks.mainnet.rpc, networks.development.rpc] : [rpc]), ...(rpcFallback ? [rpcFallback] : [])];
const everyDapp = networks ? [...new Set([...networks.mainnet.dapps, ...networks.development.dapps])] : dapps;
const everyPlatform = networks ? [networks.mainnet.platform, networks.development.platform] : [platform];
if (everyDapp.length > 16) throw Error('At most 16 dapp origins across networks');
// The pages and the worker call the API and the RPC cross-origin (the extension skips CORS through
// host_permissions; a web page cannot). A public endpoint (mainnet or testnet) that does not answer a
// CORS preflight for the keys origin leaves every status, fee, review and submit call failing, so a
// production build refuses it and any other build with public endpoints warns. apps/native only
// allows the origins it is told to (NATIVE_EXTENSION_ORIGINS).
// QLYPHS_KEYS_SKIP_CORS_CHECK=1 skips it (offline build); the deploy must then check it by hand.
const corsProblem = async (endpoint, path) => {
  try {
    const url = new URL(path, endpoint);
    const pre = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        Origin: keysOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
      signal: AbortSignal.timeout(10_000),
    });
    const allow = pre.headers.get('access-control-allow-origin');
    if (!pre.ok || !(allow === keysOrigin || allow === '*'))
      return `preflight ${url} from ${keysOrigin} answered ${pre.status}, allow-origin ${allow ?? 'none'}`;
    return null;
  } catch (error) {
    return `preflight ${endpoint} failed: ${error.message}`;
  }
};
if (publicEndpoints) {
  const publicApi = networks ? networks.mainnet.api : api;
  const publicRpc = networks ? networks.mainnet.rpc : rpc;
  if (process.env.QLYPHS_KEYS_SKIP_CORS_CHECK === '1')
    console.warn(`WARNING: CORS check skipped; verify ${publicApi} and ${publicRpc} allow ${keysOrigin} before deploying`);
  else {
    // A closed release never calls the API, which may be gone: only the node has to answer.
    const checks = closed ? [corsProblem(publicRpc, '/')] : [corsProblem(publicApi, '/api/status'), corsProblem(publicRpc, '/')];
    if (rpcFallback) checks.push(corsProblem(rpcFallback, '/'));
    const problems = (await Promise.all(checks)).filter(Boolean);
    if (problems.length) {
      const text = `Qlyphs Keys at ${keysOrigin} cannot reach its ${testnet ? 'testnet' : 'mainnet'} endpoints:\n  ${problems.join('\n  ')}\n` +
        `The API must allow this exact origin (apps/native accepts only extension origins today).`;
      if (production) throw Error(text);
      console.warn('WARNING: ' + text);
    }
  }
}
const sdkDir = dirname(require.resolve('@quantus-network/wasm/package.json'));
const sdk = JSON.parse(await readFile(resolve(sdkDir, 'package.json'), 'utf8'));
if (sdk.version !== '1.0.0')
  throw Error(
    'SDK changed; revalidate legacy derivation and regenerate matching glue before building',
  );
const binary = await readFile(resolve(sdkDir, 'pkg/quantus_wasm_bg.wasm'));
const binaryHash = createHash('sha256').update(binary).digest('hex');

const ext = resolve(here, '../extension/src');
const own = resolve(here, 'src');
const swap = (map) => ({
  name: 'keys-swap',
  setup(b) {
    b.onResolve({ filter: /^\.\/(browser|passkeys)\.ts$/ }, (args) => {
      if (args.importer.startsWith(own + sep)) return undefined;
      const abs = resolve(args.resolveDir, args.path);
      for (const [name, file] of Object.entries(map))
        if (abs === resolve(ext, name)) return { path: resolve(own, file) };
      return undefined;
    });
  },
});
// Every build of one version reports the same version, so pages and the shared wallet worker also
// compare a build id: a hash of the three wallet bundles, written into them after bundling in
// place of this marker. It depends only on the bundles, so the build stays reproducible.
const BUILD_MARKER = 'qlyphs-build-id-pending';
const define = {
  QLYPHS_VERSION: JSON.stringify(version),
  QLYPHS_BUILD: JSON.stringify(BUILD_MARKER),
  QLYPHS_API: JSON.stringify(api),
  QLYPHS_RPC: JSON.stringify(rpc),
  QLYPHS_RPC_FALLBACK: JSON.stringify(rpcFallback),
  QLYPHS_DAPP_ORIGINS: JSON.stringify(dapps),
  QLYPHS_EXPLORER: JSON.stringify(explorer),
  QLYPHS_PLATFORM: JSON.stringify(platform),
  QLYPHS_PQ_POLICY: JSON.stringify(pqPolicy),
  QLYPHS_FEE_RULES: JSON.stringify(feeRules),
  QLYPHS_CURVE_RULES: JSON.stringify(curveRules),
  QLYPHS_KEYS_ORIGIN: JSON.stringify(keysOrigin),
  QLYPHS_NETWORK_PROFILE: JSON.stringify(networkProfile),
  QLYPHS_NETWORKS: JSON.stringify(networks),
  // A testnet release may adopt a new test chain after a reset (Settings never offers it on mainnet).
  QLYPHS_PUBLIC_TESTNET: JSON.stringify(testnet),
  QLYPHS_CLOSED: JSON.stringify(closed),
  // What the dapp SDK reports until the wallet names its network (a switchable build starts on
  // mainnet; a testnet build runs the development network).
  QLYPHS_KEYS_NETWORK: JSON.stringify(withMainnet ? 'mainnet' : 'development'),
};
const shared = {
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  legalComments: 'eof',
  define,
  metafile: true,
  logLevel: 'info',
};
const dist = resolve(here, 'dist');
const out = resolve(dist, 'keys');
const demo = resolve(dist, 'demo');
await rm(dist, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await mkdir(demo, { recursive: true });
const bundles = [
  ['background', 'src/worker.ts', { 'browser.ts': 'web-browser.ts' }],
  ['ui', 'src/ui-entry.ts', { 'browser.ts': 'page-browser.ts', 'passkeys.ts': 'passkeys.ts' }],
  ['connect', 'src/connect.ts', { 'browser.ts': 'page-browser.ts' }],
];
const metas = [];
for (const [name, entry, map] of bundles) {
  const { metafile } = await build({
    ...shared,
    entryPoints: { [name]: entry },
    outdir: out,
    plugins: [swap(map)],
  });
  const inputs = Object.keys(metafile.inputs).map((x) => resolve(here, x));
  for (const banned of ['browser.ts', 'passkeys.ts', ...(name === 'background' ? ['ui.ts'] : [])])
    if (inputs.includes(resolve(ext, banned)))
      throw Error(`${name}.js must not include extension/src/${banned}`);
  metas.push(metafile);
}
const walletBundles = bundles.map(([name]) => resolve(out, `${name}.js`));
const bundleHash = createHash('sha256');
for (const file of walletBundles) bundleHash.update(await readFile(file));
const buildId = bundleHash.digest('hex').slice(0, 16);
for (const file of walletBundles) {
  const source = await readFile(file, 'utf8');
  if (!source.includes(BUILD_MARKER)) throw Error(`${relative(here, file)} does not carry the build id`);
  await writeFile(file, source.replaceAll(BUILD_MARKER, buildId));
}
for (const [file, dir] of [['sdk', dist], ['sdk', demo], ['demo', demo]]) {
  const { metafile } = await build({ ...shared, entryPoints: { [file]: `src/${file}.ts` }, outdir: dir });
  if (Object.keys(metafile.inputs).some((x) => resolve(here, x).startsWith(ext + sep)))
    throw Error(`${file}.js must not include extension sources`);
}
for (const name of ['style.css', 'controls.css', ...[16, 32, 48, 128].map((n) => `icon-${n}.png`)])
  await copyFile(`../extension/public/${name}`, `${out}/${name}`);
for (const name of ['keys.css', 'connect.html']) await copyFile(`public/${name}`, `${out}/${name}`);
for (const name of ['demo.html', 'demo.css']) await copyFile(`public/${name}`, `${demo}/${name}`);
const geistDir = resolve(dirname(require.resolve('geist/font/sans')), '..');
for (const [family, file] of [
  ['geist-sans', 'Geist-Variable.woff2'],
  ['geist-mono', 'GeistMono-Variable.woff2'],
])
  await copyFile(resolve(geistDir, 'dist/fonts', family, file), `${out}/${file}`);
await copyFile(resolve(geistDir, 'LICENSE.txt'), `${out}/GEIST-LICENSE.txt`);
await writeFile(`${out}/quantus_wasm_bg.wasm`, binary);
let html = await readFile('../extension/public/ui.html', 'utf8');
for (const [from, to] of [
  // A switchable build drops the suffix at runtime on mainnet (network-copy.ts).
  [
    '<title>Qlyphs Wallet · Development</title>',
    mainnet ? '<title>Qlyphs Keys</title>' : `<title>Qlyphs Keys · ${testnet ? 'Testnet' : 'Development'}</title>`,
  ],
  [
    '<link rel="stylesheet" href="controls.css" />',
    '<link rel="stylesheet" href="controls.css" />\n    <link rel="stylesheet" href="keys.css" />\n    <link rel="icon" href="icon-32.png" />',
  ],
  [
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  ],
  ['Continues in a dedicated extension tab.', 'Continues in a dedicated tab.'],
  ['Only visible in this extension.', 'Only visible in this browser.'],
]) {
  if (html.split(from).length !== 2) throw Error(`ui.html changed; expected exactly one: ${from}`);
  html = html.replace(from, to);
}
await writeFile(`${out}/ui.html`, html);
for (const dir of [out, demo, dist])
  for (const name of (await readdir(dir)).filter((n) => n.endsWith('.js'))) {
    const source = await readFile(resolve(dir, name), 'utf8');
    if (/\beval\s*\(|new\s+Function\s*\(|\bimport\s*\(/.test(source))
      throw Error(`Unexpected dynamic code in ${relative(here, resolve(dir, name))}`);
  }
const license = await readFile(resolve(sdkDir, 'LICENSE'), 'utf8').catch(() => null);
if (!license) throw Error('Missing Quantus SDK license; review distribution before packaging');
await writeFile(`${out}/QUANTUS-LICENSE.txt`, license);
await writeFile(
  `${out}/THIRD-PARTY-LICENSES.txt`,
  await licenseNotices({ outputs: Object.assign({}, ...metas.map((m) => m.outputs)) }, sdkDir),
);
await writeFile(
  `${out}/BUILD.json`,
  JSON.stringify(
    {
      version,
      // What a Keys window compares with its own to find out that a newer build is live.
      build: buildId,
      profile,
      network: networkName,
      ...(withMainnet ? { pins: mainnetPins } : {}),
      ...(networks ? { networks } : {}),
      sdk: '@quantus-network/wasm@1.0.0',
      wasmSHA256: binaryHash,
      api,
      rpc,
      rpcFallback,
      explorer,
      keysOrigin,
      dappOrigins: everyDapp,
      // Every endpoint a page may reach on any compiled network (serve.mjs CSP connect-src).
      platform,
      // Plus CoinGecko for the QTC price in US dollars (extension src/qtc-price.ts): display only.
      connectOrigins: [...new Set([...everyApi, ...everyRpc, ...everyPlatform, 'https://api.coingecko.com'])],
      providerProtocolVersion: 2,
      pqPolicyVersion: pqPolicy?.version ?? null,
      pqRulesHash: pqPolicy?.rulesHash ?? null,
      format: 'QLYP-v1',
      scheme: 'ml-dsa-87',
      derivation: "m/44'/189189'/0'/0'/0'",
    },
    null,
    2,
  ) + '\n',
);
// Release manifest: one SHA-256 per served file, sorted, in `shasum -a 256` format. The build is
// deterministic, so anyone rebuilding this commit gets the same lines; the release hash is the
// SHA-256 of this file and names the whole release in one value (README.md, Verify a release).
const served = (await readdir(out)).sort();
const sums = [];
for (const name of served)
  sums.push(`${createHash('sha256').update(await readFile(`${out}/${name}`)).digest('hex')}  ${name}\n`);
await writeFile(`${out}/SHA256SUMS.txt`, sums.join(''));
const releaseHash = createHash('sha256').update(sums.join('')).digest('hex');
console.log(`Qlyphs Keys (${profile}, ${networkName}) built for ${keysOrigin}`);
console.log(`Build id: ${buildId}`);
console.log(`Release hash (SHA-256 of SHA256SUMS.txt): ${releaseHash}`);

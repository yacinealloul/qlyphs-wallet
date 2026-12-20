import { checkPayerBalance, checkQlyphsFee, FEES_UNVERIFIED_ERROR, nativeOutlay, PROTOCOL_LABEL, quoteBasis } from './fees.ts';
import type { FeeQuote } from './fees.ts';
import type { NativeBalance } from './send-balance.ts';
import { checkInscribe, checkQlyphCommand, checkSymbol, parseInscription, QLYPH_READ_ERROR } from './qlyphs.ts';
import { API, CLOSED, RPC, RPC_FALLBACK } from './config.ts';
import { CLOSED_ERROR } from './closed-copy.ts';
import { closedService } from './closed.ts';
import { wasm } from './signer.ts';
import { sameNetwork } from './pinned-network.ts';
import { MAINNET } from '../../../packages/native/src/protocol.ts';
import type { ProgressiveLot, Ticket } from '../../../packages/native/src/protocol.ts';
import { checkManifest, finalHeight, finalityDepth } from '../../native/src/network.ts';
import { PROFILE, WRONG_NETWORK_ERROR } from './profile.ts';
import { assetId as assetOf, decode, fromHex, hex, parseCall, requireThat } from '../../../packages/native/src/codec.ts';
import { isRateDerived } from '../../../packages/native/src/fee-schedule.ts';
import { CURVE_ERA_PERIOD } from '../../../packages/native/src/curve-v3.ts';
import { isOfferCommand, OFFERS_OFF_ERROR, offersOff } from './curve-network.ts';
import { checkCurveStart, CURVE_TOKEN_OFFER, curveOnHistory, fromACheckNeeded, holdingsCheckCovers, REVIEW_BEFORE_CHANGE } from './curve-start.ts';
import type { FromACheck } from './curve-start.ts';
import { checkClosingWindow, migrationRulesFor, moveCheckNeeded } from './migration-checks.ts';
import type { MoveCheck } from './migration-checks.ts';
import { NO_TIP_ERROR, parseTip } from '../../../packages/native/src/tip.ts';
import { parseSignedExtrinsic } from '../../../packages/chain/src/codec/extrinsic.ts';
import { buildCall, parseCommand, json } from '../../native/src/commands.ts';
import type { Command } from '../../native/src/commands.ts';
import { CURVE_OFF_ERROR, CURVE_SEQUENCE_ERROR, curveRulesFor, isCurveCommand } from './curve.ts';
import type { CurveReview } from './curve.ts';
import type { Manifest, SigningContext } from '../../native/src/network.ts';
export type { Manifest, SigningContext };
export interface Status {ready:boolean;network:string;protocol:string;mainnetEnabled:boolean;manifest:Manifest;
  head:number;finalized:number;checkpoint:string;lastSync:number;error:string|null}
export interface Costs {networkFee:string;nativeFee:string;deposit:string;platformFee:string;existentialDeposit:string;at:string;estimate:true}
export interface Prepared {id:string;owner:string;callHex:string;context:SigningContext;createdAt:number;expiresAt:number;sequence:string;costs:Costs}
/** A Quark (policy 'inscription') carries its number; in a review also its content (hex), read
 * from GET /api/inscription and shown only through the safe renderer. */
export interface QlyphInfo {number:number;contentType?:string;size?:number;content?:string;height?:number;creator?:string}
export interface Asset {id:string;creator:string;definition:{symbol:string;decimals:number;cap:string;limit:string;policy:string};available:string;minted?:string;qlyph?:QlyphInfo}
export interface View {assets:Asset[];offers:unknown[];pairs:unknown[];sequence:string;more:boolean;status:Status}
/** A progressive mint as the review shows it: every value comes from attested state. */
export interface ProgressiveReview {lot:string;lots:'1000';amount:string;fee:string;mintedAfter:string;
  anchor:{height:number;hash:string;index:number};block:{height:number;hash:string}}
/** Warnings a review shows, never refusals: `pooled`, a deploy of the same symbol is waiting in the
 * node's pool; `lowSupply`, a mint near the cap. */
export interface ReviewNotice {pooled?:true;lowSupply?:true}
/** `fees` prices a rate-derived operation (create or inscribe) and is bound by the digest. `tip` is
 * the priority tip the user chose, in planck, present only when above zero. `fromA`, present only
 * when the operation could land once a curve starts on this ledger, is the attested check it passed
 * (curve-start.ts checkFromA). `moved`, present only when the operation could land once lot tokens
 * start moving to the curve, is the attested move check it passed (migration-checks.ts checkMove). */
export interface Review {intent:Prepared;command:Record<string,unknown>;ticket?:Ticket;asset?:Asset;progressive?:ProgressiveReview;
  fees?:FeeQuote;curve?:CurveReview;tip?:string;fromA?:FromACheck;moved?:MoveCheck;notice?:ReviewNotice;digest:string}
/** Attested terms of the next lot (pq-guard's attestedLot), passed in by the background. `block` is
 * the best block both witnesses attested; the mint is signed with an era born exactly there. */
export interface AttestedTerms {lot:ProgressiveLot;symbol:string;decimals:number;cap:bigint;minted:bigint;creator:string;block:{height:number;hash:string}}
/** `max` raises the 1 MiB response cap, for block bodies only. `signal` ends the read early; the
 * 15 s timeout still applies. `node` reads from that node alone, never the fallback: a node being
 * probed before it is kept. */
export interface ReadOptions {max?:number;signal?:AbortSignal;node?:string}
export async function getJSON<T>(url:string, body?:unknown, options:ReadOptions={}):Promise<T> {
  const timeout=AbortSignal.timeout(15000), max=options.max??1024*1024;
  const res=await fetch(url,{method:body===undefined?'GET':'POST',cache:'no-store',credentials:'omit',
    headers:body===undefined?{}:{'content-type':'application/json'},
    ...(body===undefined?{}:{body:json(body)}),signal:options.signal?AbortSignal.any([options.signal,timeout]):timeout});
  requireThat(res.body,'Missing response');
  const reader=res.body!.getReader(); const chunks:Uint8Array[]=[]; let size=0;
  try {
    for (;;) {const c=await reader.read(); if(c.done)break; size+=c.value.length;
      requireThat(size<=max,'Response too large');chunks.push(c.value);}
  } finally {await reader.cancel().catch(()=>undefined);}
  const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  // A refusal is named by its status alone: its body may be a proxy's HTML page, not JSON.
  requireThat(res.ok,`Service refused request (${res.status}); check network and permissions`);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
/** Closed mode answers the few service routes it supports from the node (closed.ts). The sample
 * signature only sizes a fee: it is the standard BIP39 test phrase, which never holds funds. */
const SAMPLE_PHRASE='abandon '.repeat(23)+'art';
let closedApi:ReturnType<typeof closedService>|undefined;
const closed=()=>closedApi??=closedService((method,params)=>rpc(method,params),
  async (call,context)=>(await wasm()).signCallFromMnemonic(SAMPLE_PHRASE,call,context,0,0,0));
export const api=<T>(path:string,body?:unknown):Promise<T>=>CLOSED?closed()(path,body) as Promise<T>:getJSON<T>(API+path,body);
/** How long reads stay on the fallback node once the main one could not be reached. */
const FALLBACK_HOLD_MS=60_000;
let rpcDownUntil=0;
/** A request that never got a readable answer: offline, refused, blocked, or a response without CORS
 * headers (browsers report all of them as a TypeError), or the 15 s timeout. A node that answered,
 * even with an error, is not unreachable and is never skipped. */
const unreachable=(e:unknown)=>e instanceof TypeError || (e instanceof DOMException && e.name==='TimeoutError');
export async function rpc<T>(method:string,params:unknown[]=[],options:ReadOptions={}):Promise<T> {
  const id=crypto.randomUUID(), body={jsonrpc:'2.0',id,method,params};
  const nodes=options.node?[options.node]:!RPC_FALLBACK?[RPC]:Date.now()<rpcDownUntil?[RPC_FALLBACK,RPC]:[RPC,RPC_FALLBACK];
  let r:{id:string;result:T;error?:unknown}|undefined, first:unknown;
  for(const node of nodes){
    try {r=await getJSON<{id:string;result:T;error?:unknown}>(node,body,options);if(node===RPC)rpcDownUntil=0;break;}
    catch(e){
      if(!unreachable(e) || options.signal?.aborted)throw e;
      first??=e;
      if(node===RPC)rpcDownUntil=Date.now()+FALLBACK_HOLD_MS;
    }
  }
  if(!r)throw first;
  requireThat(r.id===id && !r.error && Object.hasOwn(r,'result'),'RPC unavailable or invalid response'); return r.result;
}
export function decimal(value:unknown):string {
  requireThat(typeof value==='string' && /^(0|[1-9]\d{0,38})$/.test(value),'Invalid amount from service'); return value as string;
}
/** `ready` already means the indexer synced within 15 s by its own clock, and the heights above tie
 * it to the live chain. This device's clock can be off by many seconds, so lastSync is only checked
 * against it loosely, to refuse a status that is plainly old. */
const CLOCK_SKEW_MS=120_000;
/** `via` checks endpoints that are not in use yet (Settings → Network) without switching anything
 * else to them: every other read keeps going to the active endpoints meanwhile. */
export async function network(pinned?:Manifest,via?:{api:string;rpc:string}):Promise<Status> {
  const read=<T>(method:string,params:unknown[]=[])=>rpc<T>(method,params,via?{node:via.rpc}:{});
  const [s,genesis,chain,best,final]=await Promise.all([(CLOSED?api<Status>('/api/status'):getJSON<Status>((via?.api??API)+'/api/status')),read<string>('chain_getBlockHash',[0]),
    read<string>('system_chain'),read<string>('chain_getBlockHash'),read<string>('chain_getFinalizedHead')]);
  fromHex(genesis,32);
  if(PROFILE.network==='mainnet')requireThat(genesis===PROFILE.genesis,WRONG_NETWORK_ERROR);
  else requireThat(genesis!==MAINNET && /dev/i.test(chain),'Mainnet is disabled');
  const [version,code,head,finalHead,health]=await Promise.all([
    read<{specName:string;specVersion:number;transactionVersion:number}>('state_getRuntimeVersion',[best]),
    read<string>('state_getStorageHash',['0x3a636f6465',best]),read<{number:string}>('chain_getHeader',[best]),
    read<{number:string}>('chain_getHeader',[final]),read<{isSyncing:boolean}>('system_health')]);
  requireThat(version.specName==='quantus-runtime' && version.specVersion===PROFILE.runtime.specVersion
    && version.transactionVersion===PROFILE.runtime.transactionVersion && code===PROFILE.runtime.codeHash,'Unsupported runtime; signing disabled');
  const m=s.manifest;
  // A wallet still running a previous build meets an indexer that moved on; say so rather than blaming the network.
  requireThat(s.protocol===PROTOCOL_LABEL,'Wallet and indexer run different protocol versions. Reload the extension, or restart the indexer.');
  const mainnet=PROFILE.network==='mainnet';
  requireThat(s.ready===true && s.network===PROFILE.network && s.mainnetEnabled===mainnet
    && !!m && m.genesis===genesis && m.runtimeHash===code,'Incorrect network or protocol activation');
  try {checkManifest(m,PROFILE);} catch {throw Error('Incorrect network or protocol activation');}
  const headHeight=parseInt(head.number,16), nodeFinal=parseInt(finalHead.number,16);
  requireThat(Number.isSafeInteger(headHeight) && Number.isSafeInteger(nodeFinal) && 0<=nodeFinal && nodeFinal<=headHeight,
    'RPC unavailable or invalid response');
  // The indexer reports the shared final height (finalityDepth), not the node's own finalized block.
  const finalAt=finalHeight(headHeight,nodeFinal,finalityDepth(PROFILE.network));
  requireThat(!health.isSyncing && Number.isSafeInteger(s.head) && Number.isSafeInteger(s.finalized)
    && s.finalized>=0 && s.finalized<=s.head && Math.abs(headHeight-s.head)<=3
    && Math.abs(finalAt-s.finalized)<=3 && Math.abs(Date.now()-s.lastSync)<CLOCK_SKEW_MS,'Indexer is stale');
  requireThat(await read<string>('chain_getBlockHash',[s.finalized])===s.checkpoint,'Finalized checkpoint mismatch');
  if(pinned)requireThat(sameNetwork(m,pinned),'Network configuration changed; reconnect explicitly');
  return s;
}
function ticketFromJSON(value:unknown):Ticket {
  requireThat(value && typeof value==='object','Invalid ticket');
  const t=value as Ticket;fromHex(t.multisig,32);fromHex(t.seller,32);
  const cmd=parseCommand({kind:'sell',multisig:t.multisig,offer:t.offer});
  requireThat(cmd.kind==='sell' && t.key===`${t.multisig}:${t.proposal}` && Number.isSafeInteger(t.proposal)
    && t.proposal>=0 && Number.isSafeInteger(t.createdHeight) && t.createdHeight>=0
    && ['locked','settled','released'].includes(t.status),'Invalid reservation');
  fromHex(t.callHex);return {...t,offer:(cmd as Extract<Command,{kind:'sell'}>).offer};
}
export async function ticket(key:string,owner:string,buy:boolean,head:number):Promise<Ticket> {
  const r=await api<{ticket:unknown;finalized:boolean}>('/api/ticket?key='+encodeURIComponent(key));
  const t=ticketFromJSON(r.ticket);
  requireThat(t.key===key && t.status==='locked','Reservation cancelled or already settled');
  if(buy)requireThat(r.finalized===true && t.offer.buyer===owner && t.offer.expiry>head+8,'Reservation is not finalized, expired or assigned to another buyer');
  else requireThat(t.seller===owner,'Only seller may cancel');
  return t;
}
/** SHA-256 of `json(value)`, the digest that binds an approval to its review. Property order
 * counts, so a review value is always built in one order. */
export async function digestOf(value:unknown):Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json(value)))));
}
/** The pool a curve buy funds, from its review of attested state (curve.ts reviewCurve), which refused
 * a pool in rotation. buildCall checks the address against the rules again. */
const fundedPool=(command:Command,curve?:CurveReview)=>command.kind==='buyCurve'&&curve?{address:curve.pool,live:true}:undefined;
/** The curve activation this build signs for, or a refusal: a curve call is never built without it. */
function curveRules(){const r=curveRulesFor(PROFILE.network);requireThat(r,CURVE_OFF_ERROR);return r!;}
/** `quote` is required for a rate-derived operation: the wallet's own price (fees.ts quoteFees).
 * `tip` is a priority tip in planck: any operation but a rate-derived one, whose price is attested
 * at one block, may carry one; a curve trade carries none.
 * `curve` is required for a curve trade: its review from attested state (curve.ts reviewCurve).
 * `fromA` is required for an operation that could land once a curve starts on this ledger and that
 * the chain then judges against its admission lines (curve-start.ts checkFromA).
 * `moved` is required for an operation that could land once lot tokens start moving to the curve and
 * that names an asset or symbol the move concerns (migration-checks.ts checkMove). */
export async function prepare(pinned:Manifest,owner:string,input:unknown,attested?:AttestedTerms,quote?:FeeQuote,tip='0',curve?:CurveReview,fromA?:FromACheck,moved?:MoveCheck):Promise<Review> {
  const s=await network(pinned), command=parseCommand(input), activation=curveRulesFor(PROFILE.network);
  requireThat(!CLOSED||command.kind==='sendQtc',CLOSED_ERROR);
  requireThat(!isOfferCommand(command)||!offersOff(activation),OFFERS_OFF_ERROR);
  const curved=isCurveCommand(command);
  requireThat(!curved||curve,'Curve trades are reviewed from attested state');
  // A curve deploy is priced and reviewed at one attested block.
  if(curved&&quote?.block)requireThat(quote.block.height===curve!.block.height&&quote.block.hash===curve!.block.hash,'Prepared at another block than the attested one');
  parseTip(tip);
  const rated=isRateDerived(command.kind);
  // A curve trade's price moves with every trade before it: a tip to jump the queue is never signed.
  requireThat(tip==='0'||(!rated&&!curved),NO_TIP_ERROR);
  requireThat(!rated||quote,FEES_UNVERIFIED_ERROR);
  const basis=rated?quoteBasis(quote!):undefined;
  // The block the fee was priced at, or the lot attested at: the era is born exactly there.
  const block=command.kind==='mintProgressive'?attested?.block:curved?curve!.block:rated?quote!.block??undefined:undefined;
  // A progressive mint is built only from the attested next lot, never from the service's view.
  const lot=command.kind==='mintProgressive'?attested?.lot:undefined;
  if(command.kind==='mintProgressive')requireThat(lot && lot.asset===command.asset && lot.lot===BigInt(command.lot),
    'Progressive mint requires attested terms for this lot');
  const t=(command.kind==='buy'||command.kind==='cancel')?await ticket(command.ticket,owner,command.kind==='buy',s.head):undefined;
  // Unique symbols: a claim of a taken symbol is rejected after its fee is paid, so refuse it here.
  await checkSymbol(command,api);
  checkInscribe(command);
  // A lot mint, and a rate-derived fee, are prepared at the block both witnesses attested: the era
  // is born there, so the service prices the same state as the wallet.
  const askedAt=Date.now();
  const intent=await api<Prepared>('/api/prepare',block?{owner,command,block}:{owner,command});
  const life=intent.expiresAt-intent.createdAt;
  requireThat(intent.owner===owner && typeof intent.id==='string' && /^[0-9a-f-]{36}$/.test(intent.id)
    && Number.isSafeInteger(intent.createdAt) && Number.isSafeInteger(intent.expiresAt)
    && life>0 && life<=125000 && Math.abs(Date.now()-intent.createdAt)<CLOCK_SKEW_MS,'Invalid preparation');
  // The service dates the intent by its own clock. Its lifetime is counted on this device's clock
  // from before the request, so a skewed clock neither refuses a fresh intent nor outlives it.
  intent.expiresAt=askedAt+life;
  decimal(intent.sequence);
  // A curve call is built at the sequence its review was attested at, never at one the service names:
  // a deploy at another would create another asset and fund another pool than the review shows, and a
  // trade at another is rejected on chain.
  if(curved)requireThat(BigInt(intent.sequence)===BigInt(curve!.sequence)
    &&(command.kind!=='deployCurve'||assetOf(owner,BigInt(intent.sequence))===curve!.asset),CURVE_SEQUENCE_ERROR);
  const bytes=buildCall(pinned.genesis,owner,BigInt(intent.sequence),command,t,lot,basis,curved?curveRules():undefined,fundedPool(command,curve));
  requireThat(hex(bytes)===intent.callHex,'Prepared call differs from requested action');
  validateContext(intent.context,pinned.genesis,curved);
  // Judged at the block the era is born at, which bounds where the operation can land.
  checkCurveStart(command,activation,intent.context.blockNumber,intent.context.period);
  requireThat(!fromACheckNeeded(command,activation,intent.context.blockNumber)||fromA,REVIEW_BEFORE_CHANGE);
  checkMoveWindow(command,intent.context,fromA,moved);
  if(block)requireThat(intent.context.blockNumber===block.height
    &&intent.context.blockHash===block.hash,'Prepared at another block than the attested one');
  for (const k of ['networkFee','nativeFee','deposit','platformFee','existentialDeposit'] as const)decimal(intent.costs[k]);
  requireThat(intent.costs.estimate===true && intent.costs.at===intent.context.blockHash,'Invalid cost estimate or unexpected platform fee');
  // QLYP-v1: the wallet recomputes the Qlyphs fee (create and inscribe from the attested rate, mint
  // 0.01 QTC, sale 1%) and refuses any other.
  checkQlyphsFee(command,t,intent.costs.platformFee,basis);
  if (nativeOutlay(command,t)!==undefined)
    checkPayerBalance(await api<NativeBalance>('/api/balance?owner='+owner),{...intent.costs,tip},command,t,basis);
  const assetId=command.kind==='mint'||command.kind==='transfer'||command.kind==='mintProgressive'?command.asset
    :command.kind==='buyCurve'||command.kind==='sellCurve'||command.kind==='claimCurve'?command.asset:command.kind==='sell'?command.offer.asset:t?.offer.asset;
  // A curve token is described from attested state too, never from the service's asset view.
  const asset:Asset|undefined=command.kind==='mintProgressive'&&attested
    ?{id:command.asset,creator:attested.creator,available:'0',definition:{symbol:attested.symbol,decimals:attested.decimals,
      cap:String(attested.cap),limit:String(attested.lot.amount),policy:attested.lot.profile==='progressive-1000-v2'?'progressive-v2':'progressive'}}
    :curved&&command.kind!=='deployCurve'
    ?{id:curve!.asset,creator:curve!.creator,available:'0',definition:{symbol:curve!.symbol,decimals:6,cap:'1000000000000000',limit:'0',policy:'curve-v3'}}
    :assetId?await api<Asset>('/api/asset?id='+encodeURIComponent(assetId)):undefined;
  // The indexer's asset view decides nothing here, but a legacy mint of a progressive asset is refused.
  if(command.kind==='mint')requireThat(asset?.definition.policy!=='progressive'&&asset?.definition.policy!=='progressive-v2','This token mints one lot at a time; use its lot mint');
  // The attested check decides; the service's view of a curve token can only refuse a listing too.
  if(command.kind==='sell'&&curveOnHistory(activation)&&activation.curveOffers===false)
    requireThat(asset?.definition.policy!=='curve-v3',CURVE_TOKEN_OFFER);
  if(asset)requireThat(asset.id===assetId && Number.isInteger(asset.definition.decimals)
    && asset.definition.decimals>=0 && asset.definition.decimals<=18,'Invalid asset definition');
  // A Quark moves only as a whole (amount 1); the review shows it through the safe renderer.
  if(asset&&asset.definition.policy==='inscription'){
    checkQlyphCommand(command);
    let found:unknown;
    try {found=await api<unknown>('/api/inscription?id='+encodeURIComponent(asset.id));}
    catch {throw Error(QLYPH_READ_ERROR);}
    const q=parseInscription(found,asset.id);
    asset.qlyph={number:q.number,contentType:q.contentType,size:q.size,content:q.content};
  }
  const notice:ReviewNotice={};
  if((command.kind==='deploy'||command.kind==='deployProgressive'||command.kind==='deployProgressiveV2'||command.kind==='deployCurve')
    &&await pendingDeploy(pinned.genesis,command.symbol))notice.pooled=true;
  if(command.kind==='mint'&&asset&&lowSupply(asset))notice.lowSupply=true;
  const progressive:ProgressiveReview|undefined=lot&&attested?{lot:String(lot.lot),lots:'1000',amount:String(lot.amount),
    fee:String(lot.fee),mintedAfter:String(attested.minted+lot.amount),anchor:{...lot.anchor},block:{...attested.block}}:undefined;
  const value={intent,command:JSON.parse(json(command)) as Record<string,unknown>,...(t?{ticket:t}:{}),...(asset?{asset}:{}),
    ...(progressive?{progressive}:{}),...(rated?{fees:{...quote!}}:{}),...(curved?{curve:{...curve!}}:{}),...(tip!=='0'?{tip}:{}),
    ...(fromA?{fromA:{block:{...fromA.block},records:fromA.records,weight:fromA.weight}}:{}),
    ...(moved?{moved:{block:{...moved.block},...(moved.invalid?{invalid:moved.invalid}:{})}}:{}),
    ...(Object.keys(notice).length?{notice}:{})};
  return {...value,digest:await digestOf(value)};
}
/** A mint warns when the supply left is under twice its limit: mints included first can fill it.
 * Display only, from the service's view. */
function lowSupply(asset:Asset):boolean {
  const n=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d{0,38})$/.test(v)?BigInt(v):undefined;
  const cap=n(asset.definition.cap),limit=n(asset.definition.limit),minted=n(asset.minted);
  return cap!==undefined&&limit!==undefined&&minted!==undefined&&minted<=cap&&cap-minted<2n*limit;
}
/** Best effort: whether the node's pool already holds a QLYP deploy of `symbol`. Only a warning
 * depends on it, so the pool can never stop a user; any failure reads as no match. */
export async function pendingDeploy(genesis:string,symbol:string):Promise<boolean> {
  let pool:unknown;
  try {pool=await rpc<unknown>('author_pendingExtrinsics',[],{max:8*1024*1024,signal:AbortSignal.timeout(3000)});}
  catch {return false;}
  if(!Array.isArray(pool))return false;
  return pool.slice(0,1024).some((x)=>{
    try {
      if(typeof x!=='string')return false;
      const call=parseCall(parseSignedExtrinsic(x).call);
      const remark=call.kind==='batch'?call.calls[0]:undefined;
      if(remark?.kind!=='remark'||!remark.event)return false;
      const {genesis:g,op}=decode(fromHex(remark.payload),{progressive:true,progressiveV2:true,curve:true});
      return g===genesis&&(op.kind==='deploy'||op.kind==='deployProgressive'||op.kind==='deployProgressiveV2'||op.kind==='deployCurve')&&op.symbol===symbol;
    } catch {return false;}
  });
}
/** The block a lot mint is attested at and signed on: this node's best block, where a right
 * settled in that block is already used. */
export async function tipBlock():Promise<{height:number;hash:string}> {
  const hash=await rpc<string>('chain_getBlockHash');
  fromHex(hash,32);
  const height=parseInt((await rpc<{number:string}>('chain_getHeader',[hash])).number,16);
  requireThat(Number.isSafeInteger(height)&&height>=0,'RPC unavailable or invalid response');
  return {height,hash};
}
/** The context the wallet signs: the service's, which always carries tip 0, with the user's
 * priority tip. The service only accepts tip 0 at /api/submit, so a tipped extrinsic goes to the
 * node directly (submitToNode). */
export const signingContext=(review:Review):SigningContext=>({...review.intent.context,tip:review.tip??'0'});
/** Broadcast signed bytes through the wallet's own node, in the shape /api/submit answers. */
export async function submitToNode(raw:string,hash:string):Promise<{hash:string;status:'submitted'}> {
  const returned=await rpc<string>('author_submitExtrinsic',[raw]);
  requireThat(typeof returned==='string'&&returned.toLowerCase()===hash,'RPC unavailable or invalid response');
  return {hash,status:'submitted'};
}
/** The signing context the wallet accepts from the service: this network and runtime, tip 0, and a
 * mortal era of 256 blocks, or of CURVE_ERA_PERIOD for a curve trade, which then lands within its
 * deadline window or never. */
export function validateContext(c:SigningContext,genesis:string,curved=false):void {
  requireThat(c.genesisHash===genesis && c.specVersion===PROFILE.runtime.specVersion && c.transactionVersion===PROFILE.runtime.transactionVersion && c.period===(curved?CURVE_ERA_PERIOD:256)
    && c.tip==='0' && Number.isSafeInteger(c.nonce) && c.nonce>=0 && c.nonce<=0xffffffff
    && Number.isSafeInteger(c.blockNumber) && c.blockNumber>=0,'Unexpected signing context');
  fromHex(c.blockHash,32);
}
/** Judged at the block the era is born at, against the token move this build signs for: a mint, send
 * or listing of a listed lot token only when it lands before C, an operation the move concerns only
 * with its attested check, and a holdings check read from C only for an era born where it holds. */
function checkMoveWindow(command:Command,context:SigningContext,fromA?:FromACheck,moved?:MoveCheck):void {
  const migration=migrationRulesFor(PROFILE.network);
  checkClosingWindow(command,migration,context.blockNumber,context.period,moved);
  requireThat(!moveCheckNeeded(command,migration,context.blockNumber)||moved,REVIEW_BEFORE_CHANGE);
  requireThat(holdingsCheckCovers(command,migration,fromA,context.blockNumber),REVIEW_BEFORE_CHANGE);
}
export async function recheck(review:Review,pinned:Manifest,address:string):Promise<void> {
  requireThat(Date.now()<review.intent.expiresAt,'Review expired; start again');
  const s=await network(pinned),i=review.intent, command=parseCommand(review.command), tip=review.tip??'0';
  const activation=curveRulesFor(PROFILE.network);
  requireThat(!isOfferCommand(command)||!offersOff(activation),OFFERS_OFF_ERROR);
  validateContext(i.context,pinned.genesis,isCurveCommand(command));
  checkCurveStart(command,activation,i.context.blockNumber,i.context.period);
  requireThat(!fromACheckNeeded(command,activation,i.context.blockNumber)||review.fromA,REVIEW_BEFORE_CHANGE);
  checkMoveWindow(command,i.context,review.fromA,review.moved);
  parseTip(tip);
  requireThat(tip==='0'||(!isRateDerived(command.kind)&&!isCurveCommand(command)),NO_TIP_ERROR);
  requireThat(await rpc<string>('chain_getBlockHash',[i.context.blockNumber])===i.context.blockHash,'Review block was reorganized');
  requireThat(s.head-i.context.blockNumber<64,'Review is too old; start again');
  // A curve trade's era ends CURVE_ERA_PERIOD blocks after the attested block: signed too late, it
  // could no longer be included.
  if(isCurveCommand(command))requireThat(s.head-i.context.blockNumber<=CURVE_ERA_PERIOD-2,'This trade can no longer be included; review it again');
  // A curve trade included after its deadline is rejected (a buy is refunded later): stop first.
  const deadline=review.curve?.deadline;
  if(deadline!==undefined)requireThat(s.head<deadline,'The trade deadline passed; review it again');
  const nonce=await rpc<number>('system_accountNextIndex',[address]);
  requireThat(nonce===i.context.nonce,'Account nonce changed; review again');
  // A progressive mint carries no QLYP sequence; the service's live view can only make it refuse.
  if(command.kind==='mintProgressive'){
    const live=await api<{minted:string;right?:{height:number;hash:string;index:number}|null}>('/api/asset?id='+encodeURIComponent(command.asset));
    const r=live.right,a=review.progressive?.anchor;
    requireThat(!!r&&!!a&&r.height===a.height&&r.hash===a.hash&&r.index===a.index,'Lot '+command.lot+' was just taken; review again');
    // The signature's era is born at the block the witnesses attested (periods up to 4096 are not
    // quantized), so the payment can only execute on chains that contain that attested state: there
    // the right is current or already used, never absent.
    const b=review.progressive?.block;
    requireThat(!!b&&i.context.blockNumber===b.height&&i.context.blockHash===b.hash,'The lot must be signed on its attested block');
  } else {
    const state=await api<View>('/api/state?owner='+i.owner);
    requireThat(state.sequence===i.sequence,'Token sequence changed; review again');
  }
  const t=review.ticket?await ticket(review.ticket.key,i.owner,command.kind==='buy',s.head):undefined;
  requireThat(json(t)===json(review.ticket),'Reservation changed; review again');
  const rated=isRateDerived(command.kind);
  requireThat(!rated||review.fees,FEES_UNVERIFIED_ERROR);
  const basis=rated?quoteBasis(review.fees!):undefined;
  // A rate-derived fee is valid only on chains that contain the block it was priced at.
  const b=review.fees?.block;
  if(b)requireThat(i.context.blockNumber===b.height&&i.context.blockHash===b.hash,'Prepared at another block than the attested one');
  // A curve trade is signed on the block its terms were attested at, like a lot mint.
  const curved=isCurveCommand(command);
  requireThat(!curved||review.curve,'Curve trades are reviewed from attested state');
  const cb=review.curve?.block;
  if(curved)requireThat(i.context.blockNumber===cb!.height&&i.context.blockHash===cb!.hash,'Prepared at another block than the attested one');
  // And at the sequence attested there, which the call below is rebuilt with.
  if(curved)requireThat(BigInt(i.sequence)===BigInt(review.curve!.sequence),CURVE_SEQUENCE_ERROR);
  checkQlyphsFee(command,t,i.costs.platformFee,basis);
  if (nativeOutlay(command,t)!==undefined)
    checkPayerBalance(await api<NativeBalance>('/api/balance?owner='+i.owner),{...i.costs,tip},command,t,basis);
  // Re-check the symbol right before signing: another claim may have landed since the review.
  await checkSymbol(command,api);
  if(command.kind!=='mintProgressive')
    requireThat(hex(buildCall(pinned.genesis,i.owner,BigInt(i.sequence),command,t,undefined,basis,curved?curveRules():undefined,fundedPool(command,review.curve)))===i.callHex,'Call changed after approval');
}

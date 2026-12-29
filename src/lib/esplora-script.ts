import { getTapscriptElement } from '../inscription/inscription-parser.service.helper';
import { OP_PUSHDATA4, OP_RETURN, OPS_BY_NAME } from './op-codes';
import { ScriptWalker, solveScript } from './script-checks';

const { OP_CHECKSIG } = OPS_BY_NAME;

/**
 * Translates Bitcoin Core scriptPubKey types (TxoutType) to Esplora-style output types.
 *
 * This function provides a mapping between the script types defined in Bitcoin Core
 * and the ones used by Esplora. If a type is not recognized, it defaults to 'unknown'.

 * Known scriptPubKey types:
 * - `pubkey` (P2PK): Pay-to-Public-Key (rarely used today)
 * - `pubkeyhash` (P2PKH): Pay-to-Public-Key-Hash, the most common legacy type
 * - `scripthash` (P2SH): Pay-to-Script-Hash
 * - `witness_v0_keyhash` (v0_P2WPKH): SegWit Pay-to-Witness-Public-Key-Hash
 * - `witness_v0_scripthash` (v0_P2WSH): SegWit Pay-to-Witness-Script-Hash
 * - `witness_v1_taproot` (v1_P2TR): Taproot (SegWit v1)
 * - `nulldata` (OP_RETURN): Unspendable outputs used for metadata
 * - `multisig`: Multi-signature script
 * - `anchor`: Anchor outputs, see https://bitcoinops.org/en/topics/anchor-outputs/
 *
 * NOT included in `translateScriptPubKeyType`, Esplora calls both `unknown`
 * - `nonstandard`: Scripts that do not conform to any standard
 * - `witness_unknown`: Witness outputs of undefined versions
 *
 * The name alone is not enough for an Esplora type: Core calls an empty script,
 * an OP_RETURN followed by anything but pushes and a pay-to-pubkey with a wrong
 * key header `nonstandard`, Esplora has a type for each. See getEsploraScriptType.
 *
 * Sources:
 * Bitcoin Core
 * https://github.com/bitcoin/bitcoin/blob/228aba2c4d9ac0b2ca3edd3c2cdf0a92e55f669b/src/script/solver.h#L29
 * https://github.com/bitcoin/bitcoin/blob/228aba2c4d9ac0b2ca3edd3c2cdf0a92e55f669b/src/script/solver.cpp#L18
 *
 *   std::string GetTxnOutputType(TxoutType t)
 *   {
 *       switch (t) {
 *       case TxoutType::NONSTANDARD: return "nonstandard";
 *       case TxoutType::PUBKEY: return "pubkey";
 *       case TxoutType::PUBKEYHASH: return "pubkeyhash";
 *       case TxoutType::SCRIPTHASH: return "scripthash";
 *       case TxoutType::MULTISIG: return "multisig";
 *       case TxoutType::NULL_DATA: return "nulldata";
 *       case TxoutType::ANCHOR: return "anchor";
 *       case TxoutType::WITNESS_V0_KEYHASH: return "witness_v0_keyhash";
 *       case TxoutType::WITNESS_V0_SCRIPTHASH: return "witness_v0_scripthash";
 *       case TxoutType::WITNESS_V1_TAPROOT: return "witness_v1_taproot";
 *       case TxoutType::WITNESS_UNKNOWN: return "witness_unknown";
 *       } // no default case, so the compiler can warn about missing cases
 *       assert(false);
 *   }
 *
 * Mempool Electrs: https://github.com/mempool/electrs/blob/249848dc525bcf6234928ba3c570d895b903c813/src/rest.rs#L343
 * with some fancy own types!
 *
 * @param outputType - The Bitcoin Core `scriptPubKey` type (TxoutType).
 * @returns The corresponding Esplora-style output type.
 */
export function translateScriptPubKeyType(outputType: string): string {
  const typeMapping: { [key: string]: string } = {
    'pubkey': 'p2pk',                     // Pay-to-Public-Key
    'pubkeyhash': 'p2pkh',                // Pay-to-Public-Key-Hash
    'scripthash': 'p2sh',                 // Pay-to-Script-Hash
    'witness_v0_keyhash': 'v0_p2wpkh',    // SegWit Pay-to-Witness-Public-Key-Hash
    'witness_v0_scripthash': 'v0_p2wsh',  // SegWit Pay-to-Witness-Script-Hash
    'witness_v1_taproot': 'v1_p2tr',      // Taproot (SegWit v1)
    'multisig': 'multisig',               // Multi-signature script
    'anchor': 'anchor',                   // Anchor output
    'nulldata': 'op_return',              // Unspendable metadata (OP_RETURN)

    // NOT included in translateScriptPubKeyType - will result to `unknown`
    // 'nonstandard'     // Non-standard scripts
    // 'witness_unknown' // Unknown Witness versions
  };

  // 'unknown' for unrecognized types
  return typeMapping[outputType] || 'unknown';
}

/** <33 or 65 bytes> OP_CHECKSIG. The first byte of the key is not looked at, unlike in Core. */
function hasPubkeyForm(script: string): boolean {
  const length = script.length / 2;
  const checksig = OP_CHECKSIG.toString(16);
  return (length === 35 && script.startsWith('21') || length === 67 && script.startsWith('41')) // OP_PUSHBYTES_33, OP_PUSHBYTES_65
    && script.slice(-2).toLowerCase() === checksig;
}

/**
 * The Esplora type (`scriptpubkey_type`) of a scriptPubKey, read from the script itself.
 *
 * Follows `classify_script` in rbitcoin (crates/rbitcoin-esplora/src/script_fields.rs).
 * Three types go further than the name that Core gives the script: `empty`,
 * `op_return` for every script that starts with OP_RETURN, and `p2pk` for a key
 * with any first byte. Everything else is Core's own answer under Esplora's name.
 *
 * @param scriptPubKey - The hex encoded script.
 */
export function getEsploraScriptType(scriptPubKey: string): string {
  if (scriptPubKey.length === 0) {
    return 'empty';
  }
  if (parseInt(scriptPubKey.slice(0, 2), 16) === OP_RETURN) {
    return 'op_return';
  }
  if (hasPubkeyForm(scriptPubKey)) {
    return 'p2pk';
  }
  return translateScriptPubKeyType(solveScript(scriptPubKey).type);
}

/**
 * The data of the last push of a scriptSig: the redeem script of a P2SH input.
 *
 * undefined if the last instruction is no push of bytes. A push that runs past
 * the end is not read, the one before it counts.
 *
 * Follows `last_push_data` in rbitcoin (crates/rbitcoin-esplora/src/tx_json.rs).
 */
function getLastPush(scriptSig: string): string | undefined {
  const walker = new ScriptWalker(scriptSig);
  let last: string | undefined;
  while (walker.next()) {
    last = walker.opcode <= OP_PUSHDATA4
      ? scriptSig.slice(walker.dataStart * 2, (walker.dataStart + walker.dataSize) * 2)
      : undefined;
  }
  return last;
}

/**
 * The scripts that an input reveals: the redeem script of a P2SH output, the
 * witness script of a P2WSH output (also inside P2SH), the leaf script of a
 * taproot script path spend.
 *
 * Follows `attach_inner_scripts` in rbitcoin (crates/rbitcoin-esplora/src/tx_json.rs).
 *
 * @param scriptPubKey - The script of the output that the input spends.
 */
export function getInnerScripts(
  scriptPubKey: string, scriptSig: string, witness: string[],
): { redeemScript?: string; witnessScript?: string } {

  const type = solveScript(scriptPubKey).type;
  const redeemScript = type === 'scripthash' ? getLastPush(scriptSig) : undefined;
  const program = redeemScript === undefined ? type : solveScript(redeemScript).type;

  const witnessScript = program === 'witness_v0_scripthash' ? witness[witness.length - 1]
    // A taproot program inside P2SH has no meaning (BIP 341)
    : type === 'witness_v1_taproot' ? getTapscriptElement(witness)
    : undefined;

  return { redeemScript, witnessScript: witnessScript ?? undefined };
}

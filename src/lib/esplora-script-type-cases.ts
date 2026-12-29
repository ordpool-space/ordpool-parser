/** One script and what each program calls its type. */
export interface EsploraScriptTypeCase {
  name: string;
  /** The hex encoded scriptPubKey. */
  script: string;
  /** Bitcoin Core: `scriptPubKey.type` */
  core: string;
  /** electrs: `scriptpubkey_type` */
  electrs: string;
  /** rbitcoin: `scriptpubkey_type` */
  rbitcoin: string;
  /** getEsploraScriptType, always the name of rbitcoin. */
  ordpool: string;
}

const bytes = (count: number, byte = '11') => byte.repeat(count);
const compressedKey = (header = '02') => '21' + header + bytes(32); // OP_PUSHBYTES_33
const uncompressedKey = (header = '04') => '41' + header + bytes(64); // OP_PUSHBYTES_65
const keys = (count: number) => compressedKey().repeat(count);

/**
 * The contract of getEsploraScriptType, exported so that every user of the
 * function can run its own code against the same table.
 *
 * SYNTHETIC INPUT: most scripts are constructed, one per rule. The names are
 * the answers of the programs themselves:
 *
 * - Core: `decodescript` of Bitcoin Core 30.5, whose solver.cpp is the one of v30.2
 * - electrs: `TxOutValue::new` and `is_bare_multisig` in src/rest.rs, `is_provably_unspendable_`
 *   in src/util/script.rs, ordpool-electrs 9267405
 * - rbitcoin: `classify_script`, 12ce9baf, crates/rbitcoin-esplora/src/script_fields.rs
 *
 * electrs differs from rbitcoin in two places. It takes everything of the form
 * OP_M ... OP_N OP_CHECKMULTISIG with N up to 15 for a multisig, without looking
 * at the keys, and it calls a script `op_return` that starts with any opcode
 * that always fails.
 */
export const ESPLORA_SCRIPT_TYPE_CASES: readonly EsploraScriptTypeCase[] = [
  { name: 'empty script', script: '', core: 'nonstandard', electrs: 'empty', rbitcoin: 'empty', ordpool: 'empty' },
  { name: 'OP_RETURN alone', script: '6a', core: 'nulldata', electrs: 'op_return', rbitcoin: 'op_return', ordpool: 'op_return' },
  { name: 'OP_RETURN with one push', script: '6a0f5477656e74796f6e652e576f726c64', core: 'nulldata', electrs: 'op_return', rbitcoin: 'op_return', ordpool: 'op_return' },
  { name: 'OP_RETURN with OP_NOP, which is no push', script: '6a61', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'op_return', ordpool: 'op_return' },
  { name: 'OP_RETURN with a push that runs past the end', script: '6a0211', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'op_return', ordpool: 'op_return' },
  { name: 'pubkey, uncompressed', script: uncompressedKey() + 'ac', core: 'pubkey', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: 'pubkey, compressed', script: compressedKey() + 'ac', core: 'pubkey', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: 'pubkey, hybrid', script: uncompressedKey('06') + 'ac', core: 'pubkey', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: '33 bytes with header 04', script: compressedKey('04') + 'ac', core: 'nonstandard', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: '33 bytes with header 20', script: compressedKey('20') + 'ac', core: 'nonstandard', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: '65 bytes with header 02', script: uncompressedKey('02') + 'ac', core: 'nonstandard', electrs: 'p2pk', rbitcoin: 'p2pk', ordpool: 'p2pk' },
  { name: '32 bytes', script: '20' + bytes(32) + 'ac', core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'pubkey with OP_CHECKSIGVERIFY', script: compressedKey() + 'ad', core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'pubkeyhash', script: '76a914' + bytes(20) + '88ac', core: 'pubkeyhash', electrs: 'p2pkh', rbitcoin: 'p2pkh', ordpool: 'p2pkh' },
  { name: 'scripthash', script: 'a914' + bytes(20) + '87', core: 'scripthash', electrs: 'p2sh', rbitcoin: 'p2sh', ordpool: 'p2sh' },
  { name: 'scripthash with a 21 byte hash', script: 'a915' + bytes(21) + '87', core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '1 of 1', script: `51${keys(1)}51ae`, core: 'multisig', electrs: 'multisig', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 2', script: `51${keys(2)}52ae`, core: 'multisig', electrs: 'multisig', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '2 of 3', script: `52${keys(3)}53ae`, core: 'multisig', electrs: 'multisig', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '15 of 15', script: `5f${keys(15)}5fae`, core: 'multisig', electrs: 'multisig', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 15', script: `51${keys(15)}5fae`, core: 'multisig', electrs: 'multisig', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 16', script: `51${keys(16)}60ae`, core: 'multisig', electrs: 'unknown', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 17', script: `51${keys(17)}0111ae`, core: 'multisig', electrs: 'unknown', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 20', script: `51${keys(20)}0114ae`, core: 'multisig', electrs: 'unknown', rbitcoin: 'multisig', ordpool: 'multisig' },
  { name: '1 of 21', script: `51${keys(21)}0115ae`, core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '1 of 2, second key with header 20', script: `51${compressedKey()}${compressedKey('20')}52ae`, core: 'nonstandard', electrs: 'multisig', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '1 of 3, no key with a valid header', script: `51${compressedKey('20').repeat(3)}53ae`, core: 'nonstandard', electrs: 'multisig', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '2 of 1', script: `52${keys(1)}51ae`, core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '0 of 1', script: `00${keys(1)}51ae`, core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: '1 of 3 with only 2 keys', script: `51${keys(2)}53ae`, core: 'nonstandard', electrs: 'multisig', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'anchor', script: '51024e73', core: 'anchor', electrs: 'anchor', rbitcoin: 'anchor', ordpool: 'anchor' },
  { name: 'anchor program under version 2', script: '52024e73', core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'version 1 with 2 other bytes', script: '51024e74', core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness v0, 20 bytes', script: '0014' + bytes(20), core: 'witness_v0_keyhash', electrs: 'v0_p2wpkh', rbitcoin: 'v0_p2wpkh', ordpool: 'v0_p2wpkh' },
  { name: 'witness v0, 32 bytes', script: '0020' + bytes(32), core: 'witness_v0_scripthash', electrs: 'v0_p2wsh', rbitcoin: 'v0_p2wsh', ordpool: 'v0_p2wsh' },
  { name: 'witness v0, 21 bytes', script: '0015' + bytes(21), core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness v1, 32 bytes', script: '5120' + bytes(32), core: 'witness_v1_taproot', electrs: 'v1_p2tr', rbitcoin: 'v1_p2tr', ordpool: 'v1_p2tr' },
  { name: 'witness v1, 33 bytes', script: '5121' + bytes(33), core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness v2, 32 bytes', script: '5220' + bytes(32), core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness v16, 40 bytes', script: '6028' + bytes(40), core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness v16 that ends in ae', script: `6020${bytes(31)}ae`, core: 'witness_unknown', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'witness program of 41 bytes', script: '5129' + bytes(41), core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'OP_1', script: '51', core: 'nonstandard', electrs: 'unknown', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with OP_RESERVED', script: '5051', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with OP_VER', script: '62', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with OP_VERIF', script: '65', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with OP_CAT', script: '7e', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with OP_RESERVED1', script: '89', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with 0xba', script: 'ba', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
  { name: 'starts with 0xff', script: 'ff', core: 'nonstandard', electrs: 'op_return', rbitcoin: 'unknown', ordpool: 'unknown' },
];

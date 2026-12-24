import { readTransaction, renameKey } from '../../../testdata/test.helper';
import { ATOMICALS_ACTIVATION_HEIGHT, AtomicalParserService } from '../../atomical/atomical-parser.service';
import { extractAtomicalEnvelope } from '../../atomical/atomical-parser.service.helper';
import { DigitalArtifactAnalyserService } from '../../digital-artifact-analyser.service';
import { hexToBytes } from '../../lib/conversions';
import { OrdpoolTransactionFlags } from '../../types/ordpool-transaction-flags';

/**
 * Contract tests for section "Atomicals" of docs/parser-protocols-mapping.md.
 * Each test runs the real parser; the title starts with the row id.
 * Source: atomicals/atomicals-electrumx 8df23747835c20230fc8b8097d469e7a1d97c3e0.
 *
 * The fixtures are real mainnet atomicals. Where a rule needs a script no
 * fixture carries, the test keeps the real reveal's `<pubkey> OP_CHECKSIG`
 * header and writes the envelope after it, and says which bytes it wrote.
 */

const DFT_TXID = '1d2f39f54320631d0432fa495a45a4f298a2ca1b18adef8e4356e327d003a694';       // atomical #0, dft, block 808081
const NFT_REALM_TXID = 'd8c96e3920f15dfbca4bcb3a3b2fce214484cb913fdca3055dd0f7069387edd3'; // realm "terafab", nft
const CAT21_GENESIS_TXID = '98316dcb21daaa221865208fe0323616ee6dd84e6020b78bc6908e914ac03892';

type Tx = ReturnType<typeof readTransaction>;

function revealScript(txid: string): string {
  const witness = readTransaction(txid).vin[0].witness;
  if (!witness) {
    throw new Error('fixture has no witness');
  }
  return witness[1];
}

/** `20 <32-byte pubkey> ac` of the real DFT reveal. */
const PUBKEY_CHECKSIG = revealScript(DFT_TXID).slice(0, 68);

/** OP_FALSE OP_IF push4 "atom". */
const ENVELOPE_START = '00630461746f6d';

/** A one-input tx carrying `script` as its tapscript, from the real DFT reveal. */
function txWithScript(script: string): Tx {
  const tx = readTransaction(DFT_TXID);
  const witness = tx.vin[0].witness;
  if (!witness) {
    throw new Error('fixture has no witness');
  }
  return { ...tx, vin: [{ ...tx.vin[0], witness: [witness[0], script, witness[2]] }] };
}

describe('parser-protocols mapping contracts: Atomicals', () => {

  it('ATOM-01: the envelope is OP_IF + push4 "atom" (util_atomicals.py:79)', () => {
    expect(PUBKEY_CHECKSIG.startsWith('20')).toBe(true);
    expect(PUBKEY_CHECKSIG.endsWith('ac')).toBe(true);
    expect(revealScript(DFT_TXID).slice(68, 68 + ENVELOPE_START.length)).toBe(ENVELOPE_START);
    expect(AtomicalParserService.parse(readTransaction(DFT_TXID))?.operation).toBe('dft');
  });

  it('ATOM-02: only a tapscript of 39 or more bytes starting with a 32-byte push carries an envelope (util_atomicals.py:1258-1290)', () => {
    const real = revealScript(DFT_TXID);
    expect(extractAtomicalEnvelope(hexToBytes(real))?.operation).toBe('dft');

    // The same envelope without the leading pubkey push.
    const withoutPubkey = real.slice(66);
    expect(extractAtomicalEnvelope(hexToBytes(withoutPubkey))).toBeNull();
    expect(AtomicalParserService.parse(txWithScript(withoutPubkey))).toBeNull();

    // The shortest envelope after the header: OP_IF "atom" push2 "ft"
    // OP_ENDIF, 44 bytes. With the 34-byte header no shorter script can hold
    // an envelope, so the 39-byte minimum is met by every match.
    const shortest = PUBKEY_CHECKSIG + '630461746f6d02667468';
    expect(shortest.length / 2).toBe(44);
    expect(extractAtomicalEnvelope(hexToBytes(shortest))?.operation).toBe('ft');

    // The header's first byte must be the 32-byte push 0x20.
    const notA32BytePush = '21' + shortest.slice(2);
    expect(extractAtomicalEnvelope(hexToBytes(notA32BytePush))).toBeNull();
  });

  it('ATOM-03: only the known operation pushes count; an unknown one is no atomical (util_atomicals.py:1119-1171)', () => {
    const real = revealScript(DFT_TXID);
    const opAt = 68 + ENVELOPE_START.length;
    expect(real.slice(opAt, opAt + 8)).toBe('03646674'); // push3 "dft"

    // The real reveal with "dft" replaced by "xyz".
    const unknown = real.slice(0, opAt) + '0378797a' + real.slice(opAt + 8);
    expect(extractAtomicalEnvelope(hexToBytes(unknown))).toBeNull();
    expect(AtomicalParserService.parse(txWithScript(unknown))).toBeNull();
  });

  it('ATOM-04: the payload is every push up to OP_ENDIF; other opcodes are skipped (util_atomicals.py:1098-1113)', () => {
    // Header, envelope, push3 "nft", OP_1 (0x51), push1 0xa0 (CBOR empty map), OP_NOP (0x61), OP_ENDIF.
    const script = PUBKEY_CHECKSIG + ENVELOPE_START + '036e6674' + '51' + '01a0' + '61' + '68';
    const envelope = extractAtomicalEnvelope(hexToBytes(script));
    expect(envelope?.operation).toBe('nft');
    expect(Array.from(envelope?.payload ?? [])).toEqual([0xa0]);
    expect(AtomicalParserService.parse(txWithScript(script))?.operation).toBe('nft');
  });

  it('ATOM-05: an input whose payload is not a CBOR map is skipped for the next input (util_atomicals.py:1295-1331)', () => {
    // Input 0: a dft whose payload is CBOR integer 1 (push1 01). Input 1: the real realm reveal.
    const notAMap = PUBKEY_CHECKSIG + ENVELOPE_START + '03646674' + '0101' + '68';
    const realm = readTransaction(NFT_REALM_TXID);
    const first = txWithScript(notAMap).vin[0];
    const tx = { ...realm, vin: [first, realm.vin[0]] };

    const parsed = AtomicalParserService.parse(tx);
    expect(parsed?.operation).toBe('nft');
    expect(parsed?.getArgs()?.request_realm).toBe('terafab');

    // Alone, the input with the non-map payload is no atomical.
    expect(AtomicalParserService.parse(txWithScript(notAMap))).toBeNull();
  });

  it('ATOM-05b: meta, args, ctx and init are not checked against the whitelist (util_atomicals.py:1318-1331)', () => {
    // Pins today's behaviour: {"args": 5} is skipped by the reference
    // (`is_sanitized_dict_whitelist_only` needs a dict); ours reports the
    // atomical and returns no args.
    const argsNotADict = PUBKEY_CHECKSIG + ENVELOPE_START + '036e6674' + '07a1646172677305' + '68';
    const parsed = AtomicalParserService.parse(txWithScript(argsNotADict));
    expect(parsed?.operation).toBe('nft');
    expect(parsed?.getArgs()).toBeNull();
  });

  it('ATOM-06: no atomicals below ATOMICALS_ACTIVATION_HEIGHT 808080 (coins.py:692, block_processor.py:3646)', async () => {
    expect(ATOMICALS_ACTIVATION_HEIGHT).toBe(808_080);
    const tx = readTransaction(DFT_TXID);
    expect(tx.status.block_height).toBe(808081);
    expect(AtomicalParserService.parse(tx)?.operation).toBe('dft');
    expect(AtomicalParserService.parse({ ...tx, status: { ...tx.status, block_height: 808_080 } })?.operation).toBe('dft');
    expect(AtomicalParserService.parse({ ...tx, status: { ...tx.status, block_height: 808_079 } })).toBeNull();
    expect(AtomicalParserService.parse({ ...tx, status: { confirmed: false } as Tx['status'] })?.operation).toBe('dft');

    const before = await DigitalArtifactAnalyserService.analyseTransaction({ ...tx, status: { ...tx.status, block_height: 808_079 } }, 0n);
    expect(before & OrdpoolTransactionFlags.ordpool_atomical).toBe(0n);
  });

  it('ATOM-09: the OP_RETURN payment markers are not detected (util_atomicals.py:1186-1255)', () => {
    // Pins today's behaviour: `6a 04 61746f6d 01 70 <36-byte id>` marks a
    // subrealm payment upstream; ours reads witnesses only.
    const tx = readTransaction(CAT21_GENESIS_TXID);
    const marker = '6a0461746f6d0170' + '00'.repeat(36);
    const withMarker = { ...tx, vout: [...tx.vout, { ...tx.vout[0], scriptpubkey: marker, scriptpubkey_type: 'op_return', value: 0 }] };
    expect(AtomicalParserService.parse(withMarker)).toBeNull();
  });

  it('ATOM-10: an envelope in any input is reported, not only in input 0 (util_atomicals.py:1301)', () => {
    // Pins today's behaviour: most operations act only from input 0
    // upstream; ours reports the real dft reveal behind a non-atomical input.
    const cat21 = readTransaction(CAT21_GENESIS_TXID);
    const dft = readTransaction(DFT_TXID);
    const tx = { ...dft, vin: [cat21.vin[0], dft.vin[0]] };
    expect(AtomicalParserService.parse(tx)?.operation).toBe('dft');
  });

  it('ATOM-11: SYNTHETIC INPUT, a payload with a reserved key is skipped like one that is no dict', async () => {
    // SYNTHETIC INPUT: no transaction with a reserved key is known, so real data is changed here.
    const dft = readTransaction(DFT_TXID);
    expect(AtomicalParserService.parse(dft)?.getArgs()?.['max_mints']).toBe(21000);
    // The real payload with the key `max_mints` renamed, both names have 9 characters
    const renamed = txWithScript(renameKey(revealScript(DFT_TXID), 'max_mints', '__proto__'));
    expect(AtomicalParserService.parse(renamed)).toBeNull();
    const flags = await DigitalArtifactAnalyserService.analyseTransaction(renamed, 0n);
    expect(flags & OrdpoolTransactionFlags.ordpool_atomical).toBe(0n);
    // On its own `prototype` is a key like any other
    const harmless = txWithScript(renameKey(revealScript(DFT_TXID), 'max_mints', 'prototype'));
    expect(AtomicalParserService.parse(harmless)?.getArgs()?.['prototype']).toBe(21000);
  });
});

import { getBlock840000Txns } from '../../testdata/block_840000_txns';
import { readTransaction } from '../../testdata/test.helper';
import { DigitalArtifactAnalyserService } from '../digital-artifact-analyser.service';
import { bytesToHex } from '../lib/conversions';
import { RuneParserService } from '../rune/rune-parser.service';
import {
  commitmentHasAtLeast6Confirmations,
  isTaprootPrevoutType,
  isUncommonGoodsMint,
  removeSpacers,
  RuneFlaw,
} from '../rune/rune-parser.service.helper';
import { findCommitment } from '../rune/rune-parser.service.helper.findCommitment';
import { Rune } from '../rune/src/rune';
import { Network } from '../rune/src/network';

/**
 * Contract tests for docs/runes-mapping.md. Each test runs the real parser;
 * the title starts with the row id. Source: ord as built by cat21-ord
 * e8e1fa71ea6ba793bef92dc2f16fb12af095afe0 (0.29.2-48).
 */
describe('runes mapping contracts', () => {

  it('ENV-12: an empty payload is a valid runestone (runestone.rs:121-126)', () => {
    // 6a 5d 01 00: OP_RETURN OP_PUSHNUM_13 OP_PUSHBYTES_1 00
    const parsed = RuneParserService.parse(readTransaction('28baf9374797230174803b0c3f63fd39e22bb1972a25cc2af4e791ca8fc89dae'));
    expect(parsed?.runestone).toEqual({});
    expect(parsed?.cenotaph).toBe(null);
  });

  it('IDX-10: a mint is reported and counted as written, mintability is the indexer\'s call', async () => {
    // A mint of UNCOMMON•GOODS (1:0). ord credits it only while the rune is
    // mintable (entry.rs:59-83); the parser reports the runestone's mint field
    // and the analyser counts it as a mint attempt.
    const tx = readTransaction('7f4c516ca5b7b2b747bb04e0bd50aef2e8c4c34d78e681be40c5d93c9d635972');
    const parsed = RuneParserService.parse(tx);
    expect(parsed?.runestone?.mint).toEqual({ block: 1n, tx: 0 });
    const stats = await DigitalArtifactAnalyserService.analyseTransactions([tx]);
    expect(stats.runes.runeMintActivity).toEqual([['1:0', 1]]);
    expect(stats.runes.uniqueMintsCount).toBe(1);
    expect(stats.runes.uniqueMintsCountNonUncommon).toBe(0);
  });

  it('UG-01: UNCOMMON•GOODS is recognised by id 1:0 alone, with no network check (ord inserts it on mainnet only)', () => {
    const parsed = RuneParserService.parse(readTransaction('7f4c516ca5b7b2b747bb04e0bd50aef2e8c4c34d78e681be40c5d93c9d635972'));
    const runestone = parsed?.runestone;
    if (!runestone) {
      throw new Error('runestone not decoded');
    }
    expect(isUncommonGoodsMint(runestone)).toBe(true);
    expect(isUncommonGoodsMint.length).toBe(1);
  });

  it('NET-02: the rune Network enum has no testnet4 (ordpool v2 is mainnet-only)', () => {
    expect(Object.keys(Network).filter(k => isNaN(Number(k)) && typeof (Network as unknown as Record<string, unknown>)[k] === 'number'))
      .toEqual(['MAINNET', 'SIGNET', 'TESTNET', 'REGTEST', 'FRACTAL']);
    expect(Network.getFirstRuneHeight(Network.MAINNET)).toBe(840000);
  });
  // D-05: validateRune leniencies. validateRune has no production caller;
  // these tests pin what it answers today.

  it('IDX-04: an etching of an already etched name validates as OK (RUNESTOTHEMOON, ord ignored it)', () => {
    // RUNES•TO•THE•MOON was etched earlier in block 840000 (854341c9..);
    // ord ignored this second etching of the same rune (rune_updater.rs:353).
    const txn = readTransaction('1d4a587afd527a6e1bb4b1ef8015830ca6cee312313b5e415184a31626bec752');
    const etching = RuneParserService.parse(txn)?.runestone?.etching;
    expect(etching?.runeName).toBe('RUNESTOTHEMOON');
    expect(RuneParserService.validateRune(txn, [], Network.MAINNET, etching)).toBe(null);
  });

  it('IDX-05: the commitment is one whole push of the tapscript, as in ord', () => {
    // Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z: OP_PUSHBYTES_9 <commitment> sits inside the
    // tapscript (witness element 1).
    const txn = readTransaction('2bb85f4b004be6da54f766c17c1e855187327112c231ef2ff35ebad0ea67c69e');
    const commitmentHex = bytesToHex(Rune.fromString('ZZZZZFEHUZZZZZ').commitment);
    const witness = txn.vin[0].witness ?? [];
    expect(witness.map(w => w.includes('09' + commitmentHex))).toEqual([false, true, false]);
    expect(findCommitment(txn, 'Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z')).toBe(txn.vin[0]);

    // AQHT commits to 6f72, which the tapscript holds only as the start of the
    // push "ord" (6f7264).
    expect(bytesToHex(Rune.fromString('AQHT').commitment)).toBe('6f72');
    expect(witness.map(w => w.includes('6f72'))).toEqual([false, true, false]);
    expect(findCommitment(txn, 'AQHT')).toBe(null);
  });

  it('IDX-06: the commitment input may spend a v1_p2tr or an unknown output', () => {
    // Pure helper on esplora's scriptpubkey_type vocabulary.
    expect(['v1_p2tr', 'unknown', 'v0_p2wpkh', 'v0_p2wsh', 'p2sh', undefined].map(isTaprootPrevoutType))
      .toEqual([true, true, false, false, false, false]);
    const txn = readTransaction('2bb85f4b004be6da54f766c17c1e855187327112c231ef2ff35ebad0ea67c69e');
    expect(txn.vin[0].prevout?.scriptpubkey_type).toBe('v1_p2tr');
  });

  it('IDX-08: a commitment whose height is unknown counts as six confirmations deep', () => {
    // No parent status passed: ord would panic (rune_updater.rs:427-435).
    const txn = readTransaction('2bb85f4b004be6da54f766c17c1e855187327112c231ef2ff35ebad0ea67c69e');
    const etching = RuneParserService.parse(txn)?.runestone?.etching;
    expect(RuneParserService.validateRune(txn, [], Network.MAINNET, etching)).toBe(null);
    expect(commitmentHasAtLeast6Confirmations(840000, undefined)).toBe(true);
    expect(commitmentHasAtLeast6Confirmations(840000, 839996)).toBe(false);
  });

  it('IDX-09: an unnamed etching is valid with no name, unlock, commitment or taproot check, as in ord', () => {
    // ord runs the minimum, reserved, taken and commitment checks only for a
    // named etching; an unnamed one gets Rune::reserved(height, tx_index)
    // (rune_updater.rs:350-371). validateRune has no production caller.
    //
    // 8993278d, 6a 5d 0f | 02 01 | 01 06 | 06 80809aa6eaafe301 | 16 01: OP_RETURN
    // OP_PUSHNUM_13 push15, then Flags (tag 2) = etching, Divisibility (tag 1)
    // = 6, Premine (tag 6), Pointer (tag 22) = 1; no Rune field. ord etched it
    // as 979366:215 (AAAAAAAAAAAAAAABDUSSSGDWRKP); confirmed below A's unlock height.
    const unnamed = readTransaction('8993278dc19d87c3f965343a08a148cb05c940a2b802e8386e0098d6690fe5a5');
    const etching = RuneParserService.parse(unnamed)?.runestone?.etching;
    expect(etching?.runeName).toBe(undefined);
    expect(etching?.divisibility).toBe(6);
    expect(unnamed.status.block_height).toBe(979366);
    expect(RuneParserService.validateRune(unnamed, [], Network.MAINNET, etching)).toBe(null);

    // 6e9cbe05: unnamed etching spending only v0_p2wpkh inputs, so no input
    // is taproot. ord etched it as 923327:1765 (AAAAAAAAAAAAAAABCCKEDVTCDZP).
    const p2wpkh = readTransaction('6e9cbe058bb76486963ce48b6f0eed7a9162a7d2c392c9c71df017d1326c593b');
    const p2wpkhEtching = RuneParserService.parse(p2wpkh)?.runestone?.etching;
    expect(p2wpkhEtching?.runeName).toBe(undefined);
    expect(p2wpkh.vin.map(v => v.prevout?.scriptpubkey_type)).toEqual(['v0_p2wpkh', 'v0_p2wpkh', 'v0_p2wpkh', 'v0_p2wpkh']);
    expect(RuneParserService.validateRune(p2wpkh, [], Network.MAINNET, p2wpkhEtching)).toBe(null);
  });

  it('SPC-02: removeSpacers strips • only and accepts any spacer position', () => {
    // Pure helper on strings. ord's SpacedRune also accepts '.', and rejects
    // a leading, double or trailing spacer (spaced_rune.rs:17-47).
    expect(removeSpacers('Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z')).toBe('ZZZZZFEHUZZZZZ');
    expect(removeSpacers('A.B')).toBe('A.B');
    expect(removeSpacers('•A••B•')).toBe('AB');
  });

  // D-06: cosmetic, the parser parts.

  it('the script alone decides, not the output type (SYNTHETIC INPUT: the output script of a real runestone, replaced)', () => {
    // Bitcoin Core calls these scripts `nonstandard`, Esplora calls them `op_return`:
    // OP_RETURN OP_PUSHNUM_13 followed by a truncated OP_PUSHDATA1, by OP_VERIFY
    // None of the 252,952 transactions with a runestone script in a sample of 236
    // mainnet blocks (heights 767505 to 980655) has such a script.
    for (const scriptpubkey of ['6a5d4c', '6a5d69']) {
      for (const scriptpubkey_type of ['nonstandard', 'op_return']) {
        const tx = readTransaction('28baf9374797230174803b0c3f63fd39e22bb1972a25cc2af4e791ca8fc89dae');
        const vout = tx.vout.map(output => output.scriptpubkey.startsWith('6a5d') ? { ...output, scriptpubkey, scriptpubkey_type } : output);
        const parsed = RuneParserService.parse({ ...tx, vout });
        expect(parsed?.runestone).toBe(null);
        expect(parsed?.cenotaph?.flaws).toEqual([scriptpubkey === '6a5d4c' ? 'invalid_script' : 'opcode']);
      }
    }
  });

  it('CEN-01: a cenotaph keeps every flaw; flaws[0] is the single flaw ord records', () => {
    const parsed = RuneParserService.parse(readTransaction('25d919c2f02c00ef26a4d674ac1ecffd92684bce35fc449b7834841fd017a9f9'));
    expect(parsed?.cenotaph?.flaws).toEqual(['truncated_field', 'unrecognized_even_tag']);
  });

  it('CEN-03: flaw names are snake_case strings, not ord\'s kebab-case', () => {
    const parsed = RuneParserService.parse(readTransaction('25d919c2f02c00ef26a4d674ac1ecffd92684bce35fc449b7834841fd017a9f9'));
    expect(parsed?.cenotaph?.flaws?.[0]).toBe('truncated_field');
  });

  it('IDX-18: an etching without divisibility reports it as undefined, where ord stores 0', () => {
    const etching = RuneParserService.parse(readTransaction('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f'))?.runestone?.etching;
    expect(etching?.runeName).toBe('TAPROOT•WIZARDS');
    expect(etching?.divisibility).toBe(undefined);
    expect(etching?.premine).toBe(2100000000n);
  });

  it('IDX-11: height and offset terms are reported as written, no combined mint window', () => {
    // SATOSHI•NAKAMOTO in block 840000: height end 1050000 and offset start 1.
    // ord's window would be start = 840000 + 1, end = 1050000 (entry.rs:111-143).
    const txn = getBlock840000Txns().find(t => t.txid === 'bf8ae553a62d89b08fd4f881c18f6d55e9cc4ae44099f657285a3953b46537c0');
    if (!txn) {
      throw new Error('fixture missing from block 840000');
    }
    const terms = RuneParserService.parse(txn)?.runestone?.etching?.terms;
    expect(terms?.height).toEqual({ start: undefined, end: 1050000n });
    expect(terms?.offset).toEqual({ start: 1n, end: undefined });
  });
});

import { getTapscriptElement } from '../inscription/inscription-parser.service.helper';
import { bytesToHex, hexToBytes } from '../lib/conversions';
import { OP_PUSHDATA4 } from '../lib/op-codes';
import { readInstruction, ScriptInstruction } from '../lib/reader';
import { IEsploraApi } from '../types/mempool';
import { removeSpacers } from './rune-parser.service.helper';
import { Rune } from './src/rune';

/**
 * True if one push of the script carries exactly the given bytes, however the
 * push is encoded.
 *
 * This is the comparison of ord's `tx_commits_to_rune`: it reads
 * `tapscript.instructions()`, stops at the first instruction that cannot be
 * decoded, and compares the `push_bytes()` of each one. OP_1NEGATE and
 * OP_PUSHNUM_1 to OP_PUSHNUM_16 have no `push_bytes()` in rust-bitcoin, so
 * OP_PUSHNUM_1 (0x51) is not a push of 0x01 here. OP_0 is a push of zero bytes.
 *
 * @param script - The hex encoded script.
 * @param data - The bytes that a single push has to carry.
 */
export function scriptPushesExactly(script: string, data: Uint8Array): boolean {

  const raw = hexToBytes(script);
  const dataHex = bytesToHex(data);
  let pointer = 0;

  while (pointer < raw.length) {

    let instruction: ScriptInstruction;
    try {
      instruction = readInstruction(raw, pointer);
    } catch {
      // A push that runs past the end of the script: ord reads no further either
      return false;
    }

    // OP_0, OP_PUSHBYTES_1 to OP_PUSHBYTES_75 and OP_PUSHDATA1/2/4 are the
    // opcodes 0x00 to 0x4e. The number opcodes start above them.
    if (instruction.opcode <= OP_PUSHDATA4 &&
      instruction.data?.length === data.length &&
      bytesToHex(instruction.data) === dataHex) {
      return true;
    }

    pointer = instruction.next;
  }

  return false;
}

/**
 * Helper method to find the vin that contains the given commitment in its tapscript.
 *
 * Is it meant to be possible to etch without an inscription, or even a valid "ord" envelope?
 * https://github.com/ordinals/ord/issues/3494
 * --> Yup, that's definitely allowed.
 *
 * The rune updater looks through all input witness instructions for a valid commitment,
 * so it doesn't need to be in an envelope or inscription.
 *
 * Instead of the usual:
 *
 * FALSE
 * IF
 * "ord"
 * RUNE_TAG <rune_commitment>
 * ...
 * ENDIF
 *
 * envelope, it can also have the following:
 *
 * FALSE
 * IF
 * <rune_commitment>
 * ENDIF
 *
 * And the cheapest way include a commitment is PUSHDATA <rune_commitment> OP_DROP,
 * since it saves two instructions over FALSE IF <rune_commitment> ENDIF.
 *
 * https://github.com/ordinals/ord/issues/3494#issuecomment-2045712765
 *
 * The actual implementation in ord is here:
 * https://github.com/ordinals/ord/blob/1ae542fd703253499d0b2ea29af077cf7a24b748/src/index/updater/rune_updater.rs#L402
 *
 * The Tapscript instructions are parsed, and the updater checks each instruction to see if it contains a push operation.
 * If it finds a push operation, it compares the bytes of the pushed data with the rune commitment.
 * If they don’t match, the loop continues. We do the same.
 *
 * Whether the spent output is taproot and old enough is not checked here, see
 * validateRune.
 *
 * @param transaction - The transaction object that contains an array of vin.
 * @param runeName - The rune name as a string which will be encoded as a commitment.
 * @returns The vin object that satisfies the commitment condition or null if not found.
 */
export function findCommitment(transaction: { vin: IEsploraApi.Vin[] }, runeName: string): IEsploraApi.Vin | null {

  // Clean rune name (e.g., Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z to ZZZZZFEHUZZZZZ)
  const cleanedRuneName = removeSpacers(runeName);
  const commitment = Rune.fromString(cleanedRuneName).commitment;

  for (const vin of transaction.vin) {
    const tapscript = vin.witness && getTapscriptElement(vin.witness);

    if (tapscript && scriptPushesExactly(tapscript, commitment)) {
      return vin;
    }
  }

  return null;
}


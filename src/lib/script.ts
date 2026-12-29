import { OPS_BY_NAME, OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4 } from './op-codes';
import { bytesToHex, hexToBytes } from './conversions';
import { readPushdata } from './reader';

/**
 * Determines if an opcode represents a data push operation.
 *
 * @param opcode - The opcode to evaluate.
 * @returns True if the opcode represents a data push.
 */
function isDataPushOpcode(opcode: number): boolean {
  // Opcodes from 0x01 to 0x4b (decimal values 1 to 75) are special opcodes that indicate a data push is happening.
  return (0x01 <= opcode && opcode <= 0x4b) ||
         (opcode === OP_PUSHDATA1 ||
          opcode === OP_PUSHDATA2 ||
          opcode === OP_PUSHDATA4);
}

/**
 * Parses a Bitcoin script and extracts its components (opcodes and data).
 *
 * Returns a flat array where each element is either:
 * - A number (opcode, e.g. OP_FALSE=0x00, OP_IF=0x63, OP_CHECKSIG=0xac)
 * - A Uint8Array (push data bytes)
 *
 * Used by both the SRC-20 and Counterparty parsers for multisig pubkey extraction
 * and P2TR witness envelope parsing.
 *
 * @param bytes - A Uint8Array representing the script in bytes.
 * @returns An array where each element is either an opcode or a Uint8Array of data bytes.
 */
export function parseScript(bytes: Uint8Array): Array<number | Uint8Array> {
  const chunks: Array<number | Uint8Array> = [];
  let i = 0;

  while (i < bytes.length) {
    const opcode = bytes[i];

    if (isDataPushOpcode(opcode)) {
      // Use readPushdata for handling data push opcodes
      const [data, newPointer] = readPushdata(bytes, i);
      chunks.push(data);
      i = newPointer;
    } else {
      // Handle non-push opcodes
      chunks.push(opcode);
      i++;
    }
  }

  return chunks;
}

/**
 * Extracts public keys from a multisig script as raw byte arrays.
 *
 * Skips the first element (OP_N required signatures) and last two elements
 * (OP_N total keys + OP_CHECKMULTISIG), returning only the embedded pubkeys.
 *
 * Used by the Counterparty parser to avoid the hex round-trip overhead.
 *
 * @param scriptpubkey - The scriptpubkey in hex format
 * @returns An array of public keys as Uint8Array (typically 33 bytes each).
 */
export function extractPubkeysRaw(scriptpubkey: string): Uint8Array[] {

  const bytes = hexToBytes(scriptpubkey);
  const chunks = parseScript(bytes);

  const pubkeys: Uint8Array[] = [];
  for (let i = 1; i < chunks.length - 2; i++) {
    if (typeof chunks[i] !== 'number') {
      pubkeys.push(chunks[i] as Uint8Array);
    }
  }

  return pubkeys;
}

/**
 * Extracts public keys from a multisig script as hex strings.
 *
 * Convenience wrapper around extractPubkeysRaw for callers that need hex strings
 * (e.g. SRC-20 parser which concatenates hex strings for ARC4 decryption).
 *
 * @param hex - The redeem script in hex format
 * @returns An array of public keys as hex strings.
 */
export function extractPubkeys(hex: string): string[] {
  return extractPubkeysRaw(hex).map(bytesToHex);
}

/**
 * The SRC-20 / STAMP wire format packs its payload into the first two public
 * keys of each multisig output. Concatenate those keys into the hex string the
 * ARC4 layer decrypts, stripping the one-byte sign prefix and the trailing
 * nonce byte from every key (`substring(2, 64)`). `unknown` script types are
 * included because a bare multisig often classifies as unknown.
 */
export function concatenateMultisigPubkeys(
  vout: { scriptpubkey: string; scriptpubkey_type: string }[],
): string {
  return vout
    .filter(v => v.scriptpubkey_type === 'multisig' || v.scriptpubkey_type === 'unknown')
    .map(v => {
      const pubkeys = extractPubkeys(v.scriptpubkey);
      return [pubkeys[0], pubkeys[1]];
    })
    .flat()
    .map(key => key.substring(2, 64))
    .join('');
}

/** Width in bytes of the little-endian length that follows each OP_PUSHDATA opcode. */
const PUSHDATA_LENGTH_BYTES: Readonly<Record<string, number>> = {
  OP_PUSHDATA1: 1,
  OP_PUSHDATA2: 2,
  OP_PUSHDATA4: 4,
};

const byteToHex = (byte: number): string => byte.toString(16).padStart(2, '0');

/**
 * rust-bitcoin's name of each opcode. Where `OPS_BY_NAME` has several names for
 * a byte, the last one is rust-bitcoin's.
 */
const RUST_OPCODE_NAMES: readonly string[] = (() => {
  const names: string[] = [];
  for (const [name, byte] of Object.entries(OPS_BY_NAME)) {
    names[byte] = name;
  }
  for (let n = 1; n <= 75; n++) {
    names[n] = `OP_PUSHBYTES_${n}`;
  }
  for (let n = 1; n <= 16; n++) {
    names[0x50 + n] = `OP_PUSHNUM_${n}`;
  }
  for (let byte = 187; byte <= 254; byte++) {
    names[byte] = `OP_RETURN_${byte}`;
  }
  return names;
})();

/**
 * Writes a script as text, as Esplora does in its `_asm` fields:
 * rust-bitcoin's `Script::to_asm_string` (`bytes_to_asm_fmt` in 0.32.8,
 * `src/blockdata/script/mod.rs`). The opposite direction is `asmToHex`.
 *
 * A push that claims more bytes than the script holds ends the text with
 * `<push past end>`. If the script ends within the length of an OP_PUSHDATA,
 * the text ends with `<unexpected end>`, without the opcode and, as
 * rust-bitcoin writes it, without a space before it.
 *
 * @param script - The hex encoded script.
 */
export function scriptToAsm(script: string): string {
  const hex = script.toLowerCase();
  const byteAt = (index: number) => parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  const length = Math.floor(hex.length / 2);
  const tokens: string[] = [];
  let position = 0;

  while (position < length) {
    const opcode = byteAt(position++);
    const name = RUST_OPCODE_NAMES[opcode];

    let size = opcode <= 75 ? opcode : 0;
    const lengthBytes = PUSHDATA_LENGTH_BYTES[name] ?? 0;
    if (position + lengthBytes > length) {
      return tokens.join(' ') + '<unexpected end>';
    }
    for (let i = lengthBytes - 1; i >= 0; i--) {
      size = size * 256 + byteAt(position + i); // little endian
    }
    position += lengthBytes;

    tokens.push(name);
    if (size === 0) {
      continue;
    }
    if (position + size > length) {
      tokens.push('<push past end>');
      break;
    }
    tokens.push(hex.slice(position * 2, (position + size) * 2));
    position += size;
  }
  return tokens.join(' ');
}

/**
 * Reverse direction of `parseScript`: takes a Bitcoin Script ASM string as
 * rust-bitcoin's `Script::to_asm_string` writes it and returns the script
 * bytes as a hex string. ord prints it inside `<dd class=monospace>` on its
 * /output page (`templates/output.html`).
 *
 * Supported token shapes (`bytes_to_asm_fmt` in rust-bitcoin 0.32.8,
 * `src/blockdata/script/mod.rs`; names from `src/blockdata/opcodes.rs`):
 *   - `OP_PUSHBYTES_<N>` where N is 1..75 -- emit byte N (the inline
 *     data-push opcode) followed by the next token's raw hex bytes
 *     (which MUST be 2*N hex chars).
 *   - `OP_PUSHDATA1` / `OP_PUSHDATA2` / `OP_PUSHDATA4` -- emit the
 *     opcode byte plus the appropriate little-endian length prefix
 *     plus the next token's raw hex. A push of zero bytes has no operand:
 *     the next opcode follows directly, or the script ends.
 *   - `OP_PUSHNUM_<N>` for N in 1..16 -- aliases for OP_1..OP_16,
 *     bytes 0x51..0x60.
 *   - `OP_RETURN_<N>` for N in 187..254 -- the bytes without an opcode,
 *     N is the byte itself.
 *   - Any other named opcode -- looked up in `OPS_BY_NAME`.
 *
 * A script whose last push is cut off is written with `<push past end>` or
 * `<unexpected end>` in place of the remaining bytes. Those bytes are not in
 * the text, so the script cannot be recovered and this function throws.
 *
 * Hex data only ever appears as a push operand and is consumed inside the
 * push branch that precedes it, so there is no standalone-hex token shape.
 * Any token that isn't a recognized opcode or push throws `unknown ASM
 * token` -- including a bare decimal ("2024") or bare hex ("deadbeef"),
 * which `bytes_to_asm_fmt` never writes. Fail loud rather than emit bytes we
 * can't attribute to a real opcode.
 *
 * Use case: HTML-scraped `script_pubkey` ASM tokens must be re-encoded
 * back to hex to match what `ord server --enable-json-api` emits for
 * /output and /tx endpoints.
 */
export function asmToHex(asm: string): string {
  const tokens = asm.trim().split(/\s+/).filter(t => t.length > 0);
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    // Inline data-push opcodes: OP_PUSHBYTES_<N> where 1 <= N <= 75.
    // The opcode byte itself IS the length N (in Bitcoin Script).
    if (t.startsWith('OP_PUSHBYTES_')) {
      const n = Number(t.slice('OP_PUSHBYTES_'.length));
      if (!Number.isInteger(n) || n < 1 || n > 75) {
        throw new Error(`asmToHex: bad OP_PUSHBYTES suffix in "${t}"`);
      }
      out += byteToHex(n);
      const operand = tokens[++i];
      if (operand === undefined || !/^[0-9a-fA-F]*$/.test(operand)) {
        throw new Error(`asmToHex: ${t} not followed by hex operand`);
      }
      if (operand.length !== n * 2) {
        throw new Error(`asmToHex: ${t} operand length mismatch (got ${operand.length}, want ${n * 2})`);
      }
      out += operand.toLowerCase();
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(PUSHDATA_LENGTH_BYTES, t)) {
      const next = tokens[i + 1];
      let operand = '';
      if (next !== undefined && !next.startsWith('OP_')) {
        if (!/^[0-9a-fA-F]+$/.test(next) || next.length % 2 !== 0) {
          throw new Error(`asmToHex: ${t} not followed by hex operand`);
        }
        operand = next.toLowerCase();
        i++;
      }
      const lengthBytes = PUSHDATA_LENGTH_BYTES[t];
      const len = operand.length / 2;
      if (len >= 256 ** lengthBytes) {
        throw new Error(`asmToHex: ${t} operand too long (${len} bytes)`);
      }
      out += byteToHex(OPS_BY_NAME[t]);
      for (let k = 0; k < lengthBytes; k++) {
        out += byteToHex(Math.floor(len / 256 ** k) % 256);
      }
      out += operand;
      continue;
    }

    // Named opcode in the full table.
    if (Object.prototype.hasOwnProperty.call(OPS_BY_NAME, t)) {
      out += byteToHex(OPS_BY_NAME[t]);
      continue;
    }

    // OP_PUSHNUM_<N>: alias for OP_<N> (bytes 0x51..0x60 for N in 1..16).
    if (t.startsWith('OP_PUSHNUM_')) {
      const n = Number(t.slice('OP_PUSHNUM_'.length));
      if (!Number.isInteger(n) || n < 1 || n > 16) {
        throw new Error(`asmToHex: bad OP_PUSHNUM suffix in "${t}"`);
      }
      out += byteToHex(0x50 + n);
      continue;
    }

    // OP_RETURN_<N>: the byte N itself, for the bytes without an opcode.
    const unassigned = /^OP_RETURN_(\d{3})$/.exec(t);
    if (unassigned && Number(unassigned[1]) >= 187 && Number(unassigned[1]) <= 254) {
      out += byteToHex(Number(unassigned[1]));
      continue;
    }

    throw new Error(`asmToHex: unknown ASM token "${t}"`);
  }
  return out;
}

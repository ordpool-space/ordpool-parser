import { STAMP_BURNKEYS } from '../stamp/stamp-parser.service.helper';

// The five key-burn public keys of stampchain config.py:603-609.
export const knownKeyBurnAddresses = STAMP_BURNKEYS;

/**
 * Checks if a given transaction contains any known stamps key burn addresses
 * see https://github.com/mikeinspace/stamps/blob/main/Key-Burn.md
 *
 * This method doesn't extract public keys, but searches the scriptpubkey strings for known burn addresses.
 * There could be potential false positives if the scriptpubkey includes the same strings in an unrelated context.
 * A quick pre-filter only: the parsers decide with decryptStampMultisig, which
 * reads the burnkey from the third key of a strict 1-of-3 multisig.
 *
 * @param transaction - The Bitcoin transaction to check.
 * @returns Returns true if any multisig output contains a known key burn address, otherwise false.
 */
export function hasKeyBurn(transaction: {
  vout: {
    scriptpubkey: string,
    scriptpubkey_type: string
  }[];
}) {

  for (const vout of transaction.vout) {
    if (vout.scriptpubkey_type === 'multisig' || vout.scriptpubkey_type === 'unknown') {
      for (const keyBurn of knownKeyBurnAddresses) {
        if (vout.scriptpubkey.includes(keyBurn)) {
          return true;
        }
      }
    }
  }

  return false;
}

// Re-export shared script utilities for backwards compatibility
export { parseScript, extractPubkeys, extractPubkeysRaw, concatenateMultisigPubkeys } from '../lib/script';

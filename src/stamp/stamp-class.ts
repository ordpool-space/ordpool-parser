export type StampClass = 'stamp' | 'cursed' | 'posh';

/** Text and data formats that never make a regular stamp. */
export const POOR_SUFFIXES: ReadonlySet<string | null> = new Set(['css', 'js', 'json', 'octet-stream', 'plain', 'x-empty']);

/** The first letter `A` is reserved for numeric Counterparty assets, it is followed by a number. */
export function isNumericAsset(assetName: string): boolean {
  return assetName.startsWith('A');
}

/**
 * Sorts a stamp into its class.
 *
 * @param assetName - Name of the Counterparty asset.
 * @param known - True when the content was recognised as a file.
 * @param suffix - Suffix of the file, null when it has none.
 * @param viaOpReturn - True when the issuance data came through an OP_RETURN output.
 * @returns The class, or null for zlib data, which stays undecided.
 */
export function stampClass(
  assetName: string,
  known: boolean,
  suffix: string | null,
  viaOpReturn: boolean,
): StampClass | null {
  if (suffix === 'zlib') {
    return null;
  }
  if (POOR_SUFFIXES.has(suffix)) {
    return 'cursed';
  }
  if (!isNumericAsset(assetName)) {
    return 'posh';
  }
  return known && !viaOpReturn ? 'stamp' : 'cursed';
}

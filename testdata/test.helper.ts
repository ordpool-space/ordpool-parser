import fs from 'fs';
import { IEsploraApi } from '../src';
import zlib from 'zlib';


export function readTransaction(txId: string): IEsploraApi.Transaction {

  const jsonString = fs.readFileSync(`testdata/tx_${txId}.json`, 'utf8');
  const txn = JSON.parse(jsonString);
  return txn;
}

/**
 * Reads a UTF-8 text file and encodes its contents in Base64.
 *
 * @param inscriptionId - The identifier for the inscription.
 * @param fileEnding - The file extension/type.
 * @returns Base64 encoded content of the text file.
 */
export function readInscriptionAsBase64(inscriptionId: string, fileEnding: string): string {
  const filePath = `testdata/inscription_${inscriptionId}.${fileEnding}`;
  const fileContent = fs.readFileSync(filePath, 'utf8');
  return Buffer.from(fileContent, 'utf8').toString('base64');
}

/**
 * Reads a binary file and encodes its contents in Base64.
 *
 * @param inscriptionId - The identifier for the inscription.
 * @param fileEnding - The file extension/type.
 * @returns Base64 encoded content of the binary file.
 */
export function readBinaryInscriptionAsBase64(inscriptionId: string, fileEnding: string): string {
  const filePath = `testdata/inscription_${inscriptionId}.${fileEnding}`;
  const fileContent: Buffer = fs.readFileSync(filePath);
  return Buffer.from(fileContent as unknown as Uint8Array).toString('base64');
}

/**
* Reads a binary file and returns its contents as a Uint8Array.
*
* @param fileName - The file name.
* @returns Uint8Array containing the content of the binary file.
*/
export function readBinaryFileAsUint8Array(fileName: string): Uint8Array {
 const filePath = `testdata/${fileName}`;
 const buffer = fs.readFileSync(filePath);
 // Node's Buffer extends Uint8Array but fails deep equality checks against plain Uint8Array.
 // Wrap in a proper Uint8Array for cross-environment compatibility.
 return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/**
 * Loads and decompresses a Brotli compressed file into memory.
 *
 * @param filePath - The path to the Brotli compressed file.
 * @returns The decompressed data as a JSON object.
 */
export function loadCompressedJsonData(fileName: string): any {

  const filePath = `testdata/${fileName}`;
  const compressedData = fs.readFileSync(filePath);
  const decompressedData = zlib.brotliDecompressSync(compressedData as unknown as Uint8Array);

  // Parse the decompressed data as JSON
  return JSON.parse(decompressedData.toString());
}

/**
 * CPU time of a call in milliseconds. Unlike the clock it does not count the
 * time other processes take, so a limit holds on a busy machine too.
 */
export function cpuMs(run: () => void): number {
  const start = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

/** Counts every Uint8Array that a call creates, views on another array included. */
export function countArrays(run: () => void): number {
  const original = globalThis.Uint8Array;
  let created = 0;
  const subarray = jest.spyOn(original.prototype, 'subarray');
  const slice = jest.spyOn(original.prototype, 'slice');
  globalThis.Uint8Array = new Proxy(original, {
    construct(target, args, newTarget) {
      created++;
      return Reflect.construct(target, args, newTarget);
    }
  });
  try {
    run();
    return created + subarray.mock.calls.length + slice.mock.calls.length;
  } finally {
    globalThis.Uint8Array = original;
    subarray.mockRestore();
    slice.mockRestore();
  }
}

/** The UTF-8 bytes of a text as hex. */
export function utf8Hex(text: string): string {
  return Buffer.from(text, 'utf8').toString('hex');
}

/** Renames the one occurrence of a key in a script, to a name of the same length. */
export function renameKey(scriptHex: string, from: string, to: string): string {
  const parts = scriptHex.split(utf8Hex(from));
  if (parts.length !== 2 || from.length !== to.length) {
    throw new Error(`cannot rename ${from} to ${to}`);
  }
  return parts.join(utf8Hex(to));
}

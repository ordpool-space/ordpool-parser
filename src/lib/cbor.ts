// + updated version from https://github.com/code4fukui/CBOR-es
// + modified to basic TypeScript by Johannes
/*
 * The MIT License (MIT)
 *
 * Copyright (c) 2014-2016 Patrick Gansterer <paroga@paroga.com>
 * Copyright (c) 2021 Taisuke Fukuno <fukuno@jig.jp>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

const POW_2_24 = Math.pow(2, -24);
const POW_2_32 = Math.pow(2, 32);
const POW_2_53 = Math.pow(2, 53);

/**
 * Encodes a given value into CBOR (Concise Binary Object Representation) format.
 * This function takes a wide range of JavaScript data types and serializes them into
 * a compact binary format. It supports numbers, strings, arrays, objects, and more.
 *
 * @param value - The value to be encoded into CBOR format.
 *                This can be any type that is supported by the CBOR format,
 *                including primitives, arrays, and objects.
 * @returns A Uint8Array containing the CBOR-encoded data.
 *          This binary representation can be transmitted or stored
 *          and later decoded back into its original format.
 */
function encode(value: unknown): Uint8Array {
  let data = new ArrayBuffer(256);
  let dataView = new DataView(data);
  let lastLength: number;
  let offset = 0;

  function prepareWrite(length: number): DataView {
    let newByteLength = data.byteLength;
    const requiredLength = offset + length;
    while (newByteLength < requiredLength)
      newByteLength <<= 1;
    if (newByteLength !== data.byteLength) {
      const oldDataView = dataView;
      data = new ArrayBuffer(newByteLength);
      dataView = new DataView(data);
      const uint32count = (offset + 3) >> 2;
      for (let i = 0; i < uint32count; ++i)
        dataView.setUint32(i << 2, oldDataView.getUint32(i << 2));
    }

    lastLength = length;
    return dataView;
  }

  // Accepts (and ignores) any return value -- callers pass through the
  // result of DataView setters (which return undefined) for terseness.
  function commitWrite(_unused?: unknown): void {
    offset += lastLength;
  }

  function writeFloat64(value: number): void {
    commitWrite(prepareWrite(8).setFloat64(offset, value));
  }

  function writeUint8(value: number) {
    commitWrite(prepareWrite(1).setUint8(offset, value));
  }

  function writeUint8Array(value: Uint8Array): void {
    const dataView = prepareWrite(value.length);
    for (let i = 0; i < value.length; ++i)
      dataView.setUint8(offset + i, value[i]);
    commitWrite();
  }

  function writeUint16(value: number): void {
    commitWrite(prepareWrite(2).setUint16(offset, value));
  }

  function writeUint32(value: number): void {
    commitWrite(prepareWrite(4).setUint32(offset, value));
  }

  function writeUint64(value: number): void {
    const low = value % POW_2_32;
    const high = (value - low) / POW_2_32;
    const dataView = prepareWrite(8);
    dataView.setUint32(offset, high);
    dataView.setUint32(offset + 4, low);
    commitWrite();
  }

  function writeTypeAndLength(type: number, length: number): void {
    if (length < 24) {
      writeUint8(type << 5 | length);
    } else if (length < 0x100) {
      writeUint8(type << 5 | 24);
      writeUint8(length);
    } else if (length < 0x10000) {
      writeUint8(type << 5 | 25);
      writeUint16(length);
    } else if (length < 0x100000000) {
      writeUint8(type << 5 | 26);
      writeUint32(length);
    } else {
      writeUint8(type << 5 | 27);
      writeUint64(length);
    }
  }

  function encodeItem(value: unknown): void {
    if (value === false)
      return writeUint8(0xf4);
    if (value === true)
      return writeUint8(0xf5);
    if (value === null)
      return writeUint8(0xf6);
    if (value === undefined)
      return writeUint8(0xf7);

    if (typeof value === "bigint") {
      // Encode a BigInt as an 8-byte CBOR integer (major type 0 for >= 0, 1 for
      // negative), so a value that exceeds 2^53 round-trips exactly. Symmetric
      // with the BigInt decode of 8-byte integers.
      const negative = value < 0n;
      const magnitude = negative ? (-1n - value) : value;
      writeUint8((negative ? 1 : 0) << 5 | 27);
      const dataView = prepareWrite(8);
      dataView.setUint32(offset, Number(magnitude >> 32n));
      dataView.setUint32(offset + 4, Number(magnitude & 0xffffffffn));
      return commitWrite();
    }

    switch (typeof value) {
      case "number":
        if (Math.floor(value) === value) {
          if (0 <= value && value <= POW_2_53)
            return writeTypeAndLength(0, value);
          if (-POW_2_53 <= value && value < 0)
            return writeTypeAndLength(1, -(value + 1));
        }
        writeUint8(0xfb);
        return writeFloat64(value);

      case "string":
        const utf8data = new TextEncoder().encode(value);
        writeTypeAndLength(3, utf8data.length);
        return writeUint8Array(utf8data);

      default:
        let length;
        if (Array.isArray(value)) {
          length = value.length;
          writeTypeAndLength(4, length);
          for (let i = 0; i < length; ++i)
            encodeItem(value[i]);
        } else if (ArrayBuffer.isView(value)) {
          const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          writeTypeAndLength(2, bytes.length);
          writeUint8Array(bytes);
        } else if (value instanceof Map) {
          // Encode a Map as a CBOR map in its entry order (unlike a plain
          // object, whose integer-like keys would be reordered). Symmetric with
          // the mapsAsMaps decode option, so an ordered structure round-trips.
          writeTypeAndLength(5, value.size);
          for (const [k, v] of value) {
            encodeItem(k);
            encodeItem(v);
          }
        } else if (value && typeof value === 'object') {
          const obj = value as Record<string, unknown>;
          const keys = Object.keys(obj);
          length = keys.length;
          writeTypeAndLength(5, length);
          for (let i = 0; i < length; ++i) {
            const key = keys[i];
            encodeItem(key);
            encodeItem(obj[key]);
          }
        }
    }
  }

  encodeItem(value);

  return new Uint8Array(data, 0, offset);
}

/**
 * Decodes CBOR formatted data.
 *
 * @param data - The binary data to be decoded in CBOR format.
 * @param tagger - A function to process tagged values. It takes a tag number and its associated value, returning a processed value.
 * @param simpleValue - A function to handle CBOR's simple values. If not a function, it is interpreted as undefined.
 * @param decodeFirstFlag - If set to true, only the first element will be decoded.
 * @returns Returns the decoded value.
 */
function decode(
  data: Uint8Array,
  // Note: invocation order is (value, tag), not (tag, value) -- this matches
  // the original library's call site at major-type 6 below.
  tagger?: (value: unknown, tag: number) => unknown,
  simpleValue?: ((value: number) => unknown),
  decodeFirstFlag: boolean = false,
  // When true, CBOR maps (major type 5) decode to a `Map` instead of a plain
  // object, preserving the byte order of the entries. A plain object reorders
  // integer-like string keys ("10" before "zeta") regardless of insertion
  // order, which loses the creator's trait order; a Map keeps it. Off by
  // default so existing callers are unchanged.
  mapsAsMaps: boolean = false,
  // When true, a text string (major type 3) that is not valid UTF-8 throws
  // instead of yielding U+FFFD replacement characters.
  //
  // Every reference implementation that reads these payloads builds a native
  // string from the bytes and fails when they are not valid UTF-8:
  //
  //   metadata (tag 5)    ord      ciborium    -> Rust String, `.ok()` -> None
  //   properties (tag 17) ord      minicbor    -> Rust String, unwrap_or_default()
  //   atomicals           electrumx cbor2      -> raises CBORDecodeError, the
  //                                               caller's bare `except` skips
  //                                               the whole tx input
  //   counterparty        core     serde_cbor  -> Value::Text(String), Err branch
  //
  // Decoding leniently reports content all four of them drop. Off by default
  // so a caller with no strict reference is unchanged.
  strictUtf8: boolean = false
): unknown {
  const dataByteLength = data.length;
  const dataView = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;

  if (typeof tagger !== "function")
    tagger = function(value) { return value; };
  if (typeof simpleValue !== "function")
    simpleValue = function() { return undefined; };

  function commitRead<T>(length: number, value: T): T {
    offset += length;
    return value;
  }

  function readArrayBuffer(length: number): Uint8Array {
    // Stay inside the VIEW we were handed, not the underlying buffer. The input
    // is usually a subarray of a much larger script, so a length field that
    // claims more bytes than the item holds would otherwise return unrelated
    // bytes that follow it in that script. Rust decoders read a bounded slice
    // and simply hit the end of input here.
    if (offset + length > dataByteLength) {
      throw new Error('Insufficient data: the CBOR item claims more bytes than are available');
    }

    return commitRead(length, new Uint8Array(data.buffer, data.byteOffset + offset, length));
  }

  function readFloat16(): number {
    const tempArrayBuffer = new ArrayBuffer(4);
    const tempDataView = new DataView(tempArrayBuffer);
    const value = readUint16();

    const sign = value & 0x8000;
    let exponent = value & 0x7c00;
    const fraction = value & 0x03ff;

    if (exponent === 0x7c00)
      exponent = 0xff << 10;
    else if (exponent !== 0)
      exponent += (127 - 15) << 10;
    else if (fraction !== 0)
      return (sign ? -1 : 1) * fraction * POW_2_24;

    tempDataView.setUint32(0, sign << 16 | exponent << 13 | fraction << 13);
    return tempDataView.getFloat32(0);
  }

  function readFloat32() {
    return commitRead(4, dataView.getFloat32(offset));
  }

  function readFloat64() {
    return commitRead(8, dataView.getFloat64(offset));
  }

  function readUint8() {
    return commitRead(1, dataView.getUint8(offset));
  }

  function readUint16() {
    return commitRead(2, dataView.getUint16(offset));
  }

  function readUint32() {
    return commitRead(4, dataView.getUint32(offset));
  }

  function readUint64() {
    return readUint32() * POW_2_32 + readUint32();
  }

  function readBreak() {
    if (dataView.getUint8(offset) !== 0xff)
      return false;
    offset += 1;
    return true;
  }

  function readLength(additionalInformation: number): number {
    if (additionalInformation < 24)
      return additionalInformation;
    if (additionalInformation === 24)
      return readUint8();
    if (additionalInformation === 25)
      return readUint16();
    if (additionalInformation === 26)
      return readUint32();
    if (additionalInformation === 27)
      return readUint64();
    if (additionalInformation === 31)
      return -1;
    throw "Invalid length encoding";
  }

  function readIndefiniteStringLength(majorType: number): number {
    const initialByte = readUint8();
    if (initialByte === 0xff)
      return -1;
    const length = readLength(initialByte & 0x1f);
    if (length < 0 || (initialByte >> 5) !== majorType)
      throw "Invalid indefinite length element";
    return length;
  }

  function decodeItem(): unknown {
    const initialByte = readUint8();
    const majorType = initialByte >> 5;
    const additionalInformation = initialByte & 0x1f;
    let length;

    if (majorType === 7) {
      switch (additionalInformation) {
        case 25:
          return readFloat16();
        case 26:
          return readFloat32();
        case 27:
          return readFloat64();
      }
    }

    // 8-byte integers (major type 0/1, additional info 27) can exceed 2^53, so
    // read them as BigInt to stay exact -- trait values are i64, and a Number
    // would silently round anything above Number.MAX_SAFE_INTEGER. Return a
    // Number when the value fits one exactly; otherwise a BigInt.
    if ((majorType === 0 || majorType === 1) && additionalInformation === 27) {
      const magnitude = (BigInt(readUint32()) << 32n) + BigInt(readUint32());
      const intValue = majorType === 0 ? magnitude : (-1n - magnitude);
      return (intValue >= BigInt(Number.MIN_SAFE_INTEGER) && intValue <= BigInt(Number.MAX_SAFE_INTEGER))
        ? Number(intValue)
        : intValue;
    }

    length = readLength(additionalInformation);
    if (length < 0 && (majorType < 2 || 6 < majorType))
      throw "Invalid length";

    // Every array element takes at least one byte and every map entry at least
    // two, so a larger declared length can never be satisfied by the input.
    const minimumItemBytes = majorType === 4 ? 1 : majorType === 5 ? 2 : 0;
    if (length * minimumItemBytes > dataByteLength - offset) {
      throw new Error('Insufficient data: the CBOR item claims more items than are available');
    }

    // Major types 2 (byte string) and 3 (text string) share one payload
    // reader: a definite length reads that many bytes; a negative length marks
    // an indefinite-length string, whose chunks are concatenated until the
    // break. Major type 3 then decodes the resulting bytes as UTF-8.
    const readStringBytes = (len: number): Uint8Array => {
      if (len < 0) {
        const elements = [];
        let fullArrayLength = 0;
        while ((len = readIndefiniteStringLength(majorType)) >= 0) {
          fullArrayLength += len;
          elements.push(readArrayBuffer(len));
        }
        const fullArray = new Uint8Array(fullArrayLength);
        let fullArrayOffset = 0;
        for (let i = 0; i < elements.length; ++i) {
          fullArray.set(elements[i], fullArrayOffset);
          fullArrayOffset += elements[i].length;
        }
        return fullArray;
      }
      return readArrayBuffer(len);
    };

    switch (majorType) {
      case 0:
        return length;
      case 1:
        return -1 - length;
      case 2:
        return readStringBytes(length);
      case 3:
        const data = readStringBytes(length);
        // ignoreBOM keeps a leading U+FEFF instead of swallowing it, which is
        // what Rust does when it builds a String from the same bytes. A title
        // of "﻿t Shroom" must not compare equal to "t Shroom": ord renders
        // the mark, so dropping it silently changes the text we show.
        // `fatal` throws on invalid UTF-8 rather than substituting U+FFFD,
        // matching what every reference does with the same bytes.
        return new TextDecoder('utf-8', { ignoreBOM: true, fatal: strictUtf8 }).decode(data);
      case 4:
        // Grown element by element: the declared length alone allocates nothing.
        const retArray: unknown[] = [];
        if (length < 0) {
          while (!readBreak())
            retArray.push(decodeItem());
        } else {
          for (let i = 0; i < length; ++i)
            retArray.push(decodeItem());
        }
        return retArray;
      case 5:
        if (mapsAsMaps) {
          const retMap = new Map<unknown, unknown>();
          for (let i = 0; i < length || length < 0 && !readBreak(); ++i) {
            const key = decodeItem();
            // A duplicate map key (e.g. a repeated trait name) is a decode error
            // in ord (minicbor), and ord's `unwrap_or_default()` then empties the
            // whole properties field. Throw so the caller returns undefined,
            // matching ord, instead of silently collapsing to the last value.
            if (retMap.has(key)) {
              throw new Error('Duplicate CBOR map key');
            }
            retMap.set(key, decodeItem());
          }
          return retMap;
        }
        const retObject: Record<string | number, unknown> = {};
        for (let i = 0; i < length || length < 0 && !readBreak(); ++i) {
          const key = decodeItem() as string | number;
          // Defined, not assigned: every key becomes an own property, whatever its name.
          Object.defineProperty(retObject, key, {
            value: decodeItem(), writable: true, enumerable: true, configurable: true,
          });
        }
        return retObject;
      case 6:
        return tagger!(decodeItem(), length);
      case 7:
        switch (length) {
          case 20:
            return false;
          case 21:
            return true;
          case 22:
            return null;
          case 23:
            return undefined;
          default:
            return simpleValue!(length);
        }
    }
  }

  const ret = decodeItem();
  if (offset !== dataByteLength && !decodeFirstFlag) {
    throw new Error("Remaining bytes: " + offset + " is not " + dataByteLength);
  }
  return ret;
}


/**
 * Decodes the first element from a given CBOR (Concise Binary Object Representation) encoded data.
 * This function is particularly useful when dealing with CBOR data that contains multiple elements,
 * but only the first element is needed. It utilizes the 'decode' function internally but stops
 * after decoding the first element.
 * @param data - The binary data to be decoded in CBOR format.
 * @param tagger - A function to process tagged values. It takes a tag number and its associated value, returning a processed value.
 * @param simpleValue- A function to handle CBOR's simple values. If not a function, it is interpreted as undefined.
 * @returns Returns the decoded value.
 */
function decodeFirst(
  data: Uint8Array,
  // Note: invocation order is (value, tag), not (tag, value) -- this matches
  // the original library's call site at major-type 6 below.
  tagger?: (value: unknown, tag: number) => unknown,
  simpleValue?: ((value: number) => unknown),
  // Forwarded to `decode`; see the strictUtf8 note there for why each caller
  // with a strict reference implementation sets it.
  strictUtf8: boolean = false,
): unknown {
  return decode(data, tagger, simpleValue, true, false, strictUtf8);
}

export const CBOR = { encode, decode, decodeFirst };

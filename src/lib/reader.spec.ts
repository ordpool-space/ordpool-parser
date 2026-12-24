import { joinPushes, locatePush, readBytes, readPushdata } from "./reader";
import { OP_0, OP_1NEGATE, OP_PUSHNUM_1, OP_PUSHNUM_16, OP_RESERVED, OP_PUSHDATA1, OP_PUSHDATA2, OP_PUSHDATA4 } from './op-codes';
import { countArrays } from '../../testdata/test.helper';

describe('readBytes', () => {

  it('should correctly read specified number of bytes from Uint8Array', () => {

    const rawData = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);

    // Define the pointer position and number of bytes to read
    const pointer = 2; // Starting from index 2
    const numberOfBytes = 3; // Read 3 bytes

    // Expected results
    const expectedSlice = new Uint8Array([30, 40, 50]);
    const expectedPointer = 5; // Original pointer (2) + number of bytes read (3)

    const [slice, newPointer] = readBytes(rawData, pointer, numberOfBytes);

    expect(slice).toEqual(expectedSlice);
    expect(newPointer).toEqual(expectedPointer);
  });
});


describe('readPushdata', () => {

  it('should handle OP_0 (empty push)', () => {
    const raw = new Uint8Array([OP_0]);
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([])); // Empty push
    expect(pointer).toBe(1); // Pointer should move by 1
  });

  it('should handle invalid push opcode', () => {
    const raw = new Uint8Array([OP_RESERVED]);
    expect(() => readPushdata(raw, 0)).toThrow(`Invalid push opcode ${OP_RESERVED} at position 0`);
  });

  it('should handle OP_1NEGATE correctly', () => {
    const raw = new Uint8Array([OP_1NEGATE]);
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([0x81])); // 0x81 represents -1
    expect(pointer).toBe(1);
  });

  it('should handle OP_PUSHNUM_1 to OP_PUSHNUM_16 correctly', () => {
    for (let opcode = OP_PUSHNUM_1; opcode <= OP_PUSHNUM_16; opcode++) {
      const raw = new Uint8Array([opcode]);
      const [result, pointer] = readPushdata(raw, 0);
      expect(result).toEqual(new Uint8Array([opcode - OP_RESERVED]));
      expect(pointer).toBe(1);
    }
  });

  it('rejects a direct push that runs past the end of the script', () => {
    // OP_PUSHBYTES_75 with one byte, OP_PUSHBYTES_1 with none, OP_PUSHBYTES_2 with one
    expect(() => readPushdata(new Uint8Array([0x4b, 0x01]), 0)).toThrow('Push at position 0 runs past the end of the script');
    expect(() => readPushdata(new Uint8Array([0x01]), 0)).toThrow('Push at position 0 runs past the end of the script');
    expect(() => readPushdata(new Uint8Array([OP_0, 0x02, 0x01]), 1)).toThrow('Push at position 1 runs past the end of the script');
  });

  it('should handle direct push of 1-75 bytes correctly', () => {
    const raw = new Uint8Array([0x05, 0x01, 0x02, 0x03, 0x04, 0x05]); // Push 5 bytes directly
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]));
    expect(pointer).toBe(6); // Move pointer by 6 (1 byte for opcode, 5 bytes for the data)
  });

  it('should handle OP_PUSHDATA1 correctly', () => {
    const raw = new Uint8Array([OP_PUSHDATA1, 0x04, 0x01, 0x02, 0x03, 0x04]); // PUSHDATA1 with 4 bytes
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    expect(pointer).toBe(6); // 1 for OP_PUSHDATA1, 1 for length, 4 for data
  });

  it('should handle OP_PUSHDATA2 correctly', () => {
    const raw = new Uint8Array([OP_PUSHDATA2, 0x04, 0x00, 0x01, 0x02, 0x03, 0x04]); // PUSHDATA2 with 4 bytes (little-endian length)
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    expect(pointer).toBe(7); // 1 for OP_PUSHDATA2, 2 for length, 4 for data
  });

  it('should handle OP_PUSHDATA4 correctly', () => {
    const raw = new Uint8Array([OP_PUSHDATA4, 0x04, 0x00, 0x00, 0x00, 0x01, 0x02, 0x03, 0x04]); // PUSHDATA4 with 4 bytes (little-endian length)
    const [result, pointer] = readPushdata(raw, 0);
    expect(result).toEqual(new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    expect(pointer).toBe(9); // 1 for OP_PUSHDATA4, 4 for length, 4 for data
  });

  it('should throw error for invalid opcode', () => {
    const raw = new Uint8Array([0xff]); // Invalid opcode
    expect(() => readPushdata(raw, 0)).toThrow('Invalid push opcode 255 at position 0');
  });

  it('should handle mixed opcodes', () => {

    const raw = new Uint8Array([
      OP_1NEGATE, // Push -1
      0x03, 0x01, 0x02, 0x03, // Push 3 bytes (direct push)
      OP_PUSHNUM_1, // Push number 1
      OP_PUSHDATA1, 0x02, 0x04, 0x05 // PUSHDATA1 with 2 bytes
    ]);

    const [result1, pointer1] = readPushdata(raw, 0);
    expect(result1).toEqual(new Uint8Array([0x81])); // -1
    expect(pointer1).toBe(1);

    const [result2, pointer2] = readPushdata(raw, pointer1);
    expect(result2).toEqual(new Uint8Array([0x01, 0x02, 0x03])); // 3 bytes
    expect(pointer2).toBe(5);

    const [result3, pointer3] = readPushdata(raw, pointer2);
    expect(result3).toEqual(new Uint8Array([0x01])); // Push number 1
    expect(pointer3).toBe(6);

    const [result4, pointer4] = readPushdata(raw, pointer3);
    expect(result4).toEqual(new Uint8Array([0x04, 0x05])); // 2 bytes via PUSHDATA1
    expect(pointer4).toBe(10);
  });
});

describe('locatePush', () => {

  it('finds the data behind each push opcode', () => {
    expect(locatePush(new Uint8Array([0x00]), 0)).toEqual({ literal: -1, start: 1, next: 1 });
    expect(locatePush(new Uint8Array([0xff, 0x02, 7, 8]), 1)).toEqual({ literal: -1, start: 2, next: 4 });
    expect(locatePush(new Uint8Array([0x4c, 0x02, 7, 8]), 0)).toEqual({ literal: -1, start: 2, next: 4 });
    expect(locatePush(new Uint8Array([0x4d, 0x02, 0x00, 7, 8]), 0)).toEqual({ literal: -1, start: 3, next: 5 });
    expect(locatePush(new Uint8Array([0x4e, 0x02, 0x00, 0x00, 0x00, 7, 8]), 0)).toEqual({ literal: -1, start: 5, next: 7 });
  });

  it('reads both length bytes of OP_PUSHDATA2 as little endian', () => {
    const script = new Uint8Array(3 + 0x0102);
    script.set([0x4d, 0x02, 0x01]);
    expect(locatePush(script, 0).next).toBe(3 + 0x0102);
  });

  it('returns the byte an opcode stands for', () => {
    expect(locatePush(new Uint8Array([0x4f]), 0)).toEqual({ literal: 0x81, start: 1, next: 1 });
    expect(locatePush(new Uint8Array([0x51]), 0)).toEqual({ literal: 1, start: 1, next: 1 });
    expect(locatePush(new Uint8Array([0x60]), 0)).toEqual({ literal: 16, start: 1, next: 1 });
  });

  it('rejects a push that runs past the end, also inside its length bytes', () => {
    const message = 'Push at position 0 runs past the end of the script';
    expect(() => locatePush(new Uint8Array([0x02, 7]), 0)).toThrow(message);
    expect(() => locatePush(new Uint8Array([0x4d, 0x00]), 0)).toThrow(message);
    expect(() => locatePush(new Uint8Array([0x4e, 0x00, 0x00, 0x00, 0x80, 7]), 0)).toThrow(message);
  });

  it('rejects an opcode that pushes nothing', () => {
    expect(() => locatePush(new Uint8Array([0x68]), 0)).toThrow('Invalid push opcode 104 at position 0');
  });
});

describe('joinPushes', () => {

  // every kind of push, then OP_ENDIF
  const script = new Uint8Array([0xff, 0x02, 7, 8, 0x00, 0x4f, 0x51, 0x60, 0x4c, 0x01, 9, 0x4d, 0x01, 0x00, 10, 0x4e, 0x01, 0x00, 0x00, 0x00, 11, 0x68]);

  it('joins the data of all pushes in their order', () => {
    expect([...joinPushes(script, 1, script.length - 1)]).toEqual([7, 8, 0x81, 1, 16, 9, 10, 11]);
  });

  it('returns an array of its own, without unused space', () => {
    const joined = joinPushes(script, 1, script.length - 1);
    expect(joined.buffer.byteLength).toBe(8);
  });

  it.each([
    ['pushes of one byte', [0x01, 0x42], 0x42],
    ['OP_PUSHNUM_5', [0x55], 5],
    ['OP_1NEGATE', [0x4f], 0x81],
  ])('joins 5000 times %s in one array and its copy', (_name, push, byte) => {
    const pushes = Uint8Array.from(new Array(5000).fill(push).flat());
    let joined: Uint8Array = new Uint8Array();
    expect(countArrays(() => { joined = joinPushes(pushes, 0, pushes.length); })).toBe(2);
    expect(Array.from(joined)).toEqual(new Array(5000).fill(byte));
  });

  it('returns nothing where there is no push', () => {
    expect(joinPushes(script, script.length - 1, script.length - 1).length).toBe(0);
  });
});

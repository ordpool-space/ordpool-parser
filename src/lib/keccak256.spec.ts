import { bytesToHex } from './conversions';
import { keccak256 } from './keccak256';

/**
 * Published Keccak-256 vectors (Ethereum's hash; padding 0x01, not SHA3-256).
 * keccak256("") and keccak256("abc") are the vectors in the Keccak team's
 * and Ethereum's documentation; the 200-byte input crosses the 136-byte rate,
 * so it runs two absorb rounds.
 */
describe('keccak256', () => {

  it('hashes the empty message', () => {
    expect(bytesToHex(keccak256(new Uint8Array([]))))
      .toBe('c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  });

  it('hashes "abc"', () => {
    expect(bytesToHex(keccak256(new TextEncoder().encode('abc'))))
      .toBe('4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
  });

  it('hashes a message longer than the 136-byte rate (200 x 0xa3)', () => {
    expect(bytesToHex(keccak256(new Uint8Array(200).fill(0xa3))))
      .toBe('3a57666b048777f2c953dc4456f45a2588e1cb6f2da760122d530ac2ce607d4a');
  });
});

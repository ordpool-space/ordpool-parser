import { createHash } from 'crypto';

import { countArrays, readTransaction } from '../../testdata/test.helper';
import { ParsedInscription } from '../types/parsed-inscription';
import { InscriptionParserService } from './inscription-parser.service';

describe('Inscription parser: a body of many pushes', () => {

  // f6d848b3...i0 at height 883351: a WebP image in 731 pushes of up to 520 bytes
  const transaction = readTransaction('f6d848b3dc15955a82eb738f2de38e56a0346303444600f0e0726c678632c055');

  it('joins the pushes to the image', () => {

    const [inscription] = InscriptionParserService.parse(transaction);
    const body = inscription.getDataRaw();

    expect(inscription.contentType).toBe('image/webp');
    expect(body.length).toBe(380076);
    // "RIFF", and the size the image states for everything after these 8 bytes
    expect(Array.from(body.subarray(0, 4))).toEqual([0x52, 0x49, 0x46, 0x46]);
    expect(new DataView(body.buffer).getUint32(4, true)).toBe(380076 - 8);
    expect(createHash('sha256').update(body).digest('hex')).toBe('3e0b1c572a02531f044232b326bbc608d832538eac7e01bf9b478c2ce04316ea');
  });

  it('creates no array per push of the body', () => {

    let inscriptions: ParsedInscription[] = [];
    const created = countArrays(() => { inscriptions = InscriptionParserService.parse(transaction); });

    expect(inscriptions.length).toBe(1);
    // the script, "ord", the 11 fields with their tags, the separator, the body and its copy
    expect(created).toBe(1 + 1 + 2 * 11 + 1 + 2);
  });
});

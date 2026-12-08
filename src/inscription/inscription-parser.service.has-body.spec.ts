import { readTransaction } from '../../testdata/test.helper';
import { InscriptionParserService } from './inscription-parser.service';

/**
 * ord's body is `Option<Vec<u8>>` (envelope.rs, `ParsedEnvelope::from`):
 * - `None` when the envelope has no field/body separator (an empty push in a
 *   tag position). ord's JSON `content_length` is null, `/content` answers 404.
 * - `Some(empty)` when the separator is followed by no data. `content_length`
 *   is 0 and `/content` serves an empty body.
 * `contentSize` is 0 in both cases, `hasBody` separates them.
 *
 * Expected values checked against our ord instance (`/inscription/<id>` JSON
 * `content_length`, `/content/<id>` status) on 2026-12-09.
 */
describe('InscriptionParserService hasBody (ord body None vs Some(empty))', () => {

  function parseOne(txid: string, index: number) {
    const inscriptions = InscriptionParserService.parse(readTransaction(txid));
    const inscription = inscriptions?.find(i => i.inscriptionId === `${txid}i${index}`);
    if (!inscription) {
      throw new Error(`inscription ${txid}i${index} not parsed`);
    }
    return inscription;
  }

  it('body None with a content type: no separator (ord content_length null, /content 404)', () => {
    // 60d10f6b..492ai0: content type model/gltf-binary, envelope ends after the fields
    const inscription = parseOne('60d10f6b7b6f76ed74b4862c81391d2111a732c93e625439ae19243bb392492a', 0);
    expect(inscription.contentType).toBe('model/gltf-binary');
    expect(inscription.hasBody).toBe(false);
    expect(inscription.contentSize).toBe(0);
  });

  it('body None with content type text/html (ord content_length null, /content 404)', () => {
    const inscription = parseOne('cd3391b51b6937c807c2b3dde52dd541ef14c9a9aa4d1dff58b85b3ea93c901f', 1);
    expect(inscription.contentType).toBe('text/html');
    expect(inscription.hasBody).toBe(false);
    expect(inscription.contentSize).toBe(0);
  });

  it('body None without a content type: a delegate-only envelope', () => {
    const inscription = parseOne('6b6f65ba4bc2cbb8cec1e1ca5e1d426e442a05729cdbac6009cca185f7d95bab', 0);
    expect(inscription.contentType).toBe(undefined);
    expect(inscription.hasBody).toBe(false);
    expect(inscription.contentSize).toBe(0);
  });

  it('body Some(empty): separator with no data after it (ord content_length 0, /content 200)', () => {
    // 1b37f19c..b32fi0: content type application/octet-stream, OP_0 separator, then OP_ENDIF
    const inscription = parseOne('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f', 0);
    expect(inscription.contentType).toBe('application/octet-stream');
    expect(inscription.hasBody).toBe(true);
    expect(inscription.contentSize).toBe(0);
  });

  it('body Some(empty) on a delegating inscription (ord content_length 0)', () => {
    const inscription = parseOne('57f869ccb60fafd5434efcb904c8f2c0fd0b0187164ac0a3ba0fbcac0337b8e4', 0);
    expect(inscription.contentType).toBe('text/html');
    expect(inscription.hasBody).toBe(true);
    expect(inscription.contentSize).toBe(0);
  });

});

/**
 * ord resolves a delegate from the FIRST delegate field only (`Tag::Delegate`
 * takes the first value, tag.rs:77-90; `delegate()` decodes it,
 * inscription.rs:267-269). getDelegate() mirrors that; getDelegates() lists
 * every decodable delegate field.
 */
describe('InscriptionParserService getDelegate (ord: first delegate field only)', () => {

  function parseOne(txid: string, index: number) {
    const inscriptions = InscriptionParserService.parse(readTransaction(txid));
    const inscription = inscriptions?.find(i => i.inscriptionId === `${txid}i${index}`);
    if (!inscription) {
      throw new Error(`inscription ${txid}i${index} not parsed`);
    }
    return inscription;
  }

  it('returns the delegate of a delegate-only inscription', () => {
    const inscription = parseOne('6b6f65ba4bc2cbb8cec1e1ca5e1d426e442a05729cdbac6009cca185f7d95bab', 0);
    expect(inscription.getDelegate()).toBe('4c83f2e1d12d6f71e9f69159aff48f7946ce04c5ffcc3a3feee4080bac343722i0');
    expect(inscription.getDelegates()).toEqual(['4c83f2e1d12d6f71e9f69159aff48f7946ce04c5ffcc3a3feee4080bac343722i0']);
  });

  it('returns the delegate next to a content type and an empty body', () => {
    const inscription = parseOne('57f869ccb60fafd5434efcb904c8f2c0fd0b0187164ac0a3ba0fbcac0337b8e4', 0);
    expect(inscription.getDelegate()).toBe('4f1aaded5ac9ec8df1141d7a8005edf66f92812eb5fd2264d1276e6b71f0bf1ei0');
  });

  it('returns undefined when there is no delegate field', () => {
    const inscription = parseOne('1b37f19c0a50b7e90fba7b317a30b56ef8d3494684d7530eb6efec567ebdb32f', 0);
    expect(inscription.getDelegate()).toBe(undefined);
    expect(inscription.getDelegates()).toEqual([]);
  });
});

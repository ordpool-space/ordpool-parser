import { readTransaction } from '../../testdata/test.helper';
import { InscriptionParserService } from './inscription-parser.service';

/**
 * ord reads content type, content encoding and metaprotocol with
 * `str::from_utf8(...).ok()` (src/inscriptions/inscription.rs), so bytes that
 * are not valid UTF-8 mean the field does not exist for ord at all. Our
 * decoder is lenient and turns those bytes into replacement characters, which
 * invents a field ord does not have.
 *
 * Content encoding is the exception: ord reads it with
 * `HeaderValue::from_str(str::from_utf8(..).unwrap_or_default()).ok()`
 * (inscription.rs:263-265), so invalid UTF-8 becomes the empty string and ord
 * HAS an encoding, `Some("")`. Its `/content` answers 406 for any request that
 * lists encodings (r.rs:310-331). We report "" as well, and getContent treats
 * "" as uncompressed instead of returning the "unknown content encoding"
 * sentinel.
 *
 * The transactions below are mainnet inscriptions, and the chain scan found
 * 188 of this shape: 186 with an invalid metaprotocol, one content encoding,
 * one content type.
 */
describe('Inscription parser: fields that are not valid UTF-8', () => {

  it('should report no metaprotocol when its bytes are not valid UTF-8', async () => {

    const txn = readTransaction('4b8306eb3db3b94104797c4532b39b88d513b97d61b5f99c28ba29a0623fc63c');

    const inscription = InscriptionParserService.parse(txn)[0];

    // ord: inscription 126726005, metaprotocol null
    expect(inscription.getMetaprotocol()).toBeUndefined();
    expect(inscription.contentType).toBe('application/json');
    expect(inscription.contentSize).toBe(29);
    expect(await inscription.getContent()).toBe('{"lbl":"Ducat\'s First Vault"}');
  });

  it('should report the empty content encoding ord derives from invalid UTF-8, and decode the body as uncompressed', async () => {

    const txn = readTransaction('f24ca1cdf0f30f78208dd7ae2a2e52383c203c74983f7437733632c20f1ad864');

    const inscription = InscriptionParserService.parse(txn)[0];

    // ord: inscription 116998543, content encoding Some(""), 13 bytes of text
    expect(inscription.getContentEncoding()).toBe('');
    expect(inscription.contentType).toBe('text/plain');
    expect(inscription.contentSize).toBe(13);
    expect(await inscription.getContent()).toBe('932406.bitmap');
  });

  it('should report no content type when its bytes are not valid UTF-8', async () => {

    const txn = readTransaction('4b42f881263d468bdae94445e56ab65d926f8bc392cdf0f51c75b0d97c2e22e9');

    const inscription = InscriptionParserService.parse(txn)[0];

    // ord: inscription 42015613, content_type null, 41 bytes of SNS JSON
    expect(inscription.contentType).toBeUndefined();
    expect(inscription.contentSize).toBe(41);
    expect(await inscription.getContent()).toBe('{"p":"sns","op":"reg","name":"test.sats"}');
  });
});

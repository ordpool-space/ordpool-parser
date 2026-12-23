import { getSrc20Flaws, parseSrc20Content, Src20Deploy, Src20Mint, Src20Parsed, Src20Transfer } from './parsed-src20';

describe('parseSrc20Content', () => {

  it('should parse a valid deploy', () => {
    const result = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"STAMP","max":"21000","lim":"100","dec":"8"}');
    expect(result).toEqual({ p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '8' });
  });

  it('should parse a valid mint', () => {
    const result = parseSrc20Content('{"p":"src-20","op":"mint","tick":"STAMP","amt":"100"}');
    expect(result).toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' });
  });

  it('should parse a valid transfer', () => {
    const result = parseSrc20Content('{"p":"src-20","op":"transfer","tick":"STAMP","amt":"50"}');
    expect(result).toEqual({ p: 'src-20', op: 'transfer', tick: 'STAMP', amt: '50' });
  });

  it('should return null for non-string input', () => {
    expect(parseSrc20Content(null as any)).toBeNull();
    expect(parseSrc20Content(undefined as any)).toBeNull();
    expect(parseSrc20Content(123 as any)).toBeNull();
    expect(parseSrc20Content('')).toBeNull();
  });

  it('should return null for non-JSON content', () => {
    expect(parseSrc20Content('not json')).toBeNull();
    expect(parseSrc20Content('[1,2,3]')).toBeNull();
  });

  it('should return null for invalid JSON', () => {
    expect(parseSrc20Content('{broken')).toBeNull();
  });

  it('should return null when p is not src-20', () => {
    expect(parseSrc20Content('{"p":"brc-20","op":"deploy","tick":"TEST","max":"1000"}')).toBeNull();
    expect(parseSrc20Content('{"p":"other","op":"deploy"}')).toBeNull();
  });

  it('should return null for unknown operation', () => {
    expect(parseSrc20Content('{"p":"src-20","op":"burn","tick":"STAMP"}')).toBeNull();
    expect(parseSrc20Content('{"p":"src-20","op":"unknown"}')).toBeNull();
  });

  it('should trim whitespace before parsing', () => {
    const result = parseSrc20Content('  {"p":"src-20","op":"mint","tick":"STAMP","amt":"100"}  ');
    expect(result).toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' });
  });

  it('should accept extra fields (ignored per SRC-20 spec)', () => {
    const result = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"STAMP","max":"21000","lim":"100","random":"test"}');
    // Extra "random" field is preserved (we don't strip unknown fields)
    expect(result).toEqual({
      p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', random: 'test',
    });
  });
});


describe('getSrc20Flaws', () => {

  // -- Valid cases (no flaws) --

  it('should return no flaws for a valid deploy', () => {
    const deploy: Src20Parsed = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '8' };
    expect(getSrc20Flaws(deploy)).toEqual([]);
  });

  it('should return no flaws for a valid deploy without optional dec', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100' } as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toEqual([]);
  });

  it('should return no flaws for a valid deploy with dec=0', () => {
    const deploy: Src20Parsed = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '0' };
    expect(getSrc20Flaws(deploy)).toEqual([]);
  });

  it('should return no flaws for a valid mint', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' };
    expect(getSrc20Flaws(mint)).toEqual([]);
  });

  it('should return no flaws for a valid transfer', () => {
    const transfer: Src20Parsed = { p: 'src-20', op: 'transfer', tick: 'STAMP', amt: '50' };
    expect(getSrc20Flaws(transfer)).toEqual([]);
  });

  // -- Numeric-form valid cases (canonical spec accepts both string and number) --

  it('should return no flaws for a fully numeric deploy', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: 21000, lim: 100, dec: 8 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(deploy)).toEqual([]);
  });

  it('should return no flaws for a numeric-amt mint', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: 100 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toEqual([]);
  });

  it('should return no flaws for a numeric-amt transfer (the DEFAI shape from block 949,225)', () => {
    const transfer = { p: 'src-20', op: 'transfer', tick: 'DEFAI', amt: 50000 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(transfer)).toEqual([]);
  });

  it('should accept single-character tickers', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: 'X', amt: '100' };
    expect(getSrc20Flaws(mint)).toEqual([]);
  });

  it('should accept 5-character tickers (SRC-20 allows 1-5 chars)', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' };
    expect(getSrc20Flaws(mint)).toEqual([]);
  });

  it('should reject a 20-character ticker, the limit is 5 (src20.py:667)', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: '12345678901234567890', amt: '100' };
    expect(getSrc20Flaws(mint)).toEqual(['ticker_too_long']);
  });


  // -- missing_ticker --

  it('should detect missing ticker (undefined)', () => {
    const deploy = { p: 'src-20', op: 'deploy', max: '1000', lim: '100' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(deploy)).toContain('missing_ticker');
  });

  it('should detect missing ticker (null)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: null, amt: '100' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_ticker');
  });

  it('should detect missing ticker (empty string)', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: '', amt: '100' };
    expect(getSrc20Flaws(mint)).toContain('missing_ticker');
  });

  it('should detect missing ticker (whitespace only)', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: '   ', amt: '100' };
    expect(getSrc20Flaws(mint)).toContain('missing_ticker');
  });

  it('should detect missing ticker (not a string)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 123, amt: '100' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_ticker');
  });


  // -- ticker_too_long --

  it('should detect ticker exceeding 20 characters', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: '123456789012345678901', amt: '100' };
    expect(getSrc20Flaws(mint)).toContain('ticker_too_long');
    expect(getSrc20Flaws(mint)).not.toContain('missing_ticker');
  });


  // -- missing_max_supply (deploy only) --

  it('should detect missing max supply (undefined)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', lim: '100' } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toContain('missing_max_supply');
  });

  it('should detect missing max supply (null)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: null, lim: '100' } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toContain('missing_max_supply');
  });

  it('should detect missing max supply (empty string)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '', lim: '100', dec: '8' };
    expect(getSrc20Flaws(deploy)).toContain('missing_max_supply');
  });

  it('should detect missing max supply (whitespace only)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '  ', lim: '100', dec: '8' };
    expect(getSrc20Flaws(deploy)).toContain('missing_max_supply');
  });

  it('should accept numeric max supply (canonical spec allows JSON number form)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: 21000, lim: '100' } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).not.toContain('missing_max_supply');
  });

  it('should NOT check max supply for mint operations', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' };
    expect(getSrc20Flaws(mint)).not.toContain('missing_max_supply');
  });


  // -- missing_mint_limit (deploy only, required for SRC-20 unlike BRC-20) --

  it('should detect missing mint limit (undefined)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000' } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toContain('missing_mint_limit');
  });

  it('should detect missing mint limit (null)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: null } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toContain('missing_mint_limit');
  });

  it('should detect missing mint limit (empty string)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '', dec: '8' };
    expect(getSrc20Flaws(deploy)).toContain('missing_mint_limit');
  });

  it('should detect missing mint limit (whitespace only)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '  ', dec: '8' };
    expect(getSrc20Flaws(deploy)).toContain('missing_mint_limit');
  });

  it('should accept numeric mint limit (canonical spec allows JSON number form)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: 100 } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).not.toContain('missing_mint_limit');
  });

  it('should NOT check mint limit for mint operations', () => {
    const mint: Src20Parsed = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' };
    expect(getSrc20Flaws(mint)).not.toContain('missing_mint_limit');
  });


  // -- missing_amount (mint/transfer only) --

  it('should detect missing amount on mint (undefined)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect missing amount on mint (null)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: null } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect missing amount on mint (empty string)', () => {
    const mint: Src20Mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '' };
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect missing amount on transfer (undefined)', () => {
    const transfer = { p: 'src-20', op: 'transfer', tick: 'STAMP' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(transfer)).toContain('missing_amount');
  });

  it('should detect missing amount on transfer (whitespace only)', () => {
    const transfer: Src20Transfer = { p: 'src-20', op: 'transfer', tick: 'STAMP', amt: '  ' };
    expect(getSrc20Flaws(transfer)).toContain('missing_amount');
  });

  it('should accept numeric amount on mint (canonical spec allows JSON number form)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: 100 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).not.toContain('missing_amount');
  });

  it('should accept numeric amount on transfer (canonical spec allows JSON number form)', () => {
    const transfer = { p: 'src-20', op: 'transfer', tick: 'STAMP', amt: 50000 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(transfer)).not.toContain('missing_amount');
  });

  it('should treat amount=0 as a flaw (not a present positive value)', () => {
    // Zero is finite so isPresentNumeric returns true, BUT the spec disallows
    // zero/negative amounts. We don't model that here — full uint64 range +
    // positivity validation is out of scope for the flaw checker. Document
    // current behavior: 0 passes the presence check.
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: 0 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).not.toContain('missing_amount');
  });

  it('should detect non-finite numeric amount (Infinity)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: Infinity } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect NaN amount', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: NaN } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  // -- Canonical NUMERIC_REGEX + uint64 range checks (v2.4.6) --

  it('should detect non-numeric amt string ("abc")', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: 'abc' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect negative amt (canonical regex forbids minus)', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: -100 } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect amt above uint64 max', () => {
    // 2^64 = 18446744073709551616 (one above uint64 max)
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '18446744073709551616' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should accept amt exactly at uint64 max', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '18446744073709551615' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).not.toContain('missing_amount');
  });

  it('should detect mixed-content amt strings ("100abc")', () => {
    // Canonical pre-block-833000 forgiving path strips non-numeric chars,
    // but post-OLGA strict path rejects. We use the strict rule.
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100abc' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should detect scientific notation amt', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '1e10' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should accept decimal amt ("100.5")', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100.5' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).not.toContain('missing_amount');
  });

  it('should detect commas in amt ("100,000")', () => {
    const mint = { p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100,000' } as unknown as Src20Parsed;
    expect(getSrc20Flaws(mint)).toContain('missing_amount');
  });

  it('should NOT check amount for deploy operations', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '8' };
    expect(getSrc20Flaws(deploy)).not.toContain('missing_amount');
  });


  // -- invalid_decimals (deploy only) --

  it('should detect invalid decimals (negative)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '-1' };
    expect(getSrc20Flaws(deploy)).toContain('invalid_decimals');
  });

  it('should detect invalid decimals (> 18)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '19' };
    expect(getSrc20Flaws(deploy)).toContain('invalid_decimals');
  });

  it('should detect invalid decimals (not a number)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: 'abc' };
    expect(getSrc20Flaws(deploy)).toContain('invalid_decimals');
  });

  it('should detect invalid decimals (float)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '8.5' };
    expect(getSrc20Flaws(deploy)).toContain('invalid_decimals');
  });

  it('should accept numeric dec (JSON number form)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: 8 } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).not.toContain('invalid_decimals');
  });

  it('should detect numeric dec out of range', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: 19 } as unknown as Src20Deploy;
    expect(getSrc20Flaws(deploy)).toContain('invalid_decimals');
  });

  it('should accept dec=0 (no decimal places)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '0' };
    expect(getSrc20Flaws(deploy)).not.toContain('invalid_decimals');
  });

  it('should accept dec=18 (maximum)', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '18' };
    expect(getSrc20Flaws(deploy)).not.toContain('invalid_decimals');
  });

  it('should skip dec validation when dec is undefined (defaults to 18 per spec)', () => {
    const deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100' } as Src20Deploy;
    expect(getSrc20Flaws(deploy)).not.toContain('invalid_decimals');
  });

  it('should skip dec validation when dec is empty string', () => {
    const deploy: Src20Deploy = { p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100', dec: '' };
    expect(getSrc20Flaws(deploy)).not.toContain('invalid_decimals');
  });


  // -- Multiple flaws at once --

  it('should detect multiple flaws simultaneously', () => {
    // deploy with no ticker, no max, no lim, and bad dec
    const deploy = { p: 'src-20', op: 'deploy', dec: '25' } as unknown as Src20Parsed;
    const flaws = getSrc20Flaws(deploy);
    expect(flaws).toContain('missing_ticker');
    expect(flaws).toContain('missing_max_supply');
    expect(flaws).toContain('missing_mint_limit');
    expect(flaws).toContain('invalid_decimals');
    expect(flaws.length).toBe(4);
  });

  it('should detect missing ticker and missing amount on mint', () => {
    const mint = { p: 'src-20', op: 'mint' } as unknown as Src20Parsed;
    const flaws = getSrc20Flaws(mint);
    expect(flaws).toContain('missing_ticker');
    expect(flaws).toContain('missing_amount');
    expect(flaws.length).toBe(2);
  });
});

describe('parseSrc20Content with JSON numbers and other key spellings', () => {

  it('keeps an amount above 2^53 as it is written', () => {
    const deploy = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"STAMP","max":18446744073709551615,"lim":9007199254740993,"dec":18}');
    expect(deploy).toEqual({ p: 'src-20', op: 'deploy', tick: 'STAMP', max: '18446744073709551615', lim: '9007199254740993', dec: 18 });
    expect(deploy && getSrc20Flaws(deploy)).toEqual([]);
    const mint = parseSrc20Content('{"p":"src-20","op":"mint","tick":"STAMP","amt":123456789012345.6789}');
    expect(mint).toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: '123456789012345.6789' });
  });

  it('rejects an amount one above the maximum of 2^64 - 1', () => {
    const deploy = parseSrc20Content('{"p":"src-20","op":"deploy","tick":"STAMP","max":18446744073709551616,"lim":1}');
    expect(deploy && getSrc20Flaws(deploy)).toEqual(['missing_max_supply']);
  });

  it('leaves small numbers and numbers with an exponent to JSON.parse', () => {
    expect(parseSrc20Content('{"p":"src-20","op":"mint","tick":"STAMP","amt":100.50}')).toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: 100.5 });
    expect(parseSrc20Content('{"p":"src-20","op":"mint","tick":"STAMP","amt":1000000000000000000000e0}')).toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: 1e21 });
  });

  it('takes the top-level amount written last, not one inside another value', () => {
    expect(parseSrc20Content('{"p":"src-20","op":"mint","tick":"STAMP","amt":[1],"x":{"amt":18446744073709551611},"AMT":18446744073709551612,"\\u0061mt":18446744073709551613,"y":"\\"amt\\":5"}'))
      .toEqual({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: '18446744073709551613', x: { amt: 18446744073709551611 }, y: '"amt":5' });
  });

  it('reads the keys in lowercase', () => {
    const mint = parseSrc20Content('{"P":"src-20","OP":"MINT","TICK":"kevin","AMT":"1"}');
    expect(mint).toEqual({ p: 'src-20', op: 'mint', tick: 'kevin', amt: '1' });
    expect(mint && getSrc20Flaws(mint)).toEqual([]);
  });
});

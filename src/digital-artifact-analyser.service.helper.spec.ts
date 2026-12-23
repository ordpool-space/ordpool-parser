import { brc20DeployAttemptsToCompact, compactColorsToTraits, compactToBrc20DeployAttempts, compactToMintActivity, compactToRuneEtchAttempts, compactToSrc20DeployAttempts, convertToActivities, contructRuneEtchAttempt, isFlagSetOnTransaction, mintActivityToCompact, parseJsonObject, runeEtchAttemptsToCompact, src20DeployAttemptsToCompact, traitsToCompactColors, constructCat21Mint, compactToMinimalCat21Mints, minimalCat21MintsToCompact, oneSpelling, tickerKey } from "./digital-artifact-analyser.service.helper";
import { isSrc20TickerCharacter } from './stamp/src20-ticker-characters';
import { RuneEtchingSpec } from "./rune/src/etching";
import { OrdpoolTransactionFlags } from "./types/ordpool-transaction-flags";
import { CatTraits } from "./types/parsed-cat21";


export const TransactionFlags = {
  rbf: 0b00000001n
}

describe('isFlagSetOnTransaction', () => {

  it('should return true if ordpool_inscription flag is set', () => {
    const exampleTransaction = { flags: Number(0b00000100_00000000_00000000_00000000_00000000_00000000_00000000n) };
    expect(isFlagSetOnTransaction(exampleTransaction, OrdpoolTransactionFlags.ordpool_inscription)).toBe(true);
  });

  it('should return false if ordpool_inscription flag is not set', () => {
    const exampleTransaction = { flags: Number(0b00000000_00000000_00000000_00000000_00000000_00000000_00000000n) };
    expect(isFlagSetOnTransaction(exampleTransaction, OrdpoolTransactionFlags.ordpool_inscription)).toBe(false);
  });

  it('should return true if multiple flags including ordpool_inscription are set', () => {
    const exampleTransaction = { flags:  Number(0b00000100_00000000_00000000_00000000_00000000_00000000_00000001n) };
    expect(isFlagSetOnTransaction(exampleTransaction, OrdpoolTransactionFlags.ordpool_inscription)).toBe(true);
    expect(isFlagSetOnTransaction(exampleTransaction, TransactionFlags.rbf)).toBe(true);
  });

  it('should return false if other flags are set but not ordpool_inscription', () => {
    const exampleTransaction = { flags:  Number(0b00000000_00000000_00000000_00000000_00000000_00000000_00000001n) };
    expect(isFlagSetOnTransaction(exampleTransaction, OrdpoolTransactionFlags.ordpool_inscription)).toBe(false);
    expect(isFlagSetOnTransaction(exampleTransaction, TransactionFlags.rbf)).toBe(true);
  });
});


describe('OrdpoolTransactionFlags conversion tests', () => {

  /*
   * If the BigInt is too large, it can't be represented by a normal number anymore.
   * The purpose of this test is to be sure that we can still do the conversion correctly.
   */
  it('should convert all flags to Number and back to BigInt without error', () => {
    for (const flagName in OrdpoolTransactionFlags) {
      if (Object.prototype.hasOwnProperty.call(OrdpoolTransactionFlags, flagName)) {
        const flagValue = OrdpoolTransactionFlags[flagName as keyof typeof OrdpoolTransactionFlags];
        const flagNumber = Number(flagValue);
        const flagBigInt = BigInt(flagNumber);
        expect(flagBigInt).toBe(flagValue);
      }
    }
  });
});


describe('parseJsonObject', () => {
  it('should parse a valid JSON object', () => {
    const json = '{ "key": "value" }';
    const result = parseJsonObject(json);
    expect(result).toEqual({ key: 'value' });
  });

  it('should parse a nested JSON object', () => {
    const json = '{ "key": { "nestedKey": "nestedValue" } }';
    const result = parseJsonObject(json);
    expect(result).toEqual({ key: { nestedKey: 'nestedValue' } });
  });

  it('should return null for an empty string', () => {
    const result = parseJsonObject('');
    expect(result).toBeNull();
  });

  it('should return null for non-object JSON (e.g., array)', () => {
    const json = '[1, 2, 3]';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should return null for non-object JSON (e.g., number)', () => {
    const json = '12345';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should return null for non-object JSON (e.g., string)', () => {
    const json = '"This is a string"';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should return null for invalid JSON (keys and values must be quoted)', () => {
    const json = '{ key: value }';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should parse a JSON object with leading and trailing spaces', () => {
    const json = '    { "key": "value" }    ';
    const result = parseJsonObject(json);
    expect(result).toEqual({ key: 'value' });
  });

  it('should return null for a string that looks like an object but is not valid JSON (Missing quotes around "key")', () => {
    const json = '{ key: "value" }';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should return null for malformed JSON with extra characters', () => {
    const json = '{ "key": "value" some extra text }';
    const result = parseJsonObject(json);
    expect(result).toBeNull();
  });

  it('should return null for null input', () => {
    const result = parseJsonObject(null as unknown as string);
    expect(result).toBeNull();
  });

  it('should return null for non-string input (e.g., number)', () => {
    const result = parseJsonObject(12345 as unknown as string);
    expect(result).toBeNull();
  });

  it('should return null for non-string input (e.g., object)', () => {
    const result = parseJsonObject({ key: 'value' } as unknown as string);
    expect(result).toBeNull();
  });
});

describe('convertToActivities', () => {
  it('should convert a Map to Activities format', () => {
    const data = new Map<string, number>([['id1', 10], ['id2', 20], ['id3', 30]]);
    const result = convertToActivities(data);
    expect(result).toEqual([
      ['id1', 10],
      ['id2', 20],
      ['id3', 30],
    ]);
  });

  it('should return an empty array for an empty Map', () => {
    const data = new Map<string, number>();
    const result = convertToActivities(data);
    expect(result).toEqual([]);
  });

  // A BRC-20/SRC-20 tick is arbitrary text, so a mint can carry a tick that
  // names an Object.prototype member. On a plain object `data['constructor']`
  // reads the Object constructor, `data['__proto__']` writes the prototype, and
  // the count becomes a string or vanishes; the value then fails an INT column
  // downstream and stalls the block's stats save. A Map keys them literally.
  it('keeps prototype-member ticks as ordinary keys with numeric counts', () => {
    const data = new Map<string, number>([
      ['constructor', 2],
      ['__proto__', 5],
      ['toString', 1],
      ['hasOwnProperty', 7],
    ]);

    const result = convertToActivities(data);

    expect(result).toEqual([
      ['constructor', 2],
      ['__proto__', 5],
      ['toString', 1],
      ['hasOwnProperty', 7],
    ]);
    for (const [, count] of result) {
      expect(typeof count).toBe('number');
    }
  });
});

describe('Mint Activity Converter', () => {
  const activities: [string, number][] = [
    ['840686:2338', 1],
    ['876937:1691', 3113],
    ['1:0', 1],
    ['840000:200', 1],
    ['840000:496', 1],
  ];

  it('should convert to compact format', () => {
    const result = mintActivityToCompact(activities);
    expect(result).toBe('840686:2338,1,876937:1691,3113,1:0,1,840000:200,1,840000:496,1');
  });

  it('should parse from compact format', () => {
    const compact = '840686:2338,1,876937:1691,3113,1:0,1,840000:200,1,840000:496,1';
    const result = compactToMintActivity(compact);
    expect(result).toEqual(activities);
  });

  it('should handle empty input for compactToMintActivity', () => {
    const result = compactToMintActivity('');
    expect(result).toEqual([]);
  });

  it('should handle empty input for mintActivityToCompact', () => {
    const result = mintActivityToCompact([]);
    expect(result).toBe('');
  });
});

describe("contructRuneEtchAttempt", () => {

  const mockEtchingSpec: RuneEtchingSpec = {
    runeName: "EXAMPLE",
    divisibility: 8,
    premine: BigInt(100000000),
    symbol: "SYM",
    terms: {
      cap: BigInt(1000000),
      amount: BigInt(100),
      offset: {
        start: BigInt(10),
        end: BigInt(20),
      },
      height: {
        start: BigInt(1000),
        end: BigInt(2000),
      },
    },
    turbo: true,
  };

  it("should create a valid RuneEtchAttempt object", () => {
    const result = contructRuneEtchAttempt("abc123", 100, 1, mockEtchingSpec);

    expect(result).toEqual({
      txId: "abc123",
      runeId: "100:1",
      runeName: "EXAMPLE",
      divisibility: 8,
      premine: "100000000",
      symbol: "SYM",
      cap: "1000000",
      amount: "100",
      offsetStart: "10",
      offsetEnd: "20",
      heightStart: "1000",
      heightEnd: "2000",
      turbo: true,
    });
  });

  it("should handle missing optional fields in the etching spec", () => {
    const minimalSpec: RuneEtchingSpec = {
      runeName: "MINIMAL",
    };

    const result = contructRuneEtchAttempt("tx123", 200, 2, minimalSpec);

    expect(result).toEqual({
      txId: "tx123",
      runeId: "200:2",
      runeName: "MINIMAL"
    });
  });

  it("should handle bigint fields correctly as strings", () => {
    const result = contructRuneEtchAttempt("tx456", 300, 3, {
      ...mockEtchingSpec,
      premine: BigInt(500),
      terms: {
        cap: BigInt(50),
        offset: { start: BigInt(5) },
      },
    });

    expect(result?.premine).toBe("500");
    expect(result?.cap).toBe("50");
    expect(result?.offsetStart).toBe("5");
  });
});

describe('RuneEtchAttempt Converters', () => {
  const attempts = [
    {
      txId: 'tx1',
      runeId: '100:1',
      runeName: 'RUNE1',
      divisibility: 8,
      premine: '100000000',
      symbol: 'SYM',
      cap: '1000000',
      amount: '100',
      offsetStart: '10',
      offsetEnd: '20',
      heightStart: '1000',
      heightEnd: '2000',
      turbo: true,
    },
    {
      txId: 'tx2',
      runeId: '101:1',
      turbo: false,
    },
  ];

  it('should correctly convert RuneEtchAttempt to compact format', () => {
    const result = runeEtchAttemptsToCompact(attempts);
    expect(result).toBe(
      'tx1|100:1|RUNE1|8|100000000|SYM|1000000|100|10|20|1000|2000|1,tx2|101:1|||||||||||'
    );
  });

  it('should correctly parse compact format back to RuneEtchAttempt', () => {
    const compact =
      'tx1|100:1|RUNE1|8|100000000|SYM|1000000|100|10|20|1000|2000|1,tx2|101:1|||||||||||';
    const result = compactToRuneEtchAttempts(compact);

    expect(result).toEqual([
      {
        txId: 'tx1',
        runeId: '100:1',
        runeName: 'RUNE1',
        divisibility: 8,
        premine: '100000000',
        symbol: 'SYM',
        cap: '1000000',
        amount: '100',
        offsetStart: '10',
        offsetEnd: '20',
        heightStart: '1000',
        heightEnd: '2000',
        turbo: true,
      },
      {
        txId: 'tx2',
        runeId: '101:1',
        turbo: false,
      },
    ]);
  });

  it('should handle empty input', () => {
    expect(runeEtchAttemptsToCompact([])).toBe('');
    expect(compactToRuneEtchAttempts('')).toEqual([]);
  });
});

describe('BRC-20 Deploy Attempts Converter', () => {
  const attempts = [
    { txId: 'tx1', ticker: 'SYMM', maxSupply: '21000000', mintLimit: '1000', decimals: '8' },
    { txId: 'tx2', ticker: 'TEST', maxSupply: '1000000' },
  ];

  it('should convert to compact format', () => {
    const result = brc20DeployAttemptsToCompact(attempts);
    expect(result).toBe('tx1|SYMM|21000000|1000|8,tx2|TEST|1000000||');
  });

  it('should parse from compact format', () => {
    const compact = 'tx1|SYMM|21000000|1000|8,tx2|TEST|1000000||';
    const result = compactToBrc20DeployAttempts(compact);
    expect(result).toEqual(attempts);
  });
});

describe('SRC-20 Deploy Attempts Converter', () => {
  const attempts = [
    { txId: 'tx1', ticker: 'STAMP', maxSupply: '100000', mintLimit: '100', decimals: '18' },
    { txId: 'tx2', ticker: 'TEST', maxSupply: '50000', mintLimit: '50' },
  ];

  it('should convert to compact format', () => {
    const result = src20DeployAttemptsToCompact(attempts);
    expect(result).toBe('tx1|STAMP|100000|100|18,tx2|TEST|50000|50|');
  });

  it('should parse from compact format', () => {
    const compact = 'tx1|STAMP|100000|100|18,tx2|TEST|50000|50|';
    const result = compactToSrc20DeployAttempts(compact);
    expect(result).toEqual(attempts);
  });
});

describe('CatTraits Conversion Utilities', () => {
  const sampleTraits = {
    genesis: true,
    catColors: ['#555555', '#d3d3d3'],
    gender: 'Female',
    designIndex: 42,
    designPose: 'Sleeping',
    designExpression: 'Grumpy',
    designPattern: 'Eyepatch',
    designFacing: 'Right',
    laserEyes: 'Red',
    background: 'Cyberpunk',
    backgroundColors: ['#ff9900', '#ffffff'],
    crown: 'Gold',
    glasses: '3D',
    glassesColors: ['#000000', '#ff00ff'],
  } as CatTraits;

  it('should correctly convert CatTraits to compact format', () => {
    const result = traitsToCompactColors(sampleTraits);
    expect(result).toEqual({
      catColors: '555555;d3d3d3',
      backgroundColors: 'ff9900;ffffff',
      glassesColors: '000000;ff00ff',
    });
  });

  it('should correctly convert compact format back to CatTraits', () => {
    const compact = {
      catColors: '555555;d3d3d3',
      backgroundColors: 'ff9900;ffffff',
      glassesColors: '000000;ff00ff',
    };
    const result = compactColorsToTraits(compact.catColors, compact.backgroundColors, compact.glassesColors);
    expect(result.catColors).toEqual(['#555555', '#d3d3d3']);
    expect(result.backgroundColors).toEqual(['#ff9900', '#ffffff']);
    expect(result.glassesColors).toEqual(['#000000', '#ff00ff']);
  });
});


describe('constructCat21Mint', () => {
  it('should construct a Cat21Mint object when traits are present', () => {
    const mockParsedCat21 = {
      getTraits: () => ({
        genesis: true,
        catColors: ['#ffffff', '#000000'],
        gender: 'Male',
        designIndex: 42,
        designPose: 'Standing',
        designExpression: 'Smile',
        designPattern: 'Solid',
        designFacing: 'Left',
        laserEyes: 'Red',
        background: 'Block9',
        backgroundColors: ['#ff9900'],
        crown: 'Gold',
        glasses: 'Cool',
        glassesColors: ['#000000'],
      })
    };

    const mockTransaction = {
      txid: 'abc123',
      status: {
        block_hash: 'block456',
        block_height: 1000,
        block_time: 222
      },
      fee: 2000,        // Fee in sats
      weight: 8000,     // Weight in WU
      size: 200,        // Size in bytes
      vout: [{ value: 1000000, scriptpubkey_address: 'address789' }],
    };

    const result = constructCat21Mint(mockParsedCat21 as any, 5, mockTransaction as any);

    expect(result).toEqual({
      transactionId: 'abc123',
      blockId: 'block456',
      txIndex: 5,
      number: undefined,
      feeRate: 2000 / (8000 / 4), // = 1 (sats/vB)
      blockHeight: 1000,
      blockTime: 222,
      fee: 2000,
      size: 200,
      weight: 8000,
      value: 1000000,
      sat: undefined,
      firstOwner: 'address789',
      traits: {
        genesis: true,
        catColors: ['#ffffff', '#000000'],
        gender: 'Male',
        designIndex: 42,
        designPose: 'Standing',
        designExpression: 'Smile',
        designPattern: 'Solid',
        designFacing: 'Left',
        laserEyes: 'Red',
        background: 'Block9',
        backgroundColors: ['#ff9900'],
        crown: 'Gold',
        glasses: 'Cool',
        glassesColors: ['#000000'],
      },
    });
  });

  it('should return null if traits are missing', () => {
    const mockParsedCat21 = {
      getTraits: () => null,
    };

    const mockTransaction = {
      txid: 'abc123',
      status: {
        block_hash: 'block456',
        block_height: 1000,
        block_time: 123
      },
      fee: 2000,
      weight: 8000,
      size: 200,
      vout: [{ value: 1000000, scriptpubkey_address: 'address789' }],
    };

    const result = constructCat21Mint(mockParsedCat21 as any, 5, mockTransaction as any);

    expect(result).toBeNull();
  });

  it('should handle fallback values for missing blockId, blockHeight, blockTime, or owner', () => {
    const mockParsedCat21 = {
      getTraits: () => ({
        genesis: true,
        catColors: ['#ffffff'],
        gender: 'Female',
        designIndex: 1,
        designPose: 'Sleeping',
        designExpression: 'Grumpy',
        designPattern: 'Striped',
        designFacing: 'Right',
        laserEyes: 'Green',
        background: 'Whitepaper',
        backgroundColors: ['#aaaaaa'],
        crown: 'None',
        glasses: 'Black',
        glassesColors: ['#ffffff'],
      }),
    };

    const mockTransaction = {
      txid: 'abc123',
      status: {}, // Missing block_hash, block_height and block_time
      fee: 3000,
      weight: 12000,
      size: 300,
      vout: [{ value: 5000000 }], // Missing scriptpubkey_address
    };

    const result = constructCat21Mint(mockParsedCat21 as any, 7, mockTransaction as any);

    expect(result).toEqual({
      transactionId: 'abc123',
      blockId: 'ERROR',
      txIndex: 7,
      number: undefined,
      feeRate: 1, // 3000 sats / (12000 WU / 4)
      blockHeight: -1,
      blockTime: -1,
      fee: 3000,
      size: 300,
      weight: 12000,
      value: 5000000,
      sat: undefined,
      firstOwner: 'ERROR',
      traits: {
        genesis: true,
        catColors: ['#ffffff'],
        gender: 'Female',
        designIndex: 1,
        designPose: 'Sleeping',
        designExpression: 'Grumpy',
        designPattern: 'Striped',
        designFacing: 'Right',
        laserEyes: 'Green',
        background: 'Whitepaper',
        backgroundColors: ['#aaaaaa'],
        crown: 'None',
        glasses: 'Black',
        glassesColors: ['#ffffff'],
      },
    });
  });
});

describe('MinimalCat21Mints Conversion', () => {
  const validCompact = 'tx12345|1000|400,tx67890|1500|600';
  const validArray = [
    { transactionId: 'tx12345', fee: 1000, weight: 400 },
    { transactionId: 'tx67890', fee: 1500, weight: 600 },
  ];

  describe('compactToMinimalCat21Mints', () => {
    it('should correctly convert a valid compact string to an array of MinimalCat21Mint objects', () => {
      const result = compactToMinimalCat21Mints(validCompact);
      expect(result).toEqual(validArray);
    });

    it('should return an empty array for an empty string', () => {
      const result = compactToMinimalCat21Mints('');
      expect(result).toEqual([]);
    });
  });

  describe('minimalCat21MintsToCompact', () => {
    it('should correctly convert an array of MinimalCat21Mint objects to a compact string', () => {
      const result = minimalCat21MintsToCompact(validArray);
      expect(result).toEqual(validCompact);
    });

    it('should return an empty string for an empty array', () => {
      const result = minimalCat21MintsToCompact([]);
      expect(result).toEqual('');
    });
  });
});

describe('Separators inside a text field of the compact formats', () => {

  it('keeps tickers with a comma, a pipe or a percent sign', () => {
    const activities: [string, number][] = [['a,bc', 2], ['a|bc', 3], ['100%', 4], ['%2C1', 5], ['ordi', 1]];
    expect(mintActivityToCompact(activities)).toBe('a%2Cbc,2,a%7Cbc,3,100%25,4,%252C1,5,ordi,1');
    expect(compactToMintActivity(mintActivityToCompact(activities))).toEqual(activities);
  });

  it('reads a percent sign that starts no escape as it is', () => {
    expect(compactToMintActivity('50%,7,%zz1,2')).toEqual([['50%', 7], ['%zz1', 2]]);
  });

  it('keeps a rune symbol that is a separator', () => {
    const attempts = [',', '|', '%'].map((symbol, index) => ({ txId: `tx${index}`, runeId: `100:${index}`, symbol, turbo: false }));
    expect(runeEtchAttemptsToCompact(attempts)).toBe('tx0|100:0||||%2C|||||||,tx1|100:1||||%7C|||||||,tx2|100:2||||%25|||||||');
    expect(compactToRuneEtchAttempts(runeEtchAttemptsToCompact(attempts))).toEqual(attempts);
  });

  it('keeps deploy tickers with separators', () => {
    const attempts = [
      { txId: 'tx1', ticker: 'a|,b', maxSupply: '21000000', mintLimit: '1000', decimals: '8' },
      { txId: 'tx2', ticker: '%7C1', maxSupply: '5', mintLimit: '1' },
    ];
    const compact = 'tx1|a%7C%2Cb|21000000|1000|8,tx2|%257C1|5|1|';
    expect(brc20DeployAttemptsToCompact(attempts)).toBe(compact);
    expect(compactToBrc20DeployAttempts(compact)).toEqual(attempts);
    expect(src20DeployAttemptsToCompact(attempts)).toBe(compact);
    expect(compactToSrc20DeployAttempts(compact)).toEqual(attempts);
  });

  const TEXTS = [',', '|', '%', '%2C', '21,090,109.42069', 'a|,b%7C', '|,|,', ''];

  it.each([
    ['BRC-20', brc20DeployAttemptsToCompact, compactToBrc20DeployAttempts],
    ['SRC-20', src20DeployAttemptsToCompact, compactToSrc20DeployAttempts],
  ])('keeps every text of a %s deploy', (_name, toCompact, fromCompact) => {
    const plain = { txId: 'tx', ticker: 'ordi', maxSupply: '21000000', mintLimit: '1000', decimals: '18' };
    for (const field of ['ticker', 'maxSupply', 'mintLimit', 'decimals'] as const) {
      const attempts = TEXTS.map(text => ({ ...plain, [field]: text }));
      const read = fromCompact(toCompact(attempts));
      // an empty limit or empty decimals can read back as absent
      expect(read.map(attempt => attempt[field] ?? '')).toEqual(TEXTS);
      expect(read.map(attempt => ({ ...attempt, [field]: '' }))).toEqual(TEXTS.map(() => ({ ...plain, [field]: '' })));
    }
  });
});

describe('Compact lists that are cut off', () => {
  const deploys = ['tx1', 'tx2'].map(txId => ({ txId, ticker: 'a,b', maxSupply: '21,000', mintLimit: '1|0', decimals: '8' }));
  const etchings = ['tx1', 'tx2'].map(txId => ({
    txId, runeId: '840000:1', runeName: 'AB', divisibility: 2, premine: '3', symbol: '|', cap: '4', amount: '5',
    offsetStart: '6', offsetEnd: '7', heightStart: '8', heightEnd: '9', turbo: true,
  }));
  const cats = ['tx1', 'tx2'].map(transactionId => ({ transactionId, fee: 100, weight: 700 }));

  it.each<[string, string, (data: string) => unknown[], unknown[]]>([
    ['BRC-20 deploys', brc20DeployAttemptsToCompact(deploys), compactToBrc20DeployAttempts, deploys],
    ['SRC-20 deploys', src20DeployAttemptsToCompact(deploys), compactToSrc20DeployAttempts, deploys],
    ['rune etchings', runeEtchAttemptsToCompact(etchings), compactToRuneEtchAttempts, etchings],
    ['cat mints', minimalCat21MintsToCompact(cats), compactToMinimalCat21Mints, cats],
  ])('leaves out %s without all fields', (_name, compact, read, all) => {
    expect(read(compact)).toEqual(all);
    const lastSeparator = compact.lastIndexOf('|');
    const secondEntry = compact.indexOf(',');
    for (let length = secondEntry; length <= lastSeparator; length++) {
      expect(read(compact.slice(0, length))).toEqual([all[0]]);
    }
    for (let length = 0; length <= compact.indexOf('|'); length++) {
      expect(read(compact.slice(0, length))).toEqual([]);
    }
  });

  it('leaves out a cat mint without a weight', () => {
    expect(compactToMinimalCat21Mints('tx1|100|700,tx2|100|')).toEqual([cats[0]]);
  });

  it('leaves out a mint without a count', () => {
    expect(compactToMintActivity('ordi,3,sats')).toEqual([['ordi', 3]]);
    expect(compactToMintActivity('ordi,3,sats,')).toEqual([['ordi', 3]]);
  });
});

describe('tickerKey', () => {
  it('has at most 6 characters for every ticker of at most 6 UTF-8 bytes', () => {
    // Most characters a key can have per byte of the ticker, over all of Unicode
    let most = 0;
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) { continue; }
      const character = String.fromCodePoint(codePoint);
      most = Math.max(most, [...tickerKey(character)].length / Buffer.byteLength(character));
    }
    expect(most).toBe(1);
    expect(tickerKey('İİİ')).toBe('i\u0307i\u0307i\u0307');
  });

  it('keeps the length of every character an SRC-20 ticker may have', () => {
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
      const character = String.fromCodePoint(codePoint);
      if (isSrc20TickerCharacter(character) && [...tickerKey(character)].length !== 1) {
        throw new Error(`U+${codePoint.toString(16)} is longer in lowercase`);
      }
    }
    expect(isSrc20TickerCharacter('O')).toBe(true);
    expect(tickerKey('ORDI')).toBe('ordi');
  });
});

describe('oneSpelling', () => {
  it('returns the first spelling for every spelling that differs only in case', () => {
    const spellings = new Map<string, string>();
    expect(['Ordi', 'ORDI', 'sats', 'ordi', 'SATS'].map(ticker => oneSpelling(spellings, ticker))).toEqual(['Ordi', 'Ordi', 'sats', 'Ordi', 'sats']);
  });

  // OPI (`to_lowercase`) and stampchain (`lower`) compare in full Unicode
  // lowercase, not only A to Z. A sigma is lowercased by its position, and
  // İ becomes two characters.
  it.each([
    ['ÐÐ', 'ðð'],
    ['ΣΑΣ', 'σας'],
    ['İzmi', 'i\u0307zmi'],
    ['ОРДИ', 'орди'],
  ])('treats %s and %s as one ticker', (upper, lower) => {
    const spellings = new Map<string, string>();
    oneSpelling(spellings, upper);
    expect([...spellings.keys()]).toEqual([lower]);
    expect(oneSpelling(spellings, lower)).toBe(upper);
  });

  it.each([['café', 'cafe'], ['🐁🐁', '🌙🌙'], ['ẞ', 'ss'], ['İ', 'i']])('keeps %s and %s apart', (a, b) => {
    const spellings = new Map<string, string>();
    expect([oneSpelling(spellings, a), oneSpelling(spellings, b)]).toEqual([a, b]);
  });
});

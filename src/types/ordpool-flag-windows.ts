import { OrdpoolTransactionFlags } from './ordpool-transaction-flags';

/** The blocks in which a flag can be meaningful on mainnet. */
export interface OrdpoolFlagWindow {
  /** First block in which such an artifact can count. */
  first: number;
  /** Last block holding one, for a closed collection; absent while new ones can still appear. */
  last?: number;
  /** Where the heights come from: the reference indexer's constant and the first artifact. */
  source: string;
  /**
   * Set when `first` is an estimate, not a height a source names: then it is
   * a lower bound chosen so that no real artifact falls before it, and the
   * text says what is not known.
   */
  estimate?: string;
}

export type OrdpoolFlagKey = keyof typeof OrdpoolTransactionFlags;

const INSCRIPTIONS: OrdpoolFlagWindow = {
  first: 767_430,
  source: 'ord src/chain.rs:46-48 first_inscription_height "Self::Mainnet => 767430" @ordinals/ord 5a0d2d770bac965de52763e11958d43063239c02; '
    + 'inscription 0 6fb976ab49dcec017f1e201e84395983204ae1a7c2abf7ced0a85d692e442799i0 in block 767430',
};

const RUNES: OrdpoolFlagWindow = {
  first: 840_000,
  source: 'ord crates/ordinals/src/rune.rs:50-58 first_rune_height = SUBSIDY_HALVING_INTERVAL * 4 for Network::Bitcoin (210000 * 4) @ordinals/ord 5a0d2d770bac965de52763e11958d43063239c02; '
    + 'first etching 2bb85f4b004be6da54f766c17c1e855187327112c231ef2ff35ebad0ea67c69e in block 840000',
};

const CAT21: OrdpoolFlagWindow = {
  first: 824_205,
  source: 'cat21-ord src/chain.rs:60-66 "genesis cat (cat #0, block 824205, txid 98316dcb...ac03892)" @c8aca1d760c4af80f46cbd5c64eb542e9f76d52f '
    + '(first_cat21_height 815855 there is only where the scan starts); CAT21-RARITY-SCORE.md "revealed at block 824 205"; '
    + 'genesis cat 98316dcb21daaa221865208fe0323616ee6dd84e6020b78bc6908e914ac03892 in block 824205',
};

const BRC20: OrdpoolFlagWindow = {
  first: 779_832,
  source: 'OPI crates/opi-brc20/src/config/config.rs:18-20 FIRST_BRC20_HEIGHTS "map.insert(Network::Bitcoin, 779_832)" @bestinslot-xyz/OPI b1eea5ca18979d7b566f3136020efde791ad2f72; '
    + 'first deploy (ordi) b61b0172d95e266c18aea0c624db987e971a5d6d4ebc2aaed85da4642d635735i0 in block 779832',
};

const STAMPS: OrdpoolFlagWindow = {
  first: 779_652,
  source: 'btc_stamps indexer/src/config.py:457 "CP_STAMP_GENESIS_BLOCK: int = 779652  # block height of first valid stamp transaction on counterparty" @stampchain-io/btc_stamps b6366fd2198667884d7b5946d6979b1132c79607; '
    + 'stamp 0 17686488353b65b128d19031240478ba50f1387d0ea7e5f188ea7fda78ea06f4 in block 779652',
};

const SRC20: OrdpoolFlagWindow = {
  first: 788_041,
  source: 'btc_stamps indexer/src/config.py:458 "CP_SRC20_GENESIS_BLOCK: int = 788041  # This initial start of SRC-20 on Counterparty" @stampchain-io/btc_stamps b6366fd2198667884d7b5946d6979b1132c79607 '
    + '(BTC_SRC20_GENESIS_BLOCK 793068 at :459 is where SRC-20 without Counterparty encoding starts); '
    + 'first deploy (KEVIN) 23765f9bc6b87e078b1f93ed213f90b9004998336575f726e46f34ddbea5e5f3 in block 788041',
};

const ATOMICALS: OrdpoolFlagWindow = {
  first: 808_080,
  source: 'atomicals-electrumx electrumx/lib/coins.py:692 "ATOMICALS_ACTIVATION_HEIGHT = 808080" @atomicals/atomicals-electrumx 8df23747835c20230fc8b8097d469e7a1d97c3e0; '
    + 'atomical #0 (dft ATOM) 1d2f39f54320631d0432fa495a45a4f298a2ca1b18adef8e4356e327d003a694i0 in block 808081',
};

/**
 * Where ordpool shows each flag: a flag outside its window is not shown on a
 * transaction, and its filter chip is not offered on that block (a filter
 * that cannot match anything there). A flag without an entry is shown at
 * every height. A sub-op flag shares its protocol's window.
 *
 * Each window starts where the protocol's reference indexer starts (its
 * activation constant), which in every case is at or before the first
 * accepted artifact; the source names both.
 *
 * Display policy only: the parsers detect as their reference indexers do,
 * whatever these windows say (Labitbu detection, for one, has no upper
 * bound: LAB-02 in docs/parser-protocols-mapping.md).
 */
export const ORDPOOL_FLAG_WINDOWS: Partial<Record<OrdpoolFlagKey, OrdpoolFlagWindow>> = {
  ordpool_inscription: INSCRIPTIONS,
  ordpool_inscription_mint: INSCRIPTIONS,
  ordpool_inscription_image: INSCRIPTIONS,
  ordpool_inscription_text: INSCRIPTIONS,
  ordpool_inscription_json: INSCRIPTIONS,

  ordpool_rune: RUNES,
  ordpool_rune_etch: RUNES,
  ordpool_rune_mint: RUNES,
  ordpool_rune_cenotaph: RUNES,

  ordpool_cat21: CAT21,
  ordpool_cat21_mint: CAT21,

  ordpool_brc20: BRC20,
  ordpool_brc20_deploy: BRC20,
  ordpool_brc20_mint: BRC20,
  ordpool_brc20_transfer: BRC20,

  ordpool_stamp: STAMPS,
  ordpool_stamp_image: STAMPS,
  ordpool_stamp_text: STAMPS,
  ordpool_stamp_json: STAMPS,

  ordpool_src20: SRC20,
  ordpool_src20_deploy: SRC20,
  ordpool_src20_mint: SRC20,
  ordpool_src20_transfer: SRC20,

  ordpool_src721: {
    first: 792_370,
    source: 'btc_stamps indexer/src/config.py:461 "CP_SRC721_GENESIS_BLOCK: int = 792370  # block height of first SRC-721" @stampchain-io/btc_stamps b6366fd2198667884d7b5946d6979b1132c79607; '
      + 'first SRC-721 303f282b785e6343e4e253e64e260c2c4994c29756615f28fd714b4d1797848b in block 792370',
  },

  ordpool_src101: {
    first: 870_652,
    source: 'btc_stamps indexer/src/config.py:463 "BTC_SRC101_GENESIS_BLOCK: int = 870652  # block height of first SRC-101" @stampchain-io/btc_stamps b6366fd2198667884d7b5946d6979b1132c79607; '
      + 'first valid SRC-101 (deploy BitNameService) 5d18994d0981c421c115bf18a1ec0047cf63c06a4c94384a560ab74d6d0552f9 in block 871022',
  },

  ordpool_counterparty: {
    first: 278_270,
    source: 'counterparty-core counterparty-core/counterpartycore/lib/config.py:234 "BLOCK_FIRST_MAINNET = 278270" @CounterpartyXCP/counterparty-core 1cad18a5843bdbb58070060deaf293ef8c7b92fe; '
      + 'first Counterparty transaction (burn, tx_index 0) 685623401c3f5e9d2eaaf0657a50454e56a270ee7630d409e98d3bc257560098 in block 278319',
  },

  ordpool_atomical: ATOMICALS,
  ordpool_atomical_mint: ATOMICALS,
  ordpool_atomical_update: ATOMICALS,
  ordpool_atomical_image: ATOMICALS,
  ordpool_atomical_text: ATOMICALS,
  ordpool_atomical_json: ATOMICALS,

  ordpool_alkanes: {
    first: 880_000,
    source: 'alkanes-rs src/network.rs:295 "pub const GENESIS_BLOCK: u64 = 880_000;" and :386-387 is_active "height >= genesis::GENESIS_BLOCK" @kungfuflex/alkanes-rs ea38c878931ff4b6dd64dd011962f2203d6e0a35 (ALK-10); '
      + 'no primary source names a first transaction: the first flagged in ordpool\'s index is 0f8b433391e245856668e8c204e0e56081677a380cadddc8ad58b6e8a411744d in block 880004 (blocks 880000-880004 scanned gaplessly on 2026-12-16)',
  },

  ordpool_labitbu: {
    first: 908_072,
    last: 908_196,
    source: 'the collection\'s mint window: first and last block holding a Labitbu in ordpool\'s index on 2026-12-16 '
      + '(10024 transactions in 79 of the 125 blocks 908072-908196, none in the four blocks on either side); the reference indexer starts looking at 908070 (LAB-02)',
  },

  ordpool_ots: {
    // ESTIMATE, not a known first commit (see `estimate`).
    first: 426_994,
    estimate: 'GUESS: the first OpenTimestamps calendar commit is not known. 426994 is only a lower bound: the first block of the day the calendar\'s commit code was written. '
      + 'The real first commit lies at or after it; ordpool\'s index holds calendar commits only from block 927277 on (2026-12-16), and the wallet walk in ordpool\'s ots backfill (ordpool-ots-backfill.ts) would find the real one',
    source: 'opentimestamps-server otsserver/stamper.py: calendar commits (one input, change plus OP_RETURN <32-byte root>) are written by the code added in '
      + 'commit 784fbe88f8126787681a5701e6f075f4ee2fd891 "Add bitcoin timestamping" (2016-08-27T08:02:32Z) @opentimestamps/opentimestamps-server; '
      + 'block 426994 (2016-08-27T00:00:21Z) follows block 426993 (2016-08-26T23:50:09Z); announcement petertodd.org/2016/opentimestamps-announcement (2016-09-15). '
      + 'The earlier hello-world timestamp 7e9f0f7d9daa2d9e51b2e22f4abe814c3f90539afa778a9bef88dc64627cb2ec in block 358391 predates the calendars and has no OP_RETURN output',
  },
};

/** Whether `network` is mainnet, the network the windows' heights belong to. mempool's frontend names it '', its backend 'mainnet'. */
function isMainnet(network: string): boolean {
  return network === '' || network === 'mainnet';
}

/**
 * Whether flag `key` can be meaningful at `blockHeight` of `network`.
 * `undefined` / `null` is an unconfirmed transaction, which confirms after
 * every known block: an open window includes it, a closed one does not.
 *
 * The windows are mainnet heights. On any other network ('testnet',
 * 'testnet4', 'signet', 'regtest', ...) they say nothing, so every flag is
 * shown there at every height.
 */
export function isOrdpoolFlagShownAt(key: OrdpoolFlagKey, blockHeight: number | undefined | null, network: string): boolean {
  const window = ORDPOOL_FLAG_WINDOWS[key];
  if (!window || !isMainnet(network)) {
    return true;
  }
  if (blockHeight === undefined || blockHeight === null) {
    return window.last === undefined;
  }
  return blockHeight >= window.first && (window.last === undefined || blockHeight <= window.last);
}

/** `flags` without the bits of the flags not shown at `blockHeight` of `network` (see isOrdpoolFlagShownAt). */
export function ordpoolFlagsShownAt(flags: bigint, blockHeight: number | undefined | null, network: string): bigint {
  let shown = flags;
  for (const key of Object.keys(ORDPOOL_FLAG_WINDOWS) as OrdpoolFlagKey[]) {
    if (!isOrdpoolFlagShownAt(key, blockHeight, network)) {
      shown &= ~OrdpoolTransactionFlags[key];
    }
  }
  return shown;
}

import { DigitalArtifactAnalyserService } from "./digital-artifact-analyser.service";
import { DigitalArtifactType } from "./types/digital-artifact";
import { OrdpoolTransactionFlags } from "./types/ordpool-transaction-flags";
import { ParsedCat21 } from "./types/parsed-cat21";
import { ParsedInscription } from "./types/parsed-inscription";
import { ParsedRunestone } from "./types/parsed-runestone";
import { ParsedSrc20 } from "./types/parsed-src20";

/**
 * Inscription body stub: getContent and getDataRaw over the same text, as a
 * parsed uncompressed inscription returns them. BRC-20 detection reads the
 * RAW body (getDataRaw), like OPI.
 */
const bodyOf = (text: string) => ({
  getContent: () => Promise.resolve(text),
  getDataRaw: () => new TextEncoder().encode(text),
});



describe('DigitalArtifactAnalyserService.analyse', () => {

  it('should return correct flags for Cat21', async () => {
    const cat21Artifact = { type: DigitalArtifactType.Cat21 } as ParsedCat21;
    const { flags } = await DigitalArtifactAnalyserService.analyse(cat21Artifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_cat21 |
      OrdpoolTransactionFlags.ordpool_cat21_mint
    );
  });

  it('should return correct flags for Atomical', async () => {
    const atomicalArtifact = { type: DigitalArtifactType.Atomical } as any;
    const { flags } = await DigitalArtifactAnalyserService.analyse(atomicalArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_atomical
    );
  });

  it('should return correct flags for Labitbu', async () => {
    const labitbuArtifact = { type: DigitalArtifactType.Labitbu } as any;
    const { flags } = await DigitalArtifactAnalyserService.analyse(labitbuArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_labitbu
    );
  });

  it('should return correct flags for Inscription with valid BRC-20 deploy', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'deploy', tick: 'ordi', max: '21000000' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20 |
      OrdpoolTransactionFlags.ordpool_brc20_deploy
    );
  });

  it('should return correct flags for Inscription with valid BRC-20 mint', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint', tick: 'ordi', amt: '1000' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20 |
      OrdpoolTransactionFlags.ordpool_brc20_mint
    );
  });

  it('should return correct flags for Inscription with valid BRC-20 transfer', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'transfer', tick: 'ordi', amt: '500' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20 |
      OrdpoolTransactionFlags.ordpool_brc20_transfer
    );
  });

  // -- Invalid BRC-20: operation flags are skipped, only top-level brc20 flag is set --

  it('should skip deploy flag for BRC-20 with missing ticker (the block 790,148 bug)', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'deploy', max: '1000' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20
      // NO ordpool_brc20_deploy -- invalid BRC-20 is silently skipped
    );
  });

  it('should skip mint flag for BRC-20 with missing ticker and amount', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'mint' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20
      // NO ordpool_brc20_mint -- invalid BRC-20 is silently skipped
    );
  });

  it('should skip transfer flag for BRC-20 with missing amount', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'brc-20', op: 'transfer', tick: 'ordi' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json |
      OrdpoolTransactionFlags.ordpool_brc20
      // NO ordpool_brc20_transfer -- missing amt
    );
  });

  it('should return correct flags for Inscription with unsupported JSON content', async () => {
    const inscriptionArtifact = {
      type: DigitalArtifactType.Inscription,
      contentType: 'application/json',
      ...bodyOf(JSON.stringify({ p: 'unsupported', op: 'deploy' })),
    } as ParsedInscription;
    const { flags } = await DigitalArtifactAnalyserService.analyse(inscriptionArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_inscription |
      OrdpoolTransactionFlags.ordpool_inscription_mint |
      OrdpoolTransactionFlags.ordpool_inscription_json
    );
  });

  it('should return correct flags for Runestone with etching', async () => {
    const runestoneArtifact = {
      type: DigitalArtifactType.Runestone,
      runestone: {
        etching: {
          // content is not analysed here
        }
      },
    } as ParsedRunestone;
    const { flags } = await DigitalArtifactAnalyserService.analyse(runestoneArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_rune |
      OrdpoolTransactionFlags.ordpool_rune_etch
    );
  });

  it('should return correct flags for Runestone with mint', async () => {
    const runestoneArtifact = {
      type: DigitalArtifactType.Runestone,
      runestone: {
        mint: {
          // content is not analysed here
        }
      },
    } as ParsedRunestone;
    const { flags } = await DigitalArtifactAnalyserService.analyse(runestoneArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_rune |
      OrdpoolTransactionFlags.ordpool_rune_mint
    );
  });

  it('should return correct flags for invalid Runestone (Cenotaph) with etching', async () => {
    const cenotaphArtifact = {
      type: DigitalArtifactType.Runestone,
      cenotaph: {
        etching: {
          // content is not analysed here
        }
      },
    } as ParsedRunestone;
    const { flags } = await DigitalArtifactAnalyserService.analyse(cenotaphArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_rune |
      OrdpoolTransactionFlags.ordpool_rune_cenotaph
    );
  });

  it('should return correct flags for invalid Runestone (Cenotaph) with mint', async () => {
    const cenotaphArtifact = {
      type: DigitalArtifactType.Runestone,
      cenotaph: {
        mint: {
          // content is not analysed here
        }
      },
    } as ParsedRunestone;
    const { flags } = await DigitalArtifactAnalyserService.analyse(cenotaphArtifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_rune |
      OrdpoolTransactionFlags.ordpool_rune_cenotaph
    );
  });

  it('should return correct flags for valid SRC-20 deploy', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000', lim: '100' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_stamp |
      OrdpoolTransactionFlags.ordpool_src20 |
      OrdpoolTransactionFlags.ordpool_src20_deploy
    );
  });

  it('should return correct flags for valid SRC-20 mint', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: '100' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_stamp |
      OrdpoolTransactionFlags.ordpool_src20 |
      OrdpoolTransactionFlags.ordpool_src20_mint
    );
  });

  it('should return correct flags for valid SRC-20 transfer', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'transfer', tick: 'STAMP', amt: '50' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_stamp |
      OrdpoolTransactionFlags.ordpool_src20 |
      OrdpoolTransactionFlags.ordpool_src20_transfer
    );
  });

  it('should mark Src20 artifact with unsupported `p` as a stamp but skip src20 sub-ops', async () => {
    // The artifact type ALONE means a stamps-encoded tx -- ordpool_stamp is the
    // parent flag and fires unconditionally. Without `p: src-20`, the SRC-20
    // sub-flags don't fire (same pattern as inscription -> brc20 stacking).
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'unsupported', op: 'transfer' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  // -- Invalid SRC-20: only ordpool_stamp fires (catch-all). The
  // protocol-specific ordpool_src20 flag and its sub-op flags are gated
  // on canonical validation passing.

  it('should set only ordpool_stamp for SRC-20 with missing ticker', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'deploy', max: '21000', lim: '100' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should set only ordpool_stamp for SRC-20 with missing lim', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'deploy', tick: 'STAMP', max: '21000' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should set only ordpool_stamp for SRC-20 with missing amount', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick: 'STAMP' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should set only ordpool_stamp for SRC-20 with non-numeric amount', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: 'abc' }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should set only ordpool_stamp for SRC-20 with negative amount', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'mint', tick: 'STAMP', amt: -100 }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should set only ordpool_stamp for SRC-20 with amount above uint64_max', async () => {
    // 2^64 = 18446744073709551616 (one above uint64 max). Canonical rejects.
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => '{"p":"src-20","op":"mint","tick":"STAMP","amt":"18446744073709551616"}',
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(OrdpoolTransactionFlags.ordpool_stamp);
  });

  it('should accept numeric-amt SRC-20 transfer', async () => {
    const src20Artifact = {
      type: DigitalArtifactType.Src20,
      getContent: () => JSON.stringify({ p: 'src-20', op: 'transfer', tick: 'STAMP', amt: 50000 }),
    } as ParsedSrc20;
    const { flags } = await DigitalArtifactAnalyserService.analyse(src20Artifact);
    expect(flags).toBe(
      OrdpoolTransactionFlags.ordpool_stamp |
      OrdpoolTransactionFlags.ordpool_src20 |
      OrdpoolTransactionFlags.ordpool_src20_transfer
    );
  });
});

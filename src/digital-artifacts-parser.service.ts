import { AtomicalParserService } from './atomical/atomical-parser.service';
import { Cat21ParserService } from './cat21/cat21-parser.service';
import { CounterpartyParserService } from './counterparty/counterparty-parser.service';
import { InscriptionParserService } from './inscription/inscription-parser.service';
import { LabitbuParserService } from './labitbu/labitbu-parser.service';
import { assertEsploraShape } from './lib/transaction-shape';
import { RuneParserService } from './rune/rune-parser.service';
import { Src20ParserService } from './src20/src20-parser.service';
import { StampParserService } from './stamp/stamp-parser.service';
import { DigitalArtifact } from './types/digital-artifact';
import { OnParseError } from './types/parser-options';
import { TransactionSimple } from './types/transaction-simple';

/**
 * Unified service to parse all supported digital artifacts.
 */
export class DigitalArtifactsParserService {

  /**
   * Parses a transaction and extracts all supported digital artifacts.
   *
   * @param transaction - The transaction to parse.
   * @param onError - Optional callback for parser errors. By default, errors are silently suppressed.
   * @returns The parsed digital artifacts or an empty array
   */
  static parse(transaction: TransactionSimple, onError?: OnParseError): DigitalArtifact[] {

    assertEsploraShape(transaction, 'DigitalArtifactsParserService.parse');

    const artifacts: DigitalArtifact[] = [];
    const blockHeight = transaction.status?.block_height;
    const parsedCat = Cat21ParserService.parse(transaction, onError);
    const parsedRune = RuneParserService.parse(transaction, onError);
    const parsedInscriptions = InscriptionParserService.parse(transaction, onError);
    const parsedAtomical = AtomicalParserService.parse(transaction, onError);
    const parsedLabitbu = LabitbuParserService.parse(transaction, onError, blockHeight);
    const parsedCounterparty = CounterpartyParserService.parse(transaction, onError);
    const parsedSrc20 = Src20ParserService.parse(transaction, onError);


    // cats are always first! 😺
    if (parsedCat) {
      artifacts.unshift(parsedCat);
    }

    if (parsedRune) {
      artifacts.push(parsedRune);
    }

    // One push per item: a spread passes every item as a call argument, and the
    // engine limits how many arguments a call can take.
    for (const inscription of parsedInscriptions) {
      artifacts.push(inscription);
    }

    if (parsedAtomical) {
      artifacts.push(parsedAtomical);
    }

    if (parsedLabitbu) {
      artifacts.push(parsedLabitbu);
    }

    if (parsedCounterparty) {
      artifacts.push(parsedCounterparty);
    }

    // StampParserService is the unified parser for ALL stamp protocols
    // (Stamps, SRC-20 OLGA, SRC-721, SRC-101). It correctly routes each protocol.
    // Src20ParserService only handles SRC-20 via ARC4 multisig -- it misclassifies
    // SRC-101/SRC-721 multisig as SRC-20. So prefer StampParserService's result.
    const parsedStamp = StampParserService.parse(transaction, onError);
    if (parsedStamp) {
      artifacts.push(parsedStamp);
    } else if (parsedSrc20) {
      // Fallback: Src20ParserService found something StampParserService missed
      artifacts.push(parsedSrc20);
    }

    return artifacts;
  }
}

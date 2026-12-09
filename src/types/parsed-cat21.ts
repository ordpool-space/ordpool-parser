import { DigitalArtifact } from "./digital-artifact";

export interface CatTraits {

  /**
   * The super rare genesis trait. Genesis cats are white or black, and have no bright colors.
   * Probability: 0.4%
   */
  genesis: boolean;

  /**
   * All colors (or shades of gray for genesis cats) that are used to paint the cat.
   * (colors of the laser eyes are not included)
   *
   * The genesis cats are always:
   * "#555555", "#d3d3d3", "#ffffff", "#aaaaaa", "#ff9999"
   * or
   * "#555555", "#222222", "#111111", "#bbbbbb", "#ff9999"
   */
  catColors: string[];

  /**
   * The gender (sex) of a cat.
   * There is a 50% chance to receive a female cat.
   * Turning left is a female cat. Turning right is a male cat.
   */
  gender: 'Male' | 'Female';

  /**
   * One of the 128 designs (from 0 to 127)
   * The design is a combination of the following traits:
   *
   * Pose: 'Standing' | 'Sleeping' | 'Pouncing' | 'Stalking'
   * Facing: 'Left' | 'Right'
   * Pattern: 'Solid' | 'Striped' | 'Eyepatch' | 'Half/Half'
   * Expression: 'Smile' | 'Grumpy' | 'Pouting' | 'Shy'
   *
   * see https://github.com/cryptocopycats/awesome-mooncatrescue-bubble/blob/master/DESIGNS.md
   * see https://github.com/cryptocopycats/awesome-mooncatrescue-bubble/blob/master/TRAITS.md
   */
  designIndex: number;
  designPose: 'Standing' | 'Sleeping' | 'Pouncing' | 'Stalking',
  designExpression: 'Smile' | 'Grumpy' | 'Pouting' | 'Shy',
  designPattern: 'Solid' | 'Striped' | 'Eyepatch' | 'Half/Half',
  designFacing: 'Left' | 'Right',

  /**
   * The laser eyes trait, from byte 5 of the cat hash.
   * Orange: byte 5 in 0..50, 51 of 256 values.
   * Green: byte 5 in 51..101, 51 of 256 values.
   * Red: byte 5 in 102..152, 51 of 256 values.
   * Blue: byte 5 in 153..203, 51 of 256 values.
   * None: byte 5 in 204..255, 52 of 256 values.
   */
  laserEyes: 'Orange' | 'Red' | 'Green' | 'Blue' | 'None';

  /**
   * The background trait. All images have a background.
   * There is a 25% chance to receive a cat with a Block 9 background.
   * There is a 25% chance to receive a cat with a cyberpunk background.
   * There is a 25% chance to receive a cat with a background of the Bitcoin Whitepaper.
   * There is a 25% chance to receive a cat with an orange background.
   * The orange color is #ff9900.
   */
  background: 'Block9' | 'Cyberpunk' | 'Whitepaper' | 'Orange';

  /**
   * All colors that are used to generate the background.
   */
  backgroundColors: string[];

  /**
   * The crown trait.
   * A crown when byte 7 of the cat hash is in 120..145, 26 of 256 values.
   * The crown is golden when the background is not orange.
   * The crown is made of diamonds if the background is orange.
   */
  crown: 'Gold' | 'Diamond' | 'None';

  /**
   * The glasses trait, from byte 8 of the cat hash (laser eyes: byte 5).
   * Black sunglasses: byte 8 in 0..25, 26 of 256 values.
   * Cool sunglasses: byte 8 in 26..51, 26 of 256 values, with or without laser eyes.
   * 3D glasses: byte 8 in 52..77 and no laser eyes (byte 5 in 204..255): 26 x 52 of 65536 combinations.
   * Nouns glasses: byte 8 in 78..153 and no laser eyes: 76 x 52 of 65536 combinations.
   * Every other combination has no glasses.
   */
  glasses: 'Black' | 'Cool' | '3D' | 'Nouns' | 'None';

  /**
   * All colors that are used to paint the glasses.
   */
  glassesColors: string[];
}

export interface ParsedCat21 extends DigitalArtifact {

  /**
   * Returns the block hash if the transaction is confirmed, or `null` if the transaction is still unconfirmed
   */
  blockId: string | null;

  /**
   * Returns the final cat SVG image for confirmed transactions
   * or the official placeholder image if the transaction is still unconfirmed
   */
  getImage: () => string;

  /**
   * Returns the cat's traits
   */
  getTraits: () => CatTraits | null;
}


import { INVALID_COMPRESSED_DATA_MESSAGE, MAX_DECOMPRESSED_SIZE, MAX_DECOMPRESSED_SIZE_MESSAGE } from '../lib/brotli-decode';
import { binaryStringToBase64, bytesToBinaryString, unicodeStringToBytes } from '../lib/conversions';
import { jsonTokens } from '../lib/json-tokens';
import { ParsedInscription } from '../types/parsed-inscription';

export interface PreviewInstructions {
  instructionsFor: string | undefined;
  previewContent: string;
  renderDirectly: boolean;
}

export type DecodeFailureReason = 'invalid-data' | 'size-limit';

/**
 * If `content` is one of the decoder's failure sentinels (returned by
 * brotliDecodeUint8Array / gzipDecode when the inscription's compressed
 * body cannot be decoded or would exceed the size limit), report which
 * one. Otherwise null. Used by the preview pipeline to short-circuit
 * downstream rendering -- e.g. avoid embedding 30 bytes of "Error:
 * invalid compressed data" as a base64 data URI inside an `<img>` tag.
 */
export function isDecodeFailureSentinel(content: string): DecodeFailureReason | null {
  if (content === INVALID_COMPRESSED_DATA_MESSAGE) return 'invalid-data';
  if (content === MAX_DECOMPRESSED_SIZE_MESSAGE) return 'size-limit';
  return null;
}

/**
 * Takes a parsed inscription and returns a preview HTML
 * It tries to embed the dataUri of the inscription to save one network-request
 * For Iframe preview types (eg SVG or HTML) directContent is true, so the request can be directly rendered (without preview)
 *
 * Note: The webserver must serve additional assets from /resources/inscription-assets/
 *
 * all templates from here: https://github.com/ordinals/ord/tree/2c7f15cb6dc0ce0135e1c67676d75b687b5ee0ca/templates
 * see media-types here: https://github.com/ordinals/ord/blob/2c7f15cb6dc0ce0135e1c67676d75b687b5ee0ca/src/media.rs
 * see newer version of media-types here: https://github.com/ordinals/ord/blob/bf37836667a9c58f74f1889f95b71d5a08bc1d77/src/media.rs#L50
 */
export class InscriptionPreviewService {

  static async getPreview(inscription: ParsedInscription | undefined): Promise<PreviewInstructions> {

    if (!inscription) {
      return {
        instructionsFor: undefined,
        previewContent: await getPreviewUnknown(),
        renderDirectly: false
      }
    }

    // A directly rendered type is served as /content, before any decode:
    // ord's /preview hands Media::Iframe to content_response (server.rs:2042-2048),
    // which answers 406 for an encoding the client does not accept and never
    // decompresses for the preview (r.rs:310-338). Decoding here would turn a
    // compressed body we cannot or will not decode into our failure page.
    if (rendersDirectly(inscription)) {
      return {
        instructionsFor: inscription.inscriptionId,
        previewContent: '',
        renderDirectly: true
      }
    }

    // Decode-failure check for every other type. If the body can't be decoded
    // (corrupt brotli/gzip stream) or would exceed the decompression size
    // limit, we must NOT continue into the per-content-type preview
    // functions: they call getDataUri() which would embed the sentinel string
    // as a base64 image/audio/etc, producing broken-icon previews. Show a
    // dedicated failure page instead.
    const decodedContent = await inscription.getContent();
    const failureReason = isDecodeFailureSentinel(decodedContent);
    if (failureReason) {
      return {
        instructionsFor: inscription.inscriptionId,
        previewContent: getPreviewDecodeFailure(failureReason),
        renderDirectly: false
      };
    }

    const previewFunction = PREVIEW_FUNCTIONS[getPreviewKind(inscription.contentType, inscription.hasBody)];

    if (previewFunction === getPreviewUnknown) {
      return {
        instructionsFor: inscription.inscriptionId,
        previewContent: await previewFunction(inscription),
        renderDirectly: false
      }
    }

    return {
      instructionsFor: inscription.inscriptionId,
      previewContent: await previewFunction(inscription),
      renderDirectly: false
    }
  }

  /**
   * Determines how to display the content of an inscription based on its content type.
   *
   * @param inscription - The parsed inscription object, which includes metadata and content.
   *
   * @returns A Promise resolving to an object with:
   *  - `content`: The content of the inscription if it is valid JSON or code; `undefined` otherwise.
   *  - `whatToShow`: A string indicating the recommended way to display the content:
   *      - `'json'`: The content is valid JSON and can be rendered in a JSON viewer.
   *      - `'code'`: The content should be rendered as code (e.g., YAML, CSS, or JavaScript).
   *      - `'preview'`: The content should be displayed in the preview mode (default case for all other types).
   *
   * @remarks
   * - This function handles content types such as `text/plain`, `application/json`, `application/yaml`, `text/css`, and JavaScript variants.
   * - If the content type is `text/plain` or `application/json`, it attempts to parse the content as JSON. If valid, it returns `json` as `whatToShow`.
   * - For content types such as YAML, CSS, or JavaScript, it returns `code` as `whatToShow`.
   * - For other content types, it defaults to returning `preview`.
   */
  static async getContentTypeInstructions(inscription: ParsedInscription): Promise<{
    content: string | undefined,
    whatToShow: 'json' | 'code' | 'preview' | 'decode-failure',
    reason?: DecodeFailureReason
  }> {

    const ct = inscription.contentType;
    const isJsonish = ct?.startsWith('text/plain') || ct?.startsWith('application/json');
    const isCodish =
      ct?.startsWith('application/yaml') ||
      ct?.startsWith('text/css') ||
      ct?.startsWith('text/javascript') ||
      ct?.startsWith('application/javascript') || // not mapped by ord, but valid as per RFC 4329
      ct?.startsWith('application/x-javascript');

    if (!isJsonish && !isCodish) {
      // No need to read the body for binary preview types; getPreview() does
      // its own decode-failure check on those.
      return { content: undefined, whatToShow: 'preview' };
    }

    const content = await inscription.getContent();

    const failureReason = isDecodeFailureSentinel(content);
    if (failureReason) {
      return { content: undefined, whatToShow: 'decode-failure', reason: failureReason };
    }

    if (isJsonish && validateJson(content)) {
      return { content, whatToShow: 'json' };
    }

    if (isCodish) {
      return { content, whatToShow: 'code' };
    }

    return { content: undefined, whatToShow: 'preview' };
  }
}

/**
 * How a preview renders an inscription. ord's `Media` enum (media.rs) with
 * `Code` and `Text` folded into `text`: our text preview shows code too, and
 * getContentTypeInstructions picks the code viewer.
 */
export type PreviewKind =
  'audio' | 'font' | 'iframe' | 'image' | 'markdown' | 'model' | 'pdf' | 'text' | 'unknown' | 'video';

/**
 * Exact content-type string to preview kind, after ord's `Media::TABLE`
 * (media.rs:71-112 in cat21-ord f11b6073, equal to ord 0.27.0). Lookup is by the
 * EXACT string, as ord's `FromStr` does. One entry is ours alone:
 * `application/javascript` (RFC 4329), which ord maps to Unknown.
 */
const PREVIEW_TABLE: ReadonlyMap<string, PreviewKind> = new Map<string, PreviewKind>([
  ['application/cbor', 'unknown'],
  ['application/json', 'text'],
  ['application/octet-stream', 'unknown'],
  ['application/pdf', 'pdf'],
  ['application/pgp-signature', 'text'],
  ['application/protobuf', 'unknown'],
  ['application/x-bittorrent', 'unknown'],
  ['application/x-javascript', 'text'],
  ['application/javascript', 'text'], // not mapped by ord, but valid as per RFC 4329
  ['application/yaml', 'text'],
  ['audio/flac', 'audio'],
  ['audio/mpeg', 'audio'],
  ['audio/ogg', 'audio'],
  ['audio/ogg;codecs=opus', 'audio'],
  ['audio/wav', 'audio'],
  ['font/otf', 'font'],
  ['font/ttf', 'font'],
  ['font/woff', 'font'],
  ['font/woff2', 'font'],
  ['image/apng', 'image'],
  ['image/avif', 'image'],
  ['image/gif', 'image'],
  ['image/jpeg', 'image'],
  ['image/jxl', 'image'],
  ['image/png', 'image'],
  ['image/svg+xml', 'iframe'],
  ['image/webp', 'image'],
  ['model/gltf+json', 'model'],
  ['model/gltf-binary', 'model'],
  ['model/stl', 'unknown'],
  ['text/css', 'text'],
  ['text/html', 'iframe'],
  ['text/html;charset=utf-8', 'iframe'],
  ['text/javascript', 'text'],
  ['text/markdown', 'markdown'],
  ['text/markdown;charset=utf-8', 'markdown'],
  ['text/plain', 'text'],
  ['text/plain;charset=utf-8', 'text'],
  ['text/x-python', 'text'],
  ['video/mp4', 'video'],
  ['video/webm', 'video'],
]);

/**
 * The preview kind ord would choose: `Media::Unknown` when the inscription has
 * no body (inscription.rs:235-238), otherwise the exact content-type lookup,
 * Unknown for a missing or unlisted type. A Map lookup, so a content type such
 * as `constructor` or `__proto__` is unlisted rather than an inherited member.
 */
export function getPreviewKind(contentType: string | undefined, hasBody: boolean): PreviewKind {
  if (!hasBody || contentType === undefined) {
    return 'unknown';
  }
  return PREVIEW_TABLE.get(contentType) ?? 'unknown';
}

/**
 * Whether ord serves this inscription's raw content on /preview instead of a
 * preview page: `Media::Iframe` (image/svg+xml, text/html,
 * text/html;charset=utf-8, exact match, with a body) goes to
 * `content_response` (server.rs:2042-2048, cat21-ord f11b6073). /content
 * serves every inscription through `content_response` (r.rs:212-261).
 *
 * Reads only the content type and whether a body exists, never the body, so
 * it answers before any decode. `content_response` then decides the encoding
 * first (406 when the client does not accept it, r.rs:310-331) and the body
 * second (404 without one). A delegating inscription is judged by its
 * delegate, which the caller resolves (ord follows `delegate()` first).
 */
export function rendersDirectly(inscription: Pick<ParsedInscription, 'contentType' | 'hasBody'>): boolean {
  return getPreviewKind(inscription.contentType, inscription.hasBody) === 'iframe';
}

const PREVIEW_FUNCTIONS: Record<PreviewKind, (inscription: ParsedInscription) => Promise<string>> = {
  audio: getPreviewAudio,
  font: getPreviewFont,
  iframe: getPreviewIframe,
  image: getPreviewImage,
  markdown: getPreviewMarkdown,
  model: getPreviewModel,
  pdf: getPreviewPdf,
  text: getPreviewText,
  unknown: getPreviewUnknown,
  video: getPreviewVideo,
};



// test here: https://ordpool.space/tx/751007cf3090703f241894af5c057fc8850d650a577a800447d4f21f5d2cecde
async function getPreviewIframe(_inscription: ParsedInscription): Promise<string> {
  // return decodeDataURI(dataUri);
  return ''
}

// test here: https://ordpool.space/tx/ad99172fce60028406f62725b91b5c508edd95bf21310de5afeb0966ddd89be3
async function getPreviewAudio(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset=utf-8>
    <link rel='stylesheet' href='/resources/inscription-assets/preview-audio.css'>
  </head>
  <body>
    <audio controls>
      <source src='${dataUri}'>
    </audio>
  </body>
</html>`;
}

// After ord's templates/preview-font.html and static/preview-font.css, with
// the stylesheet inlined and the font embedded as a data URI.
async function getPreviewFont(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <style>
      @font-face {
        font-family: 'Inscription';
        src: url('${dataUri}');
      }
      html, body, textarea {
        background-color: #292c2f;
        height: 100%;
      }
      body {
        margin: 0;
      }
      textarea {
        border: 0;
        box-sizing: border-box;
        color: #a1adb8;
        font-family: 'Inscription';
        font-size: 24px;
        padding: 5vmin;
        resize: none;
        width: 100%;
      }
    </style>
  </head>
  <body>
    <textarea>Sphinx of black quartz, judge my vow.</textarea>
  </body>
</html>`;
}

// test here https://ordpool.space/tx/6fb976ab49dcec017f1e201e84395983204ae1a7c2abf7ced0a85d692e442799
async function getPreviewImage(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <meta name='format-detection' content='telephone=no'>
    <style>
      html {
        background-color: #131516;
        height: 100%;
      }

      body {
        background-image: url('${dataUri}');
        background-position: center;
        background-repeat: no-repeat;
        background-size: contain;
        height: 100%;
        image-rendering: pixelated;
        margin: 0;
      }

      img {
        height: 100%;
        opacity: 0;
        width: 100%;
      }
    </style>
  </head>
  <body>
    <img src='${dataUri}'></img>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/c133c03e2ed44bb8ada79b1640b6649129de75a8f31d8e6ad573ede442f91cdb
async function getPreviewMarkdown(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <link rel='stylesheet' href='/resources/inscription-assets/preview-markdown.css'></link>
    <script>window.markdownBase64 = '${dataUri}'</script>
    <script src='/resources/inscription-assets/preview-markdown.js' type=module defer></script>
  </head>
  <body>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/25013a3ab212e0ca5b3ccbd858ff988f506b77080c51963c948c055028af2051
async function getPreviewModel(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <script src='/resources/inscription-assets/preview-model-viewer.js' type='module'></script>
    <style>
      model-viewer {
        position: fixed;
        width: 100%;
        height: 100%;
      }
    </style>
  </head>
  <body>
    <model-viewer src='${dataUri}' auto-rotate='true' camera-controls='true' shadow-intensity='1'></model-viewer>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/85b10531435304cbe47d268106b58b57a4416c76573d4b50fa544432597ad670i0
// (shows only the first page)
async function getPreviewPdf(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <link rel='stylesheet' href='/resources/inscription-assets/preview-pdf.css'>
    <script>window.pdfBase64 = '${dataUri}'</script>
    <script src='/resources/inscription-assets/preview-pdf.js' defer type='module'></script>
  </head>
  <body>
    <canvas></canvas>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/430901147831e41111aced3895ee4b9742cf72ac3cffa132624bd38c551ef379
async function getPreviewText(inscription: ParsedInscription): Promise<string> {

  const instructions = await InscriptionPreviewService.getContentTypeInstructions(inscription);


  if (instructions.whatToShow === 'json') {
    const formatedText = instructions.content ? formatJSON(instructions.content) : '';

    const bytes = unicodeStringToBytes(formatedText);
    const content = bytesToBinaryString(bytes);
    const fullBase64Data = binaryStringToBase64(content);
    const dataUri = `data:${inscription.contentType};base64,${fullBase64Data}`;

    // TODO: format with highlight.js
    return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <link href='/resources/inscription-assets/preview-text.css' rel='stylesheet'>

    <script>window.textBase64 = '${dataUri}'</script>
    <script src='/resources/inscription-assets/preview-text-json.js' defer type='module'></script>  </head>
  <body>
    <pre><code></code></pre>
  </body>
</html>`
  }

  // TODO: format with prettier
  if (instructions.whatToShow === 'code') {

    const formatedText = instructions.content || '';
    const bytes = unicodeStringToBytes(formatedText);
    const content = bytesToBinaryString(bytes);
    const fullBase64Data = binaryStringToBase64(content);
    const dataUri = `data:${inscription.contentType};base64,${fullBase64Data}`;

    return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <link href='/resources/inscription-assets/preview-text.css' rel='stylesheet'>

    <script>window.textBase64 = '${dataUri}'</script>
    <script src='/resources/inscription-assets/preview-text-code.js' defer type='module'></script>
  </head>
  <body>
    <pre><code></code></pre>
  </body>
</html>`
  }



  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <meta name='format-detection' content='telephone=no'>
    <link href='/resources/inscription-assets/preview-text.css' rel='stylesheet'>

    <script>window.textBase64 = '${dataUri}'</script>
    <script src='/resources/inscription-assets/preview-text.js' defer type='module'></script>
  </head>
  <body>
    <pre></pre>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/06158001c0be9d375c10a56266d8028b80ebe1ef5e2a9c9a4904dbe31b72e01c
async function getPreviewUnknown(_inscription?: ParsedInscription): Promise<string> {

  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
  </head>
  <body>
    <h1 style="color:white;font-family: sans-serif;text-align:center;">?</h1>
  </body>
</html>
`;
}

/**
 * Iframe HTML shown when an inscription's compressed body cannot be
 * decoded (or would exceed the decompression size limit). Used by both
 * the parser's getPreview() and the frontend's `<app-preview-viewer>`
 * (via getContentTypeInstructions returning 'decode-failure', which
 * routes to the same component that renders this HTML).
 *
 * Self-contained -- no external CSS or fonts -- because it has to render
 * inside the sandboxed iframe used by `<app-preview-viewer>` AND inside
 * the backend's `/preview/:id` response. Two distinct messages so the
 * user knows whether it's a malformed inscription or a too-large one.
 *
 * test here (invalid-data: Content-Encoding: br body that is actually gzip):
 *   https://ordpool.space/tx/5125c1269bd9c4605764fe76d253078d4c35897646004b8fa9837ad41e94a634
 * test here (size-limit): no real-data fixture yet -- a >1 MB-decompressing
 *   brotli body is needed to exercise this branch via the live UI.
 */
function getPreviewDecodeFailure(reason: DecodeFailureReason): string {
  const headline = reason === 'size-limit'
    ? 'Inscription too large to decode'
    : 'Inscription content cannot be decoded';

  const detail = reason === 'size-limit'
    ? `The decompressed content exceeds the ${MAX_DECOMPRESSED_SIZE / 1024 / 1024}&#160;MB safety limit. The data is preserved on chain and remains accessible via the raw content link.`
    : `The inscription declares a brotli or gzip Content-Encoding that doesn't match its actual body. The data is preserved on chain and remains accessible via the raw content link.`;

  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <style>
      html, body { margin: 0; padding: 0; height: 100%; background: #131516; color: #d3d4d5; font-family: system-ui, -apple-system, sans-serif; }
      .wrap { display: flex; align-items: center; justify-content: center; height: 100%; padding: 1.5rem; box-sizing: border-box; }
      .panel { max-width: 32rem; text-align: center; }
      .panel h1 { margin: 0 0 0.6rem; font-size: 1.05rem; font-weight: 600; color: #ff9f43; }
      .panel p { margin: 0; line-height: 1.5; font-size: 0.9rem; color: #b1b3b5; }
    </style>
  </head>
  <body>
    <div class="wrap">
      <div class="panel">
        <h1>${headline}</h1>
        <p>${detail}</p>
      </div>
    </div>
  </body>
</html>`;
}

// test here: https://ordpool.space/tx/700f348e1acef6021cdee8bf09e4183d6a3f4d573b4dc5585defd54009a0148c
async function getPreviewVideo(inscription: ParsedInscription): Promise<string> {

  const dataUri = await inscription.getDataUri();
  return `<!doctype html>
<html lang='en'>
  <head>
    <meta charset='utf-8'>
    <link rel='stylesheet' href='/resources/inscription-assets/preview-video.css'>
  </head>
  <body>
    <video controls loop muted autoplay>
      <source src="${dataUri}">
    </video>
  </body>
</html>`;
}

/**
 * Checks if a given string is valid JSON.
 *
 * @param str - The string to be tested.
 * @returns Returns true if the string is valid JSON, otherwise false.
 */
export function validateJson(str: string) {
  try {
    JSON.parse(str);
    return true;
  } catch (e) {
    return false;
  }
}

/** Indented JSON may be this many times as long as its source; hand-written and generated JSON stays well below. */
const MAX_JSON_GROWTH = 20;
/** Text up to this many characters is indented whatever it grows by. */
const SMALL_JSON = 1000;
/** Indented JSON is never longer than this. */
const MAX_FORMATTED_JSON = 2_000_000;

/**
 * The white space that indenting `json` adds, counted without building it:
 * every bracket and comma outside a string starts a line, indented by the
 * brackets open there. (An empty `[]` or `{}` stays on one line, so this is
 * an upper bound.)
 */
function indentationOf(json: string, indentation: number): number {
  let depth = 0;
  let added = 0;
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === '[' || c === '{') {
      depth++;
      added += 1 + depth * indentation;
    } else if (c === ']' || c === '}') {
      depth--;
      added += 1 + depth * indentation;
    } else if (c === ',') {
      added += 1 + depth * indentation;
    }
  }
  return added;
}

/**
 * Formats a JSON string with indentation for better readability.
 *
 * Every key and value stays exactly as it is written, only the white space
 * between them changes: large numbers, repeated keys, the order of the keys
 * and escape sequences are shown as inscribed.
 *
 * Deeply nested JSON would become many times longer than its source, mostly
 * spaces, and very long JSON fills more than a page can show: text that would
 * grow past MAX_JSON_GROWTH or MAX_FORMATTED_JSON is returned as it is.
 *
 * @param jsonString - The JSON string to be formatted.
 * @param [indentation=2] - The number of spaces to use for indentation. Default is 2.
 * @returns The formatted JSON string.
 * @throws SyntaxError if the input is not valid JSON.
 */
export function formatJSON(jsonString: string, indentation = 2) {
  JSON.parse(jsonString); // throws on invalid JSON
  if (jsonString.length > SMALL_JSON) {
    const added = indentationOf(jsonString, indentation);
    if (added > jsonString.length * MAX_JSON_GROWTH || jsonString.length + added > MAX_FORMATTED_JSON) {
      return jsonString;
    }
  }

  const parts: string[] = [];
  let depth = 0;
  let opened = false; // the previous token opened a list or an object
  const newLine = () => '\n' + ' '.repeat(depth * indentation);

  for (const token of jsonTokens(jsonString)) {
    if (token === ']' || token === '}') {
      depth--;
      parts.push(opened ? token : newLine() + token); // `[]` and `{}` stay on one line
      opened = false;
      continue;
    }
    if (opened) {
      parts.push(newLine());
      opened = false;
    }
    parts.push(token);
    if (token === '[' || token === '{') {
      depth++;
      opened = true;
    } else if (token === ',') {
      parts.push(newLine());
    } else if (token === ':') {
      parts.push(' ');
    }
  }
  return parts.join('');
}

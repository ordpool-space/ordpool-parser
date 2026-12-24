import { jsonTokens } from './json-tokens';

/**
 * Keys that belong to the software which reads the data, never to the data.
 * Content that carries one is of no protocol, and metadata, properties and
 * payloads that carry one are not read:
 * - keys beginning with `$serde_json::private::`, which serde_json, the JSON
 *   reader of OPI, reserves for itself (`TOKEN` in number.rs and raw.rs),
 * - `__proto__` and a `prototype` directly inside `constructor`, the ways to the
 *   prototype of a JavaScript object. `prototype` and `constructor` on their own
 *   are words like any other, for the name of a trait too.
 *
 * Case does not matter, because some protocols read their keys in lowercase.
 *
 * @param parent - The key that holds the object, '' if there is none.
 */
function isReservedKey(key: string, parent: string): boolean {
  const name = key.toLowerCase();
  return name === '__proto__' ||
    name.startsWith('$serde_json::private::') ||
    (name === 'prototype' && parent.toLowerCase() === 'constructor');
}

/**
 * True when a key of any object is reserved, however it is written
 * (`"\u005f_proto__"` is `"__proto__"`). Reads the text and not the parsed
 * object, so that a key inside an overwritten value counts as well.
 *
 * @param json - Valid JSON. The caller checks it.
 */
export function hasReservedKeyInJson(json: string): boolean {
  const parents: string[] = [];
  let key = '';
  let previous = '';
  for (const token of jsonTokens(json)) {
    if (token === ':') {
      key = JSON.parse(previous) as string;
      if (isReservedKey(key, parents[parents.length - 1])) {
        return true;
      }
    } else if (token === '{' || token === '[') {
      parents.push(key);
      key = '';
    } else if (token === '}' || token === ']') {
      parents.pop();
    } else if (token === ',') {
      key = '';
    }
    previous = token;
  }
  return false;
}

/** The same for a decoded value: plain objects, Maps and arrays, nested in any way. */
export function hasReservedKeyInValue(value: unknown): boolean {
  const open: { value: unknown; key: string }[] = [{ value, key: '' }];
  for (let next = open.pop(); next; next = open.pop()) {
    const { value: current, key: parent } = next;
    if (typeof current !== 'object' || current === null || ArrayBuffer.isView(current)) {
      continue;
    }
    if (Array.isArray(current)) {
      for (const item of current) {
        if (typeof item === 'object' && item !== null) {
          open.push({ value: item, key: '' });
        }
      }
      continue;
    }
    for (const [key, item] of current instanceof Map ? current : Object.entries(current)) {
      // A Map can have keys of any kind, only text is compared
      const name = typeof key === 'string' ? key : '';
      if (isReservedKey(name, parent)) {
        return true;
      }
      open.push({ value: item, key: name });
    }
  }
  return false;
}

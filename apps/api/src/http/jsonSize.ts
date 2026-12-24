const QUOTE = 34;
const COMMA = 44;
const OPEN_LIST = 91;
const BACKSLASH = 92;
const OPEN_OBJECT = 123;

/**
 * Dice se un JSON ha più elementi di così, contando aperture e virgole fuori
 * dai testi e senza costruire nulla: in memoria pesano gli elementi, non i byte.
 */
export function hasMoreValuesThan(body: Buffer, limit: number): boolean {
  let values = 0;
  let inText = false;
  for (let index = 0; index < body.length; index += 1) {
    const byte = body[index];
    if (inText) {
      if (byte === BACKSLASH) index += 1;
      else if (byte === QUOTE) inText = false;
    } else if (byte === QUOTE) inText = true;
    else if (byte === COMMA || byte === OPEN_LIST || byte === OPEN_OBJECT) {
      values += 1;
      if (values > limit) return true;
    }
  }
  return false;
}

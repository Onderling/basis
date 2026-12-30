/**
 * The web's profile-picture resolver: a SEALED picture ref → an object URL of its sealed inline thumbnail (avatar-sized;
 * no gate, no fetch: the thumb ships in the manifest line), through the circle's content opener.
 * Undefined when there is no opener; null when there is no thumb or unsealing fails (the card then leaves an empty
 * <img>, never plaintext).
 */
import { openThumbnail } from '@onderling/blob-gateway';
import { pictureBlobType } from '../v2/mediaType.js';

/**
 * @param {Function} opener                the circle's content opener
 * @param {{ open?: typeof openThumbnail }} [seams]  `open` for tests
 * @returns {((ref: object) => string|null) | undefined}
 */
export function makeCirclePictureResolver(opener, { open = openThumbnail } = {}) {
  if (typeof opener !== 'function') return undefined;
  return (ref) => {
    try {
      const bytes = open({ line: ref, opener });
      if (!bytes) return null;
      // the type from the bytes, never the sender's `enc.mime`: a blob URL is this page's origin
      return URL.createObjectURL(new Blob([bytes], { type: pictureBlobType(bytes) }));
    } catch { return null; }
  };
}

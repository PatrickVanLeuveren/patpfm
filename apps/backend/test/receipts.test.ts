/** A photo of a receipt, as pure logic: what is taken as a picture. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asAddress, pictureType, readPicture, ReceiptError, RECEIPT_MAX_BYTES } from '../src/receipts.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);
const refused = (address: string, message: RegExp) =>
  assert.throws(
    () => readPicture(address),
    (e: unknown) => e instanceof ReceiptError && message.test(e.message),
  );

test('a picture is recognised by its first bytes', () => {
  assert.equal(pictureType(JPEG), 'image/jpeg');
  assert.equal(pictureType(PNG), 'image/png');
  assert.equal(pictureType(WEBP), 'image/webp');
  assert.equal(pictureType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(pictureType(Buffer.from('%PDF-1.7')), null);
});

test('the type kept is what the bytes are, not what the sender calls them', () => {
  const p = readPicture(asAddress('image/png', JPEG));
  assert.equal(p.type, 'image/jpeg');
  assert.deepEqual(p.bytes, JPEG);
});

test('what is no picture, or too large, is refused', () => {
  refused(asAddress('image/svg+xml', Buffer.from('<svg onload="alert(1)"/>')), /not a photo/);
  refused(asAddress('image/jpeg', Buffer.from('<html><script>1</script></html>')), /not a photo/);
  refused('data:text/html;base64,PGI+', /as a picture/);
  refused('https://example.com/receipt.jpg', /as a picture/);
  refused('data:image/jpeg;base64,not base64!', /as a picture/);
  const large = Buffer.concat([JPEG, Buffer.alloc(RECEIPT_MAX_BYTES)]);
  refused(asAddress('image/jpeg', large), /too large/);
  assert.equal(
    readPicture(asAddress('image/jpeg', large.subarray(0, RECEIPT_MAX_BYTES))).bytes.length,
    RECEIPT_MAX_BYTES,
  );
});

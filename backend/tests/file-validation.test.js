import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateAttachment, MAX_FILE_BYTES } from '../src/services/fileStorage.js';

test('GAP07 accepts valid UTF-8 text, rejects empty, oversized, dangerous name or mismatched type', () => {
  assert.equal(validateAttachment('note.txt', Buffer.from('hello')).mimeType, 'text/plain');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMBAAZX2ioAAAAASUVORK5CYII=', 'base64');
  assert.equal(validateAttachment('image.png', png).mimeType, 'image/png');
  assert.throws(() => validateAttachment('../note.txt', Buffer.from('hello')), { status: 400 });
  assert.throws(() => validateAttachment('empty.txt', Buffer.alloc(0)), { status: 400 });
  assert.throws(() => validateAttachment('large.txt', Buffer.alloc(MAX_FILE_BYTES + 1)), { status: 413 });
  assert.throws(() => validateAttachment('fake.png', Buffer.from('hello')), { status: 415 });
  assert.throws(() => validateAttachment('bad.txt', Buffer.from([0xff, 0x00])), { status: 415 });
  assert.throws(() => validateAttachment('program.exe', Buffer.from('hello')), { status: 415 });
});

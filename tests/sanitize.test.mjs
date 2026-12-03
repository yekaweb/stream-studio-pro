import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  sanitizeFilename,
  sanitizeFolderPath,
  isSafeHttpUrl,
  isSafeDownloadUrl
} from '../src/shared/sanitize.js';

test('escapeHtml neutralizes XSS characters', () => {
  assert.equal(escapeHtml('<script>"alert(\'1\')&"</script>'), '&lt;script&gt;&quot;alert(&#39;1&#39;)&amp;&quot;&lt;/script&gt;');
});

test('sanitizeFilename strips traversal and OS reserved characters', () => {
  assert.equal(sanitizeFilename('../../evil:file*name?.mp4'), 'evil_file_name_.mp4');
  assert.equal(sanitizeFilename('   ', 'Fallback'), 'Fallback');
  assert.equal(sanitizeFilename('a'.repeat(100), 'x', 20).length, 20);
});

test('sanitizeFolderPath blocks path traversal and normalizes slashes', () => {
  assert.equal(sanitizeFolderPath('../../../Windows/System32'), 'Windows/System32');
  assert.equal(sanitizeFolderPath('StreamStudio_Media\\alice\\..\\bob'), 'StreamStudio_Media/alice/bob');
  assert.equal(sanitizeFolderPath('../..', 'SafeDefault'), 'SafeDefault');
});

test('isSafeHttpUrl allows only http/https and rejects javascript/file/data', () => {
  assert.equal(isSafeHttpUrl('https://web.whatsapp.com/'), true);
  assert.equal(isSafeHttpUrl('http://localhost:3000'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>'), false);
  assert.equal(isSafeHttpUrl('file:///C:/Windows/win.ini'), false);
  assert.equal(isSafeHttpUrl(''), false);
});

test('isSafeDownloadUrl allows https and blob only', () => {
  assert.equal(isSafeDownloadUrl('https://cdn.example.com/v.mp4'), true);
  assert.equal(isSafeDownloadUrl('blob:https://example.com/1234-5678'), true);
  assert.equal(isSafeDownloadUrl('http://insecure.example.com/v.mp4'), false);
  assert.equal(isSafeDownloadUrl('javascript:void(0)'), false);
});

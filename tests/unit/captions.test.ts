import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCaptions, writeCaptions } from '../../src/features/video-editor/captions'

test('subtitle import respects cue bounds and capacity, and timed text round-trips to SRT', () => {
  const result = readCaptions('\ufeffWEBVTT\r\n\r\nNOTE ignore me\r\n\r\n00:01.500 --> 00:04.010 align:start\r\n<b>Hi</b> &amp; bye\r\n\r\n00:05.000 --> 00:06.000\r\nLater', 3, 30)
  assert.deepEqual(result, { captions: [{ text: 'Hi & bye', start: 1.5, end: 3 }], omitted: 1 })
  assert.equal(writeCaptions(result.captions, 3), '1\n00:00:01,500 --> 00:00:03,000\nHi & bye\n')
  assert.deepEqual(readCaptions(writeCaptions(result.captions, 3), 3, 30).captions, result.captions)
  assert.equal(readCaptions(writeCaptions(result.captions, 3), 3, 0).omitted, 1)
})

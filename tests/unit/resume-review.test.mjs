import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createOpenAIResumeReview } from '../../billing/resume-ai.mjs'
import { createBillingServer } from '../../billing/server.mjs'

const input = { resume: 'Experience\nBuilt a workshop booking site and trained volunteers to use the application.', target: 'Web Developer' }
const suggestions = [{ area: 'Experience', recommendation: 'Describe the specific changes you made to the booking process.' }]

test('resume AI sends bounded data to the Responses API with structured outputs and store disabled', async () => {
  const fetcher = async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(request.redirect, 'error')
    const body = JSON.parse(request.body)
    assert.equal(body.store, false)
    assert.equal(body.text.format.strict, true)
    assert.deepEqual(JSON.parse(body.input), input)
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [
      { type: 'output_text', text: JSON.stringify({ suggestions }) },
    ] }] })
  }
  const review = createOpenAIResumeReview({ apiKey: 'example-key', model: 'example-model', fetcher })
  assert.deepEqual(await review(input), suggestions)
})

test('resume AI requires a paid account and enforces its request limit', async (context) => {
  const price = 'price_test12345'
  let paid = false
  let reviews = 0
  const server = createBillingServer({
    stripe: async (endpoint) => {
      if (endpoint === 'customers') return { id: 'cus_test12345' }
      return { data: paid ? [{ status: 'active', items: { data: [{ price: { id: price } }] } }] : [] }
    },
    price, signingKey: randomBytes(32).toString('base64url'), publicOrigin: 'https://billing.example.test',
    resumeReview: async (value) => { assert.deepEqual(value, input); reviews++; return suggestions },
  })
  context.after(() => { server.closeAllConnections(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const root = 'http://127.0.0.1:' + server.address().port + '/v1/'
  const account = await fetch(root + 'account', { method: 'POST', headers: { 'X-OmniTool-Attempt': randomUUID() } })
  const { key } = await account.json()
  const request = (credential, value = input) => fetch(root + 'resume/review', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential },
    body: JSON.stringify(value),
  })
  assert.equal((await request('invalid')).status, 401)
  assert.equal((await request(key)).status, 403)
  assert.equal(reviews, 0)
  paid = true
  assert.equal((await request(key, { resume: 'short', target: '' })).status, 400)
  for (let index = 0; index < 8; index++) assert.deepEqual(await (await request(key)).json(), { suggestions })
  assert.equal((await request(key)).status, 429)
  assert.equal(reviews, 8)
})

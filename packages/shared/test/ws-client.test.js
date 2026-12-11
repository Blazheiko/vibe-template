import { test } from 'node:test'
import assert from 'node:assert/strict'

import { classifyWsMessage, isWsBroadcast } from '../dist/ws-client/index.js'

// feat-075 (I): the client side of the WS protocol, in one place.

test('an API response is recognised by its pending request, under any prefix', () => {
    assert.equal(classifyWsMessage('api/user/me', true), 'api')
    assert.equal(classifyWsMessage('v1/user/me', true), 'api')
    assert.equal(classifyWsMessage('api/user/me', false), 'unknown')
})

test('service and broadcast events are kept apart from API responses', () => {
    assert.equal(classifyWsMessage('service:error', true), 'service-error')
    assert.equal(classifyWsMessage('service:error', false), 'service-error')
    assert.equal(classifyWsMessage('service:pong', false), 'service')
    assert.equal(classifyWsMessage('service:pong', true), 'service')
    assert.equal(classifyWsMessage('broadcast:admin_user_online_remove', false), 'broadcast')
    assert.equal(classifyWsMessage('broadcast:x', true), 'broadcast')
})

test('the module carries no dependency, so the browser can import it', async () => {
    const { readFileSync } = await import('node:fs')
    for (const file of ['index.js', 'envelope.js']) {
        const source = readFileSync(new URL(`../dist/ws-client/${file}`, import.meta.url), 'utf8')
        assert.doesNotMatch(source, /^import /m, file)
    }
})

test('isWsBroadcast tells a broadcast from a reply envelope (feat-184)', () => {
    assert.equal(isWsBroadcast({ event: 'broadcast:chat_message', status: 200, payload: {} }), true)
    const reply = { event: 'api/support/support_chat', id: 'r1', status: '200', timestamp: 1 }
    assert.equal(isWsBroadcast({ ...reply, data: {}, error: null }), false)
    assert.equal(
        isWsBroadcast({
            event: 'service:connection_established',
            status: '200',
            timestamp: 1,
            data: null,
            error: null,
        }),
        false,
    )
})

/*
 * 上报鉴权测试: 缝放在 HttpClient 边界, 认证管理器与心跳引擎用真实实现,
 * 只伪造 HTTP 客户端与配置管理器. 断言的都是外部行为: 发没发请求, 队列清没清.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AuthManagerImpl, HeartbeatEngineImpl } from '../dist/index.mjs'

/* 占位凭证不是真实密钥, 刻意不做成 waka_ 加 UUID 的形态, 避免触发密钥扫描 */
const API_KEY = 'test-api-key'
const OAUTH_TOKEN = 'test-oauth-token'
const HEARTBEATS_PREFIX = '/users/current/heartbeats'
const notAuthenticated = (error) => error.name === 'NotAuthenticatedError'

function memoryConfig(stored) {
  let current = stored
  return {
    load: async () => current,
    save: async (next) => {
      current = next
      return next
    },
    refresh: async () => null,
    isReadOnly: () => false,
    isUnreadable: () => false,
  }
}

function slot(secret, type) {
  return { secret, type, updatedAt: 1 }
}

function recordingHttp() {
  const requests = []
  return {
    requests,
    request: async (path, options) => {
      requests.push({ path, options })
      return undefined
    },
  }
}

function setup({ stored, env }) {
  const http = recordingHttp()
  const auth = new AuthManagerImpl(http, memoryConfig(stored))
  const engine = new HeartbeatEngineImpl(http, () => auth.getWriteAuthHeader(), {
    enabled: true,
    includeTokens: true,
    includePrompts: true,
  })
  const previous = { write: process.env.WAKATIME_API_KEY, read: process.env.WAKATIME_OAUTH_TOKEN }
  for (const key of ['write', 'read']) {
    if (env?.[key] === undefined) delete process.env[key === 'write' ? 'WAKATIME_API_KEY' : 'WAKATIME_OAUTH_TOKEN']
    else process.env[key === 'write' ? 'WAKATIME_API_KEY' : 'WAKATIME_OAUTH_TOKEN'] = env[key]
  }
  const restore = () => {
    for (const key of ['write', 'read']) {
      const name = key === 'write' ? 'WAKATIME_API_KEY' : 'WAKATIME_OAUTH_TOKEN'
      if (previous[key] === undefined) delete process.env[name]
      else process.env[name] = previous[key]
    }
  }
  const enqueue = () => {
    for (const time of [1700000000, 1700000060]) {
      engine.enqueue({ entity: 'app', type: 'app', time, project: 'demo' })
    }
  }
  return { http, auth, engine, restore, enqueue }
}

test('只有写入槽 API Key 时心跳照常推送', async () => {
  const { http, engine, enqueue } = setup({
    stored: { version: 4, settings: {}, writeCredential: slot(API_KEY, 'api_key'), writeCredentialUpdatedAt: 1 },
  })
  enqueue()
  assert.equal(await engine.push(), true)
  assert.equal(http.requests.length, 2)
  for (const { path, options } of http.requests) {
    assert.ok(path.startsWith(HEARTBEATS_PREFIX))
    assert.equal(options.auth.scheme, 'Basic')
  }
  assert.equal(engine.transmissionStatus().queued, 0)
})

test('写入槽为空时不发请求, 心跳留在队列', async () => {
  const { http, engine, enqueue } = setup({
    stored: { version: 4, settings: {}, readCredential: slot(OAUTH_TOKEN, 'oauth'), readCredentialUpdatedAt: 1 },
  })
  enqueue()
  await engine.push()
  assert.equal(http.requests.length, 0)
  assert.equal(engine.transmissionStatus().queued, 2)
})

test('仅环境变量提供 API Key 时同样推送', async () => {
  const { http, engine, restore, enqueue } = setup({ stored: null, env: { write: API_KEY } })
  try {
    enqueue()
    assert.equal(await engine.push(), true)
    assert.equal(http.requests.length, 2)
    assert.equal(engine.transmissionStatus().queued, 0)
  } finally {
    restore()
  }
})

test('两槽确认是不同账号时拒绝写入, 队列保留', async () => {
  const { http, engine, auth, enqueue } = setup({
    stored: {
      version: 4,
      settings: {},
      writeCredential: slot(API_KEY, 'api_key'),
      writeCredentialUpdatedAt: 1,
      readCredential: slot(OAUTH_TOKEN, 'oauth'),
      readCredentialUpdatedAt: 1,
      sameAccount: { verdict: 'different', writeUpdatedAt: 1, readUpdatedAt: 1, checkedAt: 1 },
    },
  })
  enqueue()
  await engine.push()
  assert.equal(http.requests.length, 0)
  assert.equal(engine.transmissionStatus().queued, 2)
  await assert.rejects(() => auth.getWriteAuthHeader(), notAuthenticated)
})

test('状态接口在仅写入槽齐备时报凭证可用', async () => {
  const { auth } = setup({
    stored: { version: 4, settings: {}, writeCredential: slot(API_KEY, 'api_key'), writeCredentialUpdatedAt: 1 },
  })
  const status = await auth.getStatus({ resolveAccount: false })
  assert.equal(status.configured, true)
  assert.equal(status.read.configured, false)
})

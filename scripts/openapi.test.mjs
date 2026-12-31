import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const api = parse(readFileSync('packages/contracts/openapi.yaml', 'utf8'))
const { schemas, parameters, securitySchemes, responses } = api.components

test('delivery notification is documented',()=>assert.ok(schemas.NoticePage.properties.items.items.properties.topic.enum.includes("delivered")))

test('version and operation catalog', () => {
  assert.equal(api.openapi, '3.1.0')
  assert.equal(api.servers[0].url, '/api/v1')
  const ids = Object.values(api.paths).flatMap(path => Object.values(path).map(op => op.operationId))
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ['createSession', 'loginStaff', 'loginCustomer', 'registerCustomer', 'changeCustomerPassword', 'getCustomerProfile', 'saveCustomerProfile', 'clearCustomerProfile', 'resumeGuest', 'createLink', 'revokeLinks',
    'logoutGuest', 'logoutStaff', 'uploadModel', 'listModels', 'confirmModel', 'createQuote', 'acceptQuote',
    'deliveryOptions', 'selectDelivery', 'checkout', 'getOrder', 'cancelOrder', 'paymentWebhook', 'refundPayment', 'reconcilePayment',
    'reserve', 'createJob', 'recordAttempt', 'checkQuality', 'createShipment', 'setTracking',
    'dashboard', 'catalog', 'inspectQuote', 'sandboxPay', 'confirmSandbox', 'delayOrder']) {
    assert.ok(ids.includes(id), id)
  }
})

for (const [path, route] of Object.entries(api.paths)) {
  for (const [method, op] of Object.entries(route)) {
    test(method + ' ' + path, () => {
      const scheme = path.startsWith('/operator/') ? 'Staff' :
        path === '/payments/webhook' ? 'Signature' : 'Guest'
      const isPublic = ['createSession', 'loginStaff', 'loginCustomer', 'resumeGuest', 'confirmSandbox', 'paymentPage', 'requestRecovery', 'resetPassword', 'listProviders', 'beginLogin', 'exchangeLogin'].includes(op.operationId)
      assert.deepEqual(op.security, isPublic ? [] : [{ [scheme]: [] }])
      const errors = [400, 500]
      if (op.security.length) errors.push(401)
      if (['Guest','Staff'].includes(scheme) && op.security.length) errors.push(403)
      if (method === 'post') {
        assert.ok(op.parameters.some(p => p.$ref === '#/components/parameters/IdempotencyKey'))
        errors.push(409)
      }
      for (const code of errors) assert.equal(op.responses[code]?.$ref, '#/components/responses/Problem')
    })
  }
}

test('required headers, problem details and webhook replay', () => {
  assert.equal(parameters.IdempotencyKey.name, 'Idempotency-Key')
  assert.equal(parameters.IdempotencyKey.in, 'header')
  assert.equal(parameters.IdempotencyKey.required, true)
  assert.equal(responses.Problem.content['application/problem+json'].schema.$ref, '#/components/schemas/Problem')
  assert.ok(schemas.Problem.required.includes('code'))
  assert.equal(securitySchemes.Signature.in, 'header')
  assert.equal(securitySchemes.Signature.name, 'X-Signature')
  assert.ok(schemas.PaymentEvent.required.includes('eventId'))
  const webhook = api.paths['/payments/webhook'].post
  assert.equal(webhook.requestBody.content['application/json'].schema.$ref, '#/components/schemas/PaymentEvent')
  assert.match(webhook.description, /duplicate eventId/i)
})

test('money, rates and state values match Go', () => {
  assert.equal(schemas.Money.type, 'integer')
  assert.equal(schemas.Money.format, 'int64')
  assert.equal(schemas.Currency.pattern, '^[A-Z]{3}$')
  assert.equal(schemas.BasisPoints.type, 'integer')
  for (const field of ['partyPrice', 'delivery', 'grandTotal']) {
    assert.equal(schemas.Total.properties[field].$ref, '#/components/schemas/Money')
  }
  const go = readFileSync('apps/api/internal/domain/state.go', 'utf8')
  const states = {}
  for (const [, kind, value] of go.matchAll(/^\s*(Model|Quote|Order|Payment|Refund|Job|Attempt|Shipment|Reservation)\w+\s+State\s*=\s*"([^"]+)"/gm)) {
    (states[kind] ??= []).push(value)
  }
  assert.equal(Object.keys(states).length, 9)
  for (const [kind, values] of Object.entries(states)) {
    assert.deepEqual(schemas[kind + 'State'].enum.toSorted(), values.toSorted())
  }
})

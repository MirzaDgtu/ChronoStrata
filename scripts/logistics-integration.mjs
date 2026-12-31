import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'

const env = { ...process.env, LOGISTICS_DB_PASSWORD: randomBytes(16).toString('hex') }
env.LOGISTICS_TOKEN = randomBytes(32).toString('hex')
env.DELIVERY_MODE = 'legacy'
env.LOGISTICS_SANDBOX = '1'
env.LOGISTICS_SPLIT = '1'
const project = 'cs-log-' + randomBytes(4).toString('hex')
for (const key of ['POSTGRES_PORT', 'LOGISTICS_DB_PORT', 'LOGISTICS_PORT', 'KAFKA_PORT']) {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  env[key] = String(server.address().port)
  await new Promise(resolve => server.close(resolve))
}
const run = (file, ...args) => execFileSync(file, args, { env, stdio: 'inherit' })
env.DRILL_SUBNET = '10.' + randomBytes(1)[0] + '.' + randomBytes(1)[0] + '.0/28'
const compose = (...args) => run('docker', 'compose', '-f', 'docker-compose.yml', '-f', 'scripts/test-network.yml', '-p', project, '--profile', 'logistics', ...args)
env.TEST_LOGISTICS_DATABASE_URL = 'postgres://logistics:' + env.LOGISTICS_DB_PASSWORD + '@127.0.0.1:' + env.LOGISTICS_DB_PORT + '/logistics?sslmode=disable'
env.TEST_API_AS_LOGISTICS = env.TEST_LOGISTICS_DATABASE_URL.replace(env.LOGISTICS_DB_PORT + '/logistics', env.POSTGRES_PORT + '/chronostrata')
env.TEST_DATABASE_URL = 'postgres://chronostrata:chronostrata@127.0.0.1:' + env.POSTGRES_PORT + '/chronostrata?sslmode=disable'
env.KAFKA_BROKERS = '127.0.0.1:' + env.KAFKA_PORT
env.LOGISTICS_TARGET = '127.0.0.1:' + env.LOGISTICS_PORT
env.DATABASE_URL = env.TEST_DATABASE_URL
try {
  compose('build', 'logistics-migrate')
  compose('up', '-d', '--wait', 'postgres', 'logistics-api', 'logistics-worker')
  compose('stop','logistics-worker')
  compose('restart', 'logistics-db')
  compose('up', '-d', '--wait', 'logistics-db')
  run('go', '-C', 'apps/api', 'run', './cmd/migrate')
  run('go', '-C', 'apps/logistics', 'test', '-v', '-count=1', './...')
  compose('restart', 'kafka')
  compose('up', '-d', '--wait', 'kafka')
  run('go', '-C', 'apps/api', 'test', '-v', '-count=1', './internal/logisticsbus','./internal/logistics')
  compose('up','-d','--wait','logistics-worker')
  run('go','-C','apps/api','test','-v','-count=1','./internal/access','-run','TestSplitReplacement|TestPickupHandover|TestOrderLifecycle|TestDeliverySelection|TestLatePaymentAfterExpiry')
} finally {
  compose('stop')
}

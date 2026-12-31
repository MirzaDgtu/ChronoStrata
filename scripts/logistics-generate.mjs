import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
const cwd = 'packages/logistics-proto'
for (const [tool, version] of [['protoc','32.0'],['protoc-gen-go','v1.36.9'],['protoc-gen-go-grpc','1.5.1']]) {
  if (execFileSync(tool,['--version'],{encoding:'utf8'}).trim().split(' ').at(-1) !== version)
    throw Error('Expected '+tool+' '+version)
}
mkdirSync(cwd+'/gen',{recursive:true})
execFileSync('protoc',['--go_out=paths=source_relative:gen','--go-grpc_out=paths=source_relative:gen',
  'logistics/v1/service.proto','logistics/v1/events.proto'],{cwd,stdio:'inherit'})

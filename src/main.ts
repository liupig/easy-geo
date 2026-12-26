import { homedir } from 'node:os'
import { join } from 'node:path'
import { server } from './server.ts'
const port = 17321
const service = server(join(homedir(), '.easy-geo'), port)
try {
  const url = await service.app.listen({ host: '127.0.0.1', port })
  service.start()
  console.log('Easy GEO 运行于 ' + url)
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => void service.app.close())
} catch (error) {
  await service.app.close()
  throw error
}

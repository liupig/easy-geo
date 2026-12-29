import { useState } from 'react'
import { Copy } from 'lucide-react'
import { useData } from './workspace/ui.tsx'

function Snippet({ value, label }: { value: string; label: string }) {
  const [status, set] = useState('')
  return (
    <div className="integration-snippet">
      <pre>{value}</pre>
      <button
        className="link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            set('已复制')
          } catch {
            set('请手动复制')
          }
          setTimeout(() => set(''), 1800)
        }}
      >
        <Copy size={14} />
        {status || label}
      </button>
    </div>
  )
}
export function Integration() {
  const { data, error } = useData<{ node: string; skill: string; script: string } | null>(
    'integration',
    null,
  )
  const [root, change] = useState('')
  if (!data) return error || <p>正在读取本机路径…</p>
  const dir = root.trim()
  const valid = /^(?:[a-zA-Z]:[\\/]|\/(?!\/))/.test(dir)
  const config = { mcpServers: { 'easy-geo': { command: data.node, args: [data.script, 'mcp', dir] } } }
  return (
    <>
      <p>让编辑器把成品交给本机服务。登录和验证码在平台窗口完成，上传文件后仍需单独提交。</p>
      <h3>Skill</h3>
      <p>
        将下面的目录完整复制到编辑器的技能目录，加载后调用 <b>$easy-geo</b>。
      </p>
      <Snippet value={data.skill} label="复制技能路径" />
      <h3>MCP · 标准输入输出</h3>
      <label>
        允许读写的成品目录
        <input
          type="text"
          placeholder="填写本机文件夹的绝对路径"
          value={root}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {valid ? (
        <Snippet label="复制 MCP 配置" value={JSON.stringify(config, null, 2)} />
      ) : (
        <small>选好文件夹后即可复制配置。</small>
      )}
      <p>
        百度网盘工具可上传此目录内的文件或整个文件夹，也能把网盘文件下载到这里。请只指定需要传输的目录。
      </p>
      <h3>命令行</h3>
      <Snippet
        label="复制查询命令"
        value={'node ' + JSON.stringify(data.script.replaceAll('\\', '/')) + ' platforms video'}
      />
      <small>以上接入方式自动读取本机令牌，无需将令牌填入对话或配置文件。</small>
    </>
  )
}

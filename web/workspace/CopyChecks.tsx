export function CopyChecks({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <div className="ws-alert">
      <b>请核对改稿中新增的数字和链接（{items.length} 项）</b>
      {items.map((v) => (
        <div key={v}>{v}</div>
      ))}
    </div>
  )
}

// Match the short-title field only. Descriptions and tags have different rules.
export function channelsTitleIssue(title: string) {
  const invalid = title.match(/[^\p{L}\p{N} 《》“”":：+?？%℃]/u)?.[0]
  if (!invalid) return
  const symbol = /[\p{C}\s]/u.test(invalid) ? '特殊空白或控制字符' : '「' + invalid + '」'
  return '微信视频号短标题不支持' + symbol + '，请删除或改用空格'
}

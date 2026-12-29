// The Toutiao editor ignores spaces, counts ASCII as half a character,
// and rounds up once for the entire title.
export function toutiaoTitleLength(title: string) {
  return Math.ceil(title.replace(/\s/g, '').replace(/[^\x00-\x7f]/g, 'xx').length / 2)
}

export const toutiaoTitleHint = '2～30 字，空格不计，英文和数字按半字计，合计向上取整'

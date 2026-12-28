import { overseas, requiredChoice, disclosure } from './definition.ts'
const categories: Record<string, string> = {
  电影与动画: '1',
  汽车: '2',
  音乐: '10',
  宠物与动物: '15',
  体育: '17',
  旅行与活动: '19',
  游戏: '20',
  人物与博客: '22',
  喜剧: '23',
  娱乐: '24',
  新闻与政治: '25',
  技巧与风尚: '26',
  教育: '27',
  科学与技术: '28',
  公益与行动: '29',
}
const privacy: Record<string, string> = { 公开: 'public', 不公开列出: 'unlisted', 私享: 'private' }
export const youtube = overseas(
  'youtube',
  'YouTube',
  'video',
  {
    post: { style: 'YouTube 社区文字帖，开头直接说清主题，结尾适合邀请观众参与。', textLimit: 5000 },
    photo: {
      style: 'YouTube 社区图片帖，结合图片描述重点并保留配图顺序。',
      textLimit: 5000,
      photoLimit: 10,
    },
    video: {
      style: '用可搜索的标题说明看点，简介首段概括内容，不编造时间戳。标题和简介不含尖括号。',
      textLimit: 5000,
      separateTitle: true,
      forbidAngles: true,
      extra: [
        requiredChoice('youtubeType', 'YouTube 视频类型', ['Shorts', '普通视频']),
        requiredChoice('youtubeCategory', 'YouTube 分类', Object.keys(categories)),
        requiredChoice('youtubePrivacy', 'YouTube 可见范围', Object.keys(privacy)),
        requiredChoice('youtubeAudience', 'YouTube 受众', ['面向儿童', '不面向儿童']),
        disclosure('youtubeAI', 'YouTube'),
      ],
      unmanaged: ['自定义缩略图', '播放列表', '字幕'],
    },
  },
  (d) => ({
    youtube: {
      title: d.title,
      type: d.youtubeType === 'Shorts' ? 'short' : 'regularVideo',
      categoryId: categories[d.youtubeCategory!],
      privacy: privacy[d.youtubePrivacy!],
      madeForKids: d.youtubeAudience === '面向儿童',
      isAiGenerated: d.youtubeAI === '含 AI 生成内容',
    },
  }),
)

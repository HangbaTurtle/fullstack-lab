import { choice } from './schema.js';

export function question(id, type, prompt = '', options, required = true, hint = '') {
  const q = { id, type, prompt, required, hint };
  if (choice(type)) q.options = options ?? ['选项一','选项二'];
  return q;
}
const product = [
  question('q1','rating','你对新版本的整体体验满意吗？'),
  question('q2','multi','你最常使用哪些功能？',['项目看板','文档协作','消息中心','数据报表','搜索'],true,'可选择多项'),
  question('q3','nps','你有多大可能将我们的产品推荐给朋友？'),
  question('q4','single','你通常在哪里使用这款产品？',['办公室','家里','通勤路上','其他']),
  question('q5','text','如果只能改进一件事，你希望是什么？',null,false)
];
export const templates = [
  { title:'', description:'', palette:'iris', thanks:'谢谢你的回答！',questions:[question('q1','single')] },
  { title:'产品体验追踪', description:'我们想了解你使用新版本的真实感受。只需一分钟，就能帮助我们确定接下来的改进方向。',
    palette:'iris',thanks:'收到你的建议了，我们会认真阅读每一条反馈。',questions:product },
  { title:'街角咖啡 · 风味偏好', description:'下个月的手冲菜单，想听听你的意见。', palette:'peach', thanks:'感谢参与，期待下次见面！',
    questions:[
      question('q1','single','你平常最常点哪一款？',['美式','拿铁','手冲','冷萃','其他']),
      question('q2','multi','你偏爱哪些风味？',['坚果可可','柑橘果香','花香','焦糖奶油','酒香']),
      question('q3','rating','你觉得店里的氛围怎么样？'),
      question('q4','text','有没有一款你希望我们上新的饮品？',null,false)
    ] },
  { title:'春季设计工作坊回访', description:'关于课程内容、讲师与节奏，你的感受会帮助我们调整下次工作坊。',
    palette:'tide',thanks:'感谢你的时间，希望在下次活动见到你。', questions:[
      question('q1','rating','本次课程对你有多大帮助？'),
      question('q2','single','你对课程节奏的评价是？',['偏快','刚刚好','偏慢']),
      question('q3','multi','你希望再深入了解哪些内容？',['用户访谈','信息架构','交互设计','可用性测试']),
      question('q4','text','你会把哪项收获带回工作中？',null,false)
    ] },
  { title:'城市漫步活动报名', description:'一起走过熟悉的街巷，看看城市的另一面。',palette:'cobalt',thanks:'报名完成，周末见！',
    questions:[
      question('q1','text','希望我们怎么称呼你？'),
      question('q2','single','更喜欢哪个时间出发？',['周六上午','周六下午','周日上午']),
      question('q3','multi','你感兴趣的主题有哪些？',['老建筑','小店探访','街头摄影','植物观察']),
      question('q4','text','还有什么想告诉我们的？',null,false)
    ] },
  { title:'独立书店读者调研',description:'下次来书店，你希望在哪个书架前多停留几分钟？',palette:'wheat',thanks:'谢谢你的反馈，愿你常遇见好书。',
    questions:[
      question('q1','single','你每月大约会读几本书？',['不到一本','1 至 3 本','4 至 6 本','7 本或更多']),
      question('q2','multi','你最喜欢哪些类型？',['小说','艺术设计','自然科学','历史人文','漫画']),
      question('q3','nps','你愿意向朋友推荐我们吗？'),
      question('q4','text','推荐一本你希望在店里见到的书。',null,false)
    ] },
  { title:'团队协作健康度',description:'帮助我们发现远程协作中的阻力，回答时请避免涉及个人隐私。',palette:'plum',thanks:'谢谢你的坦诚。',
    questions:[
      question('q1','rating','你对当前团队沟通方式满意吗？'),
      question('q2','multi','协作中最需要改善的环节是？',['任务分工','进度同步','会议安排','工具使用']),
      question('q3','text','如果可以减少一件重复工作，会是什么？',null,false)
    ] },
  { title:'交付回访 · 低分追问',description:'请为本次交付评分，帮助我们改进服务。',palette:'tide',thanks:'谢谢你的反馈！',questions:[
      question('q1','rating','你对本次交付满意吗？'),
      {...question('q2','text','哪一点最需要改进？',null,false),showIf:{source:'q1',below:3}},
      question('q3','nps','你有多大可能向朋友推荐这项服务？')
    ] }
];

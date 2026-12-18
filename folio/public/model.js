// The browser and the API share the same versioned, plain-text format.
export const FORMAT = 'folio/v1';
export const LIMIT = 256 * 1024;
export const MAX_CHARS = 24000;
export const MAX_SECTIONS = 15;
export const MAX_ITEMS = 20;
export const KINDS = {
  experience: ['工作经历', 'EXPERIENCE', '公司名称', '岗位'],
  education: ['教育背景', 'EDUCATION', '学校名称', '专业与学位'],
  project: ['项目经验', 'PROJECTS', '项目名称', '职责或技术栈'],
  skills: ['技能与工具', 'SKILLS', '类别', '熟练程度'],
  award: ['荣誉奖项', 'HONORS', '奖项名称', '颁发机构'],
  custom: ['自定义模块', '', '条目名称', '补充信息'],
};
export const THEMES = { grove: '森屿', pure: '留白', ink: '书卷' };
export const FONTS = { sans: '现代黑体', serif: '典雅宋体', system: '系统字体' };
export const PERSON = {name: 40, role: 80, email: 100, phone: 40, city: 50, website: 150, summary: 600};
export const ITEM = {headline: 120, side: 120, period: 60, detail: 4000};
export const DEFAULT_STYLE = Object.freeze({
  theme: 'grove', color: '#156755', font: 'sans', size: 14, line: 1.62, margin: 15, gap: 20,
});

export function newItem(headline = '', side = '', period = '', detail = '') {
  return { headline, side, period, detail };
}
export function newSection(kind = 'custom', items = [newItem()]) {
  return { kind, title: KINDS[kind][0], hidden: false, items };
}
export function blank(title = '未命名简历') {
  const identity = Object.fromEntries(Object.keys(PERSON).map(key => [key, '']));
  return {format: FORMAT, title, identity, style: {...DEFAULT_STYLE},
    sections: ['education', 'experience', 'project', 'skills'].map(kind => newSection(kind))};
}

export function sample() {
  return {
    ...blank('林知夏 · 产品设计师'),
    identity: {
      name: '林知夏', role: '产品设计师 / Product Designer',
      city: '杭州', email: 'zhixia@example.com', phone: '138 0000 0000', website: 'ux.example.com',
      summary: '专注于复杂工具与数据产品的体验设计。擅长把用户访谈转化为交互原型，用行为数据检验设计假设。希望和工程团队一起，做出让人愿意每天打开的产品。',
    },
    sections: [
      newSection('experience', [
        newItem('岸序科技', '产品设计师', '2023.07 — 至今',
          '负责数据工作台和报表工具的体验设计。跟访 18 位分析师，梳理高频任务，重构指标选择与筛选流程，将首张报表的平均创建用时从 12 分钟缩短至 7 分钟。\n联合前端建立 46 个基础组件与设计规范，覆盖 5 条业务线。'),
        newItem('游光创意工作室', '交互设计实习生', '2022.06 — 2022.12',
          '参与城市出行小程序改版，独立完成路线收藏和离线地图的交互方案。组织 3 轮可用性测试，路线保存成功率从 73% 提升到 91%。'),
      ]),
      newSection('project', [
        newItem('棱镜 · 数据可视化规范', '设计负责人', '2024.03 — 2024.10',
          '针对不同业务线图表含义不一致的问题，定义 12 类图表的使用场景、标注规则与无障碍配色。与工程师共同交付可预览的规范站点。'),
        newItem('拾页 · 阅读笔记', '独立设计与开发', '2023.01 — 2023.05',
          '围绕碎片化阅读场景，设计浏览器摘录插件。用原型验证跨设备整理流程，并通过首批 50 位试用者的反馈迭代卡片归档体验。'),
      ]),
      newSection('education', [
        newItem('南岭大学', '数字媒体艺术 · 本科', '2019.09 — 2023.06',
          '主修人机交互、信息可视化与前端开发。毕业设计获校级优秀作品奖。'),
      ]),
      newSection('skills', [
        newItem('设计与研究', '', '', 'Figma、原型设计、用户访谈、可用性测试、设计系统'),
        newItem('开发与分析', '', '', 'HTML / CSS、JavaScript、SQL、数据可视化'),
      ]),
    ],
  };
}

function check(condition, message = '简历格式不匹配，请导入 Folio 导出的 JSON') {
  if (!condition) throw new TypeError(message);
}
function shape(value, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
}
function plain(value, length, multiline = false) {
  check(typeof value === 'string' && value.length <= length, '有文字超过字段上限，请缩短后重试');
  check(!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value) && (multiline || !value.includes('\n')),
    '文字包含无效控制字符，请改用纯文本');
  check(value.isWellFormed(), '文字包含无效编码');
  return value.length;
}
function fields(obj, limits) {
  shape(obj, Object.keys(limits));
  return Object.entries(limits).reduce((total,[k,max]) =>
    total + plain(obj[k], max, k === 'detail' || k === 'summary'), 0);
}
function range(num, min, max, integral = true) {
  check(Number.isFinite(num) && (!integral || Number.isInteger(num)) && num >= min && num <= max, '排版参数超出范围');
}
/** Validate every key before persisting or rendering imported data. */
export function validate(doc) {
  shape(doc, ['format', 'title', 'identity', 'style', 'sections']);
  check(doc.format === FORMAT, '不支持该文件版本，请使用 Folio v1 的 JSON');
  let count = plain(doc.title, 80) + fields(doc.identity, PERSON);
  check(doc.title.trim(), '请为简历填写标题');
  const s = doc.style;
  shape(s, Object.keys(DEFAULT_STYLE));
  check(Object.hasOwn(THEMES,s.theme) && Object.hasOwn(FONTS,s.font) &&
    typeof s.theme === 'string' && typeof s.font === 'string' &&
    typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color), '未知模板、字体或颜色');
  range(s.size, 12, 18);
  range(s.line, 1.3, 2.1, false);
  range(s.margin, 10, 24);
  range(s.gap, 10, 36);
  check(Array.isArray(doc.sections) && doc.sections.length <= MAX_SECTIONS, '模块过多或格式不正确');
  for (const section of doc.sections) {
    shape(section, ['title','kind','hidden','items']);
    check(typeof section.kind === 'string' && Object.hasOwn(KINDS,section.kind) && typeof section.hidden === 'boolean');
    count += plain(section.title,40);
    check(Array.isArray(section.items) && section.items.length <= MAX_ITEMS, '单个模块最多 20 个条目');
    for (const item of section.items) count += fields(item, ITEM);
  }
  check(count <= MAX_CHARS, '文字总数超过 24,000，请精简部分内容');
  return count;
}

// Browser and server share the same pure validation rules. The server always runs them again.
export const TYPES = {
  single: '单选题', multi: '多选题', rating: '五星评分', nps: '推荐度', text: '简答题'
};
export const PALETTES = {
  iris: ['鸢尾紫', '#5941ce', '#e3dcff', '#a88bf8'],
  tide: ['湖水绿', '#067865', '#c1f2df', '#63d4b8'],
  peach: ['珊瑚橙', '#b13e27', '#ffdbcc', '#ff9276'],
  cobalt: ['钴蓝', '#245ac2', '#cce5ff', '#73abfa'],
  plum: ['莓果红', '#a32566', '#fed6e9', '#fb8fc7'],
  wheat: ['琥珀黄', '#94530d', '#ffeaa6', '#f1bc4f']
};
export const choice = type => type === 'single' || type === 'multi';
export const plain = obj => obj !== null && typeof obj === 'object' && !Array.isArray(obj);
export class AppError extends Error {
  constructor(message, status = 400, index = null) {
    super(message);
    this.status = status;
    this.index = index;
  }
}
export function requireValue(ok, message, status, index) {
  if (!ok) throw new AppError(message, status, index);
}
function field(value, max, name, required, index = -1) {
  requireValue(typeof value === 'string' && value.length <= max && !value.includes('\0'),
    `${name}最长 ${max} 个字符`, 400, index);
  const result = value.trim();
  requireValue(!required || result, `请填写${name}`, 400, index);
  return result;
}

// Drafts may have empty labels. Publishing and preview always require a complete form.
export function validateForm(input, strict = true) {
  requireValue(plain(input), '缺少问卷内容');
  requireValue(Object.hasOwn(PALETTES, input.palette) && typeof input.palette === 'string', '请选择主题色');
  const title = field(input.title, 80, '问卷标题', strict);
  const description = field(input.description, 360, '问卷简介', false);
  const thanks = field(input.thanks, 200, '结束语', false);
  requireValue(Array.isArray(input.questions) && input.questions.length <= 30, '问卷最多包含 30 道题');
  requireValue(!strict || input.questions.length, '请先添加一道问题');
  const ids = new Set();
  const questions = input.questions.map((q, i) => {
    const label = `第 ${i + 1} 题`;
    requireValue(plain(q) && typeof q.id === 'string' && /^q[a-zA-Z0-9_-]{1,50}$/.test(q.id) && !ids.has(q.id),
      label + '的编号无效或重复', 400, i);
    ids.add(q.id);
    requireValue(typeof q.type === 'string' && Object.hasOwn(TYPES, q.type) && typeof q.required === 'boolean',
      label + '的题型或必填设置有误', 400, i);
    const prompt = field(q.prompt, 160, label + '的题目', strict, i);
    const hint = field(q.hint, 200, label + '的说明', false, i);
    const out = { id:q.id, type:q.type, prompt, hint, required:q.required };
    if (choice(q.type)) {
      requireValue(Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 12,
        label + '需有 2 至 12 个选项', 400, i);
      out.options = q.options.map((x, n) => field(x, 60, `${label}的选项 ${n + 1}`, strict, i));
      requireValue(!strict || new Set(out.options).size === out.options.length,
        label + '有重复选项', 400, i);
    }
    return out;
  });
  return { title, description, thanks, palette:input.palette, questions };
}

export function filled(value) {
  return value !== null && value !== undefined &&
    (Array.isArray(value) ? value.length > 0 : typeof value !== 'string' || value.trim() !== '');
}
export function answerValue(q, value, index) {
  const label = `第 ${index + 1} 题`;
  if (value === undefined || value === null || value === '' ||
      (q.type === 'multi' && Array.isArray(value) && !value.length) ||
      (q.type === 'text' && typeof value === 'string' && !value.trim())) {
    requireValue(!q.required, '请回答' + label, 400, index);
    return undefined;
  }
  let valid = false;
  if (q.type === 'single') valid = q.options.includes(value);
  if (q.type === 'multi') {
    valid = Array.isArray(value) && new Set(value).size === value.length &&
      value.every(v => q.options.includes(v));
    if (valid) return q.options.filter(v => value.includes(v));
  }
  if (q.type === 'rating') valid = Number.isInteger(value) && value >= 1 && value <= 5;
  if (q.type === 'nps') valid = Number.isInteger(value) && value >= 0 && value <= 10;
  if (q.type === 'text') return field(value, 2000, '回答', false, index);
  requireValue(valid, label + '的回答不符合题型要求', 400, index);
  return value;
}
export function validateAnswers(content, answers) {
  requireValue(plain(answers), '答卷格式不正确');
  const ids = new Set(content.questions.map(q => q.id));
  requireValue(Object.keys(answers).every(id => ids.has(id)), '答卷包含当前版本以外的问题');
  const out = {};
  content.questions.forEach((q, i) => {
    const value = answerValue(q, answers[q.id], i);
    if (value !== undefined) out[q.id] = value;
  });
  return out;
}

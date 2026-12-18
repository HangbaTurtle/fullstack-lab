export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const stages = {
  lead: '新线索', qualified: '已沟通', proposal: '已报价', won: '已成交', lost: '已失单'
};

function validate(condition, error) {
  if (!condition) throw new ApiError(400, error);
}

function text(value, label, limit, required = false) {
  validate(typeof value === 'string' && !value.includes('\0'), label + '必须是文本');
  const result = value.trim();
  validate(!required || result, '请填写' + label);
  validate(result.length <= limit, label + '最多输入 ' + limit + ' 个字符');
  return result;
}

function date(value) {
  if (value === '') return '';
  const valid = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !value.startsWith('0000') && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  validate(valid, '请输入有效日期，格式为 YYYY-MM-DD');
  return value;
}

function amount(value) {
  if (typeof value === 'string' && /^\d{1,12}(\.\d{1,2})?$/.test(value)) {
    value = Number(value);
  }
  validate(Number.isFinite(value) && value >= 0 && value <= 999999999999.99 &&
    Math.round(value * 100) / 100 === value, '金额需在 0 至 999999999999.99 元之间，最多保留两位小数');
  return value;
}

// 只返回允许写入的字段。ID、时间戳和版本号由服务端生成。
export function fields(kind, input, previous = {}) {
  const v = { ...previous, ...input };
  switch (kind) {
    case 'companies': {
      const email = text(v.email ?? '', '邮箱', 254);
      validate(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), '请输入有效的电子邮箱');
      const color = v.color ?? '#4263eb';
      validate(typeof color === 'string' && /^#[\da-f]{6}$/i.test(color), '颜色应为六位十六进制值');
      return {
        name: text(v.name, '客户名称', 100, true),
        contact: text(v.contact ?? '', '联系人', 100),
        email,
        phone: text(v.phone ?? '', '联系电话', 64),
        industry: text(v.industry ?? '', '行业', 100),
        color
      };
    }
    case 'deals': {
      const stage = v.stage === undefined ? 'lead' : v.stage;
      validate(typeof stage === 'string' && Object.hasOwn(stages, stage), '未知的商机阶段');
      return {
        title: text(v.title, '商机名称', 160, true),
        companyId: text(v.companyId, '关联客户', 128, true),
        amount: amount(v.amount === undefined ? 0 : v.amount),
        stage,
        owner: text(v.owner ?? '', '负责人', 100),
        dueDate: date(v.dueDate ?? ''),
        source: text(v.source ?? '', '来源', 100)
      };
    }
    case 'tasks': {
      const done = v.done === undefined ? false : v.done;
      validate(typeof done === 'boolean', '任务状态必须为布尔值');
      return {
        dealId: text(v.dealId, '关联商机', 128, true),
        title: text(v.title, '任务标题', 240, true),
        dueDate: date(v.dueDate ?? ''),
        done
      };
    }
    case 'notes':
      return {
        dealId: text(v.dealId, '关联商机', 128, true),
        body: text(v.body, '跟进记录', 5000, true)
      };
    default:
      throw new ApiError(404, '不支持此资源');
  }
}

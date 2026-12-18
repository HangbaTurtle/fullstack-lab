import { templates, question } from '../public/templates.js';
const DAY = 86400000;

export function addExamples({create,publish,close,submit}) {
  const now = Date.now();
  let seed = 3167;
  const random = () => ((seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 4294967296);
  const pick = arr => arr[Math.floor(random()*arr.length)];
  const comments = [
    [],
    ['希望搜索结果可以按更新时间排序。','导出功能很好用，希望能保存模板。','移动端的看板想要更紧凑一些。','可以增加深色模式吗？','常用的项目想置顶。','同事提到我时，希望能有单独的通知。'],
    ['桂花拿铁','西柚冷萃，想在夏天喝。','希望多几款低因咖啡。','燕麦奶摩卡','柠檬气泡美式'],
    ['会先梳理用户任务，再做原型。','访谈里的追问方式很实用。','用卡片分类法重新设计目录。','每周做一次小型可用性测试。'],
    [],['小王子','昆虫记','山海经','设计心理学','窗边的小豆豆','海底两万里'],[]
  ];
  function populate(s,i,n,from,to) {
    const baseline = i === 1 && s.active === 1;
    for (let j = 0; j < n; j++) {
      const answers = {};
      for (const q of s.content.questions) {
        if (q.type === 'single') answers[q.id] = pick(q.options);
        if (q.type === 'multi') {
          const chosen = q.options.filter((_,k)=>random() < 0.7 - 0.1*k);
          answers[q.id] = chosen.length ? chosen : [pick(q.options)];
        }
        if (q.type === 'rating') answers[q.id] = pick(baseline ? [2,3,3,3,4,4,5] : [2,3,4,4,4,5,5,5,5]);
        if (q.type === 'nps') answers[q.id] = pick(baseline ? [3,5,6,7,7,8,9,10] : [4,6,7,8,9,9,9,10,10]);
        if (q.type === 'text' && random() > .35) answers[q.id] = pick(comments[i]);
      }
      const token = 'example-response-' + s.active + '-' + j;
      submit(s.slug,{version:s.active,token,answers},Math.floor(from+(to-from)*random()));
    }
  }
  for (const [i,age,n] of [[1,8,66],[2,11,42],[3,16,35],[4,19,0],[5,31,29],[6,32,0]]) {
    const current = templates[i];
    const first = structuredClone(current);
    if (i === 1) {
      first.questions[3].prompt = '你通常在哪个场合使用这款产品？';
      first.questions.push(question('q6','single','你来自哪个渠道？',['网站','朋友','社区']));
    }
    const launch = now - age * DAY;
    let s = create(first,launch - 13 * DAY,true);
    if (!n) continue;
    if (i === 1) {
      s = publish(s.id,{rev:s.rev},launch - 10*DAY);
      populate(s,i,40,launch - 10*DAY,launch - 1000);
    }
    s = publish(s.id,{rev:s.rev,content:current},launch);
    const closed = i === 3 || i === 5;
    populate(s,i,n,launch,closed ? launch + 5*DAY : now);
    if (closed) close(s.id,{rev:s.rev},launch+5*DAY);
  }
}

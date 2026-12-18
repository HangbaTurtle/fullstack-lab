import {DAY, startOfDay} from './domain.mjs';

// All synthesized visits have demo=1; normal redirects on the same URLs have demo=0.
export function loadExamples(db, now) {
  const portfolio = 'https://github.com/topics/portfolio';
  const links = [
    ['folio-1', '前端作品集 · 秋招', portfolio, 'folio', '技术社区', 0.29],
    ['folio-2', '前端作品集 · 秋招', portfolio, 'folio', '简历附件', 0.18],
    ['folio-3', '前端作品集 · 秋招', portfolio, 'folio', '个人主页', 0.12],
    ['ui-kit', '开源设计组件库', 'https://github.com/topics/design-system', null, null, 0.21],
    ['notes', '技术笔记 · Web 性能', 'https://developer.mozilla.org/zh-CN/docs/Web/Performance', null, null, 0.14],
    ['old-demo', '往期项目演示', 'https://example.org/', null, null, 0.06]
  ];
  const insertLink = db.prepare('INSERT INTO links(code,title,url,campaign,channel,createdAt,sample,active,expiresAt) VALUES(?,?,?,?,?,?,1,?,?)');
  const ids = links.map(([code,title,url,campaign,channel], i) =>
    insertLink.run(code,title,url,campaign,channel,now - (64+i)*DAY,i === 5 ? 0 : 1,i === 4 ? now+14*DAY : null).lastInsertRowid
  );
  const visit = db.prepare('INSERT INTO visits(linkId,at,source,device,demo) VALUES(?,?,?,?,1)');
  let seed = 143183;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const referrers = ['github.com','juejin.cn','zhihu.com','直接访问','github.com','weixin.qq.com','google.com','直接访问','github.com','juejin.cn','bilibili.com'];
  for (let day = 59; day >= 0; day--) {
    const count = day < 14 ? [118, 226, 171, 245, 153, 189, 98, 134, 155, 92, 148, 117, 168, 89][day] :
      Math.floor(90 + random() * 60);
    const date = startOfDay(now) - day*DAY;
    for (let i = 0; i < count; i++) {
      let r = random();
      const index = links.findIndex(l => (r -= l[5]) <= 0);
      const id = ids[index] ?? ids[0];
      if (index === 5 && day < 14) continue;
      const time = date + Math.floor(random() * Math.min(DAY, now-date));
      const ref = referrers[Math.floor(random()*referrers.length)];
      const kind = random();
      const device = kind < .57 ? '桌面端' : kind < .91 ? '手机' : kind < .978 ? '平板' : '机器人';
      visit.run(id,time,ref,device);
    }
  }
}

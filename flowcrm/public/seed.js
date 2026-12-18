// All names, projects and notes below are fictional examples.
export function makeSeed(now = new Date()) {
  const when = days => new Date(+now + days * 86400000).toISOString()
  const date = days => {
    const t = new Date(+now + days * 86400000)
    return new Date(+t - t.getTimezoneOffset()*60000).toISOString().slice(0,10)
  }
  const companies = [
    ['野渡旅行','吴周','旅游','#158b71'], ['松间设计','林稚','设计','#ee754d'],
    ['墨池文化','徐晓','出版','#7854c4'], ['像素岛','白尧','科技','#4866ed'],
    ['原点咖啡','邵言','餐饮','#924f31'], ['晴川科技','顾行','软件','#3470cd'],
    ['十方空间','蒋清','建筑','#4e5365'], ['拾光影业','甘星','传媒','#e09c25'],
    ['蓝鲸课堂','陈夏','教育','#1593b7'], ['行星实验室','夏青','科技','#6154db'],
    ['风筝音乐','蒋乔','文娱','#e46089'], ['芽木家居','安阳','家居','#699940'],
    ['一路骑行','吴星','运动','#c34d41'], ['灵犀创意','林风','广告','#078fa0']
  ].map(([name,contact,industry,color],i)=>({
    id:'c'+i,name,contact,industry,color,phone:'',email:'hello'+(i+1)+'@example.com',version:1,createdAt:when(-50+i)
  }))
  const deals = [
    [0,'旅行路线定制小程序',28000,'lead',0], [1,'品牌作品集网站',12600,'lead',4],
    [2,'电子书阅读器原型',9600,'lead',6], [3,'产品数据仪表盘',36000,'qualified',-1],
    [4,'门店会员积分系统',21500,'qualified',2], [5,'企业知识库搭建',48000,'qualified',5],
    [6,'设计案例展示站',15800,'proposal',1], [7,'在线审片工作台',32000,'proposal',-2],
    [8,'课程预约与排课',24500,'proposal',4], [9,'开发者文档中心',19800,'won',-2],
    [10,'音乐节活动页',8800,'won',-6], [11,'家具选配工具',22500,'won',-12],
    [12,'赛事报名系统',14000,'lost',-5], [13,'媒体素材管理',16800,'lead',7]
  ].map(([n,title,amount,stage,offset],i)=>({
    id:'d'+i,title,amount,stage,companyId:'c'+n,dueDate:date(offset),owner:['林舟','陈晨','林可','林可','林舟'][i%5],
    source:['客户转介绍','作品集','社区','主动联系'][i%4],version:1,createdAt:when(-i-8),updatedAt:when(-i%7)
  }))
  const tasks = ['确认首版要覆盖的城市','整理首页案例','约定产品演示','补充指标定义','核对积分兑换规则','了解文档权限','发送分项报价','确认审片账号数量','约一次试用']
    .map((title,i)=>({id:'t'+i,title,dealId:'d'+i,dueDate:deals[i].dueDate,version:1,createdAt:when(-i-1),done:i===1 || i===6}))
  const notes = ['客户希望游客在选择出发月份和预算后，可以直接看到可选路线。下次沟通需要明确是否包含下单。','风格想要留白更多。先提供两个不同的信息架构。','先验证分栏和批注交互。','客户提出导出后仍可按渠道筛选，需确认导出格式。','三家门店共用一套会员账户。','先用 20 份示例文档验证检索质量。','首版仅包含公开案例和在线咨询。','客户希望甲方可以在指定时间点留批注。','需支持老师临时调课。','首期验收通过，后续每月维护。','上线前活动页已通过验收。','首款已到账。','客户的预算临时调整，本季度暂停。']
    .map((body,i)=>({id:'n'+i,dealId:'d'+i,body,createdAt:when(-i%7)}))
  const events = deals.map((d,i)=>({id:'e'+i,dealId:d.id,body:'创建了商机',createdAt:d.createdAt}))
  return {companies,deals,notes,tasks,events}
}

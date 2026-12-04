const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
async function setup({useMock=true,preview=true,remote=()=>{throw new Error('Unexpected network')}}={}){
  let now=Date.now();const session={token:'demo-token',user:{id:'A',name:'演示测试用户'}},storage=new Map(),context=vm.createContext({console,Date:class extends Date{static now(){return now}},uni:{removeStorageSync:k=>storage.delete(k),getStorageSync:key=>storage.get(key),setStorageSync:(key,value)=>storage.set(key,value)}}),cache=new Map()
  async function load(file){file=file.replaceAll('\\','/').replace(/\.js$/,'');if(cache.has(file))return cache.get(file);let module
    if(file.endsWith('/config'))module=new vm.SyntheticModule(['config'],function(){this.setExport('config',{useMock,previewAllBusinessFeatures:preview})},{context})
    else if(file.endsWith('/api'))module=new vm.SyntheticModule(['getSession','request','getCachedMyInviteCode','normalizeEntitlement'],function(){this.setExport('getSession',()=>session);this.setExport('request',remote);this.setExport('getCachedMyInviteCode',()=>null);this.setExport('normalizeEntitlement',value=>value||{})},{context})
    else if(/\/china-area-data$/.test(file))module=new vm.SyntheticModule(['default'],function(){this.setExport('default',{})},{context})
    else module=new vm.SourceTextModule(fs.readFileSync(file+'.js','utf8'),{context,identifier:file})
    cache.set(file,module);await module.link((specifier,parent)=>load(path.resolve(path.dirname(parent.identifier),specifier).replaceAll('\\','/')));return module
  }
  const root=path.resolve(__dirname,'../src').replaceAll('\\','/')
  async function get(relative){const module=await load(root+'/'+relative);if(module.status!=='evaluated')await module.evaluate();return module.namespace}
  return {service:await get('services/business'),operations:await get('services/business-operations'),store:await get('services/business-store'),catalog:await get('features/business/catalog'),session,advance:ms=>{now+=ms}}
}
test('maximum preview exposes all three modules only in explicit Mock mode, preserving blank CMS benefits',async()=>{
  const {service,catalog}=await setup(),contexts=await service.getBusinessContexts()
  assert.equal(contexts.length,12);assert.equal(new Set(contexts.map(x=>x.module)).size,3)
  for(const context of contexts){const result=await service.getBusinessOverview(context.module,context.id);assert.ok(result.tools.length);assert.ok(result.benefits.every(item=>item.content.nodes.length===0))}
  assert.equal(catalog.visibleBusinessTools(contexts[0],{useMock:false,previewAllBusinessFeatures:true}).length,0)
  const restricted=await setup({preview:false}),ctx=(await restricted.service.getBusinessContexts())[0]
  await assert.rejects(restricted.service.getBusinessReport('wholesale','income',ctx.id),/权限/)
})
test('contexts are account-owned and contract wallets stay isolated across stores',async()=>{
  const {service,operations,session}=await setup(),contexts=await service.getBusinessContexts(),first=contexts.find(x=>x.module==='costore'),second=contexts.filter(x=>x.module==='costore')[1]
  const quote=await operations.previewBusinessOperation('withdraw',first.id,{accountType:'PERSONAL',payeeToken:'demo-personal',amount:'100.00'})
  const result=await operations.commitBusinessOperation('withdraw',first.id,quote.id,'withdraw-once');assert.equal(result.status,'PENDING_REVIEW')
  await operations.commitBusinessOperation('withdraw',first.id,quote.id,'withdraw-once')
  assert.equal((await service.getBusinessOverview('costore',first.id)).available,199900)
  assert.equal((await service.getBusinessOverview('costore',second.id)).available,200000)
  assert.equal((await service.getBusinessWithdrawals(first.id)).items.length,4)
  assert.equal((await service.getBusinessWithdrawals(second.id)).items.length,3)
  session.user.id='B';await assert.rejects(service.getBusinessContext(null,first.id),/无权/)
})
test('quota transfers are integer, scoped, versioned and idempotent; unpaid purchases do not mint quota',async()=>{
  const {service,operations}=await setup(),context=(await service.getBusinessContexts())[0]
  await assert.rejects(operations.previewBusinessOperation('quota-transfer',context.id,{targetAccountId:'demo-person-1',quantity:'1.5'}),/整数/)
  await assert.rejects(operations.previewBusinessOperation('quota-transfer',context.id,{targetAccountId:'forged',quantity:'1'}),/授权/)
  const quote=await operations.previewBusinessOperation('quota-transfer',context.id,{targetAccountId:'demo-person-1',quantity:'2'})
  const stale=await operations.previewBusinessOperation('quota-transfer',context.id,{targetAccountId:'demo-person-2',quantity:'3'})
  await operations.commitBusinessOperation('quota-transfer',context.id,quote.id,'transfer-once');await operations.commitBusinessOperation('quota-transfer',context.id,quote.id,'transfer-once')
  assert.equal((await service.getBusinessOverview('wholesale',context.id)).quota,18)
  await assert.rejects(operations.commitBusinessOperation('quota-transfer',context.id,stale.id,'stale'),/版本已变化/)
  const purchase=await operations.previewBusinessOperation('quota-purchase',context.id,{quantity:'5'})
  assert.equal((await operations.commitBusinessOperation('quota-purchase',context.id,purchase.id,'purchase')).status,'PENDING_PAYMENT')
  assert.equal((await service.getBusinessOverview('wholesale',context.id)).quota,18)
  assert.equal((await service.getBusinessReport('wholesale','quota-transfers',context.id)).items.length,1)
})
test('expired quotes and mismatched personal/company recipients cannot reserve funds',async()=>{
  const {service,operations,advance}=await setup(),context=(await service.getBusinessContexts()).find(x=>x.module==='costore')
  assert.equal(operations.parseAmount('10.10'),10.10);assert.throws(()=>operations.parseAmount('1.001'),/两位/)
  await assert.rejects(operations.previewBusinessOperation('withdraw',context.id,{accountType:'COMPANY',payeeToken:'demo-personal',amount:'100'}),/不匹配/)
  const quote=await operations.previewBusinessOperation('withdraw',context.id,{accountType:'COMPANY',payeeToken:'demo-company',amount:'100'})
  advance(300001);await assert.rejects(operations.commitBusinessOperation('withdraw',context.id,quote.id,'expired'),/失效/)
  assert.equal((await service.getBusinessOverview('costore',context.id)).available,200000)
})
test('inspection/sales assignment confirms the actual recipient but does not credit unsettled income',async()=>{
  const {service,operations}=await setup(),context=(await service.getBusinessContexts()).find(x=>x.agencyType==='COUNTY')
  const report=await service.getBusinessReport('agency','income',context.id,{filter:'pending'});assert.equal(report.items.length,1)
  const entry=report.items[0];assert.equal(entry.allocationKind,'inspection')
  await assert.rejects(operations.previewBusinessOperation('allocation',context.id,{targetId:'outsider'},entry.id),/授权/)
  const quote=await operations.previewBusinessOperation('allocation',context.id,{targetId:'superior'},entry.id)
  assert.ok(quote.details.some(item=>item.label==='最终受益人'&&item.value==='授权上级'))
  assert.equal((await operations.commitBusinessOperation('allocation',context.id,quote.id,'allocate',entry.id)).status,'PENDING_SETTLEMENT')
  assert.equal((await service.getBusinessReport('agency','income',context.id,{filter:'pending'})).items.length,0)
  assert.equal((await service.getBusinessOverview('agency',context.id)).available,200000)
  await assert.rejects(operations.commitBusinessOperation('allocation',context.id,quote.id,'allocate','another-entry'),/不一致/)
})
test('agency node traversal cannot invent a parent or read across another account scope',async()=>{
  const {service}=await setup(),context=(await service.getBusinessContexts()).find(x=>x.agencyType==='PROVINCE')
  let rows=await service.getBusinessReport('agency','team',context.id)
  assert.equal(rows.items.map(item=>item.id).join(','),'node-city-1,node-city-2')
  rows=await service.getBusinessReport('agency','team',context.id,{parentNodeId:'node-city-1'})
  assert.equal(rows.items.length,3);assert.ok(rows.items.every(item=>item.levelLabel==='区县代理'))
  rows=await service.getBusinessReport('agency','team',context.id,{parentNodeId:'node-county-1-1'})
  assert.equal(rows.items.length,2);assert.ok(rows.items.every(item=>item.levelLabel==='单店代理'))
  rows=await service.getBusinessReport('agency','team',context.id,{parentNodeId:'node-store-1-1'})
  assert.equal(rows.items.length,3)
  await assert.rejects(service.getBusinessTeamNode(context.id,'forged-node'),/无权/)
  await assert.rejects(service.getBusinessReport('agency','team',context.id,{parentNodeId:'forged-node'}),/无权/)
})
test('agency overview returns shell without awaiting team/income stats; enrich merges the same keys',async()=>{
  const {service}=await setup(),context=(await service.getBusinessContexts()).find(x=>x.agencyType==='COUNTY')
  const overview=await service.getBusinessOverview('agency',context.id)
  assert.equal(overview.needsStatsEnrichment,true)
  assert.equal(overview.available,200000)
  assert.ok(overview.tools.length)
  assert.ok(Array.isArray(overview.benefits))
  const stats=await service.enrichAgencyOverviewStats(context.id)
  assert.equal(typeof stats,'object')
  const merged={...overview,...stats,needsStatsEnrichment:false}
  assert.equal(merged.available,200000)
  assert.equal(merged.needsStatsEnrichment,false)
  if(stats.teamCount!=null)assert.equal(typeof stats.teamCount,'number')
  if(stats.agencyIncome!=null)assert.equal(typeof stats.agencyIncome,'number')
})
test('store staff save never exposes credentials; rejection requires a reason and approval does not move ownership',async()=>{
  const {service,store}=await setup(),context=(await service.getBusinessContexts()).find(x=>x.agencyType==='STORE'),workspace=await store.getBusinessStore(context.id)
  assert.equal(context.store.name,'脑商训练营桐柏路店');assert.equal(context.store.number,'NO.001')
  assert.equal(workspace.owners.length,2);assert.equal(workspace.owners[0].feeAmount,418800);assert.equal(workspace.owners[0].daysRemaining,68)
  assert.equal(workspace.staff.length,4);assert.equal(workspace.staff.every(item=>!Object.keys(item).some(key=>/password/i.test(key))),true)
  const payload={name:'演示新增健脑官',loginAccount:'coach-test',password:'Coach-test-123'}
  const a=await store.saveBusinessCoach(context.id,workspace.store.id,'',payload,'coach-add'),b=await store.saveBusinessCoach(context.id,workspace.store.id,'',payload,'coach-add')
  assert.equal(a.coach.id,b.coach.id);assert.equal(a.coach.invitationStatus,'ACTIVE');assert.equal(a.coach.credentialSet,true);assert.equal(Object.keys(a.coach).some(key=>/password/i.test(key)),false)
  await assert.rejects(store.saveBusinessCoach(context.id,'other-store','',payload,'other'),/无权/)
  const application=workspace.approvals.find(item=>item.type==='TRANSFER' && item.status==='PENDING')
  await assert.rejects(store.decideBusinessApplication(context.id,workspace.store.id,application.id,{decision:'REJECT',reason:'',version:application.version,idempotencyKey:'reject'}),/原因/)
  const result=await store.decideBusinessApplication(context.id,workspace.store.id,application.id,{decision:'APPROVE',version:application.version,idempotencyKey:'approve'})
  assert.equal(result.status,'PENDING');assert.match(result.nextStep,/双方同意/)
})
test('real errors, malformed lists and late responses cannot become full-permission mock success',async()=>{
  const context={id:'real-context',module:'wholesale',accountId:'A',capabilities:['wholesale:income']}
  const failed=await setup({useMock:false,remote:async()=>{throw new Error('offline')}})
  await assert.rejects(failed.service.getBusinessContexts(),/offline/)
  const malformed=await setup({useMock:false,remote:async url=>url==='/me/bootstrap'?{businessContexts:[context]}:{items:[],hasMore:true,nextCursor:null}})
  await assert.rejects(malformed.service.getBusinessReport('wholesale','income',context.id),/格式异常/)
  const empty=await setup({useMock:false,remote:async url=>url==='/me/bootstrap'?{businessContexts:[context]}:{}})
  assert.equal((await empty.service.getBusinessReport('wholesale','income',context.id)).items.length,0)
  let finish;const pending=new Promise(resolve=>{finish=resolve})
  const late=await setup({useMock:false,remote:async url=>url==='/me/bootstrap'?{businessContexts:[context]}:pending})
  const result=late.service.getBusinessReport('wholesale','income',context.id);await new Promise(resolve=>setImmediate(resolve));late.session.token='new-session';finish({items:[],hasMore:false,nextCursor:null})
  await assert.rejects(result,/账号已变化/)
})
test('remote withdrawal quotes use yuan, while the preview flag cannot bypass missing capabilities',async()=>{
  const calls=[],context={id:'real-wallet-scope',module:'wholesale',accountId:'A',capabilities:['wallet:withdraw']}
  const {operations,service}=await setup({useMock:false,remote:async(url,options)=>{if(url==='/me/bootstrap')return {businessContexts:[context]};calls.push({url,options});return {id:'real-quote',details:[],expiresAt:Date.now()+10000,serverTime:Date.now()}}})
  await operations.previewBusinessOperation('withdraw',context.id,{amount:'10.10',accountType:'PERSONAL',payeeToken:'saved-payee'})
  assert.equal(calls[0].options.data.amount,10.10)
  assert.equal(calls[0].options.data.points,10.10)
  await assert.rejects(service.getBusinessReport('wholesale','income',context.id),/权限/)
})
test('periodic awards stay out of instant income and unsettled rows are not withdrawable',async()=>{
  const context={id:'costore-ctx',module:'costore',accountId:'A',storeId:'s',contractId:'c',capabilities:['costore:income','costore:card-dividends']}
  const {service}=await setup({useMock:false,remote:async url=>{
    if(url==='/me/bootstrap')return {businessContexts:[context]}
    if(url==='/income/entries')return {items:[
      {id:'global-2026-10-a',title:'全球奖',category:'global',status:'pending',withdrawable:true,amount:0},
      {id:'founding-2026-10-a',title:'创始奖',category:'founding',status:'pending',withdrawable:true,amount:0},
      {id:'cs-1-storeService-a',title:'合店费',category:'costore',status:'pending',settlementStatus:'SETTLED',withdrawable:true,amount:10},
    ],hasMore:false,nextCursor:null,metrics:[]}
    if(url==='/costore/card-dividends')return {items:[{id:'card-1',title:'会员卡分红',amount:30}],metrics:[{label:'会员卡分红合计',kind:'money',value:30}],hasMore:false,nextCursor:null}
    throw new Error(url)
  }})
  const income=await service.getBusinessReport('costore','income',context.id)
  assert.equal(income.items.length,1)
  assert.equal(income.items[0].id,'cs-1-storeService-a')
  assert.equal(income.items[0].withdrawable,false)
  const dividends=await service.getBusinessReport('costore','card-dividends',context.id)
  assert.equal(dividends.items[0].title,'会员卡分红')
  assert.equal(dividends.dividendPool,undefined)
  assert.equal(dividends.metrics.some(item=>item.label==='门店分红池'),false)
})
test('wholesale team always hits /partner/team even when bootstrap already has members',async()=>{
  const calls=[]
  const context={id:'real-team-scope',module:'wholesale',accountId:'A',capabilities:['wholesale:team']}
  const bootstrapMember={id:'boot-1',name:'Bootstrap成员',displayId:'LC900033',quotaRemaining:0,performance:[{label:'当月总业绩',value:0,kind:'money'}]}
  const liveMember={id:'live-1',name:'市代测试',displayId:'LC900033',quotaRemaining:5,performance:[{label:'当月总业绩',value:1200,kind:'money'}]}
  const {service}=await setup({useMock:false,remote:async(url)=>{
    calls.push(url)
    if(url==='/me/bootstrap')return {businessContexts:[context],team:{members:[bootstrapMember],summary:{memberCount:1}}}
    if(url==='/partner/team')return {items:[liveMember],hasMore:false,nextCursor:null}
    throw new Error(`Unexpected ${url}`)
  }})
  const report=await service.getBusinessReport('wholesale','team',context.id)
  assert.ok(calls.includes('/partner/team'))
  assert.equal(report.items.length,1)
  assert.equal(report.items[0].id,'live-1')
  assert.equal(report.items[0].quotaRemaining,5)
})
test('global awards normalizes object summaries so loaded totals do not render as pending',async()=>{
  const context={id:'global-awards-scope',module:'wholesale',accountId:'A',capabilities:['wholesale:global-awards']}
  const payload={
    eligibilityLabel:'符合全球奖资格',
    metrics:[{label:'你的全球奖',kind:'money',value:3120},{label:'奖池总额',kind:'money',value:15450}],
    summary:{total:3120,pool:15450},
    columns:[],
    items:[{month:'2026-03',eligibility:'ELIGIBLE',amount:495,weightedAmount:495,performanceAmount:495,salesAmount:2700,shareBps:1800,people:1,poolAmount:15450}],
  }
  const {service}=await setup({useMock:false,remote:async url=>url==='/me/bootstrap'?{businessContexts:[context]}:payload})
  const report=await service.getBusinessReport('wholesale','global-awards',context.id,{month:'2026-11'})
  assert.deepEqual(JSON.parse(JSON.stringify(report.summary)),[
    {label:'你的全球奖',kind:'money',value:3120},
    {label:'奖池总额',kind:'money',value:15450},
  ])
  assert.ok(report.columns.length>0)
})


test('income classification uses business fields and leaves opaque ledger IDs intact',async()=>{
 const context={id:'costore-ctx',module:'costore',accountId:'A',storeId:'s',contractId:'c',capabilities:['costore:income']}
 const {service}=await setup({useMock:false,remote:async url=>{
   if(url==='/me/bootstrap')return {businessContexts:[context]}
   if(url==='/income/entries')return {items:[
     {id:'div-ledger-abc',category:'software',title:'软件卡收益',amount:100,withdrawable:false},
     {id:'global-opaque',category:'software',title:'软件卡收益',amount:20,withdrawable:true},
     {id:'div-ledger-periodic',category:'global',title:'全球奖',amount:30},
   ],hasMore:false,nextCursor:null,metrics:[]}
   throw new Error(url)
 }})
 const report=await service.getBusinessReport('costore','income',context.id)
 assert.deepEqual(Array.from(report.items,item=>item.id),['div-ledger-abc','global-opaque'])
 assert.equal(report.items[0].withdrawable,false)
 assert.equal(report.items[0].amount,100)
})

test('agency team drill keeps the viewer contextId and puts the subordinate in the path', async () => {
  const calls = []
  const context = { id: 'agency:A:asg_1', module: 'agency', accountId: 'A', assignmentId: 'asg_1', agencyType: 'CITY', capabilities: ['agency:team'] }
  const { service } = await setup({ useMock: false, remote: async (url, options) => {
    if (url === '/me/bootstrap') return { businessContexts: [context] }
    calls.push({ url, options })
    return { id: 'child-node', name: '下级代理', members: [], stores: [] }
  } })
  const node = await service.getBusinessTeamNode(context.id, 'child-node')
  assert.equal(node.id, 'child-node')
  assert.equal(calls[0].url, '/agency/team/child-node')
  assert.equal(calls[0].options.data.contextId, 'agency:A:asg_1')
  assert.equal(calls[0].options.data.assignmentId, 'asg_1')
  assert.notEqual(calls[0].options.data.contextId, 'child-node')
})

test('store staff and coach replies drop plaintext password fields from the API', async () => {
  const context = { id: 'agency:A:store-1', module: 'agency', accountId: 'A', assignmentId: 'asg_store', agencyType: 'STORE', storeId: 'store-1', store: { id: 'store-1', name: '测试店', number: 'NO.009' }, capabilities: ['agency:store-management'] }
  const { store } = await setup({ useMock: false, remote: async (url) => {
    if (url === '/me/bootstrap') return { businessContexts: [context] }
    if (url === '/agency/store-workspace') return {
      store: { id: 'store-1', name: '测试店', number: 'NO.009', version: 1 },
      staff: [{ id: 'coach-1', name: '健脑官甲', loginAccount: 'coach-a', loginPassword: 'Secret-123', password: 'Secret-123', credentialSet: true, version: 1 }],
      approvals: [], members: [], owners: [], allowedActions: ['manage-coach'],
    }
    if (String(url).includes('/coaches')) return { coach: { id: 'coach-2', name: '健脑官乙', loginAccount: 'coach-b', password: 'New-pass-123', loginPassword: 'New-pass-123', credentialSet: true, invitationStatus: 'ACTIVE', version: 1 } }
    throw new Error(url)
  } })
  const workspace = await store.getBusinessStore(context.id)
  assert.equal(workspace.staff[0].loginAccount, 'coach-a')
  assert.equal(workspace.staff[0].credentialSet, true)
  assert.equal(Object.keys(workspace.staff[0]).some(key => /password/i.test(key)), false)
  const saved = await store.saveBusinessCoach(context.id, 'store-1', '', { name: '健脑官乙', loginAccount: 'coach-b', password: 'New-pass-123' }, 'idem-coach')
  assert.equal(saved.coach.id, 'coach-2')
  assert.equal(Object.keys(saved.coach).some(key => /password/i.test(key)), false)
})

test('remote withdrawal quotes accept points, ISO expiry, and no details array', async () => {
  const calls = []
  const context = { id: 'real-wallet-scope', module: 'wholesale', accountId: 'A', capabilities: ['wallet:withdraw'] }
  const { operations } = await setup({ useMock: false, remote: async (url, options) => {
    if (url === '/me/bootstrap') return { businessContexts: [context] }
    calls.push({ url, options })
    if (url === '/wallet/payees') return { payeeToken: 'pay_remote', bankNumber: '6222000000001234567', name: '测试' }
    return { id: 'qt_iso', points: 10.1, availablePoints: 88, expiresAt: '2026-11-30T12:00:00.000Z' }
  } })
  const payee = await operations.registerBusinessPayee(context.id, { accountType: 'PERSONAL', name: '测试', bankName: '测试银行', bankNumber: '6222000000001234567' })
  assert.deepEqual(Object.keys(payee), ['payeeToken'])
  const quote = await operations.previewBusinessOperation('withdraw', context.id, { points: '10.10', accountType: 'PERSONAL', payeeToken: payee.payeeToken })
  assert.equal(calls[1].url, '/wallet/withdrawal-quotes')
  assert.equal(calls[1].options.data.points, 10.10)
  assert.equal(calls[1].options.data.amount, 10.10)
  assert.equal(quote.id, 'qt_iso')
  assert.equal(Array.isArray(quote.details), true)
  assert.equal(Number.isFinite(quote.expiresAt), true)
  assert.equal(Number.isFinite(quote.serverTime), true)
})

test('global awards history request omits month and keeps a later empty month from wiping items', async () => {
  const calls = []
  const context = { id: 'global-awards-history', module: 'wholesale', accountId: 'A', capabilities: ['wholesale:global-awards'] }
  const history = {
    eligibilityLabel: '符合全球奖资格',
    metrics: [],
    summary: { total: 100, pool: 1000 },
    columns: [],
    items: [{ month: '2026-10', eligibility: 'ELIGIBLE', amount: 100, weightedAmount: 40, performanceAmount: 60, salesAmount: 2, shareBps: 100, people: 3, poolAmount: 1000 }],
    hasMore: false,
    nextCursor: null,
  }
  const { service } = await setup({ useMock: false, remote: async (url, options) => {
    if (url === '/me/bootstrap') return { businessContexts: [context] }
    calls.push({ url, data: options?.data || {} })
    if (url === '/partner/global-awards') {
      if (options?.data?.month) return { eligibilityLabel: '未生效', metrics: [], summary: {}, columns: [], items: [], rights: { label: '未生效' }, hasMore: false, nextCursor: null }
      return history
    }
    throw new Error(`Unexpected ${url}`)
  } })
  const all = await service.getBusinessReport('wholesale', 'global-awards', context.id)
  const november = await service.getBusinessReport('wholesale', 'global-awards', context.id, { month: '2026-11' })
  assert.equal(calls[0].url, '/partner/global-awards')
  assert.equal(calls[0].data.month, undefined)
  assert.equal(calls[0].data.pageSize, 36)
  assert.equal(calls[0].data.contextId, context.id)
  assert.equal(calls[1].data.month, '2026-11')
  assert.equal(calls[1].data.pageSize, undefined)
  assert.equal(all.items.length, 1)
  assert.equal(all.items[0].month, '2026-10')
  assert.equal(november.items.length, 0)
  assert.equal(november.rights.label, '未生效')
})

test('global awards history follows cursor when the first page is shorter than the 36-period window', async () => {
  const calls = []
  const context = { id: 'global-awards-pages', module: 'wholesale', accountId: 'A', capabilities: ['wholesale:global-awards'] }
  const first = Array.from({ length: 20 }, (_, index) => ({ month: `2025-${String(index + 1).padStart(2, '0')}`, amount: index + 1, eligibility: 'ELIGIBLE' })).filter(item => Number(item.month.slice(5)) <= 12).concat(
    Array.from({ length: 8 }, (_, index) => ({ month: `2026-${String(index + 1).padStart(2, '0')}`, amount: 20 + index, eligibility: 'ELIGIBLE' }))
  )
  const rest = [
    { month: '2026-09', amount: 90, eligibility: 'ELIGIBLE' },
    { month: '2026-10', amount: 100, eligibility: 'ELIGIBLE' },
    { month: '2026-12', amount: 16, eligibility: 'ELIGIBLE', accrued: true },
  ]
  const { service } = await setup({ useMock: false, remote: async (url, options) => {
    if (url === '/me/bootstrap') return { businessContexts: [context] }
    calls.push({ url, data: options?.data || {} })
    if (url === '/partner/global-awards') {
      if (options?.data?.month) throw new Error('history must not send month')
      if (options?.data?.cursor === 'page-2') return { items: rest, hasMore: false, nextCursor: null }
      return { items: first, hasMore: true, nextCursor: 'page-2' }
    }
    throw new Error(`Unexpected ${url}`)
  } })
  const report = await service.getBusinessReport('wholesale', 'global-awards', context.id)
  assert.equal(calls[0].data.pageSize, 36)
  assert.equal(calls[0].data.month, undefined)
  assert.equal(calls[1].data.cursor, 'page-2')
  assert.equal(calls[1].data.pageSize, 36)
  assert.equal(calls[1].data.month, undefined)
  assert.equal(report.items.length, first.length + rest.length)
  assert.equal(report.items.some(item => item.month === '2026-12' && item.accrued), true)
  assert.equal(report.hasMore, false)
})

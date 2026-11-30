import {config} from '../config'
import {request} from './api'
import {withBusinessContext} from './business'
import {mockBusinessState,saveMockBusinessState,mockClone,mockStoreWorkspace} from './mock/business'
import {mockProfileState} from './mock/profile'
import {mockExclusiveState,saveMockExclusiveState} from './mock/exclusive'
import {ensureRegionNames} from '../features/region'
import { storeDisplayAddress, storeFeeAmount, storePhotoUrl } from '../features/store-display'
import { fillAgencyTeamMetrics } from '../features/agency/team-display'
function normalizeStore(store){
  if(!store||typeof store!=='object')return store
  const regionCodes=Array.isArray(store.regionCodes)?store.regionCodes:[]
  const feeAmount=store.feeAmount??store.monthlyFee
  const minimumFeeAmount=store.minimumFeeAmount??store.minFeeAmount
  return {
    ...store,
    number:store.number||store.storeNo||store.regionCode||'',
    managerName:store.managerName||store.manager?.name||'',
    storeName:store.storeName||store.store_name||store.name||'',
    contact:store.contact||store.managerPhone||store.phone||store.manager?.phone||'',
    address:store.address||'',
    regionCodes,
    regionNames:ensureRegionNames(regionCodes,store.regionNames),
    storefrontAssetId:store.storefrontAssetId||store.storefront_asset_id||'',
    storefrontUrl:storePhotoUrl(store),
    fullAddress:storeDisplayAddress(store),
    feeAmount:storeFeeAmount(store) ?? (Number.isFinite(Number(feeAmount))?Number(feeAmount):null),
    minimumFeeAmount:Number.isFinite(Number(minimumFeeAmount))?Number(minimumFeeAmount):null,
  }
}
function normalizeStoreUser(user){
  if(!user||typeof user!=='object')return user
  const children=Array.isArray(user.children)?user.children:[]
  return {
    ...user,
    accountId:user.accountId||user.userId||user.id,
    memberId:user.memberId||children[0]?.id||'',
    displayId:user.displayId||'',
    phone:user.phone||'',
    storeConsumptionAmount:Number(user.storeConsumptionAmount??user.storeConsumption??0)||0,
    children,
    allowedActions:Array.isArray(user.allowedActions)?user.allowedActions:[],
  }
}
const OWNER_PERFORMANCE_LABELS=Object.freeze(['本月业绩','季度业绩','半年业绩','本年业绩','累计业绩'])
function renameOwnerMetricLabel(label){
  const value=String(label||'').trim()
  if(value==='上半年业绩'||value==='半年业绩'||value==='最近半年业绩')return '半年业绩'
  if(value==='最近一年业绩'||value==='近一年业绩')return '本年业绩'
  return value
}
function normalizeOwnerPerformance(performance){
  const byLabel=new Map()
  const assign=(label,value)=>{
    const key=renameOwnerMetricLabel(label)
    if(!OWNER_PERFORMANCE_LABELS.includes(key))return
    const amount=Number(value)
    byLabel.set(key,{label:key,value:Number.isFinite(amount)?amount:0,kind:'money'})
  }
  if(Array.isArray(performance)){
    for(const item of performance)assign(item?.label,item?.value)
  }else if(performance&&typeof performance==='object'){
    for(const item of fillAgencyTeamMetrics(performance))assign(item.label,item.value)
  }else if(performance!=null&&performance!==''&&Number.isFinite(Number(performance))){
    // A bare number is cumulative performance, never a stand-in for feeAmount.
    assign('累计业绩',performance)
  }
  return OWNER_PERFORMANCE_LABELS.map(label=>byLabel.get(label)||{label,value:0,kind:'money'})
}
function ownerFeeAmount(owner){
  // Only read the owner's own fee fields; never fall back to the store's feeAmount.
  return storeFeeAmount({
    feeAmount:owner?.feeAmount,
    monthlyFee:owner?.monthlyFee,
    monthlyFeeYuan:owner?.monthlyFeeYuan,
    costoreFee:owner?.costoreFee,
    fee:owner?.fee,
  })
}
function normalizeCostoreOwner(owner){
  if(!owner||typeof owner!=='object')return owner
  const textOrNull=value=>{
    if(value==null||value==='')return null
    const text=String(value).trim()
    return text||null
  }
  const months=owner.months
  const monthsValue=months==null||months===''?null:(Number.isInteger(Number(months))?Number(months):null)
  const days=owner.daysRemaining
  const daysRemaining=days==null||days===''?null:(Number.isFinite(Number(days))?Math.trunc(Number(days)):null)
  const displayId=textOrNull(owner.displayId)||''
  return {
    ...owner,
    id:owner.id,
    name:owner.name||'',
    displayId,
    phone:textOrNull(owner.phone),
    avatarUrl:textOrNull(owner.avatarUrl),
    roleLabel:owner.roleLabel||'合店老板',
    performance:normalizeOwnerPerformance(owner.performance),
    durationLabel:textOrNull(owner.durationLabel),
    months:monthsValue,
    feeAmount:ownerFeeAmount(owner),
    appliedAt:owner.appliedAt||null,
    startedAt:owner.startedAt||owner.appliedAt||null,
    validUntil:owner.validUntil||null,
    daysRemaining,
    costoreId:owner.costoreId??owner.costore_id??null,
  }
}
function stripCredentialSecrets(item){
  if(!item||typeof item!=='object')return item
  const next={...item}
  for(const key of Object.keys(next)){
    if(/password/i.test(key))delete next[key]
  }
  return next
}
function normalizeStaff(item){
  const row=stripCredentialSecrets(item)
  if(!row||typeof row!=='object')return row
  return {
    ...row,
    credentialSet:row.credentialSet===true,
  }
}
function normalizeWorkspaceActions(actions){
  const list=Array.isArray(actions)?[...actions]:[]
  const aliases=[['update-store','edit-store'],['manage-coach','save-coach','remove-coach'],['decide-application','approve'],['transfer-member','transfer']]
  for(const [from,...to] of aliases){if(list.includes(from))for(const item of to)if(!list.includes(item))list.push(item)}
  return list
}
export function getBusinessStore(contextId){return withBusinessContext(contextId,'agency:store-management',async(account,context)=>{
  if(context.module!=='agency')throw new Error('当前身份暂不支持此功能')
  const result=config.useMock?mockStoreWorkspace(account,context):await request('/agency/store-workspace',{data:{assignmentId:context.assignmentId,contextId:context.id,storeId:context.storeId}})
  if(!result?.store?.id||!Array.isArray(result.staff)||!Array.isArray(result.approvals)||!Array.isArray(result.members)||!Array.isArray(result.owners)||!Array.isArray(result.allowedActions))throw new Error('门店信息暂时无法加载，请稍后重试')
  return {
    ...result,
    store:normalizeStore(result.store),
    staff:result.staff.map(normalizeStaff),
    members:result.members.map(normalizeStoreUser),
    owners:result.owners.map(normalizeCostoreOwner),
    childMembers:Array.isArray(result.childMembers)?result.childMembers:[],
    allowedActions:normalizeWorkspaceActions(result.allowedActions),
  }
})}
export function saveBusinessCoach(contextId,storeId,id,draft,idempotencyKey){return withBusinessContext(contextId,'agency:store-management',async(account,context)=>{
  const name=String(draft.name||'').trim(),loginAccount=String(draft.loginAccount||'').trim()
  const password=String(draft.password||'')
  if((!id&&!password)||(password&&(password.length<6||password.length>32||/\s/.test(password))))throw new Error('请设置6—32位无空格密码')
  if(!name||Array.from(name).length>24)throw new Error('请输入1—24字健脑官姓名')
  if(!/^[a-zA-Z0-9_-]{4,32}$/.test(loginAccount))throw new Error('登录账号为4—32位字母、数字、下划线或短横线')
  if(!id&&!idempotencyKey)throw new Error('请完整填写信息后再提交')
  if(!config.useMock){
    const result=await request(`/stores/${encodeURIComponent(storeId)}/coaches${id?`/${encodeURIComponent(id)}`:''}`,{method:id?'PATCH':'POST',data:{name,loginAccount,...(password?{loginPassword:password,password}:{}),version:draft.version,idempotencyKey,contextId:context.id}})
    return result?.coach?{...result,coach:normalizeStaff(result.coach)}:result
  }
  const state=mockBusinessState(account,context);if(storeId!==state.store.id)throw new Error('您无权管理此门店')
  const fingerprint=JSON.stringify({id,name,loginAccount,version:draft.version}),previous=state.operations.get(idempotencyKey)
  if(previous){if(previous.fingerprint!==fingerprint)throw new Error('信息已变化，请刷新后重新提交');return mockClone(previous.result)}
  const old=id?state.staff.find(item=>item.id===id):null
  if(id&&(!old||old.version!==draft.version))throw new Error('健脑官资料已更新，请刷新后重试')
  if(state.staff.some(item=>item.id!==id&&item.loginAccount===loginAccount&&!item.layoutSample))throw new Error('登录账号已存在')
  const coach={id:id||`demo-coach-${state.staff.length+1}`,name,loginAccount,status:'ACTIVE',invitationStatus:'ACTIVE',credentialSet:!!password||!!old?.credentialSet,layoutSample:false,version:(old?.version||0)+1}
  if(old)state.staff[state.staff.indexOf(old)]=coach;else state.staff.push(coach)
  state.version++;const result={coach:mockClone(coach),mockOnly:true};state.operations.set(idempotencyKey,{fingerprint,result});saveMockBusinessState(account,context);return result
})}
export function saveBusinessStore(contextId,storeId,draft){return withBusinessContext(contextId,'agency:store-management',async(account,context)=>{
  const profile=draft.managerName!=null
  const managerName=String(draft.managerName||'').trim(),name=String(draft.storeName||draft.name||'').trim(),address=String(draft.address||'').trim(),contact=String(draft.contact||'').trim()
  const regionNames=Array.isArray(draft.regionNames)?draft.regionNames:[],regionCodes=Array.isArray(draft.regionCodes)?draft.regionCodes:[]
  if(profile){
    // store.id 是店长用户 ID，bootstrap.storeId / entityId / assignmentId 可能不是同一个值。
    // 当前上下文已是本店单店代理时，不再做 ID 强等校验，由服务端按 contextId 鉴权。
    if(context.agencyType!=='STORE')throw new Error('仅本店单店代理可编辑门店信息')
    if(!managerName||Array.from(managerName).length>30)throw new Error('请填写1—30字姓名')
    if(!name||Array.from(name).length>60)throw new Error('请填写1—60字门店名称')
    if(!/^1\d{10}$/.test(contact))throw new Error('请填写正确联系手机号')
    if(regionNames.length!==3||regionCodes.length!==3)throw new Error('请选择门店地区')
    if(!address||Array.from(address).length>200)throw new Error('请填写1—200字门店地址')
    if(!Number.isFinite(draft.feeAmount)||draft.feeAmount<0)throw new Error('请输入合店费用')
  }else{
    if(!name||Array.from(name).length>60||!address||Array.from(address).length>200)throw new Error('请填写有效门店名称与地址')
    if(contact&&!/^1\d{10}$/.test(contact))throw new Error('请填写正确联系手机号')
  }
  if(!config.useMock)return request(`/stores/${encodeURIComponent(storeId)}`,{method:'PATCH',data:{...(profile?{managerName,name,regionNames,regionCodes,feeAmount:draft.feeAmount,storefrontAssetId:draft.storefrontAssetId||''}:{name}),address,contact,version:draft.version,contextId:context.id}})
  const state=mockBusinessState(account,context);if(state.store.id!==storeId||state.store.version!==draft.version)throw new Error('门店资料已变化或无权访问')
  if(profile){
    const minimum=Number(state.store.minimumFeeAmount)
    if(Number.isFinite(minimum)&&draft.feeAmount<minimum)throw new Error('合店费用不能低于当前报价')
    const asset=draft.storefrontAssetId?mockProfileState(account).assets.get(draft.storefrontAssetId):null
    if(draft.storefrontAssetId&&asset?.purpose!=='storefront')throw new Error('请上传门头照')
    if(!draft.storefrontAssetId&&!state.store.storefrontUrl)throw new Error('请上传门头照')
    state.store={...state.store,managerName,name,storeName:name,address,contact,regionNames,regionCodes,feeAmount:draft.feeAmount,storefrontAssetId:draft.storefrontAssetId||state.store.storefrontAssetId||'',storefrontUrl:draft.storefrontUrl||state.store.storefrontUrl||'',version:state.store.version+1}
  }else state.store={...state.store,name,address,contact,version:state.store.version+1}
  state.version++;saveMockBusinessState(account,context);return {store:mockClone(state.store),mockOnly:true}
})}
export function removeBusinessCoach(contextId,storeId,id,version){return withBusinessContext(contextId,'agency:store-management',async(account,context)=>{
  if(!id)throw new Error('未找到该健脑官，请刷新后重试')
  if(!config.useMock){
    try{return await request(`/stores/${encodeURIComponent(storeId)}/coaches/${encodeURIComponent(id)}`,{method:'DELETE',data:{version,contextId:context.id}})}
    catch(reason){if(reason?.statusCode===404||reason?.status===404)throw new Error('该健脑官已不存在，请刷新后重试');throw reason}
  }
  const state=mockBusinessState(account,context);if(storeId!==state.store.id)throw new Error('您无权管理此门店')
  const index=state.staff.findIndex(item=>item.id===id)
  if(index<0||state.staff[index].version!==version)throw new Error('健脑官资料已更新，请刷新后重试')
  state.staff.splice(index,1);state.version++;saveMockBusinessState(account,context);return {removed:true,mockOnly:true}
})}
export function decideBusinessApplication(contextId,storeId,id,{decision,reason,version,idempotencyKey}){return withBusinessContext(contextId,'agency:store-management',async(account,context)=>{
  const text=String(reason||'').trim();if(!['APPROVE','REJECT'].includes(decision)||!idempotencyKey)throw new Error('审批信息有误，请重新选择审核结果')
  if((decision==='REJECT'&&!text)||Array.from(text).length>200)throw new Error('拒绝申请须填写1—200字原因')
  if(!config.useMock)return request(`/applications/${encodeURIComponent(id)}/decisions`,{method:'POST',data:{decision,reason:text,version,idempotencyKey,contextId:context.id,storeId}})
  const state=mockBusinessState(account,context);if(state.store.id!==storeId)throw new Error('您暂无该门店的审批权限')
  const fingerprint=JSON.stringify({id,decision,text,version}),previous=state.operations.get(idempotencyKey)
  if(previous){if(previous.fingerprint!==fingerprint)throw new Error('申请信息已变化，请刷新后重新审核');return mockClone(previous.result)}
  const application=state.approvals.find(item=>item.id===id);if(!application||application.version!==version||application.status!=='PENDING')throw new Error('申请状态已变化，请刷新后重试')
  const approved=decision==='APPROVE'
  if(application.type==='COSTORE'){
    if(application.paymentStatus!=='PAID')throw new Error('合店申请须付款成功后才能审核')
    application.status=approved?'APPROVED':'REJECTED'
    const own=mockExclusiveState(account).applications.find(item=>item.id===id)
    if(own){own.applicationStatus=application.status;own.reviewedAt=new Date().toISOString();own.rejectionReason=text;if(!approved)own.refundStatus='PENDING';saveMockExclusiveState(account)}
    if(!approved)application.refundStatus='PENDING'
  }else if(application.type==='TRANSFER'){
    const side=application.direction==='IN'||application.bucket==='transfer-in'?'targetApprovalStatus':'sourceApprovalStatus'
    if(application[side]&&application[side]!=='PENDING')throw new Error('本方已审核，请等待对方门店处理')
    application[side]=approved?'APPROVED':'REJECTED'
    application.status=!approved?'REJECTED':application.sourceApprovalStatus==='APPROVED'&&application.targetApprovalStatus==='APPROVED'?'APPROVED':'PENDING'
  }else application.status=approved?'APPROVED':'REJECTED'
  application.reason=text;application.reviewedAt=new Date().toISOString();application.version++;state.version++
  const result={status:application.status,nextStep:application.type==='TRANSFER'?'转店须转出和转入双方同意；实际归属迁移由服务端执行。':!approved?'合店已拒绝，退款结果以支付服务回执为准。':'门店审核已记录，合同与权益状态以服务端结果为准。',mockOnly:true};state.operations.set(idempotencyKey,{fingerprint,result});saveMockBusinessState(account,context);return result
})}

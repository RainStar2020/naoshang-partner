import { getSession, request } from "./api";
import { storeDisplayAddress, storePhotoUrl } from "../features/store-display";

const fail = (message) => {
  throw new Error(message);
};

function account() {
  const session = getSession(),
    user = session?.user;
  if (!user?.id) fail("请先登录");
  return { id: user.id, token: session.token };
}

function checkAccount(snapshot) {
  const session = getSession();
  if (session?.user?.id !== snapshot.id || session?.token !== snapshot.token)
    fail("登录账号已变化，请重新加载");
}

export function partnerContextId() {
  return `partner:${account().id}`;
}

export function identityOfContextId(contextId) {
  const prefix = String(contextId || "").split(":")[0];
  return (
    {
      wholesale: "partner",
      partner: "partner",
      agency: "agent",
      costore: "costore",
    }[prefix] || "partner"
  );
}

export function redemptionContextIdOf(explicit) {
  const value = String(explicit || "").trim();
  if (value) return value;
  const pages = globalThis.getCurrentPages?.();
  const pageContextId = pages?.[pages.length - 1]?.options?.contextId;
  return String(pageContextId || "").trim() || partnerContextId();
}

function partnerRoleDisplay(value) {
  const text = String(value || "");
  return text === "合伙人" ? "批发商" : text;
}

export function withdrawalIdentityOf(item) {
  const identity = ["partner", "agent", "costore"].includes(item?.identity)
    ? item.identity
    : identityOfContextId(item?.contextId || item?.applicantRole);
  const labels = { partner: "批发商", agent: "俱乐部", costore: "健脑官" };
  return {
    identity,
    identityLabel: partnerRoleDisplay(
      item?.identityLabel || item?.applicantRoleLabel || labels[identity],
    ),
    identityScopeLabel: item?.identityScopeLabel
      ? String(item.identityScopeLabel)
      : "",
  };
}

export function redemptionNoOf(item) {
  return String(item?.redemptionNo || item?.redemptionId || item?.id || "");
}

function points(value, { allowNegative = false } = {}) {
  if (value == null || value === "") return null;
  const result = Number(value);
  return Number.isFinite(result) && (allowNegative || result >= 0)
    ? result
    : null;
}


export function maskBankNumber(value) {
  const digits = String(value || "").replaceAll(" ", "");
  if (!/^\d{16,19}$/.test(digits)) return "";
  return `**** **** **** ${digits.slice(-4)}`;
}

function compactBody(data) {
  return Object.fromEntries(
    Object.entries(data || {}).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

export async function registerPartnerPayee(input = {}, contextId) {
  const current = account();
  const accountType = String(input.accountType || "").trim();
  const name = String(input.name || "").trim();
  const bankName = String(input.bankName || "").trim();
  const bankNumber = String(input.bankNumber || "").replaceAll(" ", "");
  if (
    !["PERSONAL", "COMPANY"].includes(accountType) ||
    !name ||
    name.length > 60 ||
    !bankName ||
    bankName.length > 60 ||
    !/^\d{16,19}$/.test(bankNumber)
  )
    fail("请完善收款人、开户行及银行卡号");
  const result = await request("/wallet/payees", {
    method: "POST",
    data: compactBody({
      accountType,
      name,
      bankName,
      bankNumber,
      contextId: redemptionContextIdOf(contextId),
    }),
  });
  checkAccount(current);
  if (!result?.payeeToken) fail("收款账户保存未完成，请检查信息后重试");
  // The API only returns {payeeToken}. Never keep or invent a full card number.
  return { payeeToken: String(result.payeeToken) };
}

export async function createPartnerWithdrawalQuote(
  pointsInput,
  contextId,
  payeeToken,
) {
  const current = account();
  const resolvedContextId = redemptionContextIdOf(contextId);
  const amount = Number(pointsInput);
  if (!Number.isFinite(amount) || amount <= 0) fail("请输入兑换积分");
  const result = await request("/wallet/withdrawal-quotes", {
    method: "POST",
    data: compactBody({
      points: amount,
      amount,
      contextId: resolvedContextId,
      payeeToken: payeeToken ? String(payeeToken) : undefined,
    }),
  });
  checkAccount(current);
  const id = result?.id || result?.quoteId;
  if (!id) fail("提现报价未完成，请稍后重试");
  return {
    ...result,
    id: String(id),
    quoteId: String(id),
    points: Number.isFinite(Number(result.points)) ? Number(result.points) : amount,
    availablePoints:
      result.availablePoints == null || result.availablePoints === ""
        ? null
        : Number(result.availablePoints),
    expiresAt: result.expiresAt ?? null,
  };
}

function store(value) {
  if (!value || typeof value !== "object" || !value.id || !value.name)
    return null;
  return {
    id: String(value.id),
    storeNo: String(value.storeNo || value.regionCode || ""),
    name: String(value.name),
    address: String(storeDisplayAddress(value) || value.address || ""),
    regionCode: String(value.regionCode || ""),
    imageUrl: String(
      storePhotoUrl(value) ||
        value.imageUrl ||
        value.storeImage ||
        value.coverUrl ||
        "",
    ),
    manager:
      value.manager && typeof value.manager === "object"
        ? {
            id: String(value.manager.id || ""),
            name: String(value.manager.name || ""),
            phone: String(value.manager.phone || ""),
          }
        : null,
  };
}

export async function getPartnerPointsOptions(contextId) {
  const current = account();
  const resolvedContextId = redemptionContextIdOf(contextId);
  const result = await request("/wallet/withdrawal-options", {
    data: { contextId: resolvedContextId },
  });
  checkAccount(current);
  if (
    !result ||
    points(result.totalPoints, {
      allowNegative: true,
    }) == null ||
    points(result.availablePoints, { allowNegative: true }) == null ||
    !Array.isArray(result.categories) ||
    !Array.isArray(result.pointRecords) ||
    !Array.isArray(result.allowedActions)
  )
    fail("积分数据格式异常");
  return {
    contextId: String(result.contextId || resolvedContextId),
    identity: String(result.identity || identityOfContextId(resolvedContextId)),
    identityLabel: partnerRoleDisplay(
      result.identityLabel ||
        withdrawalIdentityOf({ contextId: resolvedContextId }).identityLabel,
    ),
    totalPoints: Number(result.totalPoints),
    totalAvailable:
      points(result.totalAvailable, { allowNegative: true }),
    availablePoints: Number(result.availablePoints),
    exchangeRate: Number(result.exchangeRate) || 1,
    rateNote: String(result.rateNote || ""),
    minPoints: points(result.minPoints),
    maxPoints: points(result.maxPoints),
    allowedActions: result.allowedActions,
    disabledReason: result.disabledReason ? String(result.disabledReason) : "",
    hasNegativeBalance:
      result.hasNegativeBalance === true || Number(result.availablePoints) < 0,
    negativeBalanceHint: result.negativeBalanceHint
      ? String(result.negativeBalanceHint)
      : "",
    categories: result.categories.map((item) => ({
      key: String(item?.key || ""),
      label: String(item?.label || ""),
      points: points(item?.points, { allowNegative: true }) ?? 0,
    })),
    pointRecords: result.pointRecords.map((item) => ({
      id: String(item?.id || ""),
      category: String(item?.category || ""),
      source: String(item?.source || ""),
      points: points(item?.points, { allowNegative: true }) ?? 0,
      pointsLabel: String(item?.pointsLabel || ""),
      isNegative: item?.isNegative === true || Number(item?.points) < 0,
      direction: String(item?.direction || ""),
      user:
        item?.user && typeof item.user === "object"
          ? {
              displayId: String(item.user.displayId || ""),
              name: String(item.user.name || ""),
              phone: String(item.user.phone || ""),
            }
          : null,
      identity: String(
        item?.identity || identityOfContextId(resolvedContextId),
      ),
      identityLabel: partnerRoleDisplay(
        item?.identityLabel ||
          withdrawalIdentityOf({ contextId: resolvedContextId }).identityLabel,
      ),
      createdAt: item?.createdAt || null,
    })),
    identityBalances: Array.isArray(result.identityBalances)
      ? result.identityBalances
      : [],
  };
}

const exchangeIntentKey = (userId, contextId) => `naoshang-points-exchange:${userId}:${contextId}`;
export function getPendingPartnerExchange(contextId) {
  return uni.getStorageSync(exchangeIntentKey(account().id, redemptionContextIdOf(contextId))) || null;
}

export async function exchangePartnerPoints(
  pointsInput,
  idempotencyKey,
  contextId,
  identity,
  options = {},
) {
  const current = account();
  const resolvedContextId = redemptionContextIdOf(contextId);
  const amount = Number(pointsInput);
  if (!Number.isFinite(amount) || amount <= 0) fail("请输入兑换积分");
  if (!idempotencyKey) fail("提交编号缺失，请重试");
  const storageKey = exchangeIntentKey(current.id, resolvedContextId);
  const pending = uni.getStorageSync(storageKey);
  const requestIdentity = identity || identityOfContextId(resolvedContextId);
  const requestPayeeToken = options.payeeToken ? String(options.payeeToken) : "";
  if (pending && (pending.points !== amount || pending.idempotencyKey !== idempotencyKey || pending.identity !== requestIdentity || String(pending.payeeToken || "") !== requestPayeeToken))
    fail("上一笔兑换结果待确认，请先查看记录或重试原请求");
  uni.setStorageSync(storageKey, {points: amount, idempotencyKey, identity: requestIdentity, payeeToken: requestPayeeToken});
  try {
    const quote = await createPartnerWithdrawalQuote(
      amount,
      resolvedContextId,
      options.payeeToken,
    );
    checkAccount(current);
    const result = await request("/wallet/withdrawals", {
      method: "POST",
      data: compactBody({
        quoteId: quote.id,
        idempotencyKey,
        contextId: resolvedContextId,
      }),
    });
    checkAccount(current);
    if (!result || typeof result !== "object")
      fail("兑换结果异常，请稍后查看记录");
    const status = String(result.status || "");
    if (
      ![
        "PENDING_REVIEW",
        "PENDING_SETTLEMENT",
        "SUCCEEDED",
        "COMPLETED",
        "APPLIED",
        "DEMO_APPLIED",
      ].includes(status)
    ) {
      fail("兑换结果待确认，请稍后查看记录");
    }
    const id = result.redemptionId || result.withdrawalId || result.id;
    if (!id) fail("兑换回执不完整，请稍后查看记录");
    uni.removeStorageSync(storageKey);
    return {
      ...result,
      status,
      redemptionId: String(id),
      redemptionNo: redemptionNoOf({ ...result, redemptionId: id }),
      withdrawalId: String(id),
      contextId: String(result.contextId || resolvedContextId),
      identity: String(result.identity || identityOfContextId(resolvedContextId)),
      identityLabel: partnerRoleDisplay(
        result.identityLabel ||
          withdrawalIdentityOf({ contextId: resolvedContextId }).identityLabel,
      ),
    };
  } catch (error) {
    checkAccount(current);
    if ([400, 422].includes(error?.statusCode)) uni.removeStorageSync(storageKey);
    throw error;
  }
}

export async function getPartnerStoreBindingOptions() {
  const current = account(),
    contextId = `partner:${current.id}`;
  const result = await request("/partner/store-binding-options", {
    data: { contextId },
  });
  checkAccount(current);
  if (
    !result ||
    result.accountId !== current.id ||
    result.contextId !== contextId ||
    !Array.isArray(result.stores) ||
    !Array.isArray(result.allowedActions)
  )
    fail("门店数据格式异常");
  const stores = result.stores.map(store).filter(Boolean);
  const boundStore =
    result.boundStore == null ? null : store(result.boundStore);
  if (result.boundStore != null && !boundStore) fail("已绑定门店数据格式异常");
  const headquarters = result.headquarters?.id
    ? {
        id: String(result.headquarters.id),
        name: String(result.headquarters.name || "总部服务"),
        note: String(
          result.headquarters.note ||
            result.headquarters.description ||
            "当前门店由总部统一服务",
        ),
        imageUrl: String(
          storePhotoUrl(result.headquarters) ||
            result.headquarters.imageUrl ||
            result.headquarters.storeImage ||
            result.headquarters.coverUrl ||
            "",
        ),
        storeNo: String(result.headquarters.storeNo || ""),
        address: String(
          storeDisplayAddress(result.headquarters) ||
            result.headquarters.address ||
            "",
        ),
        manager:
          result.headquarters.manager &&
          typeof result.headquarters.manager === "object"
            ? {
                id: String(result.headquarters.manager.id || ""),
                name: String(result.headquarters.manager.name || ""),
                phone: String(result.headquarters.manager.phone || ""),
              }
            : null,
      }
    : null;
  return {
    contextId,
    headquarters,
    stores,
    boundStore,
    allowedActions: result.allowedActions,
  };
}

export async function bindPartnerStore(storeId, idempotencyKey) {
  const current = account(),
    contextId = `partner:${current.id}`,
    target = String(storeId || "").trim();
  if (!target) fail("请选择门店");
  if (!idempotencyKey) fail("提交编号缺失，请重试");
  const result = await request("/partner/store-binding", {
    method: "POST",
    data: { contextId, storeId: target, idempotencyKey },
  });
  checkAccount(current);
  const bound = store(result?.store);
  if (
    result?.status !== "BOUND" ||
    !result.bindingId ||
    !result.operationId ||
    !bound
  )
    fail("门店绑定回执异常，请稍后刷新确认");
  return { ...result, store: bound };
}

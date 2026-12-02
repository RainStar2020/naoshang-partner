import { getApiBaseUrl } from "./apiTarget.js";

let baseURL = getApiBaseUrl();
// #ifdef H5
// 本地开发走 Vite 代理，避免后端跨域方法限制影响 PUT/PATCH/DELETE。
if (import.meta.env.DEV) {
  baseURL = "/backend-api";
}
// #endif

export const config = {
  // @deprecated mock 已废弃，禁止重新开启；新功能统一走真实接口，详见 src/services/mock/README.md
  useMock: false,
  mockWholesalePartnerStatus: "NONE",
  baseURL,
  timeout: 30000,
  previewAllExclusiveFeatures: false,
  previewAllBusinessFeatures: false,
  // Prefetch pressure control while APIs/DB are slow.
  // current: warm me + bootstrap only; workspace tools stay minimal.
  // full: also warm catalog + all module overviews + broader tool reports.
  prefetchMode: "current",
  // Public H5 origin for invite-register and agency-application deep links.
  // Content page shareUrl still uses the complete URL returned by the API.
  // Empty would fall back to the current browser origin on H5.
  h5PublicOrigin: "https://nao.mornix.net",
};

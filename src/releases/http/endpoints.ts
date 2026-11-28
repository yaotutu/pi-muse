import { z } from "zod";
import { androidReleaseManifest } from "./android-release-contract.js";
import type { EndpointSpec } from "../../http/contracts/endpoint-spec.js";

export const androidUpdateEndpoints: EndpointSpec[] = [
  // ---- Android 更新镜像 ----
  {
    operationId: "getLatestAndroidUpdate", method: "get", path: "/updates/android/latest", tag: "应用更新", summary: "读取已同步的 Android 正式版",
    auth: false, response: androidReleaseManifest,
    hint: "无需登录。返回镜像上的已校验安装包和同源下载路径。没有已同步版本返回 503，并在后台尝试同步。",
  },
  {
    operationId: "refreshAndroidUpdate", method: "post", path: "/updates/android/refresh", tag: "应用更新", summary: "通知服务端同步 Android 正式版",
    auth: false, successStatus: 202, response: z.object({ accepted: z.literal(true) }),
    hint: "只接受发布提醒。同步来源固定为官方 GitHub 仓库，服务端不使用请求中的地址、内容或凭据；重复通知会合并。",
  },
  {
    operationId: "downloadAndroidUpdate", method: "get", path: "/updates/android/apk/:tag/:name", tag: "应用更新", summary: "下载指定版本的 Android 安装包",
    auth: false, response: z.string(), responseContentType: "application/vnd.android.package-archive",
    hint: "下载已同步版本的完整 APK。包名和版本只接受发布清单中的值，不存在返回 404。",
  },
];

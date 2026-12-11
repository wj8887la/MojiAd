// 搜狗输入法 iOS 去广告 + 会员/皮肤解锁（Loon / Quantumult X 通用）
// 零个人信息：不含任何账号、token、cookie；只改写本机收到的响应字段。
//
// 两条通道：
// 1) sec.sginput.qq.com/q —— 加密广告下发通道。选择性拦截：仅当请求
//    Content-Type 为 application/octet-stream（二进制广告载荷）时回 404，
//    其余请求原样放行（思路源自 zirawell/R-Store 的 sougou.js）。
// 2) 会员/皮肤/首页等明文 JSON 接口 —— 递归改写已存在的会员与皮肤字段：
//    会员状态置真、到期时间推到 2099、皮肤 vipOnly 关闭、已购标记置真、
//    广告数组清空、推广入口（游戏中心/福利/看广告等）剔除。
//    只改已存在的字段，不凭空造字段，避免误伤价格/等级等无关数值。
//
// 键盘左上角 S logo：它是键盘本地内置的菜单/设置入口（皮肤/本地资源绘制，
// 工具栏管理里不可移除），不是网络下发的图片，网络层无法保证去掉。
// 本脚本做网络层最大努力：配置 JSON 里若有 logo 显示开关置假、logo/品牌
// 图片字段清空、工具栏条目中 logo 类条目剔除——配置下发的那部分能清；
// 仍显示即本地资源，只能靠简洁模式（隐藏整条工具栏）或极简皮肤淡化。
//
// 效果边界：解锁的是客户端本地校验（会员显示、皮肤已购态、去广告开关）；
// 服务端二次校验的权益（汪汪豆余额、付费皮肤服务端下发、云同步额度等）
// 不保证，见 README。

(function () {
  var url = ($request && $request.url) || "";

  // —— 通道 1：加密广告载荷选择性 404 ——
  if (/^https?:\/\/sec\.sginput\.qq\.com\/q/.test(url)) {
    var headers = ($request && $request.headers) || {};
    var ct = headers["Content-Type"] || headers["content-type"] || "";
    if (ct.indexOf("application/octet-stream") !== -1) {
      if (typeof $loon !== "undefined") {
        $done({ response: { status: 404, headers: {}, body: "" } });
      } else {
        $done({ status: "HTTP/1.1 404 Not Found" });
      }
    } else {
      $done({});
    }
    return;
  }

  // —— 通道 2：明文 JSON 字段改写 ——
  var body = $response && $response.body;
  if (!body || typeof body !== "string") { $done({}); return; }
  var trimmed = body.replace(/^\s+/, "");
  if (trimmed.charAt(0) !== "{" && trimmed.charAt(0) !== "[") { $done({}); return; }

  var obj;
  try { obj = JSON.parse(body); } catch (e) { $done({}); return; }
  if (!obj || typeof obj !== "object") { $done({}); return; }

  var EXP_SEC = 4102444800;      // 2100-01-01
  var EXP_MS = 4102444800000;
  var EXP_STR = "2099-12-31 23:59:59";

  // 保持原值类型地置真/置假（bool / 0-1 / "0"-"1"）
  function setBoolLike(node, key, truthy) {
    var v = node[key];
    if (typeof v === "boolean") node[key] = truthy;
    else if (typeof v === "number" && (v === 0 || v === 1)) node[key] = truthy ? 1 : 0;
    else if (typeof v === "string" && (v === "0" || v === "1")) node[key] = truthy ? "1" : "0";
    // 其他类型/取值不动，避免误伤
  }
  function isBoolLike(v) {
    return typeof v === "boolean" || v === 0 || v === 1 || v === "0" || v === "1";
  }

  // 会员状态：置真
  var VIP_TRUE = /^(is_?vip|is_?svip|vip_?status|svip_?status|is_?member|member_?status|is_?premium|premium_?status|vip_?flag|member_?flag|has_?vip|vip_?valid|is_?vip_?valid)$/i;
  // 会员类型/等级：至少 1（已有更高值不降）
  var VIP_TYPE = /^(vip_?type|member_?type|new_?vip_?type|vip_?level|member_?level|svip_?type)$/i;
  // 到期时间：推到 2099（仅会员语境键名）
  var VIP_EXPIRE = /(vip|member|svip).*(expire|expiry|end|deadline|valid)|(expire|expiry|end).*(vip|member|svip)/i;
  var EXPIRE_GENERIC = /^(expire_?time|expire_?at|expiry_?time|expire_?date|valid_?until|end_?time)$/i;
  // 已过期标记：置假
  var EXPIRED = /^(is_?expired|expired|vip_?expired|is_?expire)$/i;
  // 皮肤/商品：会员专属关闭
  var VIP_ONLY = /^(vip_?only|is_?vip_?only|need_?vip|vip_?required|require_?vip|member_?only|is_?member_?only)$/i;
  // 皮肤/商品：已购/已解锁/可用 置真（payment 为安卓版皮肤已购字段，见 SogouSkin 系模块）
  var OWNED = /^(payment|is_?paid|has_?paid|purchased|is_?purchased|is_?buy|has_?bought|bought|owned|is_?owned|is_?free|free|unlock|unlocked|is_?unlock|is_?unlocked|can_?use|usable|is_?downloaded|downloaded)$/i;
  // 广告开关：置假
  var AD_FLAG = /^(show_?ad|ad_?show|is_?ad|has_?ad|ad_?enable|enable_?ad|show_?ads|need_?ad|watch_?ad)$/i;
  // 广告数组：清空（键名须含 ad/banner/popup/splash/promotion 语义）
  var AD_ARRAY = /(^|_)(ads?|advert\w*|banners?|popups?|splash\w*|promotions?|promo)(_|$|list|items|data)/i;

  // S logo 显示开关：置假（配置下发语境）
  var LOGO_FLAG = /^(show_?logo|logo_?show|logo_?visible|show_?s_?logo|s_?logo_?show|show_?brand|brand_?show|logo_?enable|enable_?logo|show_?toolbar_?logo|toolbar_?logo_?show|show_?sogou_?logo|sogou_?logo_?show)$/i;
  // S logo / 品牌图片字段：清空（仅字符串 URL/路径值）
  var LOGO_URL = /^(logo_?url|logo_?icon|logo_?img|logo_?image|brand_?logo|s_?logo|sogou_?logo|toolbar_?logo|logo_?path)$/i;

  // 推广入口剔除（仅数组条目的名称命中时）
  var ENTRY_DROP = /游戏中心|福利中心|领汪汪豆|看广告|免费领|广告|推广|抽奖|红包雨|赚钱|金币任务/;
  // 工具栏 logo 条目剔除（条目 id/type/key/code/action 命中，或名称就是 S/搜狗logo）
  var ENTRY_LOGO_ID = /^(sogou_?logo|s_?logo|logo|brand|toolbar_?logo|menu_?logo)$/i;
  var ENTRY_LOGO_NAME = /^(S|搜狗logo|搜狗图标)$/i;

  var budget = 30000;
  function walk(node, depth) {
    if (budget-- <= 0 || depth > 14 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
      return;
    }
    // 本节点是否有会员语境（决定通用 expire 键是否改写）
    var hasVipCtx = false;
    for (var k0 in node) {
      if (/vip|member|svip|premium/i.test(k0)) { hasVipCtx = true; break; }
    }
    for (var key in node) {
      var v = node[key];
      if (Array.isArray(v) && AD_ARRAY.test(key)) {
        node[key] = [];
        continue;
      }
      if (v !== null && typeof v === "object") {
        // 入口数组：剔除推广条目
        if (Array.isArray(v) && v.length && typeof v[0] === "object" && v[0] !== null) {
          node[key] = v.filter(function (it) {
            if (!it || typeof it !== "object") return true;
            var name = it.title || it.name || it.text || it.label || "";
            if (typeof name === "string" && (ENTRY_DROP.test(name) || ENTRY_LOGO_NAME.test(name.replace(/\s+/g, "")))) return false;
            var ident = it.id || it.type || it.key || it.code || it.action || "";
            if (typeof ident === "string" && ENTRY_LOGO_ID.test(ident)) return false;
            return true;
          });
        }
        walk(node[key], depth + 1);
        continue;
      }
      if (LOGO_FLAG.test(key) && isBoolLike(v)) setBoolLike(node, key, false);
      else if (LOGO_URL.test(key) && typeof v === "string" && v) node[key] = "";
      else if (VIP_TRUE.test(key) && isBoolLike(v)) setBoolLike(node, key, true);
      else if (VIP_ONLY.test(key) && isBoolLike(v)) setBoolLike(node, key, false);
      else if (OWNED.test(key) && isBoolLike(v)) setBoolLike(node, key, true);
      else if (AD_FLAG.test(key) && isBoolLike(v)) setBoolLike(node, key, false);
      else if (EXPIRED.test(key) && isBoolLike(v)) setBoolLike(node, key, false);
      else if (VIP_TYPE.test(key)) {
        if (typeof v === "number" && v < 1) node[key] = 1;
        else if (typeof v === "string" && /^\d+$/.test(v) && parseInt(v, 10) < 1) node[key] = "1";
      } else if (VIP_EXPIRE.test(key) || (hasVipCtx && EXPIRE_GENERIC.test(key))) {
        if (typeof v === "number" && v > 0) node[key] = v > 1e12 ? EXP_MS : EXP_SEC;
        else if (typeof v === "string" && /\d{4}-\d{2}-\d{2}/.test(v)) node[key] = EXP_STR;
        else if (typeof v === "string" && /^\d{10,13}$/.test(v)) node[key] = v.length > 10 ? String(EXP_MS) : String(EXP_SEC);
      }
    }
  }
  walk(obj, 0);
  $done({ body: JSON.stringify(obj) });
})();

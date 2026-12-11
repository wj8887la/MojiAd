// 搜狗输入法 iOS 去广告 + 会员/皮肤解锁（Loon / Quantumult X 通用）v2
// 零个人信息：不含任何账号、token、cookie；只改写本机收到的响应字段。
//
// 通道 1) sec.sginput.qq.com/q —— 加密广告下发。仅 octet-stream 二进制
//   广告载荷回 404，其余放行（思路源自 zirawell/R-Store）。
// 通道 2) 明文 JSON（皮肤商城 H5 / 会员 / 首页等）递归改写：
//   - 皮肤商品节点（有 skinId/themeId，或价格+下载/名称）：价格置 0、
//     payment/已购/已解锁/可下载置真、vipOnly/需付费/锁定置假、
//     缺失的 payment/vipOnly/newVipType 补齐（安卓 SogouSkin 系三字段）、
//     下载地址 download.sginput.qq.com 重写到 srv.ios.shouji.sogou.com
//     （安卓版同理重写到 srv.android；原域名已停服下发皮肤包）。
//   - 会员状态置真、到期推 2099、广告数组清空、推广入口剔除、
//     配置下发的 S logo 字段净化（本地内置 S 入口网络层去不掉）。
//   - 字符串里嵌套的 JSON、JSONP 包裹同样处理。
// 键盘云联想/云词库通道直接放行，不改写。
//
// 效果边界：解锁客户端本地校验（已购态、价格、下载按钮）。若服务端在
// 下载时二次校验账号资产（签名 URL / 资产接口认真实购买记录），本地
// 改字段变不出授权，皮肤包下不下来即属此列，见 SOGOU.md。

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

  // 键盘云联想/云词库：放行，避免误伤候选词
  if (/ws-keyboard|cloud_?input|input_?cloud/i.test(url) ||
      /^https?:\/\/input\./i.test(url)) { $done({}); return; }

  // —— 通道 2：明文 JSON 字段改写 ——
  var body = $response && $response.body;
  if (!body || typeof body !== "string") { $done({}); return; }
  var trimmed = body.replace(/^\s+/, "");
  var jsonp = null;
  var m = trimmed.match(/^([A-Za-z_$][\w$]*)\s*\(([\s\S]*)\)\s*;?\s*$/);
  var jsonText = trimmed;
  if (trimmed.charAt(0) !== "{" && trimmed.charAt(0) !== "[") {
    if (m) { jsonp = m[1]; jsonText = m[2]; }
    else { $done({}); return; }
  }

  var obj;
  try { obj = JSON.parse(jsonText); } catch (e) { $done({}); return; }
  if (!obj || typeof obj !== "object") { $done({}); return; }

  var EXP_SEC = 4102444800;      // 2100-01-01
  var EXP_MS = 4102444800000;
  var EXP_STR = "2099-12-31 23:59:59";

  // 强制置真/置假，保持原类型（bool / 数字 / 数字字符串）；枚举值不止
  // 0/1 时同样改（payment=2 之类），这是 v1 改不动皮肤的原因之一。
  function forceBool(node, key, truthy) {
    var v = node[key];
    if (typeof v === "boolean") node[key] = truthy;
    else if (typeof v === "number") node[key] = truthy ? 1 : 0;
    else if (typeof v === "string" && /^-?\d+$/.test(v)) node[key] = truthy ? "1" : "0";
    else if (typeof v === "string" && /^(true|false)$/i.test(v)) node[key] = truthy ? "true" : "false";
  }
  function isBoolLike(v) {
    return typeof v === "boolean" || typeof v === "number" ||
      (typeof v === "string" && (/^-?\d+$/.test(v) || /^(true|false)$/i.test(v)));
  }

  var VIP_TRUE = /^(is_?vip|is_?svip|vip_?status|svip_?status|is_?member|member_?status|is_?premium|premium_?status|vip_?flag|member_?flag|has_?vip|vip_?valid|is_?vip_?valid|vip_?free|is_?vip_?free|member_?free|is_?member_?free)$/i;
  var VIP_TYPE = /^(vip_?type|member_?type|new_?vip_?type|vip_?level|member_?level|svip_?type|new_?svip_?type)$/i;
  var VIP_EXPIRE = /(vip|member|svip).*(expire|expiry|end|deadline|valid)|(expire|expiry|end).*(vip|member|svip)/i;
  var EXPIRE_GENERIC = /^(expire_?time|expire_?at|expiry_?time|expire_?date|valid_?until|end_?time|valid_?time|deadline)$/i;
  var EXPIRED = /^(is_?expired|expired|vip_?expired|is_?expire)$/i;
  // 会员专属/需付费/锁定：置假
  var PAY_GATE = /^(vip_?only|is_?vip_?only|svip_?only|is_?svip_?only|need_?vip|vip_?required|require_?vip|member_?only|is_?member_?only|need_?pay|require_?pay|pay_?required|is_?charge|charge_?flag|need_?buy|need_?purchase|need_?unlock|is_?locked|locked|is_?lock|lock_?flag|is_?vip_?skin|vip_?skin|exclusive|is_?exclusive)$/i;
  // 已购/已解锁/可用/可下载：置真
  var OWNED = /^(payment|is_?paid|has_?paid|purchased|is_?purchased|is_?buy|has_?buy|has_?bought|bought|is_?bought|owned|is_?owned|has_?owned|is_?free|free|unlock|unlocked|is_?unlock|is_?unlocked|can_?use|usable|is_?downloaded|downloaded|can_?download|allow_?download|downloadable|is_?downloadable|has_?right|has_?permission|authorized|is_?authorized|is_?own|own_?flag|in_?assets|is_?asset)$/i;
  // 购买状态枚举（数字 1=已购；字符串 unpaid->paid）
  var BUY_STATUS = /^(buy_?status|purchase_?status|pay_?status|payment_?status|order_?status|own_?status|asset_?status)$/i;
  // 收费类型枚举：0=免费
  var CHARGE_TYPE = /^(charge_?type|pay_?type|price_?type|fee_?type|skin_?charge_?type)$/i;
  var AD_FLAG = /^(show_?ad|ad_?show|is_?ad|has_?ad|ad_?enable|enable_?ad|show_?ads|need_?ad|watch_?ad)$/i;
  var AD_ARRAY = /(^|_)(ads?|advert\w*|banners?|popups?|splash\w*|promotions?|promo)(_|$|list|items|data)/i;
  var LOGO_FLAG = /^(show_?logo|logo_?show|logo_?visible|show_?s_?logo|s_?logo_?show|show_?brand|brand_?show|logo_?enable|enable_?logo|show_?toolbar_?logo|toolbar_?logo_?show|show_?sogou_?logo|sogou_?logo_?show)$/i;
  var LOGO_URL = /^(logo_?url|logo_?icon|logo_?img|logo_?image|brand_?logo|s_?logo|sogou_?logo|toolbar_?logo|logo_?path)$/i;
  // 价格字段（仅皮肤/商品语境置 0，避免误伤会员套餐价展示以外的数值）
  var PRICE = /^(price|sale_?price|current_?price|pay_?price|real_?price|final_?price|discount_?price|original_?price|origin_?price|cost|coin|coins|need_?coin|price_?coin|wangwang_?coin|bean|beans|need_?bean|amount)$/i;
  var PRICE_TEXT = /^(price_?text|price_?str|price_?desc|price_?label)$/i;
  var BTN_TEXT = /^(btn_?text|button_?text|btn_?title|button_?title|action_?text|buy_?text)$/i;

  var ENTRY_DROP = /游戏中心|福利中心|领汪汪豆|看广告|免费领|广告|推广|抽奖|红包雨|赚钱|金币任务/;
  var ENTRY_LOGO_ID = /^(sogou_?logo|s_?logo|logo|brand|toolbar_?logo|menu_?logo)$/i;
  var ENTRY_LOGO_NAME = /^(S|搜狗logo|搜狗图标)$/i;

  function looksLikeSkin(node) {
    var hasId = false, hasPrice = false, hasDl = false, hasName = false, hasGate = false;
    for (var k in node) {
      if (/^(skin_?id|theme_?id|skin_?code|theme_?code)$/i.test(k)) hasId = true;
      else if (PRICE.test(k)) hasPrice = true;
      else if (/^(payment|vip_?only|need_?pay|is_?locked|charge_?type)$/i.test(k)) hasGate = true;
      else if (/download|package|skin_?url|theme_?url/i.test(k)) hasDl = true;
      else if (/^(name|title|skin_?name|theme_?name)$/i.test(k)) hasName = true;
    }
    return hasId || (hasPrice && (hasDl || hasName || hasGate)) ||
      (hasGate && (hasDl || hasName));
  }

  var budget = 60000;
  function walk(node, depth, skinCtx) {
    if (budget-- <= 0 || depth > 16 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walk(node[i], depth + 1, skinCtx);
      return;
    }
    var isSkin = skinCtx || looksLikeSkin(node);
    var hasVipCtx = false;
    for (var k0 in node) {
      if (/vip|member|svip|premium/i.test(k0)) { hasVipCtx = true; break; }
    }
    for (var key in node) {
      var v = node[key];
      if (Array.isArray(v) && AD_ARRAY.test(key)) { node[key] = []; continue; }
      if (v !== null && typeof v === "object") {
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
        walk(node[key], depth + 1, isSkin || /skin|theme|goods|product/i.test(key));
        continue;
      }
      // 字符串里嵌套的 JSON
      if (typeof v === "string" && v.length > 1 &&
          (v.charAt(0) === "{" || v.charAt(0) === "[")) {
        try {
          var inner = JSON.parse(v);
          if (inner && typeof inner === "object") {
            walk(inner, depth + 1, isSkin);
            node[key] = JSON.stringify(inner);
            continue;
          }
        } catch (e) { /* 不是 JSON，落到下面按普通字符串处理 */ }
      }
      // 下载地址：停服域名重写到 iOS 皮肤包域名（路径不变）
      if (typeof v === "string" && v.indexOf("download.sginput.qq.com") !== -1) {
        node[key] = v.replace(/download\.sginput\.qq\.com/g, "srv.ios.shouji.sogou.com");
        continue;
      }
      if (LOGO_FLAG.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (LOGO_URL.test(key) && typeof v === "string" && v) node[key] = "";
      else if (VIP_TRUE.test(key) && isBoolLike(v)) forceBool(node, key, true);
      else if (PAY_GATE.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (OWNED.test(key) && isBoolLike(v)) forceBool(node, key, true);
      else if (BUY_STATUS.test(key)) {
        if (isBoolLike(v)) forceBool(node, key, true);
        else if (typeof v === "string" && /unpaid|not_?buy|no_?buy|un_?purchased/i.test(v)) node[key] = "paid";
      }
      else if (CHARGE_TYPE.test(key) && isSkin && isBoolLike(v)) forceBool(node, key, false);
      else if (AD_FLAG.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (EXPIRED.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (isSkin && PRICE.test(key)) {
        if (typeof v === "number") node[key] = 0;
        else if (typeof v === "string" && /\d/.test(v)) node[key] = v.replace(/[\d.]+/g, "0");
      }
      else if (isSkin && PRICE_TEXT.test(key) && typeof v === "string" && /\d/.test(v)) {
        node[key] = "免费";
      }
      else if (isSkin && BTN_TEXT.test(key) && typeof v === "string" &&
               /购买|开通|解锁|¥|￥|汪汪豆/.test(v)) {
        node[key] = "立即使用";
      }
      else if (VIP_TYPE.test(key)) {
        if (typeof v === "number" && v < 1) node[key] = 1;
        else if (typeof v === "string" && /^\d+$/.test(v) && parseInt(v, 10) < 1) node[key] = "1";
      } else if (VIP_EXPIRE.test(key) || ((hasVipCtx || isSkin) && EXPIRE_GENERIC.test(key))) {
        if (typeof v === "number" && v > 0) node[key] = v > 1e12 ? EXP_MS : EXP_SEC;
        else if (typeof v === "string" && /\d{4}-\d{2}-\d{2}/.test(v)) node[key] = EXP_STR;
        else if (typeof v === "string" && /^\d{10,13}$/.test(v)) node[key] = v.length > 10 ? String(EXP_MS) : String(EXP_SEC);
      }
    }
    // 皮肤节点补齐缺失的已购三字段（服务端未购时常省略，客户端默认未购）
    if (isSkin && looksLikeSkin(node)) {
      if (!("payment" in node)) node.payment = 1;
      if (!("vipOnly" in node) && !("vip_only" in node)) node.vipOnly = false;
      if (!("newVipType" in node) && !("new_vip_type" in node)) node.newVipType = 1;
    }
  }
  // 不以 URL 关键词给全树打皮肤上下文（会误伤顶层价格/通用到期时间）；
  // 皮肤节点靠自身字段（skinId/价格+名称/下载/付费门）识别，容器键名
  // （skin/theme/goods/product）只向下传一层语境。
  walk(obj, 0, false);
  var out = JSON.stringify(obj);
  $done({ body: jsonp ? jsonp + "(" + out + ")" : out });
})();

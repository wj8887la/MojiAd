// 百度输入法 iOS 去广告 + 会员/皮肤解锁 v2（Loon / Quantumult X 通用）
// 零个人信息：不含账号/token/cookie，只改写本机响应字段。
// v2 修复（Abe 实测 VIP 页价格变 ¥0 但会员没解锁）：
//  1. MITM 扩到 *.baidu.com（旧版只解密 3 个域名，VIP 页数据走其他
//     百度域名时脚本看不到）；脚本触发扩到 mime 全路径 + 付费/订阅/
//     权益等关键词路径。
//  2. 非会员到期字段常为 0/空，旧版跳过不改，客户端判过期；v2 一律
//     推到 2099。会员状态字段全覆盖置真，缺失时在用户/会员节点补齐
//     isVip/isMember/vipStatus/到期等别名字段。
//  3. 会员套餐价不再置 0（IAP 套餐价改显示没用，还造成 ¥5.8 与 ¥0
//     不一致）；皮肤价格仍置 0。
//  4. H5 会员页内嵌 JSON（HTML 里 "isVip":0 之类）做保守文本改写。
// 边界：本地校验解锁；服务端二次校验的皮肤下载/会员真实权益
// （AI 额度、云同步等）变不出来。云联想/云词库放行不改。
(function () {
  var url = ($request && $request.url) || "";

  // 键盘云联想/云词库：放行，避免误伤候选词
  if (/ws-keyboard|cloud_?input|input_?cloud/i.test(url) ||
      /^https?:\/\/input\./i.test(url)) { $done({}); return; }

  var body = $response && $response.body;
  if (!body || typeof body !== "string") { $done({}); return; }

  var EXP_SEC = 4102444800;      // 2100-01-01
  var EXP_MS = 4102444800000;
  var EXP_STR = "2099-12-31 23:59:59";
  var urlVipCtx = /vip|member|privilege|equity|rights|benefit|user|profile|mine|account|personal|subscribe|pay/i.test(url);

  // —— H5 页面内嵌数据：保守改写已知会员字段（JSON 形态）——
  var trimmed = body.replace(/^\s+/, "");
  if (trimmed.charAt(0) === "<") {
    if (!/"(is_?vip|is_?member|vip_?status|member_?status|vip_?type|member_?type)"/i.test(body)) {
      $done({}); return;
    }
    var html = body
      .replace(/("(?:is_?vip|is_?member|is_?svip|has_?vip|vip_?status|member_?status|svip_?status|vip_?type|member_?type|new_?vip_?type)"\s*:\s*)0(?=[,\s}])/gi, "$11")
      .replace(/("(?:is_?vip|is_?member|is_?svip|has_?vip)"\s*:\s*)false/gi, "$1true")
      .replace(/("(?:vip_?only|is_?vip_?only|need_?vip|need_?pay|is_?locked)"\s*:\s*)1(?=[,\s}])/gi, "$10")
      .replace(/("(?:vip_?only|is_?vip_?only|need_?vip|need_?pay|is_?locked)"\s*:\s*)true/gi, "$1false")
      .replace(/("[\w]*(?:vip|member)[\w]*(?:expire|expiry|end)[\w]*"\s*:\s*)0(?=[,\s}])/gi, "$1" + EXP_SEC);
    $done(html === body ? {} : { body: html });
    return;
  }

  // —— 明文 JSON 字段改写 ——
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

  // 会员状态：is/has/can/valid/active/open/free + vip/member/svip/premium
  // 及 vip/member + status/flag/valid/active/open/free/right/user 等，
  // 含裸 vip/member/svip/premium 布尔字段（level/type/grade 除外，
  // 走 VIP_TYPE）。
  var VIP_TRUE = new RegExp(
    "^(" +
    "(is|has|have|can|enable|enabled|valid|active|open|opened|free|own|owned|get|got|check|show)_?(vip|svip|member|premium|pro)" +
    "|(vip|svip|member|premium)_?(status|flag|valid|active|enable|enabled|open|opened|free|right|rights|privilege|benefit|user|account|identity|state|info_?status)" +
    "|vip|svip|member|premium|is_?vip_?user|vip_?user_?flag|member_?user" +
    ")$", "i");
  var VIP_TYPE = /^(vip_?type|member_?type|new_?vip_?type|vip_?level|member_?level|svip_?type|new_?svip_?type|vip_?grade|member_?grade|identity_?type|account_?type)$/i;
  var USER_TYPE = /^(user_?type|user_?level|user_?grade)$/i;
  var VIP_EXPIRE = /(vip|member|svip|premium).*(expire|expiry|end|deadline|valid_?until|validity)|(expire|expiry|end|deadline).*(vip|member|svip|premium)/i;
  var EXPIRE_GENERIC = /^(expire_?time|expire_?at|expiry_?time|expire_?date|valid_?until|end_?time|valid_?time|deadline|validity_?time)$/i;
  var EXPIRED = /^(is_?expired|expired|vip_?expired|member_?expired|is_?expire)$/i;
  var REMAIN = /^((remain|remaining|left|rest)_?(days?|time)|(vip|member|svip)_?(remain|remaining|left)_?(days?|time)?|(vip|member)_?days?)$/i;
  // 会员专属/需付费/锁定：置假（必须排在 VIP_TRUE 前，vip_only 也含 vip）
  var PAY_GATE = /^(vip_?only|is_?vip_?only|svip_?only|is_?svip_?only|need_?vip|vip_?required|require_?vip|member_?only|is_?member_?only|need_?pay|require_?pay|pay_?required|is_?charge|charge_?flag|need_?buy|need_?purchase|need_?unlock|is_?locked|locked|is_?lock|lock_?flag|is_?vip_?skin|vip_?skin|exclusive|is_?exclusive|vip_?exclusive)$/i;
  var OWNED = /^(payment|is_?paid|has_?paid|purchased|is_?purchased|is_?buy|has_?buy|has_?bought|bought|is_?bought|owned|is_?owned|has_?owned|is_?free|free|unlock|unlocked|is_?unlock|is_?unlocked|can_?use|usable|is_?downloaded|downloaded|can_?download|allow_?download|downloadable|is_?downloadable|has_?right|has_?permission|authorized|is_?authorized|is_?own|own_?flag|in_?assets|is_?asset)$/i;
  var BUY_STATUS = /^(buy_?status|purchase_?status|pay_?status|payment_?status|order_?status|own_?status|asset_?status)$/i;
  var CHARGE_TYPE = /^(charge_?type|pay_?type|price_?type|fee_?type|skin_?charge_?type)$/i;
  // 权益条目通用状态（仅权益/会员语境节点内生效）
  var PRIV_STATUS = /^(status|open_?status|enable_?status|use_?status|available|is_?available|valid|is_?valid|active|is_?active|open|is_?open|enabled|is_?enabled|free_?status|can_?use_?status)$/i;
  var AD_FLAG = /^(show_?ad|ad_?show|is_?ad|has_?ad|ad_?enable|enable_?ad|show_?ads|need_?ad|watch_?ad)$/i;
  var AD_ARRAY = /(^|_)(ads?|advert\w*|banners?|popups?|splash\w*|promotions?|promo)(_|$|list|items|data)/i;
  var LOGO_FLAG = /^(show_?logo|logo_?show|logo_?visible|show_?s_?logo|s_?logo_?show|show_?brand|brand_?show|logo_?enable|enable_?logo|show_?toolbar_?logo|toolbar_?logo_?show|show_?baidu_?logo|baidu_?logo_?show)$/i;
  var LOGO_URL = /^(logo_?url|logo_?icon|logo_?img|logo_?image|brand_?logo|s_?logo|baidu_?logo|toolbar_?logo|logo_?path)$/i;
  // 价格字段（仅皮肤/商品语境置 0；会员套餐节点整体跳过，见 looksLikePlan）
  var PRICE = /^(price|sale_?price|current_?price|pay_?price|real_?price|final_?price|discount_?price|original_?price|origin_?price|price_?value|product_?price|iap_?price|vip_?price|member_?price|first_?price|renew_?price|total_?fee|pay_?amount|cost|fee|money|coin|coins|need_?coin|price_?coin|gold_?coin|bean|beans|need_?bean|amount)$/i;
  var PRICE_TEXT = /^(price_?text|price_?str|price_?desc|price_?label)$/i;
  var BTN_TEXT = /^(btn_?text|button_?text|btn_?title|button_?title|action_?text|buy_?text)$/i;

  var ENTRY_DROP = /游戏中心|福利中心|领金币|看广告|免费领|广告|推广|抽奖|红包雨|赚钱|金币任务/;
  var ENTRY_LOGO_ID = /^(baidu_?logo|s_?logo|logo|brand|toolbar_?logo|menu_?logo)$/i;
  var ENTRY_LOGO_NAME = /^(度|百度logo|百度图标|百度)$/i;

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

  // 会员套餐节点（连续包月/包年等 IAP）：价格是苹果内购价，改显示
  // 没用且造成 ¥5.8/¥0 不一致，整体不碰价格。
  function looksLikePlan(node) {
    var name = node.title || node.name || node.text || node.planName || node.plan_name || "";
    if (typeof name === "string" && /包月|包年|包季|连续|会员套餐|开通会员|续费/.test(name)) return true;
    for (var k in node) {
      if (/^(product_?id|iap_?id|iap_?product_?id|sku|sku_?id|plan_?id|package_?id|subscribe_?id|subscription_?id|auto_?renew|renew_?type|period|period_?type|duration_?type|subscribe_?type)$/i.test(k)) return true;
    }
    return false;
  }

  function injectVip(node) {
    // 补齐客户端可能读的别名字段（服务端非会员时常省略，默认未开通）
    if (!("isVip" in node) && !("is_vip" in node)) node.isVip = 1;
    if (!("isMember" in node) && !("is_member" in node)) node.isMember = 1;
    if (!("vipStatus" in node) && !("vip_status" in node)) node.vipStatus = 1;
    if (!("memberStatus" in node) && !("member_status" in node)) node.memberStatus = 1;
    if (!("vipExpireTime" in node) && !("vip_expire_time" in node)) node.vipExpireTime = EXP_SEC;
    if (!("memberExpireTime" in node) && !("member_expire_time" in node)) node.memberExpireTime = EXP_SEC;
    if (!("vipType" in node) && !("vip_type" in node) &&
        !("memberType" in node) && !("member_type" in node)) node.vipType = 1;
  }

  var budget = 60000;
  function walk(node, depth, skinCtx) {
    if (budget-- <= 0 || depth > 16 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walk(node[i], depth + 1, skinCtx);
      return;
    }
    var isSkin = skinCtx || looksLikeSkin(node);
    var isPlan = looksLikePlan(node);
    var hasVipCtx = false, hasPrivCtx = false, hasUserCtx = false;
    for (var k0 in node) {
      if (/vip|member|svip|premium/i.test(k0)) hasVipCtx = true;
      if (/privilege|equity|benefit|rights?/i.test(k0)) hasPrivCtx = true;
      if (/^(nick_?name|user_?name|avatar|portrait|user_?id|uid|head_?img|head_?url)$/i.test(k0)) hasUserCtx = true;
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
      if (typeof v === "string" && v.length > 1 &&
          (v.charAt(0) === "{" || v.charAt(0) === "[")) {
        try {
          var inner = JSON.parse(v);
          if (inner && typeof inner === "object") {
            walk(inner, depth + 1, isSkin);
            node[key] = JSON.stringify(inner);
            continue;
          }
        } catch (e) { /* 不是 JSON，按普通字符串处理 */ }
      }
      if (LOGO_FLAG.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (LOGO_URL.test(key) && typeof v === "string" && v) node[key] = "";
      else if (PAY_GATE.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (EXPIRED.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (VIP_EXPIRE.test(key) || ((hasVipCtx || isSkin) && EXPIRE_GENERIC.test(key))) {
        // 非会员到期常为 0/空/null，必须一并推到 2099（v1 跳过 0 是
        // 会员没生效的主因之一）
        if (typeof v === "number") node[key] = v > 1e12 ? EXP_MS : EXP_SEC;
        else if (typeof v === "string" && /\d{4}-\d{2}-\d{2}/.test(v)) node[key] = EXP_STR;
        else if (typeof v === "string" && /^\d{10,13}$/.test(v)) node[key] = v.length > 10 ? String(EXP_MS) : String(EXP_SEC);
        else if (v === "" || v === "0" || v === null) node[key] = EXP_SEC;
      }
      else if (VIP_TRUE.test(key)) {
        if (isBoolLike(v)) forceBool(node, key, true);
        else if (typeof v === "string" && /^(none|normal|free|expired|inactive|not_?open|unopened|no|not_?vip|not_?member)$/i.test(v)) node[key] = "vip";
      }
      else if (OWNED.test(key) && isBoolLike(v)) forceBool(node, key, true);
      else if (BUY_STATUS.test(key)) {
        if (isBoolLike(v)) forceBool(node, key, true);
        else if (typeof v === "string" && /unpaid|not_?buy|no_?buy|un_?purchased/i.test(v)) node[key] = "paid";
      }
      else if (CHARGE_TYPE.test(key) && isSkin && isBoolLike(v)) forceBool(node, key, false);
      else if (AD_FLAG.test(key) && isBoolLike(v)) forceBool(node, key, false);
      else if (REMAIN.test(key) && (hasVipCtx || urlVipCtx) && typeof v === "number") {
        node[key] = /day/i.test(key) ? 36500 : 3153600000;
      }
      else if ((hasPrivCtx || hasVipCtx) && PRIV_STATUS.test(key) && isBoolLike(v)) forceBool(node, key, true);
      else if (isSkin && !isPlan && PRICE.test(key)) {
        if (typeof v === "number") node[key] = 0;
        else if (typeof v === "string" && /\d/.test(v)) node[key] = v.replace(/[\d.]+/g, "0");
      }
      else if (isSkin && !isPlan && PRICE_TEXT.test(key) && typeof v === "string" && /\d/.test(v)) {
        node[key] = "免费";
      }
      else if (isSkin && !isPlan && BTN_TEXT.test(key) && typeof v === "string" &&
               /购买|开通|解锁|¥|￥|金币/.test(v)) {
        node[key] = "立即使用";
      }
      else if (VIP_TYPE.test(key) || ((hasVipCtx || urlVipCtx) && USER_TYPE.test(key))) {
        if (typeof v === "number" && v < 1) node[key] = 1;
        else if (typeof v === "string" && /^\d+$/.test(v) && parseInt(v, 10) < 1) node[key] = "1";
        else if (typeof v === "string" && /^(none|normal|free|guest)$/i.test(v)) node[key] = "vip";
      }
    }
    // 皮肤节点补齐缺失的已购三字段
    if (isSkin && !isPlan && looksLikeSkin(node)) {
      if (!("payment" in node)) node.payment = 1;
      if (!("vipOnly" in node) && !("vip_only" in node)) node.vipOnly = false;
      if (!("newVipType" in node) && !("new_vip_type" in node)) node.newVipType = 1;
    }
    // 会员/用户节点补齐会员别名字段（套餐/皮肤节点不注入，避免污染）
    if (!isPlan && !looksLikeSkin(node) &&
        (hasVipCtx || (hasUserCtx && urlVipCtx))) {
      injectVip(node);
    }
  }
  walk(obj, 0, false);
  var out = JSON.stringify(obj);
  $done({ body: jsonp ? jsonp + "(" + out + ")" : out });
})();

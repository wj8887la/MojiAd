// 墨迹天气会员解锁 v5（Loon / QX script-response-body 通用）
// 字段逻辑来源：chxm1023 的 mojitianqi.js（针对 v1 接口）
// v5 依据 2026-12-08 实机抓到的 v2 真实响应校准：
// - get_info_v2 非会员响应里根本不下发 is_vip/expire_time 等字段，
//   只有 is_purchase=false / inkrity=0 等少数共有字段 → 改为按 URL 命中后
//   「改现有 + 补缺失」的全字段锻造
// - 递归锻造的触发键去掉裸 "vip"（收银台权益表里 vip 是权益数值，会误伤）
try {
  var obj = JSON.parse($response.body);
  var url = $request.url;
  var EXP = 4092599349000; // 2099-09-09

  // —— 资料接口（v1/v2 通用）：全字段锻造 ——
  if (/sns\/json\/profile\/get_info/.test(url)) {
    obj.is_vip = 1;
    obj.type = (typeof obj.type === "string") ? "7" : 7;
    obj.grade = 1;
    obj.expire_time = EXP;
    obj.member_type = 1;
    obj.member_level = 1;
    obj.max_expiration_days = 9999999;
    obj.is_expire = 0;
    obj.remain_day = 9999999;
    obj.inkrity = 9999999;
    obj.is_purchase = true;
  }

  // —— 会员中心主页（若当前版本仍调用） ——
  if (/member_new\/homepage_info/.test(url)) {
    var root = (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) ? obj.data : obj;
    root.userTips = ["将在2099-09-09到期"];
    root.user_tips = ["将在2099-09-09到期"];
    root.is_member = true;
    if (root.user_member_info) {
      root.user_member_info.vip = 1;
      root.user_member_info.is_auto_member = 1;
    }
  }

  // —— 个人主页 ——
  if (/user\/personal\/json\/profile/.test(url)) {
    var pp = obj.personal_profile || (obj.data && obj.data.personal_profile);
    if (pp) {
      pp.inkrity = 9999999;
      pp.is_vip = true;
      pp.grade = 1;
      pp.user_flag = true;
    }
  }

  // —— 非会员展示配置：直接报成会员，并清空待解锁卡片 ——
  if (/noVipShowConfig/.test(url)) {
    obj.memberStatus = "1";
    if (Array.isArray(obj.configs)) obj.configs = [];
  }

  // —— 其他会员相关接口：保守递归锻造（触发键不含裸 vip） ——
  var budget = 400;
  function forgeProfileFields(t) {
    t.is_vip = 1;
    t.member_type = 1;
    t.member_level = 1;
    t.expire_time = EXP;
    t.max_expiration_days = 9999999;
    t.is_expire = 0;
    t.remain_day = 9999999;
    t.inkrity = 9999999;
    t.is_purchase = true;
    if ("is_member" in t) t.is_member = true;
  }
  function walk(node, depth) {
    if (budget-- <= 0 || depth > 6 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
      return;
    }
    if (node.user_member_info && typeof node.user_member_info === "object") {
      node.user_member_info.vip = 1;
      node.user_member_info.is_auto_member = 1;
      node.is_member = true;
      node.userTips = ["将在2099-09-09到期"];
      node.user_tips = ["将在2099-09-09到期"];
    }
    if (node.personal_profile && typeof node.personal_profile === "object") {
      node.personal_profile.inkrity = 9999999;
      node.personal_profile.is_vip = true;
      node.personal_profile.grade = 1;
      node.personal_profile.user_flag = true;
    }
    if ("memberStatus" in node) node.memberStatus = (typeof node.memberStatus === "string") ? "1" : 1;
    if ("is_vip" in node || "is_member" in node || "member_type" in node ||
        "member_level" in node || "expire_time" in node) {
      forgeProfileFields(node);
    }
    for (var k in node) walk(node[k], depth + 1);
  }
  if (/member|vip|profile|get_info|homepage|personal|pay|user|center|flycard|shortvideo/i.test(url) &&
      !/sns\/json\/profile\/get_info/.test(url)) {
    walk(obj, 0);
  }

  // —— 新手浮卡 ——
  if (url.indexOf("/flycard/novice") !== -1) {
    if (obj.data && obj.data.novice) {
      obj.data.novice.adShow = 0;
      obj.data.novice.expireTime = EXP;
      obj.data.novice.vipShow = 1;
    }
  }

  // —— 短视频流兜底清空 ——
  if (url.indexOf("/shortvideo") !== -1) {
    obj.item_list = [];
    obj.rcmList = [];
    obj.add_card_list = [];
  }

  $done({ body: JSON.stringify(obj) });
} catch (e) {
  $done({});
}

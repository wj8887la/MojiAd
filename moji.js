// 墨迹天气「我的/服务」页面入口总净化（Loon / QX script-response-body 通用）
// 一层：按关键词整区剔除运营内容；二层：幸存区内按条目名称再剔除推广条目
try {
  var obj = JSON.parse($response.body);
  if (obj && Array.isArray(obj.entrance_region_res_list)) {
    var REGION_DROP = /工具|灯泡|banner|活动|第三方|推广|运营|营销|广告|推荐|热门|服务|娱乐|休闲|生活|其他|会员|优惠|商城/i;
    var ITEM_DROP = /活动|推广|广告|会员|VIP|优惠|领券|红包|商城|下载/;
    obj.entrance_region_res_list = obj.entrance_region_res_list.filter(function (r) {
      return !REGION_DROP.test(r.region_name || "");
    });
    obj.entrance_region_res_list.forEach(function (r) {
      if (Array.isArray(r.entrance_list)) {
        r.entrance_list = r.entrance_list.filter(function (it) {
          return !ITEM_DROP.test(it.entrance_name || it.name || it.title || "");
        });
      }
    });
    $done({ body: JSON.stringify(obj) });
  } else {
    $done({});
  }
} catch (e) {
  $done({});
}

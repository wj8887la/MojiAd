# 搜狗输入法 iOS · 去广告 + 会员/皮肤解锁（Loon / Quantumult X）

去开屏、游戏中心、加密广告下发、推送与广告域名群，解锁会员与皮肤的本地校验。

## 地址

插件地址（Loon）：
https://cdn.jsdelivr.net/gh/wj8887la/MojiAd@main/sogou.lpx

重写地址（Quantumult X）：
https://cdn.jsdelivr.net/gh/wj8887la/MojiAd@main/sogou.quanx.conf

导入后建议清一次搜狗输入法缓存（或重装）再生效彻底。键盘云联想、云词库域名（input / ws-keyboard 等）不拦截、不解密，打字功能不受影响。

## 拦截面

- 开屏广告页（ios/android.sogou.com 的 sogou_input 落地页）
- 游戏中心首页（h5api.sginput.qq.com gcenter）
- 加密广告通道 sec.sginput.qq.com/q：仅二进制广告载荷回 404，其余放行
- 推送/运营下发域名 + 搜狗广告联盟/统计域名群（78 条）
- 首页/我的页推广入口（游戏中心、福利、看广告等）、广告数组、广告开关

## 会员解锁的实际效果边界

- 解锁的是**客户端本地校验**：会员状态显示、到期时间、皮肤 vipOnly/已购标记、去广告开关等明文 JSON 字段。
- **服务端二次校验的权益不保证**：汪汪豆余额、付费皮肤的服务端下发授权、云同步额度、语音时长等，服务器认的是账号真实权益，改本地字段变不出来。
- 搜狗现行版本广告与部分权益走加密通道（fmz200 作者 2025-09 明确说过「现在搜狗的广告去不掉了，加密了」），本模块用选择性 404 + 域名拦截绕开加密面；若某处广告/会员仍不生效，多半是加密下发或服务端校验，不是导入问题。
- 脚本零个人信息：不含任何账号、token、cookie，只改写本机收到的响应。

## 致谢

去广告面合并自 fmz200（奶思）wool_scripts 的 SogouInput/Sogou 模块与 zirawell/R-Store 的搜狗输入法规则（含 sec 通道选择性拦截思路）；皮肤已购字段（payment / vipOnly / newVipType）参考安卓 SogouSkin 系模块的字段命名。

免费分享，禁止商用售卖。下载后 24 小时内删除。

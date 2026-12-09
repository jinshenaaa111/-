# 锦囊妙计 — 三国杀一将成名桌面客户端

![License](https://img.shields.io/github/license/jinshenaaa111/-) ![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey)

一个窗口里开多个账号，每个标签一个隔离容器；官服和各渠道的入口、WeGame／Steam／哔哩哔哩等扫码登录都在标签上选；记住密码，重启恢复，后台更新。

![锦囊妙计：标签上的服名菜单，入口与扫码方式都在这里选](docs/main-window.jpg)

## 斗地主真实匹配分插件（landlord-true-score）

专门为斗地主做的真实匹配分 / 理论权重 / 胜率角标与统计插件。客户端里已经内置，也可以单独挂到网页版（见下方「单独挂到网页版」）。

![禁将界面：每张武将卡上直接显示真实匹配分、理论权重与全服胜率](docs/landlord-badges.jpg)

### 功能一览

| 模块 | 作用 |
|---|---|
| 真实匹配分角标 | 卡片右上角显示后台实际用于匹配的隐藏分（真分），与面板展示分（显分）不一致时标红提醒；可勾选「仅显示真/显分不同」 |
| 理论出场权重 | 卡片左上角显示官方 `FightLandlordProb` 权重，判断哪些将最容易被发出来、从而拉高或拉低池子均分 |
| 全服胜率 | 内置 2026 年 11 月斗地主胜率表，卡片下方显示地主 / 农民胜率（区分二号位、三号位）；可切换普通班（国护+）/ 尖子班（前 500）/ 普通班（120+）三个榜单 |
| 选将阶段角标 | 进入对局选将界面时无需提前打开禁将页，选将大卡上自动放大显示真实分与当前身份对应胜率；内置身份识别与学习，打几局后越认越准 |
| 禁将列表排序 | 按真实分、地主胜率、农民胜率、理论权重的高→低 / 低→高共 8 种方式实时重排；「未拥有武将沉底」，只针对自己拥有的将调池子 |
| 池子统计 | 统计当前方案下各分数段**开启数量**与**理论权重叠加**及占比，并给出开启均分、权重加权均分、理论总权重 |
| 对手统计 | 按当前禁将方案统计**对手地主平均分 / 对手农民平均分**，附带匹配环境大字定级与最近对局明细 |
| 方案联动 | 对手统计按禁将方案分桶保存（最多 30 套）：改禁将或换新池自动开新统计；没改将切回旧池自动恢复原数据，不会清零 |

### 截图

**禁将界面角标**：右上角数字为真实匹配分，下方小块为理论权重，左下角为地主 / 农民胜率。

![禁将界面角标](docs/landlord-badges.jpg)

**按真实匹配分排序（无视游戏内假分）**：选择「真实分从高到低 ↓」后，列表直接按后台真实匹配分（9000 → 8500 → 8000…）精准重排，无视游戏内右下角原有的假评分排序（例如图中真分 8500 但游戏内仅标 6 分的武将依然排在真分 8000 标 10 分的武将之前）。

![按真实匹配分排序](docs/landlord-true-score-sort.png)

**选将界面**：不用提前开禁将页，选将大卡上直接显示真实匹配分与对应当前身份的胜率。

![选将界面角标](docs/landlord-select-general.png)

**池子统计**：按真实匹配分从高到低列出每个分数段的开启数量、理论权重叠加与权重占比。

![池子统计](docs/landlord-pool-stats.jpg)

**对手统计**：当前禁将方案下的对手地主 / 农民平均分、综合均分大字定级（`≥8000` 黑暗阴森 / `>7000 且 <8000` 阴间匹配 / `≤7000` 虐素领域）与最近对局明细。当农民时只记对面地主，不会把队友算进对手。

![对手统计](docs/landlord-opponent-stats.png)

**设置**：角标开关、排序方式、胜率榜单切换、数据刷新与节点诊断都在这里。

![设置](docs/landlord-settings.jpg)

### 单独挂到网页版（方式一：直接装成 Chrome / Edge 扩展，免油猴）

不需要安装 Tampermonkey，直接用浏览器加载扩展即可：

1. 下载仓库里的 [`chrome-extension/`](chrome-extension/) 文件夹（或在 [Releases](https://github.com/jinshenaaa111/-/releases/latest) 下载 `landlord-true-score-chrome-ext-v1.1.38.zip` 解压）。
2. Chrome 打开 `chrome://extensions/`（Edge 打开 `edge://extensions/`），开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选中 `chrome-extension` 文件夹即可。
4. 打开网页版十周年 `https://web.sanguosha.com/10/pc/`，右下角出现「真实分」悬浮胶囊即生效。

### 单独挂到网页版（方式二：Tampermonkey / Violentmonkey）

插件和统一登录器都是标准油猴脚本，不依赖客户端，安装 [Tampermonkey](https://www.tampermonkey.net/)（Chrome / Edge / Firefox 均可）后，直接点击下方按钮即可一键安装：

| 脚本 | 作用 | GitHub 直链 | 国内加速 |
|---|---|---|---|
| **斗地主真实匹配分插件** | 禁将/选将角标、理论权重、胜率、池子与对手统计 | [![一键安装](https://img.shields.io/badge/一键安装-真实分插件-2ea44f?style=flat-square)](https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js) | [![国内加速安装](https://img.shields.io/badge/国内加速-真实分插件-0969da?style=flat-square)](https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js) |
| **统一登录器** | 在网页版登录页扫码登录 WeGame（QQ/微信）、Steam、bilibili 等渠道 | [![一键安装](https://img.shields.io/badge/一键安装-统一登录器-2ea44f?style=flat-square)](https://raw.githubusercontent.com/jinshenaaa111/-/main/jinnangdai/payload/unified-login.user.js) | [![国内加速安装](https://img.shields.io/badge/国内加速-统一登录器-0969da?style=flat-square)](https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/jinnangdai/payload/unified-login.user.js) |

**使用步骤**：

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) 后，点击上方对应按钮，篡改猴会自动弹出安装页，点「安装」即可（也可手动复制 [`scripts/landlord-true-score.user.js`](scripts/landlord-true-score.user.js) 或 [`jinnangdai/payload/unified-login.user.js`](jinnangdai/payload/unified-login.user.js) 到油猴中）。
2. 用浏览器打开网页版登录页 `https://web.sanguosha.com/login/x/index`（如需 WeGame 等渠道登录，点右上角「统一登录器」扫码进入），进入游戏后右下角出现「真实分」悬浮胶囊即生效。

数据全部来自游戏自身的配置包（`Config.sgs` 里的 `FightLandlordConfig`、`AthleticsSeasonConf`、`GameGeneralConfig` 等），胜率表内置在脚本中，不需要观星或任何第三方服务；统计数据保存在油猴存储里。

<sub>插件由 沉沦 开发。</sub>

## 下载解压即用（推荐，Windows 便携版）

无需安装 Node.js 或任何环境，**下载解压即可直接运行**（已内置最新版 `v1.1.38` 斗地主真实匹配分插件，支持官服 / WeGame / Steam / B站多开与扫码登录）：

[![前往 Releases 下载便携版](https://img.shields.io/badge/Releases-下载_Windows_便携版_(v1.1.38)-2ea44f?style=for-the-badge)](https://github.com/jinshenaaa111/-/releases/latest)

### 下载后使用步骤

1. **下载压缩包**
   打开上方 [Releases 页面](https://github.com/jinshenaaa111/-/releases/latest)，下载 **`锦囊妙计-纯净分享版-26.0.35-win-x64.zip`**（约 113 MB）。
2. **解压到任意文件夹**
   右键压缩包 → **全部解压缩**（不要直接在压缩包预览窗口里双击运行，必须先完整解压出来）。
3. **启动客户端**
   进入解压后的文件夹，双击 **`锦囊妙计.exe`** 启动。
   > 若 Windows 弹出「已保护你的电脑 / SmartScreen 筛选器」提示，点击 **更多信息 → 仍要运行** 即可（因个人开源软件未购买商业代码签名证书）。
4. **选择区服并登录**
   - 点击顶部标签页上的服名菜单，可切换 **官服 / WeGame（QQ / 微信扫码）/ Steam / 哔哩哔哩** 等入口。
   - 点标签栏右侧 **`+`**（或 `Ctrl+T`）可以同时多开多个独立账号。
5. **开始使用斗地主真实匹配分与统计**
   - 进入十周年斗地主后，界面右下角会自动出现绿色 **「真实分」** 悬浮胶囊，点击即可展开 **设置 / 池子统计 / 对手统计** 面板。
   - **首次使用建议先点开一次游戏内的「斗地主禁将」界面**：脚本会自动读取当前禁将方案、建立方案指纹并生成「池子统计」（各分数开启数量 + 理论权重叠加）。
   - **调整排序**：在「设置」页可按 **真实分高→低 / 低→高、地主胜率、农民胜率、理论权重** 实时重排禁将列表，无视游戏内原有假分。
   - **对局自动统计**：之后直接开打斗地主即可——选将大卡自动显示真实分与对应身份胜率，进入对局后「对手统计」自动记录对手地主 / 农民平均分并给出环境定级（`≥8000` 黑暗阴森 / `>7000` 阴间匹配 / `≤7000` 虐素领域）。每次改禁将后会自动按新方案单独统计，切回旧方案自动恢复旧数据。

---

## 开发者从源码运行（5 分钟）

1. 安装依赖
   ```bash
   git clone https://github.com/jinshenaaa111/-.git jinnangmiaoji && cd jinnangmiaoji && npm install
   ```
2. 编译并运行
   ```bash
   node scripts/build-ts.js && npx electron jinnangdai
   ```
3. 跑测试
   ```bash
   for t in tests/*.test.js; do node "$t"; done
   ```

## 安装

- 系统：Windows 10 及以上，macOS 11 及以上（Apple 芯片）
- 从源码运行需要 Node.js 18 及以上
- 打包：`JND_MICRO_SEEDLESS=1 node scripts/build-portable.js jinnangdai`；macOS 加 `JND_MICRO_MAC=1` 出 DMG；Windows 安装包 `node scripts/build-setup.js jinnangdai <输出目录>`（需要 makensis）

## 使用

| 要做的事 | 操作 |
|---|---|
| 再开一个账号 | 标签条右侧 `+`，或 Ctrl+T |
| 换入口／扫码登录 | 点标签上的服名 |
| 找回关掉的账号 | 标签条左侧 ▾ 的「最近关闭」 |
| 管理保存的账号 | 右上角 ≡ → 账号，或登录页账号框下拉里的「管理账号」 |
| 检查更新 | 右上角 ≡ → 更新 |

## 示例

用独立的数据目录跑一个干净实例，不碰正式账号簿：

```bash
JND_MICRO_PROFILE=dev npx electron jinnangdai
```

打开调试端口，用 CDP 驱动验证：

```bash
npx electron jinnangdai --remote-debugging-port=9333
```

## 目录

- `src/core/` 主进程与页面桥接（TypeScript）；`core/` 是编译产物，由 `scripts/build-ts.js` 生成
- `src/core/chrome/` 标签栏、菜单、对话框引擎，与 `design/shell-harness.html` 共用同一份
- `jinnangdai/payload/landlord-true-score.user.js` 斗地主真实匹配分插件（客户端内置版）；`scripts/landlord-true-score.user.js` 是油猴同步副本；`chrome-extension/` 是免油猴的 Chrome / Edge 原生扩展包
- `scripts/` 编译与打包（含 `pack-clean-share.js` 纯净分享版打包）；`tests/` 单元测试
- `docs/` README 截图

## 贡献

issue 与 PR 欢迎。界面改动先在 `design/shell-harness.html` 里看效果再落到客户端里。

## 许可证

[Apache License 2.0](LICENSE)

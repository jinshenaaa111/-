# 锦囊妙计 · 斗地主真实匹配分与统计工具

![License](https://img.shields.io/github/license/jinshenaaa111/-) ![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Chrome%20%7C%20Edge-blue) ![Version](https://img.shields.io/badge/斗地主插件-v1.1.38-2ea44f)

> 专门为 **三国杀十周年（一将成名）斗地主** 打造：一眼看穿游戏隐藏的**真实匹配分**、**理论出场权重**、**全服胜率**，支持**按真分排序**、**池子权重统计**与**对手均分自动追踪**。
>
> **不会写代码的小白也能 1 分钟上手**——不需要安装任何环境，下载解压就能直接玩。

---

## 一、先选一种最适合你的用法（小白速查）

| 你的情况 | 推荐方式 | 难度 | 直达入口 |
|---|---|---|---|
| **用 WeGame（QQ/微信扫码）、Steam、B站、官服，或想省事零配置（最推荐）** | **Windows 便携版客户端**<br>已内置全部功能，解压双击即用 | ★☆☆☆☆<br>最简单 | [![下载 Windows 便携版](https://img.shields.io/badge/下载-Windows_便携版_(解压即用)-2ea44f?style=for-the-badge)](https://github.com/jinshenaaa111/-/releases/latest) |
| **习惯在 Chrome / Edge 浏览器玩官服网页版，不想装油猴** | **浏览器原生扩展包**<br>解压后拖进扩展页即可 | ★★☆☆☆<br>3 步搞定 | [查看浏览器扩展教程](#方式二浏览器原生扩展免油猴) |
| **浏览器已经装了篡改猴（Tampermonkey）** | **一键安装油猴脚本**<br>点一下链接自动安装 | ★★☆☆☆<br>点一下 | [查看油猴一键安装](#方式三油猴脚本tampermonkey) |

---

## 二、小白手把手教程（推荐：Windows 便携版）

### 第 1 步：下载安装包
1. 点击上面的绿色按钮，或直接打开 [Releases 最新发布页](https://github.com/jinshenaaa111/-/releases/latest)。
2. 往下滑找到 **Assets** 附件列表，点击下载第一个文件：
   **`锦囊妙计-纯净分享版-26.0.35-win-x64.zip`**（约 113 MB）。

### 第 2 步：完整解压（非常重要）
- 找到下载好的 `.zip` 压缩包，**右键 → 全部解压缩**（或用 7-Zip / WinRAR 解压到任意文件夹，例如桌面或 D 盘）。
- **注意**：不要直接在压缩包预览窗口里双击打开，必须先解压成普通文件夹！

### 第 3 步：双击启动
- 打开解压后的文件夹，双击 **`锦囊妙计.exe`** 启动客户端。
- 如果 Windows 弹出蓝色提示「**Windows 已保护你的电脑**」：
  - 点击文字 **「更多信息」** → 再点下方 **「仍要运行」** 即可（个人开源软件未购买商业签名证书，Windows 都会这样提示，源码全部公开在本仓库）。

### 第 4 步：选择区服登录
- 客户端顶部标签栏上有一个服名按钮，点它可以自由切换：**官服 / WeGame（QQ 扫码 / 微信扫码）/ Steam / 哔哩哔哩** 等登录方式。
- 点标签栏右侧的 **`+`**（或按 `Ctrl+T`），可以在同一个窗口里多开多个账号。

![锦囊妙计：标签上的服名菜单，入口与扫码方式都在这里选](docs/main-window.jpg)

### 第 5 步：进游戏后怎么用（3 件事秒懂）
进入十周年斗地主后，游戏画面**右下角**会自动出现一个绿色悬浮胶囊 **「真实分」**，点它就能展开控制面板：

1. **先点开一次游戏里的「斗地主禁将」界面（必做）**
   - 点开后，每张武将卡上立刻会出现真实匹配分、权重和胜率；
   - 同时插件会自动记住你当前的禁将方案，生成 **「池子统计」**，并作为后续 **「对手统计」** 的方案分组依据。
2. **用真实分排序调池子**
   - 点右下角「真实分」→「设置」→ 排序方式选 **「真实分从高到低 ↓」**（也可按地主胜率、农民胜率、理论权重排序）。
   - 游戏内原有的假分排序会被直接无视，同时默认把「未拥有武将沉底」，调池子非常直观。
3. **直接开打，自动统计对手**
   - 进局选将时，选将大卡会自动放大显示**真实分 + 当前身份胜率**；
   - 对手亮将后，插件自动在 **「对手统计」** 里记录你这套禁将方案下遇到的对手地主均分、对手农民均分，并给出大字环境定级：
     - **≥ 8000**：红色大字 **「黑暗阴森」**
     - **> 7000 且 < 8000**：橙色大字 **「阴间匹配」**
     - **≤ 7000**：绿色大字 **「虐素领域」**
   - 改了禁将或换新将池后，自动开启新方案从 0 统计；没改将直接切回旧将池时，旧方案的历史统计会**自动恢复，不会清空**。

---

## 三、卡片上的数字怎么看？（功能图文展示）

### 1. 禁将界面：真分 + 理论权重 + 全服胜率
- **右上角数字**：游戏后台真正用于匹配的**真实匹配分**（和游戏表面假分不同时会标红提醒）。
- **左上角 / 下方小块**：官方出场权重 **`FightLandlordProb`**（数值越高越容易发到手上）。
- **底部绿/红数字**：内置 2026 年 11 月斗地主全服胜率（地主 / 农民，可在设置里切换「普通班国护+ / 尖子班前 500 / 普通班 120+」三个榜单）。

![禁将界面角标](docs/landlord-badges.jpg)

### 2. 按真实匹配分排序（无视游戏内假分）
在设置里选择 **「真实分从高到低 ↓」** 后，列表直接按后台真实分（9000 → 8500 → 8000…）精准重排，不再被游戏右下角的假评分误导（例如真分 8500 但游戏仅标 6 分的将，依然排在真分 8000 标 10 分的将前面）。

![按真实匹配分排序](docs/landlord-true-score-sort.png)

### 3. 选将界面：不用开禁将也能看真分和大字胜率
进入对局选将时，哪怕上号后没打开过禁将页面，选将大卡也会自动显示真实匹配分和当前身份（地主 / 农民）对应胜率。

![选将界面角标](docs/landlord-select-general.png)

### 4. 池子统计：每个分数开了几个将、理论权重占多少
切到面板的 **「池子统计」** 标签页，一眼看清当前禁将方案的开启均分、权重加权均分、总权重，以及每个分数段的开启数量、权重叠加和权重占比，精准控池不凭感觉。

![池子统计](docs/landlord-pool-stats.jpg)

### 5. 对手统计：这套将池到底匹不匹阴间？
切到面板的 **「对手统计」** 标签页，查看当前禁将方案下遇到的对手地主平均分、对手农民平均分、大字环境定级以及最近对局记录。当农民时只记对面地主，绝不会把队友农民算进对手；秒退也会在对手亮将瞬间记入。

![对手统计](docs/landlord-opponent-stats.png)

### 6. 设置面板：开关、排序、榜单切换
所有角标开关、8 种排序方式、三档胜率榜单切换、手动刷新和节点诊断都集中在这里。

![设置](docs/landlord-settings.jpg)

<sub>斗地主真实匹配分插件由 沉沦 开发。</sub>

---

## 四、网页版挂载方法（如果你习惯用浏览器玩）

> **注意**：网页版直连仅支持**官服账号**（WeGame 等渠道账号请直接用上面的「Windows 便携版客户端」）。

### 方式二：浏览器原生扩展（免油猴）
不需要装任何脚本管理器，Chrome / Edge 浏览器都能直接装：

1. 前往 [Releases 页面](https://github.com/jinshenaaa111/-/releases/latest) 下载 **`landlord-true-score-chrome-ext-v1.1.38.zip`** 并解压（或直接下载仓库里的 [`chrome-extension/`](chrome-extension/) 文件夹）。
2. 在浏览器地址栏输入并回车：
   - Chrome：`chrome://extensions/`
   - Edge：`edge://extensions/`
3. 打开页面右上角的 **「开发者模式」** 开关。
4. 点击左上角 **「加载已解压的扩展程序」**，选中刚解压出来的文件夹即可。
5. 打开网页版十周年 `https://web.sanguosha.com/10/pc/`，右下角出现「真实分」绿色胶囊就成功了。

### 方式三：油猴脚本（Tampermonkey）
先在浏览器扩展商店安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/)，然后点下方按钮一键安装：

| 脚本 | 作用 | GitHub 直链 | 国内加速 |
|---|---|---|---|
| **斗地主真实匹配分插件** | 禁将/选将角标、理论权重、胜率、池子与对手统计 | [![一键安装](https://img.shields.io/badge/一键安装-真实分插件-2ea44f?style=flat-square)](https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js) | [![国内加速安装](https://img.shields.io/badge/国内加速-真实分插件-0969da?style=flat-square)](https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/scripts/landlord-true-score.user.js) |
| **统一登录器** | 在网页版登录页扫码登录 WeGame、Steam、B站等渠道 | [![一键安装](https://img.shields.io/badge/一键安装-统一登录器-2ea44f?style=flat-square)](https://raw.githubusercontent.com/jinshenaaa111/-/main/jinnangdai/payload/unified-login.user.js) | [![国内加速安装](https://img.shields.io/badge/国内加速-统一登录器-0969da?style=flat-square)](https://ghfast.top/https://raw.githubusercontent.com/jinshenaaa111/-/main/jinnangdai/payload/unified-login.user.js) |

---

## 五、小白常见问题（FAQ）

- **Q：会封号或盗号吗？**
  不会。所有真实分和权重数据都来自游戏客户端自己加载的官方配置包（`Config.sgs`），胜率表内置在本地脚本里，**不修改游戏封包、不自动操作、不连接任何第三方服务器**，也不收集任何账号密码，全部代码开源可查。
- **Q：为什么进游戏后「池子统计」是空的？**
  需要先在游戏里点开一次 **「斗地主禁将」** 界面（或者在池子统计页点「读取当前禁将池」），插件读取后会永久记住，下次关掉禁将弹窗也能随时看。
- **Q：换了禁将方案再换回来，以前的数据会没吗？**
  不会。插件按禁将方案自动分桶保存（最多记住 30 套方案）。改了禁将会开新桶，原封不动切回旧将池会自动恢复原来的统计数据。
- **Q：如果某局没统计到对手怎么办？**
  请确认你使用的是最新版（面板标题右侧有浅灰色 `by 沉沦` 标识），且对手已经完成亮将。如果仍有异常，在对局中点设置页的 **「复制节点诊断」** 并提交 Issue 即可快速排查。
- **Q：客户端多开/换号怎么操作？**
  - 再开一个账号：点顶部标签条右侧 **`+`**，或按 `Ctrl+T`
  - 换区服/扫码登录：点标签上的服名菜单
  - 找回刚关掉的标签：点标签条左侧 `▾` →「最近关闭」
  - 管理保存的账号：点右上角 `≡` →「账号」

---

## 六、开发者指南（普通玩家可忽略）

<details>
<summary>点击展开：从源码编译、运行测试与项目目录结构</summary>

### 从源码运行
需要 Node.js 18 及以上（支持 Windows 10+ / macOS 11+）：

```bash
git clone https://github.com/jinshenaaa111/-.git jinnangmiaoji && cd jinnangmiaoji && npm install
node scripts/build-ts.js && npx electron jinnangdai
```

运行单元测试：

```bash
for t in tests/*.test.js; do node "$t"; done
```

打包命令：
- 便携版：`JND_MICRO_SEEDLESS=1 node scripts/build-portable.js jinnangdai`（macOS 加 `JND_MICRO_MAC=1`）
- Windows 安装包：`node scripts/build-setup.js jinnangdai <输出目录>`（需要 makensis）

### 调试示例
用独立数据目录运行干净实例：

```bash
JND_MICRO_PROFILE=dev npx electron jinnangdai
```

开启远程调试端口：

```bash
npx electron jinnangdai --remote-debugging-port=9333
```

### 目录结构
- `src/core/` 主进程与页面桥接（TypeScript）；`core/` 为编译产物
- `src/core/chrome/` 标签栏、菜单、对话框引擎
- `jinnangdai/payload/landlord-true-score.user.js` 斗地主真实匹配分插件（客户端内置版）
- `scripts/landlord-true-score.user.js` 油猴脚本同步副本
- `chrome-extension/` 免油猴 Chrome / Edge 原生扩展包
- `scripts/` 编译与打包脚本；`tests/` 单元测试；`docs/` README 截图

</details>

## 许可证

[Apache License 2.0](LICENSE)

# Fork 说明

本目录是 [JularDepick/dsh-wakatime-plugin](https://github.com/JularDepick/dsh-wakatime-plugin) 的 fork,以普通目录形式随 cc-plugins 仓库维护,不是 submodule。

## 上游基线

| 项 | 值 |
| --- | --- |
| 上游 tag | `v0.6.1` |
| 上游 commit | `001acd3cd526d5787341c0f12ab9f180f897fa4f` |
| 本 fork 版本 | `0.6.1-cc.1` |

版本号规则: 上游版本号后加 `-cc.<n>`,`<n>` 从 1 起按 fork 内改动递增;同步上游后以新上游版本号为前缀重新计数。

## 与上游的差异

1. **上报不再依赖读取槽。** 上游要求写入槽(API Key)与读取槽(OAuth 令牌)齐备才推送心跳,缺一即静默暂停;本 fork 只要求写入槽有 API Key,读取槽降级为可选,仅云端战绩同步与同账号探测需要它。写入槽为空仍不推送,两槽被确认属于不同账号时仍拒绝写入。
   WakaTime 确实把 API Key 限定为写入专用(读接口返回 403 "API Keys are only for plugins"),所以读取槽仍然保留;上报本身只写不读,不需要它。
2. 状态、设置页与 README 中"两槽缺一即未配置"的文案随行为一并修改。
3. 新增 `test/report.test.mjs`(node 内置 test runner),`pnpm test` 先构建再测试。
4. 构建产物 `dist/` 随源码提交,安装时不必运行 `prepare`。`dist/client.js` 里 CSS Modules 的类名哈希随构建目录的绝对路径变化,在不同 checkout 重建会得到只有哈希不同的噪音 diff,功能等价。

## 安装

```bash
dsh plugin --profile <name> add "github:gdm257/cc-plugins#path:plugins/dsh-wakatime-plugin"
```

本机调试可用 tarball 安装,不要用 `link:` 方式,链接安装会让插件从自己的 devDependencies 解析 DSH peer:

```bash
pnpm pack
dsh plugin --profile <name> add ./dsh-wakatime-plugin-<版本>.tgz
```

## 同步上游

没有自动化脚本。同步时把上游新版本的源码按文件 diff 进本目录,保留上述差异,更新上表与版本号,再跑 `pnpm typecheck && pnpm check:i18n && pnpm test`。

上游的 LICENSE 与 COPYRIGHT 原样保留,作者信息未改。

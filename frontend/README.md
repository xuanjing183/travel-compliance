# 差旅合规工作台 · React 客户端

入口为 src/main.tsx，使用 Ant Design Pro、Ant Design X 和 Vite。原模板许可见 LICENSE.ant-design-pro。申请、费用、审批、制度及运维状态由 FastAPI 返回。浏览器只记当前演示用户 ID 和按身份、版本分开的会话问答。

## 本地启动 · Real 模式

第一个 PowerShell 窗口启动后端。等待出现 Application startup complete 后保持窗口打开。

```powershell
Set-Location 'C:\Users\22316\Desktop\agent\travel-compliance-desk'
powershell -NoProfile -File .\scripts\start-real.ps1
```

脚本优先导入本仓库 src，使用 8011、real 模型、live 供应商、本机启动日期和 var/real 独立数据库。百炼凭证由环境变量 DASHSCOPE_API_KEY 提供，使用项目既有用量台账和暂停线。天气和交通按项目现有实时接口查询，协议酒店从本地目录匹配。重启保留此目录的数据库。另开一个窗口运行前端。首次安装需要 Node 22.12 以上、npm 和依赖。

```powershell
Set-Location 'C:\Users\22316\Desktop\agent\travel-compliance-desk\frontend'
$env:DESK_API = 'http://127.0.0.1:8011'
npm.cmd run dev -- --strictPort
```

仅首次缺少依赖时在 frontend 目录执行 `npm.cmd ci --ignore-scripts`。打开[工作台](http://127.0.0.1:5173/#/home)。[原版页面](http://127.0.0.1:8011/)仍可使用。

在第三个 PowerShell 窗口通过前端代理检查配置，预期依次返回 real 和 live。此检查不发起模型调用。

```powershell
(Invoke-RestMethod 'http://127.0.0.1:5173/api/health').llm_mode
(Invoke-RestMethod 'http://127.0.0.1:5173/api/health/providers' -Headers @{'X-Demo-User'='u-wangwu'}).provider_mode
```

停止时在前端和后端窗口分别按 Ctrl+C。脚本 start-integration.ps1 用于 8010 的模拟回归。日常使用真实模型时只启动 start-real.ps1。

## 体验与验证

张三点击新建差旅的上海示例，核对后提交。如触发人工审批，李四可在审批中心查看同单，通过后显示已批准、尚未交付。自动审批按实际报价和制度判定。只有已有待交付记录可由王五重试。管理员可以上传制度、审核发布和查看本地发件箱。经理报表只统计本人和直属下属。演示身份通过 X-Demo-User 切换。

在 frontend 目录运行以下命令。浏览器测试使用已安装的 Edge。

```powershell
npm.cmd run build
npm.cmd run check:isolated
```

隔离测试自动启动临时后端和构建预览，含停机恢复及专用库重置，停机时预期出现两条代理连接失败日志。如需运行旧版测试，先从根目录用 scripts/start-integration.ps1 启动 8010 隔离实例，在前端窗口设置 $env:DESK_API 为 http://127.0.0.1:8010 并重启 Vite。以下脚本仅用于该隔离开发库，会增加申请并清空演示员工偏好，请勿指向业务库。

```powershell
node check-api-foundation.mjs
node check-preferences.mjs
npm.cmd run check:ui
```

[联调台账](../docs/frontend-integration-tracker.md)记录测试边界和证据。旧 check.mjs 仅保留历史模拟版用例。

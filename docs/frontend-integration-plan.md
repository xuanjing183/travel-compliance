# 差旅合规工作台 · Ant Design Pro 前后端对接方案

2026-12-15　|　[任务、联调记录和功能验收](frontend-integration-tracker.md)　|　[现有 API 说明](api.md)　|　[业务场景](product.md)

当前运行配置见 [R014](frontend-integration-tracker.md)。默认 5173 转发至 8011 real/live，启动见 [README](../frontend/README.md)。下文 fake/demo 仅为隔离回归。

## 1. 目标和第一条验收路径

保留已确认的 ProLayout、角色菜单、Hash 地址、卡片、列表、详情标签、流程条、结果页和 Ant Design X 对话布局。通过现有 FastAPI 接口读写申请、制度和审批，后端负责状态、权限、金额和判定。第一轮采用 **真实 HTTP + SQLite + LangGraph + 后端 fake 模型 + demo 供应商**，可重复验证，不连接付费模型、真实订票或邮件服务。React 页面已接入 34 项操作，运行方法见 [启动说明](../frontend/README.md)。交付保持当前工作流，APPROVED 与 AUTO_APPROVED 均不触发首次交付。后文是原设计与验证依据，最新执行状态以 [台账](frontend-integration-tracker.md) 为准。

第一条跑通的路径选已有 S-01。张三新建北京到上海的申请，李四查看同一单的审批依据并批准，张三刷新后看到服务端实际状态，王五核对发件箱。**批准、行程单生成、邮件写入分别验收**。先验证这一单，随后扩展到自动通过、退回、驳回、制度变更和降级。发现后端行为与文档冲突时先登记，不在前端补写结果。

| 批次 | 任务 | 本批交付和退出条件 |
|---|---|---|
| 0 现状核验 | P01–P03、B01–B03 | 固定视觉基线、核实交付和报表范围。交付决策可与只读开发并行 |
| 1 只读页面 | F01–F06、A01–A06、A16、A17 | 真账号、真列表、详情、审计和待办可刷新，四角色切换无数据残留。先交付可浏览版本 |
| 2 核心写入 | A07–A10、A14、A15、A18、A19、A30 | 走通 S-01 到实际审批状态，验证自动批准和阻断。交付部分受 B01 约束 |
| 3 其余业务 | A11–A13、A20–A29、A31–A34 | 邀请函、偏好、问答、制度生命周期、重校验、运维和报表分别通过正反例 |
| 4 切换验收 | F07–F09、V01–V20 | 浏览器、接口、回读证据互相对应。保留原前端回退入口，未通过项单列 |

## 2. 优先解决的接口差异

| 编号 | 已核实的事实 | 首版处理和待定事项 |
|---|---|---|
| B01 交付 | [工作流图](../src/travel_desk/workflow/graph.py) 在自动通过和人工批准后结束。[执行器](../src/travel_desk/workflow/engine.py) 的直接审批、重校验也没有自动调用交付，启动恢复只处理中断的规划。现有 delivery/retry 只接收 DELIVERY_PENDING。文档和部分旧测试预期自动交付 | 优先保留当前工作区的行为。APPROVED/AUTO_APPROVED 显示“已批准 / 自动通过，尚未交付”，无行程单时隐藏查看和打印。本次已确认保持现状。只允许管理员重试已有 DELIVERY_PENDING。独立测试库使用后端测试钩子验证此分支。 |
| B02 报表 | [报表路由](../src/travel_desk/api/routes_reports.py) 接收任意已识别账号，查询未按账号过滤。周期基准是服务端日历，审批通过率等部分指标为全历史。目的地排行按次数 | 首版管理员用全库报表。经理保留报表菜单，用 mine 和 reports 的可见摘要统计，并标注范围及时间依据，暂不调用全库报表。员工不调用。按部门隔离与直接 API 访问权限需后端另行核定，菜单隐藏无法解决。不要把次数写成费用排名 |
| B03 契约 | 工作区 34 个方法与路径组合，根目录 openapi.json 有 33 个，缺 POST /api/policy/ask-agent。部分请求使用 Body(Any)。[审批路由](../src/travel_desk/api/routes_approvals.py) 切换数据用 tab，旧说明中有 status=pending | 对照运行时 /api/openapi.json、路由、视图和实际响应补前端类型。审批只用 pending、decided、all，汇总读 summary。发布前记录差异，避免依赖宽泛的自动生成类型 |
| D01 首页与列表 | [摘要](../src/travel_desk/services/views.py) 无事由、分项费用或完整流水，只有城市、申请人、日期、状态、总额、已知小计等。没有跨单动态接口 | 列表标题保留路线，副标题用单号。首页按 updated_at 排最近六单，“最近动态”显示最近更新与真实状态。费用环图保留，个人或团队按可见范围改为状态分布并改标题，管理员可用全库费用构成。禁止逐行拉详情或用相同假分项填图。若一定要个人费用构成，单列聚合接口需求 |
| D02 制度与会话 | [制度视图](../src/travel_desk/services/policies.py) 提供文档元数据、规则、引用和定位，未提供原文件下载。问答无会话历史端点 | “查看原文”改为“查看条款引用”。保留侧栏，历史仅按用户和版本在本次会话保存。空状态展示可点的问题建议，不预置伪历史。需要跨设备历史或全文下载时单独扩展 |
| D03 运维 | [故障面板](../src/travel_desk/api/routes_admin.py) 支持交通超时、无协议酒店、天气不可用。交付写失败只有测试钩子 | 删除模拟交付开关，按后端实际开关显示。管理员在真实 DELIVERY_PENDING 上重试。模板的“重置模拟数据”不能直接映射为清库操作 |

## 3. 前端实现边界

| 当前文件 | 后续改造 | 保留的 UI |
|---|---|---|
| [main.tsx](../frontend/src/main.tsx) | 读取健康信息和用户目录，改用后端字符串 ID。路由通过完整 trip_id 独立加载详情，不能依赖当前列表中已存在该单。增加启动、空、403、404、重试状态 | 头像切换、侧栏、面包屑和详情隐藏路由 |
| [desk.tsx](../frontend/src/desk.tsx) | 拆成 API 客户端、数据类型、展示映射和页面查询。移除 people 数组下标判断、seed、固定条款、cap、reasons、估价、假日志和本地审批生成 | 颜色、图标、状态文案和金额格式 |
| [工作台](../frontend/src/pages/dashboard/workplace/index.tsx)、[列表](../frontend/src/pages/list/basic-list/index.tsx) | 员工 mine，经理 mine / reports 分别请求后按 ID 去重，管理员 all。审批卡按审批记录 ID 区分新旧版本。分页搜索只作用于已获授权的数据 | 双栏工作台、统计栏、筛选、搜索、分页 |
| [新建差旅](../frontend/src/pages/Create.tsx) | 首轮文字、手填和邀请函共享一个申请 ID。服务端槽位回填，增加会议地址和本次偏好；保留用户尚未保存的编辑 | 左侧对话、右侧表单、上传确认弹窗 |
| [高级详情](../frontend/src/pages/profile/advanced/index.tsx)、[结果页](../frontend/src/pages/result) | 分开读取 Trip、audit、itinerary。费用、供应商来源、制度引用、版本变化、审批意见均读真实字段；行程使用指定 revision。当前没有可用交付结果时不给成功承诺 | Steps、标签页、审批弹窗、Result |
| [制度助手](../frontend/src/pages/chatbot/index.tsx)、[制度管理](../frontend/src/pages/list/card-list/index.tsx) | 问答改为请求和证据展示，制度按后端规则 ID 审核。上传、抽取、审核、发布各自提供独立反馈 | 会话、输入框、卡片、规则审核进度 |
| [Tools.tsx](../frontend/src/pages/Tools.tsx) | 拆分偏好、报表、运行状态、故障和发件箱查询，分别展示加载和错误状态 | 原报表卡片、偏好表单及运维列表 |

本次实际落地在 [客户端](../frontend/src/api/client.ts)、[事件流](../frontend/src/api/stream.ts)、[页面展示映射](../frontend/src/desk.tsx) 以及各 React 页面。默认请求 /api，后端不可用时显示错误与重试。原静态端仍可从 FastAPI 根路径打开。偏好已拆至 [Preferences.tsx](../frontend/src/pages/Preferences.tsx)。

### 请求和缓存

1. Vite 5173 通过同源路径 /api 代理到独立 FastAPI 端口，保留请求头、响应状态、X-Trace-Id 和实时流。生产预览也配置代理或同源反代。保留原服务的 / 和 /static，当前阶段不覆盖原静态资源。将来若要同端口替换首页，另验资源路径、缓存和旧版回退。
2. health、users 公开。其余请求含上传、流和行程单均带 X-Demo-User，取自 /users，不能拿角色名或数组序号代替。它仅用于演示身份。切人先中止旧读请求及流订阅，清空页面和查询缓存，忽略迟到响应；后端已开始的写入仍可能成功。
3. 身份、scope、tab、period、trip_id、revision、制度版本参与对应缓存键。写成功后重新读详情、审计、相关列表和统计，审批还要刷新角标，交付刷新行程与发件箱，制度发布刷新选项和待审批提示。浏览器只保存必要界面状态，不迁移 tc.preview.v1.* 中的任何申请、价格或制度。
4. 错误统一读取 error.code、message、details、trace_id、retryable。401 重选身份，403 禁止操作，404 显示不存在或不可见，409 刷新状态并保留本地输入供比对，413/415 提示文件限制，422 定位字段，503 说明不可用。成功状态不得由浏览器抢先写入。

### 表单、流和重试

- POST /trips 只在首次明确发消息、保存、上传或提交时触发，首轮可带 text。创建返回 {trip, assistant}，201 也检查 assistant.error。创建无幂等保障，用单个进行中的请求防重，响应丢失先回列表核实。获得 ID 后改用可刷新的编辑地址，后续不再重复建单。
- from/to/start/end/purpose/budget 对应 origin、destination、start_date、end_date、purpose、declared_budget_fen。日期保留 YYYY-MM-DD，演示示例基于 health.demo_today。常驻地作为建议。按十进制字符串转换为整数分，展示再转元。total_fen 为 null 时只展示已知小计和缺项，零值显示 ¥0。不得在浏览器重新计算是否违规、是否自动审批。
- 手填 PATCH 只发变更字段，null 表示清空；图片确认的 null 表示跳过。保存可以不完整，提交前先保存变更，带最新 expected_revision。手改与 AI 更新串行化，同字段冲突提示选择，不假定每次保存都会升版。
- messages 和 submit 用 fetch POST 读取 text/event-stream，分块解码 UTF-8，处理跨块 CRLF、注释心跳和多个帧。流前 JSON 错误单独处理。按 event_id 去重，识别 status、slots、token、citation、trip_status、plan、violations、approval_required。done / error 是流终点，done 仍可能是阻断。终点或断线均回读详情，处理中短时有限轮询。无 Last-Event-ID 续传。
- submit、decision、revalidate、publish 每次意图生成 Idempotency-Key，messages 也提供。按身份、资源、版本、动作与请求内容绑定。禁用重复点击，结果未知时先查状态，同一请求重试沿用原键，改变内容后创建新键。重放短流仍需回读，不能重复建审批卡或邮件。

### 状态与按钮

| 服务端状态 | 展示及可执行操作 |
|---|---|
| COLLECTING | 本人编辑、追问、上传、保存、提交。若上一版有 request_changes，显示退回意见。NO_APPROVER 是错误原因 |
| POLICY_BLOCKED | 展示 blocks 并定位表单。有效修改回到 COLLECTING 后可重提，不能直接重试提交 |
| VALIDATING / PLANNING | 显示进度，禁止重复操作。规划也可能只发 status 事件 |
| PENDING_APPROVAL | 显示审批理由、违规、适用条款。仅当前版本待办的直属经理可处理，不能自批。出现 policy_change_notice 时本人或直属经理可重校验 |
| APPROVED / AUTO_APPROVED | 分别展示人工批准或自动通过。无行程单则说明尚未交付，禁止再次审批 |
| DELIVERY_PENDING | 展示交付状态、错误及次数，只有管理员可重试 |
| DELIVERED | 回读 delivery.itinerary_url 对应版本，获取成功才展示行程和打印。Outbox 只表示本地记录 |
| REJECTED | 终态，只读展示意见，不能用原单重提 |

## 4. 联调方式和完成定义

使用新的临时目录，明确设置 TRAVEL_DESK_DATA_DIR、TRAVEL_DESK_DB、TRAVEL_DESK_CHECKPOINT_DB、TRAVEL_DESK_UPLOAD_DIR 都指向该目录内的独立位置，防止继承用户数据路径。固定 DEMO_TODAY=2026-10-20、TRAVEL_DESK_LLM_MODE=fake、TRAVEL_DESK_PROVIDER_MODE=demo，另设 TRAVEL_DESK_PORT（建议 8010，Vite 代理目标同步）。在仓库根目录启动 uv run --offline travel-desk，在 frontend 下启动 npm.cmd run dev。先验证健康、用户、代理和事件流，使用隔离账号及测试素材。测试期间不要对默认 var 或用户运行中的实例执行 reset。

| 测试层 | 后续执行 | 判定依据 |
|---|---|---|
| 后端基线 | uv run --offline pytest -q，按失败节点复测 | 将接入前已存在的失败与接入回归分列 |
| HTTP / SSE | uv run --offline python scripts/e2e_scenarios.py artifacts/integration/独立批次名 --runs 3 --mode fake | 该脚本自建临时实例并重置，按场景读取实际结果。交付契约未定时保留失败 |
| 前端 | npm.cmd run build，补充解析器、金额、权限和状态映射测试 | 类型、构建、断帧、未知结果、空值与错误分支可复现 |
| 浏览器 | 基于 [check.mjs](../frontend/check.mjs) 增加 API 专用脚本，按新建记录 ID 查找，等待真实响应替代固定等待 | 不拦截为假成功，不依赖种子列表顺序。记录浏览器操作、API 响应和刷新后状态。桌面 1536×940、移动 390×844 与原截图对照 |
| 切换 | 先在独立代理环境验证构建产物，确认旧入口仍可用 | 关键路径、权限、重复写保护和刷新持久化均通过。未解决的交付或报表范围问题不得标为全量通过 |

每完成一项立即更新[执行台账](frontend-integration-tracker.md)。涉及后端行为变化时先记录原因、预期和影响，再单独实施并补回归。真实模型、实时供应商、线上认证及公网发布不在此轮默认联调范围。


## 5. 本次交付与复验

隔离测试可由 Vite 5173 转发到 8010，原服务可通过 DESK_API 切换。请用 scripts/start-integration.ps1 启动独立实例，该脚本和前端构建测试均显式指定当前仓库 src。运行 npm.cmd run build 和 npm.cmd run check:isolated 可复核构建版。该测试在系统临时目录建立独立库，故障注入、停机、重启、发布与清库均限定在该进程。开发库的 check-live.mjs 覆盖四身份、问答和上传。所有验收范围与例外见台账末尾。

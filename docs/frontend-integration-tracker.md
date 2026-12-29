# 前后端联调任务与功能验收台账

更新于 2026-12-15　|　[对接方案与状态映射](frontend-integration-plan.md)　|　[路由源码](../src/travel_desk/api)　|　[后端场景脚本](../scripts/e2e_scenarios.py)

**34 项接口均已接入 React 页面，并走过真实 HTTP 主路径。** 20 组场景均有实测记录，覆盖程度见各行。R012–R013 为隔离回归。当前 5173 已指向 8011 的 real/live，实测范围见 R014。自动和人工批准后按当前契约停在批准状态。原 API 套件 21 通过、4 失败，均因旧断言要求自动交付。详见 R012。

## 维护方法

- 一行对应一个任务。开发状态用「待办、进行中、已实现、阻塞、完成」，联调用「未测、通过、失败、阻塞」，功能用「待验、正常、部分正常、异常、阻塞」。实测的拒绝访问、驳回、阻断若符合预期，判为正常。
- 每次提交改动更新相关行的开发状态。每次测试在文末追加运行编号、日期、环境、操作、预期、实际、证据和问题；接口行和功能行引用同一运行编号。失败后保留旧记录，再追加复测。同步更新顶部统计。
- 页面发出真实请求、响应展示正确、刷新回读一致且关键权限和异常分支通过，才将任务标为完成。纯接口测试、模拟 UI 演示、构建成功分别记账。未执行写「未测」，不提前填通过。跨任务缺陷使用 B 编号关联。
- 证据建议存到 artifacts/integration/日期-批次/，含脱敏响应摘要、必要 SSE 帧、截图和测试输出。记录 trip_id、revision、trace_id 用于串联。凭证、完整请求头、上传原件和个人信息不写入证据。

## 一、准备、通用工程和切换

| ID | 小任务和验收要求 | 开发 | 验证结果 / 记录 |
|---|---|---|---|
| P01 | 对照已确认 UI、现有页面和旧客户端，列出替换位置 | 完成 | 已核对，见方案第 3 节 |
| P02 | 核对每个实际路由，检查静态 OpenAPI 差异 | 完成 | 34 对 33，见 R000 |
| P03 | 在隔离数据库抽测关键后端用例，登记原有失败 | 完成 | 已执行，见 R001，未通过项仍开放 |
| B01 | 明确首次交付由谁触发，统一人工、自动、重校验、重启和重试预期 | 完成 | 用户确认保留当前后端逻辑；批准不等于交付，R002 实测 AUTO_APPROVED，无行程单。首次交付扩展不纳入本轮 |
| B02 | 明确报表权限和周期，验证经理仅获允许数据 | 已实现 | R012 · 经理只用可见摘要，直接 API 仍缺角色限制 |
| B03 | 按运行时 OpenAPI 与实际响应补齐类型，对齐审批查询参数 | 已实现 | R012 · 34 项运行时契约、审批 tab，部分动态字段仍用 any |
| F01 | 固定截图基线和现有路由，配置隔离测试目录及 Vite /api 代理 | 已实现 | R012 · 隔离后端与 Vite 两种代理 |
| F02 | 抽取 JSON、FormData 客户端，统一身份头、错误、trace_id、超时和取消 | 已实现 | R012 · 身份、JSON、上传、错误、停机重连 |
| F03 | 区分列表摘要、完整申请、审批快照和行程快照；测试元分、日期、空值和状态映射 | 已实现 | R012 · 金额、缺项、审批卡、行程快照 |
| F04 | 用户 ID 取代数组下标，切人失效缓存，刷新直达详情，防旧响应覆盖 | 已实现 | R012 · 真实 ID、四身份切换、深链 |
| F05 | POST SSE 解析及终点回读；分片、心跳、断网、短流重放测试 | 已实现 | R012 · 分片、心跳、中断、真实流回读 |
| F06 | 按角色整合首页、列表、角标与最近动态，处理无数据、部分失败和加载状态 | 已实现 | R012 · 工作台与授权列表、审批角标 |
| F07 | 将模拟演示脚本与真实 API 浏览器测试分离，测试用本次生成的 ID | 已实现 | R012 · 开发与构建脚本分离 |
| F08 | 移除默认模拟数据、前端定价和决定逻辑，检查无假成功或失败回退到旧数据 | 已实现 | R012 · 无浏览器报价、制度或决定兜底 |
| F09 | 构建、独立部署预览、刷新直达、原入口回退、整理验收报告 | 已实现 | R012 · 构建、冷启动与旧入口 |

## 二、34 个 API 操作逐项对接

接口路径均为完整路径。K 表示 Idempotency-Key 必填。请求的业务身份由 X-Demo-User 传递。审批和制度动作成功后仍应回读。此表的「联调」仅记录新版前端接入后的结果。

| ID | 方法和路径 | 页面、字段和最小验收 | 开发 | 联调 | 功能 | 记录 |
|---|---|---|---|---|---|---|
| A01 | GET /api/health | 启动读取 status、db、demo_today、llm_mode。服务不可用要可重试 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A02 | GET /api/users | 头像切换读取 users、role、manager_id、home_city。无效旧 ID 重新选择 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A03 | GET /api/trips | 按 scope 查询 mine、reports、all。校验空列表、禁止范围、搜索和已知小计 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A04 | GET /api/trips/{trip_id} | 详情、编辑和结果页直达。核对 slots、plan、cost_breakdown、blocks、violations、approval_reasons、delivery 和 revision | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A05 | GET /api/trips/{trip_id}/audit | 按 seq 展示 events，保留条款 refs、操作人、退回意见和历史版本 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A06 | GET /api/policies/{version} | 按绑定版本读取 rules、quote、locator、problems。旧版不混用当前条款 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A07 | POST /api/trips | 以空对象或 text 首次建单。处理 201 带 assistant.error，确保不重复创建 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A08 | PATCH /api/trips/{trip_id}/slots | expected_revision 和非空 slots 差量，草稿刷新保留。核对清空、422、409 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A09 | POST /api/trips/{trip_id}/messages | text、expected_revision，建议带键。流式追问、更新槽位，已填内容不重复问 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A10 | POST /api/trips/{trip_id}/submit | K，expected_revision。呈现进度和真实分支，验证缺项、阻断、无上级、重放 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A11 | POST /api/uploads | multipart file，PNG/JPEG，默认上限 10 MiB。返回上传 ID，测试 413、415 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A12 | POST /api/trips/{trip_id}/image-extractions | COLLECTING 下提交 upload_id。弹窗可核对、编辑或取消，确认前申请不变 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A13 | POST /api/trips/{trip_id}/image-extractions/{extraction_id}/confirm | expected_revision、fields，检查会议地址、跳过 null、重复确认和审计 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A14 | POST /api/trips/{trip_id}/decision | K，revision、decision、comment。approve、reject、request_changes 分测；后二者意见必填，禁止自批或越级 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A15 | POST /api/trips/{trip_id}/revalidate | K，revision。读 previous_revision、outcome、trip。旧卡失效，重算不再查供应商 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A16 | GET /api/policies | 版本选择、当前制度、归档、草稿和管理员 rule_counts。普通用户不可见草稿 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A17 | GET /api/approvals | 经理专用 tab=pending / decided / all，读取 approvals、summary；区分审批记录 status 与 trip_status | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A18 | POST /api/trips/{trip_id}/delivery/retry | 仅管理员对 DELIVERY_PENDING 调用。失败后保留错误和次数，成功不重复写信 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A19 | GET /api/trips/{trip_id}/itinerary | 带 revision 获取行程快照，测试未生成 404、版本和打印内容 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A20 | POST /api/policy/ask | question、可选 version。展示 answerable、answer、citations、retrieval、generator。拒答无伪引用 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A21 | POST /api/policy/ask-agent | 同问答入参。识别 agent.mode、grounded、needs_clarification；fake 回退单独验收 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A22 | GET /api/reports | period=week / month / quarter / year；金额、趋势、构成、部门、目的地次数和审批效率分别核对范围 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A23 | POST /api/policies | 管理员 multipart file、version、effective_date，MD / 文本 PDF，扫描 PDF 和重名错误可见 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A24 | POST /api/policies/{version}/extract | overwrite 默认 false，覆盖需显式确认。核对 candidates、复用、替换和抽取失败 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A25 | PATCH /api/policies/{version}/rules/{rule_id} | status 为 confirmed、rejected 或 unsupported。修改 value / condition 时填写 modification_reason，检查无效引用 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A26 | POST /api/policies/{version}/publish | K。展示未处理候选和缺失类型。确认旧版归档，待审批出现制度更新提示 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A27 | GET /api/users/{user_id}/preferences | 员工和经理仅查本人，管理员不可用。显示空偏好 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 偏好复测 |
| A28 | PUT /api/users/{user_id}/preferences | avoid_early_departure、notes。核对本次覆盖与 preferences_used 快照 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 偏好复测 |
| A29 | DELETE /api/users/{user_id}/preferences | 本人清空后回读空值，历史申请快照不变 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 偏好复测 |
| A30 | GET /api/outbox | 管理员按 trip_id、kind 核对 emails，区分 trip_delivery 与 workflow_notification | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A31 | GET /api/health/providers | 管理员看运行模式、供应商状态、故障和最近错误，不展示密钥 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A32 | GET /api/demo/faults | 管理员加载实际开关状态，刷新一致 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 开发版 |
| A33 | POST /api/demo/faults | fault、enabled。逐个测 transport_timeout、no_protocol_hotel、weather_unavailable，测试后恢复 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |
| A34 | POST /api/demo/reset | 限管理员独立危险操作，确认串 RESET_DEMO_DATA。仅在专用临时库验证，取消不得发请求 | 已实现 | 主路径通过 | 正常（实测范围） | R012 · 临时构建版 |

## 三、浏览器功能验收

所有行都需结合页面、接口与回读确认。测试素材见 [tests/fixtures](../tests/fixtures)。S 编号与 [product.md](product.md) 一致，交付断言待 B01 确定后复核，保留原测试结果。

| 场景 | 操作及关键检查 | 关联任务 | 联调 | 功能 | 证据 |
|---|---|---|---|---|---|
| V01 / S-01 | 张三，北京→上海，2026-10-28 至 30 日，预算 400000 分。方案 476000 分，超 76000 分，违规 0、审批理由 2。李四批准，同单核对行程与唯一交付邮件 | A07–A10、A14、A17、A19、A30 | 主路径通过 | 正常（实测范围） | R012 · 批准回读，未生成行程 |
| V02 / S-02 | 10 月 25–26 日北京→上海，预算 250000 分，自动通过，无人工待办。单独检查交付 | A10、A17、A19 | 主路径通过 | 正常（实测范围） | R012 · 自动通过，未触发首次交付 |
| V03 / S-03 | 成都备用酒店每晚 450 元超 400 元上限，显示来源和超标金额，进入审批 | A04、A10、A33 | 主路径通过 | 正常（实测范围） | R012 · 备用酒店与超标 |
| V04 / S-04 | 提前 2 天订机票，展示提前期违规及条款，可进入审批 | A04、A06、A10 | 主路径通过 | 正常（实测范围） | R012 · 提前期违规 |
| V05 / S-05 | “下周去杭州”只补缺失信息，不猜具体日期。切页后继续同一申请 | A07–A09 | 主路径通过 | 正常（实测范围） | R012 · 多轮同单刷新 |
| V06 / S-06 | 10 月 19 日出发被阻断，无供应商调用，改日期后同版本重提 | A05、A08、A10 | 主路径通过 | 正常（实测范围） | R012 · 阻断修正后重提 |
| V07 / S-07 | 驳回需意见，原单终止，只有流程通知，不生成交付邮件 | A14、A30 | 主路径通过 | 正常（实测范围） | R012 · 拒绝需意见并通知 |
| V08 / S-08 | 要求修改，revision 加一，申请人见意见、修改重提，新旧决定可追溯 | A05、A08、A14、A17 | 主路径通过 | 正常（实测范围） | R012 · 退回保留意见，第 2 版重提 |
| V09 / S-09 | 交通超时，总价为空且显示已知小计，禁止按零自动通过 | A03、A04、A33 | 主路径通过 | 正常（实测范围） | R012 · 交通缺价展示已知小计 |
| V10 / S-10 | 待审批时重启隔离服务，待办仍在，重复决定和重复写信受控 | A14、A17、A30 | 主路径通过 | 正常（实测范围） | R012 · 重启待办和同键决定 |
| V11 / S-11 | 使用 shanghai_supplier_conference.png，上传、识别、取消、编辑确认、审计 | A11–A13 | 主路径通过 | 正常（实测范围） | R012 · 邀请函上传确认 |
| V12 / S-12 | v1.3.md 上传至发布，旧单重校验，480 元超新上限 450 元，旧卡失效，供应商调用数不增加 | A15、A23–A26 | 主路径通过 | 正常（实测范围） | R012 · 450 元上限与供应商调用不变 |
| V13 | 四账号切换，员工和管理员无审批动作，赵六不能审批张三，旧请求不串数据 | A01–A05、A14、A17 | 主路径通过 | 正常（实测范围） | R012 · 四身份及越权 404 |
| V14 | 普通问答、归档版引用、拒答、增强回退、空历史；真实模型表现另测 | A06、A16、A20、A21 | 主路径通过 | 正常（实测范围） | R012 · 问答、增强回退及版本 |
| V15 | 偏好保存、覆盖、清空、跨人拒绝、历史不可变 | A27–A29 | 主路径通过 | 正常（实测范围） | R012 · 偏好持久化和历史快照 |
| V16 | 工作台、列表、审批角标和报表对账。空库、跨月和部门隔离 | F06、A03、A17、A22 | 部分覆盖 | 正常（实测范围） | R012 · 报表与授权范围，跨月边界未造数 |
| V17 | 管理员故障、错误回读、模拟交付失败测试钩子、重试、发件箱、隔离库重置 | A18、A30–A34 | 主路径通过 | 正常（实测范围） | R012 · 故障、交付测试钩子和重置 |
| V18 | 重复点击、断流、同键重放、异体同键 422、过期版本 409、无上级、后端停机 | F02、F05、A09、A10、A14 | 部分覆盖 | 正常（实测范围） | R012 · 停机、异常状态和幂等，未实测流中物理断网 |
| V19 | 桌面与手机逐页对照原样式，验证菜单、弹窗、长字段和空状态 | F01、F07 | 部分覆盖 | 正常（实测范围） | R012 · 桌面和手机主要页面，非逐像素比对 |
| V20 | 构建预览、详情深链、冷启动、回退、清除浏览器业务缓存后仍能从服务端还原 | F08、F09 | 主路径通过 | 正常（实测范围） | R012 · 原入口、构建版及冷启动 |

## 四、按时间追加的实测记录

### R000 · 2026-12-15 · 静态对照

读取 src/travel_desk/api/routes_*.py，用 Python AST 合并 APIRouter 前缀与装饰器路径，按 HTTP 方法和路径同根目录 openapi.json 的 paths 比较。结果为 34 比 33，差集仅 POST /api/policy/ask-agent。检查新版 desk.tsx、main.tsx、页面和 check.mjs，业务仍来自浏览器模拟数据。历史 UI 截图在 frontend/.qa，不能作为真实接口证据。

### R001 · 2026-12-15 · 接入前后端基线

工作区 HEAD 12b7b55，包含已有未提交改动。工作流 graph.py、engine.py 的 SHA-256 前 12 位分别为 F518E3546CF9、36D0F32CA5AD。Windows，Python 3.11.0，pytest 9.1.1。[测试配置](../tests/conftest.py) 使用临时库、fake 模型、demo 供应商和 2026-10-20。沙箱内 asyncio 初始化在 socketpair 阻塞，改用本机隔离测试运行，关闭插件自动加载并显式启用 pytest_asyncio.plugin。以下是有效运行的节点与断言摘要。未调用浏览器或真实外部模型。

| 测试节点 | 结果 | 实际观察 |
|---|---|---|
| tests/test_api.py::test_s01_over_http_submit_stream_then_approve_delivers_once | 失败 | 第 347 行，提交、重放、待办和批准 HTTP 200 已通过，返回 APPROVED，预期 DELIVERED，后续断言未运行 |
| tests/test_workflow.py::test_s02_auto_approved_is_delivered_without_an_approval | 失败 | 第 171 行，状态事件只有 VALIDATING、AUTO_APPROVED，少 DELIVERY_PENDING、DELIVERED |
| tests/test_api.py::test_ac002_s05_asks_only_for_missing_fields_then_updates_without_repeating | 通过 | 缺项追问与补充 |
| tests/test_workflow.py::test_s06_hard_block_never_calls_a_provider | 失败 | 第 206 行，日期阻断、无供应商调用、修改清除阻断均通过，重提后 AUTO_APPROVED，预期 DELIVERED |
| tests/test_api.py::test_ac003_image_extraction_is_a_proposal_until_confirmed | 通过 | 提议与确认分离 |
| tests/test_api.py::test_trip_list_scopes | 通过 | 差旅列表权限范围 |
| tests/test_api.py::test_role_gated_endpoints | 通过 | 受角色限制的接口 |

复测命令（项目根目录，使用现有虚拟环境）：

```powershell
.\.venv\Scripts\python.exe -B -m pytest -q -p no:cacheprovider --tb=short `
  tests/test_api.py::test_s01_over_http_submit_stream_then_approve_delivers_once `
  tests/test_workflow.py::test_s02_auto_approved_is_delivered_without_an_approval `
  tests/test_api.py::test_ac002_s05_asks_only_for_missing_fields_then_updates_without_repeating `
  tests/test_workflow.py::test_s06_hard_block_never_calls_a_provider `
  tests/test_api.py::test_ac003_image_extraction_is_a_proposal_until_confirmed `
  tests/test_api.py::test_trip_list_scopes `
  tests/test_api.py::test_role_gated_endpoints
```

结论为 3 failed, 4 passed。三处失败都指向 B01 的交付语义差异。没有证据表明新前端造成这些失败。测试范围不包括全量后端回归、实际 Vite 代理或新版页面联调。

### R002 · 2026-12-15 · 基础客户端联调

上次启动被自动审批服务额度故障中断，未执行；本次重新审核后成功启动。脚本 `scripts/start-integration.ps1` 将数据、SQLite、检查点和上传全部指向 `artifacts/integration/runtime`，fake/demo 模式、日期 2026-10-20、端口 8010；没有修改原数据库或后端业务代码。

执行 `cd frontend; node check-api-foundation.mjs`，5 组全部通过：

1. 通过新增客户端获取 health/users，四账号用真实 ID 查询允许范围。
2. 员工查询 all 返回 403，保留服务端错误码和 trace_id。
3. SSE 按单字节切分中文、CRLF、心跳、重复 event_id，正确得到两条事件。
4. 无终点流抛错，不标成功。
5. 真实创建北京到上海 10 月 25–26 日申请、PATCH、POST SSE 提交，终点 done；GET 回读 AUTO_APPROVED、itinerary_url=null。

`npm.cmd run build` 通过（有依赖 use-client 与大包警告）。证据：[results.json](../artifacts/integration/foundation/results.json)，可复现脚本：[check-api-foundation.mjs](../frontend/check-api-foundation.mjs)。此记录验证请求层，不代表页面接入或浏览器验收；原 UI 仍使用模拟数据。尚未测试代理、上传、超时、身份切换竞态和幂等重放，不标完成。

### R003 · 2026-12-15 · 偏好页面正式接入

新增 frontend/src/pages/Preferences.tsx，保留原卡片、复选框、备注和保存布局，接入 GET/PUT/DELETE /users/{user_id}/preferences。新增清空按钮、错误和加载状态、写入锁以及写后 GET 回读。页面标识“真实接口 · 偏好”，其他页面仍标明模拟数据，不混淆接入进度。

本批为 A27–A29 的页面实现与最小联调；尚不标整组 V15 完成：历史快照和完整身份切换仍待测试。当前身份桥接从服务端用户目录按展示名唯一匹配真实 ID，无匹配或重名会阻止操作；F04 后续须替换为统一 ID 驱动身份，不能将此桥接当作 F04 完成。

首测失败：旧 Vite 未加载新增代理，请求返回 HTML。重启核实属于本项目的 Vite 后解决。次测失败：测试脚本未匹配 Ant Design 自动插入间距的“保 存”按钮，改为间距兼容定位。最终 `node check-preferences.mjs` 通过：页面真实加载、PUT 保存、刷新持久化、DELETE 清空及 GET 回读、跨用户 403、无页面异常。证据见 artifacts/integration/preferences/results.json 与 desktop.png。此前构建通过；本批后续整体构建仍需随下一批复验。后端业务逻辑及交付流程均未修改。

### R004 · 2026-12-15 · 身份和申请
运行时 OpenAPI 34 项，健康状态和数据库均 ok。统一 user.id 取代姓名匹配。TypeScript 和偏好浏览器回归通过。Edge 实测 A01、A02、A03、A07、A10，申请 4c401241-29ee-45a9-b278-943c66740d58，476000 分、超 76000 分、违规 0、审批理由 2。首测脚本误点同名标题并等待旧模拟条款编号，改用真实条款链接。逐项结果见 [实测日志](../artifacts/integration/live/checks.md)。

### R005 · 2026-12-15 · 核心审批
Edge 申请 2a148850-da84-401c-adda-f0422d8821c3 实测 PATCH、提交、详情、审计、待办、批准，GET 回读 APPROVED。经理报表没有全库请求。赵六同单详情及审计均为 404，页面正确显示不可见。测试等待“重试”时受按钮间距影响超时，改为核对错误内容。

### R006 · 2026-12-15 · Edge 开发版
check-live.mjs 全程通过。申请 22dc004f-9e6d-4613-a394-4e6919f94ad6 从表单改事由、校验、条款、审批至批准。四身份可切换，越权返回 404。普通问答显示 500 元引用，增强模式显示 fallback。管理员可见全库统计、供应商与发件箱，员工上传邀请函后确认回填上海。390×844 工作台截图已保存。A09 多轮与制度写入另测。

### R007 · 2026-12-15 · 隔离构建版回归
临时 SQLite、独立进程和 Vite preview。预算输入按数值比对后，多轮杭州问答与刷新通过。自动通过、成都备用酒店、提前期违规、日期阻断改正、驳回通知通过。退回意见未显示，查明通知事件也带 decision 字段但不含意见，改为只从 decision_recorded 取意见，随后复测。

### R008 · 2026-12-15 · 退回复测和故障测试
退回意见修复后，第 2 版修改重提通过。三个供应商故障逐个开启、读回、恢复，交通缺价展示已知小计。测试钩子在临时库模拟写入失败，管理员重试后行程可读、仅一封交付邮件。v1.3 文件上传、抽取成功，尝试确认无效引用得到预期 422，调整为拒绝该条、保留 unsupported。发布弹窗选择器与普通 Modal 不同，改按确认按钮名称定位。

### R009 · 2026-12-15 · 发布、重校验与重置
构建版发布弹窗复测通过，v1.3 逐条审核并发布，申请 156d4e64-29cb-47a1-bcfe-2c768250fe60 重校验绑定新版本。独立临时库输入确认串后重置，列表回读为空。主预览库未重置。

### R010 · 2026-12-15 · 恢复与幂等
停机初测脚本等待头像和空标签页，分别改为在已加载的管理页刷新并等待重新连接。复测通过，停止临时服务时出现预期 ECONNREFUSED，重启同库后恢复待办，同键重复批准只记录一次，异体同键被拒。偏好覆盖与清空不改变历史快照。重校验后住宿上限 45000 分，provider_call 数不增。客户端 5 组测试复跑通过。

### R011 · 2026-12-15 · 整体验证
check-live.mjs 和 check-isolated.mjs full 均通过，见 [开发版日志](../artifacts/integration/live/checks.md) 和 [独立构建版日志](../artifacts/integration/isolated/checks.md)。覆盖原入口、空库、草稿金额 123.45 元写成 12345 分、搜索、409/422/404、无上级提示、四身份。手机 390×844 列表、详情、问答、新建、偏好均无页面级横向溢出。首页缩窄后单号与日期紧挨，增加间距。
### R012 · 2026-12-15 · 当前工作区复测

虚拟环境默认指向另一份 checkout。逐文件比较 src/travel_desk 下 Python 文件未见差异，现将启动与隔离验证固定到本仓库 src 和测试素材。8010 已重启，Python 导入路径已核实。早期结果仅作排查记录，以下为复测依据。

- [客户端](../frontend/check-api-foundation.mjs) 5 组通过。[偏好](../frontend/check-preferences.mjs) 保存、刷新、清空和越权拒绝通过。
- [开发版 Edge](../frontend/check-live.mjs) 真实申请 f7289a5e-e300-4825-bd90-581ea399d728 人工批准，四角色权限、制度引用、邀请函和报表通过。[截图和逐项记录](../artifacts/integration/live/checks.md)。
- [构建版 Edge](../frontend/check-isolated.mjs) 使用临时数据库、动态端口和 Playwright。由接口准备部分申请，页面核对详情并操作关键按钮。服务重启时代理预期短暂拒绝连接。退回重提 6c0f6f73-26cd-4ab8-87cb-a648615b4b73，重校验 8205b7d1-cb12-4eb1-861e-74ec208d492a，故障、行程和重置均通过。[逐项记录](../artifacts/integration/isolated/checks.md)。
- [原 API 回归输出](../artifacts/integration/api-regression.txt) 为 tests/test_api.py 共 25 项。S01、AC013、AC016、AC012 在预期 DELIVERED 处失败，3 项实际 APPROVED，1 项 AUTO_APPROVED。保留原测试和业务代码。独立测试钩子只用于构造待交付，管理员重试后生成唯一交付邮件。
- 构建通过，主包约 1.79 MB，存在依赖 use client 和包体积警告。审批与制度动作使用幂等键。现有后端报表只要求识别身份，前端经理不发全库请求，直接 API 越权风险仍在。当前结果不代表所有负例、真实外部模型和线上授权验收。

### R013 · 2026-12-15 · 扩展页面检查

开发版申请 a05ebafc-cc93-44ac-a4c8-6f2853067e0b。审批角标和 summary 一致，pending、decided、all 均成功。管理员四个周期逐一匹配 period 和 period_start。切换 v1.0 获得归档引用，无关问题拒答且 citations 为空。取消邀请函后目的地仍为空，复传时首测在旧弹窗退出前填入地址导致比对失败，等待弹窗关闭后复测通过，确认写入编辑后的地址且产生 image_confirmed。390×844 五个内页无横向溢出。此次未验证手机所有管理弹窗、人工制造跨月数据和流中真实物理断网。

### R014 · 2026-12-15 · 真实模型与实时供应商

[启动脚本](../scripts/start-real.ps1) 固定当前仓库 src、8011 和 var/real，日期取启动当日。Vite 开发与预览默认代理到 8011。8010 保留为独立 fake/demo，回归脚本先校验模式。问答缓存按模式分开，真实运维界面隐藏故障和重置操作。

- 通过 Edge 提交测试申请 78b53064-2e7e-4eff-a5d7-4f5fe19c1a31。北京到上海，12 月 18–20 日，预算 4000 元。创建 201，提交 SSE 200，详情与审计 GET 200。最初脚本等待 SSE response.finished 未结束，停止等待进程，另开 Edge 回读同单验证结果、摘要、来源及运维状态，未重复提交。
- qwen3.8-max 提取槽位 841 tokens、生成行程摘要 434 tokens。按项目 [用量台账](../artifacts/llm-usage.jsonl) 合计估算 0.0459 元，非账单实扣。审计显示两次 live_transport、一次 live_weather_qweather、一次 live_hotel_hybrid 均 ok。酒店使用本地协议目录 demo_fixture。交通 1220 元、酒店 800 元、伙食 300 元，合计 2320 元。AUTO_APPROVED，未交付。
- [页面截图](../artifacts/integration/real-plan.png)。构建通过。本次实测未覆盖真实视觉模型、制度问答和人工审批，未订票、支付或外发邮件。

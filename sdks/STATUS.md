# SDK 状态与验证边界

**2026-12-03 新增官方 TypeScript SDK（六语言对齐）**：当前官方支持 **6 种语言**：**Go、TypeScript、Rust、Python、Java、Zig**。新增 `sdks/typescript/`（`@authgebra/sdk` `0.2.0`，Node.js 20+ 原生 `fetch`，零运行时依赖，ESM + `.d.ts`，`strict` + `noUncheckedIndexedAccess`），覆盖 102/102 OpenAPI `operationId`、207 个 schema、`AuthgebraClient` / `AuthgebraApiError` / `AuthgebraTransportError` / `AuthgebraProtocolError` / `AuthgebraPaginationError`、C2 校验与 `metaRaw` 无损 64 位计数；通过 `tsc --noEmit` 与 `node --test`（35/35：102/102 契约对齐 + 25/25 跨语言共享夹具 + 本地 HTTP 行为测试），当前状态 **`CONTRACT_TESTED`**（真库 live 联调尚未执行）。

**2026-11-06 C# 撤回**：C# 源码、生成链与分发入口已按用户要求移除；下方 2026-11-04 历史六端数据（含撤回前的 C#）仅保留为历史验收记录。

**2026-11-06 SDK 0.1.0 发布渠道**：用户批准 SDK 公开、保留专有商业许可，服务端继续私有。
公开 SDK 仓库与安装说明见 [DISTRIBUTION.md](DISTRIBUTION.md)。GitHub 制品和各中央 registry 分开验收；
历史“未授权公开发布”的边界已由本次裁决替代，历史测试证据保持不变。

**2026-12-03 SDK 0.2.0 GitHub 正式发布**：对齐 102 个 OpenAPI 操作（新增 ADR-30 `POST /api/v1/auth/federated/login` 与 `LoginResponse` 契约统一，OpenAPI SHA256 `069a98555159235009c2c99b864ad265522599df82296d7b07c656ca439a5b28`，207 schemas / 1066 fields / 2223 schema locations 全部通过 `sdk-type-coverage.py --check` 与 `sdk-gates.sh --generated-only`）。已在公开镜像 `iwen-conf/authgebra-sdks` 发布标签 `v0.2.0` 与 `sdks/go/v0.2.0` 及 GitHub Release；按所有者裁决暂不上传 PyPI/crates.io，`v0.1.0` 历史标签与产物保持不变。

**2026-11-08 SDK 0.2.0 C2 HTTP decode（unreleased）：** five SDKs reject empty / bare 64hex / `v2:` / `C2:` / uppercase hex / truncated roots on the real HTTP success-decode path and accept `c2:` + 64 lowercase hex. OpenAPI pattern remains `^c2:[0-9a-f]{64}$` (digest `5ba13915e46d4dee8e0852375379cede8320334f9b370f4e334463338db8443f`). `sdk-gates.sh --generated-only` OK; `sdk-gates.sh rust` OK on `.60`. Isolated five-language live ordinary group PASS (`sdk-integration.sh`, IT-11 NOT_RUN this round). Live impact-preview checksum twice identical `c2:` root; Python SDK decoded the same value. Published **0.1.0** GitHub/registry artifacts were not overwritten. Public mirror has no `v0.2.0` tag; PyPI and crates.io still serve 0.1.0 only. C# remains withdrawn. Server remains `NO_RELEASE`. Evidence: [20261108-c2-14-sdk-020.md](../docs/03-执行任务/15-增量发布与生产可用性修复/evidence/C2-only/20261108-c2-14-sdk-020.md), [20261108-c2-19-remaining-dod.md](../docs/03-执行任务/15-增量发布与生产可用性修复/evidence/C2-only/20261108-c2-19-remaining-dod.md), [DISTRIBUTION.md](DISTRIBUTION.md).

Updated 2026-11-06: all SDKs remain INTEGRATION_TESTED, unreleased. Current type-system evidence: [TYPE-SYSTEM-20261106.md](TYPE-SYSTEM-20261106.md).

Current audit: 101 operations, 42 body operations, 206 components and 1063 fields. The two new components model the existing fixed mutation acknowledgement. Native, minimum-version, real integration, in-flight writes and TLS evidence are recorded separately.

The sections below retain the 2026-11-04 historical evidence.
本表为 SDK 当前状态入口；旧阶段记录与首次失败证据不回写。

## 本轮完成

- 六端原生真实集成测试，Python 同步/异步均覆盖；没有跨语言业务场景解释器。
- 登录 / 当前用户、Allow 与 Deny、BatchCheck 去重分区、同代分页 / 篡改 cursor、Explain 不泄露属性原值、Revision。
- 幂等创建 / 同键同体重放 / 异体冲突 / 实体唯一、404 追踪、非法 query/path、未知 JSON 字段。
- IT-11：真实发布故障 → `AUTHZ_RELOAD_PENDING` / `committed_unpublished` → 关闭故障 → 60 秒内恢复 → 同键重放且实体唯一。
- 独立 HTTP wire oracle：每个逻辑写 request_id 恰好一次尝试；零请求 / 全跳过 / 自动重复写均非绿。
- 严格入口 `bash scripts/ci/sdk-integration.sh`；离线入口 `bash scripts/ci/sdk-gates.sh`，两者分离。

## 首次补全轮矩阵（保留原证据）

| SDK | 实跑工具链 / 平台 | 普通场景 | IT-11 | 观察到的 HTTP 请求 / 写尝试 | 状态 |
|---|---|---|---|---|---|
| Go | 1.27.3 / macOS arm64，race 开启 | PASS | PASS | 31 / 14 | INTEGRATION_TESTED |
| Python | 3.14.7 / macOS arm64，同步与异步 | PASS | PASS（同步客户端） | 52 / 23 | INTEGRATION_TESTED |
| Java | Temurin 25.0.4.1，`--release 17` / macOS arm64 | PASS | PASS | 36 / 16 | INTEGRATION_TESTED |
| C# | SDK 8.0.427，net8.0 / macOS arm64 | PASS | PASS | 38 / 18 | INTEGRATION_TESTED |
| Zig | 0.17.0 / macOS arm64 | PASS | PASS | 32 / 14 | INTEGRATION_TESTED |
| Rust | rustc 1.99.0 / `.75` Linux | PASS | PASS | 35 / 16 | INTEGRATION_TESTED |

六端 wire oracle 全部 PASS，重复写尝试 0。请求数是本轮观测，不是固定通过门槛；读端在恢复期间可有限重试。
这不是“101 个管理操作均已逐项真库验证”：101 操作覆盖由生成物 / 契约测试守护，真实面覆盖上述业务链。

## 后续资格补全（2026-11-04）

| 项目 | 实际执行与结果 |
|---|---|
| 最低版本系列 | Go **1.22.12 / Linux** 全量 race；Python **3.10.22** 全量测试与 wheel 消费；Java **17.0.19** 全量测试与 jar 消费；Rust **1.85.1 / Linux** 全 target 测试与 `.crate` 消费，均 PASS |
| 真实 TLS | 六端均 PASS：默认不信任临时 CA、受信 CA 成功、hostname 不匹配拒绝、HTTPS 连明文端口握手失败；Python 同步/异步均覆盖 |
| Python 独立异步 IT-11 | 与同步客户端分别执行真实发布失败、恢复、同键重放、唯一实体验证，均 PASS；首轮补全为 4 passed、58 HTTP / 26 写、重复尝试 0 |
| typed PATCH 显式 null | Go/Java 四类合同允许清空的字段支持缺省 / 值 / null，保留旧字段和旧构造器；值与清空同时指定时报错，生成器 / HTTP body / 消费者均验证 |
| 本地包消费 | Go 独立 module、Python wheel、Java jar、C# 本地 NuGet feed、Rust `.crate`、Zig tar → `zig fetch` → 独立 consumer 均 PASS；C# 安装包 SHA-512 与本地包一致 |

### IT-13 首写在途矩阵

同体 / 异体各一轮：真实首写在数据库屏障等待时，第二次同键请求必须为
`409 IDEMPOTENCY_IN_PROGRESS`；释放后首写为 201，同体重放同 ID / 实体唯一，异体再请求为 409 冲突。
原生断言与数据库锁观察、网络计数分别取证，没有用已提交后的并发重放代替在途。

| SDK | 已观测首写等待 / 已释放 | HTTP / 写尝试 | 结果 |
|---|---|---|---|
| Go | 2 / 2 | 10 / 8 | PASS |
| Python 3.10（同步 / 异步） | 4 / 4 | 20 / 16 | PASS |
| Java 17 | 2 / 2 | 11 / 8 | PASS |
| C# / .NET 8 | 2 / 2 | 11 / 8 | PASS |
| Zig | 2 / 2 | 36 / 19（含普通链） | PASS |
| Rust 1.85 | 2 / 2 | 11 / 8 | PASS |

六端写请求重复尝试均为 0，测试触发器 / 函数均已删除。
此矩阵暴露服务端幂等槽首次 `INSERT ON CONFLICT` 等锁超时误返 500；
共享存储入口现与 SELECT 分支一致，将 `55P03` 映射为 InProgress，其他 SQL 错误仍传播。
有效修前红灯是 `java-inflight-barrier-fixed.log`，不是人工首写屏障自身超时的初轮。
修后资格面使用新二进制 `d70d5b942c0effdb8af358c6277b821c4583901634a5d16d873633c216a4559f`，
`idempotency.rs` 摘要 `30a4515ed2361da444db30871993c6c60da210f864bc5b4801f2c1fc90be461a`，
明确不同于下面首次补全轮的旧 example。完整身份见 `fixed-binary.json`。
它是联调 example / test-support 制品，不是生产 release。

夹具首次 setup 响应丢失后的遗留屏障、Go 夹具用户名超长、SSH 控制重连拖过客户端原 30 秒预算等
观察器失败均保留。修复测试侧的原子 setup / 异常 cleanup、合法用户名及自有 SSH 连接复用后重测，未增加产品预算或放宽断言。

普通链 + IT-11 的首次整批复跑在 C# 资源创建遇到原 **30 秒**写超时，SDK 正确报告
`commit_state=unknown` 且未重发；只读 SQL 随后确认该资源已提交且只有一条，服务已恢复 `in_sync`。
在确认初始状态安全后，同候选 C# 复跑 5 passed（38 HTTP / 18 写，重复 0），最大单请求实测 **14.367 s**。
原 FAIL 保留在 `final-live.log`，复跑在 `final-live-resume.log`；原轮仍是失败，不据此推断稳定 RC。
服务端写尾延迟根因尚未确定。另一次 Zig 原生测试通过后，额外 fault-off SSH 清理超时，观察器按失败保留；
清理控制改用自有复用连接，观察器无论清理成败均关闭监听、保留结构化 FAIL，预算仍为原 15 秒。
wire 观察器现从请求入口记录尝试与耗时，包含无完整响应的尝试，仍不记录 body / Token / 密码 / query 值。

**静默窗口独立整批复核 PASS**：T19 执行者在确认 COMMIT 完成、PG idle / 无事务后暂停其同 PG 大量导入，
本轮于 **08:16～08:19 UTC** 在该窗口内执行六端普通链 + IT-11，SDK / 服务二进制相同，未改超时或 TTL。
六端合计 **234 HTTP / 104 写尝试 / 0 重复写尝试**；逐端请求数 **31/59/36/39/33/36**，
写尝试 **14/26/16/18/14/16**（Go/Python/Java/C#/Zig/Rust）。
日志 `final-live-quiet.log`，机器摘要 `quiet-live-summary.json`；首次混合负载失败照常保留。
这支持把环境竞争作为排查方向，但不是对后台写尾延迟的独立因果证明，也不是绝对独占或全仓 RC。

项目 SDK 离线统一入口最终全部 PASS（`final-offline.log`），额外 CI / wire 观察器 7 项自检 PASS，
包括重复写、零网络请求、关闭 hostname 验证和故障清理失败必红。
通用 arc gate 的 red-first / 可执行检查通过；其 scope FAIL 为同时发生的管理台 / R10 文件变化，详见
`.arc/artifacts/sdk-rust-tls/reports/gate-20261104T075536Z.txt`，没有回退其他会话的改动。

本轮自有 SDK 进程和 SSH tunnel 已停止，fault 哨兵清除；独立库保留对账。
显式启停 / 所有权检查的复现助手在 `.arc/artifacts/sdk-qualification-20261104/service.py`，
私有环境登记为 gitignored `.test-sdk-qualification-20261104-independent.json`（0600）。
助手的 start → ready200 → stop 已实跑；清理收据 `service-cleanup.json`，完整 SDK 受影响源码摘要 `final-manifest.json`。

TLS 使用真实 socket 与临时证书，不替代上面的真实 Authgebra 业务链。CA 不写入系统信任库；
wire oracle 要求只有正确 CA + hostname 的请求到达 HTTP 层。零请求及关闭 hostname 验证的反例均复红。
Go 1.22 在本机新 macOS 上遇到旧 Mach-O 的 `LC_UUID` 装载限制，原失败保留；最低版本实跑改在 `.75` Linux，未修改 SDK 掩盖工具链问题。

本轮修复三处已实证的 SDK 缺陷：Go 将 `http.ErrSchemeMismatch` 错分为 network；
Rust 1.85 不支持原来的 let-chain；Rust 将 rustls 的 corrupt-message 握手错误错分为 Connect。
分别在共享分类 / 原条件处修复，没有新增依赖。Rust MSRV 的原红灯属于编译失败，未伪称断言敏感性；
两个 TLS 分类修复均有原生断言红灯与修后绿灯。

包名查询仅证明公开 registry 当前未见同名包：
[PyPI](https://pypi.org/pypi/authgebra/json)、[crates.io](https://crates.io/api/v1/crates/authgebra-client)、
[NuGet](https://api.nuget.org/v3-flatcontainer/authgebra.client/index.json)、
[Maven Central](https://repo1.maven.org/maven2/com/authgebra/authgebra-java/maven-metadata.xml)、
[Go proxy](https://proxy.golang.org/github.com/iwen-conf/authgebra/sdks/go/@v/list) 本次均返回 404。
这不证明账号拥有命名空间、名称未被保留或已有发布权限。

证据入口：`.arc/artifacts/sdk-qualification-20261104/`；
PATCH / Go TLS / Go-Java-C# 包消费在 `.arc/artifacts/sdk-patch-null/`；
Zig 真分发包消费在 `.arc/artifacts/sdk-zig-package/report.json`，验证后确认无需新增 package manifest。

## 修复与敏感性

1. Guard 将用户输入的非 UUID 误判为部署错误 500；现在统一 `INVALID_REQUEST` / 400 + `invalid_path_parameter`，不回显原值、不查字典、不进入授权求值。真正未声明路由仍为 500。
   新 HTTP 回归在修前实跑 1 用例复红，修后整个 contract 387/387、architecture 45/45；对应 server clippy 零警告。
   旧 500 断言按现行 StrictPath 契约更新，不是放宽为“400 或 500 都可以”。
2. Zig 丢弃 `Idempotency-Replayed`，新增 `Success(T).replayed`；修前 unit + live 双红，修后 unit / live 通过。
3. Rust 同步失败后仍可能测试远端旧代码；同步失败立即终止该语言，原生门禁回归复红后复绿。
4. Zig 构建缓存曾导致 live 用例零网络请求；wire oracle 正确拒绝该轮，测试运行步骤现禁止缓存，编译缓存仍保留。
5. Rust 首轮故障恢复轮询把暂态 `NOT_READY` 当成意外错误；六端轮询统一只接纳这一个明确暂态，其他错误立即失败，60 秒截止不变。最终完整复跑通过。

## 首次补全轮证据定位

候选基于 `aa4215076a720677e6910e82e0f6e2bd707cd27c` **dirty 工作树**，不是该提交本身的已提交结果。
服务端 example 来自冻结快照；测试期间另一个会话在当前工作树添加了 Dashboard 接线。
未覆盖该改动，也不把本轮结果归因到包含这段新接线的当前完整 example。`candidate-manifest.json` 的
`built_server_sha256` 记录实际编译源码 / 二进制，`concurrent_server_source_differences` 明确列出差异。
Guard、契约回归、checksum 与 Cargo.lock 的关键文件摘要已逐一核对一致。SDK 测试源码另有独立摘要。
真实面：`nulltech@192.168.0.75`，独立库 `authgebra_sdk_completion_20261104`（SDK 专用夹具复制，schema 52），
本轮独立进程与哨兵均在 `~/authgebra-sdk-gates/server`。生产 `.50` 未操作。

本地原始证据（gitignored，凭据不入产物）：`.arc/artifacts/sdk-integration-completion/`：
- `candidate-manifest.json`：候选、关键源码摘要、契约摘要及面身份；
- `logs/final-live.log`：六端完整串行普通 + 故障场景及 wire oracle，exit 0；
- `logs/final-offline.log`：六端离线契约 / 生成物 / 编译与测试门禁，exit 0；
- `logs/final-gate-tests.log`：5 项 CI/观察器回归；含重复网络请求必红、敏感值不落产物；
- `logs/server-candidate.log`、`logs/server-lint-architecture.log`：远端服务端回归及 lint；
- `logs/candidate-live-isolated.log`、`logs/zig-rust-live-isolated.log`：保留首次缓存 / 暂态轮询失败，不覆盖；
- `logs/candidate-live.log`：端口冲突后错误继续的无效初轮；只到登录 401，未启用故障。后续改为检查每步成功并由操作系统分配独立端口，不能作为产品结论。

修复红灯：`.arc/artifacts/sdk-confirmed-repairs/red/`；其中 red-004 是首次同步遗漏 src/bin 引起的 **build** 失败，
不作断言敏感性证据；补齐后 red-005 真正执行 1 个 HTTP 用例，观察 500 ≠ 400。
全局 gate 使用本 SDK `.venv` 执行 Python 检查；macOS Rust 编译项按规则 NOT_RUN，由上述远端结果补证。

## 尚未达到发布资格的边界

- The historical Python/Zig dynamic management models have been replaced by named models and controlled open JSON values; see the current evidence above.
- **NOT_RUN**：发布账号的命名空间 / 名称保留确认、发布签名、registry 发布与从 registry 安装。缺少发布身份和密钥；本轮只做本地包与独立消费者验证，没有发布任何包。
- **NOT_RUN**：未列出的 OS / runtime 补丁版本，以及 mTLS、证书吊销等额外 TLS 场景；上表只覆盖明列矩阵。
- 本轮不是全仓联合 RC，不修改历史容量 / 性能 / 生产发布结论，也不批准任何默认开关。

## 首次补全轮收尾检查与资源

本轮自有服务停止前 `/health/ready` 为 200，故障哨兵已清除，自有进程 / 隧道已停止，临时凭据文件已删除；
原 SDK 服务未重启 / 未停止，隔离库保留待查。见本地 `cleanup.json`。
`arc-policy task verify` 的测试命令全部通过，但前两次因验证期间工作区发生变化而未生成收据；
日志原样保留，不写成整体 PASS。SDK 专项结果不等于任意并发新改动都已验证。

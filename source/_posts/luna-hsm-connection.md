---
title: "Luna HSM 02｜从机架到插槽，Luna 客户端怎样找到分区"
date: 2026-12-19 23:56:56
updated: 2026-12-19 23:56:56
description: "从证书、分区分配到 Slot 与 Token，沿应用实际访问路径排查故障。"
categories: ["密码学与安全"]
tags: ["Luna HSM 实战指南", "HSM", "Thales Luna", "部署", "NTLS"]
content_type: article
disableNunjucks: true
---

[Luna HSM 实战指南](/posts/luna-hsm/)　/　第 02 篇，共 12 篇

签名机可以访问设备管理地址，管理员也能列出分区。应用启动后，`C_GetSlotList` 却找不到目标令牌。此时修改分区口令，很可能只会多制造一个问题。

Luna 的管理连接、客户端连接和分区登录分别发生在不同位置。先沿着应用的访问路径走一遍，才能判断故障已经推进到了哪一步。

## 同一台设备上的两套版本

机架里带网口和管理界面的整机，在文档中叫 Appliance。它负责网络、整机账户、证书和客户端关系。整机内部的密码模块运行独立固件，负责密钥操作和模块级安全策略。应用主机还安装了 Luna HSM Client，提供动态库和管理工具。

遇到“官方文档明明写了支持”的情况，先记录这三个版本，再补上分区行为版本和生效策略。同一个应用二进制文件，在两台主机上可能加载了不同版本的动态库。升级整机软件，也不能据此推断密码固件已同步升级。

| 产品 | 形态与应用分区 | 阅读时应关注 |
|---|---|---|
| Network HSM 7 | 独立网络设备，多分区 | 多客户端授权、通道与高可用 |
| PCIe HSM 7 | 主机内置卡，单分区 | 本机访问、主机与机箱管控 |
| USB HSM 7 | 便携直连，单分区 | 离线使用、设备保管 |
| Backup HSM | 保存备份对象 | 恢复后才能用业务设备签名 |

本文走的是 Network HSM 7 的网络接入路径。PCIe 和 USB 型号使用本地连接。下文关于注册网络客户端和交换证书的步骤有明确的设备范围。

## 从一台新设备到一个可用分区

收到设备时，先按安全运输模式（STM）的流程检查运输期间的状态，核验设备身份和通过可信渠道获得的校验信息。随后建立整机网络、时间基准与审计配置，初始化模块，并按用途划分应用分区。

| 阶段 | 操作目的 | 完成标志 |
|---|---|---|
| 整机准备 | 配置网络、时区、时间和设备证书 | 设备身份及时间基准可信 |
| 审计准备 | 建立审计角色并配置记录范围 | 初始化过程可以追溯 |
| 模块初始化 | 建立 HSM SO、模块标签和管理域 | 设备策略已复核 |
| 建立分区 | 分配给授权客户端并初始化分区 | PO、分区标签及克隆域明确 |
| 应用接入 | 建立 CO 和按需设置的其他角色 | 可找到目标分区并完成测试签名 |

这里有三个都叫“初始化”的动作。`C_Initialize` 准备进程中的客户端库，HSM 初始化建立模块的管理身份，分区初始化为分区建立独立身份与安全域。服务重启只涉及第一项。

重新初始化已有模块或分区可能销毁现有对象。任何把“设备初始化”写进自愈脚本的设计，都值得逐行核对它到底调用了什么。

## 客户端走哪条路

传统自签证书接入中，客户端和整机交换并登记证书。NTLS（Network Trust Link Service）以双向认证与 TLS 加密保护客户端和整机之间的通信。管理员还要把目标分区分配给这个客户端。

STC（Secure Trusted Channel）把受保护通道的终点延伸到应用分区。评估两种连接方式时，最有用的问题是“消息在什么位置得到验证，哪些中间组件处于信任范围内”。STC 的保护选项与部署条件需要按目标版本核对。

假设主机 A 和 B 都登记了证书，只有 A 被分配了分区 `VAULT_A`。两台主机都可能完成设备层的连接检查，B 仍然找不到这个分区。把 A 的分区口令交给 B 并不能补上缺失的分配关系。

## 为什么文档一会儿写 Partition，一会儿写 Token

Partition 是 Luna 划分资源和身份的逻辑空间。PKCS#11 用 Slot 表示发现令牌的入口，Token 是从这个入口使用的逻辑密码设备。传统网络分区通常以客户端可见的令牌呈现，高可用组还可以提供虚拟插槽。

应用先用 `C_GetSlotList` 枚举带令牌的插槽，再对每个候选调用 `C_GetTokenInfo`。将序列号与可信配置中登记的目标核对，同时用标签帮助人工确认。接口中的标签和序列号是定长、空格填充的字段，C 代码不能假定结尾总有空字符。

例如，重装客户端前后，同一分区从 Slot 2 变为 Slot 4。写死 `slot = 2` 的服务可能访问另一个可用分区。比直接报错更麻烦的情况是，那个分区也有一把同名密钥。最终还要核对预登记的公钥身份。

## 一次只读排查

在整机端使用 LunaSH 查看模块状态与全局策略。再到运行应用的主机执行 LunaCM，确认当前插槽指向目标之后，再看分区信息。

| 工具 | 查询命令 | 需要核对的结果 |
|---|---|---|
| LunaSH | hsm show | 模块型号、状态、固件 |
| LunaSH | hsm showpolicies | 全局能力和策略 |
| LunaCM | slot list | 可见令牌、标签、序列号 |
| LunaCM | partition showinfo | 当前分区信息 |
| LunaCM | partition showpolicies -verbose | 分区策略及破坏性变更方向 |
| LunaCM | partition showmechanism | 当前分区的机制清单 |
| LunaCM | role list | 该分区的角色 |
| LunaCM | hagroup listgroups | 客户端已配置的 HA 组 |

这些是各自交互式工具里的命令，具体可见信息受角色和版本影响。工具能看到分区而程序看不到时，优先比较两者加载的库、配置文件、运行用户和证书。直到应用确认自己正在访问目标令牌，才进入角色认证和密钥查询。

## 参考资料

- [Thales · Luna Network HSM 7 文档总览](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/Home_Luna.htm)
- [Thales · 整机管理](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_appliance/Preface.htm)
- [Thales · 设备配置指南](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/Configure.htm)
- [Thales · 运输模式](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_hsm/secure_transport_mode.htm)
- [Thales · 模块初始化](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_hsm/hsm_init.htm)
- [Thales · 分区初始化](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/initialize_par.htm)
- [Thales · NTLS 与 STC](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/admin_partition/connections/connections.htm)
- [Thales · 插槽列表](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunacm/commands/slot/slot_list.htm)
- [Thales · 分区策略查询](https://thalesdocs.com/gphsm/luna/7/docs/network/Content/lunacm/commands/partition/partition_showpolicies.htm)

---

[上一篇 · 私钥留在 HSM 里，为什么还会签错交易](/posts/luna-hsm-boundary/)　·　[系列目录](/posts/luna-hsm/)　·　[下一篇 · 谁能动用一把私钥，读懂 Luna 的角色与多人认证](/posts/luna-hsm-authority/)

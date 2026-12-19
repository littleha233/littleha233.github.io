---
title: "后量子密码学 09｜门限签名、多签和抗量子授权的区别"
date: 2026-12-19 08:03:00
updated: 2026-12-19 08:03:00
description: "从一个 2-of-3 智能账户出发，枚举最小授权集合，理解门限 ML-DSA 的工程约束。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "MPC", "智能合约"]
---

[后量子密码学学习手册](/posts/pqc-handbook/)　/　第 09 章，共 12 章

“三个人里任意两个人同意才能签名”描述的是业务规则。用两个独立签名提交给合约、用两份密钥分片联合产生一个签名、让两位管理员登录同一台 HSM，都可能满足某种形式的双人控制。它们在链上暴露的公钥、需要信任的组件和能抵抗的故障却不相同。

当安全目标进一步变成“即使传统签名将来可以被伪造，资产也不能转走”，必须先找到最后一个有权说“通过”的验证者。

## 把门限、算法和验证位置拆开

| 设计 | 最终验证方看到什么 | 主要的安全边界 |
|---|---|---|
| HSM 单签加双人授权 | 一个公钥、一份签名 | 设备策略与调用授权 |
| 门限 ECDSA 或 FROST | 一个组公钥、一份相应的曲线签名 | 多方协议与底层曲线 |
| 独立 ML-DSA 多签 | 多份签名和可识别的签名者 | 验证程序负责去重、计数和权限 |
| 兼容 FIPS 204 的门限 ML-DSA | 一个组公钥、一份可由普通验签器验证的签名 | 具体分布式协议和 ML-DSA |
| 传统与后量子联合签名 | 两种算法产生的证明 | 同一授权意图的绑定及强制验证规则 |

门限签名保护的是在多少参与方失守时，私钥能力仍然不会被单方获得。若输出仍是一份传统 ECDSA 签名，外部验证者就仍然依赖传统曲线公钥。提高内部参与人数或改为硬件托管，不会改变这个公开关系。

## 为什么不能直接平移原来的门限协议

考虑第四章的简化响应表达式，$\mathbf{z}=\mathbf{y}+c\mathbf{s}_{1}$。把秘密拆成若干份，看起来每个人都能算出一份响应，再把结果相加。困难在于签名还需要形成一致的承诺、共同确定挑战、完成界限检查和生成提示，并且失败的尝试同样需要保护隐私。

| 环节 | 多方实现必须说明的问题 |
|---|---|
| 密钥生成 | 是否有可信分发者，是否会出现完整私钥，如何校验最终组公钥 |
| 随机性和承诺 | 一方掉线、重复连接或改变参与集合时，临时材料如何安全失效 |
| 共同挑战 | 各方是否对相同的消息、上下文和参与方视图签名 |
| 候选检查 | 谁能看见什么，拒绝和重试时允许公开哪些信息 |
| 恢复与刷新 | 旧分片和备份的权限怎样退出，能否维持原有公钥 |
| 兼容性 | 输出能否交给未修改的 FIPS 204 验签器，采用哪一档参数 |

这张表适合用来读门限论文。论文写“固定轮数”时，也要看它是否把预处理、参与人选择、中止重试和最终交付单独计费。离线扫码的成本尤其依赖消息方向和每轮字节数。

NIST 的多方门限密码公开征集中可以查到 Mithril、Quorus 等 Threshold ML-DSA 材料。列入征集表示有公开方案供评审，不能把它当作一份已经统一的生产级门限标准。这里没有对这些协议作独立安全审计。

## 一个 2-of-3 智能账户的反例

假设 A、B 是使用 ECDSA 的普通账户，C 是一个能够验证 ML-DSA 的合约签名者。先忽略其他执行入口。若智能账户只要求任意两个 Owner 通过，所有最小可授权集合就是 AB、AC、BC。

![三个可达签名组合中，A 和 B 组成的一条路径完全不需要 C，另外两条需要后量子签名。](/images/pqc/policy.svg)

即便正常操作从来只走 AC 或 BC，AB 仍然是合约认可的有效路径。把规则改成“必须有 C，并且至少有 A 或 B”，可以排除 AB，却让 C 的不可用直接影响可用性。若希望允许 C 故障，就要设计同样强度的替代控制权，并检查它是否能独立改写策略。

## 把授权规则写成可以复算的例子

以下函数按人数递增枚举集合，过滤已经包含更小有效集合的情况。只适合小规模、单调的授权规则。真实系统有时间锁、条件授权、额度以及多步状态变化，还需要额外建模。

```python
from itertools import combinations

def minimal(groups, rule):
    result = []
    for size in range(1, len(groups)+1):
        for combo in combinations(groups, size):
            members = set(combo)
            if rule(members) and not any(prev <= members for prev in result):
                result.append(members)
    return ["".join(sorted(x)) for x in result]
```

```python
from exercises import minimal

print(minimal("ABC", lambda s: len(s) >= 2))
print(minimal("ABC", lambda s: "C" in s and len(s) >= 2))
print(minimal("ABCM", lambda s:
              "M" in s or ("C" in s and len(s) >= 2)))
```

第三行的 M 表示一个已获授权、可单独执行的模块。这个例子的输出为

```text
['AB', 'AC', 'BC']
['AC', 'BC']
['M', 'AC', 'BC']
```

当 M 可以单独执行时，只检查 Owner 的签名组合会漏掉最短的授权路径。若 M 内部本来就强制验证抗量子签名，则应继续进入模块检查。枚举只能发现需要核实的路径，最终结论取决于每条路径执行的验证逻辑。

## 迁移期应该检查多少种签名

若目标是要求两种算法都证明同一交易，就必须让验证器同时检查二者，并绑定授权对象、签名者关系、用途、版本和防重放条件。接受任一种签名即可的兼容规则，允许调用者挑选较弱的一条路径。

[RFC 10073](https://www.rfc-editor.org/rfc/rfc10073.html) 规定了 X.509 语境下的复合 ML-DSA 方案，可以借此理解算法标识和不可随意拆分的必要性。链上账户仍要按自身的授权模型实现，不能把证书格式直接套到交易上。

## 对照阅读

- [RFC 9591](https://www.rfc-editor.org/rfc/rfc9591.html) 说明 FROST 与最终 Schnorr 签名的关系。
- [NIST IR 8214C](https://csrc.nist.gov/pubs/ir/8214/c/final) 与[多方门限密码提案目录](https://csrc.nist.gov/projects/threshold-cryptography/tcall-1)。
- [Safe 签名者类型](https://docs.safe.global/sdk/protocol-kit/guides/signatures)与[模块执行权限](https://docs.safe.global/advanced/smart-account-concepts)。
- [实验包](/files/pqc/pqc-labs.zip)中的 `python3 exercises.py` 可直接复现三种授权集合。

---

[上一章 · Go 与 OpenSSL 如何互验 ML-DSA 签名](/posts/pqc-08-interop/)　·　[全系列目录](/posts/pqc-handbook/)　·　[下一章 · HSM 与离线签名设备的接入边界](/posts/pqc-10-hsm/)

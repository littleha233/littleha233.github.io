---
title: "后量子密码学进阶 25｜Go、Java、Rust、OpenSSL 后量子密码开发实践"
date: 2026-12-24 00:19:00
updated: 2026-12-24 00:19:00
slug: "pqc-advanced-25-developer-toolchains"
description: "固定十七字节消息与公钥容器，跑通四端 ML-DSA-44 的十六组双向判定。"
categories: ["密码学与安全"]
tags: ["后量子密码学", "后量子密码学进阶", "Go", "Java", "Rust", "OpenSSL"]
pqc_advanced_order: 25
---

> 《后量子密码学进阶与钱包工程实战》· 第 25 章 · 资料核对至 2026 年 12 月 22 日

Go 生成一份 ML-DSA 签名，Java 验证成功。Java 再生成一份，交给 Rust 却失败。三方确认使用同一个参数集，消息摘要也相同，排查到最后才发现，其中一个接口传的是完整的公钥容器，另一个接口要求原始验证公钥。

这类问题在钱包系统里尤其昂贵。离线端拿不到在线服务的调试上下文，签名机里的私钥又不允许导出。若唯一的诊断手段是让几台机器拿到相同私钥再逐字节比对签名，联调方案本身就与密钥边界冲突。

本章换一个做法。Go、Java、Rust 和 OpenSSL 各自在本地生成一把临时密钥，分别签署同一条二进制消息。它们只交换公钥和签名，随后每个实现都要验证四份产物。最后给每个验证端一条只改了一个比特的消息，要求它明确拒绝。整套过程可以从一个空临时目录开始。

## 先写下几行不能靠默认值猜测的约定

第一次跨语言联调最好主动缩小变量。我们选 FIPS 204 的 ML-DSA-44，使用纯签名接口，外部上下文为空，验证公钥使用 RFC 9881 的 SubjectPublicKeyInfo DER，签名使用固定长度的原始字节。消息不经过文本正规化、摘要替换或二次编码。

| 交接项 | 固定约定 | 本次长度 |
|---|---|---:|
| 消息 | 二进制文件，读取全部字节 | 17 B |
| 验证公钥 | DER 格式 SPKI，算法参数字段省略 | 1,334 B |
| 签名 | ML-DSA-44 原始签名 | 2,420 B |
| 签名上下文 | 空字节串 | 0 B |
| 私钥 | 只在各自的签发环境中使用 | 不参与交换 |

选择 SPKI 的好处是接收端可以核实算法标识，并沿用多种语言现成的容器解析器。代价是原本只认识 1,312 字节原始公钥的硬件或轻量终端需要一个受控转换位置。把两种表示混在同一个命名为 `publicKey` 的字段里，再靠长度自动判断，很难长期维护。

一个成熟的签名服务还要把协议版本、签名模式、密钥标识和上下文生成规则写进契约。密钥标识应指向接收端认可的登记记录。让请求方自由送入公钥适合互操作测试，放到生产出款接口里就缺少了“谁可以批准这笔订单”的判断。

### 刻意选一条不方便当文本处理的消息

本次消息的十六进制表示如下。

```text
00 57 51 01 00 00 00 2a 80 ff 0a e5 ae a1 e6 89 b9
```

开头是零字节，随后有两个 ASCII 字节和一个版本值。接下来的四个字节用大端表示 42。中间故意放入 `80 ff` 和一个换行字节，末尾则是“审批”的 UTF-8 编码。这是一条为编码测试设计的消息，没有实际付款含义。

首字节可以暴露把输入当 C 字符串处理的问题。中间两字节不能原样当作一段完整合法的 UTF-8 文本，适合发现无意的解码和替换。换行字节可以发现按行读取的接口。最后两个汉字可以检查系统是否把字符数误当成字节数。

实验驱动用下面一行构造输入。所有验证端都读取相同文件。

```python
msg = bytes.fromhex("005751010000002a80ff0a") + "审批".encode("utf-8")
```

它的 SHA-256 指纹如下。联调时先比对长度和指纹，再去查签名接口。

```text
f79a968693fa0baf3f29ce09daa9af0d8b4ecd7d9afe758a928cd61b229e8ae4
```

这个摘要只用于定位公开样本。四个签名入口接收的都是 17 字节原文。若把 32 字节摘要送进同一纯签名接口，得到的签名将针对另一条输入。即使所有实现都重复同一个错误，它们也可能彼此验证成功。因此除了跨端互验，还要引入一份由独立来源给出输入和预期结果的测试，下一章会把这部分补上。

## 一张四乘四的互操作表

让 $S_{i}$ 表示实现 $i$ 的签发操作，$V_{j}$ 表示实现 $j$ 的验证操作。第 $i$ 个签发者持有独立私钥和对应的公钥 $P_{i}$。对固定消息 $M$，每一对实现都要满足下列条件。这里 $M'$ 是修改第一字节最低位后的消息。

$$
\begin{aligned}
\sigma_{i} &= S_{i}(M),\\
V_{j}(P_{i},M,\sigma_{i}) &= 1,\\
V_{j}(P_{i},M',\sigma_{i}) &= 0.
\end{aligned}
$$

![每格代表一次原消息接受和一次改动消息拒绝。对角为自验，其余为跨实现。](/images/pqc-advanced/25-a-matrix.svg)

四个签发端和四个验证端有 16 个有方向的组合。其中 4 个是自己签、自己验，剩下 12 个是跨实现。只做 Go 签、其余三端验，可以验证三个外部解析器对 Go 输出的兼容性，却不会触发 Java 导出公钥、Rust 写出签名和 OpenSSL 生成密钥的路径。

每个实现独立生成密钥也有利于定位错误。若一整行都失败，优先检查该行签发端输出的文件和签名输入。若一整列都失败，优先检查该列验证端的算法选择、解析和上下文设置。只有一个交叉格失败时，保存该格的公开产物，再找第三个实现交叉判断。这个诊断顺序能缩小范围，最终仍然要对照规范确定是哪端出了问题。

## Go 端，先检查容器里的算法

实验使用 Go 1.27.5 的 `crypto/mldsa` 与 `crypto/x509`。密钥生成、签名和公钥容器编码都在标准库里完成。下面的程序片段来自 `cmd/interop/main.go`。

```go
if a[1] == "sign" {
	sk, e := mldsa.GenerateKey(mldsa.MLDSA44())
	must(e)
	pub, e := x509.MarshalPKIXPublicKey(sk.PublicKey())
	must(e)
	sig, e := sk.Sign(rand.Reader, msg, nil)
	must(e)
	must(os.WriteFile(filepath.Join(a[2], "go.der"), pub, 0600))
	must(os.WriteFile(filepath.Join(a[2], "go.sig"), sig, 0600))
	return
}
```

`sk.PublicKey()` 返回算法专用的公钥对象。若调用它的 `Bytes()`，得到原始公钥。`x509.MarshalPKIXPublicKey` 则把对象放进带算法信息的标准公钥容器。两个调用都可以成功，关键是下游契约要哪一种。

接收端做相反的操作。`ParsePKIXPublicKey` 是通用入口，返回对象不一定属于本轮协议允许的算法。只判断“这是一个合法的公钥”还不足以保证输入符合本章约定。

```go
v, e := x509.ParsePKIXPublicKey(read(a[3] + ".der"))
must(e)
pk, ok := v.(*mldsa.PublicKey)
if !ok || pk.Parameters() != mldsa.MLDSA44() {
	panic("suite")
}
sig := read(a[3] + ".sig")
must(mldsa.Verify(pk, msg, sig, nil))
```

这里有两次检查。先断言返回类型，再比较参数集。若任务将来允许 65 档，应当按一个已登记的套件版本明确开放。把类型判断放宽后直接接收所有参数集，会让请求携带的公钥决定实际使用的策略。

在生产 Go 服务中，还需要把配置错误、解析错误、签名不匹配和设备暂时不可用分开。示例遇到异常直接退出，方便驱动程序捕获失败。常驻进程不能因为一条输入错误就退出，更不能把设备阶段的失败统一转换成“换另一个算法再试”。

### 从内存密钥走到硬件接口

将 `crypto.Signer` 放在业务接口背后通常很方便，但历史实现经常假设输入一定是一个已经计算好的摘要。ML-DSA 纯模式需要完整消息。设备只接受某种外部消息代表值时，还要核对该接口的准确含义、参数、上下文和公钥绑定方式。接口参数名叫 `digest`，并不保证它对所有算法都有相同语义。

我更倾向于让服务先根据已经批准的协议模板形成一份签名任务，明确写出输入种类，再让设备适配层选择相应机制。若目标设备不支持这一模式，拒绝任务并告知缺失能力。把原消息先哈希成 32 字节再交给旧设备，虽然可能得到一份合法签名，已经改变了其他端需要验证的消息。

## Java 端，Signature 和 KeyFactory 分工不同

本次使用 OpenJDK 25.0.2 的 JCA 实现，直接使用 `ML-DSA-44` 名称。只依赖 JDK，不需要另装提供者。若目标服务仍在 Java 11 上运行，不能根据下面的成功记录推断它也能识别同一算法名称。应单独选择并锁定实际提供者，重新运行全部方向的互验。

```java
var engine = Signature.getInstance(ALG);
if ("sign".equals(args[0])) {
    var keys = KeyPairGenerator.getInstance(ALG).generateKeyPair();
    engine.initSign(keys.getPrivate());
    engine.update(message);
    Files.write(dir.resolve("java.der"), keys.getPublic().getEncoded());
    Files.write(dir.resolve("java.sig"), engine.sign());
    return;
}
```

Java 客户端接收 SPKI 时使用 `X509EncodedKeySpec`。它接收的是编码后的公钥信息。若上游给出整张证书，应先用证书处理入口解析，做完信任与用途检查后再取得公钥。若上游提供裸公钥，当前对象也无法替它补上算法标识。

```java
var der = Files.readAllBytes(dir.resolve(args[2] + ".der"));
var key = KeyFactory.getInstance(ALG).generatePublic(new X509EncodedKeySpec(der));
var sig = Files.readAllBytes(dir.resolve(args[2] + ".sig"));
engine.initVerify(key);
engine.update(message);
if (!engine.verify(sig)) {
    throw new IllegalStateException("positive case");
}
```

`Signature` 是有状态对象。它会保留初始化方向、密钥以及通过 `update` 提交的消息状态。示例为每次调用构造独立运行环境，第二轮负例重新执行 `initVerify`。业务线程池中若共享同一个对象，需要面对并行初始化、消息分段交错和异常后的残余状态。最清晰的基线是每个独立操作使用独立实例，在证明需要优化之前不要额外引入共享池。

另一个差异来自提供者选择。密钥生成、密钥解析和签名操作可能来自不同的 JCA 服务。运行记录应保存每个关键操作的实际提供者名称和版本，尤其在装入硬件提供者、调整优先级或更新 JDK 镜像之后。某个算法在提供者列表中出现，并不能保证目标密钥对象能被当前的 `Signature` 实例使用。

### 如何处理 Java 中的有符号字节

Java 的 `byte` 是有符号类型。样本中的 `ff` 在调试器里可能显示为负一，这不会改变交给 `Signature.update(byte[])` 的八个比特。真正容易出错的是把它提升为整数、参与位移或转成字符串之后再编码。例如记录十六进制值时应明确使用无符号视图。构造多字节整数时规定端序和宽度。

为了让边界更明确，实验只通过 `Files.readAllBytes` 和 `Files.write` 在文件与字节数组之间转换。没有经过 `String`、环境默认字符集、逐行读取或 JSON。到了真正的 RPC 层，若用 Base64 运输，再把字母表、是否允许填充、最大解码长度以及拒绝非规范输入的条件写进协议。

## Rust 端，让参数集进入类型系统

本次采用 Rust 1.100.1 与 RustCrypto 的 `ml-dsa` 0.1.3，依赖由 `Cargo.lock` 固定。公钥的 DER 处理来自 `pkcs8` 相关 trait。这里使用的是第三方 Rust 实现，测试结果不能替代独立审计、合规验证或硬件支持说明。

```rust
let sk = SigningKey::<MlDsa44>::generate();
let pk = sk.verifying_key().to_public_key_der().unwrap();
let sig: Signature<MlDsa44> = sk.sign(&m);
fs::write(d.join("rust.der"), pk.as_bytes()).unwrap();
fs::write(d.join("rust.sig"), sig.to_bytes().as_slice()).unwrap();
```

`SigningKey<MlDsa44>` 让参数集成为类型的一部分。对一个已经创建的对象，编译器能帮助发现一部分类型混用。对于网络送来的字节，解析阶段仍然需要明确目标类型，并检查来自容器的标识和编码。Rust 的类型信息不会自动跟随一个任意字节数组跨进程传输。

```rust
let der = fs::read(d.join(format!("{}.der", args[3]))).unwrap();
let raw = fs::read(d.join(format!("{}.sig", args[3]))).unwrap();
let pk = VerifyingKey::<MlDsa44>::from_public_key_der(&der).unwrap();
let sig = Signature::<MlDsa44>::try_from(raw.as_slice()).unwrap();
pk.verify(&m, &sig).unwrap();
```

本版本 `SigningKey` 的普通 `Signer` 实现使用可选的确定性签名方式和空上下文。Go 样本则向签名接口提供随机源。验证端只需按选定的签名规范和上下文验证。即使安排两个实现使用同一测试密钥和相同消息，只要生成端随机性模式不同，也不应该要求输出完全相同。

示例开启了 `zeroize` 特性，便于相关类型在释放时按其实现清理材料。这个选择不会自动清除调用方创建的所有临时副本、操作系统转储、日志或外部进程。Rust 中对所有权和生命周期的显式管理很有帮助，但仍要检查密钥从生成到退出环境的完整路径。

演示代码里使用 `unwrap` 让输入不符合约定时立刻终止测试进程。线上解析器需要在分配大对象之前限制长度，将每个失败映射到可处理的错误，并禁止把整个秘密对象作为调试信息附带输出。对签名服务尤其要避免将包含订单明文的完整请求写入错误跟踪平台。

## OpenSSL 端，保留一条独立的命令行基线

OpenSSL 3.5.10 的默认提供者在本实验环境中可用。驱动程序直接调用命令，路径以参数数组传入。下面将其写成便于阅读的 shell 形式，假设当前私有临时目录中已经存在样本 `msg`。完整自动化过程以附件 `matrix.py` 为准。

```bash
umask 077
openssl genpkey -algorithm ML-DSA-44 -out key.pem
openssl pkey -in key.pem -pubout -outform DER -out openssl.der
openssl pkeyutl -sign -rawin -inkey key.pem -in msg -out openssl.sig
openssl pkeyutl -verify -rawin -pubin -keyform DER \
  -inkey openssl.der -sigfile openssl.sig -in msg
```

`-rawin` 在这条命令里与 ML-DSA 纯签名使用的原消息相配。`-pubin` 与 `-keyform DER` 指明验证密钥的角色和输入格式。若出现错误，先核对当前二进制实际加载的提供者，再核对公钥容器、消息和具体模式。不要把任意一种命令行失败当作负例验证成功。

实验驱动会检查正例子进程成功退出，并在负例中确认该版本 OpenSSL 给出了实际的签名验证失败信息。文件没有找到、提供者无法加载以及命令参数错误都不会被计为通过。这种输出匹配适合本次固定工具链。稳定的生产集成可使用库接口和有明确语义的错误分类，避免对某一版本的自然语言输出形成长期依赖。

这里还有一个文件边界。Go、Rust 与 Java 的测试签发密钥在进程内生成，不写入交换目录。OpenSSL 命令行基线需要在权限受限的临时目录短暂保存一份未加密测试私钥，完成签名即删除。删除目录项不代表能对所有存储介质保证物理擦除。不要把这段流程照搬到生产钱包或让 CI 保存整个临时目录。

## 从零运行，核对 32 个判定

在 `labs4` 目录运行下列命令。需要 Go、JDK 的 `java` 与 `javac`、Rust 的 Cargo 以及能使用 ML-DSA 的 OpenSSL。驱动使用 Python 标准库，首次构建需要取得锁定的 Rust 依赖。

```bash
go version
java -version
javac -version
rustc --version
cargo --version
openssl version
openssl list -providers
python3 matrix.py
```

测试驱动在临时目录编译程序并生成消息。四个签发者分别产生两个公开文件，例如 `rust.der` 和 `rust.sig`。每次验证前确认长度，再调用另外三个实现以及自身的验证入口。下表是本次实测记录，单元格中前一个数表示正确消息通过，后一个数表示错误消息被拒绝。

| 签发端与验证端 | Go | Java | Rust | OpenSSL |
|---|---|---|---|---|
| Go | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |
| Java | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |
| Rust | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |
| OpenSSL | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |

总计 16 个有效输入通过，16 个修改后的输入被拒绝。每轮运行都会生成新密钥，公钥和签名文件的具体内容会不同。可以固定下来比对的是输入消息、文件表示、长度、解析结果和每个判定。

这里的运行器为每个方向启动独立进程，Java 还涉及虚拟机启动，Rust 第一次构建涉及编译。用脚本总耗时除以 16 得到的值不能用作签名延迟。需要性能数据时，应把编译、启动、密钥解析、签名和验证分开，在预热后的同一进程中按第 07 章的方法测量。

### 这张表还缺哪些维度

第一，本次只使用 ML-DSA-44 的纯模式和空上下文。对 ML-DSA-65、87 以及非空上下文，必须独立记录支持情况。第二，所有验证方都拿到了可信的测试文件路径，尚未测量来自网络的流式截断、大小写和序列化差异。第三，程序没有对私钥进行跨语言导入。能验证一份签名，并没有证明接收端能够接管原签发端的密钥。

若把互操作矩阵扩大，建议先引入最有业务价值的变量。例如 Java 构造订单，Go 在设备端解析，Rust 在服务端验证，OpenSSL 负责独立复核。让每个实现从一份结构化订单独立构建签名消息，比较序列化结果。随后保持消息不变，分别改站点、算法版本、密钥代际和交易上下文，检查最终放行规则。这会把“密码接口互通”和“业务含义互通”变成两份不同的验收记录。

### 一次跨端分歧应当怎样定位

假设有一张新的结果表，只有 Java 产生的那一行在其他三端都失败。先做一次不换密钥、不重新签名的复核。把 Java 刚写出的公钥文件和签名文件原样交回 Java 的另一个进程读取，禁用进程内对象复用。若这一步已经失败，应先调查写文件与读文件之间的转换。内存里的签名通过，无法替代一次完整的导出与导入。

若自读成功，下一步在各端的输入边界分别取证。对于合成样本，可以逐字节打印真正送往签名函数的消息，记录解析前公钥文件和签名的长度与摘要，并单独列出上下文长度。若公钥文件到达各端时完全相同，而其中一端在解析阶段就退出，应检查容器和算法标识，继续改消息没有调查价值。若解析都成功，才轮到参数集、模式与消息的核对。

再假设所有端都打印出金额 42，签名却无法跨端通过。一个构造器把金额写成四字节大端整数，另一个写成两个十进制字符。两边的订单页面和业务日志都能显示相同的金额，输入长度已经发生变化。把比较点放到签名函数的入口前，就能跳过大量无关的网络排查。找出差异后，先把两份最小输入作为永久回归用例，再修改转换逻辑。

还有一种现象是整列失败。这时优先检查该验证器自己的导入方式、提供者与参数选择。如果只有一个交叉格失败，保留那一对的输入工件，交给第三个实现独立复核。矩阵的行列形状只能决定调查顺序，不能单凭多数结果判定哪一方符合标准。

以上是定位练习。实际运行的十六格没有出现上述故障。迁移到生产后，原始消息和容易枚举的业务字段摘要都有泄露风险。应优先使用受控的合成重现，线上只记录经过评审的错误类别、版本和追踪编号。

## 签名接口应该把哪些错误交给上游

一次出款可能经历消息构建、密钥定位、策略授权、设备签署、结果回读和最终验签。若跨语言接口只返回一个成功布尔值，业务重试逻辑就无法知道哪个环节已经产生不可撤销的结果。

建议至少区分以下几类结果。

| 分类 | 典型例子 | 处理原则 |
|---|---|---|
| 请求不合约定 | 长度错、未知套件、容器不匹配 | 拒绝，在构建侧修复 |
| 策略不允许 | 站点错误、代际过旧、审批不足 | 保留审计依据，不能自动改策略 |
| 密码判定不通过 | 在正确模式下验证失败 | 隔离输入，重新核对消息与密钥 |
| 暂时不可用 | 设备池无空闲会话 | 在限额内排队或受控重试 |
| 结果未知 | 已提交设备，回执丢失 | 先查操作记录，再决定是否重试 |

最后一类在离线扫码和硬件签名里尤其常见。收到超时并不说明原签发操作没有发生。即便签名算法本身允许对同一消息重复签署，审批次数、硬件使用额度和业务交付都可能有一次性约束。应使用稳定的任务标识与输入摘要关联多次尝试，不要直接把签名字节用作业务幂等键。

## 复盘与思考

跨语言开发的基本单位是一份能通过测试的字节约定。协议先明确允许的算法、消息、上下文与密钥表示，各实现只在边界做所需转换。这样既能保留各自的密钥管理方式，也能在出现不一致时把问题定位到具体方向。

**Go 原始公钥为 1,312 字节，Java 公钥编码为 1,334 字节，是否说明两端选错参数？**

不一定。先核对前者是否为原始验证公钥，后者是否为 RFC 9881 SPKI。规范解析后比较原始字节和参数集。

**四个实现都通过，能否删掉固定测试向量？**

不能。驱动可能把错误的消息同时交给所有实现。独立来源的向量能引入外部预期，并补足当前没有覆盖的参数和负例。

**为什么本章没有让四个实现导入同一份私钥？**

目标是检查公钥和签名的可交换性，独立临时密钥足以完成。密钥恢复涉及私钥格式、设备边界和重新授权，应该使用单独的隔离测试与审批流程。

## 实验附件与参考资料

[下载第 22—27 章实验包](/files/pqc-advanced/pqc-advanced-labs-22-27.zip)。从 `labs4/README.md` 开始，内含依赖锁文件、完整源码、运行记录和迁移模板。

- [Go 1.27 Release Notes](https://go.dev/doc/go1.27)。版本快照，结合实际接口和本地测试阅读。
- [Go crypto/mldsa](https://pkg.go.dev/crypto/mldsa)。种子、上下文、确定性签名与 MLDSAMu。
- [Go crypto/x509](https://pkg.go.dev/crypto/x509)。MarshalPKIXPublicKey 接受的类型。
- [FIPS 204 · ML-DSA](https://csrc.nist.gov/pubs/fips/204/final)。正式标准，表 1、2 和第 5—7 节，发布页同时核对勘误。
- [RFC 9881 · X.509 与 ML-DSA](https://www.rfc-editor.org/rfc/rfc9881.html)。标准轨，编码和外部消息代表值。
- [Java SE 25 · Standard Algorithm Names](https://docs.oracle.com/en/java/javase/25/docs/specs/security/standard-names.html)。JCA 算法名与参数集。
- [Java SE 25 · Signature](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/security/Signature.html)。初始化、更新消息、签名与验证。
- [Java SE 25 · X509EncodedKeySpec](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/security/spec/X509EncodedKeySpec.html)。如何解码公钥容器。
- [RustCrypto · ml-dsa 0.1.3](https://docs.rs/ml-dsa/0.1.3/ml_dsa/)。签名类型、特性和实现范围。
- [RustCrypto · SigningKey](https://docs.rs/ml-dsa/0.1.3/ml_dsa/struct.SigningKey.html)。生成密钥、签名与接口语义。
- [OpenSSL · provider](https://docs.openssl.org/3.5/man7/provider/)。算法提供者与加载边界。
- [OpenSSL 3.5 pkeyutl](https://docs.openssl.org/3.5/man1/openssl-pkeyutl/)。公钥、密文、共享秘密与封装参数。
- [OpenSSL 3.5 EVP_SIGNATURE-ML-DSA](https://docs.openssl.org/3.5/man7/EVP_SIGNATURE-ML-DSA/)。对照上下文和代表值接口。

---

[上一篇 · 24 后量子代码签名、固件签名与安全启动](/posts/pqc-advanced-24-secure-boot/) · [返回总目录](/posts/pqc-advanced-guide/) · [下一篇 · 26 后量子密码测试向量、互操作与合规验证](/posts/pqc-advanced-26-conformance/)

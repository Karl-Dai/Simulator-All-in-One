# IEC 60870-5-101 / 102 公共链路

两个核心库通过 `pub use` 保留原来的 `ft12`、`link`、`transport` 模块路径。这里处理 FT1.2 帧、非平衡链路、TCP 字节流和串口传输。ASDU 的格式和业务处理仍在各自核心库中。

## 规约依据与实现范围

- [IEC 60870-5-102:1996 §6.1 图 2、§6.2 公开预览](https://standards.iteh.ai/catalog/standards/iec/21c3abde-4f44-4b1f-be31-8a3ce34123ad/iec-60870-5-102-1996) 给出 FT1.2 帧、非平衡链路的功能码和轮询规则，引用 [IEC 60870-5-2](https://webstore.iec.ch/en/publication/3747) 表 1 和表 2。101 另对照 [ABB REC 523 技术说明 §1.2.3.1](https://library.e.abb.com/public/08d6bcc883a1159ec1257b0c0056134c/rec523_IECprotENc.pdf#page=8) 和 [lib60870 链路实现](https://github.com/mz-automation/lib60870/blob/master/lib60870-C/src/iec60870/link_layer/link_layer.c)。
- 帧头为 `68 L L 68`，总长为 `L + 6`。两份 L 必须相等。校验和覆盖控制域、链路地址和 ASDU，取算术和低八位。链路地址支持 1、2 字节。
- 非平衡链路以 FC=3 发送带确认的用户数据。FC=10/11 分别请求一级和二级数据，子站按类别返回数据或 FC=9。子站以 ACD（0x20）通告一级数据，以 DFC（0x10）表示流量受限。FC=11 的链路状态应答本身不表示忙。
- 主站复位后首个有效 FCB 为 1。带确认的命令和轮询共用计数序列。重试保留 FCB，子站重放上次应答。链路状态查询不消耗该序列。
- 旧版 SAIO 的非标准帧头及控制位不能与修正后的版本混用。联调时应同步更新两端。TCP 直接传输 FT1.2 字节流，不使用 IEC 104 的 APCI。

## 应答匹配与超时

主站同时只等待一个请求。复位和带确认的命令接受固定帧 FC=0 或单字符 E5，数据轮询接受可变帧 FC=8 或固定帧 FC=9，状态查询接受固定帧 FC=11。其他应答不改变当前请求的超时计时及链路状态。格式和地址完全相同的迟到应答仍无法仅凭链路帧区分。

重试耗尽后，主站复位链路并取消本轮排队的所有命令。已发出的命令可能已在子站执行，超时仅表示未收到匹配应答。子站只在接受发往本机的复位请求后发布复位事件。

接收端整帧跳过边界完整但校验失败的报文，避免将帧内的 E5 误认作确认。收发日志使用实际读写的字节。

## 验证

在仓库根目录运行以下命令。

```sh
cargo test --locked --manifest-path shared/iec60870-link/Cargo.toml
cargo test --locked --manifest-path components/iec101/Cargo.toml -p iec101-core
cargo test --locked --manifest-path components/iec102/Cargo.toml -p iec102-core
```

[独立报文测试](tests/wire.rs) 的字节序列按格式手工构造，包含两字节链路地址的 101 总召帧，校验和固定为 `F4`。测试只在链路层解释该帧。两套 ASDU 另有各自的会话与 TCP 测试。Unix 下 [串口测试](tests/transport.rs) 使用伪终端，macOS 仅在该用例中将波特率设为 0，避免伪终端不支持的配置操作。尚未验证实体串口、厂商终端或完整规约符合性。

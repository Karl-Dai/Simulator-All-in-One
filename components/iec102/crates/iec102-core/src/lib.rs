//! IEC 60870-5-102 实现。
//!
//! 模块分工：
//! - `ft12`：FT1.2 链路帧编解码（单字符、固定帧、可变帧）。
//! - `link`：非平衡链路状态机。
//! - `asdu`：102 累计量 ASDU 编解码。
//! - `session`：主站（计量中心）与子站的业务会话。
//! - `transport`：TCP 与串口传输。

pub mod asdu;
pub mod session;
pub use iec60870_link::{ft12, link, transport};

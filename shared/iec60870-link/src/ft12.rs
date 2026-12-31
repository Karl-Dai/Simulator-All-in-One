//! FT1.2 链路帧编解码。
//!
//! 支持三种帧：
//!
//! - 单字符帧：`0xE5`，表示肯定认可。
//! - 固定帧：`0x10 | control | address | checksum | 0x16`。
//! - 可变帧：`0x68 | L | L | 0x68 | control | address | asdu | checksum | 0x16`。
//!
//! 可变帧的 `L` 等于控制域长度、地址域长度与 ASDU 长度之和，取值 1..=255。两份
//! 长度必须相等，随后重复起始字符 0x68。校验和为控制域首字节
//! 到 ASDU 末字节的算术和，取低 8 位。

/// 固定帧启动字符。
const START_FIXED: u8 = 0x10;
/// 可变帧启动字符。
const START_VARIABLE: u8 = 0x68;
/// 可变帧前缀 68 L L 68。
const HEADER_LEN: usize = 4;
/// 前缀、校验和及结束字符。
const OVERHEAD: usize = HEADER_LEN + 2;
/// 帧结束字符。
const END: u8 = 0x16;
/// 单字符肯定认可。
const ACK: u8 = 0xE5;
/// 功能码掩码。
const FUNCTION_MASK: u8 = 0x0F;

/// 链路配置。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LinkConfig {
    /// 地址域长度，取 1 或 2。
    pub address_len: u8,
}

impl LinkConfig {
    /// 创建链路配置。
    ///
    /// `address_len` 应为 1 或 2。传入其他值不会在此处报错，而是在解析时返回
    /// [`ParseError::InvalidAddressLength`]。
    pub const fn new(address_len: u8) -> Self {
        Self { address_len }
    }

    /// 返回地址域字节数。
    pub fn address_size(&self) -> usize {
        self.address_len as usize
    }

    fn valid_address_size(&self) -> Option<usize> {
        matches!(self.address_len, 1 | 2).then_some(self.address_size())
    }
}

/// FT1.2 链路帧。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Frame {
    /// 单字符肯定认可。
    Ack,
    /// 固定帧。
    Fixed {
        /// 控制域。
        control: u8,
        /// 链路地址。
        address: u16,
    },
    /// 可变帧。
    Variable {
        /// 控制域。
        control: u8,
        /// 链路地址。
        address: u16,
        /// ASDU 字节。
        asdu: Vec<u8>,
    },
}

impl Frame {
    /// 单字符确认没有控制域和链路地址。
    pub fn header(&self) -> Option<(ControlField, u16)> {
        match self {
            Frame::Ack => None,
            Frame::Fixed { control, address }
            | Frame::Variable {
                control, address, ..
            } => Some((ControlField::parse(*control), *address)),
        }
    }
}

/// 按线上字节生成通信日志，只分配一次字符串。
pub fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(bytes.len() * 3);
    for &byte in bytes {
        if !out.is_empty() {
            out.push(' ');
        }
        out.push(DIGITS[(byte >> 4) as usize] as char);
        out.push(DIGITS[(byte & 15) as usize] as char);
    }
    out
}

impl std::fmt::Display for Frame {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Frame::Ack => f.write_str("肯定认可"),
            Frame::Fixed { control, address } => {
                write!(f, "固定帧 control=0x{control:02X} address={address}")
            }
            Frame::Variable {
                control,
                address,
                asdu,
            } => write!(
                f,
                "可变帧 control=0x{control:02X} address={address} type={} len={}",
                asdu.first().copied().unwrap_or(0),
                asdu.len()
            ),
        }
    }
}

/// 帧解析错误。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParseError {
    /// 数据不完整，需要继续接收。
    Incomplete,
    /// 启动字符错误。
    BadStartByte,
    /// 结束字符错误。
    BadEndByte,
    /// 校验和错误。`expected` 为计算值，`actual` 为帧中的值。
    BadChecksum {
        /// 计算得到的校验和。
        expected: u8,
        /// 帧中的校验和。
        actual: u8,
        /// 已验证帧边界，接收端可跳过整个坏帧。
        frame_len: usize,
    },
    /// 长度字段与实际内容不一致。
    BadLength,
    /// 地址域长度非法。
    InvalidAddressLength,
}

/// 帧编码错误。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EncodeError {
    /// 地址域长度不是 1 或 2。
    InvalidAddressLength,
    /// 帧长度超过单字节长度域能表示的上限 255。
    FrameTooLong,
}

/// 计算校验和：`bytes` 的算术和，取低 8 位。
pub fn checksum(bytes: &[u8]) -> u8 {
    bytes.iter().fold(0u8, |sum, &b| sum.wrapping_add(b))
}

/// 解析一帧。
///
/// 成功时返回帧和已消费的字节数。数据不完整时返回 [`ParseError::Incomplete`]。
pub fn parse_frame(buf: &[u8], config: &LinkConfig) -> Result<(Frame, usize), ParseError> {
    let variable = match buf.first().copied() {
        None => return Err(ParseError::Incomplete),
        Some(ACK) => return Ok((Frame::Ack, 1)),
        Some(START_FIXED) => false,
        Some(START_VARIABLE) => true,
        _ => return Err(ParseError::BadStartByte),
    };
    let addr_len = config
        .valid_address_size()
        .ok_or(ParseError::InvalidAddressLength)?;
    // 两种帧的校验范围相同，均从控制域开始，至校验和之前结束。
    let (start, length) = if variable {
        if buf.len() < HEADER_LEN {
            return Err(ParseError::Incomplete);
        }
        let length = buf[1] as usize;
        if buf[2] != buf[1] || length < 1 + addr_len {
            return Err(ParseError::BadLength);
        }
        if buf[3] != START_VARIABLE {
            return Err(ParseError::BadStartByte);
        }
        (HEADER_LEN, length)
    } else {
        (1, 1 + addr_len)
    };
    let total = start + length + 2;
    if buf.len() < total {
        return Err(ParseError::Incomplete);
    }
    if buf[total - 1] != END {
        return Err(ParseError::BadEndByte);
    }
    let body = &buf[start..start + length];
    let actual = buf[total - 2];
    let expected = checksum(body);
    if actual != expected {
        return Err(ParseError::BadChecksum {
            expected,
            actual,
            frame_len: total,
        });
    }
    let control = body[0];
    let address = if addr_len == 1 {
        u16::from(body[1])
    } else {
        u16::from_le_bytes([body[1], body[2]])
    };
    let frame = if variable {
        Frame::Variable {
            control,
            address,
            asdu: body[1 + addr_len..].to_vec(),
        }
    } else {
        Frame::Fixed { control, address }
    };
    Ok((frame, total))
}

/// 编码一帧。
///
/// 单字符帧不受地址域长度影响，永远编码成功。固定帧与可变帧在 `config.address_len`
/// 不是 1 或 2 时返回 [`EncodeError::InvalidAddressLength`]。可变帧的长度超过 255
/// 时返回 [`EncodeError::FrameTooLong`]。
pub fn encode_frame(frame: &Frame, config: &LinkConfig) -> Result<Vec<u8>, EncodeError> {
    let (control, address, asdu) = match frame {
        Frame::Ack => return Ok(vec![ACK]),
        Frame::Fixed { control, address } => (control, address, None),
        Frame::Variable {
            control,
            address,
            asdu,
        } => (control, address, Some(asdu.as_slice())),
    };
    let addr_len = config
        .valid_address_size()
        .ok_or(EncodeError::InvalidAddressLength)?;
    let mut out = if let Some(data) = asdu {
        let length =
            u8::try_from(1 + addr_len + data.len()).map_err(|_| EncodeError::FrameTooLong)?;
        let mut out = Vec::with_capacity(OVERHEAD + length as usize);
        out.extend_from_slice(&[START_VARIABLE, length, length, START_VARIABLE]);
        out
    } else {
        let mut out = Vec::with_capacity(4 + addr_len);
        out.push(START_FIXED);
        out
    };
    let start = out.len();
    out.push(*control);
    out.extend_from_slice(&address.to_le_bytes()[..addr_len]);
    out.extend_from_slice(asdu.unwrap_or_default());
    out.push(checksum(&out[start..]));
    out.push(END);
    Ok(out)
}

/// 控制域位解析与编码。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ControlField {
    /// 传输方向，bit7。
    pub dir: bool,
    /// 启动报文位，bit6。
    pub prm: bool,
    /// 帧计数位，bit5，仅 `prm` 为 1 时有意义。
    pub fcb: bool,
    /// 帧计数有效位，bit4，仅 `prm` 为 1 时有意义。
    pub fcv: bool,
    /// 访问位，bit5，仅 `prm` 为 0 时有意义。
    pub acd: bool,
    /// 数据流控制位，bit4，仅 `prm` 为 0 时有意义。
    pub dfc: bool,
    /// 功能码，bit0-3。
    pub function: u8,
}

impl ControlField {
    /// 从控制域字节解析。
    pub fn parse(control: u8) -> Self {
        Self {
            dir: control & 0x80 != 0,
            prm: control & 0x40 != 0,
            fcb: control & 0x20 != 0,
            fcv: control & 0x10 != 0,
            acd: control & 0x20 != 0,
            dfc: control & 0x10 != 0,
            function: control & FUNCTION_MASK,
        }
    }

    /// 编码成控制域字节。
    ///
    /// `prm` 为 1 时使用 `fcb` 与 `fcv`，否则使用 `acd` 与 `dfc`。
    pub fn encode(&self) -> u8 {
        let mut out = self.function & FUNCTION_MASK;
        if self.dir {
            out |= 0x80;
        }
        let (bit5, bit4) = if self.prm {
            out |= 0x40;
            (self.fcb, self.fcv)
        } else {
            (self.acd, self.dfc)
        };
        if bit5 {
            out |= 0x20;
        }
        if bit4 {
            out |= 0x10;
        }
        out
    }
}

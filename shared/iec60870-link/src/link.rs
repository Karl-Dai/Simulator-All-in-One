//! 非平衡链路状态机。
//!
//! 非平衡链路中主站是启动站,负责复位链路、发送用户数据和轮询;子站只应答。
//! 主站复位链路后,首个有效计数帧的 FCB(帧计数位)固定为 1,之后每发一个新的 FCV=1 帧翻转
//! 一次(1, 0, 1, 0…)。子站用 `expected_fcb` 记录下一次期望收到的 FCB:收到的
//! FCB 与期望值相同就是新帧,接受后翻转期望值;不同就是重复帧,重发上一次的
//! 应答帧,不重复执行业务。
//!
//! 控制域功能码定义(低 4 位):
//!
//! - 主站(PRM=1):0 复位链路,1 复位 FCB,3 发送/确认用户数据,4 发送/无回答,
//!   9 请求链路状态,10 请求一级数据,11 请求二级数据。
//! - 子站(PRM=0):0 肯定认可,1 否定认可,8 用户数据,9 无所请求的数据,11 链路状态。
//!
//! 子站应答帧的 bit5 是 ACD(有一级数据待上送),bit4 是 DFC(链路忙)。

use std::collections::VecDeque;

use crate::ft12::{ControlField, Frame};

/// 链路参数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LinkParams {
    /// 链路地址。
    pub address: u16,
    /// 地址域长度,取 1 或 2。
    pub address_len: u8,
    /// 用户数据确认的最大重发次数。
    pub max_retries: u32,
}

/// 链路状态。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkState {
    /// 尚未完成复位。
    Reset,
    /// 链路可用。
    Available,
    /// 子站报告链路忙。
    Busy,
}

impl std::fmt::Display for LinkState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Reset => "reset",
            Self::Available => "available",
            Self::Busy => "busy",
        })
    }
}

/// 主站功能码(PRM=1)。
const FC_RESET_LINK: u8 = 0;
const FC_RESET_FCB: u8 = 1;
const FC_SEND_CONFIRM: u8 = 3;
const FC_SEND_NO_REPLY: u8 = 4;
const FC_REQUEST_STATUS: u8 = 9;
const FC_REQUEST_PRIMARY: u8 = 10;
const FC_REQUEST_SECONDARY: u8 = 11;

/// 子站功能码(PRM=0)。
const FC_ACK: u8 = 0;
const FC_NAK: u8 = 1;
const FC_USER_DATA: u8 = 8;
const FC_NO_DATA: u8 = 9;
const FC_LINK_STATUS: u8 = 11;

/// 仅固定帧可以复位链路。会话层在子站接受请求后据此发出复位事件。
pub fn is_reset_link(frame: &Frame) -> bool {
    matches!(frame, Frame::Fixed { .. })
        && frame
            .header()
            .is_some_and(|(cf, _)| cf.prm && cf.function == FC_RESET_LINK)
}

/// 101 和 102 的日志共用链路功能码，ASDU 交给各自的应用层描述。
pub fn describe_frame(
    frame: &Frame,
    direction: &str,
    describe_asdu: impl FnOnce(&[u8]) -> Option<String>,
) -> String {
    let prefix = if direction == "tx" { "TX" } else { "RX" };
    let Some((cf, address)) = frame.header() else {
        return format!("{prefix} {frame}");
    };
    let action = match (frame, cf.prm, cf.function) {
        (Frame::Fixed { .. }, true, FC_RESET_LINK) => "复位链路",
        (Frame::Fixed { .. }, true, FC_RESET_FCB) => "复位 FCB",
        (Frame::Fixed { .. }, true, FC_REQUEST_STATUS) => "请求链路状态",
        (Frame::Fixed { .. }, true, FC_REQUEST_PRIMARY) => "请求一级数据",
        (Frame::Fixed { .. }, true, FC_REQUEST_SECONDARY) => "请求二级数据",
        (Frame::Fixed { .. }, false, FC_ACK) => "肯定认可",
        (Frame::Fixed { .. }, false, FC_NAK) => "否定认可",
        (Frame::Fixed { .. }, false, FC_NO_DATA) => "无所请求的数据",
        (Frame::Fixed { .. }, false, FC_LINK_STATUS) if cf.dfc => "链路忙",
        (Frame::Fixed { .. }, false, FC_LINK_STATUS) => "链路状态",
        (Frame::Variable { .. }, true, FC_SEND_CONFIRM) => "发送/确认用户数据",
        (Frame::Variable { .. }, true, FC_SEND_NO_REPLY) => "发送/无回答用户数据",
        (Frame::Variable { .. }, false, FC_USER_DATA) => "用户数据",
        (_, true, other) => return format!("{prefix} 未知主站功能码 {other} addr={address}"),
        (_, false, other) => return format!("{prefix} 未知子站功能码 {other} addr={address}"),
    };
    if let Frame::Variable { asdu, .. } = frame {
        if let Some(desc) = describe_asdu(asdu) {
            return format!("{prefix} {desc}");
        }
    }
    format!("{prefix} {action} addr={address}")
}

/// 构造主站方向(PRM=1)的控制域。
fn primary_control(function: u8, fcb: bool, fcv: bool) -> u8 {
    ControlField {
        dir: false,
        prm: true,
        fcb,
        fcv,
        acd: false,
        dfc: false,
        function,
    }
    .encode()
}

/// 构造子站方向(PRM=0)的控制域。
fn secondary_control(function: u8, acd: bool) -> u8 {
    ControlField {
        dir: false,
        prm: false,
        fcb: false,
        fcv: false,
        acd,
        dfc: false,
        function,
    }
    .encode()
}

/// 子站链路。
///
/// 维护一级数据队列、二级数据队列和主站下发命令队列,根据主站请求产生应答帧。
pub struct SlaveLink {
    params: LinkParams,
    state: LinkState,
    /// 一级数据,需要尽快上送。
    primary: VecDeque<Vec<u8>>,
    /// 二级数据,普通周期数据。
    secondary: VecDeque<Vec<u8>>,
    /// 主站下发的用户数据,用于重复帧去重。
    commands: VecDeque<Vec<u8>>,
    /// 下一次期望收到的主站有效 FCB。复位链路后主站第一帧的 FCB 固定为 1,
    /// 所以初始值和复位后的值都是 `true`;每接受一个新帧就翻转一次。
    expected_fcb: bool,
    /// 上一次发出的应答帧,重复帧时重发。
    last_reply: Option<Frame>,
}

impl SlaveLink {
    /// 创建子站链路,初始状态为 [`LinkState::Reset`]。
    pub fn new(params: LinkParams) -> Self {
        Self {
            params,
            state: LinkState::Reset,
            primary: VecDeque::new(),
            secondary: VecDeque::new(),
            commands: VecDeque::new(),
            expected_fcb: true,
            last_reply: None,
        }
    }

    /// 返回当前链路状态。
    pub fn state(&self) -> LinkState {
        self.state
    }

    /// 加入一级数据(需要尽快上送),每条 ASDU 一帧。
    pub fn push_primary(&mut self, asdu: Vec<u8>) {
        self.primary.push_back(asdu);
    }

    /// 加入二级数据(普通周期数据)。
    pub fn push_secondary(&mut self, asdu: Vec<u8>) {
        self.secondary.push_back(asdu);
    }

    /// 返回是否有一级数据待上送。
    pub fn has_primary(&self) -> bool {
        !self.primary.is_empty()
    }

    /// 返回当前队列长度,顺序为(一级数据, 二级数据)。
    pub fn pending(&self) -> (usize, usize) {
        (self.primary.len(), self.secondary.len())
    }

    /// 返回已接受的主站下发命令数量,供测试与统计使用。
    pub fn command_count(&self) -> usize {
        self.commands.len()
    }

    /// 取出一条待处理的主站下发 ASDU。
    ///
    /// 只有链路层认定为新帧的 ASDU 才会入队,重复帧不会入队,因此会话层
    /// 取出处理即可保证业务只执行一次。
    pub fn take_command(&mut self) -> Option<Vec<u8>> {
        self.commands.pop_front()
    }

    /// 构造固定应答，在控制域通告一级数据。
    fn response(&self, function: u8) -> Frame {
        Frame::Fixed {
            control: secondary_control(function, self.has_primary()),
            address: self.params.address,
        }
    }

    /// 新命令处理后可能产生一级数据。发出确认前更新 ACD，并缓存实际应答供重发。
    pub fn command_ack(&mut self) -> Frame {
        let reply = self.response(FC_ACK);
        self.last_reply = Some(reply.clone());
        reply
    }

    /// 构造否定认可帧。
    fn nak(&self) -> Frame {
        Frame::Fixed {
            control: secondary_control(FC_NAK, false),
            address: self.params.address,
        }
    }

    /// 处理一帧,返回需要回给主站的帧;不需要应答时返回 `None`。
    pub fn handle(&mut self, frame: &Frame) -> Option<Frame> {
        let (cf, address) = frame.header()?;
        if address != self.params.address || !cf.prm {
            return None;
        }
        // 仅 FCV=1 的发送/确认和轮询共享 FCB 序列及重发缓存。
        // 链路状态查询不得覆盖缓存，否则重复轮询会取走下一条数据。
        let counted = cf.fcv
            && matches!(
                cf.function,
                FC_SEND_CONFIRM | FC_REQUEST_PRIMARY | FC_REQUEST_SECONDARY
            );
        if counted && cf.fcb != self.expected_fcb {
            return Some(self.last_reply.clone().unwrap_or_else(|| self.nak()));
        }
        let reply = match cf.function {
            FC_RESET_LINK | FC_RESET_FCB if matches!(frame, Frame::Fixed { .. }) => {
                if cf.function == FC_RESET_LINK {
                    self.primary.clear();
                    self.secondary.clear();
                    self.commands.clear();
                    self.state = LinkState::Available;
                }
                self.expected_fcb = true;
                self.last_reply = None;
                self.response(FC_ACK)
            }
            FC_SEND_CONFIRM => {
                let Frame::Variable { asdu, .. } = frame else {
                    return Some(self.nak());
                };
                if !cf.fcv {
                    return Some(self.nak());
                }
                self.commands.push_back(asdu.clone());
                self.response(FC_ACK)
            }
            FC_SEND_NO_REPLY => {
                if let Frame::Variable { asdu, .. } = frame {
                    self.commands.push_back(asdu.clone());
                }
                return None;
            }
            FC_REQUEST_STATUS => self.response(FC_LINK_STATUS),
            FC_REQUEST_PRIMARY | FC_REQUEST_SECONDARY => {
                let pending = if cf.function == FC_REQUEST_PRIMARY {
                    self.primary.pop_front()
                } else {
                    self.secondary.pop_front()
                };
                match pending {
                    Some(asdu) => Frame::Variable {
                        control: secondary_control(FC_USER_DATA, self.has_primary()),
                        address,
                        asdu,
                    },
                    None => self.response(FC_NO_DATA),
                }
            }
            _ => return Some(self.nak()),
        };
        if counted {
            self.expected_fcb = !cf.fcb;
            self.last_reply = Some(reply.clone());
        }
        Some(reply)
    }
}

/// 主站链路事件。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MasterEvent {
    /// 链路复位完成,链路可用。
    LinkOk,
    /// 收到肯定认可。
    Ack {
        /// 子站是否有一级数据待上送。
        acd: bool,
        /// 子站是否报告链路忙。
        dfc: bool,
    },
    /// 收到用户数据。
    Data {
        /// ASDU 内容。
        asdu: Vec<u8>,
        /// 子站是否有一级数据待上送。
        acd: bool,
        /// 子站是否报告链路忙。
        dfc: bool,
    },
    /// 子站报告链路忙。
    LinkBusy,
    /// 链路复位。
    LinkReset,
    /// 超时。
    Timeout,
    /// 收到无法识别的帧。
    Unexpected {
        /// 原因描述。
        reason: String,
    },
}

/// 主站链路。
///
/// 负责生成复位帧、用户数据帧和轮询帧,并跟踪链路状态与等待应答的帧。
pub struct MasterLink {
    params: LinkParams,
    state: LinkState,
    /// 带确认命令和轮询共用的 FCB。重发使用原值。
    fcb: bool,
    /// 待发送的用户数据。
    tx_queue: VecDeque<Vec<u8>>,
    /// 当前唯一等待应答的请求。重发时保留原始控制域。
    last_sent: Option<Frame>,
    /// 已重发次数。
    retries: u32,
    /// 最近一次应答的 ACD,决定下一次轮询请求一级还是二级数据。
    last_acd: bool,
}

impl MasterLink {
    /// 创建主站链路,初始状态为 [`LinkState::Reset`]。
    pub fn new(params: LinkParams) -> Self {
        Self {
            params,
            state: LinkState::Reset,
            fcb: true,
            tx_queue: VecDeque::new(),
            last_sent: None,
            retries: 0,
            last_acd: false,
        }
    }

    /// 返回当前链路状态。
    pub fn state(&self) -> LinkState {
        self.state
    }

    /// 是否有尚未完成的请求。
    pub fn waiting_ack(&self) -> bool {
        self.last_sent.is_some()
    }

    /// 包括等待链路确认的命令和排队中的命令。
    pub fn has_pending_commands(&self) -> bool {
        !self.tx_queue.is_empty() || matches!(self.last_sent, Some(Frame::Variable { .. }))
    }

    /// 主动重新建立链路，复位后的第一个计数帧 FCB 为 1。
    pub fn reset_link(&mut self) -> Frame {
        self.state = LinkState::Reset;
        self.last_sent = None;
        self.poll()
    }

    /// 所有请求共用一个等待槽。只有新命令和新轮询才翻转 FCB。
    pub fn poll(&mut self) -> Frame {
        if let Some(last) = &self.last_sent {
            return last.clone();
        }
        let address = self.params.address;
        let frame = match self.state {
            LinkState::Reset => {
                self.fcb = true;
                self.last_acd = false;
                Frame::Fixed {
                    control: primary_control(FC_RESET_LINK, false, false),
                    address,
                }
            }
            LinkState::Busy => Frame::Fixed {
                control: primary_control(FC_REQUEST_STATUS, false, false),
                address,
            },
            LinkState::Available => {
                let fcb = self.fcb;
                self.fcb = !fcb;
                if let Some(asdu) = self.tx_queue.pop_front() {
                    Frame::Variable {
                        control: primary_control(FC_SEND_CONFIRM, fcb, true),
                        address,
                        asdu,
                    }
                } else {
                    let function = if self.last_acd {
                        FC_REQUEST_PRIMARY
                    } else {
                        FC_REQUEST_SECONDARY
                    };
                    Frame::Fixed {
                        control: primary_control(function, fcb, true),
                        address,
                    }
                }
            }
        };
        self.last_sent = Some(frame.clone());
        self.retries = 0;
        frame
    }

    /// 只有与当前请求匹配的应答才能结束等待、修改 ACD 和 DFC。
    pub fn handle(&mut self, frame: &Frame) -> MasterEvent {
        let Some((request, address)) = self.last_sent.as_ref().and_then(Frame::header) else {
            return MasterEvent::Unexpected {
                reason: "没有等待应答的请求".into(),
            };
        };
        // 单字符确认省略了控制域和地址。
        let (cf, source) = frame
            .header()
            .unwrap_or_else(|| (ControlField::parse(FC_ACK), address));
        if source != address || cf.prm {
            return MasterEvent::Unexpected {
                reason: "应答地址或方向不匹配".into(),
            };
        }
        let event = match (request.function, cf.function, frame) {
            (FC_RESET_LINK, FC_ACK, Frame::Fixed { .. } | Frame::Ack) => MasterEvent::LinkOk,
            (FC_REQUEST_STATUS, FC_LINK_STATUS, Frame::Fixed { .. }) if cf.dfc => {
                MasterEvent::LinkBusy
            }
            (FC_REQUEST_STATUS, FC_LINK_STATUS, Frame::Fixed { .. })
            | (FC_SEND_CONFIRM, FC_ACK, Frame::Fixed { .. } | Frame::Ack)
            | (FC_REQUEST_PRIMARY | FC_REQUEST_SECONDARY, FC_NO_DATA, Frame::Fixed { .. }) => {
                MasterEvent::Ack {
                    acd: cf.acd,
                    dfc: cf.dfc,
                }
            }
            (
                FC_REQUEST_PRIMARY | FC_REQUEST_SECONDARY,
                FC_USER_DATA,
                Frame::Variable { asdu, .. },
            ) => MasterEvent::Data {
                asdu: asdu.clone(),
                acd: cf.acd,
                dfc: cf.dfc,
            },
            (_, FC_NAK, _) => {
                return MasterEvent::Unexpected {
                    reason: "收到否定认可".into(),
                }
            }
            _ => {
                return MasterEvent::Unexpected {
                    reason: format!(
                        "请求功能码 {} 与应答功能码 {} 不匹配",
                        request.function, cf.function
                    ),
                }
            }
        };
        self.last_sent = None;
        self.last_acd = cf.acd;
        self.state = if cf.dfc {
            LinkState::Busy
        } else {
            LinkState::Available
        };
        event
    }

    /// 处理超时:重发同一帧并保持 FCB 不变;连续超时达到
    /// `max_retries` 后把状态置回 [`LinkState::Reset`] 并返回 `None`。
    pub fn on_timeout(&mut self) -> Option<Frame> {
        self.last_sent.as_ref()?;
        if self.retries >= self.params.max_retries {
            self.state = LinkState::Reset;
            self.last_sent = None;
            // 会话层同时终止本轮所有业务，旧命令不得跨复位继续发送。
            self.tx_queue.clear();
            return None;
        }
        self.retries += 1;
        self.last_sent.clone()
    }

    /// 把需要上送的用户数据排队。
    pub fn send_user_data(&mut self, asdu: Vec<u8>) {
        self.tx_queue.push_back(asdu);
    }
}

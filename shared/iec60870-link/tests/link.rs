//! 非平衡链路状态机集成测试。
//!
//! 主站与子站两个状态机在内存里互相对发,不经过网络或串口。

use iec60870_link::ft12::{ControlField, Frame};
use iec60870_link::link::{LinkParams, LinkState, MasterEvent, MasterLink, SlaveLink};

const ADDRESS: u16 = 0x01;

const PARAMS: LinkParams = LinkParams {
    address: ADDRESS,
    address_len: 1,
    max_retries: 3,
};

fn master() -> MasterLink {
    MasterLink::new(PARAMS)
}

fn slave() -> SlaveLink {
    SlaveLink::new(PARAMS)
}

/// 主站发复位帧,把子站应答交给主站,完成一次链路复位。
fn sync(m: &mut MasterLink, s: &mut SlaveLink) {
    let reset = m.reset_link();
    assert_eq!(exchange(m, s, &reset), Some(MasterEvent::LinkOk));
}

fn exchange(m: &mut MasterLink, s: &mut SlaveLink, frame: &Frame) -> Option<MasterEvent> {
    s.handle(frame).map(|reply| m.handle(&reply))
}

/// 断言事件是用户数据,返回 ASDU、ACD、DFC。
fn data_of(ev: Option<MasterEvent>) -> Option<(Vec<u8>, bool, bool)> {
    match ev {
        Some(MasterEvent::Data { asdu, acd, dfc }) => Some((asdu, acd, dfc)),
        _ => None,
    }
}

#[test]
fn reset_link_flow() {
    let mut m = master();
    let mut s = slave();
    assert_eq!(m.state(), LinkState::Reset);
    assert_eq!(s.state(), LinkState::Reset);

    sync(&mut m, &mut s);
    assert_eq!(m.state(), LinkState::Available);
    assert_eq!(s.state(), LinkState::Available);
}

#[test]
fn secondary_data_polling_twice() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    s.push_secondary(vec![0x01, 0x02]);
    s.push_secondary(vec![0x03, 0x04]);

    let first = m.poll();
    let data = data_of(exchange(&mut m, &mut s, &first));
    assert_eq!(data.map(|(asdu, _, _)| asdu), Some(vec![0x01, 0x02]));

    let second = m.poll();
    let data = data_of(exchange(&mut m, &mut s, &second));
    assert_eq!(data.map(|(asdu, _, _)| asdu), Some(vec![0x03, 0x04]));

    assert_eq!(s.pending(), (0, 0));
}

#[test]
fn class_two_response_signals_pending_class_one() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    s.push_primary(vec![0xAA]);
    s.push_secondary(vec![0xBB]);

    let first = m.poll();
    let data = data_of(exchange(&mut m, &mut s, &first));
    assert_eq!(data, Some((vec![0xBB], true, false)));

    let second = m.poll();
    let data = data_of(exchange(&mut m, &mut s, &second));
    assert_eq!(data, Some((vec![0xAA], false, false)));

    assert_eq!(s.pending(), (0, 0));
}

#[test]
fn acd_set_until_last_primary() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    s.push_primary(vec![0x01]);
    s.push_primary(vec![0x02]);
    s.push_primary(vec![0x03]);

    let poll = m.poll();
    assert_eq!(
        exchange(&mut m, &mut s, &poll),
        Some(MasterEvent::Ack {
            acd: true,
            dfc: false
        })
    );
    let expected = [(0x01, true), (0x02, true), (0x03, false)];
    for (asdu_byte, want_acd) in expected {
        let frame = m.poll();
        let data = data_of(exchange(&mut m, &mut s, &frame));
        assert_eq!(data, Some((vec![asdu_byte], want_acd, false)));
    }
}

#[test]
fn duplicate_frame_is_replayed_not_reprocessed() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    m.send_user_data(vec![0x10]);
    let frame = m.poll();
    assert!(matches!(frame, Frame::Variable { .. }));

    // 第一次发送被接受。
    let first = s.handle(&frame).unwrap();
    assert_eq!(
        m.handle(&first),
        MasterEvent::Ack {
            acd: false,
            dfc: false
        }
    );
    assert_eq!(s.command_count(), 1);

    // 同一 FCB 再发一次,判为重复帧,重发同一应答,不再入队。
    let duplicate = s.handle(&frame).unwrap();
    assert_eq!(first, duplicate);
    assert_eq!(s.command_count(), 1);

    // 翻转 FCB 后发送,应被接受。
    m.send_user_data(vec![0x10]);
    assert_eq!(s.handle(&m.poll()), Some(first));
    assert_eq!(s.command_count(), 2);
}

#[test]
fn fcb_alternates_and_restarts_at_one_after_reset() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    for (asdu, fcb) in [(1, true), (2, false)] {
        m.send_user_data(vec![asdu]);
        let frame = m.poll();
        let (header, _) = frame.header().unwrap();
        assert_eq!(header.fcb, fcb);
        assert!(matches!(
            exchange(&mut m, &mut s, &frame),
            Some(MasterEvent::Ack { .. })
        ));
        assert_eq!(s.take_command(), Some(vec![asdu]));
    }

    // 再次复位后,第一帧的 FCB 重新从 1 开始。
    let reset = m.reset_link();
    let reply = s.handle(&reset).unwrap();
    assert_eq!(m.handle(&reply), MasterEvent::LinkOk);

    m.send_user_data(vec![0x03]);
    let (header, _) = m.poll().header().unwrap();
    assert!(header.fcb);
}

#[test]
fn link_busy_state_then_status_poll() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    // 轮询应答置 DFC，主站查询链路状态；忙状态持续时继续查询。
    m.poll();
    m.handle(&Frame::Fixed {
        control: 0x19,
        address: ADDRESS,
    });
    let query = m.poll();
    assert_eq!(m.on_timeout(), Some(query));
    let busy = Frame::Fixed {
        control: 0x1b,
        address: ADDRESS,
    };
    assert_eq!(m.handle(&busy), MasterEvent::LinkBusy);
    assert_eq!(m.state(), LinkState::Busy);
    assert_eq!(
        m.poll(),
        Frame::Fixed {
            control: 0x49,
            address: ADDRESS
        }
    );
}

#[test]
fn timeout_retransmits_then_resets() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    m.send_user_data(vec![0x10]);
    let frame = m.poll();
    assert!(matches!(frame, Frame::Variable { .. }));

    // 连续超时 max_retries 次,每次都重发同一帧,内容不变。
    for _ in 0..PARAMS.max_retries {
        assert_eq!(m.on_timeout().as_ref(), Some(&frame));
    }

    // 超过 max_retries 后不再重发,链路回到 Reset。
    assert_eq!(m.on_timeout(), None);
    assert_eq!(m.state(), LinkState::Reset);
}

#[test]
fn unknown_function_returns_nak() {
    let mut s = slave();
    // 0x45:PRM=1, FCV=0, 功能码 5,未识别。
    let unknown = Frame::Fixed {
        control: 0x45,
        address: ADDRESS,
    };
    let reply = s.handle(&unknown).unwrap();
    match reply {
        Frame::Fixed { control, .. } => {
            let cf = ControlField::parse(control);
            assert!(!cf.prm);
            assert_eq!(cf.function, 1);
        }
        other => assert_eq!(format!("{:?}", other), "Fixed"),
    }
}

#[test]
fn fifty_rounds_polling_keeps_link_available() {
    let mut m = master();
    let mut s = slave();
    sync(&mut m, &mut s);

    for i in 0..5u8 {
        s.push_primary(vec![0x10 + i]);
        s.push_secondary(vec![0x20 + i]);
    }

    for _ in 0..50 {
        let frame = m.poll();
        if let Some(reply) = s.handle(&frame) {
            let _ = m.handle(&reply);
        }
    }

    assert_eq!(s.pending(), (0, 0));
    assert_eq!(m.state(), LinkState::Available);
}

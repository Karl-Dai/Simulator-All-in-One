//! 独立线报文，依据 IEC 60870-5-102 §6.1 图 2、§6.2 及 IEC 60870-5-2 表 1/2。
//! 校验和与控制字节均为常量，不使用被测编码器生成期望值。

use iec60870_link::ft12::{encode_frame, parse_frame, ControlField, Frame, LinkConfig, ParseError};
use iec60870_link::link::{LinkParams, LinkState, MasterLink, SlaveLink};
use iec60870_link::transport::FrameConnection;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const REQUEST: &[u8] = &[
    0x68, 0x0d, 0x0d, 0x68, 0x73, 0x01, 0x00, 0x64, 0x01, 0x06, 0x00, 0x01, 0, 0, 0, 0, 0x14, 0xf4,
    0x16,
];
const PARAMS: LinkParams = LinkParams {
    address: 1,
    address_len: 1,
    max_retries: 3,
};

fn fixed(control: u8) -> Frame {
    Frame::Fixed {
        address: 1,
        control,
    }
}

#[test]
fn variable_frame_and_all_partial_prefixes() {
    let cfg = LinkConfig::new(2);
    let request = Frame::Variable {
        control: 0x73,
        address: 1,
        asdu: REQUEST[7..17].to_vec(),
    };
    assert_eq!(parse_frame(REQUEST, &cfg), Ok((request.clone(), 19)));
    assert_eq!(encode_frame(&request, &cfg).unwrap(), REQUEST);
    for n in 0..REQUEST.len() {
        assert_eq!(
            parse_frame(&REQUEST[..n], &cfg),
            Err(ParseError::Incomplete)
        );
    }
    assert_eq!(
        parse_frame(&[0x68, 13, 13, 13, 13], &cfg),
        Err(ParseError::BadStartByte)
    );
}

#[test]
fn secondary_flags_and_poll_selection() {
    let acd = ControlField::parse(0x28);
    assert!(acd.acd && !acd.dfc);
    let dfc = ControlField::parse(0x18);
    assert!(dfc.dfc && !dfc.acd);
    assert_eq!(
        ControlField {
            acd: true,
            dfc: false,
            ..dfc
        }
        .encode(),
        0x28
    );
    assert_eq!(
        ControlField {
            acd: false,
            dfc: true,
            ..acd
        }
        .encode(),
        0x18
    );
    let mut master = MasterLink::new(PARAMS);
    master.reset_link();
    let (ack, _) = parse_frame(&[0x10, 0x20, 1, 0x21, 0x16], &LinkConfig::new(1)).unwrap();
    master.handle(&ack);
    assert_eq!(master.poll(), fixed(0x7a));
    master.handle(&fixed(0x19));
    assert_eq!(master.state(), LinkState::Busy);
    assert_eq!(master.poll(), fixed(0x49));
    master.handle(&fixed(0x0b));
    assert_eq!(master.state(), LinkState::Available);
    assert_eq!(master.poll(), fixed(0x5b));
}

#[test]
fn command_and_polls_share_fcb_and_retry_without_dequeue() {
    let mut master = MasterLink::new(PARAMS);
    let mut slave = SlaveLink::new(PARAMS);
    let reset = master.reset_link();
    master.handle(&slave.handle(&reset).unwrap());
    master.send_user_data(vec![0x64, 0x01]);
    let cmd = master.poll();
    assert_eq!(
        cmd,
        Frame::Variable {
            control: 0x73,
            address: 1,
            asdu: vec![0x64, 1]
        }
    );
    master.handle(&slave.handle(&cmd).unwrap());
    assert_eq!(slave.take_command(), Some(vec![0x64, 1]));
    slave.push_primary(vec![0xaa]);
    let poll = master.poll();
    assert_eq!(poll, fixed(0x5b));
    let no_data = slave.handle(&poll).unwrap();
    assert_eq!(no_data, fixed(0x29));
    master.handle(&no_data);
    let primary = master.poll();
    assert_eq!(primary, fixed(0x7a));
    let reply = slave.handle(&primary).unwrap();
    assert_eq!(
        reply,
        Frame::Variable {
            control: 8,
            address: 1,
            asdu: vec![0xaa]
        }
    );
    slave.push_primary(vec![0xbb]);
    assert_eq!(master.on_timeout(), Some(primary.clone()));
    assert_eq!(slave.handle(&primary), Some(reply.clone()));
    assert_eq!(slave.handle(&fixed(0x49)), Some(fixed(0x2b)));
    assert_eq!(slave.handle(&primary), Some(reply));
    assert_eq!(slave.pending(), (1, 0));
}

#[tokio::test]
async fn tcp_raw_peer_fragmented_request_and_adjacent_ack() {
    tokio::time::timeout(Duration::from_secs(3), async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut peer = TcpStream::connect(listener.local_addr().unwrap())
            .await
            .unwrap();
        let mut conn = FrameConnection::accept_tcp(&listener).await.unwrap();
        let cfg = LinkConfig::new(2);
        peer.write_all(&REQUEST[..3]).await.unwrap();
        peer.write_all(&[&REQUEST[3..], &[0xe5]].concat())
            .await
            .unwrap();
        let frame = conn.read_frame(&cfg).await.unwrap();
        assert_eq!(conn.last_read_bytes(), REQUEST);
        assert_eq!(conn.read_frame(&cfg).await.unwrap(), Frame::Ack);
        assert_eq!(conn.last_read_bytes(), &[0xe5]);
        assert_eq!(conn.write_frame(&frame, &cfg).await.unwrap(), REQUEST);
        let mut bytes = [0u8; REQUEST.len()];
        peer.read_exact(&mut bytes).await.unwrap();
        assert_eq!(bytes, REQUEST);
    })
    .await
    .unwrap();
}

#[test]
fn rejected_command_preserves_fcb_for_retry() {
    let mut master = MasterLink::new(PARAMS);
    master.reset_link();
    master.handle(&fixed(0));
    master.send_user_data(vec![1]);
    let sent = master.poll();
    master.handle(&fixed(1));
    assert_eq!(master.on_timeout(), Some(sent));
    master.handle(&fixed(0));
    assert_eq!(master.poll(), fixed(0x5b));
}

#[test]
fn delayed_replies_do_not_complete_another_request() {
    let mut master = MasterLink::new(PARAMS);
    let mut slave = SlaveLink::new(PARAMS);
    let reset = master.poll();
    master.handle(&slave.handle(&reset).unwrap());
    let poll = master.poll();
    let first = slave.handle(&poll).unwrap();
    let delayed = slave.handle(&master.on_timeout().unwrap()).unwrap();
    master.handle(&first);
    master.send_user_data(vec![1]);
    let command = master.poll();
    master.handle(&delayed);
    master.handle(&fixed(0x1b));
    assert_eq!(master.state(), LinkState::Available);
    assert_eq!(master.on_timeout(), Some(command));
    master.handle(&Frame::Ack);
    let poll = master.poll();
    master.handle(&fixed(0));
    assert_eq!(master.on_timeout(), Some(poll));
}

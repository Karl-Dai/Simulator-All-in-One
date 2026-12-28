package protocol

import (
	"bytes"
	"encoding/hex"
	"strings"
	"testing"
	"time"
)

func mustHex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func checkWire(t *testing.T, f Frame, expected string) {
	t.Helper()
	wire, err := f.Encode()
	if err != nil || !bytes.Equal(wire, mustHex(t, expected)) {
		t.Fatalf("encoded %x, want %s, err %v", wire, expected, err)
	}
}

func TestSerialVectors(t *testing.T) {
	if got := crc16([]byte("123456789")); got != 0x4b37 {
		t.Fatalf("CRC=%04x", got)
	}
	v, err := Query(2, 1, []byte{0x2c})
	if err != nil {
		t.Fatal(err)
	}
	checkWire(t, v, "7e000202010100012c3d017e")
	checkWire(t, Answer(v, []Device{{Version: 1}}), "7e010103020100032c010066817e")
	e, err := Query(2, 2, []byte{0x29, 0, 0, 0})
	if err != nil {
		t.Fatal(err)
	}
	checkWire(t, e, "7e00020201020004290000006f907e")
	checkWire(t, Status(e, 9), "7e010103020200020f09f0917e")
}

func TestDecoder(t *testing.T) {
	// Delimiters in the payload and CRC must not split either frame.
	a := mustHex(t, "7e0101030203000425027e0045167e")
	b := mustHex(t, "7e0101030203000322a1007ea07e")
	wire := bytes.Join([][]byte{{0x12, 0x00, 0x7e}, a, b}, nil)
	for split := 0; split <= len(wire); split++ {
		var d Decoder
		got := append(d.Feed(wire[:split]), d.Feed(wire[split:])...)
		if len(got) != 2 || got[0].Err != nil || got[1].Err != nil ||
			!bytes.Equal(got[0].Raw, a) || !bytes.Equal(got[1].Raw, b) ||
			!bytes.Equal(got[0].Frame.Data, []byte{0x25, 2, 126, 0}) {
			t.Fatalf("split %d: %+v", split, got)
		}
	}
}

func TestDecoderRecovers(t *testing.T) {
	req, _ := Query(8, 1, []byte{0x21})
	good, _ := req.Encode()
	bad := mustHex(t, "7e000202010100012c3d017e")
	for i := range bad {
		raw := bytes.Clone(bad)
		raw[i] ^= 0x80
		if _, err := Decode(raw); err == nil {
			t.Fatalf("corruption at %d accepted", i)
		}
		for _, prefix := range [][]byte{raw, bad[:i]} {
			var d Decoder
			got := d.Feed(bytes.Join([][]byte{prefix, good}, nil))
			if len(got) == 0 || !bytes.Equal(got[len(got)-1].Raw, good) || got[len(got)-1].Err != nil {
				t.Fatalf("failed to recover from %x: %+v", prefix, got)
			}
			if len(prefix) == len(bad) && i == 9 && (len(got) != 2 || got[0].Err == nil || !strings.Contains(got[0].Err.Error(), "CRC")) {
				t.Fatal("missing CRC error")
			}
		}
	}
}

func TestFrameBounds(t *testing.T) {
	f := Frame{FT: 1, DA: 63, PA: 3, SA: 63, MN: 63, TN: 127, Data: make([]byte, 8)}
	if _, err := f.Encode(); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Frame){
		func(f *Frame) { f.FT = 2 }, func(f *Frame) { f.DA = 64 }, func(f *Frame) { f.SA = 0 },
		func(f *Frame) { f.PA = 4 }, func(f *Frame) { f.MN = 0 }, func(f *Frame) { f.MN = 64 },
		func(f *Frame) { f.TN = 128 }, func(f *Frame) { f.Data = nil }, func(f *Frame) { f.Data = make([]byte, 9) },
	} {
		invalid := f
		change(&invalid)
		if _, err := invalid.Encode(); err == nil {
			t.Fatalf("accepted %+v", invalid)
		}
	}
}

func TestDeviceHierarchy(t *testing.T) {
	devices := []Device{
		{Controller: 1, Unit: 2, Device: 3, Channel: 4, Status: 8, ID: [7]byte{1, 2, 3, 4, 5, 6, 7}, ParamType: 2, Value: 0xfffe, Version: 0x102},
		{Controller: 1, Unit: 2, Device: 3, Channel: 5, Status: 1},
		{Controller: 1, Unit: 3, Device: 4, Channel: 1, Status: 128},
		{Controller: 2, Unit: 2, Device: 3, Channel: 4, Status: 256},
	}
	for _, tc := range []struct{ query, answer, summary string }{
		{"21", "21", "FC=21"},
		{"22", "228901", "status=0x0189"},
		{"2201", "228900", "status=0x0089"},
		{"22010203", "220900", "status=0x0009"},
		{"23", "230200", "count=2"},
		{"2301", "230200", "count=2"},
		{"230102", "230100", "count=1"},
		{"23010203", "230200", "count=2"},
		{"23010204", "0f06", "code=6"},
		{"24010203", "2401020304050607", "ID=01020304050607"},
		{"2501020304", "2502feff", "type=2 raw=-2"},
		{"2501020301", "0f06", "code=6"},
		{"2b00", "2b", "FC=2B"},
		{"2c", "2c0201", "version=0x0102"},
	} {
		req, err := Query(2, 1, mustHex(t, tc.query))
		if err != nil {
			t.Fatal(err)
		}
		got := Answer(req, devices)
		if !ValidReply(req, got) || !bytes.Equal(got.Data, mustHex(t, tc.answer)) || !strings.Contains(got.Summary(), tc.summary) {
			t.Errorf("query %s got %s (%x)", tc.query, got.Summary(), got.Data)
		}
	}
}

func TestRejectMalformedQueriesAndReplies(t *testing.T) {
	for _, data := range []string{"", "2101", "2201020304", "25010203", "2900", "2a00000019021d", "2b", "2c00", "7f"} {
		if _, err := Query(2, 1, mustHex(t, data)); err == nil {
			t.Errorf("accepted %s", data)
		}
	}
	q, _ := Query(2, 1, []byte{0x2c})
	for _, change := range []func(*Frame){
		func(f *Frame) { f.FT = 0 }, func(f *Frame) { f.SA = 3 }, func(f *Frame) { f.DA = 3 },
		func(f *Frame) { f.PA = 0 }, func(f *Frame) { f.MN = 4 }, func(f *Frame) { f.TN = 1 },
		func(f *Frame) { f.Data[0] = 0x22 }, func(f *Frame) { f.Data = []byte{0x2c} },
		func(f *Frame) { f.Data = []byte{0x0f, 11} },
	} {
		reply := Reply(q, []byte{0x2c, 1, 0})
		change(&reply)
		if ValidReply(q, reply) {
			t.Fatalf("accepted %+v", reply)
		}
	}
}

func TestGroupedEvent(t *testing.T) {
	e := Event{Controller: 1, Unit: 2, Device: 3, Channel: 4, Type: 23, Code: 3, Status: 9, Time: time.Date(2024, 12, 31, 23, 59, 58, 0, time.Local)}
	for _, fc := range []byte{0x11, 0x12, 0x13, 0x29, 0x2a} {
		frames, err := EventFrames(2, 4, fc, e)
		if err != nil {
			t.Fatal(err)
		}
		got, err := DecodeEvent(frames)
		if err != nil || got != e {
			t.Fatalf("fc=%x: %+v, %v", fc, got, err)
		}
		ack := EventAck(frames[0], e.Code)
		if fc == 0x11 {
			checkWire(t, frames[0], "7e000101020401081101020304170003a3157e")
			checkWire(t, frames[1], "7e00010102040208000900180c1f173bf27a7e")
			checkWire(t, frames[2], "7e000101020403013a3b307e")
			checkWire(t, frames[3], "7e000101020400020f0096c77e")
		}
		if fc >= 0x29 || fc == 0x11 {
			checkWire(t, ack, "7e01020101040001113de37e")
		}
		if fc < 0x29 && !ValidReply(frames[0], ack) {
			t.Fatalf("invalid ack %+v", ack)
		}
	}
}

func TestEventFiltersAndInvalidGroups(t *testing.T) {
	e := Event{Controller: 1, Code: 0x0102, Time: time.Date(2024, 2, 29, 10, 20, 30, 0, time.Local)}
	for data, want := range map[string]bool{
		"29000000": true, "29010201": true, "29020201": false, "29010200": false,
		"2a00000018021d": true, "2a010201180301": false,
	} {
		q, err := Query(2, 1, mustHex(t, data))
		if err != nil || e.Matches(q) != want {
			t.Errorf("query %s: err=%v", data, err)
		}
	}
	for _, change := range []func([]Frame){
		func(g []Frame) { g[0].Data[0] = 0x14 }, func(g []Frame) { g[1].TN++ },
		func(g []Frame) { g[1].Data[4] = 13 }, func(g []Frame) { g[2].Data[0] = 60 },
		func(g []Frame) { g[2].MN++ }, func(g []Frame) { g[3].Data[1] = 9 },
	} {
		group, _ := EventFrames(2, 1, 0x29, e)
		change(group)
		if _, err := DecodeEvent(group); err == nil {
			t.Fatalf("accepted %+v", group)
		}
	}
	for code, want := range map[uint16]byte{3: 0x11, 40: 0x11, 41: 0x12, 43: 0x12, 44: 0x11, 80: 0x12, 85: 0x11, 122: 0x11, 256: 0x12} {
		if EventFunction(code) != want {
			t.Errorf("wrong priority for code %d", code)
		}
	}
}

func TestDeviceErrorResponses(t *testing.T) {
	for data, code := range map[string]byte{"": 7, "2c": 6, "2501": 7, "7f": 5} {
		req := Frame{DA: 2, SA: 1, MN: 1, PA: 2, Data: mustHex(t, data)}
		reply := Answer(req, nil)
		if !bytes.Equal(reply.Data, []byte{0x0f, code}) {
			t.Errorf("query %s expected status %d, got %x", data, code, reply.Data)
		}
	}
}

func TestRejectInvalidEvents(t *testing.T) {
	e := Event{Time: time.Date(2024, 3, 1, 0, 0, 0, 0, time.Local)}
	if e.Matches(Frame{}) {
		t.Fatal("matched empty request")
	}
	if _, err := DecodeEvent(nil); err == nil {
		t.Fatal("accepted empty group")
	}
	if _, err := EventFrames(1, 1, 0x11, e); err == nil {
		t.Fatal("accepted invalid address")
	}
	e.Time = e.Time.AddDate(-25, 0, 0)
	if _, err := EventFrames(2, 1, 0x11, e); err == nil {
		t.Fatal("accepted out-of-range event year")
	}
}

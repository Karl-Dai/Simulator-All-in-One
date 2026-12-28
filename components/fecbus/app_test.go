package fecbus

import (
	"bytes"
	"encoding/hex"
	"io"
	"net"
	"os"
	"strings"
	"testing"
	"time"
)

func testApp(t *testing.T, root, role string) *App {
	t.Helper()
	a, err := newApp(root, role)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Stop(); a.store.Close() })
	return a
}

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func await(t *testing.T, a *App, ok func(Snapshot) bool) Snapshot {
	t.Helper()
	until := time.Now().Add(6 * time.Second)
	for {
		s := a.Snapshot()
		if ok(s) {
			return s
		}
		if time.Now().After(until) {
			t.Fatalf("timeout: %+v", s)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func contains(s Snapshot, dir, text string) bool {
	for _, entry := range s.Logs {
		if entry.Dir == dir && strings.Contains(entry.Summary, text) {
			return true
		}
	}
	return false
}

func localPort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	check(t, err)
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

func query(t *testing.T, a *App, data []byte, want string) Snapshot {
	t.Helper()
	a.ClearLog()
	check(t, a.Query(data))
	s := await(t, a, func(s Snapshot) bool { return !s.Busy })
	if s.Errors != 0 || !contains(s, "RX", want) {
		t.Fatalf("query %X: %+v", data, s)
	}
	return s
}

func TestPair(t *testing.T) {
	root := t.TempDir()
	m, d := testApp(t, root, "master"), testApp(t, root, "slave")
	p := d.Settings().Points[0]
	p.Value = -135
	q := p
	q.Device = 2
	check(t, d.SetPoints([]Point{p, q}))
	_, err := d.Trigger(0, 3, false)
	check(t, err)
	_, err = d.Trigger(1, 80, false)
	check(t, err)
	c := m.Settings().Config
	c.Port = localPort(t)
	c.Address = 63
	check(t, d.Start(c))
	check(t, m.Start(c))
	s := await(t, m, func(s Snapshot) bool { return !s.Busy })
	if s.Errors != 0 || s.RX != 10 || s.TX != 4 || !contains(s, "INFO", "Event 3 · 1/1/1/1") || !contains(s, "INFO", "Event 80 · 1/1/2/1") || !contains(s, "INFO", "Events complete") {
		t.Fatalf("handshake: %+v", s)
	}
	query(t, m, []byte{0x21}, "FC=21")
	query(t, m, []byte{0x22}, "status=0x0089")
	query(t, m, []byte{0x23, 1, 1}, "count=2")
	query(t, m, []byte{0x24}, "ID=5341494F303031")
	query(t, m, []byte{0x25, 1, 1, 1, 1}, "raw=-135")
	m.ClearLog()
	_, err = d.Trigger(0, 10, true)
	check(t, err)
	await(t, d, func(s Snapshot) bool { return !s.Busy })
	if !contains(m.Snapshot(), "INFO", "Event 10 ·") {
		t.Fatal(m.Snapshot())
	}
	query(t, m, []byte{0x22, 1, 1, 1}, "status=0x0001")
	if s = query(t, m, []byte{0x29, 0, 3, 0}, "code=9"); s.RX != 1 {
		t.Fatal(s)
	}
	if s = query(t, m, []byte{0x2a, 0, 0, 0, 0, 1, 1}, "code=9"); s.RX != 13 {
		t.Fatal(s)
	}
	query(t, m, []byte{0x2b, 0}, "FC=2B")
	for i := 0; i < 65; i++ {
		query(t, m, []byte{0x2c}, "version=0x0100")
	}
	m.Stop()
	await(t, d, func(s Snapshot) bool { return s.Running && !s.Connected })
	m.ClearLog()
	check(t, m.Start(c))
	s = await(t, m, func(s Snapshot) bool { return !s.Busy })
	if !contains(s, "INFO", "Event 80 ·") || s.Errors != 0 {
		t.Fatal(s)
	}
	m.Stop()
	d.Stop()
	restored := testApp(t, root, "slave")
	if cfg := restored.Settings(); cfg.Config != c || len(cfg.Points) != 2 || cfg.Points[0] != p || restored.Snapshot().Running {
		t.Fatal(cfg)
	}
}

func TestIndependentTCPPeer(t *testing.T) {
	d := testApp(t, t.TempDir(), "slave")
	c := d.Settings().Config
	c.Port = localPort(t)
	check(t, d.Start(c))
	conn, err := net.Dial("tcp", d.Snapshot().Peer)
	check(t, err)
	defer conn.Close()
	check(t, conn.SetDeadline(time.Now().Add(3*time.Second)))
	// Independent vectors for version, current events and CRC corruption.
	part1, _ := hex.DecodeString("7e000202010100012c3d007e7e00020201")
	part2, _ := hex.DecodeString("0100012c3d017e7e00020201020004290000006f907e")
	want, _ := hex.DecodeString("7e010103020100032c0001a6d17e7e010103020200020f09f0917e")
	_, err = conn.Write(part1)
	check(t, err)
	_, err = conn.Write(part2)
	check(t, err)
	got := make([]byte, len(want))
	_, err = io.ReadFull(conn, got)
	check(t, err)
	if !bytes.Equal(got, want) || d.Snapshot().Errors != 1 {
		t.Fatalf("%x %+v", got, d.Snapshot())
	}
}

func TestTimeoutRetries(t *testing.T) {
	t.Parallel()
	m := testApp(t, t.TempDir(), "master")
	l, err := net.Listen("tcp", "127.0.0.1:0")
	check(t, err)
	defer l.Close()
	c := m.Settings().Config
	c.Port = l.Addr().(*net.TCPAddr).Port
	check(t, m.Start(c))
	peer, err := l.Accept()
	check(t, err)
	defer peer.Close()
	wrong, _ := hex.DecodeString("7e010103020200020f09f0917e")
	_, err = peer.Write(wrong) // mismatched MN must not finish the transaction
	check(t, err)
	s := await(t, m, func(s Snapshot) bool { return !s.Busy })
	if s.Errors != 1 || s.TX != 4 || s.RX != 1 || !contains(s, "ERR", "Timeout") {
		t.Fatal(s)
	}
	got := make([]byte, 48)
	check(t, peer.SetReadDeadline(time.Now().Add(time.Second)))
	_, err = io.ReadFull(peer, got)
	check(t, err)
	version, _ := hex.DecodeString("7e000202010100012c3d017e")
	if !bytes.Equal(got, bytes.Repeat(version, 4)) {
		t.Fatalf("%x", got)
	}
}

func TestValidation(t *testing.T) {
	d := testApp(t, t.TempDir(), "slave")
	p := d.Settings().Points[0]
	if d.SetPoints([]Point{p, p}) == nil {
		t.Fatal("duplicate accepted")
	}
	p.Value = 32768
	if d.SetPoints([]Point{p}) == nil {
		t.Fatal("overflow accepted")
	}
	p.ParamType = 5
	p.Value = -1
	if d.SetPoints([]Point{p}) == nil {
		t.Fatal("unsigned negative accepted")
	}
	if _, err := d.Trigger(0, 3, true); err == nil || d.Settings().Points[0].Status != 1 {
		t.Fatal("offline notification")
	}
	for _, c := range []Config{{Transport: "serial", Address: 2}, {Transport: "tcp", Host: "", Port: 1, Address: 2}, {Transport: "tcp", Host: "localhost", Port: 1, Address: 1}} {
		if d.Start(c) == nil {
			t.Fatal(c)
		}
	}
}

// Set both paths to an isolated pair of bridged PTYs or null-modem ports.
func TestSerialPair(t *testing.T) {
	mPath, dPath := os.Getenv("FECBUS_TEST_MASTER"), os.Getenv("FECBUS_TEST_SLAVE")
	if mPath == "" || dPath == "" {
		t.Skip("no serial pair configured")
	}
	root := t.TempDir()
	m, d := testApp(t, root, "master"), testApp(t, root, "slave")
	c := m.Settings().Config
	c.Transport = "serial"
	c.Serial = dPath
	check(t, d.Start(c))
	c.Serial = mPath
	check(t, m.Start(c))
	s := await(t, m, func(s Snapshot) bool { return !s.Busy })
	if s.RX != 2 || s.TX != 2 || s.Errors != 0 {
		t.Fatal(s)
	}
	query(t, m, []byte{0x25, 1, 1, 1, 1}, "raw=250")
	_, err := d.Trigger(0, 3, false)
	check(t, err)
	s = query(t, m, []byte{0x29, 0, 0, 0}, "code=9")
	if !contains(s, "INFO", "Event 3 ·") {
		t.Fatal(s)
	}
}

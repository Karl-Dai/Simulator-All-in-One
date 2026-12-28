package fecbus

import (
	"bytes"
	"testing"
	"testing/synctest"
	"time"

	"github.com/Karl-Dai/Simulator-All-in-One/components/fecbus/protocol"
)

// Capture the actual wire frames so a test can delay, drop or replay a group
// while synctest controls both stations' retry clocks.
type eventWire struct {
	bytes.Buffer
	station *App
}

func eventStation(role string) (*App, *eventWire) {
	a := &App{settings: Settings{Role: role, Config: Config{Address: 2}}}
	w := &eventWire{station: a}
	a.link = &link{port: w}
	return a, w
}

func deliverTo(a *App, f protocol.Frame) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.settings.Role == "master" {
		a.receiveMaster(f)
	} else {
		a.receiveSlave(f)
	}
}

func (w *eventWire) Close() error { return nil }

func (w *eventWire) take(t *testing.T, count int) []protocol.Frame {
	t.Helper()
	w.station.mu.Lock()
	defer w.station.mu.Unlock()
	var decoder protocol.Decoder
	var frames []protocol.Frame
	for _, p := range decoder.Feed(w.Bytes()) {
		check(t, p.Err)
		frames = append(frames, p.Frame)
	}
	w.Reset()
	if len(frames) != count {
		t.Fatalf("expected %d wire frames, got %+v", count, frames)
	}
	return frames
}

func TestQueryEventAckDoesNotAdvanceLostRecord(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		m, mw := eventStation("master")
		d, dw := eventStation("slave")
		p := protocol.Event{Controller: 1, Unit: 1, Device: 1, Channel: 1, Type: 30, Code: 3, Status: 9, Time: time.Now().UTC()}
		q := p
		q.Device = 2
		d.current = []protocol.Event{p, q}
		check(t, m.Query([]byte{0x29, 0, 0, 0}))
		deliverTo(d, mw.take(t, 1)[0])
		// Lose the first response. Both ends time out together. The query
		// retry must not elicit a second copy of the slave's own retry.
		dw.take(t, 4)
		time.Sleep(time.Second)
		synctest.Wait()
		deliverTo(d, mw.take(t, 1)[0])
		for _, f := range dw.take(t, 4) {
			deliverTo(m, f)
		}
		first := mw.take(t, 1)[0]

		// The same MN and event class give both records identical ACKs.
		// Delay ACK 1, then lose all of record 2.
		time.Sleep(300 * time.Millisecond)
		deliverTo(d, first)
		dw.take(t, 4)
		time.Sleep(800 * time.Millisecond)
		synctest.Wait()
		mw.take(t, 0)
		time.Sleep(300 * time.Millisecond)
		synctest.Wait()
		for _, f := range dw.take(t, 4) {
			deliverTo(m, f)
		}
		deliverTo(d, mw.take(t, 1)[0])
		end := dw.take(t, 1)[0]
		if !bytes.Equal(end.Data, []byte{0x0f, 9}) || !contains(m.Snapshot(), "INFO", "Event 3 · 1/1/2/1") {
			t.Fatal(m.Snapshot())
		}

		// Lose the end marker too. Never manufacture completion or re-ACK.
		time.Sleep(5 * time.Second)
		synctest.Wait()
		mw.take(t, 0)
		if s := m.Snapshot(); s.Busy || s.Errors != 1 || !contains(s, "ERR", "Timeout") || contains(s, "INFO", "Events complete") {
			t.Fatal(s)
		}
	})
}

func TestNotificationRetriesAreAcknowledgedOncePerDelivery(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		m, wire := eventStation("master")
		event := protocol.Event{Controller: 1, Unit: 1, Device: 1, Channel: 1, Type: 30, Code: 3, Status: 9, Time: time.Now().UTC()}
		deliver := func(mn, fc byte, want int) {
			t.Helper()
			frames, err := protocol.EventFrames(2, mn, fc, event)
			check(t, err)
			for _, f := range frames {
				deliverTo(m, f)
			}
			if ack := wire.take(t, 1)[0]; ack.MN != mn || !bytes.Equal(ack.Data, []byte{fc}) {
				t.Fatal(ack)
			}
			n := 0
			for _, e := range m.Snapshot().Logs {
				if e.EventCode != 0 {
					n++
				}
			}
			if n != want {
				t.Fatalf("got %d events, expected %d", n, want)
			}
		}
		deliver(1, 0x11, 1)
		for range 3 {
			time.Sleep(time.Second)
			deliver(1, 0x11, 1)
		}
		time.Sleep(2 * time.Second)
		deliver(1, 0x11, 2) // beyond retry window
		deliver(2, 0x11, 3)
		event.Device = 2
		deliver(2, 0x11, 4)
		deliver(2, 0x13, 5)
		m.link = &link{port: wire}
		deliver(2, 0x13, 6) // new connection
	})
}

func TestNotificationStatusEndsRetries(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(24 * time.Hour) // synctest starts at 2000-01-01 UTC; allow for local time zones
		d, wire := eventStation("slave")
		d.settings.Points = []Point{{Controller: 1, Unit: 1, Device: 1, Channel: 1, Type: 30}}
		for _, code := range []byte{5, 10} {
			d.ClearLog()
			_, err := d.Trigger(0, 3, true)
			check(t, err)
			first := wire.take(t, 4)[0]
			status := protocol.Status(first, code)
			wrong := status
			wrong.MN++
			deliverTo(d, wrong)
			if !d.Snapshot().Busy {
				t.Fatal("accepted unrelated status")
			}
			deliverTo(d, status)
			if s := d.Snapshot(); s.Busy || (code == 5 && !contains(s, "ERR", "status 5")) || (code == 10 && s.Errors != 0) {
				t.Fatal(s)
			}
			time.Sleep(5 * time.Second)
			synctest.Wait()
			wire.take(t, 0)
		}
	})
}

package fecbus

import (
	"bytes"
	"errors"
	"fmt"
	"time"

	"github.com/Karl-Dai/Simulator-All-in-One/components/fecbus/protocol"
)

const (
	responseTimeout = time.Second
	maxRetries      = 3
	retryWindow     = (maxRetries + 1) * responseTimeout
)

// A half-duplex link has at most one outgoing request or unacknowledged
// event record. Event queries keep the original MN until the 0F 09 reply.
type transaction struct {
	request   protocol.Frame
	frames    []protocol.Frame
	handshake bool
	ack       protocol.Frame
	remaining []protocol.Event
	timer     *time.Timer
	retries   int
}

func (a *App) finish() {
	if t := a.link.pending; t != nil {
		if t.timer != nil {
			t.timer.Stop()
		}
		a.link.pending = nil
		a.link.group[1] = nil
	}
}

func (a *App) transmit(t *transaction) error {
	if err := a.send(t.frames...); err != nil {
		return err
	}
	a.awaitReply(t, responseTimeout)
	return nil
}

func (a *App) awaitReply(t *transaction, timeout time.Duration) {
	a.link.pending = t
	// A stopped timer can already be queued. Compare the specific timer
	// before touching a new query or a replacement connection.
	var timer *time.Timer
	timer = time.AfterFunc(timeout, func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		if a.link == nil || a.link.pending != t || t.timer != timer {
			return
		}
		if len(t.frames) == 0 || t.retries == maxRetries {
			a.log("ERR", fmt.Sprintf("Timeout · MN=%d", t.request.MN), nil)
			a.finish()
			return
		}
		t.retries++
		a.log("INFO", fmt.Sprintf("Retry %d/%d · MN=%d", t.retries, maxRetries, t.request.MN), nil)
		a.transmit(t)
	})
	t.timer = timer
}

func eventQuery(f protocol.Frame) bool {
	return f.Data[0] == 0x29 || f.Data[0] == 0x2a
}

func (a *App) Query(data []byte) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.settings.Role != "master" || a.link == nil {
		return errors.New("controller not connected")
	}
	return a.query(data, false)
}

func (a *App) query(data []byte, handshake bool) error {
	l := a.link
	req, err := protocol.Query(a.settings.Config.Address, l.mn%63+1, bytes.Clone(data))
	if err != nil {
		return err
	}
	if l.pending != nil {
		if req.Data[0] != 0x2b || !eventQuery(l.pending.request) {
			return errors.New("request pending")
		}
		a.finish()
	}
	l.mn = req.MN
	return a.transmit(&transaction{request: req, frames: []protocol.Frame{req}, handshake: handshake})
}

func (a *App) receiveMaster(f protocol.Frame) {
	if f.DA != 1 || f.SA != a.settings.Config.Address {
		return
	}
	t := a.link.pending
	if f.FT == 1 && (t == nil || f.MN != t.request.MN) {
		return
	}
	if f.TN != 0 || bytes.Equal(f.Data, []byte{0x0f, 0}) {
		if f.FT == 1 && !eventQuery(t.request) {
			return
		}
		a.collectEvent(f)
		return
	}
	if f.FT == 0 {
		if bytes.Equal(f.Data, []byte{0x14}) {
			a.send(protocol.Status(f, 10))
		}
		return
	}
	if !protocol.ValidReply(t.request, f) {
		return
	}
	if f.Data[0] == 0x0f {
		if f.Data[1] == 9 && eventQuery(t.request) {
			a.log("INFO", "Events complete", nil)
		} else {
			a.log("ERR", fmt.Sprintf("FECbus status %d · MN=%d", f.Data[1], f.MN), nil)
		}
		a.finish()
		return
	}
	a.finish()
	if t.handshake {
		a.query([]byte{0x29, 0, 0, 0}, false)
	}
}

func (a *App) collectEvent(f protocol.Frame) {
	l := a.link
	g := l.group[f.FT]
	if f.TN == 1 {
		g = nil
	}
	if len(g) >= 4 || f.TN != [4]byte{1, 2, 3, 0}[len(g)] {
		l.group[f.FT] = nil
		a.log("ERR", "Out-of-order event group", nil)
		return
	}
	g = append(g, f)
	l.group[f.FT] = g
	if len(g) < 4 {
		return
	}
	l.group[f.FT] = nil
	e, err := protocol.DecodeEvent(g)
	if err != nil {
		a.log("ERR", err.Error(), nil)
		return
	}
	if f.FT == 1 {
		t := l.pending
		if g[0].Data[0] != t.request.Data[0] || !e.Matches(t.request) {
			a.log("ERR", "Event does not match query", nil)
			return
		}
		// Successive records can have identical ACKs (same MN and event class).
		// Only ACK an actual delivery. The slave retries an unconfirmed record.
		a.finish()
		if a.send(protocol.EventAck(g[0], e.Code)) == nil {
			a.awaitReply(&transaction{request: t.request}, retryWindow)
		}
	} else {
		a.send(protocol.EventAck(g[0], e.Code))
		// Re-ACK a retry without reporting another alarm. Restrict the cache
		// to this link's most recent notification and its original retry window.
		last := l.lastNotification
		fc := g[0].Data[0]
		if last.mn == f.MN && last.fc == fc && last.event == e && time.Since(last.at) < retryWindow {
			return
		}
		l.lastNotification = notification{mn: f.MN, fc: fc, event: e, at: time.Now()}
	}
	a.logEvent(e)
}

func (a *App) receiveSlave(f protocol.Frame) {
	if f.SA != 1 || f.DA != a.settings.Config.Address || f.TN != 0 {
		return
	}
	t := a.link.pending
	if f.FT == 1 {
		if t == nil || t.ack.MN != f.MN {
			return
		}
		if f.Data[0] == 0x0f {
			// Table C.6 also allows status replies. Rejects are terminal;
			// processing (08) and unrelated markers do not confirm delivery.
			if f.PA != 3 || len(f.Data) != 2 {
				return
			}
			code := f.Data[1]
			if code >= 1 && code <= 7 {
				a.log("ERR", fmt.Sprintf("FECbus status %d · MN=%d", code, f.MN), nil)
				a.finish()
				return
			}
			if code != 10 {
				return
			}
		} else if t.ack.PA != f.PA || !bytes.Equal(t.ack.Data, f.Data) {
			return
		}
		a.finish()
		if eventQuery(t.request) {
			a.sendEvent(t.request, t.remaining)
		}
		return
	}
	if f.Data[0] == 0x2b && protocol.ValidQuery(f) {
		if t != nil && eventQuery(t.request) {
			a.finish()
		}
	} else if t != nil && eventQuery(f) {
		// The pending record has its own retry timer. Sending it again on
		// a simultaneous query retry would solicit two indistinguishable ACKs.
		if f.MN != t.request.MN || !bytes.Equal(f.Data, t.request.Data) {
			a.send(protocol.Status(f, 4))
		}
		return
	}
	if !eventQuery(f) {
		a.send(protocol.Answer(f, a.devices()))
		return
	}
	if !protocol.ValidQuery(f) {
		a.send(protocol.Status(f, 7))
		return
	}
	events := a.current
	if f.Data[0] == 0x2a {
		events = a.history
	}
	var selected []protocol.Event
	for _, e := range events {
		if e.Matches(f) {
			selected = append(selected, e)
		}
	}
	a.sendEvent(f, selected)
}

func (a *App) sendEvent(req protocol.Frame, events []protocol.Event) {
	if len(events) == 0 {
		a.send(protocol.Status(req, 9))
		return
	}
	frames, err := protocol.EventFrames(req.DA, req.MN, req.Data[0], events[0])
	if err != nil {
		a.log("ERR", err.Error(), nil)
		return
	}
	a.transmit(&transaction{request: req, frames: frames, ack: protocol.EventAck(frames[0], events[0].Code), remaining: events[1:]})
}

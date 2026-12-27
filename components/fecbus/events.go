package fecbus

import (
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/Karl-Dai/Simulator-All-in-One/components/fecbus/protocol"
)

// Tables C.17–C.18. The two codes set/clear the same condition.
var conditions = []struct{ on, off, mask uint16 }{
	{3, 10, 1 << 3}, {80, 100, 1 << 7}, {72, 73, 1 << 8},
}

func (p Point) event(code uint16) protocol.Event {
	return protocol.Event{Controller: p.Controller, Unit: p.Unit, Device: p.Device, Channel: p.Channel,
		Type: p.Type, Code: code, Status: p.Status, Time: time.Now()}
}

func (a *App) logEvent(e protocol.Event) {
	summary := fmt.Sprintf("Event %d · %d/%d/%d/%d · type=%d status=0x%04X · %s", e.Code, e.Controller, e.Unit, e.Device, e.Channel, e.Type, e.Status, e.Time.Format("2006-01-02 15:04:05"))
	entry := a.log("INFO", summary, nil)
	entry.EventCode = e.Code
	entry.Status = &e.Status
}

// Preserve timestamps across edits to unrelated points. Active events follow
// the live status bits. History is an independent, bounded session log.
func (a *App) syncEvents() {
	type key struct {
		path [4]byte
		code uint16
	}
	old := make(map[key]time.Time, len(a.current))
	for _, e := range a.current {
		old[key{[4]byte{e.Controller, e.Unit, e.Device, e.Channel}, e.Code}] = e.Time
	}
	a.current = nil
	for _, p := range a.settings.Points {
		for _, c := range conditions {
			if p.Status&c.mask == 0 {
				continue
			}
			e := p.event(c.on)
			if t, ok := old[key{p.path(), c.on}]; ok {
				e.Time = t
			}
			a.current = append(a.current, e)
		}
	}
}

func (a *App) Trigger(index int, code uint16, notify bool) ([]Point, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.settings.Role != "slave" || index < 0 || index >= len(a.settings.Points) {
		return nil, errors.New("invalid device point")
	}
	if notify && (a.link == nil || a.link.pending != nil) {
		return nil, errors.New("device disconnected or busy")
	}
	p := a.settings.Points[index]
	for _, c := range conditions {
		switch code {
		case c.on:
			p.Status |= c.mask
		case c.off:
			p.Status &^= c.mask
		default:
			continue
		}
		e := p.event(code)
		if notify {
			l := a.link
			l.mn = l.mn%63 + 1
			frames, err := protocol.EventFrames(a.settings.Config.Address, l.mn, protocol.EventFunction(code), e)
			if err != nil {
				return nil, err
			}
			if err = a.transmit(&transaction{request: frames[0], frames: frames, ack: protocol.EventAck(frames[0], code)}); err != nil {
				return nil, err
			}
		}
		a.settings.Points[index] = p
		a.syncEvents()
		a.history = append(a.history, e)
		if len(a.history) > 1024 {
			a.history = a.history[1:]
		}
		a.logEvent(e)
		return slices.Clone(a.settings.Points), nil
	}
	return nil, errors.New("unsupported event code")
}

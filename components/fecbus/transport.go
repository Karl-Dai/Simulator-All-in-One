package fecbus

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"time"

	"github.com/Karl-Dai/Simulator-All-in-One/components/fecbus/protocol"
	"go.bug.st/serial"
)

type notification struct {
	mn, fc byte
	event  protocol.Event
	at     time.Time
}

type link struct {
	port             io.ReadWriteCloser
	mn               byte
	pending          *transaction
	lastNotification notification
	// Requests (unsolicited notifications) and replies have independent MN spaces.
	group [2][]protocol.Frame
}

func (a *App) Start(c Config) error {
	if err := c.validate(); err != nil {
		return err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.link != nil || a.listener != nil {
		return errors.New("already running")
	}
	var port io.ReadWriteCloser
	var listener net.Listener
	var err error
	endpoint := net.JoinHostPort(c.Host, strconv.Itoa(c.Port))
	switch {
	case c.Transport == "serial":
		endpoint = c.Serial
		port, err = serial.Open(endpoint, &serial.Mode{BaudRate: c.Baud, DataBits: 8, Parity: serial.NoParity, StopBits: serial.OneStopBit})
	case a.settings.Role == "slave":
		listener, err = net.Listen("tcp", endpoint)
	default:
		port, err = net.DialTimeout("tcp", endpoint, 3*time.Second)
	}
	if err != nil {
		return err
	}
	if c != a.settings.Config {
		if err = a.store.Save("connection", c); err != nil {
			if listener != nil {
				listener.Close()
			} else {
				port.Close()
			}
			return err
		}
		a.settings.Config = c
	}
	if listener != nil {
		a.listener = listener
		a.state.Peer = listener.Addr().String()
		a.log("INFO", "Listening · "+a.state.Peer, nil)
		go a.accept(listener)
		return nil
	}
	return a.attach(port, endpoint)
}

func (a *App) accept(l net.Listener) {
	for {
		c, err := l.Accept()
		a.mu.Lock()
		if l != a.listener {
			a.mu.Unlock()
			if c != nil {
				c.Close()
			}
			return
		}
		if err != nil {
			a.log("ERR", err.Error(), nil)
			l.Close()
			a.listener = nil
			a.mu.Unlock()
			return
		}
		if a.link != nil {
			c.Close()
			a.log("INFO", "Client rejected · device already connected", nil)
		} else {
			a.attach(c, c.RemoteAddr().String())
		}
		a.mu.Unlock()
	}
}

func (a *App) attach(port io.ReadWriteCloser, peer string) error {
	a.link = &link{port: port}
	a.state.Peer = peer
	a.log("INFO", "Connected · "+peer, nil)
	go a.read(a.link)
	if a.settings.Role == "master" {
		// C.6.2.2: check the version first, then read all current events.
		return a.query([]byte{0x2c}, true)
	}
	return nil
}

func (a *App) read(l *link) {
	var decoder protocol.Decoder
	buf := make([]byte, 512)
	for {
		n, err := l.port.Read(buf)
		for _, p := range decoder.Feed(buf[:n]) {
			a.mu.Lock()
			if a.link != l {
				a.mu.Unlock()
				return
			}
			if p.Err != nil {
				a.log("ERR", p.Err.Error(), p.Raw)
			} else {
				a.logFrame("RX", p.Frame, p.Raw)
				if a.settings.Role == "master" {
					a.receiveMaster(p.Frame)
				} else {
					a.receiveSlave(p.Frame)
				}
			}
			a.mu.Unlock()
		}
		if err != nil {
			a.mu.Lock()
			if a.link == l {
				if !errors.Is(err, io.EOF) {
					a.log("ERR", err.Error(), nil)
				}
				a.detach()
			}
			a.mu.Unlock()
			return
		}
	}
}

func (a *App) detach() {
	a.finish()
	a.link.port.Close()
	a.link = nil
	a.state.Peer = ""
	if a.listener != nil {
		a.state.Peer = a.listener.Addr().String()
	}
	a.log("INFO", "Disconnected", nil)
}

func (a *App) Stop() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.listener != nil {
		a.listener.Close()
		a.listener = nil
		a.state.Peer = ""
		a.log("INFO", "Listener stopped", nil)
	}
	if a.link != nil {
		a.detach()
	}
}

func (a *App) logFrame(dir string, f protocol.Frame, raw []byte) {
	entry := a.log(dir, f.Summary(), raw)
	if f.FT == 1 && f.TN == 0 && len(f.Data) == 3 && f.Data[0] == 0x22 {
		word := binary.LittleEndian.Uint16(f.Data[1:])
		entry.Status = &word
	}
}

func (a *App) send(frames ...protocol.Frame) error {
	for _, f := range frames {
		raw, err := f.Encode()
		if err != nil {
			a.log("ERR", err.Error(), nil)
			return err
		}
		if conn, ok := a.link.port.(net.Conn); ok {
			conn.SetWriteDeadline(time.Now().Add(time.Second))
		}
		n, err := a.link.port.Write(raw)
		if err == nil && n != len(raw) {
			err = io.ErrShortWrite
		}
		if err != nil {
			a.log("ERR", fmt.Sprintf("TX: %v", err), nil)
			a.detach()
			return err
		}
		a.logFrame("TX", f, raw)
	}
	return nil
}

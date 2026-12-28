package fecbus

import "testing"

func TestPointEditorCloseGuard(t *testing.T) {
	a := &App{}
	exits := 0
	quit := func() { exits++ }
	if a.requestClose(quit) {
		t.Fatal("unguarded window could not close")
	}
	a.EnableConfigurationClose()
	a.ConfirmConfigurationClose()
	if !a.requestClose(quit) || !a.requestClose(quit) || exits != 0 {
		t.Fatal("close must wait for the editor on each attempt")
	}
	a.ConfirmConfigurationClose()
	a.ConfirmConfigurationClose()
	if exits != 1 || a.requestClose(quit) {
		t.Fatal("one confirmation must permit exactly one native quit")
	}
}

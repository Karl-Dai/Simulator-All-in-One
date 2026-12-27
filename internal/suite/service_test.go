package suite

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	configstore "github.com/Karl-Dai/Simulator-All-in-One/storage/go"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func newService(t *testing.T, root, data string) *Service {
	t.Helper()
	s := New(root, data)
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func fixture(t *testing.T, body string) (string, string, Manifest) {
	t.Helper()
	root := filepath.Join(t.TempDir(), "SimLab 中文 suite")
	if err := os.MkdirAll(filepath.Join(root, "apps"), 0755); err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS == "linux" {
		if err := os.MkdirAll(filepath.Join(root, "runtime", "usr"), 0755); err != nil {
			t.Fatal(err)
		}
	}
	m := Manifest{SchemaVersion: 1, SuiteVersion: "0.1.0", Platform: runtime.GOOS, Architecture: runtime.GOARCH}
	for _, role := range Roles {
		path := filepath.Join("apps", role.ID)
		data := []byte(body)
		if err := os.WriteFile(filepath.Join(root, path), data, 0755); err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(data)
		m.Components = append(m.Components, Component{role.ID, m.SuiteVersion, strings.Repeat("a", 40), filepath.ToSlash(path), hex.EncodeToString(digest[:]), true})
	}
	writeManifest(t, root, m)
	return root, t.TempDir(), m
}

func writeManifest(t *testing.T, root string, m Manifest) {
	t.Helper()
	data, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "suite-manifest.json"), data, 0644); err != nil {
		t.Fatal(err)
	}
}

func TestCompleteManifestAndIntegrity(t *testing.T) {
	root, data, _ := fixture(t, "program")
	s := newService(t, root, data)
	if got := s.Snapshot(); len(got.Roles) != len(Roles) {
		t.Fatalf("roles: %d", len(got.Roles))
	} else {
		for _, role := range got.Roles {
			if !role.Ready {
				t.Errorf("%s: %s", role.ID, role.Error)
			}
		}
	}
	if err := os.WriteFile(filepath.Join(root, "apps", "pmu.sub"), []byte("modified"), 0755); err != nil {
		t.Fatal(err)
	}
	got := s.Snapshot()
	for _, role := range got.Roles {
		if role.ID == "pmu.sub" && (role.Ready || !strings.Contains(role.Error, "校验")) {
			t.Fatalf("tampered role: %+v", role)
		}
		if role.ID != "pmu.sub" && !role.Ready {
			t.Errorf("unaffected role %s broken", role.ID)
		}
	}
}

func TestSnapshotAllowsPreferenceChangesWhileVerifying(t *testing.T) {
	root, data, _ := fixture(t, "program")
	s := newService(t, root, data)
	started := make(chan struct{})
	resume := make(chan struct{})
	var once sync.Once
	done := make(chan Snapshot, 1)
	go func() {
		done <- s.snapshot(func(path, digest string) error {
			once.Do(func() { close(started) })
			<-resume
			return VerifyExecutable(path, digest)
		})
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		close(resume)
		t.Fatal("verification did not start")
	}
	saved := make(chan error, 1)
	go func() {
		_, err := s.SetTheme("dark")
		saved <- err
	}()
	select {
	case err := <-saved:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(5 * time.Second):
		t.Error("verification blocked preference updates")
	}
	close(resume)
	got := <-done
	if got.Preferences.Theme != "dark" {
		t.Error("snapshot returned stale preferences")
	}
	for i, role := range got.Roles {
		if role.ID != Roles[i].ID || !role.Ready {
			t.Errorf("unexpected role at %d: %+v", i, role)
		}
	}
}

func TestManifestRejectsIncompleteDuplicateWrongTarget(t *testing.T) {
	_, _, m := fixture(t, "program")
	cases := []struct {
		name   string
		mutate func(*Manifest)
	}{
		{"incomplete", func(m *Manifest) { m.Components = m.Components[:7] }},
		{"duplicate", func(m *Manifest) { m.Components[1].ID = m.Components[0].ID }},
		{"component-version", func(m *Manifest) { m.Components[1].Version = "99.0.0" }},
		{"standalone", func(m *Manifest) { m.Components[1].SuiteBuild = false }},
		{"escape", func(m *Manifest) { m.Components[0].Executable = "../outside" }},
		{"windows-path", func(m *Manifest) { m.Components[0].Executable = "C:\\outside.exe" }},
		{"invalid-digest", func(m *Manifest) { m.Components[0].SHA256 = "abc" }},
		{"wrong-target", func(m *Manifest) { m.Platform = "other" }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			next := m
			next.Components = append([]Component{}, m.Components...)
			tc.mutate(&next)
			if err := next.Validate(runtime.GOOS, runtime.GOARCH); err == nil {
				t.Fatal("invalid manifest accepted")
			}
		})
	}
}

func TestRejectsSymlinkOutsideSuite(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("symlink permissions vary on Windows")
	}
	root, _, _ := fixture(t, "program")
	outside := filepath.Join(t.TempDir(), "external")
	if err := os.WriteFile(outside, []byte("outside"), 0755); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "apps", "outside")
	if err := os.Symlink(outside, link); err != nil {
		t.Fatal(err)
	}
	if _, err := ResolveExecutable(root, "apps/outside"); err == nil {
		t.Fatal("external symlink accepted")
	}
}

func TestPreferencesConcurrencyAndReload(t *testing.T) {
	root, data, _ := fixture(t, "program")
	s := newService(t, root, data)
	var wg sync.WaitGroup
	for _, role := range Roles {
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			if _, err := s.SetFavorite(id, true); err != nil {
				t.Error(err)
			}
			_ = s.Snapshot()
		}(role.ID)
	}
	wg.Wait()
	if _, err := s.SetTheme("dark"); err != nil {
		t.Fatal(err)
	}
	got := newService(t, root, data).Snapshot().Preferences
	if len(got.Favorites) != len(Roles) || got.Theme != "dark" {
		t.Fatalf("preferences: %+v", got)
	}
	got.Favorites[0] = "mutated"
	if s.Snapshot().Preferences.Favorites[0] == "mutated" {
		t.Fatal("shared preference slice")
	}
}

func TestSetLanguagePersistedAndNormalized(t *testing.T) {
	root, data, _ := fixture(t, "program")
	s := newService(t, root, data)
	if got := s.Snapshot().Preferences.Language; got != "en" {
		t.Fatalf("new installation must default to English: %q", got)
	}
	for _, language := range []string{"zh-CN", "auto", "en"} {
		if _, err := s.SetLanguage(language); err != nil {
			t.Fatal(err)
		}
		if got := newService(t, root, data).Snapshot().Preferences.Language; got != language {
			t.Fatalf("language preference changed on reload: want %q, got %q", language, got)
		}
	}
	if _, err := s.SetLanguage("fr"); err == nil {
		t.Fatal("expected invalid language error")
	}
	legacy := `{"schemaVersion":1,"theme":"light","favorites":[],"recent":{}}`
	if err := os.WriteFile(filepath.Join(data, "launcher.json"), []byte(legacy), 0600); err != nil {
		t.Fatal(err)
	}
	if got := newService(t, root, data).Snapshot().Preferences.Language; got != "en" {
		t.Fatalf("legacy language normalized: %q", got)
	}
}

func TestCorruptPreferencesPreserved(t *testing.T) {
	root, data, _ := fixture(t, "program")
	if err := os.WriteFile(filepath.Join(data, "launcher.json"), []byte("broken"), 0600); err != nil {
		t.Fatal(err)
	}
	service := newService(t, root, data)
	got := service.Snapshot()
	if got.Warning == "" || got.Preferences.Theme != "system" {
		t.Fatalf("recovery: %+v", got)
	}
	contents, err := os.ReadFile(filepath.Join(data, "launcher.json"))
	if err != nil || string(contents) != "broken" {
		t.Fatalf("legacy evidence changed: %s %v", contents, err)
	}
	if _, err = service.SetTheme("dark"); err == nil {
		t.Fatal("restore failure allowed default overwrite")
	}

}

func TestLaunchUsesBundleAndDataEnvironment(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX helper; Windows process code is cross compiled separately")
	}
	root, data, _ := fixture(t, "#!/bin/sh\nprintf '%s\\n%s' \"$SIMLAB_DATA_DIR\" \"$PWD\" > \"$SIMLAB_TEST_CAPTURE\"\nsleep 1\n")
	capture := filepath.Join(t.TempDir(), "capture")
	t.Setenv("SIMLAB_TEST_CAPTURE", capture)
	s := newService(t, root, data)
	result, err := s.Launch("modbus.master")
	if err != nil {
		t.Fatal(err)
	}
	if result.PID <= 0 {
		t.Fatal("missing pid")
	}
	var content []byte
	for i := 0; i < 20; i++ {
		content, err = os.ReadFile(capture)
		if err == nil {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	work := filepath.Join(data, "modbus-master")
	if runtime.GOOS == "linux" {
		work = filepath.Join(root, "runtime", "usr")
	}
	workingDir, err := filepath.EvalSymlinks(work)
	if err != nil {
		t.Fatal(err)
	}
	expected := data + "\n" + workingDir
	if string(content) != expected {
		t.Fatalf("wrong launch environment: %q; want %q", content, expected)
	}
	if s.Snapshot().Preferences.Recent["modbus.master"] == "" {
		t.Fatal("recent launch missing")
	}
	if _, err := s.Launch("../external"); err == nil {
		t.Fatal("unknown role accepted")
	}
}

func TestEarlyFailureIsNotRecordedAsSuccess(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX helper")
	}
	root, data, _ := fixture(t, "#!/bin/sh\nexit 7\n")
	s := newService(t, root, data)
	if _, err := s.Launch("modbus.slave"); err == nil {
		t.Fatal("early failure accepted")
	}
	if len(s.Snapshot().Preferences.Recent) != 0 {
		t.Fatal("failed launch recorded as successful")
	}
}

func TestEarlyNormalExitIsNotTreatedAsOpenWindow(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX helper")
	}
	root, data, _ := fixture(t, "#!/bin/sh\nexit 0\n")
	s := newService(t, root, data)
	if _, err := s.Launch("pmu.sub"); err == nil {
		t.Fatal("early normal exit accepted as open window")
	}
	if len(s.Snapshot().Preferences.Recent) != 0 {
		t.Fatal("exited launch recorded")
	}
}

func TestLinuxMissingRuntimeCannotLaunch(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux runtime contract")
	}
	root, data, _ := fixture(t, "#!/bin/sh\nsleep 1\n")
	if err := os.RemoveAll(filepath.Join(root, "runtime")); err != nil {
		t.Fatal(err)
	}
	if _, err := newService(t, root, data).Launch("modbus.master"); err == nil {
		t.Fatal("missing Linux runtime accepted")
	}
}

func TestDataRootOverrideMustBeAbsolute(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SIMLAB_DATA_DIR", root)
	if got, err := DefaultDataDir(); err != nil || got != root {
		t.Fatalf("absolute data root: %q %v", got, err)
	}
	t.Setenv("SIMLAB_DATA_DIR", "relative-path")
	if _, err := DefaultDataDir(); err == nil {
		t.Fatal("relative data root accepted")
	}
}

func TestLauncherMigrationAndStaleWriter(t *testing.T) {
	root, data, _ := fixture(t, "program")
	legacy := `{"schemaVersion":1,"theme":"dark","language":"zh-CN","favorites":["pmu.sub"],"recent":{}}`
	os.WriteFile(filepath.Join(data, "launcher.json"), []byte(legacy), 0600)
	a, b := newService(t, root, data), newService(t, root, data)
	if a.Snapshot().Preferences.Theme != "dark" {
		t.Fatal("legacy not restored")
	}
	if _, e := a.SetTheme("light"); e != nil {
		t.Fatal(e)
	}
	if _, e := b.SetTheme("system"); e == nil {
		t.Fatal("stale launcher overwrote config")
	}
	contents, _ := os.ReadFile(filepath.Join(data, "launcher.json"))
	if string(contents) != legacy {
		t.Fatal("migration changed legacy")
	}
	if newService(t, root, data).Snapshot().Preferences.Theme != "light" {
		t.Fatal("legacy was reimported")
	}
}

func TestInvalidStoredPreferencesBlockDefaults(t *testing.T) {
	for _, value := range []any{nil, map[string]any{}, map[string]any{"schemaVersion": 2}} {
		root := t.TempDir()
		store, err := configstore.Open(root, "launcher")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = store.Close() })
		if _, err = store.Load("preferences", nil); err != nil {
			t.Fatal(err)
		}
		if err = store.Save("preferences", value); err != nil {
			t.Fatal(err)
		}
		service := newService(t, t.TempDir(), root)
		if service.warning == "" {
			t.Fatal("invalid stored preferences accepted")
		}
		if _, err = service.SetTheme("dark"); err == nil {
			t.Fatal("defaults overwrote invalid stored preferences")
		}
		var after any
		if _, err = store.Load("preferences", &after); err != nil {
			t.Fatal(err)
		}
		want, _ := json.Marshal(value)
		got, _ := json.Marshal(after)
		if string(want) != string(got) {
			t.Fatalf("invalid original changed: %s -> %s", want, got)
		}
		store.Close()
	}
}
